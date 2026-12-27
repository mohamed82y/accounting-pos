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
  el.innerHTML = `<div class="toolbar no-print"><input class="grow" id="q" placeholder="بحث بالمورد أو الرقم أو الملاحظة"><select id="m"><option value="">كل الطرق</option>${Object.entries(M).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <input type="date" id="from" value="${fromDay()}"><input type="date" id="to" value="${toDay()}"><button class="btn sec" id="go">عرض</button><button class="btn sec" id="prt">طباعة</button><a class="btn" href="#/newpreturn">+ مرتجع شراء جديد</a></div>
    <div id="sum"></div><div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>المورد</th><th>فاتورة الشراء</th><th>الإجمالي</th><th>طريقة الاسترداد</th><th>المسترد فعلياً</th><th>ملاحظات</th><th class="no-print"></th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  let list = [];
  const draw = () => {
    const tot = list.reduce((a, r) => a + r.total, 0), ref = list.reduce((a, r) => a + r.cash_refund + r.bank_refund, 0);
    $('#sum').innerHTML = `<div class="stats">${bigCard('g-blue', num(list.length), 'عدد المرتجعات', 'book')}${bigCard('g-rose', money(tot), 'إجمالي المرتجع', 'up')}${bigCard('g-green', money(ref), 'مسترد نقداً / بنكاً', 'down')}${bigCard('g-orange', money(tot - ref), 'مخصوم من أرصدة الموردين', 'tag')}</div>`;
    $('#tb').innerHTML = list.length ? list.map(r => `<tr><td>${r.id}</td><td>${esc(r.created_at.slice(0, 16))}</td><td>${esc(r.supplier)}</td><td>${r.purchase_id ? '#' + r.purchase_id : '—'}</td><td><b>${money(r.total)}</b></td><td>${M[r.refund_method]}</td><td>${money(r.cash_refund + r.bank_refund)}</td><td>${esc(r.note || '')}</td>
      <td class="no-print"><button class="btn sm sec" data-p="${r.id}">طباعة</button></td></tr>`).join('') : '<tr><td class="empty" colspan="9">لا توجد مرتجعات شراء</td></tr>';
  };
  const load = guard(async () => { list = await api(`/purchase-returns?q=${encodeURIComponent($('#q').value)}&method=${$('#m').value}&from=${$('#from').value}&to=${$('#to').value}`); draw(); });
  $('#go').onclick = load; $('#q').oninput = load; $('#m').onchange = load; $('#prt').onclick = () => window.print();
  $('#tb').onclick = guard(async e => { const b = e.target.closest('[data-p]'); if (b) printPReturn(await api('/purchase-returns/' + b.dataset.p)); });
  load();
};
