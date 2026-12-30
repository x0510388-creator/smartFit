import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new Database("dongxiang.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS coaches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '其他',
    specialty TEXT NOT NULL,
    bio TEXT,
    rating REAL DEFAULT 5.0,
    price INTEGER NOT NULL,
    avatar TEXT,
    location TEXT,
    note TEXT,
    recent_review TEXT
  );

  CREATE TABLE IF NOT EXISTS slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    coach_id INTEGER NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    is_booked INTEGER DEFAULT 0,
    FOREIGN KEY (coach_id) REFERENCES coaches(id)
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_id INTEGER NOT NULL,
    user_name TEXT NOT NULL,
    status TEXT DEFAULT 'confirmed',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (slot_id) REFERENCES slots(id)
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    image TEXT,
    description TEXT
  );
`);

// Seed sample data if empty
const coachCount = db.prepare("SELECT COUNT(*) as count FROM coaches").get() as { count: number };
if (coachCount.count === 0) {
  const insertCoach = db.prepare("INSERT INTO coaches (name, category, specialty, bio, rating, price, avatar, location, note, recent_review) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  insertCoach.run("张教练", "球类", "篮球/体能", "前职业球员，10年教学经验，擅长青少年体能提升。", 4.9, 200, "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=200", "朝阳区体育中心", "自带器材", "“张教练非常专业，孩子进步很快！”");
  insertCoach.run("李教练", "瑜伽", "瑜伽/拉伸", "资深瑜伽导师，专注于产后恢复与体态纠正。", 4.8, 180, "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&q=80&w=200", "海淀区奥森公园", "提供瑜伽垫", "“环境很好，李老师很有耐心。”");
  insertCoach.run("王教练", "体育中考", "中考体育", "多年中考体育带教经验，提分率高。", 5.0, 260, "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=200", "西城区体育馆", "考前冲刺必备", "“孩子体育考了满分，太感谢王教练了！”");
  insertCoach.run("赵教练", "体适能", "少儿体适能", "专注于3-12岁少儿体适能开发。", 4.7, 150, "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=200", "东城区公园", "趣味教学", "“孩子现在特别爱运动。”");
  insertCoach.run("孙教练", "体育高考", "田径/高考", "国家一级运动员，专注于体育高考专项训练。", 4.9, 300, "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&q=80&w=200", "丰台区体育场", "专业场地", "“孙教练对动作细节要求很高，非常负责。”");

  // Add some slots
  const coaches = db.prepare("SELECT id FROM coaches").all() as { id: number }[];
  const insertSlot = db.prepare("INSERT INTO slots (coach_id, start_time, end_time) VALUES (?, ?, ?)");
  const today = new Date();
  for (const coach of coaches) {
    for (let i = 1; i <= 3; i++) {
      const start = new Date(today);
      start.setDate(today.getDate() + i);
      start.setHours(10, 0, 0, 0);
      const end = new Date(start);
      end.setHours(11, 0, 0, 0);
      insertSlot.run(coach.id, start.toISOString(), end.toISOString());
    }
  }
}

const productCount = db.prepare("SELECT COUNT(*) as count FROM products").get() as { count: number };
if (productCount.count === 0) {
  const insertProduct = db.prepare("INSERT INTO products (name, category, price, image, description) VALUES (?, ?, ?, ?, ?)");
  // 运动器材
  insertProduct.run("专业可调节哑铃", "运动器材", 299.0, "https://images.unsplash.com/photo-1638536532686-d610adfc8e5c?auto=format&fit=crop&q=80&w=400", "高强度铸铁材质，重量可调。");
  insertProduct.run("智能计数跳绳", "运动器材", 59.0, "https://images.unsplash.com/photo-1544033527-b192daee1f5b?auto=format&fit=crop&q=80&w=400", "高清显示屏，精准计数。");
  insertProduct.run("加厚防滑瑜伽垫", "运动器材", 89.0, "https://images.unsplash.com/photo-1592432676556-26d5630e4202?auto=format&fit=crop&q=80&w=400", "环保TPE材质，回弹力强。");
  insertProduct.run("标准7号篮球", "运动器材", 158.0, "https://images.unsplash.com/photo-1519861531473-920036214751?auto=format&fit=crop&q=80&w=400", "耐磨防滑，手感极佳。");
  
  // 防护用品
  insertProduct.run("专业护膝 (一对)", "防护用品", 128.0, "https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?auto=format&fit=crop&q=80&w=400", "加压支撑，保护膝关节。");
  insertProduct.run("运动护腕", "防护用品", 35.0, "https://images.unsplash.com/photo-1517438322307-e67111335449?auto=format&fit=crop&q=80&w=400", "透气吸汗，防止扭伤。");
  insertProduct.run("高弹力护踝", "防护用品", 45.0, "https://images.unsplash.com/photo-1582550943397-391404868244?auto=format&fit=crop&q=80&w=400", "轻薄透气，稳固支撑。");

  // 运动营养
  insertProduct.run("乳清蛋白粉 (2kg)", "运动营养", 458.0, "https://images.unsplash.com/photo-1593095191850-2a733009e487?auto=format&fit=crop&q=80&w=400", "高纯度蛋白，助力肌肉修复。");
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get("/api/products", (req, res) => {
    const products = db.prepare("SELECT * FROM products").all();
    res.json(products);
  });
  app.get("/api/coaches", (req, res) => {
    const coaches = db.prepare("SELECT * FROM coaches").all();
    res.json(coaches);
  });

  app.get("/api/coaches/:id/slots", (req, res) => {
    const slots = db.prepare("SELECT * FROM slots WHERE coach_id = ? AND is_booked = 0").all(req.params.id);
    res.json(slots);
  });

  app.post("/api/bookings", (req, res) => {
    const { slot_id, user_name } = req.body;
    if (!slot_id || !user_name) {
      return res.status(400).json({ error: "Missing slot_id or user_name" });
    }

    const transaction = db.transaction(() => {
      const slot = db.prepare("SELECT * FROM slots WHERE id = ? AND is_booked = 0").get(slot_id) as any;
      if (!slot) throw new Error("Slot not available");

      db.prepare("UPDATE slots SET is_booked = 1 WHERE id = ?").run(slot_id);
      db.prepare("INSERT INTO bookings (slot_id, user_name) VALUES (?, ?)").run(slot_id, user_name);
    });

    try {
      transaction();
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get("/api/my-bookings", (req, res) => {
    const bookings = db.prepare(`
      SELECT b.*, s.start_time, s.end_time, c.name as coach_name, c.specialty
      FROM bookings b
      JOIN slots s ON b.slot_id = s.id
      JOIN coaches c ON s.coach_id = c.id
      ORDER BY s.start_time DESC
    `).all();
    res.json(bookings);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
