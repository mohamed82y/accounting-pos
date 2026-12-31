'use strict';
const canWide = () => hasPerm('reports');
const branchSel = () => canWide() ? `<div><label>الفرع</label><select id="br"><option value="all">كل الفروع</option>${state.branches.map(b => `<option value="${b.id}" ${b.id === state.branch.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>` : '';
const brParam = () => $('#br') ? `branch=${$('#br').value}` : '';
const monthStart = () => today().slice(0, 8) + '01';
const partyOptions = list => list.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');

// ---------- dashboard ----------
pages.dashboard = async function (el) {
  const d = await api('/dashboard');
  const card = (cls, n, l, icon, sub) => `<div class="stat ${cls}"><div><div class="num">${n}</div><div class="lbl">${l}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${ICONS[icon]}</div>`;
  el.innerHTML = `<div class="dash">
    <div class="stats">
      ${card('g-blue', money(d.sales_today), 'صافي مبيعات اليوم', 'coin', num(d.invoices_today) + ' فاتورة')}
      ${d.cash_balance===undefined?'':card('g-green', money(d.cash_balance), 'رصيد الصندوق', 'wallet', 'وارد اليوم ' + money(d.cash_in_today) + ' - صادر ' + money(d.cash_out_today))}
      ${card('g-orange', money(d.debts_total), 'ذمم العملاء', 'users', 'إجمالي المديونية · ' + num(d.debts_count) + ' عميل')}
      ${d.payables===undefined?'':card('g-purple', money(d.payables), 'ذمم الموردين', 'truck', 'إجمالي المستحق')}
    </div>
    <div class="stats wide2">
      ${d.bank_balance===undefined?'':card('g-navy', money(d.bank_balance), 'رصيد البنك', 'branch', 'فيزا + تحويلات')}
      ${d.stock_value===undefined?'':card('g-cyan', money(d.stock_value), 'قيمة المخزون الحالي', 'box', 'بسعر التكلفة')}
    </div>
    <div class="grid2">
      <div class="panel"><h3>أعلى 10 منتجات بقيمة المبيعات — الشهر الحالي</h3><div class="body">${(() => { const mx = Math.max(1, ...d.month_top.map(x => x.total)); return d.month_top.map(x => `<div class="hbar"><span>${esc(x.name)}</span><div><i style="width:${x.total / mx * 100}%"></i></div><b>${money(x.total)}</b></div>`).join('') || '<p style="color:#64748b">لا توجد مبيعات هذا الشهر</p>'; })()}</div></div>
      <div class="panel"><h3>حجم المبيعات اليومي — الشهر الحالي</h3><div class="body">${(() => { const mx = Math.max(1, ...d.month_daily.map(x => x.total)); return d.month_daily.length ? `<div class="vbars">${d.month_daily.map(x => `<div title="${esc(x.day)}: ${money(x.total)}"><i style="height:${Math.max(3, x.total / mx * 100)}%"></i><small>${esc(x.day.slice(8))}</small></div>`).join('')}</div>` : '<p style="color:#64748b">لا توجد مبيعات هذا الشهر</p>'; })()}</div></div>
    </div>
    </div></div>`;
};

// ---------- invoices & returns ----------
// shared helpers for the sales invoices / sales returns list pages
const PAYL = { cash: ['نقدي', 'green'], credit: ['آجل', 'red'], card: ['فيزا', 'blue'], mixed: ['كاش + فيزا', 'amber'], transfer: ['تحويل', 'purple'] };
const mini = (c, l, v) => `<div class="mstat ${c}"><small>${l}</small><b>${v}</b></div>`;
async function openReturnModal(saleId, done) {
  const st = await api(`/sales/${saleId}/returnable`);
  if (!st.items.some(i => i.returnable > 0)) throw new Error('تم إرجاع كل أصناف هذه الفاتورة');
  modal('إرجاع من فاتورة #' + saleId, `<table><thead><tr><th>الصنف</th><th>السعر</th><th>المتاح</th><th>الإرجاع</th></tr></thead><tbody>
    ${st.items.map(i => `<tr><td>${esc(i.name)} <small>${esc(i.unit || '')}</small></td><td>${money(i.price)}</td><td>${num(i.returnable)}</td>
    <td>${i.sold_serials.length ? i.sold_serials.map(s => `<label class="serrow"><input type="checkbox" data-sn="${i.id}" value="${esc(s)}"> ${esc(s)}</label>`).join('')
      : `<input name="q${i.id}" type="number" min="0" max="${i.returnable}" step="any" value="0" ${i.returnable > 0 ? '' : 'disabled'} style="width:80px">`}</td></tr>`).join('')}</tbody></table>
    <p style="color:#64748b;font-size:13px">إذا كانت الفاتورة آجلة، يُخصم المبلغ من دين العميل أولاً والباقي يُرجع نقداً.</p>`,
    async (d, bg) => {
      const items = st.items.map(i => {
        if (i.sold_serials.length) { const s = [...bg.querySelectorAll(`[data-sn="${i.id}"]:checked`)].map(x => x.value); return { sale_item_id: i.id, qty: s.length, serials: s }; }
        return { sale_item_id: i.id, qty: Number(d['q' + i.id] || 0) };
      }).filter(i => i.qty > 0);
      const res = await api('/returns', 'POST', { sale_id: Number(saleId), items });
      toast(`تم الإرجاع: ${money(res.total)} (من الدين ${money(res.debt_reduction)} / نقداً ${money(res.cash_refund)})`);
      if (done) done();
    }, 'تأكيد الإرجاع', { wide: true });
}
const IC = { eye: ICONS.search || '👁', print: ICONS.receipt || '🖶' };
function listShell(el, title, extraFilters, newBtn, partyLabel = 'العميل') {
  el.innerHTML = `<div class="panel flt no-print"><div class="fltrow">
      <div class="field"><label>بحث</label><input id="q" placeholder="رقم الفاتورة أو العميل"></div>
      <div class="field"><label>من تاريخ</label><input type="date" id="from" value="${monthStart()}"></div>
      <div class="field"><label>إلى تاريخ</label><input type="date" id="to" value="${today()}"></div>
      ${extraFilters}
      <div class="field"><label>${partyLabel}</label><select id="cu"><option value="">الكل</option></select></div>
      ${branchSel().replace('<div>','<div class="field">')}
      <div class="fltbtns"><button class="btn" id="go">بحث</button><button class="btn sec" id="clr" title="مسح الفلاتر">×</button></div>
    </div><div class="fltact"><button class="btn sec" id="prt">طباعة</button><button class="btn ok" id="xl">Excel</button>${newBtn}</div></div>
    <div class="mstats" id="cards"></div>
    <div class="panel"><div class="tablewrap"><table id="tbl"><thead id="th"></thead><tbody id="tb"></tbody></table></div></div>`;
  $('#prt').onclick = () => printHtml(`<h2>${esc(title)}</h2>` + $('#tbl').outerHTML, title, 'table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #999;padding:4px}th{background:#eee}');
  $('#xl').onclick = () => csvOf($('#tbl'), title);
}
pages.invoices = async function (el) {
  const canRet = hasPerm('returns');
  listShell(el, 'فواتير البيع', `<div class="field"><label>طريقة الدفع</label><select id="pm"><option value="">الكل</option>${Object.entries(PAYL).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></div>`,
    hasPerm('invoices') ? '<a class="btn" href="#/newsale">+ فاتورة جديدة</a>' : '');
  $('#th').innerHTML = '<tr><th>رقم الفاتورة</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>نوع الدفع</th><th class="no-print">إجراءات</th></tr>';
  let all = [];
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), pm = $('#pm').value, cu = $('#cu').value;
    const rows = all.filter(s => (!q || String(s.id) === q.replace(/^#/, '') || s.customer.toLowerCase().includes(q)) && (!pm || (s.pay_method || 'cash') === pm) && (!cu || s.customer === cu));
    const tot = rows.reduce((a, s) => a + s.total, 0), paid = rows.reduce((a, s) => a + Math.min(s.paid, s.total), 0), rest = rows.reduce((a, s) => a + Math.max(0, s.total - s.paid), 0);
    $('#cards').innerHTML = mini('b-blue', 'عدد الفواتير', num(rows.length)) + mini('b-green', 'إجمالي المبيعات', money(tot)) + mini('b-amber', 'المحصّل', money(paid)) + mini('b-red', 'المتبقي', money(rest));
    $('#tb').innerHTML = rows.length ? rows.map(s => { const rem = Math.max(0, s.total - s.paid), p = PAYL[s.pay_method || 'cash'] || ['نقدي', 'green']; return `<tr>
      <td><a href="#" class="inv-no" data-v="${s.id}">#${s.id}</a>${s.offline ? ' <span class="badge amber" title="بيع بدون اتصال">أوفلاين</span>' : ''}</td><td>${esc(String(s.created_at).slice(0, 16))}</td><td>${esc(s.customer)}</td>
      <td><b>${money(s.total)}</b></td><td style="color:#16a34a">${money(Math.min(s.paid, s.total))}</td><td style="color:${rem > 0 ? '#dc2626' : 'inherit'}">${money(rem)}</td><td><span class="badge ${p[1]}">${p[0]}</span></td>
      <td class="no-print" style="white-space:nowrap"><button class="btn sm sec ibtn" data-v="${s.id}" title="معاينة">معاينة</button> <button class="btn sm sec ibtn" data-p="${s.id}" title="طباعة">طباعة</button>${canRet ? ` <button class="btn sm danger" data-r="${s.id}" title="عمل مرتجع من الفاتورة">مرتجع</button>` : ''}</td></tr>`; }).join('')
      : '<tr><td class="empty" colspan="8">لا توجد فواتير</td></tr>';
  };
  const load = guard(async () => {
    all = await api(`/sales?from=${$('#from').value}&to=${$('#to').value}&${brParam()}`);
    const keep = $('#cu').value; $('#cu').innerHTML = '<option value="">الكل</option>' + [...new Set(all.map(s => s.customer))].sort().map(n => `<option ${n === keep ? 'selected' : ''}>${esc(n)}</option>`).join(''); draw();
  });
  $('#go').onclick = load; $('#q').oninput = draw; $('#pm').onchange = draw; $('#cu').onchange = draw;
  $('#clr').onclick = () => { $('#q').value = ''; $('#pm').value = ''; $('#cu').value = ''; $('#from').value = monthStart(); $('#to').value = today(); load(); };
  el.onclick = guard(async e => {
    const t = e.target.closest('[data-v],[data-p],[data-r]'); if (!t) return;
    if (t.dataset.v) { e.preventDefault(); showReceiptById(t.dataset.v); }
    if (t.dataset.p) printReceiptById(t.dataset.p);
    if (t.dataset.r) openReturnModal(t.dataset.r, load);
  });
  await load();
};

pages.sreturns = async function (el) {
  listShell(el, 'مرتجعات البيع', '', hasPerm('returns') ? '<button class="btn" id="newret">+ مرتجع جديد</button>' : '');
  $('#q').placeholder = 'رقم المرتجع أو الفاتورة أو العميل';
  $('#th').innerHTML = '<tr><th>رقم المرتجع</th><th>الفاتورة الأصلية</th><th>التاريخ</th><th>العميل</th><th>إجمالي المرتجع</th><th>مُسترد نقداً</th><th>خصم من الدين</th><th>نوع الاسترداد</th><th class="no-print">إجراءات</th></tr>';
  let all = [];
  const kind = r => r.cash_refund > 0 && r.debt_reduction > 0 ? ['مختلط', 'amber'] : r.debt_reduction > 0 ? ['خصم من الدين', 'red'] : ['نقدي', 'green'];
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase().replace(/^#/, ''), cu = $('#cu').value;
    const rows = all.filter(r => (!q || String(r.id) === q || String(r.sale_id) === q || r.customer.toLowerCase().includes(q)) && (!cu || r.customer === cu));
    $('#cards').innerHTML = mini('b-blue', 'عدد المرتجعات', num(rows.length)) + mini('b-green', 'إجمالي المرتجعات', money(rows.reduce((a, r) => a + r.total, 0))) + mini('b-amber', 'مُسترد نقداً', money(rows.reduce((a, r) => a + r.cash_refund, 0))) + mini('b-red', 'خصم من الدين', money(rows.reduce((a, r) => a + r.debt_reduction, 0)));
    $('#tb').innerHTML = rows.length ? rows.map(r => { const k = kind(r); return `<tr><td><a href="#" class="inv-no" data-rv="${r.id}">#${r.id}</a></td><td><a href="#" class="inv-no" data-v="${r.sale_id}">#${r.sale_id}</a></td><td>${esc(String(r.created_at).slice(0, 16))}</td><td>${esc(r.customer)}</td>
      <td><b>${money(r.total)}</b></td><td style="color:#16a34a">${money(r.cash_refund)}</td><td style="color:#dc2626">${money(r.debt_reduction)}</td><td><span class="badge ${k[1]}">${k[0]}</span></td>
      <td class="no-print" style="white-space:nowrap"><button class="btn sm sec" data-rv="${r.id}">معاينة</button> <button class="btn sm sec" data-rp="${r.id}">طباعة</button></td></tr>`; }).join('')
      : '<tr><td class="empty" colspan="9">لا توجد مرتجعات</td></tr>';
  };
  const load = guard(async () => {
    all = await api(`/returns?from=${$('#from').value}&to=${$('#to').value}&${brParam()}`);
    const keep = $('#cu').value; $('#cu').innerHTML = '<option value="">الكل</option>' + [...new Set(all.map(s => s.customer))].sort().map(n => `<option ${n === keep ? 'selected' : ''}>${esc(n)}</option>`).join(''); draw();
  });
  const retHtml = r => `<h3 style="text-align:center;margin:4px 0">مرتجع بيع #${r.id}</h3><p style="margin:2px 0">الفاتورة الأصلية: #${r.sale_id} — العميل: ${esc(r.customer)}</p><p style="margin:2px 0">التاريخ: ${esc(String(r.created_at).slice(0, 16))}</p>
    <table><thead><tr><th>الصنف</th><th>الكمية</th><th>المبلغ</th></tr></thead><tbody>${r.items.map(i => `<tr><td>${esc(i.name)}</td><td>${num(i.qty)}</td><td>${money(i.refund)}</td></tr>`).join('')}</tbody></table>
    <p style="margin:8px 0 0"><b>الإجمالي: ${money(r.total)}</b> — خصم من الدين: ${money(r.debt_reduction)} — نقداً: ${money(r.cash_refund)}</p>`;
  $('#go').onclick = load; $('#q').oninput = draw; $('#cu').onchange = draw;
  $('#clr').onclick = () => { $('#q').value = ''; $('#cu').value = ''; $('#from').value = monthStart(); $('#to').value = today(); load(); };
  if ($('#newret')) $('#newret').onclick = () => modal('مرتجع بيع جديد', `<div class="field"><label>رقم الفاتورة الأصلية</label><input name="sid" type="number" min="1" required autofocus></div><p style="color:#64748b;font-size:13px">اكتب رقم الفاتورة ثم اختر الأصناف والكميات المرتجعة.</p>`,
    async d => { await openReturnModal(Number(d.sid), load); }, 'متابعة');
  el.onclick = guard(async e => {
    const t = e.target.closest('[data-rv],[data-rp],[data-v]'); if (!t) return;
    if (t.dataset.v) { e.preventDefault(); showReceiptById(t.dataset.v); }
    if (t.dataset.rv) { e.preventDefault(); const r = await api('/returns/' + t.dataset.rv); const bg = modal('مرتجع #' + r.id, `<div id="rt">${retHtml(r)}</div><button type="button" class="btn sec" id="rpr" style="margin-top:10px">طباعة</button>`, null, '', { noFocus: true }); $('#rpr', bg).onclick = () => printHtml($('#rt', bg).innerHTML, 'مرتجع'); }
    if (t.dataset.rp) { const r = await api('/returns/' + t.dataset.rp); printHtml(retHtml(r), 'مرتجع'); }
  });
  await load();
};

// ---------- debts ----------
pages.debts = async function (el) {
  const [list, currencies] = await Promise.all([api('/debts'), api('/currencies')]);
  el.innerHTML = `<div class="panel"><div class="tablewrap"><table><thead><tr><th>العميل</th><th>الهاتف</th><th>إجمالي المشتريات الآجلة</th><th>المسدد</th><th>المتبقي</th><th></th></tr></thead><tbody>
    ${list.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${money(c.owed)}</td><td>${money(c.repaid)}</td><td><span class="badge red">${money(c.debt)}</span></td>
    <td style="white-space:nowrap"><button class="btn sm ok" data-p="${c.id}">تسديد دفعة</button> <button class="btn sm sec" data-s="${c.id}">كشف</button> <button class="btn sm sec" data-w="${c.id}">واتساب</button></td></tr>`).join('')
      || '<tr><td class="empty" colspan="6">لا توجد ديون نشطة</td></tr>'}</tbody></table></div></div>`;
  el.onclick = e => {
    const { p, s, w } = e.target.dataset;
    if (s) guard(statement)(s);
    if (w) { const c = list.find(x => x.id == w); waSend(c.phone, debtReminderText(c), 'تذكير دين ' + c.name); }
    if (p) {
      const c = list.find(x => x.id == p);
      const bg = modal('تسديد دفعة - ' + c.name, `<p>الدين الحالي: <b>${money(c.debt)}</b></p>
        <div class="row"><div class="field"><label>العملة</label><select name="currency"><option value="">${esc(cur())}</option>${currencies.map(x => `<option value="${esc(x.code)}">${esc(x.code)}</option>`).join('')}</select></div>
        <div class="field"><label>المبلغ</label><input name="amount" type="number" step="0.01" min="0.01" value="${c.debt}" required></div></div>
        <div class="field"><label>ملاحظة</label><input name="note"></div>`,
        async d => { const r = await api(`/customers/${p}/payments`, 'POST', { amount: d.amount, currency: d.currency, note: d.note }); toast(`تم تسجيل الدفعة (${money(r.paid)})`); render(); });
      $('[name=currency]', bg).onchange = ev => {
        const x = currencies.find(k => k.code === ev.target.value);
        $('[name=amount]', bg).value = x ? Math.ceil((c.debt / x.rate) * 100) / 100 : c.debt;
      };
    }
  };
};

// ---------- expenses ----------
pages.expenses = async function (el) {
  const CATS = { expense: ['إيجار', 'كهرباء', 'ماء', 'رواتب', 'نقل', 'صيانة', 'اتصالات', 'أخرى'], income: ['عمولات', 'إيجار مستلم', 'خدمات', 'بيع خردة', 'مكافآت موردين', 'أخرى'] };
  el.innerHTML = `<div class="toolbar"><div><label>من</label><input type="date" id="from" value="${monthStart()}"></div>
    <div><label>إلى</label><input type="date" id="to" value="${today()}"></div><div><label>النوع</label><select id="kind"><option value="">الكل</option><option value="expense">مصروفات</option><option value="income">إيرادات أخرى</option></select></div>${branchSel()}<button class="btn" id="go" style="align-self:end">عرض</button>
    <span style="flex:1"></span><button class="btn danger" id="addx" style="align-self:end">+ مصروف جديد</button><button class="btn" id="addi" style="align-self:end;background:#15803d">+ إيراد آخر</button></div>
    <div class="mstats" id="cards" style="grid-template-columns:repeat(3,1fr)"></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>النوع</th><th>الفرع</th><th>البيان</th><th>التصنيف</th><th>التاريخ</th><th>المبلغ</th><th></th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const load = guard(async () => {
    const d = await api(`/expenses?from=${$('#from').value}&to=${$('#to').value}&kind=${$('#kind').value}&${brParam()}`);
    $('#cards').innerHTML = mini('b-red', 'إجمالي المصروفات', money(d.total_expenses)) + mini('b-green', 'إجمالي الإيرادات الأخرى', money(d.total_income)) + mini('b-blue', 'الصافي (إيرادات − مصروفات)', money(d.total_income - d.total_expenses));
    $('#tb').innerHTML = d.rows.length ? d.rows.map(r => `<tr><td>${r.id}</td><td><span class="badge ${r.kind === 'income' ? 'green' : 'red'}">${r.kind === 'income' ? 'إيراد آخر' : 'مصروف'}</span></td><td>${esc(r.branch || '')}</td><td>${esc(r.title)}</td><td>${esc(r.category)}</td><td>${esc(r.created_at)}</td><td style="color:${r.kind === 'income' ? '#15803d' : '#dc2626'};font-weight:700">${r.kind === 'income' ? '+' : '−'} ${money(r.amount)}</td>
      <td>${hasPerm('delete') ? `<button class="btn sm danger" data-d="${r.id}">حذف</button>` : ''}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="8">لا توجد سجلات</td></tr>';
  });
  $('#go').onclick = load; $('#kind').onchange = load;
  const addDlg = kind => modal(kind === 'income' ? 'إيراد آخر جديد' : 'مصروف جديد', `<div class="field"><label>البيان</label><input name="title" required></div>
    <div class="row"><div class="field"><label>المبلغ</label><input name="amount" type="number" step="0.01" min="0.01" required></div>
    <div class="field"><label>التصنيف</label><input name="category" list="ecat"><datalist id="ecat">${CATS[kind].map(c => `<option>${c}</option>`).join('')}</datalist></div></div>`,
    async d => { await api('/expenses', 'POST', { ...d, kind }); toast('تمت الإضافة'); load(); });
  $('#addx').onclick = () => addDlg('expense'); $('#addi').onclick = () => addDlg('income');
  $('#tb').onclick = e => { const id = e.target.dataset.d; if (id) confirmBox('حذف هذا السجل؟', async () => { await api('/expenses/' + id, 'DELETE'); toast('تم الحذف'); load(); }); };
  await load();
};

// ---------- suppliers ----------
async function supplierStatement(id) {
  const d = await api(`/suppliers/${id}/statement`);
  modal('كشف حساب: ' + d.supplier.name, `<p>المستحق: <b>${money(d.supplier.balance)}</b></p><h4>فواتير الشراء</h4>
        <table><thead><tr><th>#</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th></tr></thead><tbody>${d.purchases.map(x => `<tr><td>${x.id}</td><td>${esc(x.created_at)}</td><td>${money(x.total)}</td><td>${money(x.paid)}</td></tr>`).join('') || '<tr><td class="empty" colspan="4">لا يوجد</td></tr>'}</tbody></table>
        <h4>الدفعات</h4><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>ملاحظة</th></tr></thead><tbody>${d.payments.map(x => `<tr><td>${esc(x.created_at)}</td><td>${money(x.amount)}</td><td>${esc(x.note)}</td></tr>`).join('') || '<tr><td class="empty" colspan="3">لا يوجد</td></tr>'}</tbody></table>`, null, '', { wide: true, noFocus: true });
}

pages.suppliers = async function (el) {
  el.innerHTML = `<div class="toolbar"><button class="btn" id="add">+ مورد جديد</button></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>الاسم</th><th>الهاتف</th><th>العنوان</th><th>المستحق له</th><th></th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const form = c => `<div class="field"><label>الاسم</label><input name="name" value="${esc(c.name)}" required></div>
    <div class="field"><label>الهاتف</label><input name="phone" value="${esc(c.phone)}"></div><div class="field"><label>العنوان</label><input name="address" value="${esc(c.address)}"></div>`;
  let list = [];
  const load = guard(async () => {
    list = await api('/suppliers');
    $('#tb').innerHTML = list.length ? list.map(c => `<tr><td>${c.id}</td><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${esc(c.address)}</td>
      <td>${c.balance > 0.001 ? `<span class="badge red">${money(c.balance)}</span>` : '<span class="badge green">لا يوجد</span>'}</td>
      <td style="white-space:nowrap">${c.balance > 0.001 ? `<button class="btn sm ok" data-p="${c.id}">تسديد</button> ` : ''}<button class="btn sm sec" data-s="${c.id}">كشف</button>
      <button class="btn sm sec" data-e="${c.id}">تعديل</button>${hasPerm('delete') ? ` <button class="btn sm danger" data-d="${c.id}">حذف</button>` : ''}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="6">لا يوجد موردين</td></tr>';
  });
  $('#add').onclick = () => modal('مورد جديد', form({}), async d => { await api('/suppliers', 'POST', d); toast('تمت الإضافة'); load(); });
  $('#tb').onclick = guard(async e => {
    const { e: ed, d: del, s, p } = e.target.dataset;
    if (ed) { const c = list.find(x => x.id == ed); modal('تعديل مورد', form(c), async d => { await api('/suppliers/' + ed, 'PUT', d); toast('تم الحفظ'); load(); }); }
    if (del) confirmBox('حذف هذا المورد؟', async () => { await api('/suppliers/' + del, 'DELETE'); toast('تم الحذف'); load(); });
    if (s) supplierStatement(s);
    if (p) {
      const c = list.find(x => x.id == p);
      modal('تسديد للمورد - ' + c.name, `<p>المستحق: <b>${money(c.balance)}</b></p><div class="field"><label>المبلغ</label><input name="amount" type="number" step="0.01" min="0.01" max="${c.balance}" value="${c.balance}" required></div>
        <div class="field"><label>ملاحظة</label><input name="note"></div>`, async d => { await api(`/suppliers/${p}/payments`, 'POST', d); toast('تم تسجيل الدفعة'); load(); });
    }
  });
  await load();
};

// ---------- purchases ----------
const purHtml = p => `<h3 style="text-align:center;margin:4px 0">فاتورة شراء #${p.id}</h3><p style="margin:2px 0">المورد: ${esc(p.supplier)} — التاريخ: ${esc(String(p.created_at).slice(0, 16))}</p>
  <table><thead><tr><th>الصنف</th><th>الكمية</th><th>التكلفة</th><th>المجموع</th></tr></thead><tbody>${p.items.map(i => `<tr><td>${esc(i.name)}</td><td>${num(i.qty)} ${esc(i.unit || '')}</td><td>${money(i.cost)}</td><td>${money(i.qty * i.cost)}</td></tr>`).join('')}</tbody></table>
  ${p.serials.length ? `<p><b>السيريال:</b> ${esc(p.serials.map(s => s.serial).join('، '))}</p>` : ''}
  <p style="margin:8px 0 0"><b>الإجمالي: ${money(p.total)}</b> — المدفوع: ${money(p.paid)} — المتبقي: ${money(Math.max(0, p.total - p.paid))}</p>`;
pages.purchases = async function (el) {
  const canRet = hasPerm('preturns');
  listShell(el, 'فواتير الشراء', '', '<a class="btn" href="#/newpurchase">+ فاتورة شراء جديدة</a>', 'المورد');
  $('#q').placeholder = 'رقم الفاتورة أو المورد';
  $('#th').innerHTML = '<tr><th>رقم الفاتورة</th><th>التاريخ</th><th>المورد</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th class="no-print">إجراءات</th></tr>';
  let all = [];
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase().replace(/^#/, ''), cu = $('#cu').value;
    const rows = all.filter(p => (!q || String(p.id) === q || p.supplier.toLowerCase().includes(q)) && (!cu || p.supplier === cu));
    const rest = p => Math.max(0, p.total - p.paid);
    $('#cards').innerHTML = mini('b-blue', 'عدد الفواتير', num(rows.length)) + mini('b-green', 'إجمالي المشتريات', money(rows.reduce((a, p) => a + p.total, 0))) + mini('b-amber', 'المدفوع', money(rows.reduce((a, p) => a + Math.min(p.paid, p.total), 0))) + mini('b-red', 'المتبقي للموردين', money(rows.reduce((a, p) => a + rest(p), 0)));
    $('#tb').innerHTML = rows.length ? rows.map(p => `<tr><td><a href="#" class="inv-no" data-v="${p.id}">#${p.id}</a></td><td>${esc(String(p.created_at).slice(0, 16))}</td><td>${esc(p.supplier)}</td><td><b>${money(p.total)}</b></td>
      <td style="color:#16a34a">${money(Math.min(p.paid, p.total))}</td><td style="color:${rest(p) > 0 ? '#dc2626' : 'inherit'}">${money(rest(p))}</td>
      <td class="no-print" style="white-space:nowrap"><button class="btn sm sec" data-v="${p.id}">معاينة</button> <button class="btn sm sec" data-p="${p.id}">طباعة</button>${canRet ? ` <button class="btn sm danger" data-r="${p.id}" data-s="${p.supplier_id}">مرتجع</button>` : ''}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="7">لا توجد فواتير شراء</td></tr>';
  };
  const load = guard(async () => {
    all = await api(`/purchases?from=${$('#from').value}&to=${$('#to').value}&${brParam()}`);
    const keep = $('#cu').value; $('#cu').innerHTML = '<option value="">الكل</option>' + [...new Set(all.map(s => s.supplier))].sort().map(n => `<option ${n === keep ? 'selected' : ''}>${esc(n)}</option>`).join(''); draw();
  });
  $('#go').onclick = load; $('#q').oninput = draw; $('#cu').onchange = draw;
  $('#clr').onclick = () => { $('#q').value = ''; $('#cu').value = ''; $('#from').value = monthStart(); $('#to').value = today(); load(); };
  el.onclick = guard(async e => {
    const t = e.target.closest('[data-v],[data-p],[data-r]'); if (!t) return;
    if (t.dataset.v) { e.preventDefault(); const p = await api('/purchases/' + t.dataset.v); const bg = modal('فاتورة شراء #' + p.id, `<div id="pv">${purHtml(p)}</div><button type="button" class="btn sec" id="ppr" style="margin-top:10px">طباعة</button>`, null, '', { noFocus: true }); $('#ppr', bg).onclick = () => printHtml($('#pv', bg).innerHTML, 'فاتورة شراء'); }
    if (t.dataset.p) printHtml(purHtml(await api('/purchases/' + t.dataset.p)), 'فاتورة شراء');
    if (t.dataset.r) { state.preturnFrom = { purchase_id: Number(t.dataset.r), supplier_id: Number(t.dataset.s) }; location.hash = '#/newpreturn'; }
  });
  await load();
};

// ---------- transfers between branches ----------
pages.transfers = async function (el) {
  const [products, list] = await Promise.all([api('/products'), api('/transfers')]);
  const others = state.branches.filter(b => b.id !== state.branch.id);
  const byId = new Map(products.map(p => [p.id, p]));
  let lines = [{ pid: products[0]?.id, qty: 1, serials: '' }];
  el.innerHTML = `<div class="panel"><h3>تحويل جديد من: ${esc(state.branch.name)}</h3><div class="body">
    ${others.length && products.length ? `<div class="row"><div class="field"><label>إلى فرع</label><select id="to">${partyOptions(others)}</select></div><div class="field"><label>ملاحظة</label><input id="note"></div></div>
    <div id="pl"></div><button class="btn sec sm" id="addl">+ صنف</button> <button class="btn" id="go">تنفيذ التحويل</button>`
      : '<p style="color:#64748b">أضف فرعاً آخر ومنتجات أولاً لإجراء تحويل (شاشة الفروع).</p>'}</div></div>
    <div class="panel"><h3>سجل التحويلات</h3><div class="tablewrap"><table><thead><tr><th>#</th><th>من</th><th>إلى</th><th>التاريخ</th><th>الأصناف</th><th>المستخدم</th></tr></thead><tbody>
    ${list.map(t => `<tr><td>${t.id}</td><td>${esc(t.from_name)}</td><td>${esc(t.to_name)}</td><td>${esc(t.created_at)}</td><td>${t.items.map(i => `${esc(i.name)} × ${num(i.qty)}`).join('، ')}</td><td>${esc(t.user || '')}</td></tr>`).join('')
      || '<tr><td class="empty" colspan="6">لا توجد تحويلات</td></tr>'}</tbody></table></div></div>`;
  if (!others.length || !products.length) return;
  const cnt = l => l.serials.split(/[\s,;]+/).filter(Boolean).length;
  const drawL = () => {
    $('#pl').innerHTML = lines.map((l, i) => {
      const p = byId.get(l.pid);
      return `<div class="cart-line"><select data-p="${i}" style="flex:2">${products.map(x => `<option value="${x.id}" ${x.id === l.pid ? 'selected' : ''}>${esc(x.name)} (المتوفر ${num(x.qty)})</option>`).join('')}</select>
        <input type="number" min="0.001" step="any" value="${p.track_serial ? cnt(l) : l.qty}" data-q="${i}" ${p.track_serial ? 'readonly' : ''}><button class="btn sm danger" data-r="${i}">×</button></div>
        ${p.track_serial ? `<textarea data-s="${i}" rows="2" placeholder="أرقام السيريال المراد تحويلها (واحد لكل سطر)">${esc(l.serials)}</textarea>` : ''}`;
    }).join('');
  };
  $('#pl').onchange = e => {
    const t = e.target.dataset;
    if (t.p != null) lines[t.p] = { pid: Number(e.target.value), qty: 1, serials: '' };
    if (t.q != null) lines[t.q].qty = Number(e.target.value) || 0;
    drawL();
  };
  $('#pl').oninput = e => { const i = e.target.dataset.s; if (i != null) { lines[i].serials = e.target.value; $('#pl').querySelector(`[data-q="${i}"]`).value = cnt(lines[i]); } };
  $('#pl').onclick = e => { const i = e.target.dataset.r; if (i != null && lines.length > 1) { lines.splice(i, 1); drawL(); } };
  $('#addl').onclick = () => { lines.push({ pid: products[0].id, qty: 1, serials: '' }); drawL(); };
  $('#go').onclick = guard(async () => {
    const items = lines.map(l => { const p = byId.get(l.pid); return p.track_serial ? { product_id: l.pid, qty: cnt(l), serials: l.serials.split(/[\s,;]+/).filter(Boolean) } : { product_id: l.pid, qty: l.qty }; });
    await api('/transfers', 'POST', { to_branch: Number($('#to').value), items, note: $('#note').value });
    toast('تم التحويل'); render();
  });
  drawL();
};

// ---------- reports ----------
pages.reports = async function (el) {
  el.innerHTML = `<div class="toolbar no-print"><div><label>من</label><input type="date" id="from" value="${monthStart()}"></div>
    <div><label>إلى</label><input type="date" id="to" value="${today()}"></div>${branchSel()}<button class="btn" id="go" style="align-self:end">عرض</button>
    <button class="btn sec" id="print" style="align-self:end">طباعة</button></div><div id="rep"></div>`;
  const load = guard(async () => {
    const r = await api(`/reports?from=${$('#from').value}&to=${$('#to').value}&${brParam()}`);
    const s = r.summary, max = Math.max(1, ...r.daily.map(d => d.total));
    const kpi = (cls, n, l) => `<div class="stat ${cls}"><div><div class="num">${n}</div><div class="lbl">${l}</div></div></div>`;
    $('#rep').innerHTML = `<div class="stats">${kpi('g-blue', num(s.invoices), 'عدد الفواتير')}${kpi('g-green', money(s.net_sales), 'صافي المبيعات (بعد المرتجعات)')}
      ${kpi('g-purple', money(s.profit), 'صافي الربح (بعد المصاريف)')}${kpi('g-orange', money(s.credit), 'مبيعات آجلة')}</div>
      <div class="grid2"><div class="panel"><h3>المبيعات اليومية</h3><div class="body">
      ${r.daily.map(d => `<div style="display:flex;align-items:center;gap:10px;margin:6px 0"><span style="width:90px;font-size:13px">${esc(d.day)}</span>
        <div style="flex:1;background:#eef2ff;border-radius:6px;height:20px"><div style="width:${d.total / max * 100}%;background:#3b82f6;height:100%;border-radius:6px"></div></div>
        <b style="min-width:90px;text-align:left;font-size:13px">${money(d.total)}</b></div>`).join('') || '<p style="color:#64748b">لا توجد بيانات</p>'}</div></div>
      <div class="panel"><h3>الأكثر مبيعاً</h3><div class="tablewrap"><table><thead><tr><th>المنتج</th><th>الكمية (وحدة أساسية)</th><th>الإجمالي</th></tr></thead><tbody>
      ${r.top.map(t => `<tr><td>${esc(t.name)}</td><td>${num(t.qty)}</td><td>${money(t.total)}</td></tr>`).join('') || '<tr><td class="empty" colspan="3">لا توجد بيانات</td></tr>'}</tbody></table></div></div></div>
      <div class="panel"><h3>المبيعات حسب طريقة الدفع</h3><div class="tablewrap"><table><thead><tr><th>الطريقة</th><th>عدد الفواتير</th><th>المقبوض</th></tr></thead><tbody>
      ${(r.by_method || []).map(m => `<tr><td>${esc(PAY_METHODS[m.method] || m.method)}</td><td>${m.n}</td><td>${money(m.paid)}</td></tr>`).join('') || '<tr><td class="empty" colspan="3">لا توجد بيانات</td></tr>'}</tbody></table></div></div>
      ${r.by_currency.length ? `<div class="panel"><h3>المقبوضات بالعملات الأخرى</h3><div class="tablewrap"><table><thead><tr><th>العملة</th><th>المبلغ المقبوض</th><th>ما يعادله (${esc(cur())})</th></tr></thead><tbody>
      ${r.by_currency.map(c => `<tr><td>${esc(c.code)}</td><td>${num(c.foreign)}</td><td>${money(c.base)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="panel"><h3>ملخص إضافي</h3><div class="quick">
      <div><b>${money(s.discounts)}</b><span>إجمالي الخصومات</span></div><div><b>${money(s.returns)}</b><span>المرتجعات</span></div>
      <div><b>${money(s.expenses)}</b><span>المصاريف</span></div><div><b>${money(s.gross_profit)}</b><span>الربح قبل المصاريف</span></div>
      <div><b>${money(s.debt_collected)}</b><span>ديون تم تحصيلها (كل الفروع)</span></div><div><b>${money(s.payables)}</b><span>مستحق للموردين</span></div>
      <div><b>${money(r.stock.cost_value)}</b><span>قيمة المخزون (تكلفة)</span></div><div><b>${money(r.stock.sale_value)}</b><span>قيمة المخزون (بيع)</span></div></div></div>`;
  });
  $('#go').onclick = load; $('#print').onclick = () => { track('طباعة تقرير'); window.print(); };
  await load();
};
