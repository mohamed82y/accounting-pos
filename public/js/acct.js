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
  await repShell(el, 'تقرير الأرباح', rFrom(), async out => {
    const d = await api(`/rep/profit?${rQs()}`);
    out.innerHTML = `<div class="stats">${bigCard('g-blue', money(d.revenue), 'إجمالي المبيعات', 'trend')}${bigCard('g-orange', money(d.cost), 'تكلفة البضاعة', 'box')}${bigCard('g-green', money(d.gross), 'الربح الإجمالي', 'coin')}${bigCard('g-rose', money(d.expenses), 'المصروفات', 'money')}${bigCard('g-navy', money(d.net), 'صافي الربح', 'wallet')}</div>
      <div class="panel"><div class="body" style="font-size:14px">${money(d.revenue)} إيرادات − ${money(d.discounts)} خصومات − ${money(d.returns)} مرتجعات − ${money(d.cost)} تكلفة = <b>${money(d.gross)}</b> ربح إجمالي − ${money(d.expenses)} مصروفات = <b>${money(d.net)}</b></div></div>`
      + `<div class="grid2">${tbl(['الصنف', 'الكمية', 'المبيعات', 'التكلفة', 'الربح'], d.products.map(p => `<tr><td>${esc(p.name)}</td><td>${num(p.qty)}</td><td>${money(p.revenue)}</td><td>${money(p.cost)}</td><td style="color:${p.profit < 0 ? '#b91c1c' : '#15803d'}">${money(p.profit)}</td></tr>`).join(''))}
      ${tbl(['تصنيف المصروف', 'المبلغ'], d.expenses_by_cat.map(x => `<tr><td>${esc(x.cat)}</td><td>${money(x.total)}</td></tr>`).join(''), `<tr><th>الإجمالي</th><th>${money(d.expenses)}</th></tr>`)}</div>`;
  });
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
  await repShell(el, 'تقرير الذمم', '', async out => {
    const d = await api('/rep/dues');
    const side = (t, rows) => tbl(['الاسم', 'الهاتف', 'الرصيد'], rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.phone || '')}</td><td style="color:${r.amount > 0 ? '#b91c1c' : '#15803d'}">${money(r.amount)}</td></tr>`).join(''));
    out.innerHTML = `<div class="stats">${bigCard('g-green', money(d.receivable), 'مستحق لنا على العملاء', 'down')}${bigCard('g-rose', money(d.payable), 'مستحق علينا للموردين', 'up')}${bigCard('g-blue', money(d.receivable - d.payable), 'الصافي', 'coin')}</div>
      <div class="grid2"><div><h3 style="margin:6px 0">ذمم العملاء</h3>${side('', d.customers)}</div><div><h3 style="margin:6px 0">ذمم الموردين</h3>${side('', d.suppliers)}</div></div>`;
  });
};

pages.rinv = async function (el) {
  let first = true;
  await repShell(el, 'تقرير المخزون', '<div><label>الفئة</label><select id="cat"><option value="">كل الفئات</option></select></div><div><label>الحالة</label><select id="stt"><option value="">الكل</option><option value="ok">متوفر</option><option value="low">تحت الحد الأدنى</option><option value="out">نافد</option></select></div>', async out => {
    const d = await api(`/rep/inventory?cat=${encodeURIComponent($('#cat').value)}&status=${$('#stt').value}`);
    if (first) { $('#cat').insertAdjacentHTML('beforeend', d.cats.map(c => `<option>${esc(c)}</option>`).join('')); first = false; }
    const st = { ok: ['متوفر', 'green'], low: ['منخفض', 'orange'], out: ['نافد', 'red'] };
    out.innerHTML = `<div class="stats">${bigCard('g-blue', num(d.items), 'عدد الأصناف', 'box')}${bigCard('g-green', num(d.qty), 'إجمالي الكميات', 'box')}${bigCard('g-orange', num(d.low), 'تحت الحد الأدنى', 'tag')}${bigCard('g-rose', num(d.out), 'أصناف نافدة', 'tag')}${bigCard('g-navy', money(d.value), 'قيمة المخزون (تكلفة)', 'coin')}</div>`
      + tbl(['#', 'الصنف', 'الباركود', 'الفئة', 'الوحدة', 'الكمية', 'الحد الأدنى', 'التكلفة', 'القيمة', 'الحالة'], d.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.barcode || '')}</td><td>${esc(r.category || '—')}</td><td>${esc(r.unit)}</td><td><b>${num(r.qty)}</b></td><td>${num(r.min_qty)}</td><td>${money(r.cost)}</td><td>${money(r.value)}</td><td><span class="badge ${st[r.status][1]}">${st[r.status][0]}</span></td></tr>`).join(''),
        `<tr><th colspan="5">الإجمالي</th><th>${num(d.qty)}</th><th></th><th></th><th>${money(d.value)}</th><th></th></tr>`);
  });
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
