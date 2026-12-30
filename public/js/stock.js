// ---------- stock: categories, stock vouchers (in / out / stocktake adjustment) ----------
pages.categories = async function (el) {
  const canEdit = hasPerm('products.edit');
  const load = guard(async () => {
    const list = await api('/categories'); $('#ccount').innerHTML = `<b>${num(list.length)}</b> فئة`;
    $('#cats').innerHTML = list.length ? list.map(c => `<div class="catcard"><div class="cathead"><span class="cico">${ICONS.tag || ''}</span><div><b>${esc(c.name)}</b><small>${num(c.count)} صنف</small></div></div>
      ${canEdit ? `<div class="catact"><button class="btn sm sec cedit" data-e="${esc(c.name)}">${ICONS.edit || ''} تعديل</button><button class="btn sm danger cdel" data-d="${esc(c.name)}" title="حذف">${ICONS.trash || '🗑'}</button></div>` : ''}</div>`).join('') : '<p style="color:#64748b">لا توجد فئات بعد</p>';
  });
  el.innerHTML = `<div class="catbar">${canEdit ? '<button class="btn" id="addc">+ فئة جديدة</button>' : '<span></span>'}<span class="catcount" id="ccount"></span></div><div class="catgrid" id="cats"></div>`;
  $('#cats').onclick = e => {
    const bt = e.target.closest('[data-e],[data-d]'); if (!bt) return; const n = bt.dataset.e, d = bt.dataset.d;
    if (n) modal('تعديل الفئة', `<div class="field"><label>اسم الفئة</label><input name="name" value="${esc(n)}" required></div>`, guard(async x => { await api('/categories/' + encodeURIComponent(n), 'PUT', x); toast('تم الحفظ'); load(); }));
    if (d) confirmBox(`حذف الفئة «${d}»؟ ستُفرَّغ فئة أصنافها ولا تُحذف الأصناف.`, guard(async () => { await api('/groups/' + encodeURIComponent(d), 'DELETE'); toast('تم الحذف'); load(); }));
  };
  if (canEdit) $('#addc').onclick = () => modal('فئة جديدة', '<div class="field"><label>اسم الفئة</label><input name="name" required></div>', guard(async x => { await api('/groups', 'POST', x); toast('تمت الإضافة'); load(); }));
  await load();
};

const SV_KIND = { in: 'سند إدخال', out: 'سند إخراج', adjust: 'تسوية جرد' };
pages.stkvouchers = async function (el) {
  const canEdit = hasPerm('products.edit');
  el.innerHTML = `<div class="svbar no-print"><div class="svfilter"><select id="kind"><option value="">كل الحركات</option>${Object.entries(SV_KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <button class="btn sec" id="go">${ICONS.filter || ''} تصفية</button>
    <input type="date" id="from" value="${monthStart()}" title="من"><input type="date" id="to" value="${today()}" title="إلى"></div>
    <div class="svact">${canEdit ? '<a class="btn" href="#/stkin" style="background:#15803d">+ سند إدخال</a><a class="btn danger" href="#/stkout">+ سند إخراج</a><a class="btn sec" href="#/stkadj">جرد</a>' : ''}</div></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>رقم السند</th><th>النوع</th><th>التاريخ</th><th>عدد الأصناف</th><th>المستخدم</th><th>ملاحظات</th><th>إجراءات</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const load = guard(async () => {
    const rows = await api(`/stock-vouchers?from=${$('#from').value}&to=${$('#to').value}&kind=${$('#kind').value}`);
    $('#tb').innerHTML = rows.length ? rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${{ in: 'IN', out: 'OUT', adjust: 'ADJ' }[r.kind]}-${String(r.id).padStart(6, '0')}</b></td><td><span class="badge ${r.kind === 'in' ? 'green' : r.kind === 'out' ? 'red' : 'amber'}">${SV_KIND[r.kind]}</span></td><td>${esc(r.created_at.slice(0, 16))}</td><td>${r.items}</td><td>${esc(r.user || '')}</td><td>${esc(r.note)}</td><td><button class="btn sm sec" data-v="${r.id}">عرض</button></td></tr>`).join('')
      : '<tr><td class="empty" colspan="8">لا توجد سندات تسوية مخزون</td></tr>';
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
    const stype = { in: 'إدخال مباشر للمخزون', out: 'إخراج مباشر من المخزون', adjust: 'تسوية جرد' }[kind];
    el.innerHTML = `<div class="svpage"><div class="svmain">
      <div class="panel"><div class="body"><div class="row"><div class="field"><label>تاريخ السند *</label><input type="date" value="${today()}" disabled></div><div class="field"><label>نوع السند</label><input value="${stype}" disabled></div></div>
      <div class="field"><label>ملاحظات عامة</label><input id="vnote" placeholder="سبب التسوية أو أي ملاحظة عامة..."></div></div></div>
      <div class="panel"><div class="body"><div class="row"><div class="field"><label>بحث بالباركود</label><div class="qrow"><input id="vq" placeholder="امسح أو اكتب الباركود ثم Enter..." autofocus><button type="button" class="btn sec qadd" id="vqb">+</button></div></div>
      <div class="field"><label>بحث بالاسم</label><div class="qrow"><input id="vn" list="vlist" placeholder="ابحث عن الصنف بالاسم أو الباركود..."><button type="button" class="btn sec qadd" id="vnb">+</button></div><datalist id="vlist">${products.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist></div></div></div></div>
      <div class="panel"><h3>الأصناف داخل السند <small style="font-weight:400;color:#64748b">أضف صنفاً أو أكثر ثم احفظ السند</small></h3><div class="tablewrap"><table><thead><tr><th>#</th><th>الصنف</th><th>الباركود</th><th>المتوفر</th><th>الوحدة</th><th>${adj ? 'الكمية الفعلية (الجرد)' : 'الكمية'}</th><th>ملاحظة</th><th>حذف</th></tr></thead><tbody id="vl"></tbody></table></div></div></div>
      <div class="svside panel"><div class="body"><div class="svsum"><b>${title}</b><div>عدد الأصناف <b id="sn">0</b></div><div>${adj ? 'صافي الفرق' : 'إجمالي الكميات'} <b id="sq">0</b></div></div>
      <button class="btn ${kind === 'out' ? 'danger' : 'ok'}" id="vsave" style="width:100%;margin-top:10px">${ICONS.save || ''} حفظ السند</button><a class="btn sec" href="#/stkvouchers" style="display:block;text-align:center;margin-top:8px">رجوع ${ICONS.back || "→"}</a></div></div></div>`;
    const draw = () => {
      $('#vl').innerHTML = lines.length ? lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.p.name)}</td><td>${esc(l.p.barcode || '')}</td><td>${num(l.p.qty)}</td><td>${esc(l.p.base_unit)}</td>
        <td><input type="number" step="any" min="0" value="${l.qty}" data-q="${i}" style="width:110px"></td><td><input value="${esc(l.note)}" data-n="${i}"></td><td><button class="btn sm danger" data-r="${i}">×</button></td></tr>`).join('') : '<tr><td class="empty" colspan="8">أضف أصنافاً</td></tr>';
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
    $('#vn').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add($('#vn').value); $('#vn').value = ''; } };
    $('#vn').onchange = () => { if ($('#vn').value) { add($('#vn').value); $('#vn').value = ''; } };
    $('#vqb').onclick = () => { add($('#vq').value); $('#vq').value = ''; $('#vq').focus(); };
    $('#vnb').onclick = () => { add($('#vn').value); $('#vn').value = ''; $('#vn').focus(); };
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
