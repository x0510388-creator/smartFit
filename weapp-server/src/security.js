// 安全中间件：安全响应头、CORS 白名单、滑动窗口限流、幂等键、参数校验
const crypto = require('node:crypto');
const config = require('./config');
const { db } = require('./db');
const { bad, conflict, CODE } = require('./errors');

const MIME_TYPES = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml'
};

function applyHeaders(req, res, requestId) {
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  const origin = req.headers.origin;
  if (origin && (config.allowedOrigins.includes(origin) || config.allowedOrigins.includes('*'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  } else if (!origin && config.isDev) {
    // 小程序请求没有 Origin 头；浏览器本地调试时按白名单控制
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Token, Idempotency-Key, X-Request-Id');
  res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, X-Total-Count');
}

// 滑动窗口限流（内存实现，单进程部署适用；多实例应换 Redis）
class RateLimiter {
  constructor() { this.buckets = new Map(); }
  check(key, limit, windowMs) {
    const now = Date.now();
    const arr = (this.buckets.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= limit) {
      this.buckets.set(key, arr);
      return false;
    }
    arr.push(now);
    this.buckets.set(key, arr);
    if (this.buckets.size > 5000) {
      for (const [k, v] of this.buckets) if (v.length && now - v[v.length - 1] > windowMs) this.buckets.delete(k);
    }
    return true;
  }
}
const limiter = new RateLimiter();

// 幂等键：POST 请求携带 Idempotency-Key 时防重复提交
function beginIdempotency(ctx) {
  const key = ctx.headers['idempotency-key'];
  if (typeof key !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(key)) return null;
  const fullKey = ctx.openid ? `${ctx.openid}:${key}` : `${ctx.ip}:${key}`;
  try {
    db.prepare(`
      INSERT INTO idempotency_keys (key, openid, method, path, status, response_json, created_at)
      VALUES (?, ?, ?, ?, 0, '', ?)
    `).run(fullKey, ctx.openid || '', ctx.method, ctx.path, Date.now());
    return fullKey;
  } catch (_) {
    const row = db.prepare('SELECT status, response_json FROM idempotency_keys WHERE key = ?').get(fullKey);
    if (row && row.status === 0) throw conflict('相同请求正在处理中，请稍候');
    if (row && row.status === 200 && row.response_json) {
      const cached = { __idempotentReplay: true, ...JSON.parse(row.response_json) };
      return cached;
    }
    throw conflict('幂等键已被使用');
  }
}

function commitIdempotency(fullKey, status, payload) {
  if (!fullKey) return;
  db.prepare('UPDATE idempotency_keys SET status = ?, response_json = ? WHERE key = ?')
    .run(status, JSON.stringify(payload), fullKey);
}

function rollbackIdempotency(fullKey) {
  if (!fullKey) return;
  db.prepare('DELETE FROM idempotency_keys WHERE key = ?').run(fullKey);
}

// 参数校验工具
const V = {
  str(value, field, opts = {}) {
    const s = String(value == null ? '' : value).trim();
    const min = opts.min || 0;
    const max = opts.max || 200;
    if (s.length < min || s.length > max) throw bad(`${field}长度需在 ${min}-${max} 之间`);
    if (opts.pattern && !opts.pattern.test(s)) throw bad(`${field}格式不正确`);
    return s;
  },
  int(value, field, opts = {}) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < (opts.min == null ? 0 : opts.min) || n > (opts.max == null ? 1000000000 : opts.max)) {
      throw bad(`${field}必须是有效整数`);
    }
    return n;
  },
  cents(value, field, opts = {}) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < (opts.min == null ? 0 : opts.min) || n > (opts.max == null ? 100000000 : opts.max)) {
      throw bad(`${field}金额不合法`);
    }
    return n;
  },
  oneOf(value, field, allowed) {
    if (!allowed.includes(value)) throw bad(`${field}必须是：${allowed.join(' / ')}`);
    return value;
  },
  bool(value) {
    return value === true || value === 1 || value === '1' || value === 'true';
  },
  time(value, field = '时间') {
    const s = V.str(value, field, { min: 10, max: 30 });
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(-\d{2}:\d{2})?$/.test(s)) throw bad(`${field}格式应为 YYYY-MM-DD HH:mm`);
    if (Number.isNaN(Date.parse(s.replace(' ', 'T').slice(0, 16)))) throw bad(`${field}无效`);
    return s;
  }
};

function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function avatarSvg(text) {
  const char = (decodeURIComponent(text || '智').trim()[0] || '智').slice(0, 1);
  const palette = ['#10b981', '#2563eb', '#f59e0b', '#8b5cf6'];
  let sum = 0;
  for (const ch of char) sum += ch.charCodeAt(0);
  const bg = palette[sum % palette.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
  <rect width="200" height="200" rx="44" fill="${bg}"/>
  <text x="100" y="100" fill="#ffffff" font-size="88" font-family="sans-serif" text-anchor="middle" dominant-baseline="central">${escapeXml(char)}</text>
</svg>`;
}

// 校验上传文件魔数，防止伪装扩展名
function sniffUpload(buffer, ext) {
  const b = buffer;
  if (ext === 'png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (ext === 'jpg' || ext === 'jpeg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === 'gif') return b.subarray(0, 6).toString('ascii').startsWith('GIF8');
  if (ext === 'webp') return b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP';
  if (ext === 'mp4' || ext === 'mov' || ext === 'webm') {
    // ftyp / moov / mdat / RIFF / EBML
    const head = b.subarray(0, 16).toString('latin1');
    return /ftyp|moov|mdat|RIFF/.test(head) || (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3);
  }
  if (ext === 'svg') return b.subarray(0, 200).toString('utf8').includes('<svg');
  return false;
}

function orderNo(prefix) {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return prefix + ts + rand;
}

function maskOpenid(openid) {
  if (!openid) return '';
  if (openid.length <= 8) return openid.slice(0, 2) + '***';
  return openid.slice(0, 4) + '****' + openid.slice(-4);
}

module.exports = {
  MIME_TYPES, applyHeaders, limiter, beginIdempotency, commitIdempotency, rollbackIdempotency,
  V, avatarSvg, sniffUpload, orderNo, maskOpenid, CODE
};
