'use strict';
// Shared pieces: database + migrations + performance indexes + auto-backup, permissions, cloud sync columns, helpers.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data.db');
const db = new DatabaseSync(DB_FILE);
// Performance & safety pragmas
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -16000;
`);
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
// ---------- migrations (safe to run on an existing database) ----------
function addColumn(table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(r => r.name === col))
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
db.exec(`
CREATE TABLE IF NOT EXISTS branches(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS product_groups(
  name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS stock(
  product_id INTEGER NOT NULL REFERENCES products(id), branch_id INTEGER NOT NULL REFERENCES branches(id),
  qty REAL NOT NULL DEFAULT 0, PRIMARY KEY(product_id, branch_id));
CREATE TABLE IF NOT EXISTS product_units(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL, factor REAL NOT NULL, price REAL NOT NULL, barcode TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS serials(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
  serial TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'in_stock', branch_id INTEGER NOT NULL DEFAULT 1,
  purchase_id INTEGER, sale_id INTEGER, sale_item_id INTEGER, sold_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), UNIQUE(product_id, serial));
CREATE TABLE IF NOT EXISTS serial_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, serial_id INTEGER NOT NULL REFERENCES serials(id),
  event TEXT NOT NULL, ref_id INTEGER, branch_id INTEGER, note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS currencies(
  code TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT DEFAULT '', rate REAL NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, user_id INTEGER, branch_id INTEGER NOT NULL DEFAULT 1, tier TEXT DEFAULT 'price',
  subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
  note TEXT DEFAULT '', valid_until TEXT, status TEXT NOT NULL DEFAULT 'open', sale_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS quote_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE, product_id INTEGER, name TEXT NOT NULL,
  qty REAL NOT NULL, price REAL NOT NULL, line_disc REAL NOT NULL DEFAULT 0, unit TEXT DEFAULT '', factor REAL NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS purchase_returns(
  id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER NOT NULL, purchase_id INTEGER, user_id INTEGER, branch_id INTEGER NOT NULL DEFAULT 1,
  total REAL NOT NULL, refund_method TEXT NOT NULL DEFAULT 'credit', cash_refund REAL NOT NULL DEFAULT 0, bank_refund REAL NOT NULL DEFAULT 0,
  pay_ref TEXT DEFAULT '', note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS purchase_return_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, return_id INTEGER NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE, product_id INTEGER, name TEXT NOT NULL,
  qty REAL NOT NULL, cost REAL NOT NULL, unit TEXT DEFAULT '', factor REAL NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS stock_transfers(
  id INTEGER PRIMARY KEY AUTOINCREMENT, from_branch INTEGER NOT NULL, to_branch INTEGER NOT NULL,
  user_id INTEGER, note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS transfer_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL, name TEXT NOT NULL, qty REAL NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT, branch_id INTEGER,
  action TEXT NOT NULL, details TEXT DEFAULT '', status INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
`);
addColumn('users', 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
addColumn('products', 'plu', "TEXT DEFAULT ''");
addColumn('products', 'track_serial', 'INTEGER NOT NULL DEFAULT 0');
addColumn('products', 'base_unit', "TEXT NOT NULL DEFAULT 'قطعة'");
addColumn('purchases', 'discount', 'REAL NOT NULL DEFAULT 0');
addColumn('purchases', 'pay_method', "TEXT NOT NULL DEFAULT 'cash'");
addColumn('purchases', 'pay_ref', "TEXT DEFAULT ''");
addColumn('purchases', 'cash_paid', 'REAL NOT NULL DEFAULT 0');
addColumn('purchases', 'note', "TEXT DEFAULT ''");
addColumn('sale_items', 'line_disc', 'REAL NOT NULL DEFAULT 0');
addColumn('purchase_items', 'line_disc', 'REAL NOT NULL DEFAULT 0');
addColumn('purchase_items', 'expiry_date', 'TEXT');
addColumn('sales', 'note', "TEXT DEFAULT ''");
addColumn('sales', 'tax', 'REAL NOT NULL DEFAULT 0');
addColumn('customers', 'credit_limit', 'REAL NOT NULL DEFAULT 0');
for (const c of ['price_wholesale', 'price_a', 'price_b']) addColumn('products', c, 'REAL NOT NULL DEFAULT 0');
for (const t of ['sales', 'purchases', 'expenses', 'returns']) addColumn(t, 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
addColumn('expenses', 'kind', "TEXT NOT NULL DEFAULT 'expense'");
addColumn('sales', 'client_uid', 'TEXT');
addColumn('sales', 'pay_currency', "TEXT DEFAULT ''");
addColumn('sales', 'pay_rate', 'REAL DEFAULT 1');
addColumn('sales', 'pay_foreign', 'REAL DEFAULT 0');
addColumn('sales', 'pay_method', "TEXT NOT NULL DEFAULT 'cash'");
addColumn('sales', 'cash_paid', 'REAL NOT NULL DEFAULT 0');
addColumn('sales', 'pay_ref', "TEXT DEFAULT ''");
for (const t of ['debt_payments', 'supplier_payments']) {
  addColumn(t, 'method', "TEXT NOT NULL DEFAULT 'cash'");
  addColumn(t, 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
}
db.exec(`CREATE TABLE IF NOT EXISTS cash_ops(
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, from_acct TEXT, to_acct TEXT, amount REAL NOT NULL,
  reason TEXT DEFAULT '', ref TEXT DEFAULT '', user_id INTEGER, branch_id INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
if (!db.prepare("SELECT 1 FROM settings WHERE key='cash_paid_migrated'").get()) {
  db.exec("UPDATE sales SET cash_paid=paid WHERE pay_method='cash'");
  db.prepare("INSERT INTO settings(key,value) VALUES('cash_paid_migrated','1')").run();
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='purch_cash_migrated'").get()) {
  db.prepare("UPDATE purchases SET cash_paid=paid").run();
  db.prepare("INSERT INTO settings(key,value) VALUES('purch_cash_migrated','1')").run();
}
addColumn('sales', 'offline', 'INTEGER NOT NULL DEFAULT 0');
addColumn('sale_items', 'unit', "TEXT DEFAULT ''");
addColumn('sale_items', 'factor', 'REAL NOT NULL DEFAULT 1');
addColumn('purchase_items', 'unit', "TEXT DEFAULT ''");
addColumn('purchase_items', 'factor', 'REAL NOT NULL DEFAULT 1');
addColumn('debt_payments', 'currency', "TEXT DEFAULT ''");
addColumn('debt_payments', 'rate', 'REAL DEFAULT 1');
addColumn('debt_payments', 'foreign_amount', 'REAL DEFAULT 0');
// ---------- performance indexes ----------
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_client_uid ON sales(client_uid) WHERE client_uid IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);
  CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
  CREATE INDEX IF NOT EXISTS idx_sales_branch ON sales(branch_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
  CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
  CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode) WHERE barcode != '';
  CREATE INDEX IF NOT EXISTS idx_products_plu ON products(plu) WHERE plu != '';
  CREATE INDEX IF NOT EXISTS idx_products_active_cat ON products(active, category);
  CREATE INDEX IF NOT EXISTS idx_product_units_barcode ON product_units(barcode) WHERE barcode != '';
  CREATE INDEX IF NOT EXISTS idx_purchases_created ON purchases(created_at);
  CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);
  CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
  CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);
  CREATE INDEX IF NOT EXISTS idx_returns_sale ON returns(sale_id);
  CREATE INDEX IF NOT EXISTS idx_returns_created ON returns(created_at);
  CREATE INDEX IF NOT EXISTS idx_preturns_supplier ON purchase_returns(supplier_id);
  CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status, created_at);
  CREATE INDEX IF NOT EXISTS idx_debt_payments_cust ON debt_payments(customer_id);
  CREATE INDEX IF NOT EXISTS idx_supp_payments_supp ON supplier_payments(supplier_id);
  CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at);
  CREATE INDEX IF NOT EXISTS idx_cash_ops_created ON cash_ops(created_at);
  CREATE INDEX IF NOT EXISTS idx_serials_serial ON serials(serial);
  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
`);
// ---------- helpers ----------
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = n => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const wrap = fn => (req, res) => {
  try { fn(req, res); }
  catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'خطأ في الخادم' });
  }
};
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, h] = stored.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(pw, salt, 64), Buffer.from(h, 'hex'));
}

// ---------- seed ----------
if (!db.prepare('SELECT 1 FROM branches LIMIT 1').get())
  db.prepare("INSERT INTO branches(id,name) VALUES(1,'الفرع الرئيسي')").run();
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get())
  db.prepare('INSERT INTO users(username,name,password_hash,role) VALUES(?,?,?,?)').run('admin', 'المدير', hashPassword('admin123'), 'admin');
{
  const ins = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
  for (const [k, v] of Object.entries({
    store_name: 'حِسبة', currency: '₪', low_stock_default: '5', expiry_days: '30', receipt_footer: 'شكراً لزيارتكم',
    store_address: '', store_phone: '', social_url: '', receipt_paper: '80', phone_country_code: '970', scale_prefix: '20', scale_mode: 'weight', barcode_seq: '0', allow_negative_stock: '0', tax_enabled: '0', tax_rate: '16', enforce_credit: '0',
  })) ins.run(k, v);
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='stock_migrated'").get()) {
  db.exec('INSERT OR IGNORE INTO stock(product_id,branch_id,qty) SELECT id,1,qty FROM products');
  db.prepare("INSERT INTO settings(key,value) VALUES('stock_migrated','1')").run();
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='rename_shubbak'").get()) {
  db.prepare("UPDATE settings SET value='شباك ERP' WHERE key='store_name' AND value='حلا السلطان'").run();
  db.prepare("INSERT INTO settings(key,value) VALUES('rename_shubbak','1')").run();
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='rename_hisba'").get()) {
  db.prepare("UPDATE settings SET value='حِسبة' WHERE key='store_name' AND value IN ('حلا السلطان','شباك ERP')").run();
  db.prepare("INSERT INTO settings(key,value) VALUES('rename_hisba','1')").run();
}
const getSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));
// ---------- roles & permissions (stored in the database, editable from the users page) ----------
const PERM_CATALOG = [
  { group: 'الأقسام الرئيسية', items: [['dashboard', 'لوحة التحكم'], ['pos', 'شاشة الكاشير (POS)'], ['invoices', 'فواتير البيع'], ['purchases', 'فواتير الشراء'], ['quotes', 'عروض الأسعار'],
    ['returns', 'مرتجعات البيع'], ['preturns', 'مرتجعات الشراء'], ['customers', 'العملاء'], ['debts', 'ديون العملاء'], ['suppliers', 'الموردون']] },
  { group: 'الأصناف والمخزون', items: [['products.view', 'عرض الأصناف والمخزون'], ['products.edit', 'تعديل الأصناف والمخزون والفئات'], ['serials', 'السيريال'], ['transfers', 'تحويل المخزون بين الفروع'], ['labels', 'طباعة ملصقات الباركود']] },
  { group: 'المال والتقارير', items: [['cash', 'الصندوق والعمليات المالية'], ['expenses', 'المصروفات والإيرادات الأخرى'], ['reports', 'التقارير'], ['accounting', 'المحاسبة (القيود وميزان المراجعة)']] },
  { group: 'الإدارة', items: [['settings', 'الإعدادات'], ['users', 'إدارة المستخدمين والصلاحيات']] },
  { group: 'صلاحيات حساسة', items: [['delete', 'صلاحية الحذف'], ['discount', 'إضافة خصومات'], ['see_price', 'رؤية أسعار البيع'], ['see_cost', 'رؤية التكاليف وسعر الشراء والأرباح']] },
];
const ALL_PERMS = PERM_CATALOG.flatMap(g => g.items.map(i => i[0]));
const DEFAULT_ROLES = {
  admin: { label: 'مدير النظام', perms: ['*'] },
  accountant: { label: 'محاسب', perms: ['dashboard', 'products.view', 'customers', 'debts', 'invoices', 'quotes', 'returns', 'preturns', 'purchases', 'suppliers', 'expenses', 'reports', 'accounting', 'serials', 'cash', 'discount', 'see_price', 'see_cost'] },
  cashier: { label: 'كاشير', perms: ['dashboard', 'pos', 'products.view', 'customers', 'invoices', 'quotes', 'debts', 'discount', 'see_price'] },
  warehouse: { label: 'مستودعجي', perms: ['dashboard', 'products.view', 'products.edit', 'purchases', 'preturns', 'suppliers', 'serials', 'transfers', 'labels', 'see_cost'] },
  salesrep: { label: 'مندوب مبيعات', perms: ['dashboard', 'products.view', 'customers', 'debts', 'invoices', 'quotes', 'see_price'] },
};
db.exec(`CREATE TABLE IF NOT EXISTS roles(key TEXT PRIMARY KEY, label TEXT NOT NULL, perms TEXT NOT NULL, builtin INTEGER NOT NULL DEFAULT 0)`);
addColumn('users', 'perms', 'TEXT');
if (!db.prepare('SELECT 1 FROM roles LIMIT 1').get())
  for (const [k, r] of Object.entries(DEFAULT_ROLES)) db.prepare('INSERT INTO roles(key,label,perms,builtin) VALUES(?,?,?,1)').run(k, r.label, JSON.stringify(r.perms));

const ROLES = {};
const permCache = new Map();
function loadRoles() {
  for (const k of Object.keys(ROLES)) delete ROLES[k];
  for (const r of db.prepare('SELECT * FROM roles ORDER BY builtin DESC,rowid').all()) {
    let perms = []; try { perms = JSON.parse(r.perms); } catch { }
    ROLES[r.key] = { label: r.label, perms: r.key === 'admin' ? ['*'] : perms, builtin: !!r.builtin };
  }
  permCache.clear();
}
loadRoles();
const permsOf = user => {
  if (!user) return [];
  let p = permCache.get(user.id);
  if (!p) {
    const u = db.prepare('SELECT role,perms FROM users WHERE id=?').get(user.id);
    p = [];
    if (u) {
      if (u.perms) { try { p = JSON.parse(u.perms); } catch { } }
      else p = (ROLES[u.role] || { perms: [] }).perms;
    }
    permCache.set(user.id, p);
  }
  return p;
};
const can = (user, perm) => { const p = permsOf(user); return p.includes('*') || p.includes(perm); };
const need = (...perms) => (req, res, next) =>
  perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: 'غير مصرح' });
// ---------- stage 6: cloud sync columns (uuid / synced / owner_uid) + dirty-tracking triggers ----------
const SYNC_TABLES = ['products', 'customers', 'suppliers', 'sales', 'purchases', 'returns', 'purchase_returns', 'quotes', 'stock_vouchers', 'stock_transfers',
  'expenses', 'debt_payments', 'supplier_payments', 'stock_moves'];
db.exec(`CREATE TABLE IF NOT EXISTS cloud_state(key TEXT PRIMARY KEY, value TEXT)`);
db.exec(`CREATE TABLE IF NOT EXISTS sync_tombstones(tbl TEXT, uuid TEXT, deleted_at TEXT DEFAULT (datetime('now')), synced INTEGER DEFAULT 0, PRIMARY KEY(tbl,uuid))`);
db.exec(`CREATE TABLE IF NOT EXISTS stock_moves(id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT, product_id INTEGER NOT NULL, branch_id INTEGER NOT NULL, delta REAL NOT NULL, synced INTEGER DEFAULT 0, owner_uid TEXT, created_at TEXT DEFAULT (datetime('now','localtime')))`);

function ensureSyncColumns() {
  for (const t of SYNC_TABLES) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)) continue;
    addColumn(t, 'uuid', 'TEXT');
    addColumn(t, 'synced', 'INTEGER DEFAULT 0');
    addColumn(t, 'owner_uid', 'TEXT');
    db.exec(`UPDATE ${t} SET uuid=lower(hex(randomblob(16))) WHERE uuid IS NULL OR uuid=''`);
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_uuid ON ${t}(uuid)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_${t}_synced ON ${t}(synced) WHERE synced=0`);
    db.exec(`CREATE TRIGGER IF NOT EXISTS tg_${t}_uuid AFTER INSERT ON ${t} WHEN NEW.uuid IS NULL OR NEW.uuid='' BEGIN UPDATE ${t} SET uuid=lower(hex(randomblob(16))) WHERE rowid=NEW.rowid; END`);
    if (t === 'stock_moves') continue;
    db.exec(`CREATE TRIGGER IF NOT EXISTS tg_${t}_dirty AFTER UPDATE ON ${t} WHEN NEW.synced IS OLD.synced BEGIN UPDATE ${t} SET synced=0 WHERE rowid=NEW.rowid; END`);
    db.exec(`CREATE TRIGGER IF NOT EXISTS tg_${t}_del AFTER DELETE ON ${t} WHEN OLD.uuid IS NOT NULL BEGIN INSERT OR REPLACE INTO sync_tombstones(tbl,uuid,synced) VALUES('${t}',OLD.uuid,0); END`);
  }
  if (!db.prepare("SELECT 1 FROM cloud_state WHERE key='stock_baseline'").get()) {
    db.exec(`INSERT INTO stock_moves(uuid,product_id,branch_id,delta) SELECT lower(hex(randomblob(16))),product_id,branch_id,qty FROM stock WHERE qty!=0`);
    db.exec(`INSERT INTO cloud_state(key,value) VALUES('stock_baseline','1')`);
  }
  try {
    db.exec("DELETE FROM stock_moves WHERE synced=1 AND created_at < datetime('now','localtime','-60 days')");
  } catch {}
}
ensureSyncColumns();
// ---------- stock ----------
const getStock = (pid, bid) => db.prepare('SELECT qty FROM stock WHERE product_id=? AND branch_id=?').get(pid, bid)?.qty ?? 0;
const logMove = (pid, bid, delta) => {
  if (delta) db.prepare("INSERT INTO stock_moves(uuid,product_id,branch_id,delta,synced) VALUES(lower(hex(randomblob(16))),?,?,?,0)").run(pid, bid, r3(delta));
};
const addStock = (pid, bid, delta) => {
  const r = db.prepare('INSERT INTO stock(product_id,branch_id,qty) VALUES(?,?,?) ON CONFLICT(product_id,branch_id) DO UPDATE SET qty=ROUND(qty+excluded.qty,3)').run(pid, bid, r3(delta));
  logMove(pid, bid, r3(delta));
  return r;
};
const setStock = (pid, bid, qty) => {
  const old = getStock(pid, bid);
  const r = db.prepare('INSERT INTO stock(product_id,branch_id,qty) VALUES(?,?,?) ON CONFLICT(product_id,branch_id) DO UPDATE SET qty=excluded.qty').run(pid, bid, r3(qty));
  logMove(pid, bid, r3(r3(qty) - old));
  return r;
};
const serialLog = (serialId, event, refId, branchId, note = '') =>
  db.prepare('INSERT INTO serial_log(serial_id,event,ref_id,branch_id,note) VALUES(?,?,?,?,?)').run(serialId, event, refId ?? null, branchId ?? null, note);

// ---------- customer / supplier balances ----------
function customerDebts(id) {
  const rows = db.prepare(
    `SELECT c.id,c.name,c.phone,c.address,c.credit_limit,
       COALESCE((SELECT SUM(total-paid) FROM sales WHERE customer_id=c.id),0) AS owed,
       COALESCE((SELECT SUM(amount) FROM debt_payments WHERE customer_id=c.id),0)
              + COALESCE((SELECT SUM(r.debt_reduction) FROM returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=c.id),0) AS repaid
     FROM customers c ${id ? 'WHERE c.id=?' : ''} ORDER BY c.name`).all(...(id ? [id] : []));
  return rows.map(r => ({ ...r, debt: round2(r.owed - r.repaid) }));
}
function supplierBalances(id) {
  const rows = db.prepare(
    `SELECT s.id,s.name,s.phone,s.address,
       COALESCE((SELECT SUM(total-paid) FROM purchases WHERE supplier_id=s.id),0) AS owed,
       COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_id=s.id),0)
       + COALESCE((SELECT SUM(total-cash_refund-bank_refund) FROM purchase_returns WHERE supplier_id=s.id),0) AS repaid
     FROM suppliers s ${id ? 'WHERE s.id=?' : ''} ORDER BY s.name`).all(...(id ? [id] : []));
  return rows.map(r => ({ ...r, balance: round2(r.owed - r.repaid) }));
}
function currencyRate(code) {
  const c = db.prepare('SELECT rate FROM currencies WHERE code=?').get(code);
  if (!c) throw bad('عملة غير معروفة');
  return c.rate;
}
function branchScope(req) {
  const q = req.query.branch;
  const wide = can(req.user, '*') || can(req.user, 'reports');
  if (q === 'all') return wide ? 0 : req.branchId;
  const n = Number(q);
  return n && wide ? n : req.branchId;
}
const todayStr = () => new Date().toLocaleDateString('sv');

// ---------- automatic daily local backup (keeps last 7 days) & clean shutdown ----------
function runDailyAutoBackup() {
  try {
    const dir = path.join(path.dirname(DB_FILE), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toLocaleDateString('sv');
    const target = path.join(dir, `hisba-${stamp}.db`);
    if (!fs.existsSync(target)) {
      db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
      const files = fs.readdirSync(dir)
        .filter(f => f.startsWith('hisba-') && f.endsWith('.db'))
        .sort();
      while (files.length > 7) {
        try { fs.unlinkSync(path.join(dir, files.shift())); } catch {}
      }
    }
  } catch (e) {
    console.error('Auto backup skipped:', e.message);
  }
}
runDailyAutoBackup();
function closeDb() {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.close();
  } catch {}
}
module.exports = {
  SYNC_TABLES, ensureSyncColumns, db, DB_FILE, round2, r3, bad, wrap, tx, hashPassword, checkPassword, getSettings,
  ROLES, PERM_CATALOG, ALL_PERMS, loadRoles, clearPermCache: () => permCache.clear(), can, permsOf, need, getStock, addStock, setStock, serialLog, customerDebts, supplierBalances, currencyRate, todayStr, branchScope, closeDb,
};
