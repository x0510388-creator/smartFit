// SQLite 在线热备份（使用 VACUUM INTO，保证一致性），保留最近 10 份
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../src/config');

const dir = path.join(config.root, 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.join(dir, `zhiti-${stamp}.db`);
const db = new DatabaseSync(config.dbPath);
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
db.close();

const files = fs.readdirSync(dir).filter((f) => /^zhiti-.*\.db$/.test(f)).sort().reverse();
for (const old of files.slice(10)) {
  try { fs.unlinkSync(path.join(dir, old)); } catch (_) {}
}
console.log(`备份完成: ${target}（保留最近 ${Math.min(files.length, 10)} 份）`);
