'use strict';
// Pushes a read-only snapshot of the shop to Supabase (table shop_data, row id=1)
// in the format expected by public/owner.html (the owner's phone dashboard).
const { db, tx, round2, getSettings, customerDebts, supplierBalances } = require('./lib');

db.exec('CREATE TABLE IF NOT EXISTS sync_config(key TEXT PRIMARY KEY, value TEXT)');
const KEYS = ['url', 'key', 'email', 'password', 'auto', 'last_sync', 'last_error'];
const cfg = () => Object.fromEntries(db.prepare('SELECT key,value FROM sync_config').all().map(r => [r.key, r.value]));
const setCfg = (k, v) => db.prepare('INSERT INTO sync_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v ?? ''));
const day = s => String(s || '').slice(0, 10);

function buildSnapshot() {
  const invoices = [];
  for (const s of db.prepare(
    `SELECT s.id,s.customer_id,s.total,s.paid,s.created_at,
       COALESCE((SELECT SUM((i.price-i.cost)*i.qty) FROM sale_items i WHERE i.sale_id=s.id),0)-s.discount AS profit
     FROM sales s ORDER BY s.id DESC LIMIT 800`).all())
    invoices.push({ no: 'S' + s.id, type: 'SALE', accountCode: s.customer_id ? 'C' + s.customer_id : '1101', date: day(s.created_at), total: s.total, paid: s.paid, settled: 0, profit: round2(s.profit), at: s.created_at });
  for (const r of db.prepare(
    `SELECT r.id,r.total,r.created_at,s.customer_id,
       COALESCE((SELECT SUM(ri.refund-ri.cost*ri.qty) FROM return_items ri WHERE ri.return_id=r.id),0) AS profit
     FROM returns r JOIN sales s ON s.id=r.sale_id ORDER BY r.id DESC LIMIT 300`).all())
    invoices.push({ no: 'R' + r.id, type: 'SALE_RETURN', accountCode: r.customer_id ? 'C' + r.customer_id : '1101', date: day(r.created_at), total: r.total, paid: 0, settled: 0, profit: -round2(r.profit), at: r.created_at });
  for (const p of db.prepare('SELECT id,supplier_id,total,paid,created_at FROM purchases ORDER BY id DESC LIMIT 300').all())
    invoices.push({ no: 'P' + p.id, type: 'PURCHASE', accountCode: 'S' + p.supplier_id, date: day(p.created_at), total: p.total, paid: p.paid, settled: 0, profit: 0, at: p.created_at });
  invoices.sort((a, b) => (a.at < b.at ? 1 : -1));
  invoices.forEach(i => delete i.at);

  const one = sql => db.prepare(sql).get().v;
  // net cash drawer: cash-method sales + debt collections - cash refunds - purchase payments - supplier payments - expenses
  const cash = round2(
    one("SELECT COALESCE(SUM(paid),0) v FROM sales WHERE pay_method='cash'") + one('SELECT COALESCE(SUM(amount),0) v FROM debt_payments')
    - one('SELECT COALESCE(SUM(cash_refund),0) v FROM returns') - one('SELECT COALESCE(SUM(paid),0) v FROM purchases')
    - one('SELECT COALESCE(SUM(amount),0) v FROM supplier_payments') - one('SELECT COALESCE(SUM(amount),0) v FROM expenses'));

  const accounts = [{ code: '1101', name: 'الصندوق', balance: cash }];
  for (const c of customerDebts()) accounts.push({ code: 'C' + c.id, name: c.name, phone: c.phone || '', party: 'customer', balance: c.debt });
  for (const s of supplierBalances()) accounts.push({ code: 'S' + s.id, name: s.name, phone: s.phone || '', party: 'supplier', balance: s.balance });

  const items = db.prepare('SELECT id,name,cost,min_qty minQty FROM products WHERE active=1').all();
  const stock = {};
  for (const r of db.prepare('SELECT st.product_id,st.branch_id,st.qty FROM stock st JOIN products p ON p.id=st.product_id WHERE p.active=1').all())
    stock[`${r.branch_id}:${r.product_id}`] = r.qty;
  return { shopName: getSettings().store_name || '', invoices, accounts, items, stock };
}

async function http(url, opts) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, j, text };
}

const PUSH_ROW = 2; // row 1 belongs to the phone app; never overwrite it
let running = false;
async function pushNow() {
  const c = cfg();
  if (!c.url || !c.key || !c.email || !c.password) throw new Error('أكمل بيانات الربط أولاً (الرابط والمفتاح والبريد وكلمة المرور)');
  if (running) throw new Error('المزامنة جارية');
  running = true;
  try {
    const url = c.url.replace(/\/+$/, '');
    const a = await http(url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: c.key, 'content-type': 'application/json' }, body: JSON.stringify({ email: c.email, password: c.password }) });
    if (!a.ok) throw new Error('فشل تسجيل الدخول: ' + (a.j?.error_description || a.j?.msg || a.status));
    const snap = buildSnapshot();
    const u = await http(url + '/rest/v1/shop_data?on_conflict=id', {
      method: 'POST',
      headers: { apikey: c.key, authorization: 'Bearer ' + a.j.access_token, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: PUSH_ROW, data: JSON.stringify(snap), updated_at: new Date().toISOString(), updated_by: c.email }),
    });
    if (!u.ok) throw new Error('فشل رفع البيانات (' + u.status + '): ' + (u.j?.message || u.text.slice(0, 120)));
    setCfg('last_sync', new Date().toISOString()); setCfg('last_error', '');
    return { invoices: snap.invoices.length, accounts: snap.accounts.length, items: snap.items.length };
  } catch (e) {
    setCfg('last_error', e.message); throw e;
  } finally { running = false; }
}

const brief = v => typeof v === 'string' ? (v.length > 40 ? v.slice(0, 40) + '…' : v) : v;
async function inspectRemote() {
  const c = cfg();
  if (!c.url || !c.key || !c.email || !c.password) throw new Error('أكمل بيانات الربط أولاً');
  const url = c.url.replace(/\/+$/, '');
  const a = await http(url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: c.key, 'content-type': 'application/json' }, body: JSON.stringify({ email: c.email, password: c.password }) });
  if (!a.ok) throw new Error('فشل تسجيل الدخول: ' + (a.j?.error_description || a.j?.msg || a.status));
  const g = await http(url + '/rest/v1/shop_data?id=eq.1&select=data,updated_at,updated_by', { headers: { apikey: c.key, authorization: 'Bearer ' + a.j.access_token } });
  if (!g.ok) throw new Error('تعذر قراءة البيانات (' + g.status + ')');
  if (!g.j?.length) return { empty: true };
  let d; try { d = JSON.parse(g.j[0].data); } catch { throw new Error('بيانات الصف 1 ليست JSON'); }
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (Array.isArray(v)) out[k] = { type: 'list', count: v.length, sample: v[0] && typeof v[0] === 'object' ? Object.fromEntries(Object.entries(v[0]).map(([a, b]) => [a, brief(b)])) : brief(v[0]) };
    else if (v && typeof v === 'object') out[k] = { type: 'object', keys: Object.keys(v).length, sample_keys: Object.keys(v).slice(0, 5) };
    else out[k] = { type: typeof v, value: brief(v) };
  }
  return { updated_at: g.j[0].updated_at, updated_by: g.j[0].updated_by, fields: out };
}

// ---- import from the phone app (read-only on the cloud side) ----
db.exec('CREATE TABLE IF NOT EXISTS mobile_import(mid TEXT PRIMARY KEY, kind TEXT, created_at TEXT DEFAULT (datetime(\'now\',\'localtime\')))');
async function fetchPhone() {
  const c = cfg();
  if (!c.url || !c.key || !c.email || !c.password) throw new Error('أكمل بيانات الربط أولاً');
  const url = c.url.replace(/\/+$/, '');
  const a = await http(url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: c.key, 'content-type': 'application/json' }, body: JSON.stringify({ email: c.email, password: c.password }) });
  if (!a.ok) throw new Error('فشل تسجيل الدخول: ' + (a.j?.error_description || a.j?.msg || a.status));
  const g = await http(url + '/rest/v1/shop_data?id=eq.1&select=data', { headers: { apikey: c.key, authorization: 'Bearer ' + a.j.access_token } });
  if (!g.ok) throw new Error('تعذر قراءة البيانات (' + g.status + ')');
  if (!g.j?.length || !String(g.j[0].data || '').trim()) throw new Error('لا توجد بيانات من الجوال بعد. شغّل المزامنة من التطبيق أولاً.');
  let d; try { d = JSON.parse(g.j[0].data); } catch { throw new Error('بيانات الجوال غير مقروءة'); }
  if (d.app !== 'aseel' || !Array.isArray(d.transactions)) throw new Error('الصف الأول لا يحتوي بيانات تطبيق الجوال (ربما كُتب عليه من البرنامج). افتح تطبيق الجوال وأجرِ أي تعديل ليرفع بياناته، ثم أعد المحاولة.');
  return d;
}
// Expenses (payment vouchers on 5xxx accounts) and supplier payment vouchers; each phone voucher id is imported once.
async function importPhone(apply) {
  const d = await fetchPhone();
  const acc = new Map((d.accounts || []).map(a => [String(a.code), a]));
  const done = new Set(db.prepare('SELECT mid FROM mobile_import').all().map(r => r.mid));
  const plan = { expenses: [], supplier_payments: [], skipped: { already: 0, receipts: 0, other: 0 } };
  for (const t of d.transactions) {
    const mid = String(t.id);
    if (done.has(mid)) { plan.skipped.already++; continue; }
    const a = acc.get(String(t.accountCode));
    const amount = Math.abs(Number(t.amount) || 0);
    const date = /^\d{4}-\d\d-\d\d/.test(String(t.date)) ? String(t.date).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const note = t.note && t.note !== 'بدون بيان' ? String(t.note) : '';
    if (!a || !(amount > 0)) { plan.skipped.other++; continue; }
    if (t.type === 'سند صرف' && a.type === 'مصروفات') plan.expenses.push({ mid, title: note || a.name, category: a.name, amount, date });
    else if (t.type === 'سند صرف' && a.party === 'supplier') plan.supplier_payments.push({ mid, supplier: String(a.name).trim(), phone: a.phone || '', amount, note, date });
    else if (t.type === 'سند قبض') plan.skipped.receipts++;
    else plan.skipped.other++;
  }
  const summary = { expenses: plan.expenses.length, expenses_total: round2(plan.expenses.reduce((s, x) => s + x.amount, 0)), supplier_payments: plan.supplier_payments.length, supplier_total: round2(plan.supplier_payments.reduce((s, x) => s + x.amount, 0)), skipped: plan.skipped };
  if (!apply) return { applied: false, ...summary };
  tx(() => {
    const mark = db.prepare('INSERT OR IGNORE INTO mobile_import(mid,kind) VALUES(?,?)');
    for (const e of plan.expenses) {
      db.prepare('INSERT INTO expenses(title,category,amount,created_at) VALUES(?,?,?,?)').run(e.title, e.category, e.amount, e.date + ' 12:00:00');
      mark.run(e.mid, 'expense');
    }
    for (const p of plan.supplier_payments) {
      let s = db.prepare('SELECT id FROM suppliers WHERE trim(name)=?').get(p.supplier);
      const sid = s ? s.id : Number(db.prepare('INSERT INTO suppliers(name,phone) VALUES(?,?)').run(p.supplier, p.phone).lastInsertRowid);
      db.prepare('INSERT INTO supplier_payments(supplier_id,amount,note,created_at) VALUES(?,?,?,?)').run(sid, p.amount, p.note || 'سند صرف من الجوال', p.date + ' 12:00:00');
      mark.run(p.mid, 'supplier_payment');
    }
  });
  return { applied: true, ...summary };
}

function startAuto() {
  const t = setInterval(() => { if (cfg().auto === '1') pushNow().catch(() => {}); }, 5 * 60 * 1000);
  t.unref?.();
}

module.exports = { importPhone, inspectRemote, cfg, setCfg, KEYS, pushNow, startAuto, buildSnapshot };
