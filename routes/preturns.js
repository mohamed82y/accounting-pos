'use strict';
// Purchase returns: stock goes down, the refund is either deducted from the supplier balance, or taken back in cash / to the bank.
const { db, wrap, bad, tx, need, round2, r3, getStock, addStock, branchScope, getSettings, supplierBalances } = require('../lib');
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && !isNaN(Date.parse(s));

module.exports = (app, auth) => {
  const perm = need('purchases');
  app.get('/api/purchase-returns', auth, perm, wrap((req, res) => {
    const br = branchScope(req), q = `%${String(req.query.q || '').trim()}%`;
    const from = isDate(req.query.from) ? req.query.from : '0000-01-01', to = isDate(req.query.to) ? req.query.to : '9999-12-31', m = String(req.query.method || '');
    res.json(db.prepare(`SELECT r.*,s.name supplier FROM purchase_returns r JOIN suppliers s ON s.id=r.supplier_id
      WHERE (?=0 OR r.branch_id=?) AND date(r.created_at)>=? AND date(r.created_at)<=? AND (?='' OR r.refund_method=?) AND (s.name LIKE ? OR CAST(r.id AS TEXT) LIKE ? OR r.note LIKE ?)
      ORDER BY r.id DESC LIMIT 400`).all(br, br, from, to, m, m, q, q, q));
  }));
  app.get('/api/purchase-returns/:id', auth, perm, wrap((req, res) => {
    const r = db.prepare('SELECT r.*,s.name supplier FROM purchase_returns r JOIN suppliers s ON s.id=r.supplier_id WHERE r.id=?').get(req.params.id);
    if (!r) throw Object.assign(new Error('غير موجود'), { status: 404 });
    r.items = db.prepare('SELECT * FROM purchase_return_items WHERE return_id=?').all(r.id); res.json(r);
  }));
  // how much of each product of a purchase can still be returned (base units)
  app.get('/api/purchases/:id/returnable', auth, perm, wrap((req, res) => {
    const items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id=?').all(req.params.id);
    const done = db.prepare('SELECT i.product_id pid,SUM(i.qty*i.factor) q FROM purchase_return_items i JOIN purchase_returns r ON r.id=i.return_id WHERE r.purchase_id=? GROUP BY i.product_id').all(req.params.id);
    const dm = new Map(done.map(d => [d.pid, d.q]));
    res.json(items.map(i => ({ ...i, factor: i.factor || 1, left_base: r3(Math.max(i.qty * (i.factor || 1) - (dm.get(i.product_id) || 0), 0)) })));
  }));
  app.post('/api/purchase-returns', auth, perm, wrap((req, res) => {
    const b = req.body || {};
    if (!Array.isArray(b.items) || !b.items.length) throw bad('أضف الأصناف المرتجعة');
    const out = tx(() => {
      const sid = Number(b.supplier_id); if (!db.prepare('SELECT 1 FROM suppliers WHERE id=?').get(sid)) throw bad('اختر المورد');
      const purchaseId = b.purchase_id ? Number(b.purchase_id) : null;
      if (purchaseId) { const pu = db.prepare('SELECT supplier_id FROM purchases WHERE id=?').get(purchaseId); if (!pu || pu.supplier_id !== sid) throw bad('فاتورة الشراء لا تخص هذا المورد'); }
      const branch = req.branchId, need_ = new Map(); let total = 0;
      const lines = b.items.map(it => {
        const p = db.prepare('SELECT * FROM products WHERE id=?').get(it.product_id); if (!p) throw bad('منتج غير موجود');
        if (p.track_serial) throw bad(`المنتج ${p.name} يتتبع السيريال — لا يدعمه مرتجع الشراء حالياً`);
        const qty = Number(it.qty), cost = Number(it.cost); if (!(qty > 0) || !(cost >= 0)) throw bad('كمية أو تكلفة غير صحيحة');
        const u = p.base_unit === it.unit || !it.unit ? { name: p.base_unit, factor: 1 } : db.prepare('SELECT name,factor FROM product_units WHERE product_id=? AND name=?').get(p.id, it.unit);
        if (!u) throw bad('وحدة غير صحيحة');
        const base = r3(qty * u.factor); need_.set(p.id, r3((need_.get(p.id) || 0) + base)); total += qty * cost;
        return { p, qty, cost, u, base };
      });
      total = round2(total);
      if (purchaseId) {
        const left = new Map(db.prepare('SELECT * FROM purchase_items WHERE purchase_id=?').all(purchaseId).map(i => [i.product_id, i.qty * (i.factor || 1)]));
        for (const r of db.prepare('SELECT i.product_id pid,SUM(i.qty*i.factor) q FROM purchase_return_items i JOIN purchase_returns r ON r.id=i.return_id WHERE r.purchase_id=? GROUP BY i.product_id').all(purchaseId)) left.set(r.pid, (left.get(r.pid) || 0) - r.q);
        for (const [pid, n] of need_) if (n > (left.get(pid) || 0) + 1e-9) throw bad(`الكمية المرتجعة أكبر من المتبقي في فاتورة الشراء للصنف: ${db.prepare('SELECT name FROM products WHERE id=?').get(pid).name}`);
      }
      if (getSettings().allow_negative_stock !== '1') for (const [pid, n] of need_) { const have = getStock(pid, branch); if (have < n - 1e-9) throw bad(`المخزون لا يكفي للإرجاع: ${db.prepare('SELECT name FROM products WHERE id=?').get(pid).name} (المتوفر ${have})`); }
      const method = ['credit', 'cash', 'bank'].includes(b.refund_method) ? b.refund_method : 'credit';
      let refund = method === 'credit' ? 0 : b.refund_amount == null || b.refund_amount === '' ? total : round2(Math.min(Math.max(Number(b.refund_amount), 0), total));
      const credit = round2(total - refund), bal = supplierBalances(sid)[0].balance;
      if (credit > bal + 0.001) throw bad(`رصيد المورد المستحق عليكم (${bal.toFixed(2)}) أقل من المبلغ المخصوم (${credit.toFixed(2)}). اختر استرداداً نقدياً أو بنكياً للفرق`);
      const when = isDate(b.date) ? b.date + ' ' + new Date().toTimeString().slice(0, 8) : null;
      const r = db.prepare("INSERT INTO purchase_returns(supplier_id,purchase_id,user_id,branch_id,total,refund_method,cash_refund,bank_refund,pay_ref,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,COALESCE(?,datetime('now','localtime')))")
        .run(sid, purchaseId, req.user.id, branch, total, method, method === 'cash' ? refund : 0, method === 'bank' ? refund : 0, String(b.pay_ref || '').slice(0, 80), String(b.note || '').slice(0, 200), when);
      const id = Number(r.lastInsertRowid);
      for (const l of lines) {
        db.prepare('INSERT INTO purchase_return_items(return_id,product_id,name,qty,cost,unit,factor) VALUES(?,?,?,?,?,?,?)').run(id, l.p.id, l.p.name, l.qty, l.cost, l.u.name, l.u.factor);
        addStock(l.p.id, branch, -l.base);
      }
      return { id, total, refund, credit };
    });
    res.json(out);
  }));
};
