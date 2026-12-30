// 教练 / 康复师 / 商品 / 课程 / 训练计划 查询服务
const { db } = require('../db');
const { notFound } = require('../errors');
const { V } = require('../security');

function avatarFor(name) {
  return '/api/avatar/' + encodeURIComponent(name || '智');
}

function pageParams(query = {}) {
  const page = V.int(query.page || 1, '页码', { min: 1, max: 10000 });
  const pageSize = V.int(query.pageSize || 50, '每页条数', { min: 1, max: 100 });
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function applyPage(ctx, rows, p) {
  ctx.total = rows.length;
  ctx.page = p.page;
  ctx.pageSize = p.pageSize;
  return rows.slice(p.offset, p.offset + p.pageSize);
}

function listCoaches(ctx, query = {}) {
  const p = pageParams(query);
  const category = query.category && query.category !== '全部' ? String(query.category) : '';
  const keyword = query.keyword ? String(query.keyword).trim() : '';
  let rows = db.prepare('SELECT * FROM coaches WHERE enabled = 1 ORDER BY id').all();
  if (category) rows = rows.filter((r) => r.category === category);
  if (keyword) rows = rows.filter((r) => (r.name + r.specialty + r.tag).includes(keyword));
  // 评分 = 基础评分与真实评价均分结合
  const reviewRows = db.prepare('SELECT provider_id, AVG(rating) AS avg_rating, COUNT(*) AS cnt FROM reviews WHERE provider_type = ? GROUP BY provider_id').all('coach');
  const reviewMap = new Map(reviewRows.map((r) => [r.provider_id, r]));
  const mapped = rows.map((r) => {
    const rev = reviewMap.get(r.id);
    return {
      id: r.id, name: r.name, category: r.category, specialty: r.specialty,
      bio: r.bio, rating: rev ? Number(rev.avg_rating.toFixed(1)) : r.rating,
      reviewCount: rev ? rev.cnt : 0,
      price: Number((r.price_cents / 100).toFixed(2)), price_cents: r.price_cents,
      location: r.location, left_quota: r.left_quota, avatar: avatarFor(r.name),
      tag: r.tag, years: r.years, enabled: r.enabled
    };
  });
  return applyPage(ctx, mapped, p);
}

function listTherapists(ctx, query = {}) {
  const p = pageParams(query);
  const keyword = query.keyword ? String(query.keyword).trim() : '';
  let rows = db.prepare('SELECT * FROM therapists WHERE enabled = 1 ORDER BY id').all();
  if (keyword) rows = rows.filter((r) => (r.name + r.specialty + (r.hospital || '')).includes(keyword));
  const reviewRows = db.prepare('SELECT provider_id, AVG(rating) AS avg_rating, COUNT(*) AS cnt FROM reviews WHERE provider_type = ? GROUP BY provider_id').all('therapist');
  const reviewMap = new Map(reviewRows.map((r) => [r.provider_id, r]));
  const mapped = rows.map((r) => {
    const rev = reviewMap.get(r.id);
    return {
      id: r.id, name: r.name, specialty: r.specialty, hospital: r.hospital,
      bio: r.bio, years: r.years, rating: rev ? Number(rev.avg_rating.toFixed(1)) : 5.0,
      reviewCount: rev ? rev.cnt : 0,
      price: Number((r.price_cents / 100).toFixed(2)), price_cents: r.price_cents,
      location: r.location, tags: JSON.parse(r.tags || '[]'), avatar: avatarFor(r.name),
      enabled: r.enabled
    };
  });
  return applyPage(ctx, mapped, p);
}

function productView(r) {
  return {
    id: r.id, name: r.name, category: r.category,
    price: Number((r.price_cents / 100).toFixed(2)), price_cents: r.price_cents,
    image: r.image_url || '', image_text: r.image_text || r.name,
    description: r.description, stock: r.stock, sales_count: r.sales_count, enabled: r.enabled
  };
}

function listProducts(ctx, query = {}) {
  const p = pageParams(query);
  const category = query.category && query.category !== '全部' ? String(query.category) : '';
  const keyword = query.keyword ? String(query.keyword).trim() : '';
  let rows = db.prepare('SELECT * FROM products WHERE enabled = 1 ORDER BY id').all();
  if (category) rows = rows.filter((r) => r.category === category);
  if (keyword) rows = rows.filter((r) => (r.name + r.description).includes(keyword));
  return applyPage(ctx, rows.map(productView), p);
}

function getProduct(id) {
  const row = db.prepare('SELECT * FROM products WHERE id = ? AND enabled = 1').get(id);
  if (!row) throw notFound('商品不存在或已下架');
  return productView(row);
}

function videoView(r, ctx) {
  const progress = ctx && ctx.openid
    ? db.prepare('SELECT position_sec, duration_sec, completed FROM video_progress WHERE openid = ? AND video_id = ?').get(ctx.openid, r.id)
    : null;
  return {
    id: r.id, title: r.title, duration: r.duration, level: r.level,
    category: r.category, cover: r.cover || '', description: r.description || '',
    video_url: r.video_url || '', views: r.views, sort: r.sort,
    progress: progress || { position_sec: 0, duration_sec: 0, completed: 0 }
  };
}

function listVideos(ctx, query = {}) {
  const p = pageParams(query);
  const category = query.category && query.category !== '全部' ? String(query.category) : '';
  let rows = db.prepare('SELECT * FROM videos WHERE enabled = 1 ORDER BY sort, id').all();
  if (category) rows = rows.filter((r) => r.category === category);
  return applyPage(ctx, rows.map((r) => videoView(r, ctx)), p);
}

function getVideo(ctx, id) {
  const row = db.prepare('SELECT * FROM videos WHERE id = ? AND enabled = 1').get(id);
  if (!row) throw notFound('课程不存在');
  db.prepare('UPDATE videos SET views = views + 1 WHERE id = ?').run(id);
  return videoView(db.prepare('SELECT * FROM videos WHERE id = ?').get(id), ctx);
}

function getPlan(ctx) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const minutes = db.prepare('SELECT COALESCE(SUM(duration_min), 0) AS m FROM ai_sessions WHERE openid = ? AND created_at >= ?')
    .get(ctx.openid, startOfDay.getTime()).m;
  const dailyGoalMinutes = 45;
  return {
    planName: '21 天体能重塑计划',
    status: '进行中',
    dailyGoalMinutes,
    dailyGoalIntensity: '中等强度',
    completedMinutes: minutes,
    progressPercent: Math.min(100, Math.round((minutes / dailyGoalMinutes) * 100))
  };
}

module.exports = {
  avatarFor, pageParams, applyPage, productView, videoView,
  listCoaches, listTherapists, listProducts, getProduct, listVideos, getVideo, getPlan
};
