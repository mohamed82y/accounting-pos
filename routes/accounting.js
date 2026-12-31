'use strict';
// Derived accounting: journal entries, trial balance and extra reports (all read-only, built from recorded operations).
const { db, wrap, need, round2, customerDebts, supplierBalances, can, bad } = require('../lib');
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && !isNaN(Date.parse(s));
const A = { cash: 'الصندوق', bank: 'البنك / المحفظة', ar: 'العملاء (ذمم مدينة)', ap: 'الموردون (ذمم دائنة)', inv: 'المخزون', sales: 'المبيعات', cogs: 'تكلفة البضاعة المباعة',
  exp: 'المصروفات', other_inc: 'إيرادات أخرى', disc_all: 'خصم مسموح به', disc_earn: 'خصم مكتسب', sret: 'مردودات المبيعات', tax: 'ضريبة مبيعات مستحقة', adj: 'تسويات المخزون', cap: 'رأس المال / إيداعات', draw: 'مسحوبات' };

function journal(branch) {
  const E = [];
  const add = (at, type, ref, desc, pairs) => {
    const lines = pairs.filter(p => p[1] > 0.0001 || p[2] > 0.0001).map(([a, dr, cr]) => ({ acct: a, name: A[a], dr: round2(dr), cr: round2(cr) }));
    if (lines.length) E.push({ at, date: String(at).slice(0, 10), type, ref, desc: desc || '', lines });
  };
  const cogsOf = db.prepare('SELECT COALESCE(SUM(cost*qty),0) v FROM sale_items WHERE sale_id=?');
  for (const s of db.prepare("SELECT s.*,COALESCE(c.name,'زبون نقدي') party FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.branch_id=?").all(branch)) {
    const cg = round2(cogsOf.get(s.id).v);
    add(s.created_at, 'فاتورة بيع', '#' + s.id, s.party, [['cash', s.cash_paid, 0], ['bank', s.paid - s.cash_paid, 0], ['ar', s.total - s.paid, 0], ['disc_all', s.discount, 0], ['sales', 0, s.subtotal], ['tax', 0, s.tax]]);
    add(s.created_at, 'تكلفة بيع', '#' + s.id, s.party, [['cogs', cg, 0], ['inv', 0, cg]]);
  }
  for (const r of db.prepare("SELECT r.*,COALESCE(c.name,'زبون نقدي') party FROM returns r JOIN sales s ON s.id=r.sale_id LEFT JOIN customers c ON c.id=s.customer_id WHERE r.branch_id=?").all(branch)) {
    const cg = round2(db.prepare('SELECT COALESCE(SUM(cost*qty),0) v FROM return_items WHERE return_id=?').get(r.id).v);
    add(r.created_at, 'مرتجع مبيعات', '#' + r.id, r.party, [['sret', r.cash_refund + r.debt_reduction, 0], ['cash', 0, r.cash_refund], ['ar', 0, r.debt_reduction]]);
    add(r.created_at, 'تكلفة مرتجع', '#' + r.id, r.party, [['inv', cg, 0], ['cogs', 0, cg]]);
  }
  for (const p of db.prepare('SELECT p.*,s.name party FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.branch_id=?').all(branch))
    add(p.created_at, 'فاتورة شراء', '#' + p.id, p.party, [['inv', p.total, 0], ['cash', 0, p.cash_paid], ['bank', 0, p.paid - p.cash_paid], ['ap', 0, p.total - p.paid]]);
  for (const r of db.prepare('SELECT r.*,s.name party FROM purchase_returns r JOIN suppliers s ON s.id=r.supplier_id WHERE r.branch_id=?').all(branch))
    add(r.created_at, 'مرتجع مشتريات', '#' + r.id, r.party, [['cash', r.cash_refund, 0], ['bank', r.bank_refund, 0], ['ap', r.total - r.cash_refund - r.bank_refund, 0], ['inv', 0, r.total]]);
  for (const d of db.prepare('SELECT d.*,c.name party FROM debt_payments d JOIN customers c ON c.id=d.customer_id WHERE d.branch_id=?').all(branch)) {
    if (d.method === 'discount') add(d.created_at, 'خصم عميل', '#' + d.id, d.party, [['disc_all', d.amount, 0], ['ar', 0, d.amount]]);
    else add(d.created_at, 'سند قبض', '#' + d.id, d.party, [[d.method === 'bank' ? 'bank' : 'cash', d.amount, 0], ['ar', 0, d.amount]]);
  }
  for (const d of db.prepare('SELECT d.*,s.name party FROM supplier_payments d JOIN suppliers s ON s.id=d.supplier_id WHERE d.branch_id=?').all(branch)) {
    if (d.method === 'discount') add(d.created_at, 'خصم مورد', '#' + d.id, d.party, [['ap', d.amount, 0], ['disc_earn', 0, d.amount]]);
    else add(d.created_at, 'سند صرف', '#' + d.id, d.party, [['ap', d.amount, 0], [d.method === 'bank' ? 'bank' : 'cash', 0, d.amount]]);
  }
  for (const e of db.prepare('SELECT * FROM expenses WHERE branch_id=?').all(branch)) add(e.created_at, e.kind === 'income' ? 'إيراد آخر' : 'مصروف', '#' + e.id, e.title + (e.category ? ' - ' + e.category : ''), e.kind === 'income' ? [['cash', e.amount, 0], ['other_inc', 0, e.amount]] : [['exp', e.amount, 0], ['cash', 0, e.amount]]);
  for (const o of db.prepare('SELECT * FROM cash_ops WHERE branch_id=?').all(branch)) {
    const k = { deposit: 'إيداع', withdraw: 'سحب', transfer: 'تحويل' }[o.kind];
    const pairs = o.kind === 'deposit' ? [[o.to_acct, o.amount, 0], ['cap', 0, o.amount]] : o.kind === 'withdraw' ? [['draw', o.amount, 0], [o.from_acct, 0, o.amount]] : [[o.to_acct, o.amount, 0], [o.from_acct, 0, o.amount]];
    add(o.created_at, k, '#' + o.id, o.reason, pairs);
  }
  for (const v of db.prepare('SELECT * FROM stock_vouchers WHERE branch_id=?').all(branch)) {
    const val = round2(db.prepare('SELECT COALESCE(SUM(qty*cost),0) x FROM stock_voucher_items WHERE voucher_id=?').get(v.id).x);
    const lab = { in: 'سند إدخال', out: 'سند إخراج', adjust: 'تسوية جرد' }[v.kind];
    add(v.created_at, lab, '#' + v.id, v.note, val >= 0 ? [['inv', val, 0], ['adj', 0, val]] : [['adj', -val, 0], ['inv', 0, -val]]);
  }
  // stock that was entered directly (opening quantities, product edits, cost changes) has no document: balance it so the ledger matches the real stock value
  {
    const ledger = round2(E.reduce((a, e) => a + e.lines.reduce((x, l) => x + (l.acct === 'inv' ? l.dr - l.cr : 0), 0), 0));
    const real = round2(db.prepare('SELECT COALESCE(SUM(MAX(st.qty,0)*p.cost),0) v FROM stock st JOIN products p ON p.id=st.product_id WHERE p.active=1 AND st.branch_id=?').get(branch).v);
    const diff = round2(real - ledger);
    if (Math.abs(diff) > 0.004) add('1970-01-01 00:00:00', 'رصيد افتتاحي', '—', 'مخزون مُدخل مباشرة / تسوية تكلفة', diff > 0 ? [['inv', diff, 0], ['cap', 0, diff]] : [['cap', -diff, 0], ['inv', 0, -diff]]);
  }
  E.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  E.forEach((e, i) => { e.no = i + 1; });
  return E;
}

module.exports = (app, auth) => {
  const perm = need('reports'), acct = need('accounting');
  const range = q => ({ from: isDate(q.from) ? q.from : '0000-01-01', to: isDate(q.to) ? q.to : '9999-12-31' });
  const today = () => new Date().toISOString().slice(0, 10);

  app.get('/api/acct/journal', auth, acct, wrap((req, res) => {
    const { from, to } = range(req.query), type = String(req.query.type || '');
    let rows = journal(req.branchId).filter(e => e.date >= from && e.date <= to && (!type || e.type === type));
    const types = [...new Set(journal(req.branchId).map(e => e.type))];
    const dr = round2(rows.reduce((a, e) => a + e.lines.reduce((x, l) => x + l.dr, 0), 0)), cr = round2(rows.reduce((a, e) => a + e.lines.reduce((x, l) => x + l.cr, 0), 0));
    res.json({ count: rows.length, dr, cr, types, rows: rows.reverse().slice(0, 600) });
  }));

  app.get('/api/acct/trial', auth, acct, wrap((req, res) => {
    const { from, to } = range(req.query), t = {};
    for (const k of Object.keys(A)) t[k] = { acct: k, name: A[k], dr: 0, cr: 0 };
    for (const e of journal(req.branchId)) if (e.date >= from && e.date <= to) for (const l of e.lines) { t[l.acct].dr += l.dr; t[l.acct].cr += l.cr; }
    const rows = Object.values(t).filter(r => r.dr || r.cr).map(r => ({ ...r, dr: round2(r.dr), cr: round2(r.cr), bal_dr: round2(Math.max(r.dr - r.cr, 0)), bal_cr: round2(Math.max(r.cr - r.dr, 0)) }));
    res.json({ rows, dr: round2(rows.reduce((a, r) => a + r.bal_dr, 0)), cr: round2(rows.reduce((a, r) => a + r.bal_cr, 0)) });
  }));

  // profit by product + expenses by category
  app.get('/api/rep/profit', auth, perm, wrap((req, res) => {
    const { from, to } = range(req.query), b = req.branchId;
    const r = db.prepare(`SELECT i.name,SUM(i.qty*i.factor) qty,SUM(i.qty*i.price) revenue,SUM(i.qty*i.cost) cost FROM sale_items i JOIN sales s ON s.id=i.sale_id
      WHERE s.branch_id=? AND date(s.created_at)>=? AND date(s.created_at)<=? GROUP BY i.name ORDER BY SUM(i.qty*(i.price-i.cost)) DESC`).all(b, from, to);
    const disc = db.prepare('SELECT COALESCE(SUM(discount),0) v FROM sales WHERE branch_id=? AND date(created_at)>=? AND date(created_at)<=?').get(b, from, to).v;
    const ret = db.prepare('SELECT COALESCE(SUM(total),0) v FROM returns WHERE branch_id=? AND date(created_at)>=? AND date(created_at)<=?').get(b, from, to).v;
    const retcost = db.prepare(`SELECT COALESCE(SUM(ri.cost*ri.qty),0) v FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE r.branch_id=? AND date(r.created_at)>=? AND date(r.created_at)<=?`).get(b, from, to).v;
    const exp = db.prepare("SELECT COALESCE(NULLIF(category,''),'غير مصنف') cat,SUM(amount) total FROM expenses WHERE kind='expense' AND branch_id=? AND date(created_at)>=? AND date(created_at)<=? GROUP BY cat ORDER BY total DESC").all(b, from, to);
    const revenue = round2(r.reduce((a, x) => a + x.revenue, 0)), cost = round2(r.reduce((a, x) => a + x.cost, 0)), expenses = round2(exp.reduce((a, x) => a + x.total, 0));
    const gross = round2(revenue - disc - ret - (cost - retcost));
    const oi = round2(db.prepare("SELECT COALESCE(SUM(amount),0) v FROM expenses WHERE kind='income' AND branch_id=? AND date(created_at)>=? AND date(created_at)<=?").get(b, from, to).v);
    const oiCats = db.prepare("SELECT COALESCE(NULLIF(category,''),'غير مصنف') cat,SUM(amount) total FROM expenses WHERE kind='income' AND branch_id=? AND date(created_at)>=? AND date(created_at)<=? GROUP BY cat ORDER BY total DESC").all(b, from, to);
    const invoices = db.prepare('SELECT COUNT(*) n FROM sales WHERE branch_id=? AND date(created_at)>=? AND date(created_at)<=?').get(b, from, to).n;
    res.json({ invoices, other_income: oi, other_income_by_cat: oiCats, revenue, discounts: round2(disc), returns: round2(ret), cost: round2(cost - retcost), gross, expenses, net: round2(gross + oi - expenses),
      products: r.map(x => ({ ...x, revenue: round2(x.revenue), cost: round2(x.cost), profit: round2(x.revenue - x.cost) })), expenses_by_cat: exp });
  }));

  app.get('/api/rep/cashier', auth, perm, wrap((req, res) => {
    const { from, to } = range(req.query), uid = Number(req.query.user) || 0;
    const rows = db.prepare(`SELECT u.id,u.name,COUNT(*) invoices,SUM(s.total) total,SUM(s.cash_paid) cash,SUM(s.paid-s.cash_paid) other,SUM(s.total-s.paid) credit
      FROM sales s JOIN users u ON u.id=s.user_id WHERE s.branch_id=? AND date(s.created_at)>=? AND date(s.created_at)<=? AND (?=0 OR u.id=?) GROUP BY u.id ORDER BY total DESC`).all(req.branchId, from, to, uid, uid);
    res.json({ rows: rows.map(x => ({ ...x, total: round2(x.total), cash: round2(x.cash), other: round2(x.other), credit: round2(x.credit) })), users: db.prepare('SELECT id,name FROM users ORDER BY name').all() });
  }));

  app.get('/api/rep/dues', auth, perm, wrap((req, res) => {
    const cl = db.prepare(`SELECT customer_id id,COUNT(*) n,MAX(d) last FROM (
        SELECT customer_id,created_at d FROM sales WHERE customer_id IS NOT NULL
        UNION ALL SELECT customer_id,created_at FROM debt_payments WHERE customer_id IS NOT NULL
        UNION ALL SELECT s.customer_id,r.created_at FROM returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id IS NOT NULL) GROUP BY customer_id`).all();
    const sl = db.prepare(`SELECT supplier_id id,COUNT(*) n,MAX(d) last FROM (
        SELECT supplier_id,created_at d FROM purchases UNION ALL SELECT supplier_id,created_at FROM supplier_payments
        UNION ALL SELECT supplier_id,created_at FROM purchase_returns) GROUP BY supplier_id`).all();
    const cm = new Map(cl.map(x => [x.id, x])), sm = new Map(sl.map(x => [x.id, x]));
    const c = customerDebts().filter(x => Math.abs(x.debt) > 0.004), s = supplierBalances().filter(x => Math.abs(x.balance) > 0.004);
    const pos = (a, k) => round2(a.reduce((t, x) => t + Math.max(x[k], 0), 0)), neg = (a, k) => round2(a.reduce((t, x) => t + Math.max(-x[k], 0), 0));
    res.json({
      customers: c.map(x => ({ id: x.id, name: x.name, phone: x.phone, amount: x.debt, credit_limit: x.credit_limit || 0, last_date: (cm.get(x.id) || {}).last || null, tx_count: (cm.get(x.id) || {}).n || 0 })),
      suppliers: s.map(x => ({ id: x.id, name: x.name, phone: x.phone, amount: x.balance, credit_limit: 0, last_date: (sm.get(x.id) || {}).last || null, tx_count: (sm.get(x.id) || {}).n || 0 })),
      receivable: pos(c, 'debt'), payable: pos(s, 'balance'), customer_credit: neg(c, 'debt'), supplier_advance: neg(s, 'balance'),
    });
  }));

  app.get('/api/rep/inventory', auth, perm, wrap((req, res) => {
    const cat = String(req.query.cat || ''), st = String(req.query.status || '');
    let rows = db.prepare(`SELECT p.id,p.name,p.category,p.barcode,p.base_unit unit,p.cost,p.price,p.min_qty,COALESCE(s.qty,0) qty FROM products p LEFT JOIN stock s ON s.product_id=p.id AND s.branch_id=? WHERE p.active=1 ORDER BY p.name`).all(req.branchId)
      .map(p => ({ ...p, status: p.qty <= 0 ? 'out' : p.qty <= p.min_qty ? 'low' : 'ok', value: round2(Math.max(p.qty, 0) * p.cost) }));
    const cats = [...new Set(rows.map(r => r.category).filter(Boolean))].sort();
    if (cat) rows = rows.filter(r => r.category === cat);
    if (st) rows = rows.filter(r => r.status === st);
    const seeCost = can(req.user, 'see_cost');
    if (!seeCost) rows = rows.map(r => ({ ...r, cost: null, value: null }));
    res.json({ see_cost: seeCost, rows, cats, items: rows.length, qty: round2(rows.reduce((a, r) => a + Math.max(r.qty, 0), 0)), value: seeCost ? round2(rows.reduce((a, r) => a + r.value, 0)) : null, low: rows.filter(r => r.status === 'low').length, out: rows.filter(r => r.status === 'out').length });
  }));

  // storekeeper report: purchases received, stock vouchers/adjustments and stock balance at cost (needs "see costs")
  app.get('/api/rep/storekeeper', auth, perm, wrap((req, res) => {
    if (!can(req.user, 'see_cost')) bad('هذا التقرير يعرض التكاليف ويحتاج صلاحية «رؤية التكاليف»', 403);
    const { from, to } = range(req.query), b = req.branchId, q = (sql, ...a) => db.prepare(sql).all(...a);
    const purchases = q(`SELECT p.id,p.created_at at,COALESCE(su.name,'') supplier,i.name,i.qty*i.factor qty,i.cost/CASE WHEN i.factor=0 THEN 1 ELSE i.factor END ucost,i.qty*i.cost value
      FROM purchase_items i JOIN purchases p ON p.id=i.purchase_id LEFT JOIN suppliers su ON su.id=p.supplier_id
      WHERE p.branch_id=? AND date(p.created_at)>=? AND date(p.created_at)<=? ORDER BY p.created_at DESC,p.id DESC LIMIT 800`, b, from, to)
      .map(r => ({ ref: '#' + r.id, date: String(r.at).slice(0, 16), supplier: r.supplier, name: r.name, qty: round2(r.qty), cost: round2(r.ucost), value: round2(r.value) }));
    const KIND = { in: 'سند إدخال', out: 'سند إخراج', adjust: 'تسوية جرد' };
    const adjustments = q(`SELECT v.id,v.kind,v.created_at at,i.name,i.qty,i.before_qty,i.cost FROM stock_voucher_items i JOIN stock_vouchers v ON v.id=i.voucher_id
      WHERE v.branch_id=? AND date(v.created_at)>=? AND date(v.created_at)<=? ORDER BY v.created_at DESC,v.id DESC LIMIT 800`, b, from, to)
      .map(r => ({ ref: '#' + r.id, date: String(r.at).slice(0, 16), type: KIND[r.kind] || r.kind, name: r.name, before: round2(r.before_qty), qty: round2(r.qty), value: round2(r.qty * r.cost) }));
    const stock = q(`SELECT p.name,p.category,p.cost,COALESCE(s.qty,0) qty FROM products p LEFT JOIN stock s ON s.product_id=p.id AND s.branch_id=? WHERE p.active=1 ORDER BY p.name`, b)
      .map(r => ({ name: r.name, category: r.category, cost: round2(r.cost), qty: round2(r.qty), value: round2(Math.max(r.qty, 0) * r.cost) }));
    const sum = (a, k) => round2(a.reduce((x, r) => x + r[k], 0));
    res.json({ purchases, adjustments, stock, totals: { purchase_qty: sum(purchases, 'qty'), purchase_value: sum(purchases, 'value'), adj_value: sum(adjustments, 'value'), stock_qty: sum(stock.filter(r => r.qty > 0), 'qty'), stock_value: sum(stock, 'value') } });
  }));

  // sales movement: per day and per item
  app.get('/api/rep/sales-movement', auth, perm, wrap((req, res) => {
    const { from, to } = range(req.query), b = req.branchId, q = (sql, ...a) => db.prepare(sql).all(...a);
    const days = q(`SELECT date(created_at) day,COUNT(*) invoices,SUM(subtotal) subtotal,SUM(discount) discount,SUM(total) total,SUM(paid) paid FROM sales
      WHERE branch_id=? AND date(created_at)>=? AND date(created_at)<=? GROUP BY date(created_at) ORDER BY day DESC`, b, from, to);
    const rets = Object.fromEntries(q(`SELECT date(created_at) day,SUM(total) t FROM returns WHERE branch_id=? AND date(created_at)>=? AND date(created_at)<=? GROUP BY date(created_at)`, b, from, to).map(r => [r.day, r.t]));
    const rows = days.map(d => ({ day: d.day, invoices: d.invoices, subtotal: round2(d.subtotal), discount: round2(d.discount), returns: round2(rets[d.day] || 0), total: round2(d.total), net: round2(d.total - (rets[d.day] || 0)), credit: round2(Math.max(0, d.total - d.paid)) }));
    const items = q(`SELECT i.name,SUM(i.qty*i.factor) qty,SUM(i.qty*i.price) total FROM sale_items i JOIN sales s ON s.id=i.sale_id
      WHERE s.branch_id=? AND date(s.created_at)>=? AND date(s.created_at)<=? GROUP BY i.name ORDER BY SUM(i.qty*i.price) DESC LIMIT 100`, b, from, to).map(r => ({ name: r.name, qty: round2(r.qty), total: round2(r.total) }));
    const sum = k => round2(rows.reduce((a, r) => a + r[k], 0));
    res.json({ rows, items, totals: { invoices: rows.reduce((a, r) => a + r.invoices, 0), total: sum('total'), discount: sum('discount'), returns: sum('returns'), net: sum('net'), credit: sum('credit') } });
  }));

  app.get('/api/rep/items', auth, perm, wrap((req, res) => {
    const { from, to } = range(req.query), pid = Number(req.query.product) || 0, b = req.branchId, kind = String(req.query.kind || '');
    const rows = [];
    const q = (sql, ...a) => db.prepare(sql).all(...a);
    const ok = k => !kind || kind === k;
    if (ok('sale')) for (const r of q(`SELECT i.name,i.product_id pid,s.created_at at,i.qty*i.factor qty,'#'||s.id ref FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.branch_id=? AND (?=0 OR i.product_id=?) AND date(s.created_at)>=? AND date(s.created_at)<=?`, b, pid, pid, from, to)) rows.push({ ...r, type: 'بيع', sign: -1 });
    if (ok('purchase')) for (const r of q(`SELECT i.name,i.product_id pid,p.created_at at,i.qty,'#'||p.id ref FROM purchase_items i JOIN purchases p ON p.id=i.purchase_id WHERE p.branch_id=? AND (?=0 OR i.product_id=?) AND date(p.created_at)>=? AND date(p.created_at)<=?`, b, pid, pid, from, to)) rows.push({ ...r, type: 'شراء', sign: 1 });
    if (ok('return')) for (const r of q(`SELECT i.name,i.product_id pid,r.created_at at,i.qty,'#'||r.id ref FROM return_items i JOIN returns r ON r.id=i.return_id WHERE r.branch_id=? AND (?=0 OR i.product_id=?) AND date(r.created_at)>=? AND date(r.created_at)<=?`, b, pid, pid, from, to)) rows.push({ ...r, type: 'مرتجع', sign: 1 });
    if (ok('voucher')) for (const r of q(`SELECT i.name,i.product_id pid,v.created_at at,i.qty,'#'||v.id ref,v.kind FROM stock_voucher_items i JOIN stock_vouchers v ON v.id=i.voucher_id WHERE v.branch_id=? AND (?=0 OR i.product_id=?) AND date(v.created_at)>=? AND date(v.created_at)<=?`, b, pid, pid, from, to))
      rows.push({ name: r.name, pid: r.pid, at: r.at, qty: Math.abs(r.qty), ref: r.ref, type: { in: 'سند إدخال', out: 'سند إخراج', adjust: 'تسوية جرد' }[r.kind], sign: r.qty >= 0 ? 1 : -1 });
    if (ok('transfer')) {
      for (const r of q(`SELECT i.name,i.product_id pid,t.created_at at,i.qty,'#'||t.id ref,t.from_branch fb,t.to_branch tb FROM transfer_items i JOIN stock_transfers t ON t.id=i.transfer_id WHERE (t.from_branch=? OR t.to_branch=?) AND (?=0 OR i.product_id=?) AND date(t.created_at)>=? AND date(t.created_at)<=?`, b, b, pid, pid, from, to))
        rows.push({ name: r.name, pid: r.pid, at: r.at, qty: r.qty, ref: r.ref, type: r.fb === b ? 'تحويل صادر' : 'تحويل وارد', sign: r.fb === b ? -1 : 1 });
    }
    rows.sort((x, y) => (x.at < y.at ? 1 : -1));
    res.json({
      incoming: round2(rows.filter(r => r.sign > 0).reduce((a, r) => a + r.qty, 0)), outgoing: round2(rows.filter(r => r.sign < 0).reduce((a, r) => a + r.qty, 0)), count: rows.length,
      rows: rows.slice(0, 800).map(r => ({ ...r, date: String(r.at).slice(0, 16), qty: round2(r.qty) })), products: db.prepare('SELECT id,name FROM products WHERE active=1 ORDER BY name').all(),
    });
  }));
};
