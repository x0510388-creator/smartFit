// AI 训练动作库、训练记录与统计服务
const { db, transaction } = require('../db');
const { bad, notFound } = require('../errors');
const { V } = require('../security');
const logger = require('../logger');
const { notify } = require('./booking');

function listActions() {
  return db.prepare('SELECT * FROM ai_actions WHERE enabled = 1 ORDER BY id').all();
}

const saveSession = transaction((ctx, body = {}) => {
  let action = V.str(body.action || '', '训练动作', { max: 50 });
  let actionId = body.action_id ? V.int(body.action_id, '动作 ID', { min: 1 }) : null;
  if (actionId) {
    const row = db.prepare('SELECT * FROM ai_actions WHERE id = ? AND enabled = 1').get(actionId);
    if (!row) throw notFound('动作不存在');
    action = row.name;
  }
  if (!action) action = '自由训练';
  const score = V.int(body.score || 0, '评分', { min: 0, max: 100 });
  const summary = V.str(body.summary || '', '训练建议', { max: 500 });
  const durationMin = V.int(body.duration_min || 0, '训练时长', { min: 0, max: 300 });
  const info = db.prepare(`
    INSERT INTO ai_sessions (openid, action, score, summary, duration_min, action_id, duration_sec, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, '已完成', ?)
  `).run(ctx.openid, action, score, summary, durationMin, actionId, durationMin * 60, Date.now());
  if (score >= 85) {
    notify(ctx.openid, '训练表现优秀', `「${action}」本次评分 ${score} 分，继续保持！`, 'ai', 'ai_session', info.lastInsertRowid);
  }
  logger.audit(db, ctx, 'ai.session', 'ai_session', info.lastInsertRowid, { action, score, durationMin });
  return db.prepare('SELECT * FROM ai_sessions WHERE id = ?').get(info.lastInsertRowid);
});

function listSessions(ctx, query = {}) {
  const limit = V.int(query.limit || 30, '条数', { min: 1, max: 100 });
  return db.prepare('SELECT * FROM ai_sessions WHERE openid = ? ORDER BY id DESC LIMIT ?').all(ctx.openid, limit);
}

function getStats(ctx) {
  const rows = db.prepare('SELECT * FROM ai_sessions WHERE openid = ? ORDER BY id DESC LIMIT 200').all(ctx.openid);
  const total = rows.length;
  const avgScore = total ? Math.round(rows.reduce((s, r) => s + r.score, 0) / total) : 0;
  const totalMinutes = rows.reduce((s, r) => s + (r.duration_min || 0), 0);
  const byAction = {};
  const byDay = {};
  for (const r of rows) {
    const a = byAction[r.action] || { action: r.action, count: 0, totalScore: 0 };
    a.count++;
    a.totalScore += r.score;
    byAction[r.action] = a;
    const day = new Date(r.created_at).toISOString().slice(0, 10);
    byDay[day] = (byDay[day] || 0) + (r.duration_min || 0);
  }
  return {
    totalSessions: total,
    avgScore,
    totalMinutes,
    bestScore: total ? Math.max(...rows.map((r) => r.score)) : 0,
    byAction: Object.values(byAction).map((a) => ({ action: a.action, count: a.count, avgScore: Math.round(a.totalScore / a.count) })),
    dailyMinutes: Object.entries(byDay).sort((a, b) => a[0].localeCompare(b[0])).slice(-7).map(([date, minutes]) => ({ date, minutes }))
  };
}

module.exports = { listActions, saveSession, listSessions, getStats };
