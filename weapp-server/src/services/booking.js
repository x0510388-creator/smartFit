// 排班与预约状态机服务（事务保证名额原子性与防重复）
const config = require('../config');
const { db, transaction } = require('../db');
const { bad, notFound, conflict, requirePayment } = require('../errors');
const { V, orderNo } = require('../security');
const logger = require('../logger');

const VALID_PROVIDER_TYPES = ['coach', 'therapist'];
const SLOTS = [['10:00', '11:00'], ['15:00', '16:00']];

function providerTable(type) {
  return type === 'therapist' ? 'therapists' : 'coaches';
}

function notify(openid, title, content, type, refType, refId) {
  db.prepare(`
    INSERT INTO notifications (openid, title, content, type, ref_type, ref_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(openid, title, content, type || 'system', refType || '', refId == null ? '' : String(refId), Date.now());
}

function localDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ensureSchedules(days = 7) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO schedules
      (provider_type, provider_id, start_time, end_time, date_str, capacity, booked, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, '开放', ?)
  `);
  const now = Date.now();
  const coaches = db.prepare('SELECT id, left_quota FROM coaches WHERE enabled = 1').all();
  const therapists = db.prepare('SELECT id FROM therapists WHERE enabled = 1').all();
  for (let d = 0; d < days; d++) {
    const date = new Date();
    date.setDate(date.getDate() + d);
    const dateStr = localDateStr(date);
    for (const [from, to] of SLOTS) {
      const start = `${dateStr} ${from}`;
      for (const c of coaches) stmt.run('coach', c.id, start, `${dateStr} ${to}`, dateStr, Math.max(1, Math.min(3, c.left_quota || 1)), now);
      for (const t of therapists) stmt.run('therapist', t.id, start, `${dateStr} ${to}`, dateStr, 3, now);
    }
  }
}

function listSchedules(ctx, query = {}) {
  ensureSchedules(7);
  const providerType = query.providerType ? V.oneOf(query.providerType, '服务类型', VALID_PROVIDER_TYPES) : '';
  const providerId = query.providerId ? V.int(query.providerId, '服务者 ID', { min: 1 }) : null;
  const dateStr = query.date ? V.str(query.date, '日期', { min: 10, max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ }) : '';
  let sql = 'SELECT * FROM schedules WHERE status = ?';
  const args = ['开放'];
  if (providerType) { sql += ' AND provider_type = ?'; args.push(providerType); }
  if (providerId) { sql += ' AND provider_id = ?'; args.push(providerId); }
  if (dateStr) { sql += ' AND date_str = ?'; args.push(dateStr); }
  sql += ' ORDER BY start_time, provider_type, provider_id LIMIT 200';
  return db.prepare(sql).all(...args).map((s) => Object.assign({}, s, {
    remaining: Math.max(0, s.capacity - s.booked),
    available: s.booked < s.capacity
  }));
}

const createBooking = transaction((ctx, body = {}) => {
  const serviceType = V.oneOf(body.serviceType || 'coach', '服务类型', VALID_PROVIDER_TYPES);
  const providerId = V.int(body.providerId, '服务者 ID', { min: 1 });
  const remark = V.str(body.remark || '', '备注', { max: 200 });
  const table = providerTable(serviceType);
  const provider = db.prepare(`SELECT * FROM ${table} WHERE id = ? AND enabled = 1`).get(providerId);
  if (!provider) throw notFound('服务者不存在或已停用');

  let schedule = body.schedule_id
    ? db.prepare('SELECT * FROM schedules WHERE id = ?').get(V.int(body.schedule_id, '排班 ID', { min: 1 }))
    : null;
  if (!schedule) {
    ensureSchedules(7);
    const startTime = V.time(body.start_time, '预约时间');
    schedule = db.prepare('SELECT * FROM schedules WHERE provider_type = ? AND provider_id = ? AND start_time = ?')
      .get(serviceType, providerId, startTime);
    if (!schedule) throw bad('该时段暂未开放，请选择排班时段');
  }
  if (schedule.provider_type !== serviceType || schedule.provider_id !== providerId) throw bad('排班与服务者不匹配');
  if (schedule.status !== '开放') throw conflict('该时段已关闭预约');
  if (new Date(schedule.start_time.replace(' ', 'T')).getTime() <= Date.now()) throw bad('不能预约已开始的时段');

  const changed = db.prepare(`
    UPDATE schedules SET booked = booked + 1 WHERE id = ? AND status = '开放' AND booked < capacity
  `).run(schedule.id).changes;
  if (changed !== 1) throw conflict('该时段名额已满');

  const dup = db.prepare(`
    SELECT id FROM bookings WHERE openid = ? AND service_type = ? AND provider_id = ? AND start_time = ? AND status = '已确认'
  `).get(ctx.openid, serviceType, providerId, schedule.start_time);
  if (dup) throw conflict('该时段已预约，请勿重复提交');

  // 数据库层唯一索引 + 事务双重防重复
  const info = db.prepare(`
    INSERT INTO bookings
      (openid, service_type, provider_id, provider_name, specialty, start_time, status, price,
       price_cents, amount_cents, order_no, schedule_id, remark, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, '已确认', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ctx.openid, serviceType, providerId, provider.name, provider.specialty, schedule.start_time,
    Number((provider.price_cents / 100).toFixed(2)), provider.price_cents, provider.price_cents,
    orderNo('BK'), schedule.id, remark, Date.now(), Date.now()
  );
  if (serviceType === 'coach') {
    db.prepare('UPDATE coaches SET left_quota = MAX(0, left_quota - 1) WHERE id = ?').run(providerId);
  }
  notify(ctx.openid, '预约成功', `已预约 ${provider.name}，时间 ${schedule.start_time}`, 'booking', 'booking', info.lastInsertRowid);
  logger.audit(db, ctx, 'booking.create', 'booking', info.lastInsertRowid, {
    serviceType, providerId, start_time: schedule.start_time, amount_cents: provider.price_cents
  });
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
});

const cancelBooking = transaction((ctx, id, reason = '') => {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!booking) throw notFound('预约不存在');
  if (booking.status !== '已确认') throw conflict('该预约当前状态无法取消');

  const hoursLeft = (new Date(booking.start_time.replace(' ', 'T')).getTime() - Date.now()) / 3600000;
  let penaltyCents = 0;
  if (hoursLeft < config.freeCancelHours) {
    penaltyCents = Math.round((booking.amount_cents || 0) * 0.2);
    const user = db.prepare('SELECT * FROM users WHERE openid = ?').get(ctx.openid);
    const balanceCents = Math.round((user.balance || 0) * 100);
    if (penaltyCents > balanceCents) {
      throw requirePayment(`距开始不足 ${config.freeCancelHours} 小时，取消需支付违约金 ¥${(penaltyCents / 100).toFixed(2)}，余额不足`);
    }
    const afterCents = balanceCents - penaltyCents;
    db.prepare('UPDATE users SET balance = ? WHERE openid = ?').run(afterCents / 100, ctx.openid);
    db.prepare(`
      INSERT INTO wallet_transactions (openid, type, amount_cents, balance_after_cents, ref_type, ref_id, remark, created_at)
      VALUES (?, '预约违约金', ?, ?, 'booking', ?, ?, ?)
    `).run(ctx.openid, -penaltyCents, afterCents, booking.id, '临近开始取消预约违约金', Date.now());
  }

  db.prepare("UPDATE bookings SET status = '已取消', cancel_reason = ?, updated_at = ? WHERE id = ?")
    .run(V.str(reason, '取消原因', { max: 200 }), Date.now(), id);
  if (booking.schedule_id) {
    db.prepare('UPDATE schedules SET booked = MAX(0, booked - 1) WHERE id = ?').run(booking.schedule_id);
  }
  if (booking.service_type === 'coach') {
    db.prepare('UPDATE coaches SET left_quota = left_quota + 1 WHERE id = ?').run(booking.provider_id);
  }
  notify(ctx.openid, '预约已取消', `已取消 ${booking.provider_name} ${booking.start_time} 的预约${penaltyCents ? `，扣除违约金 ¥${(penaltyCents / 100).toFixed(2)}` : ''}`, 'booking', 'booking', booking.id);
  logger.audit(db, ctx, 'booking.cancel', 'booking', id, { penaltyCents, reason });
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
});

const completeBooking = transaction((ctx, id) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (!booking) throw notFound('预约不存在');
  if (booking.status !== '已确认') throw conflict('仅已确认的预约可标记完成');
  db.prepare("UPDATE bookings SET status = '已完成', updated_at = ? WHERE id = ?").run(Date.now(), id);
  notify(booking.openid, '训练已完成', `${booking.provider_name} 的课程已结束，欢迎评价本次服务`, 'booking', 'booking', id);
  logger.audit(db, ctx, 'booking.complete', 'booking', id);
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
});

const reviewBooking = transaction((ctx, id, body = {}) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND openid = ?').get(id, ctx.openid);
  if (!booking) throw notFound('预约不存在');
  if (booking.status !== '已完成') throw conflict('课程完成后才能评价');
  const rating = V.int(body.rating, '评分', { min: 1, max: 5 });
  const content = V.str(body.content || '', '评价内容', { max: 500 });
  const exists = db.prepare('SELECT id FROM reviews WHERE booking_id = ?').get(id);
  if (exists) throw conflict('该预约已评价，不能重复评价');
  db.prepare(`
    INSERT INTO reviews (openid, booking_id, provider_type, provider_id, rating, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(ctx.openid, id, booking.service_type, booking.provider_id, rating, content, Date.now());
  db.prepare('UPDATE bookings SET rating = ?, review = ?, reviewed_at = ? WHERE id = ?').run(rating, content, Date.now(), id);
  logger.audit(db, ctx, 'booking.review', 'booking', id, { rating });
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
});

function listMyBookings(ctx, query = {}) {
  const status = query.status ? V.str(query.status, '状态', { max: 20 }) : '';
  let rows = db.prepare('SELECT * FROM bookings WHERE openid = ? ORDER BY created_at DESC, id DESC').all(ctx.openid);
  if (status && status !== '全部') rows = rows.filter((b) => b.status === status);
  return rows;
}

function listProviderReviews(query = {}) {
  const providerType = query.providerType || 'coach';
  const providerId = V.int(query.providerId, '服务者 ID', { min: 1 });
  return db.prepare(`
    SELECT r.rating, r.content, r.created_at, u.nickname
    FROM reviews r LEFT JOIN users u ON u.openid = r.openid
    WHERE r.provider_type = ? AND r.provider_id = ? ORDER BY r.created_at DESC LIMIT 50
  `).all(providerType, providerId);
}

module.exports = {
  VALID_PROVIDER_TYPES, providerTable, notify, ensureSchedules,
  listSchedules, createBooking, cancelBooking, completeBooking, reviewBooking,
  listMyBookings, listProviderReviews
};
