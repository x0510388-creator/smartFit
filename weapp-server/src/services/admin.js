// 运营管理后台服务：看板、基础资料 CRUD、订单/预约管理、反馈处理与审计查询
const { db, transaction } = require('../db');
const { bad, notFound, conflict } = require('../errors');
const { V } = require('../security');
const logger = require('../logger');
const { notify } = require('./booking');
const { orderView } = require('./shop');

function dashboard() {
  const users = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const coaches = db.prepare('SELECT COUNT(*) AS c FROM coaches WHERE enabled = 1').get().c;
  const therapists = db.prepare('SELECT COUNT(*) AS c FROM therapists WHERE enabled = 1').get().c;
  const products = db.prepare('SELECT COUNT(*) AS c FROM products WHERE enabled = 1').get().c;
  const bookings = db.prepare("SELECT COUNT(*) AS c FROM bookings WHERE status = '已确认'").get().c;
  const paidOrders = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(total_cents), 0) AS gmv FROM orders WHERE status IN ('已支付','待发货','已完成')").get();
  const pendingFeedback = db.prepare("SELECT COUNT(*) AS c FROM feedback WHERE status = '待处理'").get().c;
  const lowStock = db.prepare('SELECT id, name, stock FROM products WHERE enabled = 1 AND stock <= 5 ORDER BY stock').all();
  const recentOrders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 10').all().map(orderView);
  const daily = db.prepare(`
    SELECT date(created_at / 1000, 'unixepoch', '+8 hours') AS day, COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN status IN ('已支付','待发货','已完成') THEN total_cents ELSE 0 END), 0) AS revenue_cents
    FROM orders GROUP BY day ORDER BY day DESC LIMIT 7
  `).all();
  return {
    users, coaches, therapists, products, activeBookings: bookings,
    paidOrders: paidOrders.c, gmvCents: paidOrders.gmv, gmv: Number((paidOrders.gmv / 100).toFixed(2)),
    pendingFeedback, lowStock, recentOrders, dailyRevenue: daily.reverse()
  };
}

function listResources(type) {
  if (type === 'coach') return db.prepare('SELECT * FROM coaches ORDER BY id').all();
  if (type === 'therapist') return db.prepare('SELECT * FROM therapists ORDER BY id').all();
  if (type === 'product') return db.prepare('SELECT * FROM products ORDER BY id').all();
  if (type === 'video') return db.prepare('SELECT * FROM videos ORDER BY sort, id').all();
  throw bad('未知资源类型');
}

function upsertCoach(ctx, body = {}) {
  let id = body.id ? V.int(body.id, '教练 ID', { min: 1 }) : null;
  const name = V.str(body.name, '姓名', { min: 1, max: 30 });
  const category = V.str(body.category, '分类', { min: 1, max: 30 });
  const specialty = V.str(body.specialty, '专项', { min: 1, max: 100 });
  const priceCents = V.cents(body.price_cents != null ? body.price_cents : Math.round(Number(body.price || 0) * 100), '价格', { min: 1, max: 10000000 });
  const bio = V.str(body.bio || '', '简介', { max: 500 });
  const location = V.str(body.location || '', '地点', { max: 100 });
  const tag = V.str(body.tag || '', '标签', { max: 50 });
  const years = V.int(body.years || 0, '教龄', { min: 0, max: 60 });
  const enabled = body.enabled === false ? 0 : 1;
  const existing = id ? db.prepare('SELECT * FROM coaches WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('教练不存在');
  if (existing) {
    db.prepare(`
      UPDATE coaches SET name=?, category=?, specialty=?, bio=?, price=?, price_cents=?,
        location=?, tag=?, years=?, enabled=?, version=version+1 WHERE id=?
    `).run(name, category, specialty, bio, priceCents / 100, priceCents, location, tag, years, enabled, id);
  } else {
    const info = db.prepare(`
      INSERT INTO coaches (name, category, specialty, bio, rating, price, price_cents, location,
        left_quota, avatar, tag, years, enabled) VALUES (?, ?, ?, ?, 5.0, ?, ?, ?, 3, ?, ?, ?, ?)
    `).run(name, category, specialty, bio, priceCents / 100, priceCents, location, '/api/avatar/' + encodeURIComponent(name), tag, years, enabled);
    id = Number(info.lastInsertRowid);
  }
  logger.audit(db, ctx, existing ? 'admin.coach.update' : 'admin.coach.create', 'coach', id, { name, priceCents });
  return db.prepare('SELECT * FROM coaches WHERE id = ?').get(id);
}

function upsertTherapist(ctx, body = {}) {
  let id = body.id ? V.int(body.id, '康复师 ID', { min: 1 }) : null;
  const name = V.str(body.name, '姓名', { min: 1, max: 30 });
  const specialty = V.str(body.specialty, '专项', { min: 1, max: 100 });
  const hospital = V.str(body.hospital || '', '机构', { max: 100 });
  const bio = V.str(body.bio || '', '简介', { max: 500 });
  const years = V.int(body.years || 0, '从业年限', { min: 0, max: 60 });
  const priceCents = V.cents(body.price_cents != null ? body.price_cents : Math.round(Number(body.price || 0) * 100), '价格', { min: 1, max: 10000000 });
  const location = V.str(body.location || '', '地点', { max: 100 });
  const tags = Array.isArray(body.tags) ? body.tags.slice(0, 10).map((t) => V.str(t, '标签', { max: 20 })) : [];
  const enabled = body.enabled === false ? 0 : 1;
  const existing = id ? db.prepare('SELECT * FROM therapists WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('康复师不存在');
  if (existing) {
    db.prepare(`
      UPDATE therapists SET name=?, specialty=?, hospital=?, bio=?, years=?, price=?, price_cents=?,
        location=?, tags=?, enabled=?, version=version+1 WHERE id=?
    `).run(name, specialty, hospital, bio, years, priceCents / 100, priceCents, location, JSON.stringify(tags), enabled, id);
  } else {
    const info = db.prepare(`
      INSERT INTO therapists (name, specialty, hospital, bio, years, price, price_cents, location,
        avatar_text, tags, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, specialty, hospital, bio, years, priceCents / 100, priceCents, location, name.slice(0, 1), JSON.stringify(tags), enabled);
    id = Number(info.lastInsertRowid);
  }
  logger.audit(db, ctx, existing ? 'admin.therapist.update' : 'admin.therapist.create', 'therapist', id, { name });
  return db.prepare('SELECT * FROM therapists WHERE id = ?').get(id);
}

function upsertProduct(ctx, body = {}) {
  let id = body.id ? V.int(body.id, '商品 ID', { min: 1 }) : null;
  const name = V.str(body.name, '商品名称', { min: 1, max: 100 });
  const category = V.str(body.category, '分类', { min: 1, max: 30 });
  const priceCents = V.cents(body.price_cents != null ? body.price_cents : Math.round(Number(body.price || 0) * 100), '价格', { min: 1, max: 10000000 });
  const stock = V.int(body.stock || 0, '库存', { min: 0, max: 100000 });
  const description = V.str(body.description || '', '描述', { max: 500 });
  const imageUrl = V.str(body.image_url || '', '图片地址', { max: 300 });
  const enabled = body.enabled === false ? 0 : 1;
  const existing = id ? db.prepare('SELECT * FROM products WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('商品不存在');
  if (existing) {
    const delta = stock - existing.stock;
    db.prepare(`
      UPDATE products SET name=?, category=?, price=?, price_cents=?, stock=?, description=?,
        image_url=?, enabled=?, version=version+1 WHERE id=?
    `).run(name, category, priceCents / 100, priceCents, stock, description, imageUrl, enabled, id);
    if (delta !== 0) {
      db.prepare('INSERT INTO inventory_logs (product_id, delta, before_stock, after_stock, ref_type, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, delta, existing.stock, stock, 'admin_adjust', ctx.openid, Date.now());
    }
  } else {
    const info = db.prepare(`
      INSERT INTO products (name, category, price, price_cents, image_text, description, stock, image_url, enabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, category, priceCents / 100, priceCents, name.slice(0, 2), description, stock, imageUrl, enabled);
    id = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO inventory_logs (product_id, delta, before_stock, after_stock, ref_type, ref_id, created_at) VALUES (?, ?, 0, ?, ?, ?, ?)')
      .run(id, stock, stock, 'admin_create', ctx.openid, Date.now());
  }
  logger.audit(db, ctx, existing ? 'admin.product.update' : 'admin.product.create', 'product', id, { name, priceCents, stock });
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
}

function upsertVideo(ctx, body = {}) {
  let id = body.id ? V.int(body.id, '课程 ID', { min: 1 }) : null;
  const title = V.str(body.title, '课程标题', { min: 1, max: 100 });
  const duration = V.int(body.duration || 0, '时长', { min: 0, max: 600 });
  const level = V.oneOf(body.level || '入门', '难度', ['入门', '进阶', '高级']);
  const category = V.str(body.category || '基础训练', '分类', { max: 30 });
  const description = V.str(body.description || '', '简介', { max: 500 });
  const enabled = body.enabled === false ? 0 : 1;
  const existing = id ? db.prepare('SELECT * FROM videos WHERE id = ?').get(id) : null;
  if (id && !existing) throw notFound('课程不存在');
  if (existing) {
    db.prepare('UPDATE videos SET title=?, duration=?, level=?, category=?, description=?, enabled=? WHERE id=?')
      .run(title, duration, level, category, description, enabled, id);
  } else {
    const info = db.prepare('INSERT INTO videos (title, duration, level, video_url, sort, category, description, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(title, duration, level, '', 99, category, description, enabled);
    id = Number(info.lastInsertRowid);
  }
  logger.audit(db, ctx, existing ? 'admin.video.update' : 'admin.video.create', 'video', id, { title });
  return db.prepare('SELECT * FROM videos WHERE id = ?').get(id);
}

function toggleResource(ctx, type, id, enabled) {
  const table = { coach: 'coaches', therapist: 'therapists', product: 'products', video: 'videos' }[type];
  if (!table) throw bad('未知资源类型');
  const changed = db.prepare(`UPDATE ${table} SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id).changes;
  if (changed !== 1) throw notFound('资源不存在');
  logger.audit(db, ctx, 'admin.resource.toggle', type, id, { enabled });
  return { id, enabled: !!enabled };
}

const replyFeedback = transaction((ctx, id, body = {}) => {
  const reply = V.str(body.reply, '回复内容', { min: 1, max: 500 });
  const row = db.prepare('SELECT * FROM feedback WHERE id = ?').get(id);
  if (!row) throw notFound('反馈不存在');
  db.prepare("UPDATE feedback SET status = '已回复', reply = ?, replied_at = ? WHERE id = ?").run(reply, Date.now(), id);
  notify(row.openid, '反馈已回复', reply, 'feedback', 'feedback', id);
  logger.audit(db, ctx, 'admin.feedback.reply', 'feedback', id, { reply });
  return db.prepare('SELECT * FROM feedback WHERE id = ?').get(id);
});

function listBookings(query = {}) {
  const status = query.status || '';
  const limit = V.int(query.limit || 100, '条数', { min: 1, max: 500 });
  return status
    ? db.prepare('SELECT * FROM bookings WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM bookings ORDER BY id DESC LIMIT ?').all(limit);
}

function listOrders(query = {}) {
  const status = query.status || '';
  const limit = V.int(query.limit || 100, '条数', { min: 1, max: 500 });
  const rows = status
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map(orderView);
}

function listFeedback() {
  return db.prepare('SELECT f.*, u.nickname FROM feedback f LEFT JOIN users u ON u.openid = f.openid ORDER BY f.id DESC LIMIT 200').all();
}

function listAuditLogs(query = {}) {
  const limit = V.int(query.limit || 100, '条数', { min: 1, max: 500 });
  return db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
}

function listUsers(query = {}) {
  const limit = V.int(query.limit || 100, '条数', { min: 1, max: 500 });
  return db.prepare('SELECT openid, nickname, member_level, balance, role, status, created_at FROM users ORDER BY created_at DESC LIMIT ?').all(limit);
}

function listInventoryLogs(query = {}) {
  const productId = query.productId ? V.int(query.productId, '商品 ID', { min: 1 }) : null;
  const limit = V.int(query.limit || 100, '条数', { min: 1, max: 500 });
  return productId
    ? db.prepare('SELECT * FROM inventory_logs WHERE product_id = ? ORDER BY id DESC LIMIT ?').all(productId, limit)
    : db.prepare('SELECT * FROM inventory_logs ORDER BY id DESC LIMIT ?').all(limit);
}

module.exports = {
  dashboard, listResources, upsertCoach, upsertTherapist, upsertProduct, upsertVideo,
  toggleResource, replyFeedback, listBookings, listOrders, listFeedback,
  listAuditLogs, listUsers, listInventoryLogs
};
