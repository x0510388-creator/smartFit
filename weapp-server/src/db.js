// 数据库连接、事务与版本化 Schema 迁移（兼容旧版 zhiti.db）
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const logger = require('./logger');

const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA synchronous = NORMAL;');

let inTransaction = false;

function transaction(fn) {
  return (...args) => {
    if (inTransaction) return fn(...args); // 嵌套调用复用外层事务
    db.exec('BEGIN IMMEDIATE');
    inTransaction = true;
    try {
      const result = fn(...args);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    } finally {
      inTransaction = false;
    }
  };
}

function hasColumn(table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

function addColumn(table, column, definition) {
  if (!hasColumn(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

const MIGRATIONS = [
  {
    version: 1,
    name: 'baseline_compatibility',
    up() {
      // 兼容早期版本已建立的基础表；若全新库则在这里创建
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
      `);
    }
  },
  {
    version: 2,
    name: 'enterprise_columns',
    up() {
      // 用户与角色
      addColumn('users', 'role', "TEXT NOT NULL DEFAULT 'user'");
      addColumn('users', 'gender', "TEXT DEFAULT ''");
      addColumn('users', 'member_points', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('users', 'status', "TEXT NOT NULL DEFAULT 'active'");
      addColumn('users', 'updated_at', 'INTEGER');

      // 服务者金额以「分」存储，避免浮点误差
      addColumn('coaches', 'price_cents', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('coaches', 'years', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('coaches', 'version', 'INTEGER NOT NULL DEFAULT 1');
      addColumn('therapists', 'price_cents', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('therapists', 'version', 'INTEGER NOT NULL DEFAULT 1');
      addColumn('products', 'price_cents', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('products', 'image_url', "TEXT DEFAULT ''");
      addColumn('products', 'sales_count', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('products', 'version', 'INTEGER NOT NULL DEFAULT 1');
      addColumn('videos', 'category', "TEXT DEFAULT '基础训练'");
      addColumn('videos', 'cover', "TEXT DEFAULT ''");
      addColumn('videos', 'description', "TEXT DEFAULT ''");
      addColumn('videos', 'views', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('videos', 'enabled', 'INTEGER NOT NULL DEFAULT 1');

      // 预约扩展
      addColumn('bookings', 'order_no', "TEXT DEFAULT ''");
      addColumn('bookings', 'schedule_id', 'INTEGER');
      addColumn('bookings', 'amount_cents', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('bookings', 'cancel_reason', "TEXT DEFAULT ''");
      addColumn('bookings', 'rating', 'INTEGER');
      addColumn('bookings', 'review', "TEXT DEFAULT ''");
      addColumn('bookings', 'reviewed_at', 'INTEGER');
      addColumn('bookings', 'updated_at', 'INTEGER');

      // 订单扩展（支持多商品、状态机、地址、支付）
      addColumn('orders', 'order_no', "TEXT DEFAULT ''");
      addColumn('orders', 'total_cents', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('orders', 'items_json', "TEXT DEFAULT '[]'");
      addColumn('orders', 'address_id', 'INTEGER');
      addColumn('orders', 'receiver_name', "TEXT DEFAULT ''");
      addColumn('orders', 'receiver_phone', "TEXT DEFAULT ''");
      addColumn('orders', 'receiver_address', "TEXT DEFAULT ''");
      addColumn('orders', 'payment_method', "TEXT DEFAULT ''");
      addColumn('orders', 'transaction_id', "TEXT DEFAULT ''");
      addColumn('orders', 'paid_at', 'INTEGER');
      addColumn('orders', 'shipped_at', 'INTEGER');
      addColumn('orders', 'completed_at', 'INTEGER');
      addColumn('orders', 'refunded_at', 'INTEGER');
      addColumn('orders', 'remark', "TEXT DEFAULT ''");
      addColumn('orders', 'updated_at', 'INTEGER');

      addColumn('ai_sessions', 'action_id', 'INTEGER');
      addColumn('ai_sessions', 'duration_sec', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('ai_sessions', 'status', "TEXT NOT NULL DEFAULT '已完成'");
      addColumn('feedback', 'status', "TEXT NOT NULL DEFAULT '待处理'");
      addColumn('feedback', 'reply', "TEXT DEFAULT ''");
      addColumn('feedback', 'replied_at', 'INTEGER');
      addColumn('sessions', 'last_seen_at', 'INTEGER');

      // 旧数据金额回填（元 -> 分）
      db.exec(`
        UPDATE coaches SET price_cents = CAST(ROUND(price * 100) AS INTEGER) WHERE price_cents = 0 AND price > 0;
        UPDATE therapists SET price_cents = CAST(ROUND(price * 100) AS INTEGER) WHERE price_cents = 0 AND price > 0;
        UPDATE products SET price_cents = CAST(ROUND(price * 100) AS INTEGER) WHERE price_cents = 0 AND price > 0;
        UPDATE bookings SET amount_cents = CAST(ROUND(price * 100) AS INTEGER) WHERE amount_cents = 0 AND price > 0;
        UPDATE orders SET total_cents = CAST(ROUND(price * 100) AS INTEGER) WHERE total_cents = 0 AND price > 0;
        UPDATE orders SET items_json = json_array(json_object(
          'product_id', product_id, 'product_name', product_name,
          'quantity', 1, 'price_cents', total_cents, 'subtotal_cents', total_cents
        )) WHERE items_json = '[]' OR items_json IS NULL;
        UPDATE bookings SET order_no = 'BK' || printf('%010d', id) WHERE order_no = '' OR order_no IS NULL;
        UPDATE orders SET order_no = 'OR' || printf('%010d', id) WHERE order_no = '' OR order_no IS NULL;
      `);
    }
  },
  {
    version: 3,
    name: 'enterprise_tables',
    up() {
      db.exec(`
        CREATE TABLE IF NOT EXISTS schedules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          provider_type TEXT NOT NULL,
          provider_id INTEGER NOT NULL,
          start_time TEXT NOT NULL,
          end_time TEXT DEFAULT '',
          date_str TEXT NOT NULL,
          capacity INTEGER NOT NULL DEFAULT 1,
          booked INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT '开放',
          created_at INTEGER NOT NULL,
          UNIQUE(provider_type, provider_id, start_time)
        );
        CREATE INDEX IF NOT EXISTS idx_schedules_lookup ON schedules(provider_type, provider_id, date_str);

        CREATE TABLE IF NOT EXISTS cart_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          product_id INTEGER NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          selected INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          UNIQUE(openid, product_id)
        );

        CREATE TABLE IF NOT EXISTS order_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL,
          product_id INTEGER NOT NULL,
          product_name TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          price_cents INTEGER NOT NULL,
          subtotal_cents INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

        CREATE TABLE IF NOT EXISTS wallet_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          type TEXT NOT NULL,
          amount_cents INTEGER NOT NULL,
          balance_after_cents INTEGER NOT NULL,
          ref_type TEXT DEFAULT '',
          ref_id TEXT DEFAULT '',
          remark TEXT DEFAULT '',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_wallet_openid ON wallet_transactions(openid, id DESC);

        CREATE TABLE IF NOT EXISTS addresses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          receiver TEXT NOT NULL,
          phone TEXT NOT NULL,
          province TEXT DEFAULT '',
          city TEXT DEFAULT '',
          district TEXT DEFAULT '',
          detail TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_addresses_openid ON addresses(openid);

        CREATE TABLE IF NOT EXISTS favorites (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          UNIQUE(openid, target_type, target_id)
        );

        CREATE TABLE IF NOT EXISTS notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'system',
          is_read INTEGER NOT NULL DEFAULT 0,
          ref_type TEXT DEFAULT '',
          ref_id TEXT DEFAULT '',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notifications_openid ON notifications(openid, id DESC);

        CREATE TABLE IF NOT EXISTS video_progress (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          video_id INTEGER NOT NULL,
          position_sec INTEGER NOT NULL DEFAULT 0,
          duration_sec INTEGER NOT NULL DEFAULT 0,
          completed INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          UNIQUE(openid, video_id)
        );

        CREATE TABLE IF NOT EXISTS ai_actions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          category TEXT NOT NULL DEFAULT '力量',
          description TEXT DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS reviews (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL,
          booking_id INTEGER NOT NULL UNIQUE,
          provider_type TEXT NOT NULL,
          provider_id INTEGER NOT NULL,
          rating INTEGER NOT NULL,
          content TEXT DEFAULT '',
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS idempotency_keys (
          key TEXT PRIMARY KEY,
          openid TEXT NOT NULL,
          method TEXT NOT NULL,
          path TEXT NOT NULL,
          status INTEGER NOT NULL,
          response_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          openid TEXT NOT NULL DEFAULT '',
          actor_role TEXT NOT NULL DEFAULT 'anonymous',
          action TEXT NOT NULL,
          target_type TEXT DEFAULT '',
          target_id TEXT DEFAULT '',
          detail_json TEXT DEFAULT '{}',
          ip TEXT DEFAULT '',
          request_id TEXT DEFAULT '',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(id DESC);

        CREATE TABLE IF NOT EXISTS inventory_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id INTEGER NOT NULL,
          delta INTEGER NOT NULL,
          before_stock INTEGER NOT NULL,
          after_stock INTEGER NOT NULL,
          ref_type TEXT DEFAULT '',
          ref_id TEXT DEFAULT '',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_inventory_product ON inventory_logs(product_id, id DESC);

        CREATE INDEX IF NOT EXISTS idx_bookings_openid ON bookings(openid, id DESC);
        CREATE INDEX IF NOT EXISTS idx_orders_openid ON orders(openid, id DESC);
        CREATE INDEX IF NOT EXISTS idx_sessions_openid ON sessions(openid);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_active
          ON bookings(openid, service_type, provider_id, start_time) WHERE status = '已确认';
      `);
    }
  },
  {
    version: 4,
    name: 'seed_reference_data',
    up() {
      // 种子数据与业务数据分离，只在空表时写入
      const seedTx = transaction(() => {
        if (db.prepare('SELECT COUNT(*) AS c FROM coaches').get().c === 0) {
          const stmt = db.prepare(`
            INSERT INTO coaches (id, name, category, specialty, bio, rating, price, price_cents, location, left_quota, avatar, tag, years)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          [
            [1, '张教练', '球类', '篮球 / 体能', '前职业球员，10 年青训经验，擅长青少年基础技术与体能提升。', 4.9, 99, 9900, '武汉', 2, '/api/avatar/张教练', '青训专家', 10],
            [2, '李教练', '体适能', '体态调整 / 拉伸恢复', '专注体态改善与恢复训练，让你把动作做扎实、更稳更安全。', 4.8, 99, 9900, '武汉', 4, '/api/avatar/李教练', '体态改善', 8],
            [3, '王教练', '体育中考', '中考冲刺 / 体能专项', '多年中考带教经验，熟悉各项目评分标准与提分策略。', 5.0, 99, 9900, '武汉', 3, '/api/avatar/王教练', '中考冲刺', 9],
            [4, '赵教练', '体育高考', '力量速度 / 高考体能', '专注高考体能提升，强化力量与速度，提升稳定发挥能力。', 4.9, 99, 9900, '武汉', 1, '/api/avatar/赵教练', '力量专项', 7]
          ].forEach((row) => stmt.run(...row));
        }
        if (db.prepare('SELECT COUNT(*) AS c FROM therapists').get().c === 0) {
          const stmt = db.prepare(`
            INSERT INTO therapists (id, name, specialty, hospital, bio, years, price, price_cents, location, avatar_text, tags)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          [
            [201, '周老师', '运动康复 / 关节功能恢复', '运动医学中心', '前运动医学科主治医师，擅长膝关节、踝关节运动损伤后的康复训练方案制定。', 10, 199, 19900, '武汉 · 运动康复中心', '周', JSON.stringify(['膝关节', '韧带损伤', '跑步伤'])],
            [202, '陈老师', '肩颈/腰背慢性疼痛康复', '康复专科诊所', '毕业于康复治疗学专业，擅长久坐人群肩颈、腰背疼痛的评估与干预。', 7, 199, 19900, '武汉 · 康复门诊部', '陈', JSON.stringify(['肩颈酸痛', '腰背不适', '久坐办公'])],
            [203, '刘老师', '少儿姿势矫正 / 脊柱侧弯干预', '儿童康复中心', '长期关注青少年脊柱健康，擅长圆肩驼背、扁平足等体态问题的综合评估与训练。', 8, 199, 19900, '武汉 · 儿童康复中心', '刘', JSON.stringify(['体态矫正', '脊柱侧弯', '青少年'])]
          ].forEach((row) => stmt.run(...row));
        }
        if (db.prepare('SELECT COUNT(*) AS c FROM products').get().c === 0) {
          const stmt = db.prepare(`
            INSERT INTO products (id, name, category, price, price_cents, image_text, description, stock)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          [
            [1, '可调节哑铃套装（20kg）', '运动器材', 169, 16900, '哑铃', '居家力量训练标配，占地小、重量可调，适合从入门到进阶。', 20],
            [2, '专业护膝（加强款）', '防护用品', 129, 12900, '护膝', '适合跑步和球类运动，减缓膝关节压力，提供侧向稳定。', 35],
            [3, '乳清蛋白粉（巧克力味）', '运动营养', 199, 19900, '蛋白', '高蛋白补充，训练后快速补给，帮助恢复。', 18],
            [4, '高弹瑜伽垫', '运动器材', 99, 9900, '瑜伽垫', '环保材质，防滑耐用，适合瑜伽、普拉提等训练。', 50]
          ].forEach((row) => stmt.run(...row));
        }
        if (db.prepare('SELECT COUNT(*) AS c FROM videos').get().c === 0) {
          const stmt = db.prepare(`
            INSERT INTO videos (id, title, duration, level, video_url, sort, category, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          [
            [1, '体能热身与呼吸', 10, '入门', '', 1, '热身', '训练前的动态热身与呼吸节奏建立'],
            [2, '核心激活（平板支撑）', 12, '进阶', '', 2, '核心', '激活深层核心肌群，提升稳定性'],
            [3, '下肢力量（深蹲训练）', 15, '进阶', '', 3, '力量', '标准深蹲动作分解与常见错误纠正']
          ].forEach((row) => stmt.run(...row));
        }
        if (db.prepare('SELECT COUNT(*) AS c FROM ai_actions').get().c === 0) {
          const stmt = db.prepare('INSERT INTO ai_actions (name, category, description) VALUES (?, ?, ?)');
          [
            ['深蹲', '下肢力量', '膝关节与髋部协同，注意膝盖不要内扣'],
            ['平板支撑', '核心稳定', '保持肩髋踝一条直线，避免塌腰'],
            ['标准俯卧撑', '上肢力量', '核心收紧，肘部约 45 度夹角'],
            ['弓步蹲', '下肢力量', '前膝不超过脚尖，重心稳定']
          ].forEach((row) => stmt.run(...row));
        }
      });
      seedTx();
    }
  },
  {
    version: 5,
    name: 'booking_price_cents',
    up() {
      addColumn('bookings', 'price_cents', 'INTEGER NOT NULL DEFAULT 0');
      db.exec('UPDATE bookings SET price_cents = CAST(ROUND(price * 100) AS INTEGER) WHERE price_cents = 0 AND price > 0;');
    }
  }
];

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    transaction(() => {
      m.up();
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(m.version, m.name, Date.now());
    })();
    logger.info('migration_applied', { version: m.version, name: m.name });
  }
  // 同步管理员角色
  for (const openid of config.adminOpenids) {
    db.prepare("UPDATE users SET role = 'admin' WHERE openid = ?").run(openid);
  }
}

migrate();

module.exports = { db, transaction, migrate, hasColumn, MIGRATIONS };
