'use strict';
// Price quotations: no effect on stock, cash or the books until converted into a sale.
const { db, wrap, bad, tx, need, round2, branchScope, getSettings, can } = require('../lib');
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && !isNaN(Date.parse(s));

module.exports = (app, auth) => {
  const perm = need('quotes');
  app.get('/api/quotes', auth, perm, wrap((req, res) => {
    const br = branchScope(req), q = `%${String(req.query.q || '').trim()}%`, st = String(req.query.status || '');
    const from = isDate(req.query.from) ? req.query.from : '0000-01-01', to = isDate(req.query.to) ? req.query.to : '9999-12-31';
    res.json(db.prepare(`SELECT q.*,COALESCE(c.name,'زبون نقدي') customer FROM quotes q LEFT JOIN customers c ON c.id=q.customer_id
      WHERE (?=0 OR q.branch_id=?) AND date(q.created_at)>=? AND date(q.created_at)<=? AND (?='' OR q.status=?) AND (COALESCE(c.name,'زبون نقدي') LIKE ? OR CAST(q.id AS TEXT) LIKE ? OR q.note LIKE ?)
      ORDER BY q.id DESC LIMIT 400`).all(br, br, from, to, st, st, q, q, q));
  }));
  app.get('/api/quotes/:id', auth, perm, wrap((req, res) => {
    const q = db.prepare("SELECT q.*,COALESCE(c.name,'زبون نقدي') customer,c.phone customer_phone FROM quotes q LEFT JOIN customers c ON c.id=q.customer_id WHERE q.id=?").get(req.params.id);
    if (!q) throw Object.assign(new Error('غير موجود'), { status: 404 });
    q.items = db.prepare('SELECT * FROM quote_items WHERE quote_id=?').all(q.id);
    res.json(q);
  }));
  app.post('/api/quotes', auth, perm, wrap((req, res) => {
    const b = req.body || {};
    if (!can(req.user, 'discount') && (Number(b.discount) > 0 || (b.items || []).some(i => Number(i.discount) > 0))) throw Object.assign(bad('غير مصرح بإضافة خصومات'), { status: 403 });
    if (!Array.isArray(b.items) || !b.items.length) throw bad('أضف أصنافاً لعرض السعر');
    const out = tx(() => {
      const cid = b.customer_id ? Number(b.customer_id) : null;
      if (cid && !db.prepare('SELECT 1 FROM customers WHERE id=?').get(cid)) throw bad('عميل غير موجود');
      let sub = 0; const lines = b.items.map(it => {
        const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(it.product_id); if (!p) throw bad('منتج غير موجود');
        const qty = Number(it.qty), price = Number(it.price), ld = Math.min(Math.max(Number(it.discount) || 0, 0), qty * price);
        if (!(qty > 0) || !(price >= 0)) throw bad('كمية أو سعر غير صحيح');
        sub += qty * price - ld; return { p, qty, price, ld, unit: String(it.unit || p.base_unit), factor: Number(it.factor) || 1 };
      });
      sub = round2(sub);
      const disc = round2(Math.min(Math.max(Number(b.discount) || 0, 0), sub)), st = getSettings();
      const tax = st.tax_enabled === '1' ? round2((sub - disc) * Number(st.tax_rate || 0) / 100) : 0;
      const when = isDate(b.date) ? b.date + ' ' + new Date().toTimeString().slice(0, 8) : null;
      const r = db.prepare("INSERT INTO quotes(customer_id,user_id,branch_id,tier,subtotal,discount,tax,total,note,valid_until,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,COALESCE(?,datetime('now','localtime')))")
        .run(cid, req.user.id, req.branchId, String(b.tier || 'price'), sub, disc, tax, round2(sub - disc + tax), String(b.note || '').slice(0, 200), isDate(b.valid_until) ? b.valid_until : null, when);
      const id = Number(r.lastInsertRowid);
      for (const l of lines) db.prepare('INSERT INTO quote_items(quote_id,product_id,name,qty,price,line_disc,unit,factor) VALUES(?,?,?,?,?,?,?,?)').run(id, l.p.id, l.p.name, l.qty, l.price, round2(l.ld), l.unit, l.factor);
      return { id, total: round2(sub - disc + tax) };
    });
    res.json(out);
  }));
  app.post('/api/quotes/:id/converted', auth, perm, wrap((req, res) => {
    const q = db.prepare('SELECT status FROM quotes WHERE id=?').get(req.params.id);
    if (!q) throw bad('غير موجود'); if (q.status !== 'open') throw bad('تم تحويل هذا العرض سابقاً');
    db.prepare("UPDATE quotes SET status='converted',sale_id=? WHERE id=?").run(Number(req.body.sale_id) || null, req.params.id);
    res.json({ ok: true });
  }));
  app.delete('/api/quotes/:id', auth, need('delete'), wrap((req, res) => {
    const q = db.prepare('SELECT status FROM quotes WHERE id=?').get(req.params.id);
    if (q && q.status === 'converted') throw bad('لا يمكن حذف عرض تم تحويله إلى فاتورة');
    db.prepare('DELETE FROM quotes WHERE id=?').run(req.params.id); res.json({ ok: true });
  }));
};
