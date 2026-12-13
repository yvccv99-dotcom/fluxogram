const express = require("express");
const http = require("http");
const path = require("path");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const sqlite3 = require("sqlite3").verbose();
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = Number(process.env.PORT || 3000);
const SECRET = process.env.SESSION_SECRET;
if (!SECRET) {
  console.error("Set SESSION_SECRET in your environment before starting.");
  process.exit(1);
}
if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
  console.error("Set ADMIN_USERNAME and ADMIN_PASSWORD before starting.");
  process.exit(1);
}

const dataDir = path.join(__dirname, "data");
require("fs").mkdirSync(dataDir, { recursive: true });
const db = new sqlite3.Database(path.join(dataDir, "fluxogram.sqlite"));
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    verified INTEGER NOT NULL DEFAULT 0,
    banned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room TEXT NOT NULL,
    sender_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run("CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room, id)");
  db.get("SELECT id FROM users WHERE username = ?", [process.env.ADMIN_USERNAME.toLowerCase()], async (err, row) => {
    if (err) return console.error(err);
    if (!row) {
      const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
      db.run("INSERT INTO users(username,display_name,password_hash,role,verified) VALUES(?,?,?,?,1)",
        [process.env.ADMIN_USERNAME.toLowerCase(), "Fluxogram Owner", hash, "owner"]);
      console.log("Initial owner account created from environment variables.");
    }
  });
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir }),
  secret: SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7 * 86400000 }
}));
app.use(express.static(path.join(__dirname, "public")));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

const q = (sql, params=[]) => new Promise((resolve,reject) =>
  db.all(sql, params, (e, rows) => e ? reject(e) : resolve(rows)));
const one = (sql, params=[]) => new Promise((resolve,reject) =>
  db.get(sql, params, (e, row) => e ? reject(e) : resolve(row)));
const run = (sql, params=[]) => new Promise((resolve,reject) =>
  db.run(sql, params, function(e) { e ? reject(e) : resolve(this); }));
const publicUser = u => ({ id:u.id, username:u.username, displayName:u.display_name, role:u.role, verified:!!u.verified });

async function currentUser(req) {
  if (!req.session.userId) return null;
  const u = await one("SELECT * FROM users WHERE id=?", [req.session.userId]);
  if (!u || u.banned) return null;
  return u;
}
async function requireAuth(req,res,next) {
  try {
    const u = await currentUser(req);
    if (!u) return res.status(401).json({error:"Войдите в аккаунт"});
    req.user = u; next();
  } catch { res.status(500).json({error:"Ошибка сервера"}); }
}
function requireStaff(req,res,next) {
  if (!["owner","admin","moderator"].includes(req.user.role))
    return res.status(403).json({error:"Нет прав администратора"});
  next();
}
function requireOwner(req,res,next) {
  if (req.user.role !== "owner") return res.status(403).json({error:"Только владелец может менять роли"});
  next();
}

app.post("/api/register", authLimiter, async (req,res) => {
  try {
    const username = String(req.body.username||"").trim().toLowerCase().replace(/^@/,"");
    const display = String(req.body.displayName||username).trim().slice(0,40);
    const password = String(req.body.password||"");
    if (!/^[a-z0-9_]{3,24}$/.test(username)) return res.status(400).json({error:"Username: 3–24 символа, латиница, цифры и _"});
    if (password.length < 10) return res.status(400).json({error:"Пароль должен содержать минимум 10 символов"});
    if (!display) return res.status(400).json({error:"Введите имя"});
    const hash = await bcrypt.hash(password,12);
    const result = await run("INSERT INTO users(username,display_name,password_hash) VALUES(?,?,?)",[username,display,hash]);
    req.session.userId = result.lastID;
    const u = await one("SELECT * FROM users WHERE id=?",[result.lastID]);
    res.json({user:publicUser(u)});
  } catch(e) {
    res.status(e.message.includes("UNIQUE")?409:500).json({error:e.message.includes("UNIQUE")?"Такой username уже занят":"Не удалось создать аккаунт"});
  }
});
app.post("/api/login", authLimiter, async (req,res) => {
  const username = String(req.body.username||"").trim().toLowerCase().replace(/^@/,"");
  const u = await one("SELECT * FROM users WHERE username=?",[username]);
  if (!u || !(await bcrypt.compare(String(req.body.password||""),u.password_hash)))
    return res.status(401).json({error:"Неверный логин или пароль"});
  if (u.banned) return res.status(403).json({error:"Аккаунт заблокирован"});
  req.session.userId = u.id;
  res.json({user:publicUser(u)});
});
app.post("/api/logout", requireAuth, (req,res) => req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me", requireAuth, (req,res) => res.json({user:publicUser(req.user)}));
app.get("/api/users", requireAuth, async (req,res) => {
  const users = await q("SELECT id,username,display_name,role,verified FROM users WHERE banned=0 AND id<>? ORDER BY display_name",[req.user.id]);
  res.json({users:users.map(publicUser)});
});
app.get("/api/messages/:peerId", requireAuth, async (req,res) => {
  const peer = Number(req.params.peerId);
  if (!Number.isInteger(peer) || peer === req.user.id) return res.status(400).json({error:"Некорректный собеседник"});
  const room = [req.user.id,peer].sort((a,b)=>a-b).join(":");
  const rows = await q(`SELECT m.id,m.body,m.created_at,u.id AS sender_id,u.username,u.display_name,u.verified
    FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.room=? ORDER BY m.id DESC LIMIT 100`,[room]);
  res.json({messages:rows.reverse()});
});
app.get("/api/admin/users", requireAuth, requireStaff, async (req,res) => {
  const users = await q("SELECT id,username,display_name,role,verified,banned,created_at FROM users ORDER BY id DESC");
  res.json({users});
});
app.post("/api/admin/users/:id/action", requireAuth, requireStaff, async (req,res) => {
  const id = Number(req.params.id), action = req.body.action;
  if (!Number.isInteger(id) || id === req.user.id) return res.status(400).json({error:"Нельзя применить действие к этому аккаунту"});
  const target = await one("SELECT * FROM users WHERE id=?",[id]);
  if (!target) return res.status(404).json({error:"Пользователь не найден"});
  if (target.role === "owner") return res.status(403).json({error:"Нельзя менять владельца"});
  if (action === "ban") await run("UPDATE users SET banned=1 WHERE id=?",[id]);
  else if (action === "unban") await run("UPDATE users SET banned=0 WHERE id=?",[id]);
  else if (action === "verify") await run("UPDATE users SET verified=1 WHERE id=?",[id]);
  else if (action === "unverify") await run("UPDATE users SET verified=0 WHERE id=?",[id]);
  else if (action === "delete") await run("DELETE FROM users WHERE id=?",[id]);
  else return res.status(400).json({error:"Неизвестное действие"});
  if (action === "ban" || action === "delete") {
    for (const [sid,socket] of io.of("/").sockets) if (socket.userId === id) socket.disconnect(true);
  }
  res.json({ok:true});
});
app.post("/api/admin/users/:id/role", requireAuth, requireStaff, requireOwner, async (req,res) => {
  const id = Number(req.params.id), role = req.body.role;
  if (!["user","moderator","admin"].includes(role)) return res.status(400).json({error:"Некорректная роль"});
  const target = await one("SELECT id,role FROM users WHERE id=?",[id]);
  if (!target || target.role === "owner") return res.status(400).json({error:"Нельзя изменить этого пользователя"});
  await run("UPDATE users SET role=? WHERE id=?",[role,id]);
  res.json({ok:true});
});

const wrap = sessionMiddleware => (socket,next) => sessionMiddleware(socket.request,{},next);
io.use(wrap(app.get("session middleware") || ((req,res,next)=>next())));
// Share Express session middleware with Socket.IO.
const sessionMiddleware = app._router.stack.find(x => x.name === "session").handle;
io.use((socket,next) => sessionMiddleware(socket.request, {}, next));
io.use(async (socket,next) => {
  try {
    const id = socket.request.session && socket.request.session.userId;
    if (!id) return next(new Error("Нужен вход"));
    const u = await one("SELECT * FROM users WHERE id=?",[id]);
    if (!u || u.banned) return next(new Error("Доступ запрещён"));
    socket.userId = u.id; socket.user = publicUser(u); next();
  } catch { next(new Error("Ошибка авторизации")); }
});
io.on("connection", socket => {
  socket.on("join", peerId => {
    const peer = Number(peerId);
    if (!Number.isInteger(peer) || peer === socket.userId) return;
    socket.join([socket.userId,peer].sort((a,b)=>a-b).join(":"));
  });
  socket.on("message", async payload => {
    try {
      const peer = Number(payload && payload.peerId);
      const body = String(payload && payload.body || "").trim();
      if (!Number.isInteger(peer) || peer === socket.userId || !body || body.length > 2000) return;
      const target = await one("SELECT id FROM users WHERE id=? AND banned=0",[peer]);
      if (!target) return;
      const room = [socket.userId,peer].sort((a,b)=>a-b).join(":");
      const result = await run("INSERT INTO messages(room,sender_id,body) VALUES(?,?,?)",[room,socket.userId,body]);
      const row = await one(`SELECT m.id,m.body,m.created_at,u.id AS sender_id,u.username,u.display_name,u.verified
        FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?`,[result.lastID]);
      io.to(room).emit("message",row);
    } catch(e) { console.error(e); }
  });
});

server.listen(PORT, () => console.log(`Fluxogram running on http://localhost:${PORT}`));
