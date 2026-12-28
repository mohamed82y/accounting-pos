// ---------- cash: cash book, vouchers, deposits / withdrawals / transfers ----------
const ACCT_NAME = { cash: 'الصندوق (نقداً)', bank: 'البنك / المحفظة' };
const fromDay = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-01`; };
const toDay = () => nowLocal().slice(0, 10);
const bigCard = (cls, n, l, icon) => `<div class="stat ${cls}"><div><div class="num">${n}</div><div class="lbl">${l}</div></div>${ICONS[icon]}</div>`;

pages.cashbook = async function (el) {
  el.innerHTML = `<div id="cards" class="stats"></div>
    <div class="toolbar"><div><label>من</label><input type="date" id="from" value="${fromDay()}"></div>
    <div><label>إلى</label><input type="date" id="to" value="${toDay()}"></div>
    <div><label>الحساب</label><select id="acct"><option value="cash">الصندوق (نقداً)</option><option value="bank">البنك / المحفظة</option><option value="all">الكل</option></select></div>
    <button class="btn" id="go" style="align-self:end">عرض</button><span style="flex:1"></span><button class="btn sec" id="prt" style="align-self:end">طباعة</button></div>
    <div class="panel"><div class="tablewrap" id="bk"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>المرجع</th><th>الطرف</th><th>البيان</th><th>الحساب</th><th>وارد</th><th>صادر</th><th>الرصيد</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const load = guard(async () => {
    const acct = $('#acct').value, d = await api(`/cash/book?from=${$('#from').value}&to=${$('#to').value}&acct=${acct}`);
    $('#cards').innerHTML = bigCard('g-green', money(d.balances.cash), 'رصيد الصندوق الحالي', 'money') + bigCard('g-navy', money(d.balances.bank), 'رصيد البنك / المحفظة', 'branch')
      + bigCard('g-blue', money(d.total_in), 'إجمالي الوارد (الفترة)', 'coin') + bigCard('g-orange', money(d.total_out), 'إجمالي الصادر (الفترة)', 'wallet');
    const op = acct === 'all' ? '' : `<tr><td colspan="8"><b>رصيد سابق (${ACCT_NAME[acct]})</b></td><td><b>${money(d.opening[acct])}</b></td></tr>`;
    $('#tb').innerHTML = (d.rows.length ? d.rows.map(r => `<tr><td>${esc(r.at.slice(0, 16))}</td><td><span class="badge ${r.in > 0 ? 'green' : 'red'}">${esc(r.type)}</span></td><td>${esc(r.ref)}</td><td>${esc(r.party)}</td><td>${esc(r.note)}</td>
      <td>${r.acct === 'cash' ? 'الصندوق' : 'البنك'}</td><td style="color:#15803d">${r.in ? money(r.in) : ''}</td><td style="color:#b91c1c">${r.out ? money(r.out) : ''}</td><td>${acct === 'all' ? '' : money(r.balance)}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="9">لا توجد حركات في هذه الفترة</td></tr>') + op;
  });
  $('#go').onclick = load; $('#acct').onchange = load;
  $('#prt').onclick = () => printHtml(`<h2>دفتر الصندوق</h2><p>من ${$('#from').value} إلى ${$('#to').value}</p>` + $('#bk').innerHTML, 'دفتر الصندوق', 'table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #999;padding:4px 6px;text-align:right}');
  await load();
};

// ----- vouchers -----
const VOUCHERS = {
  rcpt: { kind: 'receipt', title: 'سند قبض', hint: 'استلام مبلغ من عميل وتسجيله في الصندوق أو البنك.', party: 'customer', method: true, color: '#047857', bg: '#ecfdf5', btn: 'تسجيل السند' },
  vpay: { kind: 'payment', title: 'سند صرف', hint: 'دفع مبلغ لمورد من الصندوق أو البنك.', party: 'supplier', method: true, color: '#b45309', bg: '#fffbeb', btn: 'تسجيل السند' },
  dcust: { kind: 'discount_customer', title: 'سند خصم عميل', hint: 'يُعفي العميل من مبلغ متبقٍ في ذمته دون تسجيل أي مبلغ في الصندوق.', party: 'customer', method: false, color: '#6d28d9', bg: '#f5f3ff', btn: 'تسجيل الخصم' },
  dsupp: { kind: 'discount_supplier', title: 'سند خصم مورد', hint: 'يخفّض المستحق للمورد بخصم مكتسب دون أي حركة في الصندوق.', party: 'supplier', method: false, color: '#6d28d9', bg: '#f5f3ff', btn: 'تسجيل الخصم' },
};
function printVoucher(v, label) {
  printHtml(`<div style="font-family:'Cairo',Tahoma,Arial;max-width:420px;margin:auto;padding:10px;border:2px solid #333">
    <h2 style="text-align:center;margin:0 0 6px">${esc(state.settings.store_name)}</h2><h3 style="text-align:center;margin:0 0 12px">${esc(label)} #${v.id}</h3>
    <p>التاريخ: ${esc((v.created_at || nowLocal()).slice(0, 16))}</p><p>${label.includes('مورد') || label === 'سند صرف' ? 'المورد' : 'العميل'}: <b>${esc(v.party)}</b></p>
    <p>المبلغ: <b>${money(v.amount)}</b></p>${v.note ? `<p>البيان: ${esc(v.note)}</p>` : ''}${v.method && v.method !== 'discount' ? `<p>الطريقة: ${v.method === 'bank' ? 'بنك / محفظة' : 'نقداً'}</p>` : ''}
    <p style="margin-top:30px">التوقيع: ____________</p></div>`, label);
}
for (const [route, V] of Object.entries(VOUCHERS)) {
  pages[route] = async function (el) {
    const isCust = V.party === 'customer';
    const loadParties = async () => isCust ? (await api('/customers')).filter(c => c.debt > 0.001).map(c => ({ id: c.id, name: c.name, due: c.debt })) : (await api('/suppliers')).filter(s => s.balance > 0.001).map(s => ({ id: s.id, name: s.name, due: s.balance }));
    let parties = await loadParties();
    el.innerHTML = `<div class="panel" style="max-width:600px;margin:0 auto 22px"><h3 style="background:${V.bg};color:${V.color}">${V.title}</h3><div class="body"><form id="vf">
      <div style="background:${V.bg};color:${V.color};border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:13.5px">${V.hint}</div>
      <div class="field"><label>${isCust ? 'العميل' : 'المورد'} *</label><select name="party_id" id="vp" required><option value="">-- اختر --</option></select></div>
      <div class="field"><label id="vdue" style="color:${V.color}"></label></div>
      <div class="field"><label>المبلغ *</label><input name="amount" id="va" type="number" step="0.01" min="0.01" required></div>
      ${V.method ? `<div class="field"><label>الدفع إلى / من</label><select name="method"><option value="cash">الصندوق (نقداً)</option><option value="bank">البنك / المحفظة</option></select></div>` : ''}
      <div class="field"><label>التاريخ</label><input type="date" name="date" value="${toDay()}"></div>
      <div class="field"><label>البيان / السبب</label><input name="note" placeholder="${V.method ? 'ملاحظة اختيارية' : 'مثال: إعفاء رصيد متبقي'}"></div>
      <button class="btn" style="background:${V.color};width:100%">${V.btn}</button></form></div></div>
      <div class="panel"><h3>آخر السندات</h3><div class="tablewrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>${isCust ? 'العميل' : 'المورد'}</th><th>المبلغ</th><th>البيان</th><th></th></tr></thead><tbody id="vl"></tbody></table></div></div>`;
    let recent = [];
    const fillParties = () => { $('#vp').innerHTML = '<option value="">-- اختر --</option>' + parties.map(p => `<option value="${p.id}">${esc(p.name)} — ${money(p.due)}</option>`).join(''); };
    const loadList = async () => {
      recent = await api('/vouchers?kind=' + V.kind);
      $('#vl').innerHTML = recent.length ? recent.map(r => `<tr><td>${r.id}</td><td>${esc(r.created_at.slice(0, 16))}</td><td>${esc(r.party)}</td><td>${money(r.amount)}</td><td>${esc(r.note)}</td><td><button class="btn sm sec" data-p="${r.id}">طباعة</button></td></tr>`).join('') : '<tr><td class="empty" colspan="6">لا توجد سندات بعد</td></tr>';
    };
    fillParties(); await loadList();
    $('#vp').onchange = () => { const p = parties.find(x => x.id === Number($('#vp').value)); $('#vdue').textContent = p ? `${isCust ? 'الدين الحالي' : 'المستحق للمورد'}: ${money(p.due)}` : ''; if (p) $('#va').value = p.due; };
    $('#vl').onclick = e => { const id = Number(e.target.dataset.p); const r = recent.find(x => x.id === id); if (r) printVoucher(r, V.title); };
    $('#vf').onsubmit = guard(async e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target)); d.kind = V.kind;
      const r = await api('/vouchers', 'POST', d);
      toast(`تم تسجيل ${V.title} — المتبقي ${money(r.remaining)}`);
      e.target.reset(); $('#vdue').textContent = ''; parties = await loadParties(); fillParties(); await loadList();
      printVoucher({ id: r.id, party: r.party, amount: r.amount, note: d.note, method: d.method, created_at: nowLocal() }, V.title);
    });
  };
}

// ----- financial operations -----
pages.cashops = async function (el) {
  el.innerHTML = `<div id="cards" class="stats"></div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:16px">
      <button class="btn danger" data-k="withdraw" style="padding:16px;font-size:16px">سحب ↓</button><button class="btn ok" data-k="deposit" style="padding:16px;font-size:16px">إيداع ↑</button><button class="btn" data-k="transfer" style="padding:16px;font-size:16px">تحويل ⇄</button></div>
    <div class="toolbar"><div><label>من</label><input type="date" id="from" value="${fromDay()}"></div><div><label>إلى</label><input type="date" id="to" value="${toDay()}"></div>
    <div><label>نوع العملية</label><select id="kind"><option value="">الكل</option><option value="deposit">إيداع</option><option value="withdraw">سحب</option><option value="transfer">تحويل</option></select></div>
    <div class="grow"><label>بحث</label><input id="q" class="grow" placeholder="اسم المنفّذ / السبب..."></div><button class="btn" id="go" style="align-self:end">بحث</button></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>نوع العملية</th><th>من</th><th>إلى</th><th>المبلغ</th><th>المنفّذ</th><th>السبب</th><th>المرجع</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const KN = { deposit: 'إيداع', withdraw: 'سحب', transfer: 'تحويل' };
  const load = guard(async () => {
    const d = await api(`/cash/ops?from=${$('#from').value}&to=${$('#to').value}&kind=${$('#kind').value}&q=${encodeURIComponent($('#q').value)}`);
    $('#cards').innerHTML = bigCard('g-green', money(d.balances.cash), 'رصيد الصندوق الحالي', 'money') + bigCard('g-navy', money(d.balances.bank), 'رصيد البنك الحالي', 'branch')
      + bigCard('g-orange', money(d.withdrawals), 'إجمالي السحب (الفترة)', 'wallet') + bigCard('g-purple', money(d.deposits), 'إجمالي الإيداع (الفترة)', 'coin');
    $('#tb').innerHTML = d.rows.length ? d.rows.map(r => `<tr><td>${r.id}</td><td>${esc(r.created_at.slice(0, 16))}</td><td><span class="badge ${r.kind === 'withdraw' ? 'red' : r.kind === 'deposit' ? 'green' : 'amber'}">${KN[r.kind]}</span></td>
      <td>${r.from_acct ? ACCT_NAME[r.from_acct] : '—'}</td><td>${r.to_acct ? ACCT_NAME[r.to_acct] : '—'}</td><td>${money(r.amount)}</td><td>${esc(r.user || '')}</td><td>${esc(r.reason)}</td><td>${esc(r.ref)}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="9">لا توجد عمليات في هذه الفترة</td></tr>';
  });
  const acctSel = (n, label) => `<div class="field"><label>${label}</label><select name="${n}"><option value="cash">${ACCT_NAME.cash}</option><option value="bank">${ACCT_NAME.bank}</option></select></div>`;
  el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    const body = k === 'transfer' ? `<div class="row">${acctSel('from', 'من حساب')}${acctSel('to', 'إلى حساب')}</div>` : acctSel('acct', k === 'deposit' ? 'الإيداع في' : 'السحب من');
    modal(KN[k], `${body}<div class="field"><label>المبلغ</label><input name="amount" type="number" step="0.01" min="0.01" required></div>
      <div class="field"><label>${k === 'transfer' ? 'ملاحظة (اختياري)' : 'السبب *'}</label><input name="reason" ${k === 'transfer' ? '' : 'required'}></div>
      <div class="field"><label>رقم المرجع (اختياري)</label><input name="ref"></div>`,
      async d => { await api('/cash/ops', 'POST', { ...d, kind: k }); toast('تمت العملية'); load(); });
  });
  $('#go').onclick = load;
  await load();
};
