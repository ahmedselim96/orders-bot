import { supabase, esc, toast, arabicError } from './supabaseClient.js';

// صفحة «الإعدادات»: رسوم الفلفلمنت + رفع أوردرات قديمة من إكسل (لأي فلفلمنت)

const SOURCES = [
  ['shopzy', 'شوبزي'],
  ['fulfly', 'فلفلي'],
  ['taager', 'تاجر'],
  ['safqa', 'صفقة'],
  ['other', 'فلفلمنت تاني'],
];
const SOURCE_LABEL = { ...Object.fromEntries(SOURCES), noqta: 'نقطة', easyorders: 'إيزي أوردرز', manual: 'يدوي', sheet: 'شيت' };

const STATUS_LABEL = {
  delivered: 'اتسلّم', returned: 'مرتجع / مرفوض', cancelled: 'ملغي', in_progress: 'في الشحن / التجهيز',
  confirmed: 'متأكد', pending: 'جديد / مستني', on_hold: 'مؤجل', unknown: 'مش هيتحسب',
};

// الحقول اللي بنحتاجها من الملف، والكلمات اللي بنتعرّف بيها على العمود تلقائي
const FIELDS = [
  { key: 'external_id', label: 'رقم الأوردر', req: true, hints: ['رقم الاوردر', 'رقم الأوردر', 'رقم الطلب', 'order id', 'order number', 'order no', 'كود', 'code', 'id'] },
  { key: 'date', label: 'تاريخ الأوردر', req: true, hints: ['تاريخ الإنشاء', 'تاريخ الانشاء', 'تاريخ الطلب', 'تاريخ الاوردر', 'created', 'date', 'التاريخ'] },
  { key: 'status', label: 'الحالة', req: false, hints: ['الحالة', 'حالة الطلب', 'حالة الاوردر', 'status'] },
  { key: 'total', label: 'إجمالي اللي العميل دفعه (شامل الشحن)', req: true, hints: ['السعر الكلي بالشحن', 'الإجمالي', 'الاجمالي', 'المطلوب تحصيله', 'total', 'cod', 'قيمة الاوردر'] },
  { key: 'shipping', label: 'الشحن (اللي الفلفلمنت بيخصمه)', req: false, hints: ['سعر الشحن', 'الشحن', 'مصاريف الشحن', 'shipping'] },
  { key: 'products', label: 'المنتجات', req: true, hints: ['المنتجات', 'المنتج', 'products', 'product', 'items'] },
  { key: 'qty', label: 'عدد القطع', req: false, hints: ['عدد القطع', 'الكمية', 'qty', 'quantity'] },
  { key: 'governorate', label: 'المحافظة', req: false, hints: ['المحافظة', 'المدينة', 'governorate', 'city'] },
  { key: 'name', label: 'اسم العميل', req: false, hints: ['اسم المستلم', 'اسم العميل', 'العميل', 'customer', 'name'] },
  { key: 'phone', label: 'الهاتف', req: false, hints: ['الهاتف  1', 'الهاتف 1', 'الهاتف', 'رقم الهاتف', 'موبايل', 'phone', 'mobile'] },
];

function money(v) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('ar-EG', { maximumFractionDigits: 0 }) + ' ج';
}

function norm(s) {
  return String(s ?? '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
}

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.\-]/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// تاريخ مصري: يوم/شهر/سنة. بنرجّع ISO على توقيت القاهرة الظهر عشان اليوم ما يتزحلقش
function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  let y, m, d;
  if (v instanceof Date && !Number.isNaN(v.getTime())) { y = v.getFullYear(); m = v.getMonth(); d = v.getDate(); }
  else if (typeof v === 'number') { const dt = new Date(Math.round((v - 25569) * 86400000)); y = dt.getUTCFullYear(); m = dt.getUTCMonth(); d = dt.getUTCDate(); }
  else {
    const s = String(v).trim();
    let r;
    if ((r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { y = +r[1]; m = +r[2] - 1; d = +r[3]; }
    else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) { d = +r[1]; m = +r[2] - 1; y = +r[3] < 100 ? 2000 + +r[3] : +r[3]; }
    else if ((r = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*[\s-,]+(\d{4})/))) { d = +r[1]; m = MONTHS[r[2].toLowerCase()]; y = +r[3]; }
    else if ((r = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/))) { m = MONTHS[r[1].toLowerCase()]; d = +r[2]; y = +r[3]; }
    else return null;
  }
  if (m === undefined || !(m >= 0 && m <= 11) || !(d >= 1 && d <= 31) || !(y > 2000 && y < 2100)) return null;
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}T12:00:00+02:00`;
}

// «2x مسلك الاحواض-,1x ملمع الخشب-» أو «مسلك الاحواض × 2» أو اسم بس
function parseProducts(text, qtyFallback) {
  const s = String(text ?? '').trim();
  if (!s) return [];
  const parts = s.split(/\n|,|،|\||\+|؛|;/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    let r, name, q = 1;
    if ((r = p.match(/^(\d+)\s*[xX×*]\s*(.+)$/))) { q = +r[1]; name = r[2]; }
    else if ((r = p.match(/^(.+?)\s*[xX×*]\s*(\d+)$/))) { name = r[1]; q = +r[2]; }
    else if ((r = p.match(/^(.+?)\s*\((\d+)\)$/))) { name = r[1]; q = +r[2]; }
    else name = p;
    name = name.replace(/[-–\s]+$/g, '').replace(/^[-–\s]+/g, '').trim();
    if (name) out.push({ product_code: name, product_name: name, quantity: q });
  }
  if (out.length === 1 && parts.length === 1 && !/\d\s*[xX×*]|[xX×*]\s*\d/.test(s) && qtyFallback > 1) out[0].quantity = qtyFallback;
  return out;
}

function guessStatus(raw) {
  const s = norm(raw);
  if (!s) return 'unknown';
  if (/مرتجع|رفض|رجع|return|reject|back/.test(s)) return 'returned';
  if (/الغاء|الغي|ملغ|cancel/.test(s)) return 'cancelled';
  if (/توصيل|تسليم|اتسلم|سلم|delivered|done|complete|محصل/.test(s)) return 'delivered';
  if (/شحن|طريق|تجهيز|ship|transit|prepar/.test(s)) return 'in_progress';
  if (/مؤجل|تاجيل|postpon|hold/.test(s)) return 'on_hold';
  if (/تاكيد|confirm/.test(s)) return 'confirmed';
  if (/جديد|انتظار|new|pending|wait/.test(s)) return 'pending';
  return 'unknown';
}

export async function renderSetup(container, workspace) {
  container.innerHTML = '<div class="loading">جاري التحميل…</div>';
  const [fs, imp] = await Promise.all([
    supabase.from('fulfillment_settings').select('*').eq('workspace_id', workspace.id),
    supabase.rpc('imported_orders_summary', { p_workspace: workspace.id }),
  ]);
  if (fs.error) { container.innerHTML = ''; return toast(arabicError(fs.error), true); }
  const settings = Object.fromEntries((fs.data || []).map((r) => [r.source, r]));
  const imported = imp.data || [];

  container.innerHTML = `
    <section class="card">
      <h2>⚙️ رسوم الفلفلمنت</h2>
      <p class="muted">اكتب رسوم كل فلفلمنت بتشتغل معاه، عشان ربح الأوردرات المرفوعة يتحسب صح. نقطة بتتحسب لوحدها من محفظتها الفعلية، فمش محتاجة إعدادات.</p>
      <div class="fs-pick">
        <label>الفلفلمنت <select id="fs-source">${SOURCES.map(([k, l]) => `<option value="${k}">${l}${settings[k] ? ' ✓' : ''}</option>`).join('')}</select></label>
      </div>
      <form id="fs-form" class="form ledger-form"></form>
    </section>

    <section class="card">
      <h2>📥 رفع أوردرات قديمة</h2>
      <p class="muted">لو كنت شغال مع فلفلمنت قبل ما تربط السيستم (أو لسه شغال معاه ومفيش ربط)، صدّر أوردراتك منه إكسل وارفعها هنا. الأوردرات بتتضاف للوحة مع الجديد. ولو رفعت نفس الملف تاني، الأوردرات بتتحدّث مش بتتكرر.</p>
      <div class="ledger-form"><div class="lf-grid">
        <label>الفلفلمنت<select id="imp-source">${SOURCES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label>ملف الأوردرات (xlsx أو csv)<input type="file" id="imp-file" accept=".xlsx,.xls,.csv" /></label>
      </div></div>
      <div id="imp-area"></div>
    </section>

    <section class="card">
      <h2>📦 الأوردرات المرفوعة</h2>
      ${imported.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>الفلفلمنت</th><th>عدد الأوردرات</th><th>من</th><th>لحد</th><th></th></tr></thead>
        <tbody>${imported.map((r) => `<tr><td>${esc(SOURCE_LABEL[r.source] || r.source)}</td><td>${Number(r.orders).toLocaleString('ar-EG')}</td>
          <td>${esc(r.first_date || '')}</td><td>${esc(r.last_date || '')}</td>
          <td>${Number(r.uploaded) ? `<button class="btn btn-ghost btn-sm imp-del" data-src="${esc(r.source)}" type="button">امسح المرفوع من هنا (${Number(r.uploaded).toLocaleString('ar-EG')})</button>` : '<span class="muted">اتنقل وقت التجهيز</span>'}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="muted">لسه مفيش أوردرات مرفوعة.</p>'}
    </section>`;

  // ---------------- إعدادات الفلفلمنت ----------------
  const fsSel = container.querySelector('#fs-source');
  const fsForm = container.querySelector('#fs-form');
  const drawFs = () => {
    const src = fsSel.value;
    const s = settings[src] || {};
    const tiers = Array.isArray(s.return_tiers) ? s.return_tiers : [];
    const promos = Array.isArray(s.promos) ? s.promos : [];
    fsForm.innerHTML = `
      <div class="lf-grid">
        <label>رسوم على كل أوردر اتشحن (اتسلّم أو رجع)<input name="fee_per_shipped" type="number" step="0.01" min="0" value="${s.fee_per_shipped ?? 0}" /></label>
        <label>المرتجع بيتخصم عليه شحن؟
          <select name="return_mode">
            <option value="none"${s.return_mode === 'none' || !s.return_mode ? ' selected' : ''}>لأ، الرسوم اللي فوق بس</option>
            <option value="same"${s.return_mode === 'same' ? ' selected' : ''}>أيوه، نفس شحن التوصيل</option>
            <option value="fixed"${s.return_mode === 'fixed' ? ' selected' : ''}>أيوه، مبلغ ثابت</option>
            <option value="tiers"${s.return_mode === 'tiers' ? ' selected' : ''}>أيوه، حسب المحافظة (شرائح)</option>
          </select></label>
        <label class="fs-fixed">شحن المرتجع الثابت<input name="return_fixed" type="number" step="0.01" min="0" value="${s.return_fixed ?? ''}" /></label>
        <label>رسوم على العينات (أوردر داخلي)<input name="internal_fee" type="number" step="0.01" min="0" value="${s.internal_fee ?? 0}" /></label>
      </div>
      <div class="fs-tiers">
        <p class="muted" style="margin:8px 0 4px">شرائح المرتجع: لو شحن التوصيل لحد المبلغ ده، شحن المرتجع يبقى كذا.</p>
        <div class="fs-rows" data-kind="tiers">${tiers.map((t) => tierRow(t)).join('')}</div>
        <button class="btn btn-ghost btn-sm fs-add" data-kind="tiers" type="button">+ شريحة</button>
      </div>
      <div>
        <p class="muted" style="margin:12px 0 4px">عروض لفترة (مثلاً: شهر الرسوم فيه على المرتجع بس). في الفترة دي الرسوم دي بتتحسب بدل اللي فوق.</p>
        <div class="fs-rows" data-kind="promos">${promos.map((p) => promoRow(p)).join('')}</div>
        <button class="btn btn-ghost btn-sm fs-add" data-kind="promos" type="button">+ عرض</button>
      </div>
      <div style="margin-top:14px"><button class="btn btn-primary" type="submit">حفظ وإعادة حساب الأوردرات</button></div>`;
    const syncMode = () => {
      const mode = fsForm.querySelector('[name=return_mode]').value;
      fsForm.querySelector('.fs-fixed').style.display = mode === 'fixed' ? '' : 'none';
      fsForm.querySelector('.fs-tiers').style.display = mode === 'tiers' ? '' : 'none';
    };
    fsForm.querySelector('[name=return_mode]').onchange = syncMode;
    syncMode();
  };
  const tierRow = (t = {}) => `<div class="fs-row lf-grid">
      <label>شحن التوصيل لحد<input class="t-max" type="number" min="0" value="${t.max_delivery ?? ''}" /></label>
      <label>شحن المرتجع<input class="t-cost" type="number" min="0" step="0.01" value="${t.cost ?? ''}" /></label>
      <button class="btn btn-ghost btn-sm fs-del" type="button">شيل</button></div>`;
  const promoRow = (p = {}) => `<div class="fs-row lf-grid">
      <label>من<input class="p-from" type="date" value="${esc(p.from || '')}" /></label>
      <label>لحد<input class="p-to" type="date" value="${esc(p.to || '')}" /></label>
      <label>رسوم الأوردر المتسلّم<input class="p-del" type="number" min="0" step="0.01" value="${p.delivered_fee ?? ''}" /></label>
      <label>رسوم الأوردر المرتجع<input class="p-ret" type="number" min="0" step="0.01" value="${p.returned_fee ?? ''}" /></label>
      <button class="btn btn-ghost btn-sm fs-del" type="button">شيل</button></div>`;
  fsSel.onchange = drawFs;
  fsForm.onclick = (e) => {
    const add = e.target.closest('.fs-add');
    if (add) fsForm.querySelector(`.fs-rows[data-kind="${add.dataset.kind}"]`).insertAdjacentHTML('beforeend', add.dataset.kind === 'tiers' ? tierRow() : promoRow());
    const del = e.target.closest('.fs-del');
    if (del) del.closest('.fs-row').remove();
  };
  fsForm.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(fsForm).entries());
    const tiers = [...fsForm.querySelectorAll('[data-kind=tiers] .fs-row')]
      .map((r) => ({ max_delivery: num(r.querySelector('.t-max').value), cost: num(r.querySelector('.t-cost').value) }))
      .filter((t) => t.max_delivery !== null && t.cost !== null).sort((a, b) => a.max_delivery - b.max_delivery);
    const promos = [...fsForm.querySelectorAll('[data-kind=promos] .fs-row')]
      .map((r) => ({ from: r.querySelector('.p-from').value, to: r.querySelector('.p-to').value, delivered_fee: num(r.querySelector('.p-del').value), returned_fee: num(r.querySelector('.p-ret').value) }))
      .filter((p) => p.from && p.to);
    if (promos.some((p) => p.from > p.to)) return toast('في عرض تاريخ البداية فيه بعد تاريخ النهاية', true);
    if (v.return_mode === 'tiers' && !tiers.length) return toast('ضيف شريحة واحدة على الأقل', true);
    const btn = fsForm.querySelector('button[type=submit]'); btn.disabled = true;
    const { data, error } = await supabase.rpc('set_fulfillment_settings', {
      p_workspace: workspace.id, p_source: fsSel.value,
      p: { fee_per_shipped: num(v.fee_per_shipped) ?? 0, internal_fee: num(v.internal_fee) ?? 0, return_mode: v.return_mode, return_fixed: num(v.return_fixed), return_tiers: tiers, promos },
    });
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    settings[fsSel.value] = { ...(settings[fsSel.value] || {}), fee_per_shipped: num(v.fee_per_shipped), internal_fee: num(v.internal_fee), return_mode: v.return_mode, return_fixed: num(v.return_fixed), return_tiers: tiers, promos };
    toast(`اتحفظ، واتعاد حساب ${Number(data || 0).toLocaleString('ar-EG')} أوردر.`);
  };
  drawFs();

  // ---------------- حذف المرفوع ----------------
  container.querySelectorAll('.imp-del').forEach((b) => {
    b.onclick = async () => {
      const name = SOURCE_LABEL[b.dataset.src] || b.dataset.src;
      if (!confirm(`متأكد إنك عايز تمسح الأوردرات المرفوعة من ${name}؟`)) return;
      const { data, error } = await supabase.rpc('delete_imported_orders', { p_workspace: workspace.id, p_source: b.dataset.src });
      if (error) return toast(arabicError(error), true);
      toast(`اتمسح ${Number(data || 0).toLocaleString('ar-EG')} أوردر.`);
      renderSetup(container, workspace);
    };
  });

  // ---------------- رفع الأوردرات ----------------
  const area = container.querySelector('#imp-area');
  container.querySelector('#imp-file').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    area.innerHTML = '<div class="loading">بقرا الملف…</div>';
    let matrix;
    try {
      const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
      const buf = await file.arrayBuffer();
      let wb;
      if (/\.csv$/i.test(file.name)) {
        // CSV عربي: UTF-8، ولو فشل يبقى غالبًا ترميز ويندوز العربي
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_e) { text = new TextDecoder('windows-1256').decode(buf); }
        wb = XLSX.read(text.replace(/^\uFEFF/, ''), { type: 'string', cellDates: true, raw: true });
      } else wb = XLSX.read(buf, { type: 'array', cellDates: true });
      matrix = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
    } catch (err) { area.innerHTML = ''; return toast('مقدرتش أقرا الملف: ' + (err.message || ''), true); }
    // أول صف فيه 3 خانات مكتوبة على الأقل = العناوين
    const hi = matrix.findIndex((r) => (r || []).filter((c) => c !== null && String(c).trim() !== '').length >= 3);
    if (hi < 0) { area.innerHTML = ''; return toast('الملف فاضي', true); }
    const headers = matrix[hi].map((h, i) => (h === null || String(h).trim() === '' ? `عمود ${i + 1}` : String(h).trim()));
    const rows = matrix.slice(hi + 1).filter((r) => (r || []).some((c) => c !== null && String(c).trim() !== ''));
    drawMapping(area, workspace, container.querySelector('#imp-source').value, headers, rows, () => renderSetup(container, workspace));
  };
}

function autoMap(headers) {
  const used = new Set(); const map = {};
  const nh = headers.map(norm);
  for (const f of FIELDS) {
    let idx = -1;
    for (const h of f.hints) { const k = nh.findIndex((x, i) => !used.has(i) && x === norm(h)); if (k >= 0) { idx = k; break; } }
    if (idx < 0) for (const h of f.hints) { const k = nh.findIndex((x, i) => !used.has(i) && x.includes(norm(h))); if (k >= 0) { idx = k; break; } }
    if (idx >= 0) { map[f.key] = idx; used.add(idx); }
  }
  return map;
}

function drawMapping(area, workspace, source, headers, rows, done) {
  const map = autoMap(headers);
  const opt = (sel) => `<option value="">—</option>` + headers.map((h, i) => `<option value="${i}"${sel === i ? ' selected' : ''}>${esc(h)}</option>`).join('');
  area.innerHTML = `
    <p class="muted">لقيت <b>${rows.length.toLocaleString('ar-EG')}</b> صف. اتأكد إن كل خانة جنبها العمود الصح من ملفك.</p>
    <div class="ledger-form"><div class="lf-grid" id="imp-map">
      ${FIELDS.map((f) => `<label>${esc(f.label)}${f.req ? ' *' : ''}<select data-f="${f.key}">${opt(map[f.key])}</select></label>`).join('')}
      <label>من تاريخ (اختياري)<input type="date" id="imp-from" /></label>
    </div></div>
    <div id="imp-status"></div>
    <div id="imp-preview"></div>
    <button class="btn btn-primary" id="imp-go" type="button">ارفع الأوردرات</button>`;

  const get = (f) => { const v = area.querySelector(`[data-f="${f}"]`).value; return v === '' ? null : +v; };
  let statusMap = {};
  const drawStatus = () => {
    const si = get('status');
    const box = area.querySelector('#imp-status');
    if (si === null) {
      box.innerHTML = `<p class="muted" style="margin-top:12px">⚠️ الملف مفيهوش عمود حالة، فمش هعرف مين اتسلّم ومين رجع. صدّر من الفلفلمنت كل حالة في ملف لوحده (فلتر: اتسلّم، ثم مرتجع، ثم ملغي)، وارفع كل ملف واختار حالته هنا.</p>
        <div class="ledger-form"><div class="lf-grid"><label>حالة كل الأوردرات اللي في الملف ده *
        <select id="imp-fixed-status"><option value="">— اختار —</option>${Object.entries(STATUS_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label></div></div>`;
      box.querySelector('#imp-fixed-status').onchange = drawPreview;
      return;
    }
    const counts = {};
    rows.forEach((r) => { const k = String(r[si] ?? '').trim() || '(فاضي)'; counts[k] = (counts[k] || 0) + 1; });
    statusMap = Object.fromEntries(Object.keys(counts).map((k) => [k, statusMap[k] || guessStatus(k)]));
    box.innerHTML = `<p class="muted" style="margin-top:12px">الحالات اللي في ملفك، وكل حالة هتتحسب إيه:</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>الحالة في الملف</th><th>عدد</th><th>تتحسب</th></tr></thead><tbody>
      ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<tr><td>${esc(k)}</td><td>${n.toLocaleString('ar-EG')}</td>
        <td><select class="imp-st" data-raw="${esc(k)}">${Object.entries(STATUS_LABEL).map(([s, l]) => `<option value="${s}"${statusMap[k] === s ? ' selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>`;
    box.querySelectorAll('.imp-st').forEach((s) => { s.onchange = () => { statusMap[s.dataset.raw] = s.value; drawPreview(); }; });
  };

  const build = () => {
    const ix = Object.fromEntries(FIELDS.map((f) => [f.key, get(f.key)]));
    const from = area.querySelector('#imp-from').value;
    const fixed = area.querySelector('#imp-fixed-status')?.value;
    const out = []; const bad = { id: 0, date: 0, total: 0 }; const seen = new Set(); let dup = 0, before = 0;
    for (const r of rows) {
      const id = ix.external_id !== null ? String(r[ix.external_id] ?? '').trim().replace(/\.0$/, '') : '';
      if (!id) { bad.id++; continue; }
      const at = ix.date !== null ? parseDate(r[ix.date]) : null;
      if (!at) { bad.date++; continue; }
      if (from && at.slice(0, 10) < from) { before++; continue; }
      const total = ix.total !== null ? num(r[ix.total]) : null;
      if (total === null) { bad.total++; continue; }
      if (seen.has(id)) { dup++; continue; }
      seen.add(id);
      const rawStatus = ix.status !== null ? (String(r[ix.status] ?? '').trim() || '(فاضي)') : (STATUS_LABEL[fixed] || 'من غير حالة');
      const status = ix.status !== null ? (statusMap[rawStatus] || 'unknown') : (fixed || 'unknown');
      const qty = ix.qty !== null ? num(r[ix.qty]) : null;
      const items = ix.products !== null ? parseProducts(r[ix.products], qty || 1) : [];
      out.push({
        external_id: id, order_code: id, ordered_at: at, status_raw: rawStatus, status,
        total_price: total, shipping_cost: ix.shipping !== null ? (num(r[ix.shipping]) ?? 0) : 0,
        items_qty: qty ?? (items.reduce((a, b) => a + b.quantity, 0) || null),
        governorate: ix.governorate !== null ? (r[ix.governorate] ?? null) : null,
        customer_name: ix.name !== null ? (r[ix.name] ?? null) : null,
        customer_phone: ix.phone !== null && r[ix.phone] !== null ? String(r[ix.phone]) : null,
        items,
      });
    }
    return { out, bad, dup, before };
  };

  const drawPreview = () => {
    const { out, bad, dup, before } = build();
    const by = {};
    out.forEach((o) => { by[o.status] = by[o.status] || { n: 0, t: 0 }; by[o.status].n++; by[o.status].t += o.total_price; });
    const noItems = out.filter((o) => !o.items.length).length;
    const skipped = [
      bad.id && `${bad.id} من غير رقم أوردر`, bad.date && `${bad.date} التاريخ مش مفهوم`, bad.total && `${bad.total} من غير إجمالي`,
      dup && `${dup} متكرر في الملف`, before && `${before} قبل التاريخ اللي اخترته`,
    ].filter(Boolean);
    area.querySelector('#imp-preview').innerHTML = `
      <p style="margin:12px 0 6px"><b>هيترفع ${out.length.toLocaleString('ar-EG')} أوردر:</b>
        ${Object.entries(by).map(([s, v]) => `${STATUS_LABEL[s]} ${v.n.toLocaleString('ar-EG')} (${money(v.t)})`).join(' · ')}</p>
      ${skipped.length ? `<p class="muted">هيتساب: ${skipped.join('، ')}.</p>` : ''}
      ${noItems ? `<p class="muted">⚠️ ${noItems} أوردر من غير منتجات، فتكلفتهم مش هتتحسب.</p>` : ''}
      ${out[0] ? `<p class="muted">مثال: أوردر ${esc(out[0].external_id)} — ${esc(out[0].ordered_at.slice(0, 10))} — ${esc(out[0].items.map((i) => `${i.quantity}× ${i.product_name}`).join('، ') || 'من غير منتجات')} — ${money(out[0].total_price)}</p>` : ''}`;
  };

  area.querySelector('#imp-map').onchange = (e) => { if (e.target.dataset.f === 'status') drawStatus(); drawPreview(); };
  drawStatus(); drawPreview();

  area.querySelector('#imp-go').onclick = async () => {
    for (const f of FIELDS.filter((x) => x.req)) if (get(f.key) === null) return toast(`اختار عمود «${f.label}»`, true);
    if (get('status') === null && !area.querySelector('#imp-fixed-status')?.value) return toast('اختار حالة الأوردرات اللي في الملف', true);
    const { out } = build();
    if (!out.length) return toast('مفيش أوردرات صالحة للرفع', true);
    const btn = area.querySelector('#imp-go'); btn.disabled = true;
    let protectedCount = 0;
    try {
      for (let i = 0; i < out.length; i += 500) {
        btn.textContent = `بيترفع… ${Math.min(i + 500, out.length).toLocaleString('ar-EG')} من ${out.length.toLocaleString('ar-EG')}`;
        const { data: r, error } = await supabase.rpc('import_orders', { p_workspace: workspace.id, p_source: source, p_orders: out.slice(i, i + 500) });
        if (error) throw error;
        protectedCount += Number(r?.protected || 0);
      }
      btn.textContent = 'بحسب التكاليف…';
      const { error } = await supabase.rpc('import_orders_finish', { p_workspace: workspace.id });
      if (error) throw error;
      toast(`اترفع ${(out.length - protectedCount).toLocaleString('ar-EG')} أوردر${protectedCount ? ` (واتساب ${protectedCount.toLocaleString('ar-EG')} كانوا موجودين من الربط أو نقل قديم)` : ''}. اربط المنتجات الجديدة من صفحة المنتجات لو ظهرلك تنبيه.`);
      done();
    } catch (err) {
      toast(arabicError(err), true); btn.disabled = false; btn.textContent = 'ارفع الأوردرات';
    }
  };
}
