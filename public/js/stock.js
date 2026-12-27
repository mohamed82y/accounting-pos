// ---------- stock: categories, stock vouchers (in / out / stocktake adjustment) ----------
pages.categories = async function (el) {
  const canEdit = hasPerm('products.edit');
  const load = guard(async () => {
    const list = await api('/categories');
    $('#cats').innerHTML = list.length ? list.map(c => `<div class="catcard"><div><b>${esc(c.name)}</b><small>${num(c.count)} صنف</small></div>
      ${canEdit ? `<div><button class="btn sm sec" data-e="${esc(c.name)}">تعديل</button> <button class="btn sm danger" data-d="${esc(c.name)}">حذف</button></div>` : ''}</div>`).join('') : '<p style="color:#64748b">لا توجد فئات بعد</p>';
  });
  el.innerHTML = `<div class="toolbar">${canEdit ? '<button class="btn" id="addc">+ فئة جديدة</button>' : ''}</div><div class="catgrid" id="cats"></div>`;
  $('#cats').onclick = e => {
    const n = e.target.dataset.e, d = e.target.dataset.d;
    if (n) modal('تعديل الفئة', `<div class="field"><label>اسم الفئة</label><input name="name" value="${esc(n)}" required></div>`, guard(async x => { await api('/categories/' + encodeURIComponent(n), 'PUT', x); toast('تم الحفظ'); load(); }));
    if (d) confirmBox(`حذف الفئة «${d}»؟ ستُفرَّغ فئة أصنافها ولا تُحذف الأصناف.`, guard(async () => { await api('/groups/' + encodeURIComponent(d), 'DELETE'); toast('تم الحذف'); load(); }));
  };
  if (canEdit) $('#addc').onclick = () => modal('فئة جديدة', '<div class="field"><label>اسم الفئة</label><input name="name" required></div>', guard(async x => { await api('/groups', 'POST', x); toast('تمت الإضافة'); load(); }));
  await load();
};

const SV_KIND = { in: 'سند إدخال', out: 'سند إخراج', adjust: 'تسوية جرد' };
pages.stkvouchers = async function (el) {
  const canEdit = hasPerm('products.edit');
  el.innerHTML = `<div class="toolbar"><div><label>من</label><input type="date" id="from" value="${fromDay()}"></div><div><label>إلى</label><input type="date" id="to" value="${toDay()}"></div>
    <div><label>نوع الحركة</label><select id="kind"><option value="">الكل</option>${Object.entries(SV_KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <button class="btn sec" id="go" style="align-self:end">عرض</button><span style="flex:1"></span>
    ${canEdit ? '<a class="btn" href="#/stkin" style="align-self:end;background:#16a34a">+ سند إدخال</a><a class="btn danger" href="#/stkout" style="align-self:end">+ سند إخراج</a><a class="btn sec" href="#/stkadj" style="align-self:end">+ تسوية جرد</a>' : ''}</div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>النوع</th><th>عدد الأصناف</th><th>الكمية (صافي)</th><th>القيمة (تكلفة)</th><th>المستخدم</th><th>ملاحظات</th><th></th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const load = guard(async () => {
    const rows = await api(`/stock-vouchers?from=${$('#from').value}&to=${$('#to').value}&kind=${$('#kind').value}`);
    $('#tb').innerHTML = rows.length ? rows.map(r => `<tr><td>${r.id}</td><td>${esc(r.created_at.slice(0, 16))}</td><td><span class="badge ${r.kind === 'in' ? 'green' : r.kind === 'out' ? 'red' : 'amber'}">${SV_KIND[r.kind]}</span></td><td>${r.items}</td><td>${num(r.qty)}</td><td>${money(r.value)}</td><td>${esc(r.user || '')}</td><td>${esc(r.note)}</td><td><button class="btn sm sec" data-v="${r.id}">عرض</button></td></tr>`).join('')
      : '<tr><td class="empty" colspan="9">لا توجد سندات</td></tr>';
  });
  $('#go').onclick = load; $('#kind').onchange = load;
  $('#tb').onclick = guard(async e => {
    const id = e.target.dataset.v; if (!id) return;
    const v = await api('/stock-vouchers/' + id);
    modal(`${SV_KIND[v.kind]} #${v.id}`, `<p style="color:#64748b">${esc(v.created_at.slice(0, 16))} ${v.note ? '· ' + esc(v.note) : ''}</p><table><thead><tr><th>الصنف</th><th>قبل</th><th>التغيير</th><th>ملاحظة</th></tr></thead><tbody>${v.items.map(i => `<tr><td>${esc(i.name)}</td><td>${num(i.before_qty)}</td><td style="color:${i.qty >= 0 ? '#15803d' : '#b91c1c'}">${i.qty > 0 ? '+' : ''}${num(i.qty)}</td><td>${esc(i.note || '')}</td></tr>`).join('')}</tbody></table>`, null);
  });
  await load();
};

// shared screen for in / out / adjust vouchers
function stockVoucherPage(kind) {
  return async function (el) {
    const products = (await api('/products')).filter(p => !p.track_serial), lines = [];
    const adj = kind === 'adjust', title = SV_KIND[kind];
    el.innerHTML = `<div class="grid2" style="grid-template-columns:2fr 1fr;align-items:start"><div class="panel"><h3>${title}</h3><div class="body">
      <div class="row"><div class="field"><label>التاريخ</label><input value="${toDay()}" disabled></div><div class="field"><label>ملاحظات عامة</label><input id="vnote" placeholder="السبب / البيان"></div></div>
      <div class="field"><label>إضافة صنف (باركود أو اسم)</label><input id="vq" list="vlist" placeholder="امسح الباركود أو اكتب الاسم ثم Enter" autofocus><datalist id="vlist">${products.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist></div>
      <div class="tablewrap"><table><thead><tr><th>#</th><th>الصنف</th><th>الباركود</th><th>المتوفر</th><th>${adj ? 'الكمية الفعلية (الجرد)' : 'الكمية'}</th><th>ملاحظة</th><th></th></tr></thead><tbody id="vl"></tbody></table></div></div></div>
      <div class="panel"><h3>ملخص السند</h3><div class="body"><div class="totals"><div><span>عدد الأصناف</span><b id="sn">0</b></div><div><span>${adj ? 'صافي الفرق' : 'إجمالي الكميات'}</span><b id="sq">0</b></div></div>
      <button class="btn ok" id="vsave" style="width:100%;margin-top:12px">حفظ السند</button><a class="btn sec" href="#/stkvouchers" style="display:block;text-align:center;margin-top:8px">رجوع</a></div></div></div>`;
    const draw = () => {
      $('#vl').innerHTML = lines.length ? lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.p.name)}</td><td>${esc(l.p.barcode || '')}</td><td>${num(l.p.qty)} ${esc(l.p.base_unit)}</td>
        <td><input type="number" step="any" min="0" value="${l.qty}" data-q="${i}" style="width:110px"></td><td><input value="${esc(l.note)}" data-n="${i}"></td><td><button class="btn sm danger" data-r="${i}">×</button></td></tr>`).join('') : '<tr><td class="empty" colspan="7">أضف أصنافاً</td></tr>';
      $('#sn').textContent = lines.length; $('#sq').textContent = num(adj ? lines.reduce((a, l) => a + (Number(l.qty) - l.p.qty), 0) : lines.reduce((a, l) => a + Number(l.qty || 0), 0));
    };
    const add = v => {
      v = v.trim().toLowerCase(); if (!v) return;
      const p = products.find(x => (x.barcode || '').toLowerCase() === v) || products.find(x => x.name.toLowerCase() === v) || products.find(x => x.name.toLowerCase().includes(v));
      if (!p) return toast('لا يوجد صنف مطابق', true);
      const ex = lines.find(l => l.p.id === p.id); if (ex && !adj) ex.qty = Number(ex.qty) + 1; else if (!ex) lines.push({ p, qty: adj ? p.qty : 1, note: '' });
      draw();
    };
    $('#vq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add($('#vq').value); $('#vq').value = ''; } };
    $('#vq').onchange = () => { if ($('#vq').value) { add($('#vq').value); $('#vq').value = ''; } };
    $('#vl').oninput = e => { const t = e.target.dataset; if (t.q != null) { lines[t.q].qty = e.target.value; $('#sq').textContent = num(adj ? lines.reduce((a, l) => a + (Number(l.qty) - l.p.qty), 0) : lines.reduce((a, l) => a + Number(l.qty || 0), 0)); } if (t.n != null) lines[t.n].note = e.target.value; };
    $('#vl').onclick = e => { if (e.target.dataset.r != null) { lines.splice(e.target.dataset.r, 1); draw(); } };
    $('#vsave').onclick = guard(async () => {
      if (!lines.length) throw new Error('أضف أصنافاً للسند');
      const r = await api('/stock-vouchers', 'POST', { kind, note: $('#vnote').value, items: lines.map(l => ({ product_id: l.p.id, qty: Number(l.qty), note: l.note })) });
      toast(`تم حفظ ${title} #${r.id}`); location.hash = '#/stkvouchers';
    });
    draw();
  };
}
pages.stkin = stockVoucherPage('in'); pages.stkout = stockVoucherPage('out'); pages.stkadj = stockVoucherPage('adjust');
