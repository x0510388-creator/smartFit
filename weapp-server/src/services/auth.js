// 认证与用户身份服务
const crypto = require('node:crypto');
const config = require('../config');
const { db, transaction } = require('../db');
const { bad, unauthorized, forbidden } = require('../errors');
const { V, maskOpenid } = require('../security');
const logger = require('../logger');

function ensureUser(openid) {
  db.prepare('INSERT OR IGNORE INTO users (openid, created_at) VALUES (?, ?)').run(openid, Date.now());
  if (config.adminOpenids.includes(openid)) {
    db.prepare("UPDATE users SET role = 'admin' WHERE openid = ?").run(openid);
  }
  return db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
}

function createSession(openid, userAgent) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(`
    INSERT INTO sessions (token, openid, created_at, expires_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(token, openid, now, now + config.sessionTtlMs, now);
  if (userAgent) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token = ?').run(now, token);
  return token;
}

function userView(user) {
  return {
    openid: user.openid,
    shortId: maskOpenid(user.openid),
    nickname: user.nickname,
    avatarUrl: user.avatar_url || '',
    memberLevel: user.member_level,
    memberPoints: user.member_points,
    balance: Number((user.balance || 0).toFixed(2)),
    balanceCents: Math.round((user.balance || 0) * 100),
    phone: user.phone || '',
    gender: user.gender || '',
    role: user.role || 'user',
    status: user.status || 'active'
  };
}

async function login(ctx, body = {}) {
  let openid = config.devOpenid;
  let isDevLogin = true;
  if (config.appsecret) {
    const code = V.str(body.code, '登录 code', { min: 1, max: 128 });
    const wxUrl = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(config.appid)}`
      + `&secret=${encodeURIComponent(config.appsecret)}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let wxData;
    try {
      const wxRes = awaitFetchWithAbort(wxUrl, controller.signal);
      wxData = await wxRes.json();
    } finally {
      clearTimeout(timer);
    }
    if (!wxData.openid) throw unauthorized(wxData.errmsg || '微信登录失败');
    openid = wxData.openid;
    isDevLogin = false;
  } else if (body.devOpenid && /^[a-zA-Z0-9_-]{3,64}$/.test(body.devOpenid)) {
    openid = body.devOpenid;
  }
  const user = ensureUser(openid);
  if (user.status !== 'active') throw forbidden('账号已被禁用');
  const token = createSession(openid, ctx.userAgent);
  logger.info('user_login', { openid, isDevLogin, role: user.role, requestId: ctx.requestId });
  return Object.assign(userView(user), { token, isDevLogin });
}

function awaitFetchWithAbort(url, signal) {
  return fetch(url, { signal });
}

function getProfile(ctx) {
  const user = ensureUser(ctx.openid);
  const bookingCount = db.prepare("SELECT COUNT(*) AS c FROM bookings WHERE openid = ? AND status = '已确认'").get(ctx.openid).c;
  const totalMinutes = db.prepare('SELECT COALESCE(SUM(duration_min), 0) AS m FROM ai_sessions WHERE openid = ?').get(ctx.openid).m;
  const unreadCount = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE openid = ? AND is_read = 0').get(ctx.openid).c;
  return Object.assign(userView(user), { bookingCount, totalMinutes, unreadCount });
}

function updateProfile(ctx, body) {
  const user = ensureUser(ctx.openid);
  const nickname = body.nickname !== undefined ? V.str(body.nickname, '昵称', { min: 1, max: 30 }) : user.nickname;
  const phone = body.phone !== undefined ? V.str(body.phone, '手机号', { max: 20, pattern: /^1\d{10}$/ }) : user.phone;
  const gender = body.gender !== undefined ? V.oneOf(body.gender, '性别', ['', '男', '女', '保密']) : user.gender;
  const avatarUrl = body.avatarUrl !== undefined ? V.str(body.avatarUrl, '头像地址', { max: 300 }) : user.avatar_url;
  if (avatarUrl && !/^(\/media\/|https?:\/\/)/.test(avatarUrl)) throw bad('头像地址必须为 /media/ 或 http(s) 地址');
  db.prepare('UPDATE users SET nickname = ?, phone = ?, gender = ?, avatar_url = ?, updated_at = ? WHERE openid = ?')
    .run(nickname, phone, gender, avatarUrl, Date.now(), ctx.openid);
  logger.audit(db, ctx, 'profile.update', 'user', ctx.openid, { nickname, hasPhone: !!phone });
  return getProfile(ctx);
}

function logout(ctx) {
  const token = ctx.headers['x-token'];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ? AND openid = ?').run(token, ctx.openid);
  logger.audit(db, ctx, 'auth.logout', 'user', ctx.openid);
  return { loggedOut: true };
}

function listSessions(ctx) {
  return db.prepare(`
    SELECT token, created_at, expires_at, last_seen_at FROM sessions
    WHERE openid = ? AND expires_at > ? ORDER BY last_seen_at DESC
  `).all(ctx.openid, Date.now()).map((s) => ({
    tokenPrefix: s.token.slice(0, 8) + '****',
    createdAt: s.created_at,
    expiresAt: s.expires_at,
    lastSeenAt: s.last_seen_at
  }));
}

module.exports = { ensureUser, createSession, userView, login, getProfile, updateProfile, logout, listSessions };
