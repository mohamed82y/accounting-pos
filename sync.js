'use strict';
// Pushes a read-only snapshot of the shop to Supabase (table shop_data, row id=1)
// in the format expected by public/owner.html (the owner's phone dashboard).
const L = require('./lib');
const { SYNC_TABLES, db, tx, round2, addStock, setStock, getSettings, customerDebts, supplierBalances } = require('./lib');

db.exec('CREATE TABLE IF NOT EXISTS sync_config(key TEXT PRIMARY KEY, value TEXT)');
const KEYS = ['url', 'key', 'email', 'password', 'auto', 'last_sync', 'last_error'];
const cfg = () => { const c = Object.fromEntries(db.prepare('SELECT key,value FROM sync_config').all().map(r => [r.key, r.value])); const D = require('./cloud').DEFAULTS; if (!c.url) c.url = process.env.SUPABASE_URL || D.url; if (!c.key) c.key = process.env.SUPABASE_ANON_KEY || D.key; return c; };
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


// =====================================================================================
// Stage 6: offline-first two-way sync into the per-user table `sync_records` (see supabase_setup.sql).
// Push: every row with synced=0 (+ tombstones) is upserted as one JSON document per (user_id, tbl, uuid).
// Pull: master data (products / customers / suppliers) changed on another device is applied locally.
// The old snapshot push (shop_data row 2) and phone import (row 1, read-only) are untouched.
// =====================================================================================
const crypto = require('crypto');
const cloud = require('./cloud');
const REMOTE = 'sync_records';
const CHILD = {
  sales: ['sale_items', 'sale_id'], purchases: ['purchase_items', 'purchase_id'], returns: ['return_items', 'return_id'],
  purchase_returns: ['purchase_return_items', 'return_id'], quotes: ['quote_items', 'quote_id'],
  stock_vouchers: ['stock_voucher_items', 'voucher_id'], stock_transfers: ['transfer_items', 'transfer_id'],
};
const FK = { // local integer FK -> uuid of the referenced table, so documents are meaningful on other devices
  sales: { customer_id: 'customers' }, purchases: { supplier_id: 'suppliers' }, returns: { sale_id: 'sales' },
  purchase_returns: { supplier_id: 'suppliers', purchase_id: 'purchases' }, quotes: { customer_id: 'customers', sale_id: 'sales' },
  debt_payments: { customer_id: 'customers' }, supplier_payments: { supplier_id: 'suppliers' }, stock_moves: { product_id: 'products' },
  sale_items: { product_id: 'products' }, purchase_items: { product_id: 'products' }, return_items: { product_id: 'products' },
  purchase_return_items: { product_id: 'products' }, quote_items: { product_id: 'products' }, stock_voucher_items: { product_id: 'products' }, transfer_items: { product_id: 'products' },
};
const MASTERS = ['products', 'customers', 'suppliers'];
const PRIORITY = t => (MASTERS.includes(t) ? 0 : t === 'stock_moves' ? 2 : 1);
const SKIP = new Set(['id', 'uuid', 'synced', 'owner_uid']);
const colsOf = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
const deviceId = () => { let d = cloud.getState('device_id'); if (!d) { d = crypto.randomBytes(8).toString('hex'); cloud.setState('device_id', d); } return d; };
const uuidOf = (t, id) => (id == null ? null : db.prepare(`SELECT uuid FROM ${t} WHERE id=?`).get(id)?.uuid || null);
const idOf = (t, u) => (u == null ? null : db.prepare(`SELECT id FROM ${t} WHERE uuid=?`).get(u)?.id ?? null);
const conv = (t, row, skipCol) => { // row -> document (FK ids become *_uuid)
  const d = {};
  for (const [k, v] of Object.entries(row)) { if (SKIP.has(k) || k === skipCol) continue; const fk = (FK[t] || {})[k]; if (fk) d[k.replace(/_id$/, '_uuid')] = uuidOf(fk, v); else d[k] = v; }
  return d;
};

function docOf(t, row) {
  const d = conv(t, row);
  if (CHILD[t]) { const [ct, fkc] = CHILD[t]; d.items = db.prepare(`SELECT * FROM ${ct} WHERE ${fkc}=?`).all(row.id).map(it => { const o = conv(ct, it, fkc); delete o.id; return o; }); }
  if (t === 'products') {
    try { d.units = db.prepare('SELECT * FROM product_units WHERE product_id=?').all(row.id).map(u => { const { id, product_id, ...r } = u; return r; }); } catch { d.units = []; }
  }
  return d;
}

function pending() {
  let n = 0;
  for (const t of SYNC_TABLES) { try { n += db.prepare(`SELECT COUNT(*) c FROM ${t} WHERE synced!=1`).get().c; } catch { } }
  return n + db.prepare('SELECT COUNT(*) c FROM sync_tombstones WHERE synced=0').get().c;
}

class Unresolved extends Error { }
let cloudRunning = false;
async function cloudSync() {
  const c = cloud.conf();
  if (!c.url || !c.key || !c.email || !c.password) throw new Error('أكمل ربط الحساب السحابي أولاً');
  if (cloud.readOnly()) throw new Error('الاشتراك منتهٍ: المزامنة متوقفة');
  if (cloudRunning) throw new Error('المزامنة جارية');
  cloudRunning = true;
  const out = { pushed: 0, deleted: 0, pulled: 0, skipped: 0, retry: 0 };
  try {
    db.exec('PRAGMA busy_timeout=3000');
    L.ensureSyncColumns();
    const sb = cloud.client(c);
    const { data: a, error: ae } = await sb.auth.signInWithPassword({ email: c.email, password: c.password });
    if (ae) throw new Error('فشل تسجيل الدخول: ' + ae.message);
    const uid = a.user.id, dev = deviceId();
    // ---- push (masters first, stock ledger last) ----
    for (const t of [...SYNC_TABLES].sort((x, y) => PRIORITY(x) - PRIORITY(y))) {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)) continue;
      for (;;) {
        const rows = db.prepare(`SELECT * FROM ${t} WHERE synced=0 ORDER BY rowid LIMIT 200`).all();
        if (!rows.length) break;
        const ids = rows.map(r => r.id), base = Date.now();
        db.prepare(`UPDATE ${t} SET synced=2, owner_uid=? WHERE id IN (${ids.map(() => '?').join(',')})`).run(uid, ...ids); // in flight
        const recs = rows.map((r, i) => ({ user_id: uid, tbl: t, uuid: r.uuid, data: docOf(t, r), deleted: false, device: dev, updated_at: new Date(base + i).toISOString() }));
        const { error } = await sb.from(REMOTE).upsert(recs, { onConflict: 'user_id,tbl,uuid' });
        if (error) { db.prepare(`UPDATE ${t} SET synced=0 WHERE synced=2`).run(); throw new Error('فشل الرفع (' + t + '): ' + error.message); }
        db.prepare(`UPDATE ${t} SET synced=1 WHERE synced=2`).run(); // rows edited during the upload were reset to 0 by the trigger
        out.pushed += rows.length;
      }
    }
    const tombs = db.prepare('SELECT tbl,uuid FROM sync_tombstones WHERE synced=0').all();
    if (tombs.length) {
      const base = Date.now();
      const { error } = await sb.from(REMOTE).upsert(tombs.map((x, i) => ({ user_id: uid, tbl: x.tbl, uuid: x.uuid, data: {}, deleted: true, device: dev, updated_at: new Date(base + i).toISOString() })), { onConflict: 'user_id,tbl,uuid' });
      if (error) throw new Error('فشل رفع الحذف: ' + error.message);
      db.prepare('UPDATE sync_tombstones SET synced=1 WHERE synced=0').run(); out.deleted = tombs.length;
    }
    // ---- pull (everything written by other devices) ----
    let retry = []; try { retry = JSON.parse(cloud.getState('pull_retry') || '[]'); } catch { }
    let cursor = cloud.getState('pull_cursor') || '1970-01-01T00:00:00Z';
    const LIMIT = 500, apply = list => {
      const failed = [];
      for (const r of list.sort((x, y) => PRIORITY(x.tbl) - PRIORITY(y.tbl))) {
        if (r.device === dev) continue;
        try { applyRemote(r, uid, out); } catch (e) { if (e instanceof Unresolved) failed.push(r); else out.skipped++; }
      }
      return failed;
    };
    let carry = apply(retry);
    for (;;) {
      const { data: recs, error } = await sb.from(REMOTE).select('tbl,uuid,data,deleted,updated_at,device').eq('user_id', uid).gte('updated_at', cursor).order('updated_at', { ascending: true }).limit(LIMIT);
      if (error) throw new Error('فشل السحب: ' + error.message);
      if (!recs.length) break;
      carry = carry.concat(apply(recs));
      const last = recs[recs.length - 1].updated_at;
      if (recs.length < LIMIT || last === cursor) { cursor = last; break; }
      cursor = last;
    }
    carry = apply(carry); // references that arrived later in the same run
    out.retry = carry.length;
    cloud.setState('pull_retry', JSON.stringify(carry.slice(0, 2000)));
    cloud.setState('pull_cursor', cursor);
    cloud.setState('last_cloud_sync', new Date().toISOString()); cloud.setState('last_cloud_error', '');
    return out;
  } catch (e) { cloud.setState('last_cloud_error', e.message); throw e; }
  finally { cloudRunning = false; }
}

const userOk = id => (id != null && db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) ? id : (db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").get()?.id ?? null);
const branchOk = id => (id != null && db.prepare('SELECT 1 FROM branches WHERE id=?').get(id)) ? id : 1;
// document -> row values (FK uuids back to local ids). Throws Unresolved when a referenced record has not arrived yet.
function rowOf(t, d, cols, skipCol) {
  const o = {};
  for (const [k, v] of Object.entries(d)) {
    if (k === 'items' || k === 'units' || k === 'stock') continue;
    let col = k, val = v;
    if (k.endsWith('_uuid')) { col = k.replace(/_uuid$/, '_id'); const ref = (FK[t] || {})[col]; if (v != null) { val = idOf(ref, v); if (val == null) throw new Unresolved(); } else val = null; }
    if (!cols.has(col) || SKIP.has(col) || col === skipCol || (t === 'products' && col === 'qty')) continue;
    if (col === 'user_id') val = userOk(val); else if (col === 'branch_id' || col === 'from_branch' || col === 'to_branch') val = branchOk(val);
    o[col] = val;
  }
  return o;
}
const ins = (t, o) => { const k = Object.keys(o); return Number(db.prepare(`INSERT INTO ${t}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`).run(...k.map(x => o[x])).lastInsertRowid); };

function applyRemote(r, uid, out) {
  const t = r.tbl;
  if (!SYNC_TABLES.includes(t)) { out.skipped++; return; }
  const row = db.prepare(`SELECT id,synced FROM ${t} WHERE uuid=?`).get(r.uuid);
  if (r.deleted) {
    if (row) {
      tx(() => {
        if (CHILD[t]) db.prepare(`DELETE FROM ${CHILD[t][0]} WHERE ${CHILD[t][1]}=?`).run(row.id);
        db.prepare(`DELETE FROM ${t} WHERE id=?`).run(row.id); db.prepare('DELETE FROM sync_tombstones WHERE tbl=? AND uuid=?').run(t, r.uuid);
      }); out.pulled++;
    }
    return;
  }
  const d = r.data || {}, cols = new Set(colsOf(t));
  if (t === 'stock_moves') { // ledger: apply the delta once (the row itself remembers it was applied)
    if (row) return;
    const o = rowOf(t, d, cols); o.branch_id = branchOk(o.branch_id);
    tx(() => {
      db.prepare('INSERT INTO stock(product_id,branch_id,qty) VALUES(?,?,?) ON CONFLICT(product_id,branch_id) DO UPDATE SET qty=ROUND(qty+excluded.qty,3)').run(o.product_id, o.branch_id, o.delta);
      ins(t, { ...o, uuid: r.uuid, synced: 1, owner_uid: uid });
    }); out.pulled++; return;
  }
  if (row && row.synced !== 1) { out.skipped++; return; } // local edit not pushed yet wins; it overwrites the cloud copy on the next push
  tx(() => {
    const o = rowOf(t, d, cols); let id;
    if (row) {
      const k = Object.keys(o); id = row.id;
      db.prepare(`UPDATE ${t} SET ${[...k.map(x => x + '=?'), 'synced=3'].join(',')} WHERE id=?`).run(...k.map(x => o[x]), id);
    } else id = ins(t, { ...o, uuid: r.uuid, synced: 3, owner_uid: uid });
    if (!row && CHILD[t] && Array.isArray(d.items)) {
      const [ct, fkc] = CHILD[t], ccols = new Set(colsOf(ct));
      for (const it of d.items) ins(ct, { ...rowOf(ct, it, ccols, fkc), [fkc]: id });
    }
    if (t === 'products' && Array.isArray(d.units)) { // price tiers per unit travel with the product
      try { db.prepare('DELETE FROM product_units WHERE product_id=?').run(id); const uc = new Set(colsOf('product_units')); for (const u of d.units) ins('product_units', { ...rowOf('product_units', u, uc, 'product_id'), product_id: id }); } catch { }
    }
    db.prepare(`UPDATE ${t} SET synced=1 WHERE id=?`).run(id);
  });
  out.pulled++;
}

function cloudInfo() {
  const g = k => cloud.getState(k);
  return { pending: pending(), last_sync: g('last_cloud_sync'), last_error: g('last_cloud_error'), running: cloudRunning };
}
let autoTimer = null;
function startCloudAuto() {
  const tick = () => { const c = cloud.conf(); if (c.email && c.password && c.url && cfg().cloud_auto !== '0' && !cloudRunning) cloudSync().catch(() => {}); };
  autoTimer = setInterval(tick, 60 * 1000); autoTimer.unref?.();
}

function startAuto() {
  startCloudAuto(); cloud.startAuto();
  const t = setInterval(() => { if (cfg().auto === '1') pushNow().catch(() => {}); }, 5 * 60 * 1000);
  t.unref?.();
}

module.exports = { cloudSync, cloudInfo, startCloudAuto, pending, importPhone, inspectRemote, cfg, setCfg, KEYS, pushNow, startAuto, buildSnapshot };
