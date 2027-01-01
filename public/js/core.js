'use strict';
// ---------- utils ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
const state = { token: null, user: null, settings: {}, perms: [], branches: [], branch: null, roles: {}, offline: false };
try { state.token = localStorage.getItem('token'); } catch { }
const pages = {};
const hasPerm = p => !p || state.perms.includes('*') || state.perms.includes(p);
const isAdmin = () => state.perms.includes('*');
const PAY_METHODS = { cash: 'نقداً', bank_app: 'تطبيق بنك', wallet: 'محفظة جوال', paypal: 'PayPal (بال باي)', card: 'بطاقة', mixed: 'كاش + فيزا' };
const cur = () => state.settings.currency || '₪';
const money = n => `${cur()}${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = n => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
const today = () => new Date().toLocaleDateString('sv');
const nowLocal = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'u' + Date.now() + Math.random().toString(16).slice(2));

function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200);
}

// ---------- api ----------
async function api(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch('/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}),
        ...(state.branch && isAdmin() ? { 'X-Branch': String(state.branch.id) } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    setOffline(true);
    throw Object.assign(new Error('لا يوجد اتصال بالخادم'), { offline: true });
  }
  setOffline(false);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { logoutLocal(); throw new Error('انتهت الجلسة'); }
  if (!r.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}
function logoutLocal() { state.token = null; state.user = null; try { localStorage.removeItem('token'); } catch { } render(); }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
const track = () => { }; // audit log removed

// ---------- modal ----------
function modal(title, bodyHtml, onSave, saveLabel = 'حفظ', opts = {}) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${opts.wide ? 'wide' : ''}"><h2>${esc(title)}</h2><form>${bodyHtml}
    <div class="actions">${onSave ? `<button class="btn" type="submit">${saveLabel}</button>` : ''}<button class="btn sec" type="button" data-x>${onSave ? 'إلغاء' : 'إغلاق'}</button></div></form></div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  $('[data-x]', bg).onclick = close;
  $('form', bg).onsubmit = guard(async e => {
    e.preventDefault();
    if (!onSave) return close();
    await onSave(Object.fromEntries(new FormData(e.target)), bg);
    close();
  });
  const first = $('input:not([type=hidden]),select', bg); if (first && !opts.noFocus) first.focus();
  bg.close = close;
  return bg;
}
const confirmBox = (msg, fn) => modal('تأكيد', `<p>${esc(msg)}</p>`, fn, 'نعم');

// Cairo @font-face with absolute URLs (print windows are about:blank, relative urls would not resolve); files are served locally, so printing works offline too
const FONT_CSS = () => ['400', '600', '700'].map(w => ['latin', 'arabic'].map(sub => `@font-face{font-family:'Cairo';font-weight:${w};src:url('${location.origin}/fonts/cairo-${sub}-${w}-normal.woff2') format('woff2');unicode-range:${sub === 'latin' ? 'U+0000-00FF,U+0131,U+2000-206F,U+20AC,U+2122,U+2212' : 'U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC'}}`).join('')).join('');
const POS_FONTS = { cairo: "'Cairo',sans-serif", segoe: "'Segoe UI',Tahoma,sans-serif", tahoma: "Tahoma,Arial,sans-serif" };
const posFont = () => POS_FONTS[lsGet('pos_font', 'cairo')] || POS_FONTS.cairo;
function printHtml(html, title = 'طباعة', extraCss = '') {
  const w = window.open('', '_blank', 'width=520,height=700');
  if (!w) return toast('اسمح بالنوافذ المنبثقة للطباعة', true);
  w.document.write(`<html dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    ${FONT_CSS()}body{font-family:'Cairo',Tahoma,Arial,sans-serif;padding:12px;margin:0}table{width:100%;border-collapse:collapse}
    td,th{padding:4px;border-bottom:1px solid #ddd;text-align:right;font-size:13px}.totals div{display:flex;justify-content:space-between;padding:3px 0}
    .grand{font-weight:bold;font-size:17px;border-top:2px solid #000;margin-top:4px;padding-top:6px}
    .labels{display:flex;flex-wrap:wrap;gap:4px}.label{width:50mm;height:30mm;border:1px dashed #bbb;padding:1.5mm;text-align:center;overflow:hidden;page-break-inside:avoid;display:flex;flex-direction:column;justify-content:center}
    .label b{font-size:11px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.label small{font-size:9px}.label svg{width:100%;height:12mm}.label .pr{font-size:13px;font-weight:bold}
    @media print{.label{border:0}}${extraCss}</style></head><body>${html}</body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}

// ---------- WhatsApp ----------
function waLink(phone, text) {
  let d = String(phone || '').replace(/\D/g, '');
  const cc = String(state.settings.phone_country_code || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && cc) d = cc + d.slice(1);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
function waSend(phone, text, what) {
  window.open(waLink(phone, text), '_blank');
  track('إرسال واتساب', what || '');
}

// ---------- icons ----------
const ic = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICONS = {
  dash: ic('<circle cx="12" cy="12" r="9"/><path d="M12 12l4-3M7 15h.01M12 6v1M17 15h.01"/>'),
  cart: ic('<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.7 12.4a2 2 0 002 1.6h7.7a2 2 0 002-1.5L21 8H6"/>'),
  box: ic('<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  users: ic('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.6"/><path d="M17 14.5c2.4.1 4.1 1.6 4.5 4.5"/>'),
  wallet: ic('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>'),
  chart: ic('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 17v-4M12 17V8M16 17v-6"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.100 2.100M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100"/>'),
  shield: ic('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9.500 12l2 2 3.500-4"/>'),
  out: ic('<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>'),
  warn: ic('<path d="M10.300 3.900L1.800 18a2 2 0 001.700 3h17a2 2 0 001.700-3L13.700 3.900a2 2 0 00-3.400 0zM12 9v4M12 17h.01"/>'),
  coin: ic('<circle cx="12" cy="12" r="9"/><path d="M15 9.500c-.5-1-1.600-1.500-3-1.500-1.700 0-3 .8-3 2s1.300 1.700 3 2 3 .8 3 2-1.300 2-3 2c-1.400 0-2.500-.5-3-1.500M12 6v2M12 16v2"/>'),
  clock: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  receipt: ic('<path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2z"/><path d="M9 8h6M9 12h6"/>'),
  truck: ic('<path d="M2 6h12v10H2zM14 9h4l3 3v4h-7"/><circle cx="6.500" cy="18" r="1.800"/><circle cx="17.500" cy="18" r="1.800"/>'),
  money: ic('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6 12h.01M18 12h.01"/>'),
  branch: ic('<path d="M3 21V9l9-5 9 5v12M9 21v-6h6v6"/>'),
  swap: ic('<path d="M7 7h13l-3-3M17 17H4l3 3"/>'),
  log: ic('<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"/>'),
  home: ic('<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>'),
  chev: ic('<path d="M6 9l6 6 6-6"/>'),
  chevl: ic('<path d="M15 18l-6-6 6-6"/>'),
  trend: ic('<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>'),
  book: ic('<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4zM5 17a3 3 0 013-3h11M9 8h6"/>'),
  down: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v10M8 13l4 4 4-4"/>'),
  up: ic('<circle cx="12" cy="12" r="9"/><path d="M12 17V7M8 11l4-4 4 4"/>'),
  edit: ic('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>'),
  trash: ic('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>'),
  filter: ic('<path d="M3 4h18l-7 8v6l-4 2v-8z"/>'),
  save: ic('<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><rect x="8" y="13" width="8" height="8"/>'),
  back: ic('<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>'),
  search: ic('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  print: ic('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'),
  scale: ic('<path d="M12 3v18M7 21h10M5 6h14"/><path d="M5 6l-3 7a3 3 0 006 0zM19 6l-3 7a3 3 0 006 0z"/>'),
  tag: ic('<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.500" cy="8.500" r="1.200"/>'),
  barcode: ic('<path d="M4 5v14M8 5v14M12 5v14M16 5v14M20 5v14"/>'),
};

// ---------- routing ----------
const ROUTES = [
  ['dashboard', 'لوحة التحكم', 'dash', 'dashboard'],
  ['pos', 'شاشة الكاش', 'cart', 'pos'],
  ['products', 'قائمة الأصناف', 'box', 'products.view'],
  ['customers', 'العملاء', 'users', 'customers'],
  ['newsale', 'فاتورة بيع جديدة', 'receipt', 'invoices'],
  ['newpurchase', 'فاتورة شراء جديدة', 'truck', 'purchases'],
  ['newquote', 'عرض سعر جديد', 'receipt', 'quotes'],
  ['quotes', 'عروض الأسعار', 'receipt', 'quotes'],
  ['newpreturn', 'مرتجع شراء جديد', 'truck', 'preturns'],
  ['preturns', 'مرتجعات الشراء', 'truck', 'preturns'],
  ['invoices', 'فواتير البيع', 'receipt', 'invoices'],
  ['sreturns', 'مرتجعات البيع', 'swap', 'returns'],
  ['debts', 'الديون', 'wallet', 'debts'],
  ['purchases', 'فواتير الشراء', 'truck', 'purchases'],
  ['suppliers', 'الموردين', 'users', 'suppliers'],
  ['transfers', 'تحويل بين الفروع', 'swap', 'transfers'],
  ['serials', 'بحث السيريال', 'barcode', 'serials'],
  ['categories', 'الفئات', 'tag', 'products.view'],
  ['stkvouchers', 'تسوية المخزون', 'swap', 'products.view'],
  ['stkadj', 'تسوية المخزون (جرد)', 'swap', 'products.edit'],
  ['stkin', 'سند إدخال', 'down', 'products.edit'],
  ['stkout', 'سند إخراج', 'up', 'products.edit'],
  ['cashbook', 'دفتر الصندوق', 'book', 'cash'],
  ['rcpt', 'سند قبض', 'down', 'cash'],
  ['vpay', 'سند صرف', 'up', 'cash'],
  ['dcust', 'خصم عميل', 'tag', 'cash'],
  ['dsupp', 'خصم مورد', 'tag', 'cash'],
  ['cashops', 'العمليات المالية', 'swap', 'cash'],
  ['expenses', 'المصروفات والإيرادات الأخرى', 'money', 'expenses'],
  ['reports', 'ملخص التقارير', 'chart', 'reports'],
  ['rprofit', 'تقرير الأرباح', 'trend', 'reports'],
  ['rcashier', 'تقرير الكاشير', 'cart', 'reports'],
  ['ritems', 'حركة الأصناف', 'swap', 'reports'],
  ['rdues', 'الذمم', 'users', 'reports'],
  ['rinv', 'تقرير المخزون', 'box', 'reports'],
  ['rstore', 'تقرير أمين المستودع', 'box', 'reports'],
  ['rsmove', 'حركة المبيعات', 'trend', 'reports'],
  ['journal', 'القيود اليومية', 'book', 'accounting'],
  ['trial', 'ميزان المراجعة', 'chart', 'accounting'],
  ['branches', 'الفروع', 'branch', '*'],
  ['settings', 'الإعدادات والعملات', 'gear', 'settings'],
  ['users', 'المستخدمين والصلاحيات', 'shield', 'users'],
  ['subs', 'لوحة المالك (إدارة الاشتراكات)', 'users', 'cloud_owner'],
];
const NAV_GROUPS = [
  { key: 'sales', label: 'المبيعات', icon: 'trend', cls: 'c-sales', items: ['pos', 'newsale', 'invoices', 'customers', 'quotes', 'sreturns'] },
  { key: 'purchases', label: 'المشتريات', icon: 'cart', cls: 'c-buy', items: ['newpurchase', 'purchases', 'suppliers', 'preturns'] },
  { key: 'stock', label: 'الأصناف والمخزون', icon: 'box', cls: 'c-stock', items: ['products', 'categories', 'stkvouchers', 'stkin', 'stkout'] },
  { key: 'cash', label: 'الصندوق', icon: 'wallet', cls: 'c-cash', items: ['cashbook', 'rcpt', 'vpay', 'dcust', 'dsupp', 'debts', 'cashops'] },
  { key: 'reports', label: 'التقارير', icon: 'chart', cls: 'c-rep', items: ['reports', 'rprofit', 'rcashier', 'ritems', 'rdues', 'rinv', 'rstore', 'rsmove'] },
  { key: 'acct', label: 'المحاسبة', icon: 'book', cls: 'c-acct', items: ['journal', 'trial'] },
  { key: 'admin', label: 'الإدارة', icon: 'gear', cls: 'c-admin', items: ['branches', 'settings', 'users', 'subs'] },
];
const routeName = () => (location.hash.replace('#/', '') || 'dashboard');
let lastRoute = null;

function applyMe(me) {
  state.user = me.user; state.settings = me.settings; state.perms = me.perms; state.branches = me.branches; state.roles = me.roles;
  document.body.classList.toggle('nocost', !hasPerm('see_cost'));
  const saved = lsGet('branch', null);
  state.branch = (isAdmin() && me.branches.find(b => b.id === saved)) || me.branch;
}

async function render() {
  const root = $('#root');
  if (!state.token) return renderLogin(root);
  if (!state.user) {
    try { const me = await api('/me'); applyMe(me); lsSet('me_cache', me); }
    catch (e) {
      const c = lsGet('me_cache', null);
      if (e.offline && c && c.user) applyMe(c); else return renderLogin(root);
    }
  }
  const name = routeName();
  const visible = ROUTES.filter(r => hasPerm(r[3]) && (r[3] !== 'cloud_owner' || (state.cloud && state.cloud.owner)));
  const route = visible.find(r => r[0] === name) || visible[0];
  if (lastRoute !== route[0]) { lastRoute = route[0]; track('فتح شاشة', route[1]); }
  const branchHtml = isAdmin() && state.branches.length > 1
    ? `<select id="branchSel" title="الفرع الحالي">${state.branches.map(b => `<option value="${b.id}" ${b.id === state.branch.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`
    : '';
  const isPos = route[0] === 'pos';
  document.body.classList.toggle('posmode', isPos);
  clearInterval(window._posClock);
  const OWNER_URL = 'https://mohamed82y.github.io/hisba/tools/owner_dashboard.html';
  const link = r => `<a title="${r[1]}" href="${r[0] === 'subs' ? OWNER_URL + '" target="_blank" rel="noopener' : '#/' + r[0]}" class="${r[0] === route[0] ? 'active' : ''}">${ICONS[r[2]]}<span>${r[1]}</span></a>`;
  const byName = n => visible.find(r => r[0] === n);
  const openSet = lsGet('nav_open', {});
  const FLY = new Set(['cash', 'reports', 'acct']); // these open a flyout panel instead of an accordion
  let flyHtml = '';
  const grpHtml = NAV_GROUPS.map(g => {
    const items = g.items.map(byName).filter(Boolean);
    if (!items.length) return '';
    const has = items.some(r => r[0] === route[0]);
    flyHtml += `<div class="flyout no-print ${g.cls}" data-fly="${g.key}" hidden><div class="flyhead">${ICONS[g.icon]}<span>${g.label}</span></div>${items.map(r => (r[0] === 'cashops' ? '<hr class="flysep">' : '') + link(r)).join('')}</div>`;
    if (FLY.has(g.key)) return `<div class="grp fly" data-k="${g.key}"><button type="button" title="${g.label}" class="grphead ${g.cls} ${has ? 'active' : ''}">${ICONS[g.icon]}<span>${g.label}</span><i class="chev">${ICONS.chevl}</i></button></div>`;
    const open = openSet[g.key] !== undefined ? openSet[g.key] : has;
    return `<div class="grp ${open ? 'open' : ''}" data-k="${g.key}"><button type="button" title="${g.label}" class="grphead ${g.cls}">${ICONS[g.icon]}<span>${g.label}</span><i class="chev">${ICONS.chev}</i></button><div class="grpitems">${items.map(link).join('')}</div></div>`;
  }).join('');
  const exp = byName('expenses');
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
  const roleName = state.roles[state.user.role] || state.user.role;
  const headInfo = `<span class="pill role">${ICONS.shield}${esc(roleName)}</span><span class="pill sync" id="syncpill"></span><span class="pill date">${today}</span>`;
  const posBar = `<div class="posbar no-print"><div class="pbrand"><span class="logo"><img src="icon.png" alt=""></span><b>${esc(state.settings.store_name)}</b></div>
      <div class="pclock" id="pclock"></div>
      <div class="pbtns"><span class="pill sync" id="syncpill"></span><a class="pbtn" id="phold">${ICONS.pause || ''}<span>معلّقة</span> <b id="ph-n">0</b></a><a class="pbtn" id="custdisp">${ICONS.cart}<span>شاشة العميل</span></a><a class="pbtn" href="#/invoices">${ICONS.receipt}<span>الفواتير</span></a><a class="pbtn" href="#/dashboard">${ICONS.home}<span>الرئيسية</span></a><a class="pbtn out" id="logout2">${ICONS.out}<span>خروج</span></a></div></div>`;
  root.innerHTML = `
    <div class="topbar no-print"><button id="menu">☰</button><b>${esc(state.settings.store_name)}</b></div>
    ${isPos ? posBar : ''}
    <div id="app" class="${isPos ? 'posapp' : ''}">
      ${isPos ? '' : `<aside id="side">
        <div class="brand"><span class="logo"><img src="icon.png" alt=""></span><div><b>${esc(state.settings.store_name)}</b><small>حِسبة .. لحساباتك تنمو</small></div><button type="button" id="collapse" class="collapse" title="تصغير / توسيع القائمة">☰</button></div>
        ${branchHtml ? `<div class="branchbox">${branchHtml}</div>` : `<div class="branchbox"><div class="branchname">${esc(state.branch?.name || '')}</div></div>`}
        <nav>
          <div class="quicknav">${byName('dashboard') ? `<a href="#/dashboard" class="qhome ${route[0] === 'dashboard' ? 'active' : ''}">${ICONS.home}<span>الرئيسية</span></a>` : ''}${byName('pos') ? `<a href="#/pos" class="qpos">${ICONS.cart}<span>POS</span></a>` : ''}</div>
          ${grpHtml}
        </nav>
        <div class="pinned">${exp ? `<a href="#/expenses" class="pin ${route[0] === 'expenses' ? 'active' : ''}">${ICONS.money}<span>المصاريف والإيرادات الأخرى</span></a>` : ''}</div>
        <div class="usercard"><span class="avatar">${esc((state.user.name || '?').slice(0, 1))}</span><div><b>${esc(state.user.name)}</b><small>${esc(roleName)}</small></div><button type="button" id="logout" title="خروج">${ICONS.out}</button></div>
      </aside>${flyHtml}<div id="flyback" hidden></div>`}
      <main id="main"><div id="offbar" class="offbar hidden"></div><div id="subbar" class="subbar hidden"></div>${isPos ? '' : `<div class="pagehead no-print"><h1>${({ categories: 'فئات الأصناف', stkin: 'سند إدخال مخزني', stkout: 'سند إخراج مخزني', stkadj: 'تسوية جرد مخزني' })[route[0]] || route[1]}</h1><div class="headinfo">${headInfo}</div></div>`}<div id="page">جارٍ التحميل...</div></main>
    </div>`;
  if (isPos) {
    const tick = () => { const e = $('#pclock'); if (e) e.textContent = new Date().toLocaleTimeString('en-GB'); };
    tick(); window._posClock = setInterval(tick, 1000);
    if ($('#custdisp')) $('#custdisp').onclick = () => window.open('display.html', 'hisba-display', 'width=1000,height=640');
    $('#logout2').onclick = async () => { try { await api('/logout', 'POST'); } catch { } logoutLocal(); };
  }
  document.body.classList.toggle('side-mini', !!lsGet('side_mini', false));
  const closeFly = () => { root.querySelectorAll('.flyout').forEach(f => f.hidden = true); const fb = $('#flyback'); if (fb) fb.hidden = true; root.querySelectorAll('.grphead.flyopen').forEach(x => x.classList.remove('flyopen')); };
  const openFly = (key, btn) => {
    const f = root.querySelector(`.flyout[data-fly="${key}"]`); if (!f) return;
    const was = !f.hidden; closeFly(); if (was) return;
    f.hidden = false; $('#flyback').hidden = false; btn.classList.add('flyopen');
  };
  root.querySelectorAll('.grphead[type=button]').forEach(b => b.onclick = () => {
    const g = b.parentElement;
    if (g.classList.contains('fly') || document.body.classList.contains('side-mini')) return openFly(g.dataset.k, b);
    const o = lsGet('nav_open', {}); g.classList.toggle('open'); o[g.dataset.k] = g.classList.contains('open'); lsSet('nav_open', o);
  });
  if ($('#flyback')) $('#flyback').onclick = closeFly;
  root.querySelectorAll('.flyout').forEach(f => f.onclick = e => { if (e.target.closest('a[href]')) { closeFly(); $('#side')?.classList.remove('open'); } });
  if (!window._flyEsc) { window._flyEsc = true; document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.flyout').forEach(f => f.hidden = true), document.querySelectorAll('#flyback').forEach(f => f.hidden = true); }); }
  if ($('#collapse')) $('#collapse').onclick = () => { const m = !document.body.classList.contains('side-mini'); document.body.classList.toggle('side-mini', m); lsSet('side_mini', m); closeFly(); };
  $('#menu').onclick = () => $('#side')?.classList.toggle('open');
  if ($('#side')) $('#side').onclick = e => { if (e.target.closest('a[href]')) $('#side').classList.remove('open'); };
  if ($('#logout')) $('#logout').onclick = async () => { try { await api('/logout', 'POST'); } catch { } logoutLocal(); };
  const bs = $('#branchSel');
  if (bs) bs.onchange = () => { state.branch = state.branches.find(b => b.id === Number(bs.value)); lsSet('branch', state.branch.id); lastRoute = null; render(); };
  updateBanner(); refreshCloud();
  try { await pages[route[0]]($('#page')); }
  catch (e) { $('#page').innerHTML = `<p style="color:#dc2626">${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', render);
window.addEventListener('hashchange', () => setTimeout(refreshCloud, 300));


function renderLogin(root) {
  root.innerHTML = `<div class="login"><form id="lf"><img src="icon.png" alt="" style="display:block;width:96px;height:96px;margin:0 auto 6px"><h1>حِسبة</h1><p style="text-align:center;color:#64748b;margin:-8px 0 12px">تسجيل الدخول</p>
    <div class="lmode"><button type="button" class="on" data-m="local">دخول محلي</button><button type="button" data-m="cloud">حساب السحابة</button></div>
    <div class="field"><label id="l1">اسم المستخدم</label><input name="username" autocomplete="username" required autofocus></div>
    <div class="field"><label>كلمة المرور</label><input name="password" type="password" autocomplete="current-password" required></div>
    <button class="btn" style="width:100%">دخول</button></form></div>`;
  let mode = 'local';
  root.querySelectorAll('.lmode button').forEach(b => b.onclick = () => {
    mode = b.dataset.m; root.querySelectorAll('.lmode button').forEach(x => x.classList.toggle('on', x === b));
    const i = $('#lf [name=username]'); i.name = mode === 'cloud' ? 'email' : 'username'; i.type = mode === 'cloud' ? 'email' : 'text'; i.dir = mode === 'cloud' ? 'ltr' : '';
    $('#l1').textContent = mode === 'cloud' ? 'البريد الإلكتروني (حساب Supabase)' : 'اسم المستخدم';
  });
  $('#lf').onsubmit = guard(async e => {
    e.preventDefault();
    const r = await api(mode === 'cloud' ? '/cloud/login' : '/login', 'POST', Object.fromEntries(new FormData(e.target)));
    state.token = r.token; try { localStorage.setItem('token', r.token); } catch { }
    state.user = null; lastRoute = null; render();
  });
}


// ---------- cloud account / subscription status ----------
async function refreshCloud() {
  if (!state.token || !state.user) return;
  const wasOwner = !!(state.cloud && state.cloud.owner);
  try { state.cloud = await api('/cloud/status'); } catch { return; }
  if (wasOwner !== !!state.cloud.owner) return render();
  updateBanner();
  const el = $('#subbar'); if (!el) return;
  const c = state.cloud;
  let msg = '', cls = 'subbar';
  if (c.linked && c.enforce && c.readonly) { msg = 'انتهى الاشتراك — البرنامج في وضع المعاينة والتصدير فقط (البيع والإضافة والتعديل مقفلة). جدّد الاشتراك ثم افتح الإعدادات > السحابة > «تحقق من الاشتراك».'; cls += ' lock'; }
  else if (c.linked && c.plan === 'trial' && c.end) { const d = Math.ceil((new Date(c.end) - Date.now()) / 864e5); if (d >= 0 && d <= 30) msg = `نسخة تجريبية • باقي ${d} يوم`; }
  el.className = cls + (msg ? '' : ' hidden'); el.textContent = msg;
}
setInterval(refreshCloud, 30000);

// ---------- offline mode: queue of sales waiting for the server ----------
const getQueue = () => lsGet('pending_sales', []);
const setQueue = q => lsSet('pending_sales', q);
let syncing = false;
function setOffline(v) {
  if (state.offline === v) return;
  state.offline = v; updateBanner();
  if (!v) syncPending();
}
function updateBanner() {
  const q0 = getQueue(), pill = $('#syncpill');
  if (pill) {
    pill.className = 'pill sync ' + (state.offline ? 'off' : q0.length ? 'wait' : 'on');
    const cl = state.cloud, cp = cl && cl.linked ? cl.pending || 0 : 0;
    pill.className = 'pill sync ' + (state.offline ? 'off' : (q0.length || cp) ? 'wait' : 'on');
    pill.innerHTML = `<i class="dot"></i>` + (state.offline ? (cl && cl.linked ? `أوفلاين • ${cp + q0.length} بانتظار المزامنة` : 'غير متصل') : (q0.length + cp) ? `${q0.length + cp} بانتظار المزامنة` : 'متصل • تمت المزامنة');
  }
  const el = $('#offbar'); if (!el) return;
  const q = getQueue(), failed = q.filter(s => s.error).length;
  if (!state.offline && !q.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.className = 'offbar' + (state.offline ? ' off' : failed ? ' bad' : '');
  el.innerHTML = (state.offline ? '⚠ لا يوجد اتصال بالخادم — تُحفظ المبيعات على هذا الجهاز وتُرسل تلقائياً عند عودة الاتصال. ' : '')
    + (q.length ? `<b>${q.length}</b> فاتورة بانتظار المزامنة${failed ? ` (منها ${failed} فشلت)` : ''} ` : '')
    + (q.length ? '<button class="btn sm sec" id="showq">عرض</button>' : '');
  const b = $('#showq'); if (b) b.onclick = showPending;
}
async function syncPending() {
  if (syncing || !state.token) return;
  const q = getQueue().filter(s => !s.error);
  if (!q.length) return;
  syncing = true; let done = 0;
  try {
    for (const s of q) {
      try {
        await api('/sales', 'POST', s.payload);
        setQueue(getQueue().filter(x => x.payload.client_uid !== s.payload.client_uid)); done++;
      } catch (e) {
        if (e.offline) break;
        setQueue(getQueue().map(x => x.payload.client_uid === s.payload.client_uid ? { ...x, error: e.message } : x));
      }
    }
  } finally { syncing = false; updateBanner(); }
  if (done) toast(`تمت مزامنة ${done} فاتورة مع الخادم`);
}
function showPending() {
  const q = getQueue();
  const bg = modal('فواتير بانتظار المزامنة', q.length ? `<table><thead><tr><th>الوقت</th><th>الإجمالي</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${q.map(s => `<tr><td>${esc(s.payload.created_at)}</td><td>${money(s.preview.total)}</td><td>${s.error ? `<span class="badge red">${esc(s.error)}</span>` : '<span class="badge amber">بالانتظار</span>'}</td>
    <td>${s.error ? `<button type="button" class="btn sm danger" data-del="${esc(s.payload.client_uid)}">حذف</button>` : ''}</td></tr>`).join('')}</tbody></table>
    <p style="color:#64748b;font-size:13px">الفواتير الفاشلة رفضها الخادم (مثلاً عميل محذوف). راجعها يدوياً ثم احذفها.</p>` : '<p>لا توجد فواتير معلّقة</p>', null, '', { wide: true });
  bg.onclick = e => {
    const d = e.target.dataset.del;
    if (d) { setQueue(getQueue().filter(x => x.payload.client_uid !== d)); updateBanner(); bg.close(); showPending(); }
  };
  const form = $('form', bg), act = $('.actions', bg);
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'مزامنة الآن';
  b.onclick = async () => { setQueue(getQueue().map(s => ({ ...s, error: null }))); await syncPending(); bg.close(); updateBanner(); };
  if (q.length) act.prepend(b);
}
window.addEventListener('online', () => syncPending());
window.addEventListener('offline', () => setOffline(true));
setInterval(() => { if (getQueue().some(s => !s.error) && state.token) syncPending(); }, 20000);

// service worker (works on localhost / https) so the app itself can reload without internet
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });

document.title = 'حِسبة';
document.addEventListener('DOMContentLoaded', render);
