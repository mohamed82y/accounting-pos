'use strict';
// ---------- point of sale ----------
const PosState = { cart: [] }; // survives re-renders (e.g. switching screens) within the session

function parseScaleBarcode(code, products) {
  const pre = String(state.settings.scale_prefix || '20');
  if (!/^\d{13}$/.test(code) || !code.startsWith(pre)) return null;
  const plu = code.slice(pre.length, 7), value = Number(code.slice(7, 12));
  const p = products.find(x => x.plu && (/^\d+$/.test(x.plu) ? Number(x.plu) === Number(plu) : x.plu === plu));
  if (!p) return null;
  const qty = state.settings.scale_mode === 'price' ? Math.round((value / 100 / p.price) * 1000) / 1000 : value / 1000;
  return qty > 0 ? { p, qty } : null;
}

// ---------- receipt design (cashier invoice) ----------
const RECEIPT_CSS = `
.rc{font-family:'Cairo',Tahoma,"Segoe UI",Arial,sans-serif;color:#000;font-size:12px;line-height:1.4;direction:rtl;background:#fff}
.rc-head{text-align:center;margin-bottom:6px}
.rc-brand{display:flex;align-items:center;justify-content:center;gap:8px}
.rc-brand svg{width:34px;height:34px;flex-shrink:0}
.rc-store{font-size:24px;font-weight:700;line-height:1.2}
.rc-sub{font-size:11px;font-weight:600;margin-top:2px}
.rc-pend{text-align:center;font-weight:700;margin-bottom:4px}
.rc-meta{display:grid;grid-template-columns:1fr 1.3fr 1fr;gap:4px;margin:6px 0 4px;text-align:right}
.rc-meta div small{display:block;font-size:11px;font-weight:600}.rc-meta div b{display:block;font-size:13px;font-weight:700}
.rc-meta .mid{text-align:center}.rc-meta .lft{text-align:left}
.rc-name{border:1px solid #000;border-radius:10px;padding:3px 8px;margin-bottom:6px;font-weight:600}
.rc-t,.rc-tot{width:100%;border-collapse:collapse;border:1px solid #000}
.rc-t{margin-bottom:6px}
.rc-t th,.rc-t td,.rc-tot td{border:1px solid #000;padding:2px 4px;font-size:12px}
.rc-t th{background:#e5e5e5;font-weight:700;text-align:center}
.rc-t td{text-align:center}.rc-t td.nm{text-align:right}.rc-t td.nm small{display:block;font-size:10px}
.rc-bot{display:grid;grid-template-columns:1.1fr 1fr;gap:8px;align-items:start}
.rc-tot td:first-child{font-weight:600;width:62%}.rc-tot td:last-child{text-align:left;font-weight:600}
.rc-tot tr.grand td{font-size:14px;font-weight:700;background:#e5e5e5}
.rc-follow{text-align:center}.rc-follow h4{margin:2px 0 4px;font-size:13px}
.rc-follow .plat{font-weight:700;font-size:14px;margin-top:4px}.rc-follow .lnk{font-size:9px;direction:ltr;word-break:break-all}
.rc-qr svg{width:92px;height:92px;display:block;margin:0 auto}
.rc-note{margin-top:6px;font-size:11px;text-align:center}
.rc-lic{margin-top:6px;font-size:10px}
`;
function paperCss() {
  return state.settings.receipt_paper === 'a5'
    ? '@page{size:A5;margin:8mm}body{padding:0!important}.rc{font-size:14px}.rc-t th,.rc-t td,.rc-tot td{font-size:14px}.rc-qr svg{width:120px;height:120px}'
    : '@page{size:80mm auto;margin:3mm}body{padding:0!important}.rc{width:74mm}';
}
document.head.insertAdjacentHTML('beforeend', `<style>${RECEIPT_CSS}.modal .rc{max-width:390px;margin:0 auto;padding:6px}</style>`);
function qrSvg(text) {
  try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); } catch { return ''; }
}
const CART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h3l2.6 12.4a2 2 0 002 1.6h8.2a2 2 0 002-1.5L21.5 7H6"/><circle cx="10" cy="20.5" r="1.4" fill="#000"/><circle cx="18" cy="20.5" r="1.4" fill="#000"/></svg>';
function socialInfo(url) {
  const u = String(url || '').trim(); if (!u) return null;
  const n = u.toLowerCase();
  const plat = /facebook|fb\.com|fb\.me/.test(n) ? 'Facebook' : /wa\.me|whatsapp/.test(n) ? 'WhatsApp' : /instagram/.test(n) ? 'Instagram' : /t\.me|telegram/.test(n) ? 'Telegram' : /tiktok/.test(n) ? 'TikTok' : '';
  return { plat, shown: u.replace(/^https?:\/\/(www\.)?/i, '') };
}
function receiptHtml(s) {
  const [d, t = ''] = String(s.created_at || '').split(' ');
  const date = d ? d.replace(/-/g, '/') : '';
  const tm = (() => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t); if (!m) return t; const h = +m[1]; return `${String(h % 12 || 12).padStart(2, '0')}:${m[2]}:${m[3] || '00'} ${h >= 12 ? 'م' : 'ص'}`; })();
  const f2 = v => (Number(v) || 0).toFixed(2), st = state.settings;
  const total = Number(s.total) || 0, paid = Math.min(Number(s.paid) || 0, total), debt = Math.max(0, Math.round((total - (Number(s.paid) || 0)) * 100) / 100);
  const cash = s.cash_paid != null ? Number(s.cash_paid) : (!s.pay_method || s.pay_method === 'cash' ? paid : 0), bank = Math.max(0, Math.round((paid - cash) * 100) / 100);
  const sub = Number(s.subtotal) || 0, disc = Number(s.discount) || 0, pct = sub > 0 ? disc / sub * 100 : 0, afterDisc = sub - disc;
  const hasCust = s.customer_debt != null, cur = hasCust ? Number(s.customer_debt) : 0, prev = Math.round((cur - debt) * 100) / 100;
  const rows = s.items.map((i, n) => `<tr><td>${n + 1}</td><td class="nm">${esc(i.name)}${i.unit && i.unit !== 'قطعة' ? ` <small>(${esc(i.unit)})</small>` : ''}${i.serials && i.serials.length ? `<small>${esc(i.serials.join('، '))}</small>` : ''}</td>
    <td>${num(i.qty)}</td><td>${f2(i.price)}</td><td>${f2(i.price * i.qty)}</td></tr>`).join('');
  const soc = socialInfo(st.social_url), qr = soc ? qrSvg(st.social_url) : '';
  const line = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td>${v}</td></tr>`;
  return `<div class="rc">
    ${s.id ? '' : '<div class="rc-pend">بانتظار المزامنة مع الخادم</div>'}
    <div class="rc-head"><div class="rc-brand">${CART_SVG}<div class="rc-store">${esc(st.store_name)}</div></div>
      ${st.store_address || st.store_phone ? `<div class="rc-sub">${esc(st.store_address || '')}${st.store_address && st.store_phone ? ' - ' : ''}${st.store_phone ? 'جوال: ' + esc(st.store_phone) : ''}</div>` : ''}</div>
    <div class="rc-meta"><div><small>الرقم</small><b>${s.id || '—'}</b></div><div class="mid"><small>الوقت</small><b>${esc(tm)}</b>${s.cashier ? `<small>كاشير: ${esc(s.cashier)}</small>` : ''}</div><div class="lft"><small>التاريخ</small><b>${esc(date)}</b></div></div>
    <div class="rc-name">الاسم: ${esc(s.customer || 'زبون نقدي')}</div>
    <table class="rc-t"><thead><tr><th style="width:8%">م</th><th>إسم الصنف</th><th style="width:13%">كمية</th><th style="width:15%">السعر</th><th style="width:18%">الاجمالي</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rc-bot">
      <div class="rc-follow">${soc ? `<h4>لمتابعتنا</h4><div class="rc-qr">${qr}</div>${soc.plat ? `<div class="plat">${soc.plat}</div>` : ''}<div class="lnk">${esc(soc.shown)}</div>` : ''}</div>
      <table class="rc-tot">
        ${line('المجموع', f2(sub))}${line('مبلغ الخصم', f2(disc))}${line('نسبة الخصم', pct.toFixed(2))}
        ${Number(s.tax) > 0 ? line('ضريبة', f2(s.tax)) : ''}
        ${line('المبلغ بعد الخصم', f2(afterDisc))}${line('مبلغ الفاتورة الإجمالي', f2(total), 'grand')}
        ${line('نقداً', cash > 0 ? f2(cash) : '')}${line('نقداً مرجع', '')}${line('بنكي', bank > 0 ? f2(bank) : '')}${line('على الحساب', debt > 0 ? f2(debt) : '')}
        ${hasCust ? line('الرصيد السابق', f2(prev)) + line('الرصيد الحالي', f2(cur)) : ''}
      </table></div>
    ${s.pay_ref ? `<div class="rc-note">رقم العملية: ${esc(s.pay_ref)}</div>` : ''}
    <div class="rc-lic">${esc(st.receipt_footer || 'نسخة مرخصة لـ ' + st.store_name)}</div></div>`;
}
function receiptText(s) {
  const debt = Math.round((s.total - s.paid) * 100) / 100;
  return [`*${state.settings.store_name}*`, s.id ? `فاتورة رقم ${s.id}` : 'فاتورة', s.created_at || '', '',
    ...s.items.map(i => `• ${i.name} × ${num(i.qty)} ${i.unit || ''} = ${money(i.price * i.qty)}`), '',
    `الإجمالي: ${money(s.total)}`, `المدفوع: ${money(s.paid)}`, s.pay_method && s.pay_method !== 'cash' ? `طريقة الدفع: ${PAY_METHODS[s.pay_method] || s.pay_method}` : '', debt > 0.001 ? `المتبقي: ${money(debt)}` : '', '', state.settings.receipt_footer || ''].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
function showReceipt(s) {
  const bg = modal(s.id ? 'فاتورة #' + s.id : 'فاتورة (محفوظة على الجهاز)', `<div id="receipt">${receiptHtml(s)}</div>
    <div class="field no-print" style="margin-top:12px"><label>رقم واتساب للعميل</label><input id="waphone" value="${esc(s.customer_phone || '')}" placeholder="مثال 0599123456"></div>
    <div style="display:flex;gap:8px"><button type="button" class="btn sec" id="pr">طباعة</button><button type="button" class="btn ok" id="wa">إرسال عبر واتساب</button></div>`, null, '', { noFocus: true });
  $('#pr', bg).onclick = () => { printHtml($('#receipt', bg).innerHTML, 'فاتورة', RECEIPT_CSS + paperCss()); track('طباعة فاتورة', String(s.id || 'محلية')); };
  $('#wa', bg).onclick = () => waSend($('#waphone', bg).value, receiptText(s), 'فاتورة ' + (s.id || ''));
}
async function showReceiptById(id) { showReceipt(await api('/sales/' + id)); }
async function printReceiptById(id) { const s = await api('/sales/' + id); printHtml(receiptHtml(s), 'فاتورة', RECEIPT_CSS + paperCss()); }

pages.pos = async function (el) {
  let products, customers, currencies, offlineMode = false;
  try {
    [products, customers, currencies] = await Promise.all([api('/products'), api('/customers'), api('/currencies')]);
    lsSet('pos_cache', { products, customers, currencies, time: nowLocal() });
  } catch (e) {
    if (!e.offline) throw e;
    const c = lsGet('pos_cache', null);
    if (!c) throw new Error('لا يوجد اتصال ولا توجد بيانات محفوظة. افتح نقطة البيع مرة واحدة أثناء الاتصال أولاً.');
    ({ products, customers, currencies } = c); offlineMode = true;
    toast('وضع عدم الاتصال: تعمل البيانات المحفوظة آخر مرة', true);
  }
  const cart = PosState.cart;
  const byId = new Map(products.map(p => [p.id, p]));
  // drop lines whose product disappeared or whose stock changed under us
  for (let i = cart.length - 1; i >= 0; i--) if (!cart[i].custom && !byId.has(cart[i].pid)) cart.splice(i, 1);

  el.innerHTML = `<div class="pos">
    <div><div class="modes"><button type="button" class="chip" data-mode="barcode">باركود</button><button type="button" class="chip" data-mode="name">بحث بالاسم</button><button type="button" class="chip" id="shiftbtn"></button><button type="button" class="chip" id="holdlist">معلّقة (<span id="holdn">0</span>)</button></div><div class="toolbar"><input class="grow" id="q" autofocus><button class="btn sec" id="quick" type="button">+ منتج سريع</button></div><div class="chips" id="chips"></div><div class="pgrid" id="grid"></div></div>
    <div class="panel"><h3>السلة <span class="badge" id="cartn">0</span><button class="btn sm danger" id="clear" type="button" style="float:left">مسح</button></h3><div class="body">
      <div id="cart"></div>
      <div class="field" style="margin-top:12px"><label>العميل</label>
        <select id="cust"><option value="">زبون نقدي</option>${customers.map(c => `<option value="${c.id}">${esc(c.name)}${c.debt > 0 ? ' (دين ' + money(c.debt) + ')' : ''}</option>`).join('')}</select></div>
      <div class="row" style="grid-template-columns:1fr 1fr 1fr"><div class="field" ${hasPerm('discount') ? '' : 'style="display:none"'}><label>خصم <select id="disctype" style="width:auto;padding:1px 4px;font-size:12px"><option value="amt">${esc(cur())}</option><option value="pct">%</option></select></label><input id="disc" type="number" min="0" step="0.01" value="0"></div>
      <div class="field"><label>نوع التسعير</label><select id="tier"><option value="price">أساسي</option><option value="price_wholesale">جملة</option><option value="price_a">سعر A</option><option value="price_b">سعر B</option></select></div>
      <div class="field"><label>عملة الدفع</label><select id="paycur"><option value="">${esc(cur())}</option>${currencies.map(c => `<option value="${esc(c.code)}">${esc(c.code)} — ${esc(c.name)}</option>`).join('')}</select></div></div>
      <div class="field paywrap"><label>طريقة الدفع</label><div class="paybtns" id="paybtns">${[['cash', 'كاش', 'cash'], ['card', 'فيزا', 'card'], ['mixed', 'كاش + فيزا', 'mixed'], ['transfer', 'تحويل', 'bank_app']].map(([k, v, ic], i) => `<button type="button" class="paybtn pb-${k} ${i ? '' : 'on'}" data-m="${k}"><span class="pi pi-${ic}"></span>${v}</button>`).join('')}</div>
      <div class="field hidden" id="xferrow"><label>نوع التحويل</label><select id="xfer"><option value="bank_app">${PAY_METHODS.bank_app}</option><option value="wallet">${PAY_METHODS.wallet}</option><option value="paypal">${PAY_METHODS.paypal}</option></select></div><select id="paymethod" class="hidden">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div class="row hidden" id="mixrow"><div class="field"><label>كاش</label><input id="mixcash" type="number" min="0" step="0.01"></div><div class="field"><label>فيزا</label><input id="mixcard" type="number" min="0" step="0.01"></div></div>
      <div class="field hidden" id="refrow"><label>رقم الحوالة / رقم العملية (اختياري)</label><input id="payref" maxlength="80"></div>
      <div class="field"><label id="paidlbl">المدفوع (اتركه فارغاً للدفع الكامل)</label><input id="paid" type="number" min="0" step="0.01"></div>
      <div class="totals" id="tot"></div>
      <button class="btn ok" id="pay" style="width:100%;margin-top:10px;padding:12px">حفظ وطباعة</button><div class="row" style="margin-top:8px"><button class="btn sec" id="payonly" type="button">حفظ فقط</button><button class="btn sec" id="hold" type="button">تعليق الفاتورة</button></div>
    </div></div></div>`;

  const allowNeg = () => state.settings.allow_negative_stock === '1';
  let grp = '';
  document.body.dataset.bg = lsGet('pos_bg', 'dark');
  document.body.style.setProperty('--posfont', posFont());
  let mode = lsGet('pos_mode', 'barcode');
  const setMode = m => { mode = m; lsSet('pos_mode', m); document.querySelectorAll('.modes [data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m)); $('#q').placeholder = m === 'barcode' ? 'امسح الباركود أو اكتبه واضغط Enter' : 'ابحث بالاسم أو الكود...'; drawGrid(); $('#q').focus(); };
  const shiftKey = 'pos_shift_' + (state.user && state.user.id);
  const drawShift = () => {
    const b = $('#shiftbtn'); if (!b || !b.isConnected) return clearInterval(PosState.tm);
    const sh = lsGet(shiftKey, null);
    if (!sh) { b.textContent = 'الوردية: مغلقة'; b.classList.remove('on'); return; }
    const m = Math.floor((Date.now() - sh.start) / 60000); b.classList.add('on'); b.textContent = `الوردية: مفتوحة ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} · ${sh.n} فاتورة`;
  };
  clearInterval(PosState.tm); PosState.tm = setInterval(drawShift, 30000);
  $('#shiftbtn').onclick = () => {
    const sh = lsGet(shiftKey, null);
    if (!sh) { lsSet(shiftKey, { start: Date.now(), n: 0, total: 0 }); toast('تم فتح الوردية'); }
    else confirmBox(`إغلاق الوردية؟ عدد الفواتير ${sh.n} بإجمالي ${money(sh.total)}`, () => { lsSet(shiftKey, null); drawShift(); toast('تم إغلاق الوردية'); });
    drawShift();
  };
  const bumpShift = t => { const sh = lsGet(shiftKey, null); if (sh) { sh.n++; sh.total = Math.round((sh.total + t) * 100) / 100; lsSet(shiftKey, sh); } };
  const getHold = () => lsGet('pos_hold', []);
  const drawHoldN = () => { $('#holdn').textContent = getHold().length; const h = $('#ph-n'); if (h) h.textContent = getHold().length; };
  { const ph = $('#phold'); if (ph) ph.onclick = () => $('#holdlist').click(); }
  const usedBase = (pid, except) => cart.reduce((a, l) => a + (l.pid === pid && l !== except ? l.qty * l.factor : 0), 0);
  let tier = 'price';
  const tierPrice = p => (tier !== 'price' && Number(p[tier]) > 0) ? Number(p[tier]) : p.price;
  const unitsOf = p => [{ name: p.base_unit, factor: 1, price: tierPrice(p) }, ...p.units];
  const drawGrid = () => {
    const q = mode === 'name' ? $('#q').value.trim().toLowerCase() : '';
    const groups = [...new Set(products.map(p => p.category).filter(Boolean))].sort();
    if (grp && !groups.includes(grp)) grp = '';
    $('#chips').innerHTML = groups.length ? [''].concat(groups).map(g => `<button class="chip ${g === grp ? 'on' : ''}" data-g="${esc(g)}">${g ? esc(g) : 'الكل'}</button>`).join('') : '';
    const f = products.filter(p => (!grp || p.category === grp) && (!q || p.name.toLowerCase().includes(q) || (p.barcode || '').toLowerCase() === q || (p.category || '').toLowerCase().includes(q)));
    $('#grid').innerHTML = f.length ? f.map(p => `<div class="pcard ${p.qty <= 0 && !allowNeg() ? 'out' : ''}" data-id="${p.id}"><div class="pimg">${esc((p.name || '?').trim().slice(0, 1))}</div><b>${esc(p.name)}</b><span class="pr">${money(p.price)}</span>
      <small>المتوفر: ${num(p.qty)} ${esc(p.base_unit)}${p.track_serial ? ' · سيريال' : ''}${p.units.length ? ' · ' + p.units.length + ' وحدات' : ''}</small></div>`).join('')
      : '<p style="color:#64748b">لا توجد نتائج</p>';
  };
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hisba-display') : null;
  const pushDisplay = d => { try { bc && bc.postMessage({ store: state.settings.store_name, cur: state.settings.currency, ...d }); } catch { } };
  const calc = () => {
    const sub = cart.reduce((a, l) => a + l.price * l.qty, 0);
    const dv = Math.max(Number($('#disc').value) || 0, 0), disc = Math.round(Math.min($('#disctype').value === 'pct' ? sub * Math.min(dv, 100) / 100 : dv, sub) * 100) / 100;
    const tax = state.settings.tax_enabled === '1' ? Math.round((sub - disc) * Number(state.settings.tax_rate || 0)) / 100 : 0;
    const total = Math.round((sub - disc + Math.round(tax * 100) / 100) * 100) / 100;
    const code = $('#paycur').value, rate = code ? currencies.find(c => c.code === code).rate : 1;
    const raw = $('#paid').value;
    let paid, payForeign = null, change = 0;
    if (code) {
      const full = Math.ceil((total / rate) * 100) / 100;
      payForeign = raw === '' ? full : Math.max(Number(raw) || 0, 0);
      paid = Math.min(total, payForeign * rate); if (total - paid <= 0.05) paid = total;
      $('#paidlbl').textContent = `المبلغ المقبوض بعملة ${code} (الكامل ≈ ${full.toFixed(2)})`;
    } else {
      const rcv = raw === '' ? total : Math.max(Number(raw) || 0, 0); paid = Math.min(rcv, total); change = $('#paymethod').value === 'cash' ? Math.max(rcv - total, 0) : 0;
      $('#paidlbl').textContent = $('#paymethod').value === 'cash' ? 'المبلغ المستلم (اتركه فارغاً للدفع الكامل)' : 'المدفوع (اتركه فارغاً للدفع الكامل)';
    }
    paid = Math.round(paid * 100) / 100;
    const debt = Math.round((total - paid) * 100) / 100;
    $('#tot').innerHTML = `<div><span>المجموع</span><b>${money(sub)}</b></div><div><span>الخصم</span><b>${money(disc)}</b></div>
      ${tax > 0 ? `<div><span>ضريبة (${num(state.settings.tax_rate)}%)</span><b>${money(Math.round(tax * 100) / 100)}</b></div>` : ''}
      <div class="grand"><span>الإجمالي</span><b>${money(total)}</b></div>
      ${currencies.length && total > 0 ? `<div class="conv">${currencies.map(c => `${(total / c.rate).toFixed(2)} ${esc(c.symbol || c.code)}`).join(' &nbsp;|&nbsp; ')}</div>` : ''}
      ${debt > 0.001 ? `<div style="color:#dc2626"><span>دين</span><b>${money(debt)}</b></div>` : ''}${change > 0.001 ? `<div style="color:#16a34a;font-size:17px"><span>الباقي للعميل</span><b>${money(change)}</b></div>` : ''}`;
    $('#cartn').textContent = cart.length;
    pushDisplay({ lines: cart.map(l => ({ name: l.name, qty: l.qty, price: l.price })), sub, disc, tax, total });
    return { sub, disc, tax, total, paid, debt, code, payForeign };
  };
  const drawCart = () => {
    $('#cart').innerHTML = cart.length ? cart.map((l, i) => {
      const p = l.custom ? null : byId.get(l.pid);
      return `<div class="cart-line"><div class="nm"><b>${esc(l.name)}</b><br>
        ${p && p.units.length ? `<select data-u="${i}" class="unitsel">${unitsOf(p).map(u => `<option value="${esc(u.name)}" ${u.name === l.unit ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : `<small>${esc(l.unit)}</small>`}
        <small> ${money(l.price)}</small>${l.track ? `<br><button type="button" class="btn sm sec" data-ser="${i}">سيريال (${l.serials.length})</button>` : ''}</div>
        <input type="number" min="0.001" step="any" value="${l.qty}" data-q="${i}" ${l.track ? 'readonly' : ''}><b style="min-width:70px;text-align:left">${money(l.price * l.qty)}</b>
        <button class="btn sm danger" data-r="${i}">×</button></div>`;
    }).join('') : '<div class="emptycart">' + ICONS.cart + '<span>أضف أصنافاً من القائمة</span></div>';
    calc();
  };
  const addProduct = (p, unitName, qty = 1) => {
    if (p.track_serial && (offlineMode || state.offline)) return toast('المنتجات ذات السيريال لا تُباع بدون اتصال', true);
    const u = unitsOf(p).find(x => x.name === (unitName || p.base_unit)) || unitsOf(p)[0];
    if (!allowNeg() && usedBase(p.id) + qty * u.factor > p.qty + 1e-9) return toast(`الكمية غير كافية (المتوفر ${num(p.qty)} ${p.base_unit})`, true);
    let l = p.track_serial ? null : cart.find(x => x.pid === p.id && x.unit === u.name);
    if (l) l.qty = Math.round((l.qty + qty) * 1000) / 1000;
    else {
      l = { pid: p.id, name: p.name, unit: u.name, factor: u.factor, price: u.price, qty: p.track_serial ? 0 : qty, track: !!p.track_serial, serials: [] };
      cart.push(l);
    }
    drawCart();
    if (p.track_serial) pickSerials(cart.indexOf(l));
  };
  async function pickSerials(i) {
    const l = cart[i], p = byId.get(l.pid);
    let list;
    try { list = await api(`/products/${l.pid}/serials`); } catch (e) { toast(e.message, true); return; }
    const taken = new Set(cart.filter(x => x !== l && x.pid === l.pid).flatMap(x => x.serials));
    list = list.filter(s => !taken.has(s.serial));
    const bg = modal('اختيار السيريال: ' + p.name, `<input id="serq" placeholder="ابحث أو امسح السيريال ثم Enter" style="margin-bottom:8px">
      <div class="serlist">${list.map(s => `<label class="serrow"><input type="checkbox" name="ser" value="${esc(s.serial)}" ${l.serials.includes(s.serial) ? 'checked' : ''}> ${esc(s.serial)}</label>`).join('') || '<p>لا توجد أرقام متوفرة في هذا الفرع</p>'}</div>
      <p id="sercount" style="color:#64748b"></p>`, async (d, b) => {
      l.serials = [...b.querySelectorAll('input[name=ser]:checked')].map(x => x.value);
      l.qty = l.serials.length;
      if (!l.qty) cart.splice(cart.indexOf(l), 1);
      drawCart();
    }, 'تأكيد');
    const upd = () => { $('#sercount', bg).textContent = `المحدد: ${bg.querySelectorAll('input[name=ser]:checked').length}`; };
    bg.addEventListener('change', upd); upd();
    const sq = $('#serq', bg);
    sq.oninput = () => { const v = sq.value.trim().toLowerCase(); bg.querySelectorAll('.serrow').forEach(r => r.style.display = !v || r.textContent.toLowerCase().includes(v) ? '' : 'none'); };
    sq.onkeydown = e => {
      if (e.key !== 'Enter') return; e.preventDefault();
      const hit = [...bg.querySelectorAll('input[name=ser]')].find(x => x.value.toLowerCase() === sq.value.trim().toLowerCase());
      if (hit) { hit.checked = true; sq.value = ''; sq.oninput(); upd(); } else toast('السيريال غير متوفر في هذا الفرع', true);
    };
  }

  $('#grid').onclick = e => { const c = e.target.closest('.pcard'); if (c) addProduct(byId.get(Number(c.dataset.id))); };
  const XF = ['bank_app', 'wallet', 'paypal'];
  const setPM = v => {
    const g = XF.includes(v) ? 'transfer' : v; if (g === 'transfer') { if (!XF.includes(v)) v = $('#xfer').value; $('#xfer').value = v; }
    $('#paymethod').value = v; document.querySelectorAll('#paybtns .paybtn').forEach(b => b.classList.toggle('on', b.dataset.m === g));
    $('#xferrow').classList.toggle('hidden', g !== 'transfer');
    $('#mixrow').classList.toggle('hidden', v !== 'mixed'); $('#refrow').classList.toggle('hidden', v === 'cash');
    $('#paid').closest('.field').classList.toggle('hidden', v === 'mixed'); if (v === 'mixed') syncMix(); else if (!$('#paid').value) calc();
  };
  $('#xfer').onchange = () => setPM($('#xfer').value);
  const syncMix = () => { const c = Number($('#mixcash').value) || 0, d = Number($('#mixcard').value) || 0; $('#paid').value = c + d > 0 ? String(Math.round((c + d) * 100) / 100) : ''; calc(); };
  $('#mixcash').oninput = $('#mixcard').oninput = syncMix;
  document.querySelector('.modes').onclick = e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); };
  $('#hold').onclick = () => {
    if (!cart.length) return toast('السلة فارغة', true);
    const h = getHold(); h.push({ id: Date.now(), time: nowLocal(), cart: JSON.parse(JSON.stringify(cart)), cust: $('#cust').value, disc: $('#disc').value, dt: $('#disctype').value });
    lsSet('pos_hold', h); cart.length = 0; $('#disc').value = '0'; $('#cust').value = ''; drawCart(); drawHoldN(); toast('تم تعليق الفاتورة');
  };
  $('#holdlist').onclick = () => {
    const h = getHold(); if (!h.length) return toast('لا توجد فواتير معلّقة');
    const bg = modal('الفواتير المعلّقة', `<table><thead><tr><th>الوقت</th><th>الأصناف</th><th>الإجمالي</th><th></th></tr></thead><tbody>${h.map(x => `<tr><td>${esc(x.time)}</td><td>${x.cart.length}</td><td>${money(x.cart.reduce((a, l) => a + l.price * l.qty, 0))}</td><td style="white-space:nowrap"><button class="btn sm" data-r="${x.id}" type="button">استرجاع</button> <button class="btn sm danger" data-del="${x.id}" type="button">حذف</button></td></tr>`).join('')}</tbody></table>`, null, 'إغلاق');
    bg.onclick = e => {
      const r = e.target.dataset.r, d = e.target.dataset.del, list = getHold();
      if (r) {
        if (cart.length) return toast('أفرغ السلة أو علّقها أولاً', true);
        const x = list.find(i => String(i.id) === r); if (!x) return;
        x.cart = x.cart.filter(l => l.custom || byId.has(l.pid)); cart.push(...x.cart);
        $('#cust').value = x.cust || ''; $('#disc').value = x.disc || '0'; $('#disctype').value = x.dt || 'amt';
        lsSet('pos_hold', list.filter(i => i !== x)); bg.remove(); drawCart(); drawHoldN();
      } else if (d) { lsSet('pos_hold', list.filter(i => String(i.id) !== d)); bg.remove(); drawHoldN(); toast('تم الحذف'); }
    };
  };
  $('#paybtns').onclick = e => { const b = e.target.closest('[data-m]'); if (b) setPM(b.dataset.m); };
  $('#quick').onclick = () => modal('منتج سريع (بدون تعريف مسبق)',
    '<div class="field"><label>الاسم</label><input name="name" required></div><div class="row"><div class="field"><label>السعر</label><input name="price" type="number" step="0.01" min="0" required></div><div class="field"><label>الكمية</label><input name="qty" type="number" step="any" min="0.001" value="1" required></div></div><div class="field"><label>التكلفة (اختياري، لحساب الربح)</label><input name="cost" type="number" step="0.01" min="0" value="0"></div>',
    d => { cart.push({ custom: true, pid: null, name: d.name.trim(), unit: '', factor: 1, price: Number(d.price), cost: Number(d.cost) || 0, qty: Number(d.qty), track: false, serials: [] }); drawCart(); }, 'إضافة للسلة');
  $('#q').oninput = drawGrid;
  $('#chips').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { grp = b.dataset.g; drawGrid(); } };
  $('#q').onkeydown = e => {
    if (e.key !== 'Enter') return;
    const v = $('#q').value.trim(); if (!v) return;
    const sc = parseScaleBarcode(v, products);
    if (sc) addProduct(sc.p, sc.p.base_unit, sc.qty);
    else {
      let hit = null;
      for (const p of products) {
        if (p.barcode && p.barcode === v) { hit = [p, p.base_unit]; break; }
        const u = p.units.find(x => x.barcode && x.barcode === v); if (u) { hit = [p, u.name]; break; }
      }
      if (!hit) { if (mode === 'name') return; return toast('لا يوجد منتج بهذا الباركود', true); }
      addProduct(hit[0], hit[1]);
    }
    $('#q').value = ''; drawGrid();
  };
  $('#cart').onchange = e => {
    const t = e.target.dataset;
    if (t.u != null) {
      const l = cart[t.u], p = byId.get(l.pid), u = unitsOf(p).find(x => x.name === e.target.value);
      if (!allowNeg() && usedBase(p.id, l) + l.qty * u.factor > p.qty + 1e-9) { toast('الكمية غير كافية بهذه الوحدة', true); return drawCart(); }
      l.unit = u.name; l.factor = u.factor; l.price = u.price; drawCart();
    }
    if (t.q != null) {
      const l = cart[t.q], p = byId.get(l.pid), v = Number(e.target.value);
      if (!(v > 0)) return drawCart();
      if (l.custom) { l.qty = v; return drawCart(); }
      if (!allowNeg() && usedBase(p.id, l) + v * l.factor > p.qty + 1e-9) { toast('الكمية غير كافية', true); return drawCart(); }
      l.qty = v; drawCart();
    }
  };
  $('#cart').onclick = e => {
    const t = e.target.dataset;
    if (t.r != null) { cart.splice(t.r, 1); drawCart(); }
    if (t.ser != null) pickSerials(Number(t.ser));
  };
  for (const id of ['#disc', '#paid']) $(id).oninput = calc;
  $('#disctype').onchange = calc;
  $('#tier').onchange = e => { tier = e.target.value; for (const l of cart) { const p = l.custom ? null : byId.get(l.pid); if (p && l.unit === p.base_unit) l.price = tierPrice(p); } drawCart(); };
  $('#clear').onclick = () => { if (!cart.length) return; cart.length = 0; $('#disc').value = '0'; drawCart(); };
  $('#paycur').onchange = () => { $('#paid').value = ''; calc(); };

  let noPrint = false;
  $('#payonly').onclick = () => { noPrint = true; $('#pay').click(); };
  $('#pay').onclick = guard(async () => {
    const np = noPrint; noPrint = false;
    if (!cart.length) throw new Error('السلة فارغة');
    const t = calc(), custId = $('#cust').value || null;
    if (t.debt > 0.001 && !custId) throw new Error('البيع بالدين يتطلب اختيار عميل');
    for (const l of cart) if (l.track && l.serials.length !== l.qty) throw new Error(`اختر السيريال للمنتج ${l.name}`);
    const payload = {
      client_uid: uid(), pay_method: $('#paymethod').value, pay_ref: $('#payref').value.trim(), cash_part: Number($('#mixcash').value) || 0, customer_id: custId, discount: t.disc,
      items: cart.map(l => l.custom ? { custom: true, name: l.name, qty: l.qty, price: l.price, cost: l.cost } : ({ product_id: l.pid, qty: l.qty, unit: l.unit, price: l.price, ...(l.track ? { serials: l.serials } : {}) })),
      ...(t.code ? { pay_currency: t.code, pay_amount: t.payForeign } : { paid: t.paid }),
    };
    const custName = custId ? customers.find(c => c.id === Number(custId))?.name : 'زبون نقدي';
    const custPhone = custId ? customers.find(c => c.id === Number(custId))?.phone : '';
    const preview = {
      id: null, created_at: nowLocal(), cashier: state.user.name, customer: custName, customer_phone: custPhone, subtotal: t.sub, discount: t.disc, tax: Math.round(t.tax * 100) / 100, total: t.total, paid: t.paid,
      pay_method: $('#paymethod').value, pay_ref: $('#payref').value.trim(), pay_currency: t.code, pay_foreign: t.payForeign || 0, items: cart.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, price: l.price })),
    };
    const queueIt = () => {
      if (cart.some(l => l.track)) throw new Error('لا يمكن إتمام بيع منتج ذي سيريال بدون اتصال');
      setQueue([...getQueue(), { payload: { ...payload, offline: true, created_at: nowLocal() }, preview }]);
      for (const l of cart) { const p = byId.get(l.pid); if (p) p.qty = Math.round((p.qty - l.qty * l.factor) * 1000) / 1000; }
      lsSet('pos_cache', { products, customers, currencies, time: nowLocal() });
      cart.length = 0; updateBanner(); toast('تم حفظ الفاتورة على الجهاز وستُرسل عند عودة الاتصال');
      if (!np) showReceipt(preview); drawGrid(); drawCart();
    };
    if (offlineMode || state.offline) return queueIt();
    let r;
    try { r = await api('/sales', 'POST', payload); }
    catch (e) { if (e.offline) return queueIt(); throw e; }
    pushDisplay({ done: true, total: calc().total, lines: [], sub: 0, disc: 0, tax: 0 }); cart.length = 0; setPM('cash'); $('#mixcash').value = $('#mixcard').value = $('#payref').value = ''; $('#paid').value = ''; $('#disc').value = '0'; $('#disctype').value = 'amt';
    bumpShift(t.total); toast('تم البيع بنجاح');
    if (!np) showReceiptById(r.id);
    pages.pos(el); // refresh stock & balances
  });
  drawShift(); setMode(mode); drawHoldN(); drawGrid(); drawCart();
};
