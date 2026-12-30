// 统一路由分发与中间件链（鉴权、RBAC、限流、幂等、审计、统一响应）
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { db } = require('./db');
const { AppError, bad, unauthorized, forbidden, notFound, ok, fail, CODE } = require('./errors');
const {
  applyHeaders, limiter, beginIdempotency, commitIdempotency, rollbackIdempotency,
  V, avatarSvg, MIME_TYPES
} = require('./security');
const logger = require('./logger');

const auth = require('./services/auth');
const catalog = require('./services/catalog');
const booking = require('./services/booking');
const shop = require('./services/shop');
const wallet = require('./services/wallet');
const user = require('./services/user');
const content = require('./services/content');
const ai = require('./services/ai');
const admin = require('./services/admin');

const routes = [];
function route(method, pattern, handler, opts = {}) {
  routes.push({ method, pattern, handler, auth: opts.auth !== false, admin: !!opts.admin, rate: opts.rate || 'read' });
}

// ---------- 公开接口 ----------
route('GET', /^\/api\/health$/, (ctx) => ({
  ok: true, serverTime: new Date().toISOString(), devMode: config.isDev,
  appid: config.appid, version: '1.0.0', migrationVersion: db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v
}), { auth: false, rate: 'read' });

route('GET', /^\/api\/avatar\/(.+)$/, (ctx, m) => {
  ctx.rawResponse = true;
  ctx.res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  ctx.res.end(avatarSvg(m[1]));
  return null;
}, { auth: false, rate: 'read' });

route('POST', /^\/api\/login$/, (ctx) => auth.login(ctx, ctx.body), { auth: false, rate: 'login' });

// ---------- 认证与用户 ----------
route('POST', /^\/api\/logout$/, (ctx) => auth.logout(ctx), { rate: 'write' });
route('GET', /^\/api\/user\/profile$/, (ctx) => auth.getProfile(ctx));
route('PUT', /^\/api\/user\/profile$/, (ctx) => auth.updateProfile(ctx, ctx.body), { rate: 'write' });
route('GET', /^\/api\/user\/sessions$/, (ctx) => auth.listSessions(ctx));

// ---------- 目录与计划 ----------
route('GET', /^\/api\/coaches$/, (ctx) => catalog.listCoaches(ctx, ctx.query));
route('GET', /^\/api\/therapists$/, (ctx) => catalog.listTherapists(ctx, ctx.query));
route('GET', /^\/api\/products$/, (ctx) => catalog.listProducts(ctx, ctx.query));
route('GET', /^\/api\/videos$/, (ctx) => catalog.listVideos(ctx, ctx.query));
route('GET', /^\/api\/videos\/(\d+)$/, (ctx, m) => catalog.getVideo(ctx, Number(m[1])));
route('GET', /^\/api\/plan$/, (ctx) => catalog.getPlan(ctx));

// ---------- 排班与预约 ----------
route('GET', /^\/api\/schedules$/, (ctx) => booking.listSchedules(ctx, ctx.query));
route('GET', /^\/api\/my-bookings$/, (ctx) => booking.listMyBookings(ctx, ctx.query));
route('GET', /^\/api\/bookings\/reviews$/, (ctx) => booking.listProviderReviews(ctx.query));
route('POST', /^\/api\/bookings$/, (ctx) => booking.createBooking(ctx, ctx.body), { rate: 'write' });
route('POST', /^\/api\/bookings\/(\d+)\/cancel$/, (ctx, m) => booking.cancelBooking(ctx, Number(m[1]), ctx.body.reason || ''), { rate: 'write' });
route('POST', /^\/api\/bookings\/(\d+)\/review$/, (ctx, m) => booking.reviewBooking(ctx, Number(m[1]), ctx.body), { rate: 'write' });

// ---------- 购物车与订单 ----------
route('GET', /^\/api\/cart$/, (ctx) => shop.getCart(ctx));
route('POST', /^\/api\/cart$/, (ctx) => shop.addToCart(ctx, ctx.body), { rate: 'write' });
route('PUT', /^\/api\/cart\/(\d+)$/, (ctx, m) => shop.updateCartItem(ctx, Number(m[1]), ctx.body), { rate: 'write' });
route('DELETE', /^\/api\/cart\/(\d+)$/, (ctx, m) => shop.removeCartItem(ctx, Number(m[1])), { rate: 'write' });
route('GET', /^\/api\/orders$/, (ctx) => shop.listOrders(ctx, ctx.query));
route('GET', /^\/api\/orders\/(\d+)$/, (ctx, m) => shop.getOrder(ctx, Number(m[1])));
route('POST', /^\/api\/orders$/, (ctx) => shop.createOrder(ctx, ctx.body), { rate: 'write' });
route('POST', /^\/api\/orders\/(\d+)\/pay$/, (ctx, m) => shop.payOrder(ctx, Number(m[1]), ctx.body), { rate: 'write' });
route('POST', /^\/api\/orders\/(\d+)\/cancel$/, (ctx, m) => shop.cancelOrder(ctx, Number(m[1]), ctx.body), { rate: 'write' });
route('POST', /^\/api\/orders\/(\d+)\/confirm$/, (ctx, m) => shop.confirmReceipt(ctx, Number(m[1])), { rate: 'write' });

// ---------- 钱包 ----------
route('GET', /^\/api\/wallet$/, (ctx) => wallet.getWallet(ctx, ctx.query));
route('POST', /^\/api\/wallet\/recharge$/, (ctx) => wallet.recharge(ctx, ctx.body), { rate: 'write' });

// ---------- 用户扩展 ----------
route('GET', /^\/api\/addresses$/, (ctx) => user.listAddresses(ctx));
route('POST', /^\/api\/addresses$/, (ctx) => user.saveAddress(ctx, ctx.body), { rate: 'write' });
route('PUT', /^\/api\/addresses\/(\d+)$/, (ctx, m) => user.saveAddress(ctx, Object.assign({}, ctx.body, { id: Number(m[1]) })), { rate: 'write' });
route('DELETE', /^\/api\/addresses\/(\d+)$/, (ctx, m) => user.deleteAddress(ctx, Number(m[1])), { rate: 'write' });
route('GET', /^\/api\/favorites$/, (ctx) => user.listFavorites(ctx, ctx.query));
route('POST', /^\/api\/favorites$/, (ctx) => user.toggleFavorite(ctx, ctx.body), { rate: 'write' });
route('GET', /^\/api\/notifications$/, (ctx) => user.listNotifications(ctx, ctx.query));
route('POST', /^\/api\/notifications\/(\d+|all)\/read$/, (ctx, m) => user.markNotificationRead(ctx, m[1]), { rate: 'write' });
route('POST', /^\/api\/feedback$/, (ctx) => user.submitFeedback(ctx, ctx.body), { rate: 'write' });
route('GET', /^\/api\/feedback\/mine$/, (ctx) => user.listMyFeedback(ctx));

// ---------- 媒体与课程进度 ----------
route('POST', /^\/api\/upload$/, (ctx) => content.uploadMedia(ctx, ctx.body), { rate: 'write' });
route('POST', /^\/api\/videos\/(\d+)\/source$/, (ctx, m) => content.setVideoSource(ctx, Number(m[1]), ctx.body), { admin: true, rate: 'write' });
route('GET', /^\/api\/video-progress$/, (ctx) => content.listProgress(ctx));
route('GET', /^\/api\/videos\/(\d+)\/progress$/, (ctx, m) => {
  return db.prepare('SELECT * FROM video_progress WHERE openid = ? AND video_id = ?').get(ctx.openid, Number(m[1])) || { position_sec: 0, duration_sec: 0, completed: 0 };
});
route('POST', /^\/api\/videos\/(\d+)\/progress$/, (ctx, m) => content.saveProgress(ctx, Number(m[1]), ctx.body), { rate: 'write' });

// ---------- AI 训练 ----------
route('GET', /^\/api\/ai\/actions$/, () => ai.listActions());
route('POST', /^\/api\/ai\/sessions$/, (ctx) => ai.saveSession(ctx, ctx.body), { rate: 'write' });
route('GET', /^\/api\/ai\/sessions$/, (ctx) => ai.listSessions(ctx, ctx.query));
route('GET', /^\/api\/ai\/stats$/, (ctx) => ai.getStats(ctx));

// ---------- 管理后台（严格 RBAC） ----------
route('GET', /^\/api\/admin\/dashboard$/, () => admin.dashboard(), { admin: true });
route('GET', /^\/api\/admin\/(coaches|therapists|products|videos|bookings|orders|feedback|users|audit-logs|inventory-logs)$/, (ctx, m) => {
  const k = m[1];
  if (k === 'coaches') return admin.listResources('coach');
  if (k === 'therapists') return admin.listResources('therapist');
  if (k === 'products') return admin.listResources('product');
  if (k === 'videos') return admin.listResources('video');
  if (k === 'bookings') return admin.listBookings(ctx.query);
  if (k === 'orders') return admin.listOrders(ctx.query);
  if (k === 'feedback') return admin.listFeedback();
  if (k === 'users') return admin.listUsers(ctx.query);
  if (k === 'audit-logs') return admin.listAuditLogs(ctx.query);
  return admin.listInventoryLogs(ctx.query);
}, { admin: true });

route('POST', /^\/api\/admin\/(coaches|therapists|products|videos)$/, (ctx, m) => {
  const k = m[1];
  if (k === 'coaches') return admin.upsertCoach(ctx, ctx.body);
  if (k === 'therapists') return admin.upsertTherapist(ctx, ctx.body);
  if (k === 'products') return admin.upsertProduct(ctx, ctx.body);
  return admin.upsertVideo(ctx, ctx.body);
}, { admin: true, rate: 'write' });

route('PUT', /^\/api\/admin\/(coaches|therapists|products|videos)\/(\d+)$/, (ctx, m) => {
  const payload = Object.assign({}, ctx.body, { id: Number(m[2]) });
  if (m[1] === 'coaches') return admin.upsertCoach(ctx, payload);
  if (m[1] === 'therapists') return admin.upsertTherapist(ctx, payload);
  if (m[1] === 'products') return admin.upsertProduct(ctx, payload);
  return admin.upsertVideo(ctx, payload);
}, { admin: true, rate: 'write' });

route('POST', /^\/api\/admin\/(coaches|therapists|products|videos)\/(\d+)\/toggle$/, (ctx, m) =>
  admin.toggleResource(ctx, m[1].replace(/s$/, ''), Number(m[2]), ctx.body.enabled !== false),
{ admin: true, rate: 'write' });

route('POST', /^\/api\/admin\/orders\/(\d+)\/ship$/, (ctx, m) => shop.shipOrder(ctx, Number(m[1])), { admin: true, rate: 'write' });
route('POST', /^\/api\/admin\/bookings\/(\d+)\/complete$/, (ctx, m) => booking.completeBooking(ctx, Number(m[1])), { admin: true, rate: 'write' });
route('POST', /^\/api\/admin\/feedback\/(\d+)\/reply$/, (ctx, m) => admin.replyFeedback(ctx, Number(m[1]), ctx.body), { admin: true, rate: 'write' });

// ---------- 媒体静态服务 ----------
function serveMedia(req, res, pathname) {
  const name = pathname.slice('/media/'.length);
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) throw bad('非法文件名');
  const file = path.join(config.uploadDir, name);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw notFound('文件不存在');
  const ext = path.extname(name).toLowerCase();
  const stat = fs.statSync(file);
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff'
  };
  const range = req.headers.range;
  if (range) {
    const m = range.match(/^bytes=(\d+)-(\d*)$/);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      if (start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        return res.end();
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
  }
  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  return fs.createReadStream(file).pipe(res);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      raw += chunk;
      if (raw.length > config.maxBodyBytes) {
        aborted = true;
        reject(new AppError('请求体过大', 413, CODE.PARAM_INVALID));
      }
    });
    req.on('end', () => {
      if (aborted) return;
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (_) { reject(bad('JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE']);

async function handle(req, res) {
  const requestId = (req.headers['x-request-id'] && /^[A-Za-z0-9_-]{4,64}$/.test(req.headers['x-request-id']))
    ? req.headers['x-request-id']
    : require('node:crypto').randomBytes(6).toString('hex');
  applyHeaders(req, res, requestId);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;
  const method = req.method.toUpperCase();
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const ctx = {
    req, res, method, path: pathname, query: Object.fromEntries(url.searchParams),
    headers: req.headers, ip, userAgent: req.headers['user-agent'] || '', requestId,
    openid: '', role: 'anonymous', body: {}
  };

  const started = Date.now();
  try {
    if (method === 'GET' && pathname.startsWith('/media/')) return serveMedia(req, res, pathname);

    if (!ALLOWED_METHODS.has(method)) throw bad('不支持的请求方法');
    const limitType = pathname === '/api/login' ? 'loginMax' : (method === 'GET' ? 'readMax' : 'writeMax');
    const limitKey = `${limitType}:${ip}`;
    if (!limiter.check(limitKey, config.rateLimit[limitType], config.rateLimit.windowMs)) {
      fail(res, Object.assign(new Error('请求过于频繁，请稍后再试'), { status: 429, code: CODE.RATE_LIMITED }), requestId);
      logger.warn('rate_limited', { ip, path: pathname, requestId });
      return;
    }

    const def = routes.find((r) => r.method === method && r.pattern.test(pathname));
    if (!def) throw notFound('接口不存在: ' + pathname);

    ctx.body = ['POST', 'PUT', 'DELETE'].includes(method) ? await readBody(req) : {};

    // token 鉴权
    if (def.auth) {
      const token = req.headers['x-token'];
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw unauthorized();
      const row = db.prepare(`
        SELECT s.openid, s.expires_at, u.role, u.status FROM sessions s
        LEFT JOIN users u ON u.openid = s.openid WHERE s.token = ?
      `).get(token);
      if (!row || row.expires_at < Date.now()) throw unauthorized();
      if (row.status && row.status !== 'active') throw forbidden('账号已被禁用');
      ctx.openid = row.openid;
      ctx.role = config.adminOpenids.includes(row.openid) ? 'admin' : (row.role || 'user');
      db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token = ?').run(Date.now(), token);
    } else {
      const token = req.headers['x-token'];
      if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
        const row = db.prepare('SELECT openid, role FROM sessions WHERE token = ? AND expires_at > ?').get(token, Date.now());
        if (row) {
          ctx.openid = row.openid;
          ctx.role = config.adminOpenids.includes(row.openid) ? 'admin' : (row.role || 'user');
        }
      }
    }

    if (def.admin && ctx.role !== 'admin') {
      logger.audit(db, ctx, 'security.forbidden', 'api', pathname, { role: ctx.role });
      throw forbidden('需要管理员权限');
    }

    // 幂等检查（仅写操作）
    let idemKey = null;
    if (['POST', 'PUT', 'DELETE'].includes(method)) {
      const idemResult = beginIdempotency(ctx);
      if (idemResult && idemResult.__idempotentReplay) {
        logger.info('idempotent_replay', { path: pathname, requestId });
        return ok(res, idemResult.data, requestId);
      }
      idemKey = idemResult;
    }

    try {
      const match = pathname.match(def.pattern);
      const result = await def.handler(ctx, match);
      if (ctx.rawResponse) return;
      if (ctx.total != null) res.setHeader('X-Total-Count', String(ctx.total));
      if (idemKey && typeof idemKey === 'string') commitIdempotency(idemKey, 200, { code: CODE.SUCCESS, message: 'ok', data: result });
      ok(res, result, requestId);
      logger.info('api_request', {
        method, path: pathname, status: 200, role: ctx.role,
        durationMs: Date.now() - started, requestId
      });
    } catch (err) {
      rollbackIdempotency(idemKey);
      throw err;
    }
  } catch (err) {
    logger.warn('api_error', {
      method, path: pathname, status: err.status || 500, message: err.message, requestId,
      durationMs: Date.now() - started
    });
    fail(res, err, requestId);
  }
}

module.exports = { handle, routes };
