// 智体私教 · 本地零依赖后端（Node 22 内置 http + node:sqlite）
// 启动：node server.cjs   默认监听 http://127.0.0.1:3000
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || process.env[m[1]]) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[m[1]] = value;
  }
}
loadEnv();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const APPID = process.env.WEAPP_APPID || 'wx590e73cfa2fb264a';
const APPSECRET = process.env.WEAPP_APPSECRET || '';
const DEV_OPENID = 'dev_local_user'; // 未配置 AppSecret 时使用的本地开发身份
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12MB，足够小程序上传教学短视频
const MIME_TYPES = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml'
};

const db = new DatabaseSync(path.join(__dirname, 'zhiti.db'));
db.exec('PRAGMA foreign_keys = ON;');

function transaction(fn) {
  return (...args) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(...args);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    openid TEXT PRIMARY KEY,
    nickname TEXT NOT NULL DEFAULT '智体学员',
    avatar_url TEXT DEFAULT '',
    member_level TEXT DEFAULT 'Silver',
    balance REAL DEFAULT 0,
    phone TEXT DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS coaches (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    specialty TEXT NOT NULL,
    bio TEXT,
    rating REAL DEFAULT 5.0,
    price INTEGER NOT NULL,
    location TEXT,
    left_quota INTEGER NOT NULL DEFAULT 3,
    avatar TEXT,
    tag TEXT,
    enabled INTEGER DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS therapists (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    hospital TEXT,
    bio TEXT,
    years INTEGER,
    price INTEGER NOT NULL,
    location TEXT,
    avatar_text TEXT,
    tags TEXT,
    enabled INTEGER DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    image_text TEXT,
    description TEXT,
    stock INTEGER DEFAULT 99,
    enabled INTEGER DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    duration INTEGER NOT NULL,
    level TEXT NOT NULL,
    video_url TEXT,
    sort INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    openid TEXT NOT NULL,
    service_type TEXT NOT NULL,
    provider_id INTEGER NOT NULL,
    provider_name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    start_time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '已确认',
    price INTEGER NOT NULL,
    remark TEXT DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bookings_openid ON bookings(openid);
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    openid TEXT NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    price REAL NOT NULL,
    status TEXT NOT NULL DEFAULT '待发货',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    openid TEXT NOT NULL,
    action TEXT NOT NULL DEFAULT '深蹲',
    score INTEGER DEFAULT 0,
    summary TEXT DEFAULT '',
    duration_min INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    openid TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    openid TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_openid ON sessions(openid);
`);

// 把小程序原有的 mock 数据导入数据库，仅首次执行
const seed = transaction(() => {
  const coachCount = db.prepare('SELECT COUNT(*) AS c FROM coaches').get().c;
  if (coachCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO coaches (id, name, category, specialty, bio, rating, price, location, left_quota, avatar, tag)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const coaches = [
      [1, '张教练', '球类', '篮球 / 体能', '前职业球员，10 年青训经验，擅长青少年基础技术与体能提升。', 4.9, 99, '武汉', 2, '/api/avatar/' + encodeURIComponent('张教练'), '青训专家'],
      [2, '李教练', '体适能', '体态调整 / 拉伸恢复', '专注体态改善与恢复训练，让你把动作做扎实、更稳更安全。', 4.8, 99, '武汉', 4, '/api/avatar/' + encodeURIComponent('李教练'), '体态改善'],
      [3, '王教练', '体育中考', '中考冲刺 / 体能专项', '多年中考带教经验，熟悉各项目评分标准与提分策略。', 5.0, 99, '武汉', 3, '/api/avatar/' + encodeURIComponent('王教练'), '中考冲刺'],
      [4, '赵教练', '体育高考', '力量速度 / 高考体能', '专注高考体能提升，强化力量与速度，提升稳定发挥能力。', 4.9, 99, '武汉', 1, '/api/avatar/' + encodeURIComponent('赵教练'), '减脂专家']
    ];
    coaches.forEach((row) => stmt.run(...row));
  }

  const therapistCount = db.prepare('SELECT COUNT(*) AS c FROM therapists').get().c;
  if (therapistCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO therapists (id, name, specialty, hospital, bio, years, price, location, avatar_text, tags)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const therapists = [
      [201, '周老师', '运动康复 / 关节功能恢复', '运动医学中心', '前运动医学科主治医师，擅长膝关节、踝关节运动损伤后的康复训练方案制定。', 10, 199, '武汉 · 运动康复中心', '周', JSON.stringify(['膝关节', '韧带损伤', '跑步伤'])],
      [202, '陈老师', '肩颈/腰背慢性疼痛康复', '康复专科诊所', '毕业于康复治疗学专业，擅长久坐人群肩颈、腰背疼痛的评估与干预。', 7, 199, '武汉 · 康复门诊部', '陈', JSON.stringify(['肩颈酸痛', '腰背不适', '久坐办公'])],
      [203, '刘老师', '少儿姿势矫正 / 脊柱侧弯干预', '儿童康复中心', '长期关注青少年脊柱健康，擅长圆肩驼背、扁平足等体态问题的综合评估与训练。', 8, 199, '武汉 · 儿童康复中心', '刘', JSON.stringify(['体态矫正', '脊柱侧弯', '青少年'])]
    ];
    therapists.forEach((row) => stmt.run(...row));
  }

  const productCount = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  if (productCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO products (id, name, category, price, image_text, description, stock)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const products = [
      [1, '可调节哑铃套装（20kg）', '运动器材', 169, '哑铃', '居家力量训练标配，占地小、重量可调，适合从入门到进阶。', 20],
      [2, '专业护膝（加强款）', '防护用品', 129, '护膝', '适合跑步和球类运动，减缓膝关节压力，提供侧向稳定。', 35],
      [3, '乳清蛋白粉（巧克力味）', '运动营养', 199, '蛋白', '高蛋白补充，训练后快速补给，帮助恢复。', 18],
      [4, '高弹瑜伽垫', '运动器材', 99, '瑜伽垫', '环保材质，防滑耐用，适合瑜伽、普拉提等训练。', 50]
    ];
    products.forEach((row) => stmt.run(...row));
  }

  const videoCount = db.prepare('SELECT COUNT(*) AS c FROM videos').get().c;
  if (videoCount === 0) {
    const stmt = db.prepare('INSERT INTO videos (id, title, duration, level, video_url, sort) VALUES (?, ?, ?, ?, ?, ?)');
    [[1, '体能热身与呼吸', 10, '入门'], [2, '核心激活（平板支撑）', 12, '进阶'], [3, '下肢力量（深蹲训练）', 15, '进阶']]
      .forEach((v, i) => stmt.run(v[0], v[1], v[2], v[3], '', i + 1));
  }
});
seed();

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Token'
  });
  res.end(body);
}
const ok = (res, data) => send(res, 200, { code: 0, data });
const fail = (res, status, message) => send(res, status, { code: 1, message });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      raw += chunk;
      if (raw.length > MAX_UPLOAD_BYTES * 2) {
        aborted = true;
        reject(Object.assign(new Error('文件过大，请上传 12MB 以内的视频'), { status: 413 }));
      }
    });
    req.on('end', () => {
      if (aborted) return;
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (_) { reject(new Error('JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

function createSession(openid) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token, openid, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, openid, now, now + 30 * 24 * 60 * 60 * 1000);
  return token;
}

function getOpenidFromToken(req) {
  const token = req.headers['x-token'];
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = db.prepare('SELECT openid, expires_at FROM sessions WHERE token = ?').get(token);
  if (!row || row.expires_at < Date.now()) return null;
  return row.openid;
}

function requireOpenid(req, res) {
  const openid = getOpenidFromToken(req);
  if (!openid) { fail(res, 401, '登录已过期，请重新登录'); return null; }
  return openid;
}

function avatarSvg(text) {
  const char = (decodeURIComponent(text || '智').trim()[0] || '智').slice(0, 1);
  const palette = ['#10b981', '#2563eb', '#f59e0b', '#8b5cf6'];
  let sum = 0;
  for (const ch of char) sum += ch.charCodeAt(0);
  const bg = palette[sum % palette.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
  <rect width="200" height="200" rx="44" fill="${bg}"/>
  <text x="100" y="100" fill="#ffffff" font-size="88" font-family="sans-serif" text-anchor="middle" dominant-baseline="central">${char}</text>
</svg>`;
}

// 预约核心逻辑：事务内校验名额、防重复、扣名额、写记录
const createBookingTx = transaction((openid, body) => {
  const serviceType = body.serviceType === 'therapist' ? 'therapist' : 'coach';
  const providerId = Number(body.providerId);
  const startTime = String(body.start_time || '').trim();
  const remark = String(body.remark || '').slice(0, 200);
  if (!providerId || !startTime) throw Object.assign(new Error('缺少 providerId 或 start_time'), { status: 400 });

  const table = serviceType === 'therapist' ? 'therapists' : 'coaches';
  const provider = db.prepare(`SELECT * FROM ${table} WHERE id = ? AND enabled = 1`).get(providerId);
  if (!provider) throw Object.assign(new Error('服务者不存在'), { status: 404 });

  const dup = db.prepare(`
    SELECT id FROM bookings WHERE openid = ? AND service_type = ? AND provider_id = ? AND start_time = ? AND status = '已确认'
  `).get(openid, serviceType, providerId, startTime);
  if (dup) throw Object.assign(new Error('该时段已预约，请勿重复提交'), { status: 409 });

  if (serviceType === 'coach') {
    if (provider.left_quota <= 0) throw Object.assign(new Error('该教练名额已满'), { status: 409 });
    const changed = db.prepare('UPDATE coaches SET left_quota = left_quota - 1 WHERE id = ? AND left_quota > 0').run(providerId).changes;
    if (changed !== 1) throw Object.assign(new Error('名额已被抢完'), { status: 409 });
  }

  const info = db.prepare(`
    INSERT INTO bookings (openid, service_type, provider_id, provider_name, specialty, start_time, status, price, remark, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '已确认', ?, ?, ?)
  `).run(openid, serviceType, providerId, provider.name, provider.specialty, startTime, provider.price, remark, Date.now());
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
});

const cancelBookingTx = transaction((openid, id) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND openid = ?').get(id, openid);
  if (!booking) throw Object.assign(new Error('预约不存在'), { status: 404 });
  if (booking.status !== '已确认') throw Object.assign(new Error('该预约无法取消'), { status: 409 });
  db.prepare("UPDATE bookings SET status = '已取消' WHERE id = ?").run(id);
  if (booking.service_type === 'coach') {
    db.prepare('UPDATE coaches SET left_quota = left_quota + 1 WHERE id = ?').run(booking.provider_id);
  }
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
});

const createOrderTx = transaction((openid, productId) => {
  const product = db.prepare('SELECT * FROM products WHERE id = ? AND enabled = 1').get(productId);
  if (!product) throw Object.assign(new Error('商品不存在'), { status: 404 });
  if (product.stock <= 0) throw Object.assign(new Error('库存不足'), { status: 409 });
  const changed = db.prepare('UPDATE products SET stock = stock - 1 WHERE id = ? AND stock > 0').run(productId).changes;
  if (changed !== 1) throw Object.assign(new Error('库存不足'), { status: 409 });
  const info = db.prepare(`
    INSERT INTO orders (openid, product_id, product_name, price, status, created_at)
    VALUES (?, ?, ?, ?, '待发货', ?)
  `).run(openid, productId, product.name, product.price, Date.now());
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(info.lastInsertRowid);
});

function ensureUser(openid) {
  db.prepare('INSERT OR IGNORE INTO users (openid, created_at) VALUES (?, ?)').run(openid, Date.now());
  return db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;
  const method = req.method;

  if (method === 'OPTIONS') return send(res, 204, {});

  if (method === 'GET' && pathname === '/api/health') {
    return ok(res, {
      ok: true,
      serverTime: new Date().toISOString(),
      devMode: !APPSECRET,
      appid: APPID
    });
  }

  if (method === 'GET' && pathname.startsWith('/api/avatar/')) {
    const text = decodeURIComponent(pathname.slice('/api/avatar/'.length));
    res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    return res.end(avatarSvg(text));
  }

  if (method === 'GET' && pathname.startsWith('/media/')) {
    const name = pathname.slice('/media/'.length);
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) return fail(res, 400, '非法文件名');
    const file = path.join(UPLOAD_DIR, name);
    if (!fs.existsSync(file)) return fail(res, 404, '文件不存在');
    const ext = path.extname(name).toLowerCase();
    const stat = fs.statSync(file);
    const range = req.headers.range;
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*'
    };
    // 支持视频拖拽进度条（Range 请求）
    if (range) {
      const m = range.match(/^bytes=(\d+)-(\d*)$/);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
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

  const body = method === 'POST' ? await readBody(req) : {};

  if (method === 'POST' && pathname === '/api/login') {
    let openid = DEV_OPENID;
    let isDevLogin = true;
    if (APPSECRET) {
      const code = String(body.code || '');
      if (!code) return fail(res, 400, '缺少 wx.login 返回的 code');
      const wxUrl = `https://api.weixin.qq.com/sns/jscode2session?appid=${APPID}&secret=${APPSECRET}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;
      const wxRes = await fetch(wxUrl);
      const wxData = await wxRes.json();
      if (!wxData.openid) return fail(res, 401, wxData.errmsg || '微信登录失败');
      openid = wxData.openid;
      isDevLogin = false;
    } else if (body.devOpenid && /^[a-zA-Z0-9_-]{3,64}$/.test(body.devOpenid)) {
      openid = body.devOpenid;
    }
    const user = ensureUser(openid);
    const token = createSession(openid);
    return ok(res, {
      openid: user.openid,
      token,
      nickname: user.nickname,
      memberLevel: user.member_level,
      balance: user.balance,
      isDevLogin
    });
  }

  const openid = requireOpenid(req, res);
  if (!openid) return;

  if (method === 'GET' && pathname === '/api/user/profile') {
    const user = ensureUser(openid);
    const bookingCount = db.prepare("SELECT COUNT(*) AS c FROM bookings WHERE openid = ? AND status = '已确认'").get(openid).c;
    const totalMinutes = db.prepare('SELECT COALESCE(SUM(duration_min), 0) AS m FROM ai_sessions WHERE openid = ?').get(openid).m;
    return ok(res, {
      openid: user.openid,
      nickname: user.nickname,
      avatarUrl: user.avatar_url,
      memberLevel: user.member_level,
      balance: user.balance,
      phone: user.phone,
      bookingCount,
      totalMinutes
    });
  }

  if (method === 'GET' && pathname === '/api/coaches') {
    const category = url.searchParams.get('category');
    const rows = category && category !== '全部'
      ? db.prepare('SELECT * FROM coaches WHERE category = ? AND enabled = 1 ORDER BY id').all(category)
      : db.prepare('SELECT * FROM coaches WHERE enabled = 1 ORDER BY id').all();
    return ok(res, rows);
  }

  if (method === 'GET' && pathname === '/api/therapists') {
    const rows = db.prepare('SELECT * FROM therapists WHERE enabled = 1 ORDER BY id').all()
      .map((t) => ({ ...t, tags: JSON.parse(t.tags || '[]'), avatar: t.avatar_text }));
    return ok(res, rows);
  }

  if (method === 'GET' && pathname === '/api/products') {
    const category = url.searchParams.get('category');
    const rows = category && category !== '全部'
      ? db.prepare('SELECT * FROM products WHERE category = ? AND enabled = 1 ORDER BY id').all(category)
      : db.prepare('SELECT * FROM products WHERE enabled = 1 ORDER BY id').all();
    return ok(res, rows);
  }

  if (method === 'GET' && pathname === '/api/videos') {
    return ok(res, db.prepare('SELECT * FROM videos ORDER BY sort, id').all());
  }

  const videoDetailMatch = pathname.match(/^\/api\/videos\/(\d+)$/);
  if (method === 'GET' && videoDetailMatch) {
    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(Number(videoDetailMatch[1]));
    if (!video) return fail(res, 404, '课程不存在');
    return ok(res, video);
  }

  const videoSourceMatch = pathname.match(/^\/api\/videos\/(\d+)\/source$/);
  if (method === 'POST' && videoSourceMatch) {
    const videoUrl = String(body.video_url || '').trim();
    if (!/^\/media\/[a-zA-Z0-9._-]+$/.test(videoUrl) && !/^https?:\/\//.test(videoUrl)) {
      return fail(res, 400, '视频地址必须是 /media/ 下的上传文件或 http(s) 地址');
    }
    const changed = db.prepare('UPDATE videos SET video_url = ? WHERE id = ?')
      .run(videoUrl, Number(videoSourceMatch[1])).changes;
    if (changed !== 1) return fail(res, 404, '课程不存在');
    return ok(res, db.prepare('SELECT * FROM videos WHERE id = ?').get(Number(videoSourceMatch[1])));
  }

  if (method === 'POST' && pathname === '/api/upload') {
    const base64 = String(body.base64 || '');
    const ext = String(body.ext || 'mp4').toLowerCase();
    if (!/^[a-z0-9]{2,5}$/.test(ext) || !MIME_TYPES['.' + ext]) {
      return fail(res, 400, '不支持的文件类型');
    }
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length) return fail(res, 400, '文件内容为空');
    if (buffer.length > MAX_UPLOAD_BYTES) {
      return fail(res, 413, '文件超过 12MB，请直接把视频放进 uploads 文件夹后调用 /api/videos/:id/source 绑定');
    }
    const name = crypto.randomBytes(8).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
    return ok(res, { url: '/media/' + name, size: buffer.length });
  }

  if (method === 'GET' && pathname === '/api/plan') {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const minutes = db.prepare('SELECT COALESCE(SUM(duration_min), 0) AS m FROM ai_sessions WHERE openid = ? AND created_at >= ?')
      .get(openid, startOfDay.getTime()).m;
    return ok(res, {
      planName: '21 天体能重塑计划',
      status: '进行中',
      dailyGoalMinutes: 45,
      dailyGoalIntensity: '中等强度',
      completedMinutes: minutes
    });
  }

  if (method === 'GET' && pathname === '/api/my-bookings') {
    return ok(res, db.prepare('SELECT * FROM bookings WHERE openid = ? ORDER BY created_at DESC, id DESC').all(openid));
  }

  if (method === 'POST' && pathname === '/api/bookings') {
    return ok(res, createBookingTx(openid, body));
  }

  const cancelMatch = pathname.match(/^\/api\/bookings\/(\d+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    return ok(res, cancelBookingTx(openid, Number(cancelMatch[1])));
  }

  if (method === 'POST' && pathname === '/api/orders') {
    return ok(res, createOrderTx(openid, Number(body.productId)));
  }

  if (method === 'GET' && pathname === '/api/orders') {
    return ok(res, db.prepare('SELECT * FROM orders WHERE openid = ? ORDER BY created_at DESC, id DESC').all(openid));
  }

  if (method === 'POST' && pathname === '/api/ai/sessions') {
    const action = String(body.action || '深蹲').slice(0, 50);
    const score = Math.max(0, Math.min(100, Number(body.score) || 0));
    const summary = String(body.summary || '').slice(0, 500);
    const durationMin = Math.max(0, Math.min(300, Number(body.duration_min) || 0));
    const info = db.prepare(`
      INSERT INTO ai_sessions (openid, action, score, summary, duration_min, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(openid, action, score, summary, durationMin, Date.now());
    return ok(res, db.prepare('SELECT * FROM ai_sessions WHERE id = ?').get(info.lastInsertRowid));
  }

  if (method === 'POST' && pathname === '/api/feedback') {
    const content = String(body.content || '').trim().slice(0, 500);
    if (!content) return fail(res, 400, '反馈内容不能为空');
    const info = db.prepare('INSERT INTO feedback (openid, content, created_at) VALUES (?, ?, ?)')
      .run(openid, content, Date.now());
    return ok(res, { id: info.lastInsertRowid });
  }

  return fail(res, 404, '接口不存在: ' + pathname);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error('[API ERROR]', req.method, req.url, err);
    fail(res, err.status || 500, err.message || '服务器内部错误');
  });
});

server.listen(PORT, HOST, () => {
  console.log(`智体私教本地后端已启动: http://${HOST}:${PORT}`);
  console.log(`模式: ${APPSECRET ? '微信真实登录' : '本地开发登录（无需 AppSecret）'}`);
  console.log(`数据库: ${path.join(__dirname, 'zhiti.db')}`);
  console.log(`媒体目录: ${UPLOAD_DIR}`);
  if (APPSECRET) console.log('微信登录: 已配置 WEAPP_APPSECRET，使用 code2Session 真实登录');
  else console.log('微信登录: 未配置 WEAPP_APPSECRET，使用 dev_local_user 免密开发身份');
});
