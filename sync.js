'use strict';
// Pushes a read-only snapshot of the shop to Supabase (table shop_data, row id=1)
// in the format expected by public/owner.html (the owner's phone dashboard).
const { db, tx, round2, addStock, setStock, getSettings, customerDebts, supplierBalances } = require('./lib');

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
const ROLLBACK = new Error('rollback');
db.exec('CREATE TABLE IF NOT EXISTS mobile_map(key TEXT PRIMARY KEY, id INTEGER NOT NULL)');
// Imports from the phone app (each phone record is imported once, tracked in mobile_import):
//  - expenses (payment vouchers on 5xxx accounts), supplier payment vouchers, customer receipt vouchers
//  - sales and purchase invoices (stock, customers, suppliers and products are matched by name/barcode or created)
// Sale/purchase returns are not imported (no matching document in this system) and are only counted.
async function importPhone(apply, opts = {}) {
  const d = await fetchPhone();
  const branch = Number(opts.branch) || 1, userId = opts.userId || null;
  const acc = new Map((d.accounts || []).map(a => [String(a.code), a]));
  const phoneItems = new Map((d.items || []).map(i => [String(i.id), i]));
  const phoneStock = new Map();
  for (const [k, v] of Object.entries(d.stock || {})) { const iid = k.split(':')[1]; phoneStock.set(iid, (phoneStock.get(iid) || 0) + (Number(v) || 0)); }
  const done = new Set(db.prepare('SELECT mid FROM mobile_import').all().map(r => r.mid));
  const sum = { expenses: 0, expenses_total: 0, supplier_payments: 0, supplier_total: 0, receipts: 0, receipts_total: 0,
    sales: 0, sales_total: 0, purchases: 0, purchases_total: 0, new_products: 0, new_customers: 0, new_suppliers: 0, taxed_invoices: 0,
    skipped: { already: 0, returns: 0, other: 0 } };
  const touched = { customers: new Map(), suppliers: new Map() };
  const created = new Set();
  const day = v => (/^\d{4}-\d\d-\d\d/.test(String(v)) ? String(v).slice(0, 10) : new Date().toISOString().slice(0, 10)) + ' 12:00:00';
  const getMap = k => db.prepare('SELECT id FROM mobile_map WHERE key=?').get(k)?.id;
  const setMap = (k, id) => db.prepare('INSERT OR REPLACE INTO mobile_map(key,id) VALUES(?,?)').run(k, id);

  const partyFor = (kind, a) => {
    const key = (kind === 'customer' ? 'cust:' : 'supp:') + a.code, table = kind === 'customer' ? 'customers' : 'suppliers';
    let id = getMap(key);
    if (id && !db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(id)) id = null;
    if (!id) {
      const row = db.prepare(`SELECT id FROM ${table} WHERE trim(name)=?`).get(String(a.name).trim());
      if (row) id = row.id;
      else { id = Number(db.prepare(`INSERT INTO ${table}(name,phone) VALUES(?,?)`).run(String(a.name).trim(), a.phone || '').lastInsertRowid); sum[kind === 'customer' ? 'new_customers' : 'new_suppliers']++; }
      setMap(key, id);
    }
    touched[kind === 'customer' ? 'customers' : 'suppliers'].set(id, a);
    return id;
  };
  const productFor = itemId => {
    const it = phoneItems.get(String(itemId)); if (!it) return null;
    const key = 'item:' + it.id;
    let id = getMap(key);
    if (id && !db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) id = null;
    if (!id) {
      const bar = String(it.barcode || '').trim();
      let row = bar ? db.prepare('SELECT id FROM products WHERE barcode=?').get(bar) : null;
      if (!row) row = db.prepare('SELECT id FROM products WHERE active=1 AND trim(name)=?').get(String(it.name).trim());
      if (row) id = row.id;
      else {
        const barOk = bar && !db.prepare('SELECT 1 FROM products WHERE barcode=?').get(bar) && !db.prepare('SELECT 1 FROM product_units WHERE barcode=?').get(bar);
        id = Number(db.prepare('INSERT INTO products(name,category,barcode,plu,price,cost,qty,min_qty,expiry_date,track_serial,base_unit) VALUES(?,?,?,?,?,?,0,?,?,0,?)')
          .run(String(it.name).trim(), '', barOk ? bar : '', '', Number(it.price) || 0, Number(it.cost) || 0, Number(it.minQty) || 0, it.expiry || null, String(it.unit || 'قطعة')).lastInsertRowid);
        created.add(id); sum.new_products++;
      }
      setMap(key, id);
    }
    return id;
  };

  try {
    tx(() => {
      const mark = db.prepare('INSERT OR IGNORE INTO mobile_import(mid,kind) VALUES(?,?)');
      // vouchers: oldest first
      for (const t of [...d.transactions].reverse()) {
        const mid = String(t.id);
        if (done.has(mid)) { sum.skipped.already++; continue; }
        const a = acc.get(String(t.accountCode));
        const amount = Math.abs(Number(t.amount) || 0);
        const note = t.note && t.note !== 'بدون بيان' ? String(t.note) : '';
        if (!a || !(amount > 0)) { sum.skipped.other++; continue; }
        if (t.type === 'سند صرف' && a.type === 'مصروفات') {
          db.prepare('INSERT INTO expenses(title,category,amount,created_at) VALUES(?,?,?,?)').run(note || a.name, a.name, amount, day(t.date));
          mark.run(mid, 'expense'); sum.expenses++; sum.expenses_total += amount;
        } else if (t.type === 'سند صرف' && a.party === 'supplier') {
          db.prepare('INSERT INTO supplier_payments(supplier_id,amount,note,created_at) VALUES(?,?,?,?)').run(partyFor('supplier', a), amount, note || 'سند صرف من الجوال', day(t.date));
          mark.run(mid, 'supplier_payment'); sum.supplier_payments++; sum.supplier_total += amount;
        } else if (t.type === 'سند قبض' && a.party === 'customer') {
          db.prepare('INSERT INTO debt_payments(customer_id,amount,note,created_at) VALUES(?,?,?,?)').run(partyFor('customer', a), amount, note || 'سند قبض من الجوال', day(t.date));
          mark.run(mid, 'receipt'); sum.receipts++; sum.receipts_total += amount;
        } else sum.skipped.other++;
      }
      // invoices: oldest first
      for (const inv of [...(d.invoices || [])].reverse()) {
        const mid = 'inv:' + inv.id;
        if (done.has(mid)) { sum.skipped.already++; continue; }
        const type = inv.type;
        if (type === 'SALE_RETURN' || type === 'PURCHASE_RETURN') { sum.skipped.returns++; continue; }
        const a = acc.get(String(inv.accountCode));
        const isSale = type === 'SALE';
        if (!a || !(isSale || type === 'PURCHASE') || a.party !== (isSale ? 'customer' : 'supplier') || !Array.isArray(inv.lines) || !inv.lines.length) { sum.skipped.other++; continue; }
        const lines = [];
        for (const l of inv.lines) {
          const pid = productFor(l.itemId); if (!pid) continue;
          lines.push({ pid, name: phoneItems.get(String(l.itemId)).name, qty: Number(l.qty) || 0, price: Number(l.price) || 0, cost: Number(l.cost) || 0 });
        }
        if (!lines.length) { sum.skipped.other++; continue; }
        const partyId = partyFor(isSale ? 'customer' : 'supplier', a);
        const total = round2(Number(inv.total) || 0), paid = round2(Math.min(Math.max(Number(inv.paid) || 0, 0), total)), disc = round2(Number(inv.discount) || 0);
        if (Number(inv.tax) > 0) sum.taxed_invoices++;
        if (isSale) {
          const sid = Number(db.prepare('INSERT INTO sales(customer_id,user_id,subtotal,discount,total,paid,branch_id,client_uid,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
            .run(partyId, userId, round2(total + disc), disc, total, paid, branch, 'phone-' + inv.id, day(inv.date)).lastInsertRowid);
          for (const l of lines) {
            db.prepare('INSERT INTO sale_items(sale_id,product_id,name,qty,price,cost,unit,factor) VALUES(?,?,?,?,?,?,?,1)').run(sid, l.pid, l.name, l.qty, l.price, l.cost, '');
            if (!created.has(l.pid)) addStock(l.pid, branch, -l.qty);
          }
          sum.sales++; sum.sales_total += total;
        } else {
          const pid2 = Number(db.prepare('INSERT INTO purchases(supplier_id,user_id,total,paid,branch_id,created_at) VALUES(?,?,?,?,?,?)').run(partyId, userId, total, paid, branch, day(inv.date)).lastInsertRowid);
          for (const l of lines) {
            db.prepare('INSERT INTO purchase_items(purchase_id,product_id,name,qty,cost,unit,factor) VALUES(?,?,?,?,?,?,1)').run(pid2, l.pid, l.name, l.qty, l.price, '');
            if (!created.has(l.pid)) addStock(l.pid, branch, l.qty);
          }
          sum.purchases++; sum.purchases_total += total;
        }
        mark.run(mid, isSale ? 'sale' : 'purchase');
      }
      // products created from the phone start with the phone's current stock
      for (const [key, id] of db.prepare("SELECT key,id FROM mobile_map WHERE key LIKE 'item:%'").all().map(r => [r.key, r.id]))
        if (created.has(id)) setStock(id, branch, round2(phoneStock.get(key.slice(5)) || 0));
      if (!apply) throw ROLLBACK;
    });
  } catch (e) { if (e !== ROLLBACK) throw e; }

  for (const k of ['expenses_total', 'supplier_total', 'receipts_total', 'sales_total', 'purchases_total']) sum[k] = round2(sum[k]);
  // compare balances with the phone for the parties involved (only meaningful after applying)
  const diffs = [];
  if (apply) {
    for (const [id, a] of touched.customers) { const ours = customerDebts(id)[0]?.debt ?? 0; if (Math.abs(ours - (Number(a.balance) || 0)) > 0.01) diffs.push({ kind: 'عميل', name: a.name, phone: round2(Number(a.balance) || 0), here: ours }); }
    for (const [id, a] of touched.suppliers) { const ours = supplierBalances(id)[0]?.balance ?? 0; if (Math.abs(ours - (Number(a.balance) || 0)) > 0.01) diffs.push({ kind: 'مورد', name: a.name, phone: round2(Number(a.balance) || 0), here: ours }); }
  }
  return { applied: !!apply, ...sum, diffs: diffs.slice(0, 30), diffs_count: diffs.length };
}

function startAuto() {
  const t = setInterval(() => { if (cfg().auto === '1') pushNow().catch(() => {}); }, 5 * 60 * 1000);
  t.unref?.();
}

module.exports = { importPhone, inspectRemote, cfg, setCfg, KEYS, pushNow, startAuto, buildSnapshot };
