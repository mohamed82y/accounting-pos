// ---------- accounting: journal entries, trial balance, extra reports ----------
const rFrom = () => `<div><label>من</label><input type="date" id="from" value="${fromDay()}"></div><div><label>إلى</label><input type="date" id="to" value="${toDay()}"></div>`;
const rQs = () => `from=${$('#from').value}&to=${$('#to').value}`;
function csvOf(table, name) {
  const rows = [...table.querySelectorAll('tr')].map(tr => [...tr.children].map(c => '"' + c.innerText.replace(/\s+/g, ' ').trim().replace(/"/g, '""') + '"').join(','));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.join('\n')], { type: 'text/csv;charset=utf-8' })); a.download = name + '.csv'; a.click();
}
// shared shell: toolbar (filters + show/print/excel) and a result area
function repShell(el, title, filters, load) {
  el.innerHTML = `<div class="toolbar no-print">${filters}<button class="btn" id="go" style="align-self:end">عرض</button><span style="flex:1"></span>
    <button class="btn sec" id="xl" style="align-self:end">Excel</button><button class="btn sec" id="prt" style="align-self:end">طباعة</button></div><div id="rep"></div>`;
  const run = guard(async () => { await load($('#rep')); });
  $('#go').onclick = run;
  $('#prt').onclick = () => printHtml(`<h2>${esc(title)}</h2>` + $('#rep').innerHTML, title, 'table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:12px}th,td{border:1px solid #999;padding:4px}.stats{display:none}');
  $('#xl').onclick = () => { const t = $('#rep table'); if (t) csvOf(t, title); else toast('لا يوجد جدول للتصدير', true); };
  return run();
}
const tbl = (head, body, foot = '') => `<div class="panel"><div class="tablewrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td class="empty" colspan="${head.length}">لا توجد بيانات</td></tr>`}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div></div>`;

pages.journal = async function (el) {
  const f = rFrom() + '<div><label>النوع</label><select id="type"><option value="">الكل</option></select></div>';
  let first = true;
  await repShell(el, 'القيود اليومية', f, async out => {
    const d = await api(`/acct/journal?${rQs()}&type=${encodeURIComponent($('#type').value)}`);
    if (first) { $('#type').insertAdjacentHTML('beforeend', d.types.map(t => `<option>${esc(t)}</option>`).join('')); first = false; }
    out.innerHTML = `<div class="stats">${bigCard('g-blue', num(d.count), 'عدد القيود', 'book')}${bigCard('g-green', money(d.dr), 'إجمالي المدين', 'down')}${bigCard('g-orange', money(d.cr), 'إجمالي الدائن', 'up')}</div>
      <p style="color:#64748b;font-size:13px">القيود مولَّدة تلقائياً من العمليات المسجلة (فواتير، سندات، مصاريف، عمليات مالية) ولا تُعدَّل يدوياً.</p>`
      + tbl(['#', 'التاريخ', 'النوع', 'المرجع', 'البيان', 'الحساب', 'مدين', 'دائن'], d.rows.map(e => e.lines.map((l, i) => `<tr>${i ? '<td colspan="5"></td>' : `<td>${e.no}</td><td>${esc(e.at.slice(0, 16))}</td><td><span class="badge">${esc(e.type)}</span></td><td>${esc(e.ref)}</td><td>${esc(e.desc)}</td>`}<td style="padding-inline-start:${l.cr ? 24 : 6}px">${esc(l.name)}</td><td>${l.dr ? money(l.dr) : ''}</td><td>${l.cr ? money(l.cr) : ''}</td></tr>`).join('')).join(''));
  });
};

pages.trial = async function (el) {
  await repShell(el, 'ميزان المراجعة', rFrom(), async out => {
    const d = await api(`/acct/trial?${rQs()}`), bal = Math.abs(d.dr - d.cr) < 0.01;
    out.innerHTML = `<div class="stats">${bigCard('g-green', money(d.dr), 'مجموع الأرصدة المدينة', 'down')}${bigCard('g-orange', money(d.cr), 'مجموع الأرصدة الدائنة', 'up')}${bigCard(bal ? 'g-blue' : 'g-rose', bal ? 'متوازن ✓' : 'غير متوازن', 'حالة الميزان', 'book')}</div>`
      + tbl(['الحساب', 'حركة مدينة', 'حركة دائنة', 'رصيد مدين', 'رصيد دائن'], d.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${money(r.dr)}</td><td>${money(r.cr)}</td><td>${r.bal_dr ? money(r.bal_dr) : ''}</td><td>${r.bal_cr ? money(r.bal_cr) : ''}</td></tr>`).join(''),
        `<tr><th>الإجمالي</th><th></th><th></th><th>${money(d.dr)}</th><th>${money(d.cr)}</th></tr>`);
  });
};

pages.rprofit = async function (el) {
  const iso = d => d.toLocaleDateString('sv'), now = new Date();
  const ranges = {
    day: ['اليوم', () => [iso(now), iso(now)]],
    week: ['هذا الأسبوع', () => { const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); return [iso(d), iso(now)]; }],
    month: ['هذا الشهر', () => [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)]],
    last: ['الشهر الماضي', () => [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))]],
    year: ['هذا العام', () => [iso(new Date(now.getFullYear(), 0, 1)), iso(now)]]
  };
  el.innerHTML = `<div class="pr-title"><h2>${ICONS.trend} تقرير الأرباح</h2></div>
    <div class="panel pr-filter no-print"><div class="pr-row"><div class="field"><label>من تاريخ</label><input type="date" id="from" value="${monthStart()}"></div><div class="field"><label>إلى تاريخ</label><input type="date" id="to" value="${today()}"></div>
    <div class="pr-quick">${Object.entries(ranges).map(([k, v]) => `<button type="button" class="chip ${k === 'month' ? 'on' : ''}" data-q="${k}">${v[0]}</button>`).join('')}</div>
    <button class="btn sm" id="go">${ICONS.search || ''} عرض</button><span style="flex:1"></span><button class="btn sm sec" id="xl">Excel</button><button class="btn sm sec" id="prt">${ICONS.print || ''} طباعة</button></div></div><div id="rep"></div>`;
  const card = (c, label, val, sub) => `<div class="pcard ${c}"><small>${label}</small><b>${val}</b><em>${sub}</em></div>`;
  const run = guard(async () => {
    const d = await api(`/rep/profit?${rQs()}`), pct = v => (d.revenue ? (v / d.revenue * 100) : 0).toFixed(1);
    const other = d.other_income || 0, net = d.net;
    $('#rep').innerHTML = `<div class="pgrid">${card('b-blue', 'إجمالي المبيعات', money(d.revenue), num(d.invoices) + ' فاتورة')}${card('b-amber', 'تكلفة البضاعة (COGS)', money(d.cost), 'سعر الشراء للمبيع')}${card('b-green', 'الربح الإجمالي', money(d.gross), 'هامش ' + pct(d.gross) + '%')}
      ${card('b-red', 'المصروفات التشغيلية', '- ' + money(d.expenses), num(d.expenses_by_cat.length) + ' تصنيف')}${card('b-lime', 'الإيرادات الأخرى', '+ ' + money(other), '')}</div>
      <div class="pnet"><small>صافي الربح</small><b>${money(net)}</b><em>هامش ${pct(net)}%</em></div>
      <div class="panel pr-how"><h3>${ICONS.book || ''} كيف حُسب الربح</h3><div class="pr-eq">
        <span class="eq b-blue">${money(d.revenue)} إيرادات</span><i>−</i><span class="eq b-amber">${money(d.cost + d.discounts + d.returns)} تكلفة</span><i>−</i><span class="eq b-red">${money(d.expenses)} مصروفات</span><i>+</i><span class="eq b-lime">${money(other)} إيرادات أخرى</span><i>=</i><span class="eq b-green">${money(net)} صافي ربح</span></div>
        <p class="pr-note">التكلفة تشمل تكلفة البضاعة ${money(d.cost)} + الخصومات ${money(d.discounts)} + المرتجعات ${money(d.returns)}</p></div>
      <div class="pr-tables"><div class="panel"><h3>${ICONS.box} ربح حسب المنتج</h3><div class="tablewrap"><table id="tp"><thead><tr><th>الصنف</th><th>الكمية</th><th>المبيعات</th><th>التكلفة</th><th>الربح</th></tr></thead><tbody>${d.products.map(p => `<tr><td>${esc(p.name)}</td><td>${num(p.qty)}</td><td>${money(p.revenue)}</td><td>${money(p.cost)}</td><td style="color:${p.profit < 0 ? '#b91c1c' : '#15803d'}">${money(p.profit)}</td></tr>`).join('') || '<tr><td class="empty" colspan="5">لا توجد بيانات</td></tr>'}</tbody></table></div></div>
      <div class="panel"><h3>${ICONS.book || ''} المصروفات حسب التصنيف</h3><div class="tablewrap"><table><thead><tr><th>التصنيف</th><th>المبلغ</th></tr></thead><tbody>${d.expenses_by_cat.map(x => `<tr><td>${esc(x.cat)}</td><td>${money(x.total)}</td></tr>`).join('') || '<tr><td class="empty" colspan="2">لا توجد مصروفات في هذه الفترة</td></tr>'}</tbody><tfoot><tr><th>الإجمالي</th><th style="color:#dc2626">${money(d.expenses)}</th></tr></tfoot></table></div></div></div>`;
  });
  $('#go').onclick = run;
  el.querySelector('.pr-quick').onclick = e => { const k = e.target.dataset.q; if (!k) return; [$('#from').value, $('#to').value] = ranges[k][1](); el.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === e.target)); run(); };
  $('#prt').onclick = () => printHtml('<h2>تقرير الأرباح</h2>' + $('#rep').innerHTML, 'تقرير الأرباح', 'table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:12px}th,td{border:1px solid #999;padding:4px}.pgrid,.pnet{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}.pcard,.pnet{border:1px solid #999;padding:6px 10px}.pcard small,.pcard b,.pcard em,.pnet small,.pnet b,.pnet em{display:block}.eq{border:1px solid #999;padding:2px 6px;margin:0 3px}.pr-tables{display:block}');
  $('#xl').onclick = () => csvOf($('#tp'), 'تقرير الأرباح');
  await run();
};

pages.rcashier = async function (el) {
  await repShell(el, 'تقرير الكاشير', rFrom() + '<div><label>الكاشير</label><select id="usr"><option value="0">الكل</option></select></div>', async out => {
    const d = await api(`/rep/cashier?${rQs()}&user=${$('#usr').value}`);
    if ($('#usr').options.length === 1) $('#usr').insertAdjacentHTML('beforeend', d.users.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join(''));
    const sum = k => d.rows.reduce((a, r) => a + r[k], 0);
    out.innerHTML = tbl(['الكاشير', 'عدد الفواتير', 'إجمالي المبيعات', 'نقداً', 'بنك / بطاقة / محفظة', 'آجل'], d.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${r.invoices}</td><td>${money(r.total)}</td><td>${money(r.cash)}</td><td>${money(r.other)}</td><td>${money(r.credit)}</td></tr>`).join(''),
      `<tr><th>الإجمالي</th><th>${sum('invoices')}</th><th>${money(sum('total'))}</th><th>${money(sum('cash'))}</th><th>${money(sum('other'))}</th><th>${money(sum('credit'))}</th></tr>`);
  });
};

pages.ritems = async function (el) {
  let first = true;
  await repShell(el, 'حركة الأصناف', rFrom() + '<div><label>الصنف</label><select id="prod"><option value="0">كل الأصناف</option></select></div><div><label>نوع الحركة</label><select id="kind"><option value="">الكل</option><option value="sale">بيع</option><option value="purchase">شراء</option><option value="return">مرتجع</option><option value="transfer">تحويل</option><option value="voucher">سندات مخزون</option></select></div>', async out => {
    const d = await api(`/rep/items?${rQs()}&product=${$('#prod').value}&kind=${$('#kind').value}`);
    if (first) { $('#prod').insertAdjacentHTML('beforeend', d.products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')); first = false; }
    out.innerHTML = `<div class="stats">${bigCard('g-green', num(d.incoming), 'إجمالي الوارد', 'down')}${bigCard('g-rose', num(d.outgoing), 'إجمالي الصادر', 'up')}${bigCard('g-blue', num(d.count), 'عدد الحركات', 'book')}</div>`
      + tbl(['التاريخ', 'الصنف', 'نوع الحركة', 'المرجع', 'الكمية'], d.rows.map(r => `<tr><td>${esc(r.date)}</td><td>${esc(r.name)}</td><td><span class="badge ${r.sign > 0 ? 'green' : 'red'}">${esc(r.type)}</span></td><td>${esc(r.ref)}</td><td>${r.sign > 0 ? '+' : '−'}${num(r.qty)}</td></tr>`).join(''));
  });
};

pages.rdues = async function (el) {
  let tab = 'c', d = null;
  el.innerHTML = `<div class="pr-title"><h2>${ICONS.scale || ''} تقرير الذمم</h2></div>
    <div class="dues-tools no-print"><div class="dtabs"><button class="dtab on" data-t="c">${ICONS.users || ''} ذمم العملاء</button><button class="dtab" data-t="s">${ICONS.truck || ''} ذمم الموردين</button></div><span style="flex:1"></span>
    <button class="btn sm sec" id="xl">Excel</button><button class="btn sm sec" id="prt">${ICONS.print || ''} طباعة</button></div>
    <div id="dcards" class="dgrid"></div><div class="panel"><div class="tablewrap"><table id="dt"><thead><tr><th>#</th><th id="dh">العميل</th><th>الهاتف</th><th>آخر معاملة</th><th>عدد المعاملات</th><th>حد الائتمان</th><th>الرصيد</th><th>الحالة</th></tr></thead><tbody id="db"></tbody><tfoot id="df"></tfoot></table></div></div>`;
  const draw = () => {
    const cust = tab === 'c', rows = cust ? d.customers : d.suppliers;
    $('#dh').textContent = cust ? 'العميل' : 'المورد';
    const card = (cls, ic, v, l) => `<div class="dcard ${cls}"><span class="dic">${ic}</span><div><b>${v}</b><small>${l}</small></div></div>`;
    $('#dcards').innerHTML = cust
      ? card('w', ICONS.users, money(d.receivable), 'مديونية العملاء') + card('g', ICONS.users, money(d.customer_credit), 'دائنية العملاء') + card('b', ICONS.users, num(rows.length), 'عدد العملاء ذوي الرصيد')
      : card('w', ICONS.truck, money(d.payable), 'مستحق للموردين') + card('g', ICONS.truck, money(d.supplier_advance), 'رصيد لنا عند الموردين') + card('b', ICONS.truck, num(rows.length), 'عدد الموردين ذوي الرصيد');
    // customer: amount>0 means they owe us (debtor). supplier: amount>0 means we owe them (creditor)
    const badge = r => (cust ? r.amount > 0 : r.amount < 0) ? '<span class="badge red">مدين</span>' : '<span class="badge green">دائن</span>';
    const colr = r => (cust ? r.amount > 0 : r.amount > 0) ? '#b91c1c' : '#15803d';
    $('#db').innerHTML = rows.length ? rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b> <a href="#" class="stl no-print" data-id="${r.id}" title="كشف الحساب">${ICONS.search || '↗'}</a></td><td>${esc(r.phone || '')}</td><td>${esc(String(r.last_date || '—').slice(0, 10))}</td><td>${r.tx_count}</td>
      <td>${cust && r.credit_limit > 0 ? money(r.credit_limit) : '—'}</td><td style="color:${colr(r)};font-weight:700">${money(r.amount)}</td><td>${badge(r)}</td></tr>`).join('') : '<tr><td class="empty" colspan="8">لا توجد أرصدة</td></tr>';
    const tot = rows.reduce((a, r) => a + r.amount, 0);
    $('#df').innerHTML = `<tr><th colspan="6">الإجمالي (الصافي)</th><th style="color:${tot > 0 ? '#b91c1c' : '#15803d'}">${money(tot)}</th><th></th></tr>`;
  };
  const load = guard(async () => { d = await api('/rep/dues'); draw(); });
  el.querySelector('.dtabs').onclick = e => { const t = e.target.closest('[data-t]'); if (!t) return; tab = t.dataset.t; el.querySelectorAll('.dtab').forEach(x => x.classList.toggle('on', x === t)); draw(); };
  $('#db').onclick = e => { const a = e.target.closest('.stl'); if (!a) return; e.preventDefault(); guard(tab === 'c' ? statement : supplierStatement)(a.dataset.id); };
  $('#prt').onclick = () => printHtml('<h2>تقرير الذمم - ' + (tab === 'c' ? 'العملاء' : 'الموردين') + '</h2>' + $('#dt').outerHTML, 'تقرير الذمم', 'table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #999;padding:4px}.stl{display:none}');
  $('#xl').onclick = () => csvOf($('#dt'), 'تقرير الذمم');
  await load();
};

pages.rinv = async function (el) {
  const st = { ok: ['متوفر', 'green'], low: ['منخفض', 'amber'], out: ['نافد', 'red'] };
  el.innerHTML = `<div class="pr-title"><h2>${ICONS.box} تقرير المخزون</h2></div>
    <div class="panel pr-filter no-print"><div class="pr-row"><div class="field"><label>الفئة</label><select id="cat"><option value="">كل الفئات</option></select></div>
    <div class="field"><label>حالة المخزون</label><select id="stt"><option value="">الكل</option><option value="ok">متوفر</option><option value="low">تحت الحد الأدنى</option><option value="out">نافد</option></select></div>
    <button class="btn sm" id="go">${ICONS.search || ''} عرض</button><button class="btn sm sec" id="clr" style="background:none">× مسح</button><span style="flex:1"></span>
    <button class="btn sm sec" id="xl">Excel</button><button class="btn sm sec" id="prt">${ICONS.print || ''} طباعة</button></div></div><div id="rep"></div>`;
  let first = true;
  const run = guard(async () => {
    const d = await api(`/rep/inventory?cat=${encodeURIComponent($('#cat').value)}&status=${$('#stt').value}`), sc = d.see_cost !== false;
    if (first) { $('#cat').insertAdjacentHTML('beforeend', d.cats.map(c => `<option>${esc(c)}</option>`).join('')); first = false; }
    const card = (c, ic, v, l) => `<div class="dcard ${c}"><span class="dic">${ic}</span><div><b>${v}</b><small>${l}</small></div></div>`;
    $('#rep').innerHTML = `<div class="dgrid4">${card('b', ICONS.box, num(d.items), 'إجمالي الأصناف')}${card('g', ICONS.box, d.qty.toFixed(2), 'إجمالي الكميات')}${card('o', ICONS.tag, num(d.low), 'تحت الحد الأدنى')}${card('w', ICONS.tag, num(d.out), 'أصناف نافدة')}</div>
      <div class="panel"><div class="tablewrap"><table id="it" class="softhead"><thead><tr><th>#</th><th>الصنف</th><th>الباركود</th><th>الفئة</th><th>الوحدة</th><th>الكمية الحالية</th><th>الحد الأدنى</th>${sc ? '<th>تكلفة المخزون</th>' : ''}<th>الحالة</th></tr></thead>
      <tbody>${d.rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.barcode || '—')}</td><td>${esc(r.category || '—')}</td><td>${esc(r.unit)}</td><td><b>${r.qty.toFixed(3)}</b></td><td>${r.min_qty > 0 ? num(r.min_qty) : '—'}</td>${sc ? `<td>${money(r.value)}</td>` : ''}<td><span class="badge ${st[r.status][1]}">${st[r.status][0]}</span></td></tr>`).join('') || `<tr><td class="empty" colspan="${sc ? 9 : 8}">لا توجد بيانات</td></tr>`}</tbody>
      <tfoot><tr><th colspan="5">الإجمالي</th><th>${d.qty.toFixed(3)}</th><th></th>${sc ? `<th>${money(d.value)}</th>` : ''}<th></th></tr></tfoot></table></div></div>`;
  });
  $('#go').onclick = run; $('#cat').onchange = run; $('#stt').onchange = run;
  $('#clr').onclick = () => { $('#cat').value = ''; $('#stt').value = ''; run(); };
  $('#prt').onclick = () => printHtml('<h2>تقرير المخزون</h2>' + $('#it').outerHTML, 'تقرير المخزون', 'table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #999;padding:4px}');
  $('#xl').onclick = () => csvOf($('#it'), 'تقرير المخزون');
  await run();
};

pages.rstore = async function (el) {
  await repShell(el, 'تقرير أمين المستودع', rFrom(), async out => {
    const d = await api(`/rep/storekeeper?${rQs()}`), t = d.totals;
    out.innerHTML = `<div class="stats">${bigCard('g-green', num(t.purchase_qty), 'الوارد من المشتريات (كمية)', 'down')}${bigCard('g-blue', money(t.purchase_value), 'قيمة الوارد بالتكلفة', 'coin')}${bigCard('g-orange', money(t.adj_value), 'صافي تعديلات المخزون', 'swap')}${bigCard('g-cyan', money(t.stock_value), 'رصيد المخزون بالتكلفة', 'box')}</div>`
      + `<h3 style="margin:10px 0 6px">الوارد من المشتريات</h3>` + tbl(['الفاتورة', 'التاريخ', 'المورد', 'الصنف', 'الكمية', 'التكلفة', 'القيمة'], d.purchases.map(r => `<tr><td>${esc(r.ref)}</td><td>${esc(r.date)}</td><td>${esc(r.supplier)}</td><td>${esc(r.name)}</td><td>${num(r.qty)}</td><td>${money(r.cost)}</td><td>${money(r.value)}</td></tr>`).join(''),
        `<tr><th colspan="4">الإجمالي</th><th>${num(t.purchase_qty)}</th><th></th><th>${money(t.purchase_value)}</th></tr>`)
      + `<h3 style="margin:14px 0 6px">تعديلات المخزون (سندات إدخال / إخراج / تسوية جرد)</h3>` + tbl(['السند', 'التاريخ', 'النوع', 'الصنف', 'قبل', 'الكمية', 'القيمة'], d.adjustments.map(r => `<tr><td>${esc(r.ref)}</td><td>${esc(r.date)}</td><td>${esc(r.type)}</td><td>${esc(r.name)}</td><td>${num(r.before)}</td><td>${num(r.qty)}</td><td>${money(r.value)}</td></tr>`).join(''),
        `<tr><th colspan="6">صافي القيمة</th><th>${money(t.adj_value)}</th></tr>`)
      + `<h3 style="margin:14px 0 6px">رصيد المخزون بالتكلفة</h3>` + tbl(['الصنف', 'الفئة', 'الكمية', 'التكلفة', 'القيمة'], d.stock.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.category || '')}</td><td>${num(r.qty)}</td><td>${money(r.cost)}</td><td>${money(r.value)}</td></tr>`).join(''),
        `<tr><th colspan="2">الإجمالي</th><th>${num(t.stock_qty)}</th><th></th><th>${money(t.stock_value)}</th></tr>`);
  });
};

pages.rsmove = async function (el) {
  await repShell(el, 'تقرير حركة المبيعات', rFrom(), async out => {
    const d = await api(`/rep/sales-movement?${rQs()}`), t = d.totals;
    out.innerHTML = `<div class="stats">${bigCard('g-blue', num(t.invoices), 'عدد الفواتير', 'receipt')}${bigCard('g-green', money(t.total), 'إجمالي المبيعات', 'coin')}${bigCard('g-rose', money(t.returns), 'المرتجعات', 'up')}${bigCard('g-cyan', money(t.net), 'صافي المبيعات', 'down')}</div>`
      + `<h3 style="margin:10px 0 6px">حركة المبيعات اليومية</h3>` + tbl(['التاريخ', 'الفواتير', 'قبل الخصم', 'الخصم', 'الإجمالي', 'المرتجعات', 'الصافي', 'آجل'], d.rows.map(r => `<tr><td>${esc(r.day)}</td><td>${num(r.invoices)}</td><td>${money(r.subtotal)}</td><td>${money(r.discount)}</td><td>${money(r.total)}</td><td>${money(r.returns)}</td><td>${money(r.net)}</td><td>${money(r.credit)}</td></tr>`).join(''),
        `<tr><th>الإجمالي</th><th>${num(t.invoices)}</th><th></th><th>${money(t.discount)}</th><th>${money(t.total)}</th><th>${money(t.returns)}</th><th>${money(t.net)}</th><th>${money(t.credit)}</th></tr>`)
      + `<h3 style="margin:14px 0 6px">حركة الأصناف المباعة</h3>` + tbl(['الصنف', 'الكمية المباعة', 'قيمة المبيعات'], d.items.map(r => `<tr><td>${esc(r.name)}</td><td>${num(r.qty)}</td><td>${money(r.total)}</td></tr>`).join(''));
  });
};
