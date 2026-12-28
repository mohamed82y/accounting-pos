'use strict';
const { db, wrap, bad, tx, need, hashPassword, getSettings, ROLES } = require('../lib');

module.exports = (app, auth) => {
  const adminOnly = need('*');

  // ---------- owner dashboard sync (Supabase) ----------
  const sync = require('../sync');
  const syncView = () => { const c = sync.cfg(); return { url: c.url || '', key: c.key || '', email: c.email || '', has_password: !!c.password, auto: c.auto === '1', last_sync: c.last_sync || '', last_error: c.last_error || '' }; };
  app.get('/api/sync', auth, adminOnly, wrap((req, res) => res.json(syncView())));
  app.put('/api/sync', auth, adminOnly, wrap((req, res) => {
    const b = req.body || {};
    if (b.url && !/^https:\/\//i.test(String(b.url).trim()) && !/^http:\/\/localhost/i.test(String(b.url).trim())) throw bad('الرابط يجب أن يبدأ بـ https://');
    for (const k of ['url', 'key', 'email']) if (k in b) sync.setCfg(k, String(b[k]).trim());
    if (b.password) sync.setCfg('password', String(b.password));
    if ('auto' in b) sync.setCfg('auto', b.auto ? '1' : '0');
    res.json(syncView());
  }));
  app.get('/api/sync/inspect', auth, adminOnly, async (req, res) => {
    try { res.json(await sync.inspectRemote()); } catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.post('/api/sync/import', auth, adminOnly, async (req, res) => {
    try { res.json(await sync.importPhone(!!req.body?.apply, { branch: req.branchId, userId: req.user.id })); } catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.post('/api/sync/run', auth, adminOnly, async (req, res) => {
    try { res.json({ ok: true, ...(await sync.pushNow()), ...syncView() }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });

  // ---------- settings ----------
  app.get('/api/settings', auth, wrap((req, res) => res.json(getSettings())));
  app.put('/api/settings', auth, need('settings'), wrap((req, res) => {
    const allowed = ['store_name', 'currency', 'low_stock_default', 'expiry_days', 'receipt_footer', 'phone_country_code', 'scale_prefix', 'scale_mode', 'store_address', 'store_phone', 'receipt_paper', 'allow_negative_stock', 'tax_enabled', 'tax_rate', 'enforce_credit'];
    if ('receipt_paper' in req.body && !['80', 'a5'].includes(req.body.receipt_paper)) throw bad('حجم ورق غير صحيح');
    if ('allow_negative_stock' in req.body) req.body.allow_negative_stock = String(req.body.allow_negative_stock) === '1' ? '1' : '0';
    for (const k of ['tax_enabled', 'enforce_credit']) if (k in req.body) req.body[k] = String(req.body[k]) === '1' ? '1' : '0';
    if ('tax_rate' in req.body) { const r = Number(req.body.tax_rate); if (!(r >= 0 && r <= 100)) throw bad('نسبة الضريبة غير صحيحة'); req.body.tax_rate = String(r); }
    if ('scale_mode' in req.body && !['weight', 'price'].includes(req.body.scale_mode)) throw bad('نوع الميزان غير صحيح');
    tx(() => {
      for (const k of allowed) if (k in req.body)
        db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(req.body[k]));
    });
    res.json(getSettings());
  }));

  // ---------- branches ----------
  app.get('/api/branches', auth, wrap((req, res) => res.json(db.prepare('SELECT * FROM branches ORDER BY id').all())));
  app.post('/api/branches', auth, adminOnly, wrap((req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw bad('اسم الفرع مطلوب');
    const r = db.prepare('INSERT INTO branches(name,address) VALUES(?,?)').run(name, String(req.body.address || ''));
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  app.put('/api/branches/:id', auth, adminOnly, wrap((req, res) => {
    const id = Number(req.params.id);
    const name = String(req.body.name || '').trim();
    if (!name) throw bad('اسم الفرع مطلوب');
    const active = req.body.active === 0 || req.body.active === false ? 0 : 1;
    if (id === 1 && !active) throw bad('لا يمكن تعطيل الفرع الرئيسي');
    if (!active && db.prepare('SELECT 1 FROM users WHERE branch_id=? AND active=1').get(id)) throw bad('يوجد مستخدمون فعالون في هذا الفرع، انقلهم أولاً');
    db.prepare('UPDATE branches SET name=?,address=?,active=? WHERE id=?').run(name, String(req.body.address || ''), active, id);
    res.json({ ok: true });
  }));

  // ---------- users & roles ----------
  const L2 = require('../lib'); const usersPerm = need('users');
  const isAdminReq = req => L2.can(req.user, '*');
  const cleanPerms = (list, req) => {
    if (!Array.isArray(list)) throw bad('قائمة الصلاحيات غير صحيحة');
    const out = [...new Set(list.map(String))].filter(p => L2.ALL_PERMS.includes(p));
    if (!isAdminReq(req)) { const mine = L2.permsOf(req.user); for (const p of out) if (!mine.includes(p)) throw bad('لا يمكنك منح صلاحية لا تملكها: ' + p); }
    return out;
  };
  const dropRoleSessions = (roleKey, req) => { for (const u of db.prepare('SELECT id FROM users WHERE role=?').all(roleKey)) if (u.id !== req.user.id) req.app.locals.dropSessions?.(u.id); };
  app.get('/api/roles', auth, usersPerm, wrap((req, res) => {
    const cnt = Object.fromEntries(db.prepare('SELECT role,COUNT(*) n FROM users WHERE active=1 GROUP BY role').all().map(r => [r.role, r.n]));
    res.json({ catalog: L2.PERM_CATALOG, roles: Object.entries(ROLES).map(([key, r]) => ({ key, label: r.label, perms: r.perms, builtin: r.builtin, users: cnt[key] || 0 })) });
  }));
  app.post('/api/roles', auth, usersPerm, wrap((req, res) => {
    const label = String(req.body.label || '').trim(); if (!label) throw bad('اكتب اسم الدور');
    if (Object.values(ROLES).some(r => r.label === label)) throw bad('يوجد دور بنفس الاسم');
    const perms = cleanPerms(req.body.perms || [], req);
    const key = 'role_' + Date.now().toString(36);
    db.prepare('INSERT INTO roles(key,label,perms,builtin) VALUES(?,?,?,0)').run(key, label, JSON.stringify(perms));
    L2.loadRoles(); res.json({ key });
  }));
  app.put('/api/roles/:key', auth, usersPerm, wrap((req, res) => {
    const key = req.params.key, r = ROLES[key]; if (!r) throw bad('الدور غير موجود');
    if (key === 'admin') throw bad('دور مدير النظام ثابت ولا يمكن تعديله');
    if (!isAdminReq(req) && r.perms.includes('*')) throw bad('غير مصرح');
    const label = req.body.label == null ? r.label : String(req.body.label).trim(); if (!label) throw bad('اكتب اسم الدور');
    if (Object.entries(ROLES).some(([k, x]) => k !== key && x.label === label)) throw bad('يوجد دور بنفس الاسم');
    const perms = req.body.perms == null ? r.perms : cleanPerms(req.body.perms, req);
    db.prepare('UPDATE roles SET label=?,perms=? WHERE key=?').run(label, JSON.stringify(perms), key);
    L2.loadRoles(); dropRoleSessions(key, req); res.json({ ok: true });
  }));
  app.delete('/api/roles/:key', auth, usersPerm, wrap((req, res) => {
    const r = ROLES[req.params.key]; if (!r) throw bad('الدور غير موجود');
    if (r.builtin) throw bad('لا يمكن حذف دور أساسي');
    if (db.prepare('SELECT 1 FROM users WHERE role=?').get(req.params.key)) throw bad('هناك مستخدمون على هذا الدور، انقلهم لدور آخر أولاً');
    db.prepare('DELETE FROM roles WHERE key=?').run(req.params.key); L2.loadRoles(); res.json({ ok: true });
  }));
  app.get('/api/users', auth, usersPerm, wrap((req, res) => {
    res.json(db.prepare('SELECT u.id,u.username,u.name,u.role,u.active,u.branch_id,u.perms,b.name branch FROM users u LEFT JOIN branches b ON b.id=u.branch_id ORDER BY u.id').all()
      .map(u => ({ ...u, custom: !!u.perms, perms: u.perms ? JSON.parse(u.perms) : null, effective: u.perms ? JSON.parse(u.perms) : (ROLES[u.role] || { perms: [] }).perms })));
  }));
  const guardRole = (req, role) => { if (role && ROLES[role] && ROLES[role].perms.includes('*') && !isAdminReq(req)) throw Object.assign(bad('غير مصرح بمنح دور المدير'), { status: 403 }); };
  app.post('/api/users', auth, usersPerm, wrap((req, res) => {
    const { username, name, password, role = 'cashier', branch_id = 1 } = req.body || {};
    if (!username || !name || !password || String(password).length < 6) throw bad('أكمل البيانات (كلمة المرور 6 أحرف على الأقل)');
    if (!ROLES[role]) throw bad('صلاحية غير صحيحة'); guardRole(req, role);
    if (!db.prepare('SELECT 1 FROM branches WHERE id=? AND active=1').get(Number(branch_id))) throw bad('فرع غير صحيح');
    try {
      const r = db.prepare('INSERT INTO users(username,name,password_hash,role,branch_id) VALUES(?,?,?,?,?)')
        .run(String(username).trim(), String(name).trim(), hashPassword(String(password)), role, Number(branch_id));
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('اسم المستخدم موجود مسبقاً'); throw e; }
  }));
  app.put('/api/users/:id', auth, usersPerm, wrap((req, res) => {
    const { name, role, active, password, branch_id } = req.body || {};
    const id = Number(req.params.id);
    const target = db.prepare('SELECT role FROM users WHERE id=?').get(id); if (!target) throw bad('مستخدم غير موجود');
    if (ROLES[target.role] && ROLES[target.role].perms.includes('*') && !isAdminReq(req)) throw Object.assign(bad('غير مصرح بتعديل حساب مدير'), { status: 403 });
    if (id === req.user.id && (active === 0 || active === false || (role && role !== target.role)))
      throw bad('لا يمكنك تعطيل حسابك أو تغيير صلاحيتك');
    if (role && !ROLES[role]) throw bad('صلاحية غير صحيحة'); guardRole(req, role);
    if (branch_id != null && !db.prepare('SELECT 1 FROM branches WHERE id=? AND active=1').get(Number(branch_id))) throw bad('فرع غير صحيح');
    let custom;
    if ('perms' in (req.body || {})) {
      if (id === req.user.id) throw bad('لا يمكنك تغيير صلاحيات حسابك بنفسك');
      custom = req.body.perms === null ? null : cleanPerms(req.body.perms, req);
      if (custom && custom.includes('*')) throw bad('غير مسموح');
    }
    tx(() => {
      if (name) db.prepare('UPDATE users SET name=? WHERE id=?').run(name, id);
      if (role) db.prepare('UPDATE users SET role=? WHERE id=?').run(role, id);
      if (custom !== undefined) db.prepare('UPDATE users SET perms=? WHERE id=?').run(custom === null ? null : JSON.stringify(custom), id);
      if (branch_id != null) db.prepare('UPDATE users SET branch_id=? WHERE id=?').run(Number(branch_id), id);
      if (active != null) db.prepare('UPDATE users SET active=? WHERE id=?').run(active ? 1 : 0, id);
      if (password) {
        if (String(password).length < 6) throw bad('كلمة المرور قصيرة');
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(String(password)), id);
      }
    });
    L2.clearPermCache();
    if (id !== req.user.id) req.app.locals.dropSessions?.(id); // force re-login so new role/branch applies
    res.json({ ok: true });
  }));

  // ---------- audit log ----------
  app.get('/api/audit', auth, adminOnly, wrap((req, res) => {
    const q = `%${req.query.q || ''}%`;
    const user = req.query.user ? String(req.query.user) : null;
    const rows = db.prepare(
      `SELECT a.*,b.name branch FROM audit_log a LEFT JOIN branches b ON b.id=a.branch_id
       WHERE (a.action LIKE ? OR a.details LIKE ?) AND (? IS NULL OR a.username=?)
         AND (? IS NULL OR date(a.created_at)>=date(?)) AND (? IS NULL OR date(a.created_at)<=date(?))
       ORDER BY a.id DESC LIMIT 500`
    ).all(q, q, user, user, req.query.from || null, req.query.from || null, req.query.to || null, req.query.to || null);
    res.json(rows);
  }));
};
