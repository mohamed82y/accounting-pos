'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { }
const L = require('./lib');
const { db, wrap, bad, can, permsOf, need, getSettings, checkPassword, ROLES } = L;

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.json({ limit: '2mb' }));
// حماية وضع سطح المكتب: منع أي اتصال خارجي من نفس الجهاز لا يحمل التوكن الصحيح
app.use((req, res, next) => {
  const expectedToken = process.env.DESKTOP_TOKEN;
  if (expectedToken && req.headers['x-desktop-token'] !== expectedToken) {
    return res.status(403).json({ error: 'الوصول مرفوض: غير مصرح لهذا العميل بالاتصال بالخادم المحلي.' });
  }
  next();
});
// subscription ended (and enforcement is on): view / export only, no writes
const cloudGate = require('./cloud');
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (/^\/(login|logout|cloud\/)/.test(req.path)) return next();
  if (cloudGate.readOnly()) return res.status(402).json({ error: 'انتهى الاشتراك: البرنامج في وضع المعاينة والتصدير فقط. جدّد الاشتراك للمتابعة.', code: 'sub_expired' });
  next();
});

const sessions = new Map(); // token -> { user, exp }
const SESSION_MS = 1000 * 60 * 60 * 12;

app.locals.dropSessions = id => { for (const [t, v] of sessions) if (v.user.id === id) sessions.delete(t); };

// ---------- auth ----------
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(String(username || ''));
  if (!u || !checkPassword(String(password || ''), u.password_hash)) {
    return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  }
  res.json(makeSession(u));
});
function makeSession(u) {
  const token = crypto.randomBytes(32).toString('hex');
  const user = { id: u.id, username: u.username, name: u.name, role: u.role, branch_id: u.branch_id || 1 };
  sessions.set(token, { user, exp: Date.now() + SESSION_MS });
  return { token, user };
}
app.locals.makeSession = makeSession;

function branchOf(req) {
  const h = Number(req.headers['x-branch']);
  if (h && can(req.user, '*') && db.prepare('SELECT 1 FROM branches WHERE id=? AND active=1').get(h)) return h;
  return req.user.branch_id || 1;
}
function auth(req, res, next) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const s = sessions.get(t);
  if (!s || s.exp < Date.now()) { sessions.delete(t); return res.status(401).json({ error: 'انتهت الجلسة' }); }
  req.user = s.user; req.token = t; req.branchId = branchOf(req);
  next();
}

app.post('/api/logout', auth, (req, res) => { sessions.delete(req.token); res.json({ ok: true }); });
app.get('/api/me', auth, wrap((req, res) => {
  const branches = db.prepare('SELECT id,name FROM branches WHERE active=1 ORDER BY id').all();
  res.json({
    user: { ...req.user, role: (db.prepare('SELECT role FROM users WHERE id=?').get(req.user.id) || {}).role || req.user.role }, settings: getSettings(), perms: permsOf(req.user), branches,
    branch: branches.find(b => b.id === req.branchId) || branches[0],
    roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])),
  });
}));
// ---------- feature routes ----------
require('./routes/catalog')(app, auth);
require('./routes/sales')(app, auth);
require('./routes/finance')(app, auth);
require('./routes/admin')(app, auth);
require('./routes/cloud')(app, auth);
require('./routes/cash')(app, auth); require('./routes/accounting')(app, auth); require('./routes/stockdocs')(app, auth); require('./routes/quotes')(app, auth); require('./routes/preturns')(app, auth);

L.ensureSyncColumns(); // tables created by route modules (stock vouchers, ...)
app.use('/api', (req, res) => res.status(404).json({ error: 'غير موجود' }));
app.use(express.static(path.join(__dirname, 'public')));

if (require.main === module) {
  require('./sync').startAuto();
  app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}  (admin / admin123)`));
}
module.exports = app;
