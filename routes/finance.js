'use strict';
const L = require('../lib');
const { db, wrap, bad, tx, need, round2, getSettings, customerDebts, supplierBalances, currencyRate, todayStr, branchScope, can } = L;
// dashboard figures are only sent to users allowed to see them
const sendDash = (req, res, d) => {
  if (!can(req.user, 'cash')) for (const k of ['cash_balance', 'bank_balance', 'cash_in_today', 'cash_out_today']) delete d[k];
  if (!can(req.user, 'suppliers')) delete d.payables;
  if (!can(req.user, 'see_cost')) delete d.stock_value;
  res.json(d);
};
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && !isNaN(Date.parse(s));
module.exports = (app, auth) => {
  const adminOnly = need('*');
  // ---------- dashboard ----------
  app.get('/api/dashboard', auth, need('dashboard'), wrap((req, res) => {
    const b = req.branchId, s = getSettings();
    const expDays = Number(s.expiry_days || 30) | 0;
    const one = (sql, ...p) => db.prepare(sql).get(...p);
    const today = "date(created_at)=date('now','localtime')";
    const d = customerDebts();
    sendDash(req, res, {
      total_products: one('SELECT COUNT(*) c FROM products WHERE active=1').c,
      sales_today: round2(one(`SELECT COALESCE(SUM(total),0) v FROM sales WHERE branch_id=? AND ${today}`, b).v
        - one(`SELECT COALESCE(SUM(total),0) v FROM returns WHERE branch_id=? AND ${today}`, b).v),
      invoices_today: one(`SELECT COUNT(*) c FROM sales WHERE branch_id=? AND ${today}`, b).c,
      total_customers: one('SELECT COUNT(*) c FROM customers').c,
      low_stock_count: one('SELECT COUNT(*) c FROM products p LEFT JOIN stock s ON s.product_id=p.id AND s.branch_id=? WHERE p.active=1 AND COALESCE(s.qty,0)<=p.min_qty', b).c,
      expiring_count: one(
        `SELECT COUNT(*) c FROM products WHERE active=1 AND expiry_date IS NOT NULL AND expiry_date<>'' AND date(expiry_date)<=date('now','localtime','+${expDays} day')`).c,
      total_invoices: one('SELECT COUNT(*) c FROM sales WHERE branch_id=?', b).c,
      total_revenue: one('SELECT COALESCE(SUM(total),0) v FROM sales WHERE branch_id=?', b).v,
      debts_total: round2(d.reduce((a, x) => a + x.debt, 0)),
      debts_count: d.filter(x => x.debt > 0.001).length,
      ...(() => {
        const cashMod = require('./cash'), mv = cashMod.movements(b), bal = cashMod.balances(mv), td = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const tdm = mv.filter(r => r.date === td && r.acct === 'cash');
        const mon = td.slice(0, 8) + '01', rng = "date(s.created_at)>=? AND date(s.created_at)<=? AND s.branch_id=?";
        return {
          cash_balance: bal.cash, bank_balance: bal.bank,
          cash_in_today: round2(tdm.reduce((a, r) => a + r.in, 0)), cash_out_today: round2(tdm.reduce((a, r) => a + r.out, 0)),
          payables: round2(supplierBalances().reduce((a, x) => a + Math.max(x.balance, 0), 0)),
          stock_value: round2(one('SELECT COALESCE(SUM(MAX(st.qty,0)*p.cost),0) v FROM stock st JOIN products p ON p.id=st.product_id WHERE p.active=1 AND st.branch_id=?', b).v),
          month_top: db.prepare(`SELECT i.name,SUM(i.qty*i.price) total FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE ${rng} GROUP BY i.name ORDER BY total DESC LIMIT 10`).all(mon, td, b),
          month_daily: db.prepare(`SELECT date(s.created_at) day,SUM(s.total) total FROM sales s WHERE ${rng} GROUP BY day ORDER BY day`).all(mon, td, b),
        };
      })(),
      low_stock: db.prepare(
        `SELECT p.id,p.name,p.category,COALESCE(s.qty,0) qty FROM products p LEFT JOIN stock s ON s.product_id=p.id AND s.branch_id=?
         WHERE p.active=1 AND COALESCE(s.qty,0)<=p.min_qty ORDER BY qty LIMIT 8`).all(b),
      recent_sales: db.prepare(
        `SELECT s.id,s.total,s.created_at,COALESCE(c.name,'زبون نقدي') customer FROM sales s LEFT JOIN customers c ON c.id=s.customer_id
         WHERE s.branch_id=? ORDER BY s.id DESC LIMIT 8`).all(b),
    });
  }));
  // ---------- debts ----------
  app.get('/api/debts', auth, need('debts'), wrap((req, res) => {
    res.json(customerDebts().filter(c => c.debt > 0.001).sort((a, b) => b.debt - a.debt));
  }));
  app.get('/api/customers/:id/statement', auth, need('customers', 'debts'), wrap((req, res) => {
    const [c] = customerDebts(req.params.id);
    if (!c) throw Object.assign(new Error('غير موجود'), { status: 404 });
    res.json({
      customer: c,
      sales: db.prepare('SELECT id,total,paid,created_at FROM sales WHERE customer_id=? ORDER BY id DESC').all(req.params.id),
      payments: db.prepare('SELECT id,amount,note,created_at,currency,foreign_amount FROM debt_payments WHERE customer_id=? ORDER BY id DESC').all(req.params.id),
    });
  }));
  app.post('/api/customers/:id/payments', auth, need('debts'), wrap((req, res) => {
    const [c] = customerDebts(req.params.id);
    if (!c) throw bad('العميل غير موجود');
    const raw = Number(req.body.amount);
    if (!(raw > 0)) throw bad('المبلغ غير صحيح');
    const cur = req.body.currency ? String(req.body.currency) : '';
    const rate = cur ? currencyRate(cur) : 1;
    let base = round2(raw * rate);
    if (cur && c.debt - base <= 0.05 && c.debt - base >= -0.05) base = c.debt; // rounding of foreign amounts
    if (base > c.debt + 0.001) throw bad(`المبلغ أكبر من الدين (${c.debt})`);
    db.prepare('INSERT INTO debt_payments(customer_id,amount,note,currency,rate,foreign_amount,branch_id) VALUES(?,?,?,?,?,?,?)')
      .run(req.params.id, base, String(req.body.note || ''), cur, rate, cur ? raw : 0, req.branchId);
    res.json({ ok: true, paid: base, remaining: round2(c.debt - base) });
  }));
  // ---------- currencies ----------
  app.get('/api/currencies', auth, wrap((req, res) => res.json(db.prepare('SELECT * FROM currencies ORDER BY code').all())));
  app.post('/api/currencies', auth, adminOnly, wrap((req, res) => {
    const code = String(req.body.code || '').trim().toUpperCase();
    const rate = Number(req.body.rate);
    if (!/^[A-Z]{2,5}$/.test(code)) throw bad('رمز العملة بالإنجليزية (مثال USD)');
    if (!String(req.body.name || '').trim()) throw bad('اسم العملة مطلوب');
    if (!(rate > 0)) throw bad('سعر الصرف يجب أن يكون أكبر من صفر');
    db.prepare('INSERT INTO currencies(code,name,symbol,rate) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,symbol=excluded.symbol,rate=excluded.rate')
      .run(code, String(req.body.name).trim(), String(req.body.symbol || ''), rate);
    res.json({ ok: true });
  }));
  app.delete('/api/currencies/:code', auth, adminOnly, wrap((req, res) => {
    db.prepare('DELETE FROM currencies WHERE code=?').run(req.params.code);
    res.json({ ok: true });
  }));
  // ---------- expenses ----------
  app.get('/api/expenses', auth, need('expenses'), wrap((req, res) => {
    const { from, to } = req.query, br = branchScope(req), kind = ['expense', 'income'].includes(req.query.kind) ? req.query.kind : '';
    const rows = db.prepare(
      `SELECT e.*,b.name branch FROM expenses e LEFT JOIN branches b ON b.id=e.branch_id
       WHERE (?=0 OR e.branch_id=?) AND (? IS NULL OR date(e.created_at)>=date(?)) AND (? IS NULL OR date(e.created_at)<=date(?)) AND (?='' OR e.kind=?)
       ORDER BY e.id DESC LIMIT 500`).all(br, br, from || null, from || null, to || null, to || null, kind, kind);
    const sum = k => round2(rows.filter(r => r.kind === k).reduce((a, r) => a + r.amount, 0));
    res.json({ rows, total: round2(rows.reduce((a, r) => a + r.amount, 0)), total_expenses: sum('expense'), total_income: sum('income') });
  }));
  app.post('/api/expenses', auth, need('expenses'), wrap((req, res) => {
    const title = String(req.body.title || '').trim();
    const amount = round2(req.body.amount);
    if (!title) throw bad('البيان مطلوب');
    if (!(amount > 0)) throw bad('المبلغ غير صحيح');
    const kind = req.body.kind === 'income' ? 'income' : 'expense';
    const r = db.prepare('INSERT INTO expenses(title,category,amount,branch_id,kind) VALUES(?,?,?,?,?)').run(title, String(req.body.category || ''), amount, req.branchId, kind);
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  app.delete('/api/expenses/:id', auth, need('delete'), wrap((req, res) => {
    db.prepare('DELETE FROM expenses WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  }));
  // ---------- reports ----------
  app.get('/api/reports', auth, need('reports'), wrap((req, res) => {
    const today = todayStr();
    const from = isDate(req.query.from) ? req.query.from : today.slice(0, 8) + '01';
    const to = isDate(req.query.to) ? req.query.to : today;
    const br = branchScope(req);
    const A = [from, to, br, br];
    const rng = a => `${a}.created_at >= ? AND ${a}.created_at < date(?, '+1 day') AND (?=0 OR ${a}.branch_id=?)`;
    const summary = db.prepare(`SELECT COUNT(*) invoices,COALESCE(SUM(total),0) revenue,COALESCE(SUM(discount),0) discounts,COALESCE(SUM(total-paid),0) credit FROM sales s WHERE ${rng('s')}`).get(...A);
    const itemsAgg = db.prepare(`SELECT COALESCE(SUM(i.cost*i.qty),0) cogs, COALESCE(SUM((i.price-i.cost)*i.qty),0) profit FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE ${rng('s')}`).get(...A);
    const daily = db.prepare(`SELECT date(created_at) day,COUNT(*) invoices,SUM(total) total FROM sales s WHERE ${rng('s')} GROUP BY day ORDER BY day`).all(...A);
    const top = db.prepare(`SELECT i.name,SUM(i.qty*i.factor) qty,SUM(i.qty*i.price) total,SUM(i.qty*i.cost) cost,SUM((i.price-i.cost)*i.qty) profit FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE ${rng('s')} GROUP BY i.name ORDER BY profit DESC LIMIT 50`).all(...A);
    const collected = db.prepare(`SELECT COALESCE(SUM(amount),0) v FROM debt_payments dp WHERE ${rng('dp')}`).get(...A).v;
    const stock = db.prepare('SELECT COALESCE(SUM(MAX(st.qty,0)*p.cost),0) cost_value,COALESCE(SUM(MAX(st.qty,0)*p.price),0) sale_value FROM stock st JOIN products p ON p.id=st.product_id WHERE p.active=1 AND (?=0 OR st.branch_id=?)').get(br, br);
    const rr = db.prepare(`SELECT COALESCE(SUM(r.total),0) total FROM returns r WHERE ${rng('r')}`).get(...A);
    const lost = db.prepare(`SELECT COALESCE(SUM(ri.refund-ri.cost*ri.qty),0) v FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE ${rng('r')}`).get(...A).v;
    const exp = db.prepare(`SELECT COALESCE(SUM(amount),0) v FROM expenses e WHERE e.kind='expense' AND ${rng('e')}`).get(...A).v;
    const otherInc = db.prepare(`SELECT COALESCE(SUM(amount),0) v FROM expenses e WHERE e.kind='income' AND ${rng('e')}`).get(...A).v;
    const expenses_by_cat = db.prepare(`SELECT COALESCE(NULLIF(trim(category),''),'بدون تصنيف') category, COUNT(*) count, COALESCE(SUM(amount),0) total FROM expenses e WHERE e.kind='expense' AND ${rng('e')} GROUP BY category ORDER BY total DESC`).all(...A);
    const gross = round2(itemsAgg.profit - summary.discounts - lost);
    const payables = round2(supplierBalances().reduce((a, x) => a + x.balance, 0));
    const cur = new Map();
    const bump = (code, f, b) => { const c = cur.get(code) || { code, foreign: 0, base: 0 }; c.foreign = round2(c.foreign + f); c.base = round2(c.base + b); cur.set(code, c); };
    for (const r of db.prepare(`SELECT pay_currency code,SUM(pay_foreign) f,SUM(paid) b FROM sales s WHERE pay_currency<>'' AND ${rng('s')} GROUP BY pay_currency`).all(...A)) bump(r.code, r.f, r.b);
    for (const r of db.prepare(`SELECT currency code,SUM(foreign_amount) f,SUM(amount) b FROM debt_payments dp WHERE currency<>'' AND ${rng('dp')} GROUP BY currency`).all(...A)) bump(r.code, r.f, r.b);

        if (!can(req.user, 'see_cost')) {
      for (const item of top) { item.cost = null; item.profit = null; }
      itemsAgg.cogs = null;
    }
    res.json({
      from, to, branch: br,
      summary: {
        ...summary,
        cogs: itemsAgg.cogs == null ? null : round2(itemsAgg.cogs),
        returns: round2(rr.total),
        net_sales: round2(summary.revenue - rr.total),
        gross_profit: gross,
        expenses: round2(exp),
        other_income: round2(otherInc),
        profit: round2(gross + otherInc - exp),
        debt_collected: collected,
        payables,
      },
      daily, top, expenses_by_cat, stock, by_currency: [...cur.values()],
      by_method: db.prepare(`SELECT pay_method method,COUNT(*) n,COALESCE(SUM(paid),0) paid FROM sales s WHERE ${rng('s')} GROUP BY pay_method ORDER BY paid DESC`).all(...A),
    });
  }));
};
