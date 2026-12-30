// 配置中心：所有环境变量集中读取、校验与默认值管理
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[m[1]] = value;
  }
}
loadEnv(path.join(ROOT, '.env'));

function intEnv(name, fallback, min, max) {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

const config = {
  root: ROOT,
  port: intEnv('PORT', 3000, 1, 65535),
  host: process.env.HOST || '127.0.0.1',
  appid: process.env.WEAPP_APPID || 'wx590e73cfa2fb264a',
  appsecret: process.env.WEAPP_APPSECRET || '',
  devOpenid: process.env.DEV_OPENID || 'dev_local_user',
  // 管理员 openid 白名单，逗号分隔；开发模式默认把 dev_local_user 设为管理员便于体验后台
  adminOpenids: (process.env.ADMIN_OPENIDS || (process.env.WEAPP_APPSECRET ? '' : 'dev_local_user'))
    .split(',').map((s) => s.trim()).filter(Boolean),
  dbPath: process.env.DB_PATH || path.join(ROOT, 'zhiti.db'),
  uploadDir: path.join(ROOT, 'uploads'),
  logDir: path.join(ROOT, 'logs'),
  maxUploadBytes: intEnv('MAX_UPLOAD_BYTES', 12 * 1024 * 1024, 1024, 50 * 1024 * 1024),
  maxBodyBytes: intEnv('MAX_BODY_BYTES', 16 * 1024 * 1024, 1024, 64 * 1024 * 1024),
  sessionTtlMs: intEnv('SESSION_TTL_DAYS', 30, 1, 365) * 24 * 60 * 60 * 1000,
  freeCancelHours: intEnv('FREE_CANCEL_HOURS', 2, 0, 72),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  rateLimit: {
    windowMs: intEnv('RATE_WINDOW_MS', 60000, 1000, 600000),
    readMax: intEnv('RATE_READ_MAX', 600, 10, 10000),
    writeMax: intEnv('RATE_WRITE_MAX', 180, 5, 5000),
    loginMax: intEnv('RATE_LOGIN_MAX', 30, 2, 500)
  },
  isDev: !process.env.WEAPP_APPSECRET
};

fs.mkdirSync(config.uploadDir, { recursive: true });
fs.mkdirSync(config.logDir, { recursive: true });

module.exports = config;
