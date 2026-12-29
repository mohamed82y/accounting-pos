// ---------- full two-column invoice screens: new sale / new purchase ----------
function invoiceScreen(kind) {
  const isQuote = kind === 'quote', isPR = kind === 'preturn', isSale = kind === 'sale' || isQuote, showExp = kind === 'sale' || kind === 'purchase';
  const pageName = { sale: 'newsale', purchase: 'newpurchase', quote: 'newquote', preturn: 'newpreturn' }[kind];
  return async function (el) {
    const showDisc = !isPR && (!isSale || hasPerm('discount'));
    const [products, parties] = await Promise.all([api('/products'), api(isSale ? '/customers' : '/suppliers')]);
    const purchases = isPR ? await api('/purchases') : [];
    const S = state.settings, taxRate = isSale && S.tax_enabled === '1' ? Number(S.tax_rate || 0) : 0, cur = S.currency || '';
    const byId = new Map(products.map(p => [p.id, p]));
    const lines = []; let pm = isPR ? 'rcredit' : 'cash';
    const TIERS = [['price', 'أساسي'], ['price_wholesale', 'جملة'], ['price_a', 'سعر A'], ['price_b', 'سعر B']];
    const XF = [['bank_app', 'تطبيق بنك'], ['wallet', 'محفظة جوال'], ['paypal', 'PayPal']];
    const RPM = [['rcredit', 'خصم من رصيد المورد', 'tag'], ['rcash', 'استرداد نقدي للصندوق', 'cash'], ['rbank', 'تحويل للبنك', 'bank_app']];
    const PM = [['cash', 'كاش', 'cash'], ['credit', isSale ? 'دين (آجل)' : 'دين (آجل)', 'tag'], ['card', 'فيزا', 'card'], ['mixed', 'كاش + فيزا', 'mixed'], ['transfer', 'تحويل', 'bank_app']];
    const unitsOf = p => [{ name: p.base_unit, factor: 1 }, ...p.units];
    const baseAmt = (p, u) => {
      const tier = isSale ? ($('#tier') ? $('#tier').value : 'price') : null;
      if (!isSale) return Math.round(p.cost * u.factor * 10000) / 10000;
      if (u.factor === 1) return Number(p[tier]) > 0 ? Number(p[tier]) : p.price;
      return u.price > 0 ? u.price : Math.round(p.price * u.factor * 100) / 100;
    };
    el.innerHTML = `<div class="inv">
      <div class="inv-main">
        <div class="panel"><h3>${{ sale: 'بيانات فاتورة البيع', purchase: 'بيانات فاتورة الشراء', quote: 'بيانات عرض السعر', preturn: 'بيانات مرتجع الشراء' }[kind]}</h3><div class="body">
          <div class="row" style="grid-template-columns:repeat(4,1fr)">
            <div class="field"><label>${isSale ? 'العميل' : 'المورد'}${isSale ? '' : ' *'}</label><select id="party">${isSale ? '<option value="">زبون نقدي</option>' : '<option value="">-- اختر المورد --</option>'}${parties.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
            <div class="field"><label>تاريخ الفاتورة</label><input type="date" id="date" value="${today()}"></div>
            <div class="field"><label>الفرع / المخزن</label><input value="${esc((state.branch || {}).name || 'الفرع الرئيسي')}" disabled></div>
            ${isPR ? '<div class="field"><label>فاتورة الشراء الأصلية (اختياري)</label><select id="orig"><option value="">-- بدون --</option></select></div>' : ''}
            ${isSale ? `<div class="field"><label>نوع التسعير</label><select id="tier">${TIERS.map(t => `<option value="${t[0]}">${t[1]}</option>`).join('')}</select></div>` : isPR ? '' : '<div class="field"><label>ملاحظات</label><input id="note" maxlength="200"></div>'}
          </div>
          ${isSale || isPR ? `<div class="row" style="grid-template-columns:${isQuote ? '1fr 220px' : '1fr'}"><div class="field"><label>ملاحظات</label><input id="note" maxlength="200"></div>${isQuote ? '<div class="field"><label>صالح حتى</label><input type="date" id="valid"></div>' : ''}</div>` : ''}
        </div></div>
        <div class="panel"><div class="body">
          <div class="row" style="grid-template-columns:1fr 1fr">
            <div class="field"><label>بحث بالباركود (Enter)</label><div class="qrow"><input id="bcq" placeholder="امسح الباركود أو اكتبه">${hasPerm('products.edit') ? '<button type="button" class="btn sm qadd" title="إضافة صنف جديد">+</button>' : ''}</div></div>
            <div class="field" style="position:relative"><label>بحث بالاسم</label><div class="qrow"><input id="nmq" placeholder="اكتب اسم الصنف..." autocomplete="off">${hasPerm('products.edit') ? '<button type="button" class="btn sm qadd" title="إضافة صنف جديد">+</button>' : ''}</div><div id="sugg" class="sugg hidden"></div></div>
          </div>
        </div>
        <div class="tablewrap"><table><thead><tr><th>#</th><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>${isSale ? 'السعر' : 'التكلفة'}</th>${showDisc ? '<th>الخصم</th>' : ''}<th>الإجمالي</th>${showExp ? `<th>${kind === 'sale' ? 'الصلاحية' : 'تاريخ الصلاحية'}</th>` : ''}<th></th></tr></thead><tbody id="lb"></tbody></table></div></div>
      </div>
      <div class="inv-side"><div class="panel"><h3>ملخص الفاتورة</h3><div class="body">
        <div class="sumrow"><span>المجموع الفرعي</span><b id="s_sub">0.00</b></div>
        ${isPR ? '' : `<div class="row" style="grid-template-columns:1fr 90px;align-items:end;${isSale && !hasPerm('discount') ? 'display:none' : ''}"><div class="field"><label>خصم على الفاتورة</label><input id="disc" type="number" min="0" step="0.01" value="0"></div><div class="field"><label>&nbsp;</label><select id="disct"><option value="amt">${esc(cur)}</option><option value="pct">%</option></select></div></div>
        <div class="sumrow"><span>الخصم</span><b id="s_disc">0.00</b></div>`}
        ${isSale ? `<div class="sumrow ${taxRate ? '' : 'hidden'}"><span>الضريبة (${num(taxRate)}%)</span><b id="s_tax">0.00</b></div>` : ''}
        <div class="sumrow big"><span>الإجمالي</span><b id="s_tot">0.00</b></div>
        ${isQuote ? '' : `<div class="sumrow"><span>${isPR ? 'المسترد (نقداً / بنكاً)' : 'المدفوع'}</span><b id="s_paid">0.00</b></div>
        <div class="sumrow"><span>${isPR ? 'يُخصم من رصيد المورد' : 'المتبقي'}</span><b id="s_rem">0.00</b></div>
        <label style="font-weight:700;margin:12px 0 6px;display:block">${isPR ? 'طريقة استرداد المبلغ' : 'طريقة الدفع'}</label>`}
        <div class="paybtns inv-pay ${isPR ? 'pr3' : ''} ${isQuote ? 'hidden' : ''}" id="ipay">${(isPR ? RPM : PM).map(([k, v, ic]) => `<button type="button" class="paybtn pb-${k} ${k === pm ? 'on' : ''}" data-m="${k}"><span class="pi pi-${ic}"></span>${v}</button>`).join('')}</div>
        <div id="pfields" style="margin-top:10px"></div>
        <button class="btn ok" id="save" style="width:100%;margin-top:12px;padding:12px">${{ sale: 'حفظ الفاتورة', purchase: 'حفظ الفاتورة', quote: 'حفظ عرض السعر', preturn: 'حفظ المرتجع' }[kind]}</button>
        <button class="btn sec" id="cancel" type="button" style="width:100%;margin-top:8px">إلغاء</button>
      </div></div></div></div>`;
    const dyn = () => {
      const f = $('#pfields'), old = {};
      f.querySelectorAll('input,select').forEach(i => { old[i.id] = i.value; });
      const amt = (id, label, ph = '') => `<div class="field"><label>${label}</label><input id="${id}" type="number" min="0" step="0.01" placeholder="${ph}"></div>`;
      const ref = (id, label, ph) => `<div class="field"><label>${label}</label><input id="${id}" maxlength="60" placeholder="${ph || ''}"></div>`;
      if (isQuote) { f.innerHTML = ''; return; }
      if (isPR) { f.innerHTML = pm === 'rcredit' ? '<p class="hint">يُخصم كامل المبلغ من الرصيد المستحق للمورد (لا يتجاوز رصيده الحالي).</p>' : amt('p_paid', 'المبلغ المسترد (يُترك فارغاً = الكامل، والباقي يُخصم من رصيد المورد)') + (pm === 'rbank' ? ref('p_ref', 'رقم العملية / اسم البنك') : ''); for (const [k, v] of Object.entries(old)) if ($('#' + k)) $('#' + k).value = v; f.querySelectorAll('input,select').forEach(i => { i.oninput = i.onchange = sync; }); return; }
      f.innerHTML = pm === 'cash' ? amt('p_paid', 'المدفوع الآن (يُترك فارغاً للدفع الكامل)')
        : pm === 'credit' ? amt('p_paid', 'المدفوع الآن (يُترك فارغاً = كامل المبلغ دين)', '0') + `<p class="hint">${isSale ? 'يتطلب اختيار عميل' : 'المتبقي يُسجَّل ذمة للمورد'}</p>`
        : pm === 'card' ? ref('p_ref', 'رقم المرجع / آخر 4 أرقام', 'xxxx-1234')
        : pm === 'mixed' ? amt('p_cash', 'مبلغ الكاش (يذهب للصندوق)') + amt('p_card', 'مبلغ الفيزا (يذهب للبنك)') + ref('p_ref', 'رقم مرجع الفيزا', 'xxxx-1234')
        : `<div class="field"><label>نوع التحويل</label><select id="p_xf">${XF.map(x => `<option value="${x[0]}">${x[1]}</option>`).join('')}</select></div>${ref('p_op', 'رقم العملية')}${ref('p_bank', 'اسم البنك')}${amt('p_paid', 'المبلغ المحوَّل (يُترك فارغاً = الكامل)')}`;
      for (const [k, v] of Object.entries(old)) if ($('#' + k)) $('#' + k).value = v;
      f.querySelectorAll('input,select').forEach(i => { i.oninput = i.onchange = sync; });
    };
    const val = id => ($('#' + id) ? $('#' + id).value.trim() : '');
    const totals = () => {
      const sub = Math.round(lines.reduce((a, l) => a + Math.max(l.qty * l.price - l.disc, 0), 0) * 100) / 100;
      const dv = isPR ? 0 : Math.max(Number($('#disc').value) || 0, 0), disc = isPR ? 0 : Math.round(Math.min($('#disct').value === 'pct' ? sub * Math.min(dv, 100) / 100 : dv, sub) * 100) / 100;
      const tax = Math.round((sub - disc) * taxRate) / 100, total = Math.round((sub - disc + tax) * 100) / 100;
      let paid, cashPart = 0;
      if (isPR) paid = pm === 'rcredit' ? 0 : val('p_paid') === '' ? total : Number(val('p_paid')) || 0;
      else if (pm === 'mixed') { cashPart = Number(val('p_cash')) || 0; paid = cashPart + (Number(val('p_card')) || 0); }
      else if (pm === 'credit') paid = val('p_paid') === '' ? 0 : Number(val('p_paid')) || 0;
      else if (pm === 'cash' || pm === 'transfer') paid = val('p_paid') === '' ? total : Number(val('p_paid')) || 0;
      else paid = total;
      paid = Math.round(Math.min(Math.max(paid, 0), total) * 100) / 100;
      return { sub, disc, tax, total, paid, cashPart: Math.min(cashPart, paid), rem: Math.round((total - paid) * 100) / 100 };
    };
    const sync = () => {
      lines.forEach((l, i) => { const c = $(`[data-tot="${i}"]`); if (c) c.textContent = money(Math.max(l.qty * l.price - l.disc, 0)); });
      const t = totals();
      $('#s_sub').textContent = money(t.sub); if ($('#s_disc')) $('#s_disc').textContent = money(t.disc); if ($('#s_tax')) $('#s_tax').textContent = money(t.tax);
      $('#s_tot').textContent = money(t.total);
      if ($('#s_paid')) { $('#s_paid').textContent = money(t.paid); $('#s_rem').textContent = money(t.rem); $('#s_rem').style.color = t.rem > 0 ? '#dc2626' : '#16a34a'; }
    };
    const draw = () => {
      $('#lb').innerHTML = lines.length ? lines.map((l, i) => {
        const p = byId.get(l.pid);
        return `<tr><td>${i + 1}</td><td>${esc(l.name)}${l.serials ? ` <span class="badge amber">${l.serials.length} سيريال</span>` : ''}</td>
          <td>${p.units.length ? `<select data-u="${i}">${unitsOf(p).map(u => `<option ${u.name === l.unit ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : esc(l.unit)}</td>
          <td><input type="number" min="0.001" step="any" value="${l.qty}" data-f="qty" data-i="${i}" ${l.serials ? 'readonly' : ''} style="width:64px"></td>
          <td><input type="number" min="0" step="0.01" value="${l.price}" data-f="price" data-i="${i}" style="width:78px"></td>
          ${showDisc ? `<td><input type="number" min="0" step="0.01" value="${l.disc}" data-f="disc" data-i="${i}" style="width:64px"></td>` : ''}
          <td><b data-tot="${i}"></b></td>
          ${showExp ? `<td>${kind === 'sale' ? `<small>${esc(p.expiry_date || '—')}</small>` : `<input type="date" value="${esc(l.expiry || '')}" data-f="expiry" data-i="${i}">`}</td>` : ''}
          <td><button class="btn sm danger" data-del="${i}" type="button">×</button></td></tr>`;
      }).join('') : '<tr><td class="empty" colspan="${7 + (showDisc ? 1 : 0) + (showExp ? 1 : 0)}">ابحث بالباركود أو الاسم لإضافة الأصناف</td></tr>';
      sync();
    };
    const add = async p => {
      const ex = lines.find(l => l.pid === p.id && !l.serials);
      if (isSale && p.track_serial) return toast('المنتجات ذات السيريال تُباع من شاشة الكاش', true);
      if (isPR && p.track_serial) return toast('المنتجات ذات السيريال غير مدعومة في مرتجع الشراء', true);
      if (ex) ex.qty = Math.round((ex.qty + 1) * 1000) / 1000;
      else {
        const u = unitsOf(p)[0], line = { pid: p.id, name: p.name, unit: u.name, factor: 1, qty: 1, price: baseAmt(p, u), disc: 0, expiry: '' };
        if (kind === 'purchase' && p.track_serial) {
          const s = await new Promise(res => { const bg = modal('أرقام السيريال: ' + p.name, '<p style="font-size:13px;color:#64748b">رقم في كل سطر — عدد الأسطر = الكمية</p><div class="field"><textarea name="s" rows="6" dir="ltr" style="width:100%"></textarea></div>', async d => { res([...new Set(String(d.s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean))]); }, 'تأكيد'); });
          if (!s.length) return; line.serials = s; line.qty = s.length;
        }
        lines.push(line);
      }
      draw();
    };
    const findBarcode = c => products.find(p => p.barcode === c || p.plu === c) || products.find(p => p.units.some(u => u.barcode === c));
    // quick "+" : add a new product without leaving the invoice
    el.querySelectorAll('.qadd').forEach(b => b.onclick = () => {
      const seed = ($('#nmq').value || '').trim();
      modal('إضافة صنف جديد', `<div class="field"><label>اسم الصنف</label><input name="name" value="${esc(seed)}" required></div>
        <div class="field"><label>الباركود</label><div class="qrow"><input name="barcode" id="qbc" value="${esc(/^\d{4,}$/.test(($('#bcq').value || '').trim()) ? $('#bcq').value.trim() : '')}"><button type="button" class="btn sec sm" id="qgen">توليد</button></div></div>
        <div class="row">${hasPerm('see_cost') ? '<div class="field"><label>سعر التكلفة</label><input name="cost" type="number" step="0.0001" min="0" value="0"></div>' : ''}<div class="field"><label>سعر البيع</label><input name="price" type="number" step="0.01" min="0" value="0"></div></div>
        <div class="row"><div class="field"><label>الوحدة</label><input name="base_unit" value="قطعة"></div><div class="field"><label>الكمية الحالية</label><input name="qty" type="number" step="any" min="0" value="0"></div></div>`,
        async d => {
          const r = await api('/products', 'POST', { ...d, cost: Number(d.cost) || 0, price: Number(d.price) || 0, qty: Number(d.qty) || 0, units: [] });
          const fresh = await api('/products'); products.splice(0, products.length, ...fresh); byId.clear(); fresh.forEach(p => byId.set(p.id, p));
          const np = byId.get(r.id); toast('تمت إضافة الصنف'); $('#nmq').value = ''; $('#sugg').classList.add('hidden'); if (np) await add(np);
        });
      const g = $('#qgen'); if (g) g.onclick = guard(async () => { $('#qbc').value = (await api('/barcode/next')).barcode; });
    });
    $('#bcq').onkeydown = e => {
      if (e.key !== 'Enter') return; e.preventDefault(); const c = e.target.value.trim(); if (!c) return;
      const p = findBarcode(c); e.target.value = ''; if (!p) return toast('لا يوجد منتج بهذا الباركود', true);
      const u = p.units.find(x => x.barcode === c); add(p).then(() => { if (u) { const l = lines.find(x => x.pid === p.id); if (l) { l.unit = u.name; l.factor = u.factor; l.price = baseAmt(p, u); draw(); } } });
    };
    $('#nmq').oninput = e => {
      const q = e.target.value.trim().toLowerCase(), box = $('#sugg');
      if (!q) return box.classList.add('hidden');
      const r = products.filter(p => p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q)).slice(0, 8);
      box.innerHTML = r.map(p => `<div data-p="${p.id}">${esc(p.name)} <small>${isSale ? money(p.price) : money(p.cost)} · المتوفر ${num(p.qty)}</small></div>`).join('') || '<div><small>لا نتائج</small></div>';
      box.classList.remove('hidden');
    };
    $('#nmq').onkeydown = e => { if (e.key === 'Enter') { const f = $('#sugg [data-p]'); if (f) { e.preventDefault(); f.click(); } } };
    $('#sugg').onclick = e => { const d = e.target.closest('[data-p]'); if (!d) return; add(byId.get(Number(d.dataset.p))); $('#nmq').value = ''; $('#sugg').classList.add('hidden'); $('#nmq').focus(); };
    $('#lb').oninput = e => { const i = e.target.dataset.i, f = e.target.dataset.f; if (f == null) return; lines[i][f] = f === 'expiry' ? e.target.value : Math.max(Number(e.target.value) || 0, 0); sync(); };
    $('#lb').onchange = e => {
      if (e.target.dataset.u != null) { const l = lines[e.target.dataset.u], p = byId.get(l.pid), u = unitsOf(p).find(x => x.name === e.target.value); l.unit = u.name; l.factor = u.factor; l.price = baseAmt(p, u); draw(); }
    };
    $('#lb').onclick = e => { const d = e.target.closest('[data-del]'); if (d) { lines.splice(Number(d.dataset.del), 1); draw(); } };
    if (isPR) {
      const fillOrig = () => { const sid = Number($('#party').value); $('#orig').innerHTML = '<option value="">-- بدون --</option>' + purchases.filter(p => p.supplier_id === sid).map(p => `<option value="${p.id}">#${p.id} — ${esc(String(p.created_at).slice(0, 10))} — ${money(p.total)}</option>`).join(''); };
      $('#party').onchange = fillOrig;
      $('#orig').onchange = guard(async () => {
        lines.length = 0; if (!$('#orig').value) return draw();
        for (const i of await api(`/purchases/${$('#orig').value}/returnable`)) {
          const p = byId.get(i.product_id); if (!p || i.left_base <= 0) continue;
          lines.push({ pid: p.id, name: p.name, unit: i.unit || p.base_unit, factor: i.factor, qty: Math.round(i.left_base / i.factor * 1000) / 1000, price: i.cost, disc: 0, expiry: '' });
        }
        draw(); if (!lines.length) toast('لا توجد كميات متبقية للإرجاع في هذه الفاتورة', true);
      });
      const pf = state.preturnFrom; state.preturnFrom = null;
      if (pf) { $('#party').value = String(pf.supplier_id); fillOrig(); $('#orig').value = String(pf.purchase_id); $('#orig').onchange(); }
    }
    if (isSale) $('#tier').onchange = () => { for (const l of lines) { const p = byId.get(l.pid), u = unitsOf(p).find(x => x.name === l.unit); l.price = baseAmt(p, u); } draw(); };
    if (!isPR) $('#disc').oninput = $('#disct').onchange = sync;
    $('#ipay').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; pm = b.dataset.m; document.querySelectorAll('#ipay .paybtn').forEach(x => x.classList.toggle('on', x === b)); dyn(); sync(); };
    $('#cancel').onclick = () => confirmBox('إلغاء الفاتورة ومسح كل ما أُدخل؟', () => pages[pageName](el));
    $('#save').onclick = guard(async () => {
      if (!lines.length) return toast('أضف أصنافاً للفاتورة', true);
      const partyId = $('#party').value, t = totals();
      if (!isSale && !partyId) return toast('اختر المورد', true);
      if (isPR) {
        const r = await api('/purchase-returns', 'POST', { supplier_id: Number(partyId), purchase_id: $('#orig').value || null, date: $('#date').value, note: $('#note').value.trim(),
          refund_method: { rcredit: 'credit', rcash: 'cash', rbank: 'bank' }[pm], refund_amount: t.paid, pay_ref: val('p_ref'), items: lines.map(l => ({ product_id: l.pid, qty: l.qty, unit: l.unit, cost: l.price })) });
        toast('تم حفظ مرتجع الشراء'); try { printPReturn(await api('/purchase-returns/' + r.id)); } catch { }
        return pages[pageName](el);
      }
      if (isQuote) {
        const r = await api('/quotes', 'POST', { customer_id: partyId || null, tier: $('#tier').value, date: $('#date').value, note: $('#note').value.trim(), valid_until: $('#valid').value || null, discount: t.disc,
          items: lines.map(l => ({ product_id: l.pid, qty: l.qty, unit: l.unit, factor: l.factor, price: l.price, discount: l.disc })) });
        toast('تم حفظ عرض السعر #' + r.id); try { printQuote(await api('/quotes/' + r.id)); } catch { }
        return pages[pageName](el);
      }
      if (t.rem > 0.001 && isSale && !partyId) return toast('البيع الآجل يتطلب اختيار عميل', true);
      const methodReal = pm === 'credit' ? 'cash' : pm === 'transfer' ? val('p_xf') : pm;
      const ref = pm === 'transfer' ? [val('p_bank'), val('p_op')].filter(Boolean).join(' - ') : val('p_ref');
      const body = { discount: t.disc, paid: t.paid, pay_method: methodReal, cash_part: t.cashPart, pay_ref: ref, date: $('#date').value, note: $('#note').value.trim(),
        items: lines.map(l => ({ product_id: l.pid, qty: l.qty, unit: l.unit, [isSale ? 'price' : 'cost']: l.price, discount: l.disc, ...(isSale ? {} : { expiry_date: l.expiry || null, serials: l.serials })})) };
      if (isSale) body.customer_id = partyId || null; else body.supplier_id = Number(partyId);
      const r = await api(isSale ? '/sales' : '/purchases', 'POST', body);
      toast(isSale ? 'تم حفظ فاتورة البيع' : 'تم حفظ فاتورة الشراء');
      if (isSale) { showReceiptById(r.id); } else if (r.id) { try { const p = await api('/purchases/' + r.id); printPurchase(p); } catch { } }
      pages[pageName](el);
    });
    dyn(); draw();
  };
}
function printPurchase(p) {
  printHtml(`<h2>فاتورة شراء #${p.id}</h2><p>المورد: ${esc(p.supplier)} — التاريخ: ${esc(String(p.created_at).slice(0, 16))}</p>
    <table><thead><tr><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>التكلفة</th><th>الإجمالي</th></tr></thead><tbody>${p.items.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td><td>${num(i.qty)}</td><td>${money(i.cost)}</td><td>${money(i.qty * i.cost)}</td></tr>`).join('')}</tbody></table>
    <p>خصم الفاتورة: ${money(p.discount || 0)} — الإجمالي: <b>${money(p.total)}</b> — المدفوع: ${money(p.paid)} — المتبقي: ${money(p.total - p.paid)}</p>`, 'فاتورة شراء #' + p.id, 'table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:5px}');
}
const PRINT_CSS = 'table{width:100%;border-collapse:collapse;margin:8px 0}th,td{border:1px solid #999;padding:5px}';
function printQuote(q) {
  printHtml(`<h2>عرض سعر #${q.id}</h2><p>العميل: ${esc(q.customer)} — التاريخ: ${esc(String(q.created_at).slice(0, 10))}${q.valid_until ? ' — صالح حتى: ' + esc(q.valid_until) : ''}</p>
    <table><thead><tr><th>#</th><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>السعر</th><th>الخصم</th><th>الإجمالي</th></tr></thead><tbody>${q.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td><td>${num(i.qty)}</td><td>${money(i.price)}</td><td>${money(i.line_disc)}</td><td>${money(i.qty * i.price - i.line_disc)}</td></tr>`).join('')}</tbody></table>
    <p>المجموع: ${money(q.subtotal)} — خصم: ${money(q.discount)}${q.tax > 0 ? ' — ضريبة: ' + money(q.tax) : ''} — الإجمالي: <b>${money(q.total)}</b></p>${q.note ? '<p>ملاحظات: ' + esc(q.note) + '</p>' : ''}<p style="color:#666;font-size:12px">هذا العرض لا يُعدّ فاتورة ولا يؤثر على المخزون أو الحسابات.</p>`, 'عرض سعر #' + q.id, PRINT_CSS);
}
function printPReturn(r) {
  const m = { credit: 'خصم من رصيد المورد', cash: 'استرداد نقدي', bank: 'تحويل للبنك' }[r.refund_method];
  printHtml(`<h2>مرتجع شراء #${r.id}</h2><p>المورد: ${esc(r.supplier)} — التاريخ: ${esc(String(r.created_at).slice(0, 16))}${r.purchase_id ? ' — فاتورة الشراء #' + r.purchase_id : ''}</p>
    <table><thead><tr><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>التكلفة</th><th>الإجمالي</th></tr></thead><tbody>${r.items.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td><td>${num(i.qty)}</td><td>${money(i.cost)}</td><td>${money(i.qty * i.cost)}</td></tr>`).join('')}</tbody></table>
    <p>الإجمالي: <b>${money(r.total)}</b> — طريقة الاسترداد: ${m}${r.cash_refund + r.bank_refund > 0 ? ' (' + money(r.cash_refund + r.bank_refund) + ')' : ''}${r.pay_ref ? ' — ' + esc(r.pay_ref) : ''}</p>`, 'مرتجع شراء #' + r.id, PRINT_CSS);
}
pages.newquote = invoiceScreen('quote');
pages.newpreturn = invoiceScreen('preturn');
pages.newsale = invoiceScreen('sale');

pages.newpurchase = invoiceScreen('purchase');
