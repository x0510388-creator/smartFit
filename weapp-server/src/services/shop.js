// 购物车、订单状态机、库存流水与支付/退款服务
const crypto = require('node:crypto');
const { db, transaction } = require('../db');
const { bad, notFound, conflict, requirePayment } = require('../errors');
const { V, orderNo } = require('../security');
const logger = require('../logger');
const { notify } = require('./booking');
const { balanceCents, changeBalanceTx } = require('./wallet');

function cartView(r) {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(r.product_id);
  return {
    id: r.id, product_id: r.product_id, quantity: r.quantity, selected: r.selected,
    product: p ? {
      id: p.id, name: p.name, category: p.category,
      price: Number((p.price_cents / 100).toFixed(2)), price_cents: p.price_cents,
      image: p.image_url || '', image_text: p.image_text || p.name, stock: p.stock
    } : null
  };
}

function getCart(ctx) {
  return db.prepare('SELECT * FROM cart_items WHERE openid = ? ORDER BY id DESC').all(ctx.openid).map(cartView);
}

const addToCart = transaction((ctx, body = {}) => {
  const productId = V.int(body.productId, '商品 ID', { min: 1 });
  const quantity = V.int(body.quantity || 1, '数量', { min: 1, max: 99 });
  const product = db.prepare('SELECT * FROM products WHERE id = ? AND enabled = 1').get(productId);
  if (!product) throw notFound('商品不存在或已下架');
  if (product.stock < quantity) throw conflict('库存不足');
  const existing = db.prepare('SELECT * FROM cart_items WHERE openid = ? AND product_id = ?').get(ctx.openid, productId);
  if (existing) {
    const next = Math.min(99, existing.quantity + quantity);
    db.prepare('UPDATE cart_items SET quantity = ?, selected = 1, updated_at = ? WHERE id = ?').run(next, Date.now(), existing.id);
  } else {
    db.prepare('INSERT INTO cart_items (openid, product_id, quantity, selected, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
      .run(ctx.openid, productId, quantity, Date.now(), Date.now());
  }
  return getCart(ctx);
});

const updateCartItem = transaction((ctx, id, body = {}) => {
  const item = db.prepare('SELECT * FROM cart_items WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!item) throw notFound('购物车项不存在');
  const quantity = body.quantity !== undefined ? V.int(body.quantity, '数量', { min: 1, max: 99 }) : item.quantity;
  const selected = body.selected !== undefined ? (body.selected ? 1 : 0) : item.selected;
  db.prepare('UPDATE cart_items SET quantity = ?, selected = ?, updated_at = ? WHERE id = ?').run(quantity, selected, Date.now(), id);
  return getCart(ctx);
});

const removeCartItem = transaction((ctx, id) => {
  const changed = db.prepare('DELETE FROM cart_items WHERE id = ? AND openid = ?').run(id, ctx.openid).changes;
  if (changed !== 1) throw notFound('购物车项不存在');
  return getCart(ctx);
});

function logInventory(productId, delta, before, after, refType, refId) {
  db.prepare(`
    INSERT INTO inventory_logs (product_id, delta, before_stock, after_stock, ref_type, ref_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(productId, delta, before, after, refType || '', refId == null ? '' : String(refId), Date.now());
}

function orderView(order) {
  const items = JSON.parse(order.items_json || '[]');
  return Object.assign({}, order, { items, total: Number((order.total_cents / 100).toFixed(2)) });
}

const createOrder = transaction((ctx, body = {}) => {
  let lines = [];
  if (Array.isArray(body.items) && body.items.length) {
    lines = body.items.map((it) => ({
      productId: V.int(it.productId, '商品 ID', { min: 1 }),
      quantity: V.int(it.quantity || 1, '数量', { min: 1, max: 99 })
    }));
  } else if (body.productId) {
    lines = [{ productId: V.int(body.productId, '商品 ID', { min: 1 }), quantity: V.int(body.quantity || 1, '数量', { min: 1, max: 99 }) }];
  } else if (body.fromCart) {
    lines = db.prepare('SELECT product_id, quantity FROM cart_items WHERE openid = ? AND selected = 1').all(ctx.openid)
      .map((r) => ({ productId: r.product_id, quantity: r.quantity }));
  }
  if (!lines.length) throw bad('请先选择要购买的商品');
  if (lines.length > 20) throw bad('单笔订单最多包含 20 种商品');

  // 合并同商品，避免重复行
  const merged = new Map();
  for (const l of lines) merged.set(l.productId, (merged.get(l.productId) || 0) + l.quantity);

  const address = body.addressId
    ? db.prepare('SELECT * FROM addresses WHERE id = ? AND openid = ?').get(V.int(body.addressId, '地址 ID', { min: 1 }), ctx.openid)
    : null;
  if (body.addressId && !address) throw notFound('收货地址不存在');
  const receiverName = address ? address.receiver : V.str(body.receiverName || '', '收货人', { max: 30 });
  const receiverPhone = address ? address.phone : V.str(body.receiverPhone || '', '联系电话', { max: 20 });
  const receiverAddress = address
    ? [address.province, address.city, address.district, address.detail].filter(Boolean).join(' ')
    : V.str(body.receiverAddress || '', '收货地址', { max: 200 });
  const remark = V.str(body.remark || '', '订单备注', { max: 200 });

  const snapshots = [];
  let totalCents = 0;
  for (const [productId, quantity] of merged) {
    const product = db.prepare('SELECT * FROM products WHERE id = ? AND enabled = 1').get(productId);
    if (!product) throw notFound(`商品 ${productId} 不存在或已下架`);
    if (product.stock < quantity) throw conflict(`「${product.name}」库存不足`);
    const changed = db.prepare('UPDATE products SET stock = stock - ?, version = version + 1, sales_count = sales_count + ? WHERE id = ? AND stock >= ?')
      .run(quantity, quantity, productId, quantity).changes;
    if (changed !== 1) throw conflict(`「${product.name}」库存已被抢完`);
    logInventory(productId, -quantity, product.stock, product.stock - quantity, 'order', productId);
    const subtotalCents = product.price_cents * quantity;
    totalCents += subtotalCents;
    snapshots.push({
      product_id: productId, product_name: product.name,
      price_cents: product.price_cents, quantity, subtotal_cents: subtotalCents
    });
  }

  const orderNoValue = orderNo('OR');
  const info = db.prepare(`
    INSERT INTO orders
      (openid, product_id, product_name, price, status, created_at, order_no, total_cents,
       items_json, address_id, receiver_name, receiver_phone, receiver_address, remark, updated_at)
    VALUES (?, ?, ?, ?, '待支付', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ctx.openid, snapshots[0].product_id, snapshots[0].product_name,
    Number((totalCents / 100).toFixed(2)), Date.now(), orderNoValue, totalCents,
    JSON.stringify(snapshots), address ? address.id : null,
    receiverName, receiverPhone, receiverAddress, remark, Date.now()
  );
  const orderId = info.lastInsertRowid;
  for (const s of snapshots) {
    db.prepare(`
      INSERT INTO order_items (order_id, product_id, product_name, quantity, price_cents, subtotal_cents)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(orderId, s.product_id, s.product_name, s.quantity, s.price_cents, s.subtotal_cents);
  }
  if (body.fromCart) {
    const ids = Array.from(merged.keys());
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM cart_items WHERE openid = ? AND product_id IN (${placeholders})`).run(ctx.openid, ...ids);
  }
  notify(ctx.openid, '订单已创建', `订单 ${orderNoValue} 待支付，金额 ¥${(totalCents / 100).toFixed(2)}`, 'order', 'order', orderId);
  logger.audit(db, ctx, 'order.create', 'order', orderId, { orderNo: orderNoValue, totalCents, items: snapshots.length });
  return orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
});

const payOrder = transaction((ctx, id, body = {}) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!order) throw notFound('订单不存在');
  if (order.status !== '待支付') throw conflict('该订单当前状态无需支付');
  const method = V.oneOf(body.method || 'mock_wechat', '支付方式', ['balance', 'mock_wechat']);
  let transactionId = '';
  if (method === 'balance') {
    if (balanceCents(ctx.openid) < order.total_cents) throw requirePayment('钱包余额不足，请先充值或改用模拟微信支付');
    changeBalanceTx(ctx.openid, -order.total_cents, '订单支付', 'order', order.id, `支付订单 ${order.order_no}`);
  } else {
    transactionId = 'MOCK' + crypto.randomBytes(8).toString('hex').toUpperCase();
  }
  db.prepare(`
    UPDATE orders SET status = '已支付', payment_method = ?, transaction_id = ?, paid_at = ?, updated_at = ? WHERE id = ?
  `).run(method, transactionId, Date.now(), Date.now(), id);
  notify(ctx.openid, '支付成功', `订单 ${order.order_no} 已支付 ¥${(order.total_cents / 100).toFixed(2)}`, 'order', 'order', id);
  logger.audit(db, ctx, 'order.pay', 'order', id, { method, totalCents: order.total_cents, transactionId });
  return orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
});

const cancelOrder = transaction((ctx, id, body = {}) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!order) throw notFound('订单不存在');
  if (!['待支付', '已支付', '待发货'].includes(order.status)) throw conflict('该订单当前状态无法取消/退款');
  const shouldRefund = order.status !== '待支付';
  const items = JSON.parse(order.items_json || '[]');
  for (const it of items) {
    const p = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id);
    if (p) {
      db.prepare('UPDATE products SET stock = stock + ?, version = version + 1 WHERE id = ?').run(it.quantity, it.product_id);
      logInventory(it.product_id, it.quantity, p.stock, p.stock + it.quantity, 'order_refund', order.id);
    }
  }
  if (shouldRefund && order.payment_method === 'balance') {
    changeBalanceTx(ctx.openid, order.total_cents, '订单退款', 'order', order.id, `订单 ${order.order_no} 退款`);
  }
  const nextStatus = shouldRefund ? '已退款' : '已取消';
  db.prepare(`
    UPDATE orders SET status = ?, refunded_at = ?, remark = CASE WHEN ? != '' THEN ? ELSE remark END, updated_at = ? WHERE id = ?
  `).run(nextStatus, shouldRefund ? Date.now() : null, V.str(body.reason || '', '取消原因', { max: 200 }), V.str(body.reason || '', '取消原因', { max: 200 }), Date.now(), id);
  notify(ctx.openid, nextStatus === '已退款' ? '退款成功' : '订单已取消', `订单 ${order.order_no} 已${nextStatus === '已退款' ? '退款' : '取消'}`, 'order', 'order', id);
  logger.audit(db, ctx, 'order.cancel', 'order', id, { nextStatus, refunded: shouldRefund });
  return orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
});

const confirmReceipt = transaction((ctx, id) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!order) throw notFound('订单不存在');
  if (order.status !== '待发货' && order.status !== '已支付') throw conflict('该订单暂不能确认收货');
  db.prepare("UPDATE orders SET status = '已完成', completed_at = ?, updated_at = ? WHERE id = ?").run(Date.now(), Date.now(), id);
  logger.audit(db, ctx, 'order.confirm', 'order', id);
  return orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
});

const shipOrder = transaction((ctx, id) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) throw notFound('订单不存在');
  if (order.status !== '已支付') throw conflict('仅已支付订单可发货');
  db.prepare("UPDATE orders SET status = '待发货', shipped_at = ?, updated_at = ? WHERE id = ?").run(Date.now(), Date.now(), id);
  notify(order.openid, '订单已发货', `订单 ${order.order_no} 已发货，请注意查收`, 'order', 'order', id);
  logger.audit(db, ctx, 'order.ship', 'order', id);
  return orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
});

function listOrders(ctx, query = {}) {
  const status = query.status ? V.str(query.status, '状态', { max: 20 }) : '';
  let rows = db.prepare('SELECT * FROM orders WHERE openid = ? ORDER BY created_at DESC, id DESC').all(ctx.openid);
  if (status && status !== '全部') rows = rows.filter((o) => o.status === status);
  return rows.map(orderView);
}

function getOrder(ctx, id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!order) throw notFound('订单不存在');
  return orderView(order);
}

module.exports = {
  getCart, addToCart, updateCartItem, removeCartItem,
  createOrder, payOrder, cancelOrder, confirmReceipt, shipOrder, listOrders, getOrder, orderView
};
