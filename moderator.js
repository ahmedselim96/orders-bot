import { supabase, esc, toast, arabicError } from './supabaseClient.js';

// ===== لوحة المودريتور (هي بتشوفها بس) + صفحة المدير =====
const RAW = {
  created: 'اتعمل', waiting: 'مستني تأكيد', awaiting_stock: 'مستني بضاعة', confirmed: 'متأكد', prepared: 'بيتجهّز', in_preparation: 'بيتجهّز',
  postponed: 'متأجل', in_shipping: 'في الشحن', delivered_full: 'اتسلّم', delivered_exchange: 'اتسلّم (استبدال)',
  rejected_before_arrival: 'اترفض قبل الوصول', rejected_at_arrival: 'اترفض عند الوصول', back_to_shelf: 'مرتجع', return_postponed: 'مرتجع متأجل', cancelled: 'ملغي',
};
const ST = { pending: 'مستني تأكيد', confirmed: 'متأكد', in_progress: 'في الطريق', delivered: 'اتسلّم', returned: 'مرتجع', cancelled: 'ملغي', on_hold: 'متأجل' };
const pillCls = (s) => (s === 'delivered' ? 'pill-up' : s === 'returned' || s === 'cancelled' ? 'pill-down' : 'pill-flat');
const statusTxt = (o) => (o.source === 'safqa' && o.status_raw) || RAW[o.status_raw] || ST[o.status] || o.status_raw || '—';
const money = (v) => Math.round(Number(v || 0)).toLocaleString('en-US') + ' ج';
const cairoToday = () => new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (m) => `${AR_MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
function range(kind) {
  const t = cairoToday(); const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const iso = (d) => d.toISOString().slice(0, 10);
  if (kind === 'this') return [`${t.slice(0, 7)}-01`, t];
  if (kind === 'last') return [iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m - 1, 0)))];
  return ['2000-01-01', t];
}
function prevMonth() { const t = cairoToday(); const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 2, 1)); return d.toISOString().slice(0, 7); }

// خانة بحث عن عميل — بتظهر للمدير والمسوق في اللوحة
export function customerSearchCard(host, ws) {
  host.innerHTML = `<section class="card"><h2 style="margin-top:0">🔎 بحث عن عميل / طلب</h2>
    <p class="muted" style="margin-top:0">بالموبايل أو رقم الأوردر أو كود الشحنة اللي على البوليصة (زي NUQKA76XZ) أو رقم التتبع أو الاسم: يبان طلب مننا ولا لأ، واستلم ولا رجّع، واتعمله استبدال ولا لأ.</p>
    <form class="view-ok cs-form" style="display:flex;gap:8px"><input class="view-ok" name="q" required minlength="3" placeholder="اكتب الرقم أو الاسم…" style="flex:1" />
    <button class="btn btn-primary view-ok" type="submit">بحث</button></form><div class="cs-res" style="margin-top:12px"></div></section>`;
  host.querySelector('.cs-form').onsubmit = async (e) => {
    e.preventDefault(); const res = host.querySelector('.cs-res');
    res.innerHTML = '<div class="loading">بندوّر…</div>';
    const { data, error } = await supabase.rpc('moderator_lookup', { p_workspace: ws.id, p_q: e.target.q.value });
    res.innerHTML = error ? `<div class="err-box">${esc(arabicError(error))}</div>` : lookupTable(data || []);
  };
}

function lookupTable(rows) {
  if (!rows.length) return '<div class="muted empty">❌ مفيش أي أوردر بالبيانات دي عندنا — العميل ده غالبًا ما طلبش من عندنا</div>';
  return `<div class="muted" style="margin:0 0 8px">✅ لقينا ${rows.length} أوردر</div><div class="table-wrap"><table>
    <thead><tr><th>رقم الأوردر</th><th>كود الشحنة (على البوليصة)</th><th>التاريخ</th><th>العميل</th><th>الموبايل</th><th>المنتج</th><th>النوع</th><th>الحالة</th></tr></thead>
    <tbody>${rows.map((o) => `<tr>
      <td class="k">${esc(o.order_code || '—')}${o.source === 'shopzy' ? ' <span class="muted" style="font-size:11px">(شوبزي)</span>' : o.source === 'safqa' ? ' <span class="muted" style="font-size:11px">(صفقة)</span>' : ''}</td>
      <td>${o.source === 'safqa' ? '<span class="muted">صفقة</span>' : esc(o.shipment_code || '—')}${o.tracking ? `<div class="muted" style="font-size:11px">${esc(o.tracking)}</div>` : ''}</td>
      <td>${esc(o.date || '')}</td><td>${esc(o.customer || '')}</td><td dir="ltr">${esc(o.phone || '')}</td><td>${esc(o.items || '')}</td>
      <td>${o.type === 'exchange' ? `🔁 استبدال${o.parent_code ? ` لأوردر ${esc(o.parent_code)}` : ''}` : 'أوردر عادي'}${Number(o.exchanges) ? `<div class="muted" style="font-size:11px">اتعمله ${o.exchanges} استبدال</div>` : ''}</td>
      <td><span class="pill ${pillCls(o.status)}">${esc(statusTxt(o))}</span>${o.return_reason ? `<div class="muted" style="font-size:11px">${esc(o.return_reason)}</div>` : ''}${o.source === 'safqa' && o.tries != null ? `<div class="muted" style="font-size:11px">محاولات اتصال: ${esc(o.tries)}</div>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
}

export async function renderModerator(container, ws) {
  let period = 'this';
  container.innerHTML = `
    <section class="card">
      <div class="bd-head"><h2>🏆 شغلي وعمولتي</h2>
        <div class="row" style="gap:6px">
          <button class="chip mp" data-p="this" type="button">الشهر ده</button>
          <button class="chip mp" data-p="last" type="button">الشهر اللي فات</button>
          <button class="chip mp" data-p="all" type="button">الكل</button>
        </div></div>
      <div id="mod-sum"><div class="loading">جاري التحميل…</div></div>
    </section>

    <section class="card">
      <h2>➕ سجّلي أوردر عملتيه</h2>
      <p class="muted" style="margin:0 0 8px">اكتبي رقم موبايل العميل، أو رقم الأوردر، أو كود الشحنة. السيستم بيدوّر عليه في أوردرات نقطة، ولو لسه ما وصلش هيفضل يدوّر عليه لوحده.</p>
      <form id="mod-reg" class="ledger-form"><div class="lf-grid">
        <label>موبايل العميل<input name="phone" inputmode="tel" dir="ltr" placeholder="01xxxxxxxxx" maxlength="20" /></label>
        <label>رقم الأوردر أو كود الشحنة (اختياري)<input name="ref" dir="ltr" maxlength="40" /></label>
      </div><button class="btn btn-primary" type="submit">سجّل</button></form>
    </section>

    <section class="card">
      <h2>🔎 بحث عن عميل / طلب</h2>
      <p class="muted" style="margin:0 0 8px">بالموبايل أو رقم الأوردر أو كود الشحنة اللي على البوليصة (زي NUQKA76XZ) أو رقم التتبع أو الاسم — في كل الأوردرات</p>
      <form id="mod-find" class="row" style="gap:8px"><input name="q" style="flex:1" placeholder="اكتبي الرقم أو الاسم…" /><button class="btn btn-primary" type="submit">بحث</button></form>
      <div id="mod-find-res" style="margin-top:12px"></div>
    </section>

    <section class="card">
      <h2>🛟 خدمة ما بعد البيع (آخر 90 يوم)</h2>
      <div class="row" style="gap:6px;margin-bottom:8px">
        <input id="as-filter" style="flex:1" placeholder="فلترة بالاسم أو الموبايل أو الأوردر…" />
        <button class="chip af" data-k="" type="button">الكل</button><button class="chip af" data-k="exchange" type="button">🔁 استبدال</button><button class="chip af" data-k="return" type="button">↩️ مرتجع</button>
      </div>
      <div id="as-area"><div class="loading">جاري التحميل…</div></div>
    </section>`;

  const loadSum = async () => {
    container.querySelectorAll('.mp').forEach((b) => b.classList.toggle('chip-on', b.dataset.p === period));
    const [f, t] = range(period);
    const { data: d, error } = await supabase.rpc('moderator_overview', { p_workspace: ws.id, p_from: f, p_to: t });
    const area = container.querySelector('#mod-sum');
    if (error) { area.innerHTML = `<div class="err-box">${esc(arabicError(error))}</div>`; return; }
    area.innerHTML = `
      <p class="muted" style="margin:0 0 10px">ليكي ${money(d.rate)} على كل أوردر يتسلّم من غير مرتجع. العمولة بتتحسب يوم ${d.pay_day} من الشهر اللي بعده.</p>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">أوردرات عملتيها</div><div class="kpi-value">${d.orders}</div></div>
        <div class="kpi"><div class="kpi-label">اتسلّمت</div><div class="kpi-value pos">${d.delivered}</div></div>
        <div class="kpi"><div class="kpi-label">مرتجع أو ملغي</div><div class="kpi-value neg">${Number(d.returned) + Number(d.cancelled)}</div></div>
        <div class="kpi"><div class="kpi-label">لسه في الطريق</div><div class="kpi-value">${d.in_transit}</div></div>
      </div>
      <div class="mod-commission"><div><b>💰 عمولتك في الفترة دي</b><div style="font-size:12px;opacity:.85">${d.delivered} اتسلّم × ${money(d.rate)}</div></div><div class="mod-amount">${money(d.commission)}</div></div>
      ${Number(d.unmatched) ? `<p class="muted" style="margin:8px 0 0">⏳ ${d.unmatched} تسجيل لسه ما لقيناش الأوردر بتاعه في نقطة.</p>` : ''}
      <details style="margin-top:10px"><summary>📋 اعرض أوردراتي (${d.list.length})</summary>
        ${d.list.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الأوردر</th><th>العميل</th><th>المنتج</th><th>الحالة</th><th>كسبتي</th><th></th></tr></thead>
        <tbody>${d.list.map((o) => `<tr>
          <td>${esc(o.date)}</td>
          <td class="k">${o.matched ? esc(o.order_code || '—') : `<span class="muted">⏳ لسه ما وصلش (${esc(o.phone || o.ref || '')})</span>`}</td>
          <td>${esc(o.customer || '')}</td><td>${esc(o.items || '')}</td>
          <td>${o.matched ? `<span class="pill ${pillCls(o.status)}">${esc(statusTxt(o))}</span>` : '—'}</td>
          <td>${Number(o.earned) ? `<b class="pos">${money(o.earned)}</b>` : '—'}</td>
          <td>${o.matched ? '' : `<button class="btn btn-ghost btn-sm mod-del" data-id="${esc(o.id)}" type="button">شيل</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="muted empty">لسه مفيش أوردرات في الفترة دي</div>'}
      </details>`;
    area.querySelectorAll('.mod-del').forEach((b) => { b.onclick = async () => {
      const { error: e } = await supabase.rpc('moderator_remove', { p_workspace: ws.id, p_claim: b.dataset.id });
      if (e) return toast(arabicError(e), true); loadSum();
    }; });
  };
  container.querySelectorAll('.mp').forEach((b) => { b.onclick = () => { period = b.dataset.p; loadSum(); }; });

  container.querySelector('#mod-reg').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const btn = f.querySelector('button'); btn.disabled = true;
    const { data, error } = await supabase.rpc('moderator_register', { p_workspace: ws.id, p_phone: f.phone.value, p_ref: f.ref.value });
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    toast(data.matched ? '✅ اتسجّل ولقينا الأوردر في نقطة' : '⏳ اتسجّل — لسه ما وصلش نقطة، وهيتطابق لوحده أول ما يوصل');
    f.reset(); loadSum();
  };

  container.querySelector('#mod-find').onsubmit = async (e) => {
    e.preventDefault(); const res = container.querySelector('#mod-find-res');
    res.innerHTML = '<div class="loading">بندوّر…</div>';
    const { data, error } = await supabase.rpc('moderator_lookup', { p_workspace: ws.id, p_q: e.target.q.value });
    res.innerHTML = error ? `<div class="err-box">${esc(arabicError(error))}</div>` : lookupTable(data || []);
  };

  let asRows = []; let asKind = '';
  const paintAs = () => {
    const q = container.querySelector('#as-filter').value.trim();
    container.querySelectorAll('.af').forEach((b) => b.classList.toggle('chip-on', b.dataset.k === asKind));
    const rows = asRows.filter((r) => (!asKind || r.kind === asKind) && (!q || [r.customer, r.phone, r.order_code, r.parent_code].some((v) => String(v || '').includes(q))));
    const ex = asRows.filter((r) => r.kind === 'exchange').length;
    container.querySelector('#as-area').innerHTML = `<p class="muted" style="margin:0 0 8px">${asRows.length} طلب · 🔁 ${ex} استبدال · ↩️ ${asRows.length - ex} مرتجع</p>
      ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>الأوردر</th><th>العميل</th><th>الموبايل</th><th>النوع</th><th>الحالة</th><th>التاريخ</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td class="k">${esc(r.parent_code || r.order_code || '—')}</td><td>${esc(r.customer || '')}</td><td dir="ltr">${esc(r.phone || '')}</td>
        <td>${r.kind === 'exchange' ? '🔁 استبدال' : '↩️ مرتجع'}</td><td><span class="pill ${pillCls(r.status)}">${esc(statusTxt(r))}</span></td><td>${esc(r.date)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="muted empty">مفيش طلبات</div>'}`;
  };
  container.querySelector('#as-filter').oninput = paintAs;
  container.querySelectorAll('.af').forEach((b) => { b.onclick = () => { asKind = b.dataset.k; paintAs(); }; });
  supabase.rpc('moderator_after_sales', { p_workspace: ws.id }).then(({ data, error }) => {
    if (error) { container.querySelector('#as-area').innerHTML = `<div class="err-box">${esc(arabicError(error))}</div>`; return; }
    asRows = data || []; paintAs();
  });
  loadSum();
}

// ===== صفحة المدير: عمولات المودريتور وقفل الشهر =====
export async function renderModeratorAdmin(container, ws, canEdit) {
  const months = []; { const t = cairoToday(); let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); for (let i = 0; i < 6; i++) { months.push(`${y}-${String(m).padStart(2, '0')}`); m--; if (!m) { m = 12; y--; } } }
  const { data: st } = await supabase.from('moderator_settings').select('rate, pay_day').eq('workspace_id', ws.id).maybeSingle();
  container.innerHTML = `
    <section class="card">
      <div class="bd-head"><h2>🧑‍💼 المودريتور والعمولات</h2>
        <select id="ma-month" class="view-ok">${months.map((m) => `<option value="${m}"${m === prevMonth() ? ' selected' : ''}>${monthName(m)}</option>`).join('')}</select></div>
      <p class="muted" style="margin:0 0 8px">العمولة على كل أوردر اتسلّم من غير مرتجع. أوردرات الشهر بتتقفل يوم ${st?.pay_day || 15} من الشهر اللي بعده (أوردرات ${monthName(prevMonth())} تتقفل يوم ${st?.pay_day || 15} الشهر ده). لضيف مودريتور: صفحة «الفريق» ← الدور «مودريتور».</p>
      <div id="ma-area"><div class="loading">جاري التحميل…</div></div>
      ${canEdit ? `<div class="row" style="gap:8px;margin-top:12px;align-items:end">
        <label>العمولة على الأوردر المتسلّم (ج)<input id="ma-rate" type="number" min="0" step="1" value="${Number(st?.rate ?? 10)}" style="width:120px" /></label>
        <button class="btn btn-ghost btn-sm" id="ma-rate-save" type="button">حفظ</button></div>` : ''}
    </section>
    ${canEdit ? `<section class="card">
      <h2>📥 رفع أوردرات قديمة للمودريتور (مرة واحدة)</h2>
      <p class="muted" style="margin:0 0 8px">ملف إكسل أو CSV فيه عمود «رقم الأوردر» أو «كود الشحنة» أو «الموبايل» (ولو فيه «التاريخ» أحسن مع الموبايل). كل صف بيتطابق مع الأوردر في السيستم.</p>
      <div class="row" style="gap:8px;align-items:end"><label>المودريتور<select id="mi-user"></select></label><input type="file" id="mi-file" accept=".xlsx,.xls,.csv" /><button class="btn btn-primary btn-sm" id="mi-go" type="button">ارفع</button></div>
      <div id="mi-res" style="margin-top:10px"></div>
    </section>` : ''}`;

  const sel = container.querySelector('#ma-month');
  const load = async () => {
    const area = container.querySelector('#ma-area');
    const { data, error } = await supabase.rpc('moderator_month_report', { p_workspace: ws.id, p_month: sel.value });
    if (error) { area.innerHTML = `<div class="err-box">${esc(arabicError(error))}</div>`; return; }
    const us = container.querySelector('#mi-user');
    if (us && !us.options.length) us.innerHTML = (data || []).map((r) => `<option value="${esc(r.user_id)}">${esc(r.email)}</option>`).join('');
    if (!data?.length) { area.innerHTML = '<div class="muted empty">مفيش مودريتور متضافة. ضيفها من صفحة «الفريق».</div>'; return; }
    const today = cairoToday();
    const [y, m] = sel.value.split('-').map(Number);
    const due = new Date(Date.UTC(y, m, st?.pay_day || 15)).toISOString().slice(0, 10);
    area.innerHTML = `<div class="table-wrap"><table><thead><tr><th>المودريتور</th><th>أوردرات</th><th>اتسلّم</th><th>مرتجع</th><th>لسه مفتوح</th><th>العمولة</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${data.map((r) => `<tr><td class="k">${esc(r.email)}</td><td>${r.orders}</td><td class="pos">${r.delivered}</td><td>${r.returned}</td><td>${r.open}</td>
        <td><b>${money(r.amount)}</b>${r.closed && Number(r.closed_amount) !== Number(r.amount) ? `<div class="muted" style="font-size:11px">اتقفل على ${money(r.closed_amount)}</div>` : ''}</td>
        <td>${r.closed ? `<span class="pill pill-up">✅ اتقفل ${esc(String(r.closed_at).slice(0, 10))}</span>` : today < due ? `<span class="pill pill-flat">يتقفل يوم ${esc(due)}</span>` : '<span class="pill pill-down">جاهز للقفل</span>'}</td>
        <td>${canEdit ? `<button class="btn btn-primary btn-sm ma-close" data-u="${esc(r.user_id)}" data-e="${esc(r.email)}" data-a="${r.amount}" type="button">${r.closed ? 'إعادة قفل' : 'قفل الشهر'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted" style="font-size:12px;margin:8px 0 0">بعد القفل ادفعلها وسجّل المبلغ في شيت الخزنة كمصروف «كوميشن مودريتور» (القفل نفسه ما بيضيفش حاجة في الخزنة عشان ما يتكررش مع الشيت).</p>`;
    area.querySelectorAll('.ma-close').forEach((b) => { b.onclick = async () => {
      if (today < due && !confirm(`لسه بدري: أوردرات ${monthName(sel.value)} المفروض تتقفل يوم ${due}، وفيه أوردرات ممكن تتسلّم لسه. تقفل دلوقتي؟`)) return;
      if (!confirm(`قفل ${monthName(sel.value)} لـ ${b.dataset.e} على ${money(b.dataset.a)}؟`)) return;
      const { error: e } = await supabase.rpc('moderator_close_month', { p_workspace: ws.id, p_user: b.dataset.u, p_month: sel.value });
      if (e) return toast(arabicError(e), true); toast('اتقفل الشهر.'); load();
    }; });
  };
  sel.onchange = load; load();

  const rs = container.querySelector('#ma-rate-save');
  if (rs) rs.onclick = async () => {
    const { error } = await supabase.rpc('set_moderator_rate', { p_workspace: ws.id, p_rate: Number(container.querySelector('#ma-rate').value) });
    if (error) return toast(arabicError(error), true); toast('اتحفظت العمولة.'); load();
  };

  const go = container.querySelector('#mi-go');
  if (go) go.onclick = async () => {
    const file = container.querySelector('#mi-file').files[0]; const user = container.querySelector('#mi-user').value;
    if (!file || !user) return toast('اختار المودريتور والملف', true);
    const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
    let wb;
    if (/\.csv$/i.test(file.name)) {
      const buf = await file.arrayBuffer(); let txt = new TextDecoder('utf-8').decode(buf);
      if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1256').decode(buf);
      wb = XLSX.read(txt, { type: 'string' });
    } else wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
    if (!rows.length) return toast('الملف فاضي', true);
    const keys = Object.keys(rows[0]);
    const find = (re) => keys.find((k) => re.test(String(k).trim()));
    const findNot = (re, bad) => keys.find((k) => re.test(String(k).trim()) && !bad.test(String(k)) && rows.some((r) => String(r[k]).trim()));
    const kRef = findNot(/كود|شحن|بوليص|أوردر|اوردر|طلب|order|shipment|tracking|code/i, /تاريخ|date|معرف|اسم|name|حالة|status|منتج|product|تحديث/i);
    const kPhone = findNot(/موبايل|تليفون|هاتف|رقم العميل|phone|mobile/i, /^$/);
    const kDate = find(/تاريخ|date/i);
    if (!kRef && !kPhone) return toast('مش لاقي عمود رقم الأوردر أو الموبايل في الملف', true);
    const toIso = (v) => { if (!v) return ''; if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10); const s = String(v).trim();
      let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; if (Number(m[2]) > 12) return ''; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; } return ''; };
    const payload = rows.map((r) => ({ ref: kRef ? String(r[kRef]).trim() : '', phone: kPhone ? String(r[kPhone]).trim() : '', date: kDate ? toIso(r[kDate]) : '' }))
      .filter((r) => r.ref || r.phone);
    go.disabled = true;
    const { data, error } = await supabase.rpc('moderator_import', { p_workspace: ws.id, p_user: user, p_rows: payload });
    go.disabled = false;
    const res = container.querySelector('#mi-res');
    if (error) { res.innerHTML = `<div class="err-box">${esc(arabicError(error))}</div>`; return; }
    res.innerHTML = `<p>✅ اتضاف ${data.added} · متسجّل قبل كده ${data.duplicate} · ❌ مش لاقيه ${data.not_found}</p>
      ${data.not_found ? `<details><summary>اللي ما لقيتهوش (${data.not_found})</summary><div class="muted" dir="ltr" style="font-size:12px">${data.missing.map(esc).join(' · ')}</div></details>` : ''}
      <p class="muted" style="font-size:12px">الأعمدة اللي استخدمتها: ${esc([kRef, kPhone, kDate].filter(Boolean).join('، '))}</p>`;
    load();
  };
}
