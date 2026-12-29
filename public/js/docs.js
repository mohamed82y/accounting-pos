// ---------- quotations list and purchase-returns list ----------
pages.quotes = async function (el) {
  const ST = { open: ['مفتوح', 'amber'], converted: ['تحوّل لفاتورة', 'green'] };
  el.innerHTML = `<div class="toolbar no-print"><input class="grow" id="q" placeholder="بحث بالعميل أو الرقم أو الملاحظة"><select id="st"><option value="">كل الحالات</option><option value="open">مفتوح</option><option value="converted">تحوّل لفاتورة</option></select>
    <input type="date" id="from" value="${fromDay()}"><input type="date" id="to" value="${toDay()}"><button class="btn sec" id="go">عرض</button><a class="btn" href="#/newquote">+ عرض سعر جديد</a></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th><th>صالح حتى</th><th>الحالة</th><th>ملاحظات</th><th class="no-print"></th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  let list = [];
  const draw = () => {
    $('#tb').innerHTML = list.length ? list.map(q => `<tr><td>${q.id}</td><td>${esc(q.created_at.slice(0, 10))}</td><td>${esc(q.customer)}</td><td><b>${money(q.total)}</b></td><td>${esc(q.valid_until || '—')}</td>
      <td><span class="badge ${ST[q.status][1]}">${ST[q.status][0]}</span>${q.sale_id ? ` <small>فاتورة #${q.sale_id}</small>` : ''}</td><td>${esc(q.note || '')}</td>
      <td class="no-print" style="white-space:nowrap"><button class="btn sm sec" data-p="${q.id}">طباعة</button>${q.status === 'open' ? ` <button class="btn sm ok" data-c="${q.id}">تحويل إلى فاتورة بيع</button> <button class="btn sm danger" data-d="${q.id}">حذف</button>` : ''}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="8">لا توجد عروض أسعار</td></tr>';
  };
  const load = guard(async () => { list = await api(`/quotes?q=${encodeURIComponent($('#q').value)}&status=${$('#st').value}&from=${$('#from').value}&to=${$('#to').value}`); draw(); });
  $('#go').onclick = load; $('#q').oninput = load; $('#st').onchange = load;
  $('#tb').onclick = guard(async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.p) return printQuote(await api('/quotes/' + b.dataset.p));
    if (b.dataset.d) return confirmBox('حذف عرض السعر؟', async () => { await api('/quotes/' + b.dataset.d, 'DELETE'); toast('تم الحذف'); load(); });
    if (b.dataset.c) {
      const q = await api('/quotes/' + b.dataset.c);
      modal(`تحويل عرض السعر #${q.id} إلى فاتورة بيع`, `<p style="font-size:13px;color:#64748b">الإجمالي ${money(q.total)} — سيُنشأ فاتورة بالأسعار المحفوظة في العرض وتُخصم الكميات من المخزون.</p>
        <div class="field"><label>طريقة الدفع</label><select name="m"><option value="cash">كاش</option><option value="card">فيزا</option><option value="bank_app">تحويل — تطبيق بنك</option><option value="wallet">تحويل — محفظة جوال</option><option value="paypal">تحويل — PayPal</option><option value="credit">دين (آجل)</option></select></div>`,
        async d => {
          if (d.m === 'credit' && !q.customer_id) throw new Error('البيع الآجل يتطلب عميلاً مسجلاً في العرض');
          const r = await api('/sales', 'POST', { customer_id: q.customer_id, discount: q.discount, paid: d.m === 'credit' ? 0 : q.total, pay_method: d.m === 'credit' ? 'cash' : d.m, note: 'من عرض سعر #' + q.id,
            items: q.items.map(i => ({ product_id: i.product_id, qty: i.qty, unit: i.unit, price: i.price, discount: i.line_disc })) });
          await api(`/quotes/${q.id}/converted`, 'POST', { sale_id: r.id }); toast('تم إنشاء فاتورة بيع #' + r.id); showReceiptById(r.id); load();
        }, 'تحويل');
    }
  });
  load();
};

pages.preturns = async function (el) {
  const M = { credit: 'خصم من رصيد المورد', cash: 'استرداد نقدي', bank: 'تحويل للبنك' };
  listShell(el, 'مرتجعات الشراء', `<div class="field"><label>طريقة الاسترداد</label><select id="m"><option value="">الكل</option>${Object.entries(M).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>`,
    '<a class="btn" href="#/newpreturn">+ مرتجع شراء جديد</a>', 'المورد');
  $('#q').placeholder = 'رقم المرتجع أو الفاتورة أو المورد';
  $('#th').innerHTML = '<tr><th>رقم المرتجع</th><th>التاريخ</th><th>المورد</th><th>فاتورة الشراء</th><th>الإجمالي</th><th>المُسترد فعلياً</th><th>خصم من رصيد المورد</th><th>طريقة الاسترداد</th><th class="no-print">إجراءات</th></tr>';
  let all = [];
  const refd = r => r.cash_refund + r.bank_refund;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase().replace(/^#/, ''), cu = $('#cu').value;
    const list = all.filter(r => (!q || String(r.id) === q || String(r.purchase_id) === q || r.supplier.toLowerCase().includes(q)) && (!cu || r.supplier === cu));
    $('#cards').innerHTML = mini('b-blue', 'عدد المرتجعات', num(list.length)) + mini('b-green', 'إجمالي المرتجعات', money(list.reduce((a, r) => a + r.total, 0))) + mini('b-amber', 'المُسترد', money(list.reduce((a, r) => a + refd(r), 0))) + mini('b-red', 'المتبقي للموردين (مخصوم)', money(list.reduce((a, r) => a + r.total - refd(r), 0)));
    $('#tb').innerHTML = list.length ? list.map(r => `<tr><td><a href="#" class="inv-no" data-v="${r.id}">#${r.id}</a></td><td>${esc(String(r.created_at).slice(0, 16))}</td><td>${esc(r.supplier)}</td><td>${r.purchase_id ? '#' + r.purchase_id : '—'}</td><td><b>${money(r.total)}</b></td>
      <td style="color:#16a34a">${money(refd(r))}</td><td style="color:#dc2626">${money(r.total - refd(r))}</td><td><span class="badge ${r.refund_method === 'credit' ? 'red' : 'green'}">${M[r.refund_method]}</span></td>
      <td class="no-print" style="white-space:nowrap"><button class="btn sm sec" data-v="${r.id}">معاينة</button> <button class="btn sm sec" data-p="${r.id}">طباعة</button></td></tr>`).join('') : '<tr><td class="empty" colspan="9">لا توجد مرتجعات شراء</td></tr>';
  };
  const load = guard(async () => {
    all = await api(`/purchase-returns?method=${$('#m').value}&from=${$('#from').value}&to=${$('#to').value}&${brParam()}`);
    const keep = $('#cu').value; $('#cu').innerHTML = '<option value="">الكل</option>' + [...new Set(all.map(s => s.supplier))].sort().map(n => `<option ${n === keep ? 'selected' : ''}>${esc(n)}</option>`).join(''); draw();
  });
  $('#go').onclick = load; $('#q').oninput = draw; $('#cu').onchange = draw; $('#m').onchange = load;
  $('#clr').onclick = () => { $('#q').value = ''; $('#cu').value = ''; $('#m').value = ''; $('#from').value = monthStart(); $('#to').value = today(); load(); };
  el.onclick = guard(async e => {
    const t = e.target.closest('[data-v],[data-p]'); if (!t) return;
    if (t.dataset.p) printPReturn(await api('/purchase-returns/' + t.dataset.p));
    if (t.dataset.v) { e.preventDefault(); const r = await api('/purchase-returns/' + t.dataset.v);
      modal('مرتجع شراء #' + r.id, `<p>المورد: ${esc(r.supplier)} — فاتورة الشراء: ${r.purchase_id ? '#' + r.purchase_id : '—'} — ${esc(String(r.created_at).slice(0, 16))}</p>
        <table><thead><tr><th>الصنف</th><th>الكمية</th><th>التكلفة</th></tr></thead><tbody>${r.items.map(i => `<tr><td>${esc(i.name)}</td><td>${num(i.qty)} ${esc(i.unit || '')}</td><td>${money(i.cost)}</td></tr>`).join('')}</tbody></table>
        <p>الإجمالي: <b>${money(r.total)}</b> — ${M[r.refund_method]}</p>`, null, '', { noFocus: true }); }
  });
  await load();
};
