'use strict';
// ---------- settings + currencies ----------
pages.settings = async function (el) {
  const [s, currencies] = await Promise.all([api('/settings'), api('/currencies')]);
  el.innerHTML = `<div class="grid2"><form id="sf" style="display:contents"><div class="panel"><h3>${ICONS.branch} بيانات المتجر</h3><div class="body">
    <div class="field"><label>اسم المتجر</label><input name="store_name" value="${esc(s.store_name)}"></div>
    <div class="row"><div class="field"><label>العملة الأساسية</label><input name="currency" value="${esc(s.currency)}"></div>
    <div class="field"><label>حد تنبيه المخزون الافتراضي</label><input name="low_stock_default" type="number" min="0" value="${esc(s.low_stock_default)}"></div></div>
    <div class="row"><div class="field"><label>تنبيه انتهاء الصلاحية قبل (أيام)</label><input name="expiry_days" type="number" min="0" value="${esc(s.expiry_days)}"></div>
    <div class="field"><label>مفتاح الدولة لواتساب (مثال 970 أو 972 أو 962)</label><input name="phone_country_code" value="${esc(s.phone_country_code)}"></div></div>
    </div></div><div class="panel"><h3>${ICONS.receipt} فاتورة الكاشير</h3><div class="body">
    <div class="row"><div class="field"><label>عنوان المتجر (يظهر أسفل الفاتورة)</label><input name="store_address" value="${esc(s.store_address)}" placeholder="غزة - النصر - بجوار ..."></div>
    <div class="field"><label>رقم الجوال</label><input name="store_phone" value="${esc(s.store_phone)}"></div></div>
    <div class="row"><div class="field"><label>نص أسفل الفاتورة</label><input name="receipt_footer" value="${esc(s.receipt_footer)}"></div>
    <div class="field"><label>حجم ورق الطباعة</label><select name="receipt_paper"><option value="80" ${s.receipt_paper !== 'a5' ? 'selected' : ''}>طابعة حرارية 80mm</option><option value="a5" ${s.receipt_paper === 'a5' ? 'selected' : ''}>ورق A5</option></select></div></div>
    </div></div><div class="panel"><h3>${ICONS.barcode} الميزان الإلكتروني</h3><div class="body">
    <p style="color:#64748b;font-size:13px;margin:0 0 8px">باركود الميزان 13 رقماً: بادئة + رمز المنتج (PLU) + 5 أرقام للوزن أو السعر + رقم تحقق. اضبط البادئة حسب ميزانك (غالباً 20 إلى 29).</p>
    <div class="row"><div class="field"><label>بادئة باركود الميزان</label><input name="scale_prefix" value="${esc(s.scale_prefix)}" maxlength="3"></div>
    <div class="field"><label>الرقم المضمّن في الباركود</label><select name="scale_mode"><option value="weight" ${s.scale_mode !== 'price' ? 'selected' : ''}>الوزن (غرام)</option><option value="price" ${s.scale_mode === 'price' ? 'selected' : ''}>السعر</option></select></div></div>
    </div></div><div class="panel"><h3>${ICONS.box} المخزون</h3><div class="body">
    <label class="sw"><span><b>تطبيق حد الائتمان</b><small>تفعيل = منع البيع الآجل للعميل إذا تجاوز دينه حد الائتمان المحدد في بطاقته</small></span><input type="hidden" name="enforce_credit" value="0"><input type="checkbox" name="enforce_credit" value="1" ${s.enforce_credit === '1' ? 'checked' : ''}><i></i></label>
      <label class="sw"><span><b>تفعيل الضريبة على الفواتير</b><small>تُضاف النسبة على صافي الفاتورة بعد الخصم وتظهر على الإيصال</small></span><input type="hidden" name="tax_enabled" value="0"><input type="checkbox" name="tax_enabled" value="1" ${s.tax_enabled === '1' ? 'checked' : ''}><i></i></label>
      <div class="field"><label>نسبة الضريبة %</label><input name="tax_rate" type="number" min="0" max="100" step="0.01" value="${esc(s.tax_rate || '16')}"></div>
      <label class="sw"><span><b>السماح بالمخزون السالب</b><small>تفعيل = السماح بالبيع عند نفاد الكمية أو لمنتج بلا كمية (الافتراضي: ممنوع)</small></span><input type="hidden" name="allow_negative_stock" value="0"><input type="checkbox" name="allow_negative_stock" value="1" ${s.allow_negative_stock === '1' ? 'checked' : ''}><i></i></label>
    <button class="btn">حفظ الإعدادات</button></div></div></form>
    <div class="panel"><h3>إعدادات شاشة الكاش (POS)</h3><div class="body">
      <div class="field"><label>وضع البحث الافتراضي</label><select id="posmode"><option value="barcode">باركود</option><option value="name">بحث بالاسم</option></select></div>
      <div class="field"><label>لون خلفية شاشة الكاش</label><select id="posbg"><option value="dark">داكن (افتراضي)</option><option value="blue">أزرق داكن</option><option value="green">أخضر داكن</option><option value="purple">بنفسجي داكن</option><option value="light">فاتح</option></select></div>
      <p style="color:#64748b;font-size:12px">يُحفظ على هذا الجهاز فقط.</p></div></div>
    <div class="panel"><h3>العملات وأسعار الصرف</h3><div class="body">
      <p style="color:#64748b;font-size:13px;margin-top:0">سعر الصرف = كم ${esc(s.currency)} تساوي وحدة واحدة من العملة. مثال: دولار = 3.6</p>
      <table><thead><tr><th>الرمز</th><th>الاسم</th><th>السعر</th><th></th></tr></thead><tbody>
      ${currencies.map(c => `<tr><td>${esc(c.code)} ${esc(c.symbol)}</td><td>${esc(c.name)}</td><td>${num(c.rate)}</td><td style="white-space:nowrap"><button class="btn sm sec" data-e="${esc(c.code)}">تعديل</button> <button class="btn sm danger" data-d="${esc(c.code)}">حذف</button></td></tr>`).join('') || '<tr><td class="empty" colspan="4">لا توجد عملات إضافية</td></tr>'}</tbody></table>
      <button class="btn" id="addc" style="margin-top:10px">+ عملة</button></div></div></div>`;
  $('#posmode').value = lsGet('pos_mode', 'barcode'); $('#posbg').value = lsGet('pos_bg', 'dark');
  $('#posmode').onchange = e => { lsSet('pos_mode', e.target.value); toast('تم الحفظ'); };
  $('#posbg').onchange = e => { lsSet('pos_bg', e.target.value); toast('تم الحفظ'); };
  const sy = await api('/sync').catch(() => null);
  if (sy) {
    el.insertAdjacentHTML('beforeend', `<div class="panel" style="margin-top:16px"><h3>لوحة المالك على الجوال (مزامنة)</h3><div class="body">
      <p style="color:#64748b;font-size:13px;margin-top:0">يرفع البرنامج نسخة للقراءة فقط (مبيعات، أرباح، ديون، مخزون) إلى حسابك على Supabase، وتفتحها من الجوال عبر صفحة لوحة المالك. لا تُعدَّل أي بيانات من الجوال.</p>
      <form id="syf"><div class="row"><div class="field"><label>رابط Supabase</label><input name="url" dir="ltr" value="${esc(sy.url)}" placeholder="https://xxxx.supabase.co"></div>
      <div class="field"><label>المفتاح العام (publishable)</label><input name="key" dir="ltr" value="${esc(sy.key)}"></div></div>
      <div class="row"><div class="field"><label>البريد الإلكتروني (حساب المزامنة)</label><input name="email" dir="ltr" value="${esc(sy.email)}"></div>
      <div class="field"><label>كلمة المرور ${sy.has_password ? '(محفوظة، اتركها فارغة للإبقاء عليها)' : ''}</label><input name="password" type="password" dir="ltr" autocomplete="new-password"></div></div>
      <label class="sw"><span><b>رفع تلقائي كل 5 دقائق</b></span><input type="checkbox" name="auto" ${sy.auto ? 'checked' : ''}><i></i></label>
      <p id="sst" style="font-size:13px;color:${sy.last_error ? '#dc2626' : '#64748b'}">${sy.last_error ? esc(sy.last_error) : sy.last_sync ? 'آخر رفع ناجح: ' + esc(sy.last_sync.replace('T', ' ').slice(0, 16)) + ' (UTC)' : 'لم يتم الرفع بعد'}</p>
      <button class="btn">حفظ</button> <button type="button" class="btn ok" id="syrun">رفع الآن</button> <button type="button" class="btn" id="syimp" style="background:#7c3aed">استيراد من الجوال (فواتير وسندات ومصاريف)</button> <button type="button" class="btn sec" id="syinsp">فحص بيانات الجوال</button> <a class="btn sec" href="/owner.html" target="_blank">فتح لوحة المالك</a></form></div></div>`);
    const syBody = () => { const f = new FormData($('#syf')); return { url: f.get('url'), key: f.get('key'), email: f.get('email'), password: f.get('password'), auto: f.get('auto') === 'on' }; };
    $('#syf').onsubmit = guard(async e => { e.preventDefault(); await api('/sync', 'PUT', syBody()); toast('تم الحفظ'); render(); });
    $('#syimp').onclick = guard(async () => {
      await api('/sync', 'PUT', syBody());
      const r = await api('/sync/import', 'POST', { apply: false });
      const sk = r.skipped;
      const parts = [
        r.sales && `${r.sales} فاتورة مبيعات (${money(r.sales_total)})`, r.purchases && `${r.purchases} فاتورة مشتريات (${money(r.purchases_total)})`,
        r.receipts && `${r.receipts} سند قبض (${money(r.receipts_total)})`, r.expenses && `${r.expenses} مصروف (${money(r.expenses_total)})`,
        r.supplier_payments && `${r.supplier_payments} سند صرف لموردين (${money(r.supplier_total)})`].filter(Boolean);
      if (!parts.length) return toast(`لا يوجد جديد للاستيراد (مستورد سابقاً: ${sk.already}، مرتجعات غير مستوردة: ${sk.returns}، أخرى: ${sk.other})`);
      const created = [r.new_products && `${r.new_products} منتج`, r.new_customers && `${r.new_customers} عميل`, r.new_suppliers && `${r.new_suppliers} مورد`].filter(Boolean);
      confirmBox(`سيتم استيراد من الجوال: ${parts.join(' • ')}.${created.length ? ' وسيُنشأ تلقائياً: ' + created.join('، ') + '.' : ''} غير مستورد: مرتجعات ${sk.returns}، أخرى ${sk.other}.${r.taxed_invoices ? ` تنبيه: ${r.taxed_invoices} فاتورة فيها ضريبة وتُسجَّل بإجماليها.` : ''} كل سجل يُستورد مرة واحدة فقط. خذ نسخة من data.db أولاً. متابعة؟`,
        async () => {
          const x = await api('/sync/import', 'POST', { apply: true });
          toast(`تم الاستيراد: ${x.sales} مبيعات، ${x.purchases} مشتريات، ${x.receipts} سند قبض، ${x.expenses} مصروف`);
          if (x.diffs_count) setTimeout(() => modal(`فروقات أرصدة عن الجوال (${x.diffs_count})`, `<p style="font-size:13px;color:#64748b">غالباً سببها أرصدة افتتاحية أو مرتجعات في الجوال لم تُستورد.</p><table><thead><tr><th>الحساب</th><th>في الجوال</th><th>هنا</th></tr></thead><tbody>${x.diffs.map(f => `<tr><td>${esc(f.kind)}: ${esc(f.name)}</td><td>${money(f.phone)}</td><td>${money(f.here)}</td></tr>`).join('')}</tbody></table>`, null), 300);
        });
    });
    $('#syinsp').onclick = guard(async () => { await api('/sync', 'PUT', syBody()); const r = await api('/sync/inspect'); modal('بيانات تطبيق الجوال (قراءة فقط)', `<pre dir="ltr" style="white-space:pre-wrap;font-size:12px;max-height:60vh;overflow:auto;text-align:left">${esc(JSON.stringify(r, null, 2))}</pre>`, null); });
    $('#syrun').onclick = guard(async () => { await api('/sync', 'PUT', syBody()); const r = await api('/sync/run', 'POST'); toast(`تم الرفع: ${r.invoices} فاتورة، ${r.accounts} حساب`); render(); });
  }
  $('#sf').onsubmit = guard(async e => {
    e.preventDefault();
    state.settings = await api('/settings', 'PUT', Object.fromEntries(new FormData(e.target)));
    toast('تم حفظ الإعدادات'); render();
  });
  const form = c => `<div class="row"><div class="field"><label>الرمز (USD)</label><input name="code" value="${esc(c.code || '')}" ${c.code ? 'readonly' : ''} required></div>
    <div class="field"><label>الرمز المختصر</label><input name="symbol" value="${esc(c.symbol || '')}" placeholder="$"></div></div>
    <div class="field"><label>الاسم</label><input name="name" value="${esc(c.name || '')}" required></div>
    <div class="field"><label>سعر الصرف مقابل ${esc(s.currency)}</label><input name="rate" type="number" step="0.0001" min="0.0001" value="${c.rate ?? ''}" required></div>`;
  $('#addc').onclick = () => modal('عملة جديدة', form({}), async d => { await api('/currencies', 'POST', d); toast('تم الحفظ'); render(); });
  el.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const c = currencies.find(x => x.code === b.dataset.e); modal('تعديل عملة', form(c), async d => { await api('/currencies', 'POST', d); toast('تم الحفظ'); render(); }); });
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => confirmBox('حذف هذه العملة؟ الفواتير السابقة لن تتأثر.', async () => { await api('/currencies/' + encodeURIComponent(b.dataset.d), 'DELETE'); toast('تم الحذف'); render(); }));
};

// ---------- users ----------
const ROLE_HELP = {
  admin: 'كل الصلاحيات',
  accountant: 'التقارير والفواتير والمرتجعات والمشتريات والمصاريف والشيكات والديون',
  warehouse: 'المنتجات والمشتريات والسيريال والتحويل بين الفروع وطباعة الباركود',
  cashier: 'نقطة البيع والعملاء وعرض الفواتير وتسديد الديون',
};
pages.users = async function (el) {
  const [list, branches] = await Promise.all([api('/users'), api('/branches')]);
  const active = branches.filter(b => b.active);
  const roleSel = r => `<select name="role">${Object.entries(state.roles).map(([k, v]) => `<option value="${k}" ${k === r ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const branchSelect = id => `<select name="branch_id">${active.map(b => `<option value="${b.id}" ${b.id === id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`;
  el.innerHTML = `<div class="toolbar"><button class="btn" id="add">+ مستخدم جديد</button></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الصلاحية</th><th>الفرع</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${list.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(state.roles[u.role] || u.role)}</td><td>${esc(u.branch || '')}</td>
    <td><span class="badge ${u.active ? 'green' : 'red'}">${u.active ? 'فعال' : 'معطل'}</span></td>
    <td><button class="btn sm sec" data-e="${u.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div></div>
    <div class="panel"><h3>مستويات الصلاحيات</h3><div class="body">${Object.entries(state.roles).map(([k, v]) => `<p><b>${esc(v)}:</b> ${esc(ROLE_HELP[k] || '')}</p>`).join('')}</div></div>`;
  $('#add').onclick = () => modal('مستخدم جديد', `
    <div class="field"><label>الاسم</label><input name="name" required></div>
    <div class="field"><label>اسم المستخدم</label><input name="username" required></div>
    <div class="field"><label>كلمة المرور (6 أحرف على الأقل)</label><input name="password" type="password" minlength="6" required></div>
    <div class="row"><div class="field"><label>الصلاحية</label>${roleSel('cashier')}</div><div class="field"><label>الفرع</label>${branchSelect(1)}</div></div>`,
    async d => { await api('/users', 'POST', d); toast('تمت الإضافة'); render(); });
  el.onclick = e => {
    const id = e.target.dataset.e; if (!id) return;
    const u = list.find(x => x.id == id);
    modal('تعديل: ' + u.username, `
      <div class="field"><label>الاسم</label><input name="name" value="${esc(u.name)}" required></div>
      <div class="row"><div class="field"><label>الصلاحية</label>${roleSel(u.role)}</div><div class="field"><label>الفرع</label>${branchSelect(u.branch_id)}</div></div>
      <div class="field"><label>الحالة</label><select name="active"><option value="1" ${u.active ? 'selected' : ''}>فعال</option><option value="0" ${!u.active ? 'selected' : ''}>معطل</option></select></div>
      <div class="field"><label>كلمة مرور جديدة (اتركها فارغة بدون تغيير)</label><input name="password" type="password"></div>`,
      async d => {
        const body = { name: d.name, role: d.role, branch_id: Number(d.branch_id), active: Number(d.active) };
        if (d.password) body.password = d.password;
        await api('/users/' + id, 'PUT', body); toast('تم الحفظ'); render();
      });
  };
};

// ---------- branches ----------
pages.branches = async function (el) {
  const list = await api('/branches');
  el.innerHTML = `<div class="toolbar"><button class="btn" id="add">+ فرع جديد</button></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>#</th><th>الاسم</th><th>العنوان</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${list.map(b => `<tr><td>${b.id}</td><td>${esc(b.name)}</td><td>${esc(b.address)}</td><td><span class="badge ${b.active ? 'green' : 'red'}">${b.active ? 'فعال' : 'معطل'}</span></td>
    <td><button class="btn sm sec" data-e="${b.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div></div>
    <p style="color:#64748b">كل الفروع تعمل على نفس الخادم، فالبيانات متزامنة فورياً. لكل فرع مخزونه ومبيعاته ومصاريفه الخاصة، والعملاء والموردون مشتركون. استخدم "تحويل بين الفروع" لنقل البضاعة.</p>`;
  const form = b => `<div class="field"><label>اسم الفرع</label><input name="name" value="${esc(b.name || '')}" required></div>
    <div class="field"><label>العنوان</label><input name="address" value="${esc(b.address || '')}"></div>
    ${b.id ? `<div class="field"><label>الحالة</label><select name="active"><option value="1" ${b.active ? 'selected' : ''}>فعال</option><option value="0" ${!b.active ? 'selected' : ''}>معطل</option></select></div>` : ''}`;
  $('#add').onclick = () => modal('فرع جديد', form({}), async d => { await api('/branches', 'POST', d); toast('تمت الإضافة'); lastRoute = null; state.user = null; render(); });
  el.onclick = e => {
    const id = e.target.dataset.e; if (!id) return;
    const b = list.find(x => x.id == id);
    modal('تعديل فرع', form(b), async d => { await api('/branches/' + id, 'PUT', { name: d.name, address: d.address, active: Number(d.active ?? 1) }); toast('تم الحفظ'); state.user = null; render(); });
  };
};

// ---------- audit log ----------
pages.audit = async function (el) {
  const users = await api('/users');
  el.innerHTML = `<div class="toolbar"><div><label>المستخدم</label><select id="u"><option value="">الكل</option>${users.map(u => `<option value="${esc(u.username)}">${esc(u.username)}</option>`).join('')}</select></div>
    <div><label>من</label><input type="date" id="from" value="${today()}"></div><div><label>إلى</label><input type="date" id="to" value="${today()}"></div>
    <div class="grow"><label>بحث</label><input id="q" placeholder="بحث في العملية أو التفاصيل"></div><button class="btn" id="go" style="align-self:end">عرض</button></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>الوقت</th><th>المستخدم</th><th>الفرع</th><th>العملية</th><th>التفاصيل</th><th>النتيجة</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const load = guard(async () => {
    const qs = new URLSearchParams({ from: $('#from').value, to: $('#to').value, q: $('#q').value, ...($('#u').value ? { user: $('#u').value } : {}) });
    const rows = await api('/audit?' + qs);
    $('#tb').innerHTML = rows.length ? rows.map(a => `<tr><td style="white-space:nowrap">${esc(a.created_at)}</td><td>${esc(a.username)}</td><td>${esc(a.branch || '')}</td><td>${esc(a.action)}</td>
      <td class="audit-d">${esc(a.details)}</td><td>${a.status >= 400 ? `<span class="badge red">فشل ${a.status}</span>` : '<span class="badge green">نجح</span>'}</td></tr>`).join('')
      : '<tr><td class="empty" colspan="6">لا توجد سجلات</td></tr>';
  });
  $('#go').onclick = load; $('#q').onkeydown = e => { if (e.key === 'Enter') load(); };
  await load();
};
