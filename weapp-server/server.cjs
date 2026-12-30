// 智体私教 · 企业级本地后端入口（Node 22 内置 http + node:sqlite，零第三方依赖）
// 启动：node server.cjs   默认监听 http://127.0.0.1:3000
const http = require('node:http');
const config = require('./src/config');
const { db } = require('./src/db');
const { handle } = require('./src/routes');
const logger = require('./src/logger');

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    logger.error('server_unhandled', { message: err.message, stack: err.stack });
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 10500, message: '服务器内部错误' }));
    }
  });
});

server.listen(config.port, config.host, () => {
  logger.info('server_started', {
    url: `http://${config.host}:${config.port}`,
    loginMode: config.isDev ? 'dev' : 'wechat',
    admins: config.adminOpenids.length,
    db: config.dbPath
  });
  console.log(`智体私教企业级后端已启动: http://${config.host}:${config.port}`);
  console.log(`登录模式: ${config.isDev ? '本地开发登录（无需 AppSecret）' : '微信真实登录（code2Session）'}`);
  console.log(`管理员 openid: ${config.adminOpenids.join(', ') || '未配置（真实登录下需在 .env 设置 ADMIN_OPENIDS）'}`);
  console.log(`数据库: ${config.dbPath}`);
  console.log(`媒体目录: ${config.uploadDir}`);
});

function shutdown(signal) {
  logger.info('server_shutdown', { signal });
  server.close(() => {
    try { db.close(); } catch (_) {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = { server, db };
