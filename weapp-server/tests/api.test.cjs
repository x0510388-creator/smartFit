// 企业级后端一体化回归测试（node:test，零第三方依赖）
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 39000 + Math.floor(Math.random() * 5000);
const BASE = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.join(os.tmpdir(), `zhiti-test-${process.pid}-${Date.now()}.db`);

let child;

async function api(method, p, body, token, extraHeaders = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, extraHeaders);
  if (token) headers['X-Token'] = token;
  const res = await fetch(BASE + p, {
    method,
    headers,
    body: body !== undefined && method !== 'GET' ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  return { status: res.status, headers: res.headers, ...data };
}

test.before(async () => {
  child = spawn(process.execPath, [path.join(ROOT, 'server.cjs')], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT), HOST: '127.0.0.1', DB_PATH,
      ADMIN_OPENIDS: 'dev_admin', DEV_OPENID: 'dev_local_user',
      RATE_WINDOW_MS: '60000', RATE_READ_MAX: '2000', RATE_WRITE_MAX: '1000'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  // 等待服务就绪
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('测试后端启动超时');
});

test.after(() => {
  if (child) child.kill('SIGTERM');
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB_PATH + suffix); } catch (_) {}
  }
});

test('健康检查与版本化迁移', async () => {
  const h = await api('GET', '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.code, 0);
  assert.equal(h.data.migrationVersion, 5);
  assert.ok(h.requestId);
});

test('登录鉴权、会话 token 与身份脱敏', async () => {
  const noAuth = await api('GET', '/api/user/profile');
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.code, 10002);

  const student = await api('POST', '/api/login', { devOpenid: 'user_student' });
  assert.equal(student.code, 0);
  assert.match(student.data.token, /^[a-f0-9]{64}$/);
  assert.equal(student.data.role, 'user');
  assert.equal(student.data.shortId, 'user****dent');

  const admin = await api('POST', '/api/login', { devOpenid: 'dev_admin' });
  assert.equal(admin.data.role, 'admin');

  const profile = await api('GET', '/api/user/profile', undefined, student.data.token);
  assert.equal(profile.data.openid, 'user_student');
  assert.equal(profile.data.role, 'user');
});

test('RBAC：普通用户禁止访问管理员接口与课程源修改', async () => {
  const student = await api('POST', '/api/login', { devOpenid: 'user_student' });
  const admin = await api('POST', '/api/login', { devOpenid: 'dev_admin' });
  const dashboardForbidden = await api('GET', '/api/admin/dashboard', undefined, student.data.token);
  assert.equal(dashboardForbidden.status, 403);
  const sourceForbidden = await api('POST', '/api/videos/1/source', { video_url: '/media/a.mp4' }, student.data.token);
  assert.equal(sourceForbidden.status, 403);
  const dashboardOk = await api('GET', '/api/admin/dashboard', undefined, admin.data.token);
  assert.equal(dashboardOk.code, 0);
  assert.equal(dashboardOk.data.coaches, 4);
});

test('排班预约：扣名额、防重复、幂等、取消回滚与评价', async () => {
  const student = await api('POST', '/api/login', { devOpenid: 'user_student' });
  const token = student.data.token;
  const schedules = await api('GET', '/api/schedules?providerType=coach&providerId=1', undefined, token);
  assert.ok(schedules.data.length >= 2);
  const slot = schedules.data.find((s) => s.available && s.start_time > new Date().toISOString().slice(0, 16));
  assert.ok(slot, '应存在未来可预约时段');

  const idemKey = 'test-booking-' + Date.now();
  const body = { serviceType: 'coach', providerId: 1, schedule_id: slot.id };
  const created = await api('POST', '/api/bookings', body, token, { 'Idempotency-Key': idemKey });
  assert.equal(created.code, 0);
  assert.equal(created.data.status, '已确认');
  assert.match(created.data.order_no, /^BK/);
  assert.ok(created.data.amount_cents > 0);

  const replay = await api('POST', '/api/bookings', body, token, { 'Idempotency-Key': idemKey });
  assert.equal(replay.code, 0);
  assert.equal(replay.data.id, created.data.id, '幂等键应返回同一预约');

  const dup = await api('POST', '/api/bookings', body, token);
  assert.equal(dup.status, 409);

  const afterBook = await api('GET', '/api/schedules?providerType=coach&providerId=1', undefined, token);
  const same = afterBook.data.find((s) => s.id === slot.id);
  assert.equal(same.booked, slot.booked + 1);

  const mine = await api('GET', '/api/my-bookings', undefined, token);
  assert.equal(mine.data.length, 1);

  const invalidReview = await api('POST', `/api/bookings/${created.data.id}/review`, { rating: 5, content: '很棒' }, token);
  assert.equal(invalidReview.status, 409, '已确认但未完成的预约不能评价');

  const canceled = await api('POST', `/api/bookings/${created.data.id}/cancel`, { reason: '行程变更' }, token);
  assert.equal(canceled.data.status, '已取消');
  const afterCancel = await api('GET', '/api/schedules?providerType=coach&providerId=1', undefined, token);
  assert.equal(afterCancel.data.find((s) => s.id === slot.id).booked, slot.booked);

  // 管理员标记完成 -> 学员评价
  const admin = await api('POST', '/api/login', { devOpenid: 'dev_admin' });
  const b2 = await api('POST', '/api/bookings', body, token);
  assert.equal(b2.code, 0);
  const done = await api('POST', `/api/admin/bookings/${b2.data.id}/complete`, {}, admin.data.token);
  assert.equal(done.data.status, '已完成');
  const reviewed = await api('POST', `/api/bookings/${b2.data.id}/review`, { rating: 5, content: '动作指导很细致' }, token);
  assert.equal(reviewed.data.rating, 5);
  const repeatReview = await api('POST', `/api/bookings/${b2.data.id}/review`, { rating: 4 }, token);
  assert.equal(repeatReview.status, 409);
});

test('越权访问：不能取消他人预约或查看他人订单', async () => {
  const a = await api('POST', '/api/login', { devOpenid: 'user_a' });
  const b = await api('POST', '/api/login', { devOpenid: 'user_b' });
  const slot = (await api('GET', '/api/schedules?providerType=coach&providerId=2', undefined, a.data.token)).data.find((s) => s.available);
  const booking = await api('POST', '/api/bookings', { serviceType: 'coach', providerId: 2, schedule_id: slot.id }, a.data.token);
  assert.equal(booking.code, 0);
  const otherCancel = await api('POST', `/api/bookings/${booking.data.id}/cancel`, {}, b.data.token);
  assert.equal(otherCancel.status, 404);
  const order = await api('POST', '/api/orders', { productId: 4, quantity: 1 }, a.data.token);
  assert.equal(order.code, 0);
  const otherOrder = await api('GET', `/api/orders/${order.data.id}`, undefined, b.data.token);
  assert.equal(otherOrder.status, 404);
});

test('钱包与订单：充值、购物车、库存扣减、支付与退款', async () => {
  const student = await api('POST', '/api/login', { devOpenid: 'user_shopper' });
  const token = student.data.token;

  const recharge = await api('POST', '/api/wallet/recharge', { amountCents: 100000, method: 'mock_wechat' }, token);
  assert.equal(recharge.code, 0);
  assert.equal(recharge.data.balanceCents, 100000);

  const cart = await api('POST', '/api/cart', { productId: 1, quantity: 2 }, token);
  assert.equal(cart.data.length, 1);
  const updated = await api('PUT', `/api/cart/${cart.data[0].id}`, { quantity: 3 }, token);
  assert.equal(updated.data[0].quantity, 3);

  const productsBefore = await api('GET', '/api/products', undefined, token);
  const stockBefore = productsBefore.data.find((p) => p.id === 1).stock;

  const order = await api('POST', '/api/orders', { fromCart: true, receiverName: '张三', receiverPhone: '13800138000', receiverAddress: '武汉洪山区' }, token);
  assert.equal(order.code, 0);
  assert.equal(order.data.status, '待支付');
  assert.equal(order.data.items.length, 1);
  assert.equal(order.data.items[0].quantity, 3);
  assert.equal(order.data.total_cents, 16900 * 3);

  const productsAfter = await api('GET', '/api/products', undefined, token);
  assert.equal(productsAfter.data.find((p) => p.id === 1).stock, stockBefore - 3);

  const emptyCart = await api('GET', '/api/cart', undefined, token);
  assert.equal(emptyCart.data.length, 0);

  const pay = await api('POST', `/api/orders/${order.data.id}/pay`, { method: 'balance' }, token);
  assert.equal(pay.data.status, '已支付');
  assert.ok(pay.data.transaction_id || pay.data.payment_method === 'balance');

  const wallet = await api('GET', '/api/wallet', undefined, token);
  assert.equal(wallet.data.balanceCents, 100000 - 16900 * 3);
  assert.ok(wallet.data.transactions.some((t) => t.type === '订单支付'));

  const canceled = await api('POST', `/api/orders/${order.data.id}/cancel`, { reason: '不想要了' }, token);
  assert.equal(canceled.data.status, '已退款');
  const walletAfterRefund = await api('GET', '/api/wallet', undefined, token);
  assert.equal(walletAfterRefund.data.balanceCents, 100000);
  const stockRestored = await api('GET', '/api/products', undefined, token);
  assert.equal(stockRestored.data.find((p) => p.id === 1).stock, stockBefore);

  // 再次下单 -> 模拟微信支付 -> 发货 -> 确认收货
  const o2 = await api('POST', '/api/orders', { productId: 2, quantity: 1 }, token);
  const paid2 = await api('POST', `/api/orders/${o2.data.id}/pay`, { method: 'mock_wechat' }, token);
  assert.equal(paid2.data.status, '已支付');
  assert.match(paid2.data.transaction_id, /^MOCK/);
  const admin = await api('POST', '/api/login', { devOpenid: 'dev_admin' });
  const shipped = await api('POST', `/api/admin/orders/${o2.data.id}/ship`, {}, admin.data.token);
  assert.equal(shipped.data.status, '待发货');
  const confirmed = await api('POST', `/api/orders/${o2.data.id}/confirm`, {}, token);
  assert.equal(confirmed.data.status, '已完成');
});

test('地址、收藏、通知、反馈与资料校验', async () => {
  const token = (await api('POST', '/api/login', { devOpenid: 'user_profile' })).data.token;
  const badPhone = await api('PUT', '/api/user/profile', { phone: '123' }, token);
  assert.equal(badPhone.status, 400);

  const profile = await api('PUT', '/api/user/profile', { nickname: '小明', phone: '13800138000', gender: '男' }, token);
  assert.equal(profile.data.nickname, '小明');

  const addr = await api('POST', '/api/addresses', { receiver: '小明', phone: '13800138000', province: '湖北', city: '武汉', detail: '光谷大道 1 号' }, token);
  assert.equal(addr.data.length, 1);
  assert.equal(addr.data[0].is_default, true);
  const addrUpdated = await api('PUT', `/api/addresses/${addr.data[0].id}`, { receiver: '小明改', phone: '13900139000', detail: '光谷大道 2 号' }, token);
  assert.equal(addrUpdated.data[0].receiver, '小明改');

  const fav = await api('POST', '/api/favorites', { targetType: 'coach', targetId: 1 }, token);
  assert.equal(fav.data.favorited, true);
  const favOff = await api('POST', '/api/favorites', { targetType: 'coach', targetId: 1 }, token);
  assert.equal(favOff.data.favorited, false);

  const feedback = await api('POST', '/api/feedback', { content: '希望增加更多课程' }, token);
  assert.equal(feedback.code, 0);
  const notes = await api('GET', '/api/notifications', undefined, token);
  assert.ok(notes.data.unread >= 1);
  await api('POST', '/api/notifications/all/read', {}, token);
  const notesRead = await api('GET', '/api/notifications', undefined, token);
  assert.equal(notesRead.data.unread, 0);

  const admin = (await api('POST', '/api/login', { devOpenid: 'dev_admin' })).data.token;
  const replied = await api('POST', `/api/admin/feedback/${feedback.data.id}/reply`, { reply: '已收到，正在规划' }, admin);
  assert.equal(replied.data.status, '已回复');
});

test('媒体上传安全、课程进度与管理员 CRUD', async () => {
  const admin = (await api('POST', '/api/login', { devOpenid: 'dev_admin' })).data.token;
  const student = (await api('POST', '/api/login', { devOpenid: 'user_content' })).data.token;

  const fake = await api('POST', '/api/upload', { ext: 'png', base64: Buffer.from('not-a-png').toString('base64') }, student);
  assert.equal(fake.status, 400, '魔数不匹配应拒绝');

  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('PNGDATA')]);
  const uploaded = await api('POST', '/api/upload', { ext: 'png', base64: png.toString('base64') }, student);
  assert.equal(uploaded.code, 0);
  const mediaRes = await fetch(BASE + uploaded.data.url);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get('content-type'), 'image/png');

  const video = await api('POST', '/api/videos/1/source', { video_url: uploaded.data.url }, admin);
  assert.equal(video.code, 0);

  const progress = await api('POST', '/api/videos/1/progress', { position_sec: 120, duration_sec: 600, completed: false }, student);
  assert.equal(progress.data.position_sec, 120);
  const p2 = await api('POST', '/api/videos/1/progress', { position_sec: 600, duration_sec: 600, completed: true }, student);
  assert.equal(p2.data.completed, 1);

  const product = await api('POST', '/api/admin/products', { name: '测试护腕', category: '防护用品', price_cents: 5900, stock: 12 }, admin);
  assert.equal(product.code, 0);
  const updated = await api('PUT', `/api/admin/products/${product.data.id}`, { name: '测试护腕 Pro', category: '防护用品', price_cents: 6900, stock: 10 }, admin);
  assert.equal(updated.data.price_cents, 6900);
  const toggled = await api('POST', `/api/admin/products/${product.data.id}/toggle`, { enabled: false }, admin);
  assert.equal(toggled.data.enabled, false);
  const logs = await api('GET', `/api/admin/inventory-logs?productId=${product.data.id}`, undefined, admin);
  assert.ok(logs.data.length >= 2);

  // SVG 转义防 XSS
  const svg = await fetch(BASE + '/api/avatar/' + encodeURIComponent('<script>'));
  const svgText = await svg.text();
  assert.ok(!svgText.includes('<script>'));
});

test('AI 动作库、训练记录与统计', async () => {
  const token = (await api('POST', '/api/login', { devOpenid: 'user_ai' })).data.token;
  const actions = await api('GET', '/api/ai/actions', undefined, token);
  assert.ok(actions.data.length >= 4);
  const session = await api('POST', '/api/ai/sessions', { action_id: actions.data[0].id, score: 92, duration_min: 18, summary: '动作标准' }, token);
  assert.equal(session.code, 0);
  assert.equal(session.data.action, actions.data[0].name);
  const stats = await api('GET', '/api/ai/stats', undefined, token);
  assert.equal(stats.data.totalSessions, 1);
  assert.equal(stats.data.avgScore, 92);
  assert.equal(stats.data.bestScore, 92);
});
