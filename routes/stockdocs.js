'use strict';
// Stock vouchers (in / out / stocktake adjustment) and product-category management.
const { db, wrap, bad, tx, need, round2, r3, getStock, addStock, setStock, getSettings } = require('../lib');
db.exec(`CREATE TABLE IF NOT EXISTS stock_vouchers(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, note TEXT DEFAULT '', user_id INTEGER, branch_id INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS stock_voucher_items(id INTEGER PRIMARY KEY AUTOINCREMENT, voucher_id INTEGER NOT NULL REFERENCES stock_vouchers(id) ON DELETE CASCADE, product_id INTEGER NOT NULL, name TEXT NOT NULL, qty REAL NOT NULL, before_qty REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0, note TEXT DEFAULT '');`);
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && !isNaN(Date.parse(s));
const KINDS = { in: 'سند إدخال', out: 'سند إخراج', adjust: 'تسوية جرد' };

module.exports = (app, auth) => {
  const perm = need('products.edit');

  app.get('/api/stock-vouchers', auth, need('products.view'), wrap((req, res) => {
    const from = isDate(req.query.from) ? req.query.from : '0000-01-01', to = isDate(req.query.to) ? req.query.to : '9999-12-31';
    const kind = KINDS[req.query.kind] ? req.query.kind : '';
    const rows = db.prepare(`SELECT v.id,v.kind,v.note,v.created_at,u.name user,COUNT(i.id) items,COALESCE(SUM(i.qty),0) qty,COALESCE(SUM(i.qty*i.cost),0) value
      FROM stock_vouchers v LEFT JOIN stock_voucher_items i ON i.voucher_id=v.id LEFT JOIN users u ON u.id=v.user_id
      WHERE v.branch_id=? AND date(v.created_at)>=? AND date(v.created_at)<=? AND (?='' OR v.kind=?) GROUP BY v.id ORDER BY v.id DESC LIMIT 300`).all(req.branchId, from, to, kind, kind);
    res.json(rows.map(r => ({ ...r, qty: r3(r.qty), value: round2(r.value) })));
  }));
  app.get('/api/stock-vouchers/:id', auth, need('products.view'), wrap((req, res) => {
    const v = db.prepare('SELECT * FROM stock_vouchers WHERE id=? AND branch_id=?').get(req.params.id, req.branchId);
    if (!v) throw Object.assign(new Error('غير موجود'), { status: 404 });
    res.json({ ...v, items: db.prepare('SELECT * FROM stock_voucher_items WHERE voucher_id=?').all(v.id) });
  }));

  // body: { kind: in|out|adjust, note, items: [{product_id, qty, note}] }  (adjust: qty = the counted quantity)
  app.post('/api/stock-vouchers', auth, perm, wrap((req, res) => {
    const b = req.body || {}, kind = b.kind;
    if (!KINDS[kind]) throw bad('نوع السند غير صحيح');
    if (!Array.isArray(b.items) || !b.items.length) throw bad('أضف أصنافاً للسند');
    const allowNeg = getSettings().allow_negative_stock === '1';
    const out = tx(() => {
      const r = db.prepare('INSERT INTO stock_vouchers(kind,note,user_id,branch_id) VALUES(?,?,?,?)').run(kind, String(b.note || '').slice(0, 200), req.user.id, req.branchId);
      const vid = Number(r.lastInsertRowid), seen = new Set();
      for (const it of b.items) {
        const p = db.prepare('SELECT id,name,cost,track_serial FROM products WHERE id=? AND active=1').get(it.product_id);
        if (!p) throw bad('صنف غير موجود');
        if (p.track_serial) throw bad(`الصنف ${p.name} يُتتبع بالسيريال، عدّل مخزونه من المشتريات أو السيريالات`);
        if (seen.has(p.id)) throw bad(`الصنف ${p.name} مكرر في السند`); seen.add(p.id);
        const q = Number(it.qty); if (!isFinite(q) || q < 0 || (kind !== 'adjust' && q <= 0)) throw bad(`كمية غير صحيحة للصنف ${p.name}`);
        const before = getStock(p.id, req.branchId);
        let delta = kind === 'in' ? q : kind === 'out' ? -q : r3(q - before);
        if (before + delta < -1e-9 && !allowNeg) throw bad(`الكمية غير كافية للصنف ${p.name} (المتوفر ${before})`);
        if (Math.abs(delta) < 1e-9 && kind === 'adjust') continue;
        addStock(p.id, req.branchId, delta);
        db.prepare('INSERT INTO stock_voucher_items(voucher_id,product_id,name,qty,before_qty,cost,note) VALUES(?,?,?,?,?,?,?)').run(vid, p.id, p.name, delta, before, p.cost, String(it.note || '').slice(0, 120));
      }
      if (!db.prepare('SELECT 1 FROM stock_voucher_items WHERE voucher_id=?').get(vid)) throw bad('لا توجد فروقات لتسجيلها');
      return { id: vid };
    });
    res.json(out);
  }));

  // ---------- categories ----------
  app.get('/api/categories', auth, need('products.view'), wrap((req, res) => {
    const names = db.prepare("SELECT name FROM product_groups UNION SELECT category FROM products WHERE active=1 AND category<>'' ORDER BY 1").all().map(r => r.name);
    const cnt = new Map(db.prepare("SELECT category c,COUNT(*) n FROM products WHERE active=1 AND category<>'' GROUP BY category").all().map(r => [r.c, r.n]));
    res.json(names.map(name => ({ name, count: cnt.get(name) || 0 })));
  }));
  app.put('/api/categories/:name', auth, perm, wrap((req, res) => {
    const old = req.params.name, nn = String(req.body.name || '').trim();
    if (!nn) throw bad('اسم الفئة مطلوب');
    tx(() => {
      if (nn !== old && db.prepare('SELECT 1 FROM product_groups WHERE name=?').get(nn)) throw bad('الفئة موجودة مسبقاً');
      db.prepare('UPDATE product_groups SET name=? WHERE name=?').run(nn, old);
      db.prepare('INSERT OR IGNORE INTO product_groups(name) VALUES(?)').run(nn);
      db.prepare('UPDATE products SET category=? WHERE category=?').run(nn, old);
    });
    res.json({ ok: true });
  }));
};
