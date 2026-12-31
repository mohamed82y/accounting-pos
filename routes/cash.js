'use strict';
const { db, wrap, bad, tx, need, round2, customerDebts, supplierBalances } = require('../lib');
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && !isNaN(Date.parse(s));
const ACCTS = { cash: 'الصندوق (نقداً)', bank: 'البنك / المحفظة' };

// Every money movement of the shop, derived from the recorded operations of one branch.
function movements(branch) {
  const rows = [];
  const add = (at, type, ref, party, note, acct, inn, out) => { if (inn > 0.0001 || out > 0.0001) rows.push({ at, date: String(at).slice(0, 10), type, ref, party: party || '', note: note || '', acct, in: round2(inn), out: round2(out) }); };
  for (const s of db.prepare("SELECT s.id,s.created_at,s.paid,s.cash_paid,s.pay_method,s.pay_ref,COALESCE(c.name,'زبون نقدي') party FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.branch_id=? AND s.paid>0").all(branch)) {
    add(s.created_at, 'مبيعات', 'فاتورة #' + s.id, s.party, s.pay_ref, 'cash', s.cash_paid, 0);
    add(s.created_at, 'مبيعات', 'فاتورة #' + s.id, s.party, s.pay_ref, 'bank', s.paid - s.cash_paid, 0);
  }
  for (const p of db.prepare("SELECT d.id,d.created_at,d.amount,d.note,d.method,c.name party FROM debt_payments d JOIN customers c ON c.id=d.customer_id WHERE d.branch_id=? AND d.method<>'discount'").all(branch))
    add(p.created_at, 'سند قبض', 'قبض #' + p.id, p.party, p.note, p.method === 'bank' ? 'bank' : 'cash', p.amount, 0);
  for (const r of db.prepare("SELECT r.id,r.created_at,r.cash_refund,r.sale_id,COALESCE(c.name,'زبون نقدي') party FROM returns r JOIN sales s ON s.id=r.sale_id LEFT JOIN customers c ON c.id=s.customer_id WHERE r.branch_id=? AND r.cash_refund>0").all(branch))
    add(r.created_at, 'مرتجع مبيعات', 'مرتجع #' + r.id, r.party, 'فاتورة #' + r.sale_id, 'cash', 0, r.cash_refund);
  for (const r of db.prepare("SELECT r.id,r.created_at,r.cash_refund,r.bank_refund,s.name party FROM purchase_returns r JOIN suppliers s ON s.id=r.supplier_id WHERE r.branch_id=? AND (r.cash_refund>0 OR r.bank_refund>0)").all(branch)) {
    if (r.cash_refund > 0) add(r.created_at, 'مرتجع مشتريات', 'مرتجع شراء #' + r.id, r.party, '', 'cash', r.cash_refund, 0);
    if (r.bank_refund > 0) add(r.created_at, 'مرتجع مشتريات', 'مرتجع شراء #' + r.id, r.party, '', 'bank', r.bank_refund, 0);
  }
  for (const p of db.prepare("SELECT p.id,p.created_at,p.paid,p.cash_paid,s.name party FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.branch_id=? AND p.paid>0").all(branch)) {
    if (p.cash_paid > 0) add(p.created_at, 'مشتريات', 'شراء #' + p.id, p.party, '', 'cash', 0, p.cash_paid);
    if (p.paid - p.cash_paid > 0.0001) add(p.created_at, 'مشتريات', 'شراء #' + p.id, p.party, '', 'bank', 0, p.paid - p.cash_paid);
  }
  for (const p of db.prepare("SELECT d.id,d.created_at,d.amount,d.note,d.method,s.name party FROM supplier_payments d JOIN suppliers s ON s.id=d.supplier_id WHERE d.branch_id=? AND d.method<>'discount'").all(branch))
    add(p.created_at, 'سند صرف', 'صرف #' + p.id, p.party, p.note, p.method === 'bank' ? 'bank' : 'cash', 0, p.amount);
  for (const e of db.prepare('SELECT id,created_at,amount,title,category,kind FROM expenses WHERE branch_id=?').all(branch))
    if (e.kind === 'income') add(e.created_at, 'إيراد آخر', 'إيراد #' + e.id, e.category, e.title, 'cash', e.amount, 0);
    else add(e.created_at, 'مصروف', 'مصروف #' + e.id, e.category, e.title, 'cash', 0, e.amount);
  for (const o of db.prepare('SELECT * FROM cash_ops WHERE branch_id=?').all(branch)) {
    const k = { deposit: 'إيداع', withdraw: 'سحب', transfer: 'تحويل' }[o.kind], ref = k + ' #' + o.id;
    if (o.from_acct) add(o.created_at, k, ref, ACCTS[o.to_acct] || '', o.reason, o.from_acct, 0, o.amount);
    if (o.to_acct) add(o.created_at, k, ref, ACCTS[o.from_acct] || '', o.reason, o.to_acct, o.amount, 0);
  }
  rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return rows;
}
const balances = rows => { const b = { cash: 0, bank: 0 }; for (const r of rows) b[r.acct] += r.in - r.out; return { cash: round2(b.cash), bank: round2(b.bank) }; };

module.exports = (app, auth) => {
  const perm = need('cash');

  app.get('/api/cash/book', auth, perm, wrap((req, res) => {
    const all = movements(req.branchId);
    const from = isDate(req.query.from) ? req.query.from : '0000-01-01', to = isDate(req.query.to) ? req.query.to : '9999-12-31';
    const acct = ['cash', 'bank'].includes(req.query.acct) ? req.query.acct : 'all';
    const before = all.filter(r => r.date < from), inRange = all.filter(r => r.date >= from && r.date <= to && (acct === 'all' || r.acct === acct));
    const opening = balances(before), run = { ...opening };
    const rows = inRange.map(r => { run[r.acct] = round2(run[r.acct] + r.in - r.out); return { ...r, balance: run[r.acct] }; });
    res.json({
      rows: rows.reverse().slice(0, 1500), opening, balances: balances(all),
      total_in: round2(inRange.reduce((a, r) => a + r.in, 0)), total_out: round2(inRange.reduce((a, r) => a + r.out, 0)),
    });
  }));

  // ----- deposits / withdrawals / transfers -----
  app.get('/api/cash/ops', auth, perm, wrap((req, res) => {
    const from = isDate(req.query.from) ? req.query.from : '0000-01-01', to = isDate(req.query.to) ? req.query.to : '9999-12-31';
    const kind = ['deposit', 'withdraw', 'transfer'].includes(req.query.kind) ? req.query.kind : '';
    const q = '%' + String(req.query.q || '').trim() + '%';
    const rows = db.prepare(`SELECT o.*,u.name user FROM cash_ops o LEFT JOIN users u ON u.id=o.user_id
      WHERE o.branch_id=? AND date(o.created_at)>=? AND date(o.created_at)<=? AND (?='' OR o.kind=?) AND (o.reason LIKE ? OR o.ref LIKE ? OR u.name LIKE ?) ORDER BY o.id DESC LIMIT 500`)
      .all(req.branchId, from, to, kind, kind, q, q, q);
    const sum = k => round2(rows.filter(r => r.kind === k).reduce((a, r) => a + r.amount, 0));
    res.json({ rows, balances: balances(movements(req.branchId)), deposits: sum('deposit'), withdrawals: sum('withdraw') });
  }));
  app.post('/api/cash/ops', auth, perm, wrap((req, res) => {
    const b = req.body || {}, kind = b.kind, amount = round2(b.amount);
    if (!['deposit', 'withdraw', 'transfer'].includes(kind)) throw bad('نوع العملية غير صحيح');
    if (!(amount > 0)) throw bad('المبلغ غير صحيح');
    const reason = String(b.reason || '').trim();
    if (kind !== 'transfer' && !reason) throw bad('اكتب سبب العملية');
    let from = null, to = null;
    if (kind === 'deposit') to = b.acct;
    else if (kind === 'withdraw') from = b.acct;
    else { from = b.from; to = b.to; }
    for (const a of [from, to]) if (a !== null && !ACCTS[a]) throw bad('الحساب غير صحيح');
    if (kind === 'deposit' && !to) throw bad('اختر الحساب');
    if (kind === 'withdraw' && !from) throw bad('اختر الحساب');
    if (kind === 'transfer' && (!from || !to || from === to)) throw bad('اختر حسابين مختلفين');
    if (from) {
      const have = balances(movements(req.branchId))[from];
      if (amount > have + 0.001) throw bad(`الرصيد غير كافٍ في ${ACCTS[from]} (المتوفر ${have})`);
    }
    const r = db.prepare('INSERT INTO cash_ops(kind,from_acct,to_acct,amount,reason,ref,user_id,branch_id) VALUES(?,?,?,?,?,?,?,?)')
      .run(kind, from, to, amount, reason, String(b.ref || '').trim(), req.user.id, req.branchId);
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  }));

  // ----- vouchers: receipt (from customer), payment (to supplier), discounts -----
  const KINDS = {
    receipt: { table: 'debt_payments', col: 'customer_id', party: 'customers', method: true, label: 'سند قبض' },
    discount_customer: { table: 'debt_payments', col: 'customer_id', party: 'customers', method: false, label: 'سند خصم عميل' },
    payment: { table: 'supplier_payments', col: 'supplier_id', party: 'suppliers', method: true, label: 'سند صرف' },
    discount_supplier: { table: 'supplier_payments', col: 'supplier_id', party: 'suppliers', method: false, label: 'سند خصم مورد' },
  };
  app.post('/api/vouchers', auth, perm, wrap((req, res) => {
    const b = req.body || {}, k = KINDS[b.kind];
    if (!k) throw bad('نوع السند غير صحيح');
    const amount = round2(b.amount);
    if (!(amount > 0)) throw bad('المبلغ غير صحيح');
    const isCust = k.party === 'customers';
    const [p] = isCust ? customerDebts(b.party_id) : supplierBalances(b.party_id);
    if (!p) throw bad(isCust ? 'العميل غير موجود' : 'المورد غير موجود');
    const due = isCust ? p.debt : p.balance;
    if (amount > due + 0.001) throw bad(`المبلغ أكبر من ${isCust ? 'الدين' : 'المستحق'} (${due})`);
    const method = k.method ? (b.method === 'bank' ? 'bank' : 'cash') : 'discount';
    const date = isDate(b.date) ? b.date : null;
    const note = String(b.note || '').trim();
    const r = db.prepare(`INSERT INTO ${k.table}(${k.col},amount,note,method,branch_id,created_at) VALUES(?,?,?,?,?,COALESCE(?,datetime('now','localtime')))`)
      .run(p.id, amount, note, method, req.branchId, date ? date + ' ' + new Date().toTimeString().slice(0, 8) : null);
    res.json({ ok: true, id: Number(r.lastInsertRowid), label: k.label, party: p.name, amount, remaining: round2(due - amount) });
  }));
  app.get('/api/vouchers', auth, perm, wrap((req, res) => {
    const k = KINDS[req.query.kind]; if (!k) throw bad('نوع السند غير صحيح');
    const wantDiscount = !k.method;
    const rows = db.prepare(`SELECT d.id,d.amount,d.note,d.method,d.created_at,p.name party FROM ${k.table} d JOIN ${k.party} p ON p.id=d.${k.col}
      WHERE d.branch_id=? AND ((?=1 AND d.method='discount') OR (?=0 AND d.method<>'discount')) ORDER BY d.id DESC LIMIT 30`).all(req.branchId, wantDiscount ? 1 : 0, wantDiscount ? 1 : 0);
    res.json(rows.map(r => ({ ...r, label: k.label })));
  }));
};

module.exports.movements = movements; module.exports.balances = balances;
