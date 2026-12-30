// 钱包与余额流水（金额统一以「分」记账，避免浮点误差）
const { db, transaction } = require('../db');
const { bad } = require('../errors');
const { V } = require('../security');
const logger = require('../logger');
const { notify } = require('./booking');

function balanceCents(openid) {
  const user = db.prepare('SELECT balance FROM users WHERE openid = ?').get(openid);
  return Math.round((user ? user.balance || 0 : 0) * 100);
}

const changeBalanceTx = transaction((openid, deltaCents, type, refType, refId, remark) => {
  const before = balanceCents(openid);
  const after = before + deltaCents;
  if (after < 0) return null;
  db.prepare('UPDATE users SET balance = ?, updated_at = ? WHERE openid = ?').run(after / 100, Date.now(), openid);
  const info = db.prepare(`
    INSERT INTO wallet_transactions (openid, type, amount_cents, balance_after_cents, ref_type, ref_id, remark, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(openid, type, deltaCents, after, refType || '', refId == null ? '' : String(refId), remark || '', Date.now());
  return db.prepare('SELECT * FROM wallet_transactions WHERE id = ?').get(info.lastInsertRowid);
});

const recharge = transaction((ctx, body = {}) => {
  const amountCents = V.cents(body.amountCents != null ? body.amountCents : Math.round(Number(body.amount || 0) * 100), '充值金额', { min: 100, max: 10000000 });
  const method = V.oneOf(body.method || 'mock_wechat', '支付方式', ['mock_wechat', 'balance']);
  const tx = changeBalanceTx(ctx.openid, amountCents, '充值', 'recharge', '', `模拟充值（${method}）`);
  notify(ctx.openid, '充值成功', `账户已充值 ¥${(amountCents / 100).toFixed(2)}`, 'wallet', 'wallet', tx.id);
  logger.audit(db, ctx, 'wallet.recharge', 'wallet', tx.id, { amountCents, method });
  return { balanceCents: balanceCents(ctx.openid), transaction: tx };
});

function getWallet(ctx, query = {}) {
  const page = V.int(query.page || 1, '页码', { min: 1, max: 10000 });
  const pageSize = V.int(query.pageSize || 20, '每页条数', { min: 1, max: 100 });
  const rows = db.prepare('SELECT * FROM wallet_transactions WHERE openid = ? ORDER BY id DESC').all(ctx.openid);
  const stats = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END), 0) AS income_cents,
      COALESCE(SUM(CASE WHEN amount_cents < 0 THEN -amount_cents ELSE 0 END), 0) AS expense_cents
    FROM wallet_transactions WHERE openid = ?
  `).get(ctx.openid);
  return {
    balanceCents: balanceCents(ctx.openid),
    balance: Number((balanceCents(ctx.openid) / 100).toFixed(2)),
    incomeCents: stats.income_cents,
    expenseCents: stats.expense_cents,
    total: rows.length,
    page,
    pageSize,
    transactions: rows.slice((page - 1) * pageSize, page * pageSize)
  };
}

module.exports = { balanceCents, changeBalanceTx, recharge, getWallet };
