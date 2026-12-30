// 收货地址、收藏、消息通知、意见反馈服务
const { db, transaction } = require('../db');
const { bad, notFound, conflict } = require('../errors');
const { V } = require('../security');
const logger = require('../logger');
const { notify } = require('./booking');

const FAVORITE_TYPES = ['coach', 'therapist', 'product', 'video'];

function addressView(a) {
  return Object.assign({}, a, { is_default: !!a.is_default, fullAddress: [a.province, a.city, a.district, a.detail].filter(Boolean).join(' ') });
}

function listAddresses(ctx) {
  return db.prepare('SELECT * FROM addresses WHERE openid = ? ORDER BY is_default DESC, id DESC').all(ctx.openid).map(addressView);
}

const saveAddress = transaction((ctx, body = {}) => {
  const id = body.id ? V.int(body.id, '地址 ID', { min: 1 }) : null;
  const receiver = V.str(body.receiver, '收货人', { min: 1, max: 30 });
  const phone = V.str(body.phone, '手机号', { min: 11, max: 20, pattern: /^1\d{10}$/ });
  const detail = V.str(body.detail, '详细地址', { min: 2, max: 200 });
  const province = V.str(body.province || '', '省份', { max: 30 });
  const city = V.str(body.city || '', '城市', { max: 30 });
  const district = V.str(body.district || '', '区县', { max: 30 });
  const isDefault = body.isDefault ? 1 : 0;
  const existing = id ? db.prepare('SELECT * FROM addresses WHERE id = ? AND openid = ?').get(id, ctx.openid) : null;
  if (id && !existing) throw notFound('地址不存在');
  const count = db.prepare('SELECT COUNT(*) AS c FROM addresses WHERE openid = ?').get(ctx.openid).c;
  if (!existing && count >= 20) throw conflict('最多保存 20 个收货地址');
  const makeDefault = isDefault || !count || !db.prepare('SELECT id FROM addresses WHERE openid = ? AND is_default = 1').get(ctx.openid);
  if (makeDefault) db.prepare('UPDATE addresses SET is_default = 0 WHERE openid = ?').run(ctx.openid);
  const now = Date.now();
  if (existing) {
    db.prepare(`
      UPDATE addresses SET receiver = ?, phone = ?, province = ?, city = ?, district = ?, detail = ?,
        is_default = ?, updated_at = ? WHERE id = ?
    `).run(receiver, phone, province, city, district, detail, makeDefault ? 1 : 0, now, id);
  } else {
    db.prepare(`
      INSERT INTO addresses (openid, receiver, phone, province, city, district, detail, is_default, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ctx.openid, receiver, phone, province, city, district, detail, makeDefault ? 1 : 0, now, now);
  }
  logger.audit(db, ctx, existing ? 'address.update' : 'address.create', 'address', id || '');
  return listAddresses(ctx);
});

const deleteAddress = transaction((ctx, id) => {
  const row = db.prepare('SELECT * FROM addresses WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!row) throw notFound('地址不存在');
  db.prepare('DELETE FROM addresses WHERE id = ?').run(id);
  if (row.is_default) {
    const next = db.prepare('SELECT id FROM addresses WHERE openid = ? ORDER BY id DESC LIMIT 1').get(ctx.openid);
    if (next) db.prepare('UPDATE addresses SET is_default = 1 WHERE id = ?').run(next.id);
  }
  logger.audit(db, ctx, 'address.delete', 'address', id);
  return listAddresses(ctx);
});

function listFavorites(ctx, query = {}) {
  const type = query.targetType ? V.oneOf(query.targetType, '收藏类型', FAVORITE_TYPES) : '';
  let sql = 'SELECT * FROM favorites WHERE openid = ?';
  const args = [ctx.openid];
  if (type) { sql += ' AND target_type = ?'; args.push(type); }
  return db.prepare(sql + ' ORDER BY id DESC').all(...args);
}

const toggleFavorite = transaction((ctx, body = {}) => {
  const targetType = V.oneOf(body.targetType, '收藏类型', FAVORITE_TYPES);
  const targetId = V.int(body.targetId, '目标 ID', { min: 1 });
  const exists = db.prepare('SELECT id FROM favorites WHERE openid = ? AND target_type = ? AND target_id = ?')
    .get(ctx.openid, targetType, targetId);
  if (exists) {
    db.prepare('DELETE FROM favorites WHERE id = ?').run(exists.id);
    return { favorited: false, items: listFavorites(ctx) };
  }
  db.prepare('INSERT INTO favorites (openid, target_type, target_id, created_at) VALUES (?, ?, ?, ?)')
    .run(ctx.openid, targetType, targetId, Date.now());
  return { favorited: true, items: listFavorites(ctx) };
});

function listNotifications(ctx, query = {}) {
  const rows = db.prepare('SELECT * FROM notifications WHERE openid = ? ORDER BY id DESC LIMIT 100').all(ctx.openid);
  const unread = rows.filter((r) => !r.is_read).length;
  if (query.unreadOnly) return { unread, items: rows.filter((r) => !r.is_read) };
  return { unread, items: rows };
}

const markNotificationRead = transaction((ctx, id) => {
  if (id === 'all') {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE openid = ?').run(ctx.openid);
  } else {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND openid = ?').run(V.int(id, '消息 ID', { min: 1 }), ctx.openid);
  }
  return listNotifications(ctx);
});

const submitFeedback = transaction((ctx, body = {}) => {
  const content = V.str(body.content, '反馈内容', { min: 1, max: 500 });
  const info = db.prepare('INSERT INTO feedback (openid, content, created_at) VALUES (?, ?, ?)')
    .run(ctx.openid, content, Date.now());
  notify(ctx.openid, '反馈已提交', '我们已收到你的建议，会尽快处理并回复', 'feedback', 'feedback', info.lastInsertRowid);
  logger.audit(db, ctx, 'feedback.submit', 'feedback', info.lastInsertRowid);
  return { id: info.lastInsertRowid, status: '待处理' };
});

function listMyFeedback(ctx) {
  return db.prepare('SELECT * FROM feedback WHERE openid = ? ORDER BY id DESC LIMIT 50').all(ctx.openid);
}

module.exports = {
  FAVORITE_TYPES, listAddresses, saveAddress, deleteAddress,
  listFavorites, toggleFavorite, listNotifications, markNotificationRead,
  submitFeedback, listMyFeedback
};
