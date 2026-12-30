// 结构化日志 + 操作审计
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

function today() {
  return new Date().toISOString().slice(0, 10);
}

function line(level, event, payload) {
  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(payload || {})
  };
  const text = JSON.stringify(record);
  console[level === 'ERROR' ? 'error' : level === 'WARN' ? 'warn' : 'log'](text);
  try {
    fs.appendFileSync(path.join(config.logDir, `app-${today()}.log`), text + '\n');
  } catch (_) {
    // 日志写入失败不阻断业务
  }
}

const logger = {
  info: (event, payload) => line('INFO', event, payload),
  warn: (event, payload) => line('WARN', event, payload),
  error: (event, payload) => line('ERROR', event, payload),
  audit(db, ctx, action, targetType, targetId, detail) {
    try {
      db.prepare(`
        INSERT INTO audit_logs (openid, actor_role, action, target_type, target_id, detail_json, ip, request_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        ctx.openid || '',
        ctx.role || 'anonymous',
        action,
        targetType || '',
        targetId == null ? '' : String(targetId),
        JSON.stringify(detail || {}),
        ctx.ip || '',
        ctx.requestId || '',
        Date.now()
      );
    } catch (err) {
      line('ERROR', 'audit_failed', { message: err.message, action });
    }
  }
};

module.exports = logger;
