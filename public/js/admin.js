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
    const cs = await api('/cloud/status').catch(() => null);
    if (cs) el.insertAdjacentHTML('beforeend', `<div class="panel" style="margin-top:16px"><h3>السحابة والاشتراك</h3><div class="body">
      <p style="margin-top:0">الحساب المرتبط: <b dir="ltr">${esc(sy.email || '—')}</b> — الاشتراك: <b>${({ ok: 'فعّال', expired: 'منتهٍ', inactive: 'موقوف', none: 'غير موجود', unknown: 'لم يُتحقق بعد', offline: 'أوفلاين' })[cs.reason] || 'غير معروف'}</b>${cs.plan ? ' (' + esc(cs.plan) + ')' : ''}${cs.end ? ' — ينتهي ' + esc(String(cs.end).slice(0, 10)) : ''}</p>
      <p style="font-size:13px;color:${cs.last_error ? '#dc2626' : '#64748b'}">${cs.last_error ? esc(cs.last_error) : cs.last_sync ? 'آخر مزامنة سحابية: ' + esc(String(cs.last_sync).replace('T', ' ').slice(0, 16)) + ' (UTC)' : 'لم تتم مزامنة سحابية بعد'} — بانتظار الرفع: ${num(cs.pending)}</p>
      <label class="sw"><span><b>قفل البرنامج عند انتهاء الاشتراك</b><small>تفعيل = يُسمح بالمعاينة والتصدير فقط عند الانتهاء. لا يُفعَّل إلا بعد التحقق من اشتراك فعّال.</small></span><input type="checkbox" id="cenf" ${cs.enforce ? 'checked' : ''}><i></i></label>
      <button type="button" class="btn" id="cchk">تحقق من الاشتراك</button> <button type="button" class="btn ok" id="csync">مزامنة الآن (رفع وسحب)</button></div></div>`);
    if (cs) {
      $('#cenf').onchange = guard(async e => { try { await api('/cloud/enforce', 'PUT', { on: e.target.checked }); toast('تم'); } catch (x) { e.target.checked = !e.target.checked; throw x; } });
      $('#cchk').onclick = guard(async () => { await api('/sync', 'PUT', syBody()); const r = await api('/cloud/check', 'POST'); toast('حالة الاشتراك: ' + r.reason); render(); });
      $('#csync').onclick = guard(async () => { await api('/sync', 'PUT', syBody()); const r = await api('/cloud/sync', 'POST'); toast(`رُفع ${r.pushed} وسُحب ${r.pulled}`); render(); });
    }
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

// ---------- users + permissions matrix ----------
const ROLE_COLORS = ['g-blue', 'g-green', 'g-orange', 'g-purple', 'g-cyan', 'g-rose', 'g-navy', 'g-amber'];
const refreshRoles = async () => { const r = await api('/roles'); state.roles = Object.fromEntries(r.roles.map(x => [x.key, x.label])); return r; };
pages.users = async function (el) {
  const [R, list, branches] = await Promise.all([api('/roles'), api('/users'), api('/branches')]);
  state.roles = Object.fromEntries(R.roles.map(x => [x.key, x.label]));
  const active = branches.filter(b => b.active);
  const roles = R.roles;
  const draft = Object.fromEntries(roles.map(r => [r.key, new Set(r.perms)]));
  const has = (rk, perm) => draft[rk].has('*') || draft[rk].has(perm);
  const roleSel = r => `<select name="role">${roles.map(x => `<option value="${x.key}" ${x.key === r ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
  const branchSelect = id => `<select name="branch_id">${active.map(b => `<option value="${b.id}" ${b.id === id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`;
  const catalog = R.catalog;
  const matrix = () => `<table class="pmx"><thead><tr><th>الصلاحية</th>${roles.map(r => `<th>${esc(r.label)}</th>`).join('')}</tr></thead><tbody>
    ${catalog.map(g => `<tr class="grp"><td colspan="${roles.length + 1}">${esc(g.group || g[0])}</td></tr>` +
      (g.items || g[1]).map(([k, l]) => `<tr><td>${esc(l)}</td>${roles.map(r => `<td><label class="sw mini"><input type="checkbox" data-r="${r.key}" data-p="${k}" ${has(r.key, k) ? 'checked' : ''} ${r.key === 'admin' ? 'disabled' : ''}><i></i></label></td>`).join('')}</tr>`).join('')).join('')}
    </tbody></table>`;
  el.innerHTML = `<div class="stats rolestats">
      ${roles.map((r, i) => `<div class="stat ${ROLE_COLORS[i % ROLE_COLORS.length]}"><div><div class="num">${num(r.users)}</div><div class="lbl">${esc(r.label)}</div><div class="sub">${r.key === 'admin' ? 'كل الصلاحيات' : num(r.perms.length) + ' صلاحية'}${r.builtin ? '' : ' · مخصص'}</div></div>${ICONS.shield || ''}</div>`).join('')}
      <div class="stat newrole" id="addrole"><div><div class="num">+</div><div class="lbl">دور جديد</div></div></div>
    </div>
    <div class="panel"><h3>جدول الصلاحيات</h3><div class="body">
      <div class="tablewrap">${matrix()}</div>
      <div class="toolbar" style="margin-top:12px"><button class="btn" id="savepm">حفظ الصلاحيات</button>
      ${roles.filter(r => !r.builtin).map(r => `<button class="btn sm sec" data-ren="${r.key}">إعادة تسمية «${esc(r.label)}»</button><button class="btn sm danger" data-delrole="${r.key}">حذف «${esc(r.label)}»</button>`).join('')}</div>
    </div></div>
    <div class="toolbar"><button class="btn" id="add">+ مستخدم جديد</button></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الدور</th><th>الفرع</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${list.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(state.roles[u.role] || u.role)}${u.custom ? ' <span class="badge amber">صلاحيات مخصصة</span>' : ''}</td><td>${esc(u.branch || '')}</td>
    <td><span class="badge ${u.active ? 'green' : 'red'}">${u.active ? 'فعال' : 'معطل'}</span></td>
    <td><button class="btn sm sec" data-e="${u.id}">تعديل</button> <button class="btn sm sec" data-up="${u.id}">صلاحيات</button></td></tr>`).join('')}</tbody></table></div></div>`;
  el.addEventListener('change', e => {
    const t = e.target; if (!t.dataset.p) return;
    t.checked ? draft[t.dataset.r].add(t.dataset.p) : draft[t.dataset.r].delete(t.dataset.p);
  });
  $('#savepm').onclick = guard(async () => {
    for (const r of roles) {
      if (r.key === 'admin') continue;
      const now = [...draft[r.key]].sort(), old = [...r.perms].sort();
      if (JSON.stringify(now) !== JSON.stringify(old)) await api('/roles/' + r.key, 'PUT', { label: r.label, perms: now });
    }
    toast('تم حفظ الصلاحيات'); render();
  });
  $('#addrole').onclick = () => modal('دور جديد', `<div class="field"><label>اسم الدور</label><input name="label" required></div>
    <div class="field"><label>نسخ الصلاحيات من</label>${roleSel('cashier').replace('name="role"', 'name="from"')}</div>`,
    async d => { const from = roles.find(x => x.key === d.from); await api('/roles', 'POST', { label: d.label, perms: from && from.key !== 'admin' ? from.perms : [] }); toast('تمت الإضافة'); render(); });
  el.onclick = e => {
    const t = e.target;
    if (t.dataset.ren) { const r = roles.find(x => x.key === t.dataset.ren);
      modal('إعادة تسمية', `<div class="field"><label>الاسم</label><input name="label" value="${esc(r.label)}" required></div>`,
        async d => { await api('/roles/' + r.key, 'PUT', { label: d.label, perms: r.perms }); toast('تم'); render(); }); return; }
    if (t.dataset.delrole) { const r = roles.find(x => x.key === t.dataset.delrole);
      confirmBox('حذف الدور «' + r.label + '»؟', async () => { await api('/roles/' + r.key, 'DELETE'); toast('تم الحذف'); render(); }); return; }
    if (t.dataset.up) {
      const u = list.find(x => x.id == t.dataset.up);
      const cur = new Set(u.effective.includes('*') ? ALLP(catalog) : u.effective);
      modal('صلاحيات مخصصة: ' + u.username, `<p class="muted">اختر الصلاحيات لهذا المستخدم فقط. «العودة لصلاحيات الدور» يلغي التخصيص.</p>` +
        catalog.map(g => `<h4>${esc(g.group || g[0])}</h4>` + (g.items || g[1]).map(([k, l]) => `<label class="sw"><span>${esc(l)}</span><input type="checkbox" name="p_${k}" ${cur.has(k) ? 'checked' : ''}><i></i></label>`).join('')).join('') +
        `<label class="sw"><span><b>العودة لصلاحيات الدور</b></span><input type="checkbox" name="reset" ${u.custom ? '' : 'checked'}><i></i></label>`,
        async d => {
          const perms = d.reset ? null : Object.keys(d).filter(k => k.startsWith('p_')).map(k => k.slice(2));
          await api('/users/' + u.id, 'PUT', { perms }); toast('تم الحفظ'); render();
        }, 'حفظ', { wide: true });
      return;
    }
    const id = t.dataset.e; if (!id) return;
    const u = list.find(x => x.id == id);
    modal('تعديل: ' + u.username, `
      <div class="field"><label>الاسم</label><input name="name" value="${esc(u.name)}" required></div>
      <div class="row"><div class="field"><label>الدور</label>${roleSel(u.role)}</div><div class="field"><label>الفرع</label>${branchSelect(u.branch_id)}</div></div>
      <div class="field"><label>الحالة</label><select name="active"><option value="1" ${u.active ? 'selected' : ''}>فعال</option><option value="0" ${!u.active ? 'selected' : ''}>معطل</option></select></div>
      <div class="field"><label>كلمة مرور جديدة (اتركها فارغة بدون تغيير)</label><input name="password" type="password"></div>`,
      async d => {
        const body = { name: d.name, role: d.role, branch_id: Number(d.branch_id), active: Number(d.active) };
        if (d.password) body.password = d.password;
        await api('/users/' + id, 'PUT', body); toast('تم الحفظ'); render();
      });
  };
  $('#add').onclick = () => modal('مستخدم جديد', `
    <div class="field"><label>الاسم</label><input name="name" required></div>
    <div class="field"><label>اسم المستخدم</label><input name="username" required></div>
    <div class="field"><label>كلمة المرور (6 أحرف على الأقل)</label><input name="password" type="password" minlength="6" required></div>
    <div class="row"><div class="field"><label>الدور</label>${roleSel('cashier')}</div><div class="field"><label>الفرع</label>${branchSelect(1)}</div></div>`,
    async d => { await api('/users', 'POST', d); toast('تمت الإضافة'); render(); });
};
const ALLP = cat => cat.flatMap(g => (g.items || g[1]).map(x => x[0]));


// ---------- owner: subscriptions panel (Supabase app_subscriptions, allowed by rpc is_owner) ----------
pages.subs = async function (el) {
  const list = await api('/cloud/subs');
  const now = Date.now();
  const st = r => !r.is_active ? ['red', 'موقوف'] : (r.end && new Date(r.end) <= now) ? ['red', 'منتهٍ'] : r.plan_type === 'trial' ? ['amber', 'تجريبي'] : ['green', 'فعّال'];
  const ymd = d => d ? String(d).slice(0, 10) : '—';
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="بحث بالمحل أو الهاتف أو المعرّف" style="max-width:320px"><span style="color:#64748b">${num(list.length)} مشترك</span></div>
    <div class="panel"><div class="tablewrap"><table><thead><tr><th>المحل</th><th>الهاتف</th><th>الخطة</th><th>ينتهي</th><th>الحالة</th><th></th></tr></thead><tbody id="tb">
    ${list.map(r => { const [c, l] = st(r); return `<tr data-s="${esc((r.shop_name + ' ' + r.phone_number + ' ' + r.user_id).toLowerCase())}"><td>${esc(r.shop_name || '—')}<div style="font-size:11px;color:#94a3b8" dir="ltr">${esc(String(r.user_id).slice(0, 8))}…</div></td><td dir="ltr">${esc(r.phone_number)}</td><td>${esc(r.plan_type)}</td><td>${ymd(r.end)}</td>
      <td><span class="badge ${c}">${l}</span></td>
      <td><button class="btn sm" data-x="30" data-u="${r.user_id}">+30 يوم</button> <button class="btn sm" data-x="365" data-u="${r.user_id}">+سنة</button> <button class="btn sm sec" data-c="${r.user_id}">تاريخ</button>
      <button class="btn sm ${r.is_active ? 'danger' : 'ok'}" data-t="${r.user_id}">${r.is_active ? 'إيقاف' : 'تفعيل'}</button></td></tr>`; }).join('')}</tbody></table></div></div>`;
  $('#q').oninput = e => { const v = e.target.value.trim().toLowerCase(); el.querySelectorAll('#tb tr').forEach(tr => tr.classList.toggle('hidden', v && !tr.dataset.s.includes(v))); };
  const patch = guard(async (u, body, msg) => { await api('/cloud/subs/' + u, 'PATCH', body); toast(msg); render(); });
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const get = id => list.find(r => r.user_id === id);
    if (b.dataset.x) { const r = get(b.dataset.u), base = Math.max(now, r.end ? new Date(r.end).getTime() : 0); patch(r.user_id, { end: new Date(base + Number(b.dataset.x) * 864e5).toISOString(), is_active: true }, 'تم التمديد'); }
    else if (b.dataset.t) { const r = get(b.dataset.t); confirmBox((r.is_active ? 'إيقاف' : 'تفعيل') + ' اشتراك «' + (r.shop_name || r.user_id) + '»؟', () => patch(r.user_id, { is_active: !r.is_active }, 'تم')); }
    else if (b.dataset.c) { const r = get(b.dataset.c); modal('تاريخ انتهاء مخصص', `<div class="field"><label>ينتهي في</label><input type="date" name="d" value="${ymd(r.end) === '—' ? '' : ymd(r.end)}" required></div>`, async d => { await api('/cloud/subs/' + r.user_id, 'PATCH', { end: d.d + 'T23:59:59Z', is_active: true }); toast('تم'); render(); }); }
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
