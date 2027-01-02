import { supabase, esc, toast } from './supabaseClient.js';
import { customerSearchCard } from './moderator.js';

// كاش بسيط للأرقام (دقيقتين): التنقل بين نقطة/صفقة/الكل والرجوع لفترة اتشافت قبل كده بيبقى فوري،
// وأي طلبين بنفس البيانات في نفس الوقت بيتبعتوا مرة واحدة
const RPC_CACHE = new Map();
const CACHE_MS = 120000;
function rpcC(name, args) {
  const key = name + JSON.stringify(args);
  const hit = RPC_CACHE.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.p;
  const p = supabase.rpc(name, args).then((r) => { if (r.error) RPC_CACHE.delete(key); return r; });
  RPC_CACHE.set(key, { at: Date.now(), p });
  return p;
}
export function clearDashCache() { RPC_CACHE.clear(); }

// ---------------------------------------------------------------------
// فترات جاهزة
// ---------------------------------------------------------------------
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

function presetRange(key) {
  const now = new Date();
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (key) {
    case 'today':      return [ymd(t), ymd(t)];
    case 'yesterday':  return [ymd(addDays(t, -1)), ymd(addDays(t, -1))];
    case 'last7':      return [ymd(addDays(t, -6)), ymd(t)];
    case 'last14':     return [ymd(addDays(t, -13)), ymd(t)];
    case 'this_month': return [ymd(new Date(t.getFullYear(), t.getMonth(), 1)), ymd(t)];
    case 'month_no3':  return [ymd(new Date(t.getFullYear(), t.getMonth(), 1)), ymd(addDays(t, -3))];
    case 'last_month': {
      const first = new Date(t.getFullYear(), t.getMonth() - 1, 1);
      const last = new Date(t.getFullYear(), t.getMonth(), 0);
      return [ymd(first), ymd(last)];
    }
    case 'last60':     return [ymd(addDays(t, -59)), ymd(t)];
    case 'all':        return [view.startDate || ymd(addDays(t, -365)), ymd(t)];
    default:           return [ymd(new Date(t.getFullYear(), t.getMonth(), 1)), ymd(t)];
  }
}

const PRESETS = [
  ['today', 'النهارده'], ['yesterday', 'إمبارح'], ['last7', 'آخر 7 أيام'],
  ['last14', 'آخر 14 يوم'], ['this_month', 'الشهر ده'], ['month_no3', 'الشهر ده بدون آخر 3 أيام'],
  ['last_month', 'الشهر اللي فات'], ['last60', 'آخر 60 يوم'], ['all', 'من أول المشروع'],
];

// شرح كل رقم (بيظهر لما تدوس على ⓘ)
export const TIPS = {
  "stock_total": "عدد القطع الموجودة فعلًا في مخزن نقطة دلوقتي (جاي من نقطة مباشرة).",
  "stock_reserved": "قطع محجوزة لأوردرات اتأكدت ولسه ما اتشحنتش.",
  "stock_available": "عدد القطع اللي تقدر تبيعها فعلًا دلوقتي في مخزن نقطة (بعد ما يتشال المحجوز لأوردرات متأكدة).",
  "stock_daily": "متوسط القطع اللي بتخرج من المخزن في اليوم في آخر 7 أيام = القطع في الأوردرات المتأكدة (اللي اتشحنت أو هتتشحن)، سواء اتسلّمت بعد كده أو رجعت. الأوردرات الملغية مش محسوبة.",
  "doh": "المتاح للبيع ÷ البيع اليومي = المخزون يكفي كام يوم. أحمر = 3 أيام أو أقل (اطلب بضاعة).  أخضر = أكتر من أسبوع.",
  "stock_est": "المفروض يكون في المخزن حسب الخزنة: اللي اشتريناه − اللي اتسلّم أو في الطريق للعميل − التالف − الناقص. الرقم بين القوسين = الفرق عن عدّ نقطة الفعلي. سالب = نقطة عندها أقل من المفروض (غالبًا مرتجعات لسه في شركة الشحن ما رجعتش الرف، أو ناقص). موجب كبير = مشتريات مش متسجلة في الخزنة.",
 "orders": "كل الأوردرات اللي اتعملت في الفترة دي، بأي حالة (متأكد، ملغي، مرتجع، مستني...).",
 "confirmed": "الأوردرات اللي العميل أكّدها في التليفون: اللي في الشحن + اللي اتسلّمت + اللي رجعت.",
 "delivered": "الأوردرات اللي العميل استلمها ودفع فلوسها.",
 "in_progress": "أوردرات متأكدة ولسه ما اتقفلتش: بتتجهّز أو مع شركة الشحن أو مستنية استوك. هتتحول لمتسلّم أو مرتجع.",
 "pending": "أوردرات لسه ما اتكلمش فيها العميل للتأكيد.",
 "on_hold": "أوردرات العميل طلب يأجّلها أو متعلّقة لسبب مؤقت.",
 "profit": "ربح كل أوردرات الفترة لو كلها اتسلّمت (السعر − الشحن − تكلفة القطع). رقم نظري.",
 "profit_confirmed": "ربح الأوردرات المتأكدة بس (اللي في الشحن + المتسلّم + المرتجع) لو كلها اتسلّمت.",
 "profit_delivered": "الربح الحقيقي من الأوردرات اللي اتسلّمت فعلًا: السعر − الشحن − تكلفة القطع.",
 "forecast_profit_delivered": "ربح المتسلّم + الربح المتوقّع من الأوردرات اللي لسه في الطريق أو مستنية تأكيد، محسوب بنسبة التسليم والتأكيد لكل منتج في آخر 60 يوم.",
 "profit_in_progress": "ربح الأوردرات اللي في الطريق لو كلها اتسلّمت. مش كله هيتحقق، جزء منه هيرجع.",
 "return_loss": "الفلوس اللي ضاعت على المرتجع والملغي بعد الشحن (شحن رايح وجاي ورسوم). رقم بالسالب.",
 "ad_spend": "صرف الإعلانات على ميتا (وتيك توك لو متربط) في نفس الفترة.",
 "net_profit": "ربح المتسلّم − خسارة المرتجع − الإعلانات. ده اللي كسبته فعلًا قبل المصاريف التشغيلية (المرتبات وغيره، دي في صفحة الأرباح).",
 "forecast_net": "صافي الربح + المتوقّع من الأوردرات اللي لسه مفتوحة. ده اللي متوقّع تقفل عليه الفترة دي.",
 "expenses": "المصاريف اللي في الخزنة في الفترة دي: مرتبات، اشتراكات، EasyOrders، كرياتيف، رسوم تحويل، توالف وعينات. بتظهر لما مفيش فلاتر بس، لأنها مش متقسّمة على محافظة أو حالة.",
 "net_after_expenses": "صافي الربح بعد الإعلانات − المصاريف التشغيلية. ده اللي كسبته فعلًا في الفترة دي، ونفس رقم صفحة «الأرباح».",
 "forecast_net_after_expenses": "المتوقّع تقفل عليه الفترة دي بعد الإعلانات والمصاريف، لما الأوردرات المفتوحة تتقفل.",
 "avg_profit": "متوسط ربح الأوردر الواحد المتسلّم.",
 "confirmation_rate": "CR: كام في المية من الأوردرات العميل أكّدها.",
 "delivery_rate": "DR: من الأوردرات اللي اتقفلت (اتسلّمت أو رجعت)، كام في المية اتسلّم.",
 "net_delivery_rate": "NDR: من كل الأوردرات اللي اتعملت، كام في المية اتسلّم فعلًا.",
 "forecast_ndr": "NDR المتوقّع بعد ما الأوردرات المفتوحة تتقفل.",
 "max_cpp": "أقصى مبلغ تصرفه إعلانات على الأوردر الواحد من غير ما تخسر = ربح المتسلّم ÷ كل الأوردرات. لو تكلفة الأوردر أعلى منه يبقى خسران.",
 "cpo": "تكلفة الأوردر = الصرف ÷ كل الأوردرات.",
 "cpo_confirmed": "تكلفة الأوردر المتأكد = الصرف ÷ الأوردرات المتأكدة."
};
export const tip = (t) => t ? `<button type="button" class="info-i view-ok" data-tip="${esc(t)}" aria-label="شرح">ⓘ</button>` : '';
// أرقام لحظية: المقارنة بالفترة اللي فاتت ملهاش معنى
const NO_CHANGE = new Set(['in_progress', 'pending', 'on_hold', 'profit_in_progress']);

// كروت: [key في الـ KPIs, العنوان, النوع]
const ORDER_CARDS = [
  ['orders', 'الأوردرات', 'count'],
  ['confirmed', 'المتأكدة', 'count'],
  ['delivered', 'المتسلّمة', 'count'],
  ['in_progress', 'تحت التنفيذ', 'count'],
  ['pending', 'مستني التأكيد', 'count'],
  ['on_hold', 'معلّق مؤقتاً', 'count'],
];
const PROFIT_CARDS = [
  ['profit', 'الربح الكلي', 'money'],
  ['profit_confirmed', 'ربح المتأكد', 'money'],
  ['profit_delivered', 'ربح المتسلّم', 'money'],
  ['forecast_profit_delivered', 'ربح المتسلّم المتوقّع (فوركاست)', 'money'],
  ['profit_in_progress', 'ربح تحت التنفيذ', 'money'],
  ['return_loss', 'خسارة المرتجع والملغي', 'money'],
  ['ad_spend', 'صرف الإعلانات', 'money'],
  ['net_profit', 'صافي الربح (بعد الإعلانات بس)', 'money'],
  ['forecast_net', 'صافي الربح المتوقّع (بعد الإعلانات)', 'money'],
  ['expenses', 'المصاريف التشغيلية', 'money'],
  ['net_after_expenses', 'صافي الربح بعد الإعلانات والمصاريف', 'money'],
  ['forecast_net_after_expenses', 'المتوقّع بعد الإعلانات والمصاريف', 'money'],
  ['avg_profit', 'متوسط ربح الأوردر', 'money'],
];
const RATE_CARDS = [
  ['confirmation_rate', 'نسبة التأكيد', 'pct'],
  ['delivery_rate', 'نسبة التسليم DR (من اللي اتقفل)', 'pct'],
  ['net_delivery_rate', 'NDR (المتسلّم من كل الأوردرات)', 'pct'],
  ['forecast_ndr', 'NDR المتوقّع (فوركاست)', 'pct'],
  ['max_cpp', 'أقصى تكلفة أوردر (Max CPP)', 'money'],
  ['cpo', 'تكلفة الأوردر (CPO)', 'money'],
  ['cpo_confirmed', 'تكلفة الأوردر المتأكد', 'money'],
];

const FILTER_DEFS = [
  ['status', 'حالة الأوردر'],
  ['source', 'المصدر'],
  ['product_code', 'المنتج'],
  ['platform', 'المنصة'],
  ['traffic_source', 'مصدر الزيارة'],
  ['governorate', 'المحافظة'],
  ['marketer_code', 'كود المسوّق'],
];

const STATUS_LABEL = {
  pending: 'مستني التأكيد', confirmed: 'متأكد', in_progress: 'تحت التنفيذ',
  delivered: 'اتسلم', returned: 'مرتجع', cancelled: 'ملغي', on_hold: 'معلّق', unknown: 'غير معروف',
};
const SOURCE_LABEL = { taager: 'تاجر', safqa: 'صفقة', easyorders: 'EasyOrders', shopzy: 'شوبزي', noqta: 'نقطة', fulfly: 'فول فلاي', sheet: 'شيت', manual: 'يدوي' };

function fmt(value, kind) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (kind === 'money') return n.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ج';
  if (kind === 'pct') return (n * 100).toFixed(1) + '%';
  return n.toLocaleString('en-US');
}

function changePill(pct) {
  if (pct === null || pct === undefined) return '';
  const n = Number(pct);
  const dir = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
  const arrow = n > 0 ? '▲' : n < 0 ? '▼' : '■';
  return `<span class="pill pill-${dir}">${arrow} ${Math.abs(n)}%</span>`;
}

// ---------------------------------------------------------------------
// الحالة
// ---------------------------------------------------------------------
const view = {
  workspace: null,
  preset: 'this_month',
  from: null,
  to: null,
  custom: false,
  filters: {},        // {status:[...], product_code:[...], ...}
  options: null,
  dimension: 'product_code',
};

export async function renderDashboard(container, workspace) {
  if (view.workspace?.id !== workspace.id) {
    view.startDate = null;
    const { data: sd } = await supabase.rpc('workspace_start', { p_workspace: workspace.id });
    view.startDate = sd || null;
    if (view.preset === 'all' && !view.custom) [view.from, view.to] = presetRange('all');
  }
  view.workspace = workspace;
  // منتجات صفقة (بأسمائها في صفقة): عشان الفلاتر والتنبيهات تعرف أنهي منتج تبع أنهي مشروع
  const { data: sg } = await supabase.from('product_groups').select('name').eq('workspace_id', workspace.id).eq('project', 'safqa');
  view.safqaGroups = new Set((sg || []).map((g) => g.name));
  if (!view.from) { const [f, t] = presetRange(view.preset); view.from = f; view.to = t; }

  container.innerHTML = `
    <section class="dash" data-project="${view.filters.project || ''}">
      <div id="alerts-area"></div>
      <div id="cust-search"></div>
      <div class="sync-bar">
        <button class="btn btn-ghost btn-sm view-ok" id="sync-orders" type="button">🔄 اسحب الأوردرات دلوقتي</button>
        <button class="btn btn-ghost btn-sm view-ok" id="sync-ads" type="button">🔄 اسحب صرف الإعلانات دلوقتي</button>
        <span class="muted" id="sync-info" style="font-size:12px"></span>
      </div>
      <div class="project-bar" id="project-bar">
        ${[['', 'الكل'], ['noqta', 'بجملتها نقطة'], ['safqa', 'بجملتها صفقة']].map(([k, l]) =>
          `<button class="chip proj ${(view.filters.project || '') === k ? 'chip-on' : ''}" data-proj="${k}" type="button">${l}</button>`).join('')}
        <span class="muted" style="font-size:12px">كل مشروع بأوردراته وصرف كامبيناته ومصاريفه — والمصاريف المشتركة بتتقسم بنسبة الأوردرات المتسلّمة</span>
      </div>
      <div class="filterbar card">
        <div class="presets" id="presets">
          ${PRESETS.map(([k, label]) =>
            `<button class="chip ${k === view.preset && !view.custom ? 'chip-on' : ''}" data-preset="${k}">${label}</button>`
          ).join('')}
          <button class="chip ${view.custom ? 'chip-on' : ''}" data-preset="__custom">فترة مخصّصة</button>
          <button class="chip chip-clear" id="clear-filters">مسح الفلاتر</button>
        </div>
        <div class="daterange" id="daterange" ${view.custom ? '' : 'hidden'}>
          <label class="dr-f">من<input type="date" class="view-ok" id="from" value="${view.from}" /></label>
          <span>←</span>
          <label class="dr-f">لحد<input type="date" class="view-ok" id="to" value="${view.to}" /></label>
          <button class="btn btn-primary btn-sm view-ok" id="apply-range">تطبيق</button>
        </div>
        <div class="filters" id="filters"></div>
        <div class="range-label" id="range-label"></div>
      </div>

      <div id="kpi-area"><div class="loading">جاري الحساب…</div></div>

      <div class="card breakdown">
        <div class="bd-head">
          <h2>التقسيم</h2>
          <div class="bd-tabs" id="bd-tabs">
            ${[['product_code','المنتج'],['governorate','المحافظة'],['marketer_code','المسوّق'],['status','الحالة'],['platform','المنصة']]
              .map(([k,l]) => `<button class="tab ${k===view.dimension?'tab-on':''}" data-dim="${k}">${l}</button>`).join('')}
          </div>
        </div>
        <div id="bd-area"><div class="loading">…</div></div>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>📊 أداء المنتجات: الربح والفوركاست والصافي</h2></div>
        <div class="table-wrap" id="score-area"><div class="loading">…</div></div>
      </div>

      <div class="card breakdown noqta-only" id="tax-card">
        <div class="bd-head"><h2>🧾 الضرايب (النظام المبسط)</h2></div>
        <div id="tax-area"><div class="loading">…</div></div>
      </div>

      <div class="card breakdown safqa-only" id="safqa-card">
        <div class="bd-head"><h2>🤝 فلوس صفقة</h2></div>
        <div id="safqa-money"><div class="loading">…</div></div>
      </div>

      <div class="card breakdown noqta-only">
        <div class="bd-head"><h2>🏭 فلوس نقطة وشركة الشحن</h2></div>
        <div id="fees-area"><div class="loading">…</div></div>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>🎬 تحليل الفنل (الكرياتيف)</h2></div>
        <div class="table-wrap" id="funnel-area"><div class="loading">…</div></div>
        <p class="note muted" style="font-size:12.5px">CTR جودة الاستهداف · Hook جودة أول 3 ثواني · LPV% جودة اللينك/اللاندينج · CVR جودة العرض/الصفحة · CPP تكلفة الشراء</p>
      </div>

      <div class="card breakdown noqta-only" id="recon-card" hidden>
        <div class="bd-head"><h2>🔎 تسوية EasyOrders <span id="recon-count" class="pill"></span></h2></div>
        <div class="table-wrap" id="recon-area"></div>
        <p class="note muted" style="font-size:12.5px">أوردرات اتعملت في إيزي أوردر وماوصلتش نقطة بعد فترة سماح — راجعها مع الفلفلمنت.</p>
      </div>

      <div class="card breakdown noqta-only" id="stock-card" hidden>
        <div class="bd-head"><h2>📦 المخزون و DOH</h2></div><p class="note muted" style="font-size:12.5px;margin:0 0 8px">المتاح للبيع جاي من نقطة مباشرة. <b>DOH</b> = المخزون يكفي كام يوم.</p>
        <div class="table-wrap" id="stock-area"></div>
      </div>
    </section>`;

  wireControls(container);
  wireSync();
  customerSearchCard(document.getElementById('cust-search'), view.workspace);
  await Promise.all([loadAlerts(), loadKpis(), loadBreakdown(), loadFunnel(), loadScore(), loadStock(), loadReconciliation(), loadOptions(), loadFees(), loadSafqaMoney(), loadTax()]);
}

// ---- تسوية EasyOrders (أوردرات ماوصلتش نقطة) ----
async function loadReconciliation() {
  const card = document.getElementById('recon-card');
  const area = document.getElementById('recon-area');
  const countEl = document.getElementById('recon-count');
  if (!card || !area) return;

  // لو مفيش أي أوردرات EasyOrders (المصدر مش مربوط) نخفي الكارت
  const { count: eoCount, error: cErr } = await supabase
    .from('easyorders_orders')
    .select('short_id', { count: 'exact', head: true })
    .eq('workspace_id', view.workspace.id);
  if (cErr || !eoCount) { card.hidden = true; return; }

  // نحدّث الكشف (أفضل جهد — لو فشل بنكمّل بالموجود)
  try { await supabase.rpc('detect_dropped_noqta', { p_workspace: view.workspace.id, p_window_days: 90 }); } catch (_e) { /* الكرون بيحدّث كل ساعة */ }

  const { data, error } = await supabase
    .from('easyorders_orders')
    .select('short_id, phone, government, total_cost, status, utm_source, created_at_src, synced_at')
    .eq('workspace_id', view.workspace.id)
    .eq('dropped', true)
    .order('synced_at', { ascending: false })
    .limit(100);
  if (error) { card.hidden = true; return; }

  card.hidden = false;
  if (countEl) {
    countEl.textContent = data.length ? `${data.length} ضايع` : 'صفر';
    countEl.className = 'pill ' + (data.length ? 'pill-down' : 'pill-up');
  }
  if (!data.length) {
    area.innerHTML = `<div class="muted empty">مفيش أوردرات ضايعة — كل أوردرات إيزي أوردر وصلت نقطة ✅</div>`;
    return;
  }
  const d = (r) => (r.created_at_src || r.synced_at || '').slice(0, 10) || '—';
  area.innerHTML = `
    <table>
      <thead><tr>
        <th>رقم الأوردر</th><th>المبلغ</th><th>الحالة في إيزي أوردر</th>
        <th>المحافظة</th><th>التليفون</th><th>المصدر</th><th>التاريخ</th>
      </tr></thead>
      <tbody>
        ${data.map((r) => `
          <tr>
            <td class="k">${esc(r.short_id || '—')}</td>
            <td>${fmt(r.total_cost, 'money')}</td>
            <td>${esc(r.status || '—')}</td>
            <td>${esc(r.government || '—')}</td>
            <td>${esc(r.phone || '—')}</td>
            <td>${esc(r.utm_source || '—')}</td>
            <td>${esc(d(r))}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

// ---- المخزون و DOH ----
async function loadStock() {
  const card = document.getElementById('stock-card');
  const area = document.getElementById('stock-area');
  if (!card || !area) return;
  const { data, error } = await supabase.rpc('dashboard_stock', { p_workspace: view.workspace.id });
  if (error || !data || !data.length) { card.hidden = true; return; }
  card.hidden = false;
  const dohCls = (d) => d == null ? '' : (d <= 3 ? 'pill-down' : d <= 7 ? '' : 'pill-up');
  area.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>المنتج</th><th>المتاح للبيع ${tip('stock_available')}</th><th>البيع اليومي ${tip('stock_daily')}</th><th>DOH ${tip('doh')}</th></tr></thead>
      <tbody>
        ${data.map((r) => {
          const av = r.available ?? r.stock;
          return `
          <tr>
            <td class="k">${esc(r.name || r.product_code)}</td>
            <td>${!av ? '<span class="pill pill-down">صفر</span>' : `<b>${fmt(av)}</b>`}</td>
            <td>${fmt(r.daily_orders)}</td>
            <td>${r.doh == null ? '—' : `<span class="pill ${dohCls(r.doh)}">${r.doh} يوم</span>`}</td>
          </tr>`; }).join('')}
      </tbody>
    </table></div>`;
}

// ---- الفنل ----
function pct(v) { return v == null ? '—' : (Number(v) * 100).toFixed(1) + '%'; }
async function loadFunnel() {
  const area = document.getElementById('funnel-area');
  if (!area) return;
  const { data, error } = await rpcC('dashboard_funnel', {
    p_workspace: view.workspace.id, p_from: view.from, p_to: view.to, p_project: view.filters.project || null,
  });
  if (error) { area.innerHTML = `<div class="err-box">${esc(error.message)}</div>`; return; }
  if (!data || !data.length) { area.innerHTML = `<div class="muted empty">مفيش حملات بصرف في الفترة دي — اربط ميتا الأول</div>`; return; }
  area.innerHTML = `
    <table>
      <thead><tr>
        <th>الحملة</th><th>المنتج</th><th>الصرف</th><th>أوردرات</th>
        <th>CTR</th><th>Hook</th><th>LPV%</th><th>CVR</th><th>CPP</th>
      </tr></thead>
      <tbody>
        ${data.map((r) => `
          <tr>
            <td class="k">${esc(r.campaign_name || r.campaign_id)}</td>
            <td>${esc(r.product_code || '—')}</td>
            <td>${fmt(r.spend, 'money')}</td>
            <td>${fmt(r.real_orders)}</td>
            <td>${pct(r.ctr)}</td>
            <td>${pct(r.hook_rate)}</td>
            <td>${pct(r.lpv_rate)}</td>
            <td>${pct(r.cvr)}</td>
            <td>${fmt(r.cpp, 'money')}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

// ---- أداء المنتجات ----
async function loadScore() {
  const area = document.getElementById('score-area');
  if (area) await productFullTable(area);
}

// جدول المنتجات الكامل: نفس أرقام الكروت العامة لكل منتج
async function productFullTable(area) {
  const args = { p_workspace: view.workspace.id, p_from: view.from, p_to: view.to, p_project: view.filters.project || null };
  const [{ data, error }, { data: pd }] = await Promise.all([rpcC('product_perf', args), rpcC('product_pnl', args)]);
  if (error) { area.innerHTML = `<div class="err-box">${esc(error.message)}</div>`; return; }
  const pnl = Object.fromEntries((pd || []).map((x) => [x.product, x]));
  const all = (data || []).map((r) => ({ ...r }));
  // منتجات عليها مصاريف بس من غير أوردرات ولا صرف
  (pd || []).forEach((x) => { if (!all.some((r) => r.product === x.product) && Number(x.direct_exp) + Number(x.shared_exp)) all.push({ product: x.product, orders: 0, ads: 0, net: 0, forecast_net: 0 }); });
  all.forEach((r) => {
    const x = pnl[r.product];
    r.expenses = x ? Number(x.direct_exp) + Number(x.shared_exp) : 0;
    r.net_exp = Number(r.net || 0) - r.expenses;
    r.fc_exp = Number(r.forecast_net || 0) - r.expenses;
  });
  const rows = all.filter((r) => Number(r.orders) || Number(r.ads) || r.expenses);
  if (!rows.length) { area.innerHTML = `<div class="muted empty">مفيش بيانات في الفترة دي</div>`; return; }
  const sum = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
  const div = (a, b) => (b ? a / b : null);
  const t = {};
  ['orders', 'confirmed', 'open_orders', 'delivered', 'returned', 'profit_delivered', 'forecast_profit_delivered', 'return_loss', 'ads', 'net', 'forecast_net', 'expenses', 'net_exp', 'fc_exp'].forEach((k) => { t[k] = sum(k); });
  // NDR المتوقع للإجمالي: مجموع المتوقّع تسليمه ÷ كل الأوردرات
  t.forecast_ndr = div(rows.reduce((a, r) => a + Number(r.forecast_ndr || 0) * Number(r.orders || 0), 0), t.orders);
  t.cr = div(t.confirmed, t.orders); t.dr = div(t.delivered, t.delivered + t.returned); t.ndr = div(t.delivered, t.orders);
  t.cpp = div(t.ads, t.orders); t.max_cpp = div(t.profit_delivered, t.orders);
  const m = (v) => (v == null || !isFinite(v) ? '—' : fmt(v, 'money'));
  const nc = (v) => `<td class="${Number(v) < 0 ? 'neg' : 'pos'}"><b>${m(v)}</b></td>`;
  const line = (r, total) => `
    <tr${total ? ' style="font-weight:700;border-top:2px solid var(--border, #ddd)"' : ''}>
      <td class="k">${esc(total ? 'الإجمالي' : pName(r.product))}</td>
      <td>${fmt(r.orders)}</td><td>${fmt(r.confirmed)}</td><td>${fmt(r.open_orders)}</td><td>${fmt(r.delivered)}</td><td>${fmt(r.returned)}</td>
      <td>${pct(r.cr)}</td><td>${pct(r.dr)}</td><td>${pct(r.ndr)}</td><td>${pct(r.forecast_ndr)}</td>
      <td>${m(r.profit_delivered)}</td><td>${m(r.forecast_profit_delivered)}</td><td>${m(r.return_loss)}</td><td>${m(r.ads)}</td>
      <td>${Number(r.orders) ? m(r.cpp) : '—'}</td><td>${Number(r.orders) ? m(r.max_cpp) : '—'}</td>
      ${nc(r.net)}${nc(r.forecast_net)}<td>${m(r.expenses)}</td>${nc(r.net_exp)}${nc(r.fc_exp)}
    </tr>`;
  area.innerHTML = `
    <div class="table-wrap"><table class="wide-table grp-table">
      <thead><tr class="grp-row"><th></th><th colspan="5">📦 الأوردرات</th><th colspan="4">📈 النسب</th><th colspan="3">💰 الربح</th><th colspan="3">📣 الإعلانات</th><th colspan="5">🧾 الصافي</th></tr><tr>
        <th>المنتج</th><th>أوردرات ${tip(TIPS.orders)}</th><th>متأكد ${tip(TIPS.confirmed)}</th><th>في الطريق ${tip(TIPS.in_progress)}</th><th>متسلّم ${tip(TIPS.delivered)}</th><th>مرتجع</th>
        <th>CR ${tip(TIPS.confirmation_rate)}</th><th>DR ${tip(TIPS.delivery_rate)}</th><th>NDR ${tip(TIPS.net_delivery_rate)}</th><th>NDR متوقّع ${tip(TIPS.forecast_ndr)}</th>
        <th>ربح المتسلّم ${tip(TIPS.profit_delivered)}</th><th>ربح المتسلّم المتوقّع ${tip(TIPS.forecast_profit_delivered)}</th><th>خسارة المرتجع ${tip(TIPS.return_loss)}</th><th>الإعلانات ${tip(TIPS.ad_spend)}</th>
        <th>CPP ${tip('الصرف ÷ الأوردرات: الإعلانات كلّفتك كام على كل أوردر.')}</th><th>Max CPP ${tip(TIPS.max_cpp)}</th><th>صافي الربح ${tip(TIPS.net_profit)}</th><th>صافي متوقّع ${tip(TIPS.forecast_net)}</th>
        <th>المصاريف ${tip('مصاريف المنتج نفسه (كرياتيف، عينات، توالف) + نصيبه من المصاريف العامة (مرتبات، اشتراكات...) حسب عدد المتسلّم بتاعه.')}</th>
        <th>صافي بعد المصاريف ${tip(TIPS.net_after_expenses)}</th><th>متوقّع بعد المصاريف ${tip(TIPS.forecast_net_after_expenses)}</th>
      </tr></thead>
      <tbody>${rows.map((r) => line(r)).join('')}${line(t, true)}</tbody>
    </table></div>
    <p class="muted" style="font-size:12px;margin:8px 0 0">
      <b>صافي الربح</b> = ربح المتسلّم − خسارة المرتجع والملغي (الشحن اللي بيضيع) − الإعلانات.
      <b>المتوقّع</b> = نفس الحساب + المتوقّع من الأوردرات اللي لسه في الطريق أو مستنية تأكيد، بنسبة تسليم وتأكيد كل منتج في آخر 60 يوم.
      <b>CPP</b> = الصرف ÷ الأوردرات. <b>Max CPP</b> = أقصى صرف على الأوردر من غير خسارة (ربح المتسلّم ÷ كل الأوردرات).
      <b>المصاريف</b> = مصاريف المنتج نفسه + نصيبه من المصاريف العامة حسب عدد المتسلّم.</p>`;
}

// ---- التنبيهات ----
// التنبيهات حسب المشروع: تنبيهات نقطة (المخزن، المحفظة، الفلفلمنت) بتختفي في صفقة، وتنبيهات منتجات صفقة بتختفي في نقطة
const NOQTA_ALERTS = new Set(['noqta_due', 'noqta_missed_payout', 'noqta_fee_high', 'noqta_unrecorded', 'noqta_balance', 'stock_low', 'awaiting_stock',
  'missing_cost', 'claims_open', 'stock_zero_campaign', 'stock_test', 'foreign_orders', 'foreign_blocked', 'unknown_status', 'unlinked']);
const PRODUCT_ALERTS = new Set(['cr_low', 'ndr_low', 'product_loss', 'cpp_high', 'campaign_cpo_high']);
let ALERTS = [];
const isSafqaName = (n) => (view.safqaGroups && view.safqaGroups.has(n)) || String(n || '').includes('صفقة');
// اسم المنتج في الجداول: منتجات صفقة عليها «(صفقة)»
const pName = (n) => (n && isSafqaName(n) && !String(n).includes('صفقة') ? `${n} (صفقة)` : n);
function alertProject(a) {
  const prod = String(a.product || '').split(' · ')[0];
  if (isSafqaName(prod) || String(a.detail || '').includes('صفقة') || [...(view.safqaGroups || [])].some((g) => String(a.detail || '').startsWith(g + ':'))) return 'safqa';
  if (a.kind === 'eo_balance_low') return String(a.product || '').includes('نقطة') ? 'noqta' : 'safqa';
  if (NOQTA_ALERTS.has(a.kind) || PRODUCT_ALERTS.has(a.kind)) return 'noqta';
  return '';
}
async function loadAlerts() {
  const { data, error } = await supabase.rpc('dashboard_alerts', { p_workspace: view.workspace.id });
  ALERTS = error || !data ? [] : data;
  paintAlerts();
}
function paintAlerts() {
  const area = document.getElementById('alerts-area');
  if (!area) return;
  const pr = view.filters.project || '';
  const data = ALERTS.filter((a) => !pr || !alertProject(a) || alertProject(a) === pr);
  if (!data.length) { area.innerHTML = ''; return; }
  const order = { critical: 0, warning: 1, info: 2 };
  data.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
  const icon = (k) => ({ product_loss: '📉', cpp_high: '💸', stock_zero_campaign: '🚨', sync_stale: '🔌', stock_test: '🧪', claims_open: '🧾', foreign_orders: '🚫', foreign_blocked: '🚫', noqta_unrecorded: '🏦', noqta_balance: '⚖️', awaiting_stock: '📦', missing_cost: '🏷️', unknown_status: '❓' }[k] || '⚠️');
  area.innerHTML = `
    <div class="alerts">
      ${data.map((a, i) => `
        <div class="alert alert-${a.severity}">
          <span class="alert-ic">${icon(a.kind)}</span>
          <div class="alert-body">
            <div class="alert-title">${esc(a.title)}</div>
            <div class="alert-detail">${esc(a.detail)}</div>
            <div class="alert-actions">
              <button class="btn-link" data-dismiss="${i}" data-days="1">فكّرني بكرة</button>
              <button class="btn-link" data-dismiss="${i}" data-days="">اقفل التنبيه</button>
            </div>
          </div>
        </div>`).join('')}
    </div>`;
  area.onclick = async (e) => {
    const b = e.target.closest('[data-dismiss]');
    if (!b) return;
    const a = data[Number(b.dataset.dismiss)];
    const days = b.dataset.days ? Number(b.dataset.days) : null;
    if (days === null && !confirm('التنبيه هيتقفل، ومش هيرجع غير لو الرقم بتاعه اتغيّر. أكمّل؟')) return;
    b.disabled = true;
    const { error: dErr } = await supabase.rpc('dismiss_alert', {
      p_workspace: view.workspace.id, p_kind: a.kind, p_subject: a.product || a.title, p_value: a.value, p_days: days,
    });
    if (dErr) { b.disabled = false; return toast('حصلت مشكلة: ' + dErr.message, true); }
    toast(days ? 'هيرجعلك بكرة' : 'اتقفل التنبيه');
    await loadAlerts();
  };
}

function wireControls(root) {
  root.querySelector('#presets').onclick = async (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const key = btn.dataset.preset;
    if (key === '__custom') {
      view.custom = true;
      root.querySelector('#from').value = view.from; root.querySelector('#to').value = view.to;
      root.querySelector('#daterange').hidden = false;
    } else {
      view.custom = false;
      view.preset = key;
      [view.from, view.to] = presetRange(key);
      root.querySelector('#daterange').hidden = true;
    }
    root.querySelectorAll('#presets .chip[data-preset]').forEach((c) =>
      c.classList.toggle('chip-on', c.dataset.preset === (view.custom ? '__custom' : view.preset)));
    if (!view.custom) await refreshData();
  };

  root.querySelector('#apply-range').onclick = async () => {
    const f = root.querySelector('#from').value, t = root.querySelector('#to').value;
    if (!f || !t) return toast('اختار الفترة', true);
    // لو اتكتبوا بالعكس نعدلهم بدل ما نرفض
    const [a, b] = f <= t ? [f, t] : [t, f];
    root.querySelector('#from').value = a; root.querySelector('#to').value = b;
    view.from = a; view.to = b;
    await refreshData();
  };

  root.querySelector('#project-bar').onclick = async (e) => {
    const b = e.target.closest('[data-proj]'); if (!b) return;
    if (b.dataset.proj) view.filters.project = b.dataset.proj; else delete view.filters.project;
    root.querySelectorAll('#project-bar .proj').forEach((x) => x.classList.toggle('chip-on', x === b));
    const dash = root.querySelector('.dash'); dash?.classList.add('is-loading');
    if (dash) dash.dataset.project = view.filters.project || '';
    paintAlerts(); renderFilters(root);
    await Promise.all([loadKpis(), loadBreakdown(), loadFunnel(), loadScore(), loadSafqaMoney(), loadTax()]);
    dash?.classList.remove('is-loading');
  };

  root.querySelector('#clear-filters').onclick = async () => {
    view.filters = view.filters.project ? { project: view.filters.project } : {};
    renderFilters(root);
    await refreshData();
  };

  root.querySelector('#bd-tabs').onclick = async (e) => {
    const btn = e.target.closest('[data-dim]');
    if (!btn) return;
    view.dimension = btn.dataset.dim;
    root.querySelectorAll('#bd-tabs .tab').forEach((t) => t.classList.toggle('tab-on', t.dataset.dim === view.dimension));
    await loadBreakdown();
  };

  renderFilters(root);
}

// ---- سحب يدوي ----
const ago = (t) => { if (!t) return '—'; const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'دلوقتي' : m < 60 ? `من ${m} دقيقة` : `من ${Math.floor(m / 60)} ساعة`; };
async function paintSyncInfo() {
  const el = document.getElementById('sync-info'); if (!el) return;
  const { data } = await supabase.rpc('last_syncs', { p_workspace: view.workspace.id });
  el.textContent = data ? `آخر سحب: الأوردرات ${ago(data.orders)} · الصرف ${ago(data.ads)} (تلقائي كل 15 دقيقة)` : '';
}
function wireSync() {
  const ob = document.getElementById('sync-orders'), ab = document.getElementById('sync-ads');
  if (!ob || !ab) return;
  paintSyncInfo();
  ob.onclick = async () => {
    ob.disabled = true; const t0 = ob.textContent; ob.textContent = '⏳ بيسحب…';
    const before = (await supabase.rpc('last_syncs', { p_workspace: view.workspace.id })).data?.orders;
    const { data, error } = await supabase.rpc('sync_orders_now', { p_workspace: view.workspace.id });
    if (error) { toast(error.message, true); ob.disabled = false; ob.textContent = t0; return; }
    if (data?.started === 0) { toast('مفيش ربط نقطة على الحساب ده.', true); ob.disabled = false; ob.textContent = t0; return; }
    // نستنى لحد ما السحب يخلص (بحد أقصى دقيقتين)
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const now = (await supabase.rpc('last_syncs', { p_workspace: view.workspace.id })).data?.orders;
      if (now && now !== before) break;
    }
    clearDashCache(); await refreshData(); await paintSyncInfo();
    toast('خلص سحب الأوردرات.'); ob.disabled = false; ob.textContent = t0;
  };
  ab.onclick = async () => {
    ab.disabled = true; const t0 = ab.textContent; ab.textContent = '⏳ بيسحب…';
    try { const { error } = await supabase.functions.invoke('sync-meta', { body: { workspace_id: view.workspace.id } }); if (error) throw error; clearDashCache(); await refreshData(); await paintSyncInfo(); toast('خلص سحب صرف الإعلانات.'); }
    catch (e) { toast('السحب فشل، جرّب تاني.', true); }
    ab.disabled = false; ab.textContent = t0;
  };
}

async function refreshData() {
  updateRangeLabel();
  const dash = document.querySelector('.dash'); dash?.classList.add('is-loading');
  await Promise.all([loadKpis(), loadBreakdown(), loadFunnel(), loadScore(), loadStock(), loadOptions(), loadSafqaMoney(), loadTax()]);
  dash?.classList.remove('is-loading');
  prefetchProjects();
}

// بعد ما الصفحة تفتح، نجهّز أرقام المشروعين التانيين في الخلفية عشان الزرار يفتح على طول
function prefetchProjects() {
  const base = { ...view.filters }; delete base.project;
  for (const pr of ['', 'noqta', 'safqa']) {
    if ((view.filters.project || '') === pr) continue;
    const f = pr ? { ...base, project: pr } : base;
    const a = { p_workspace: view.workspace.id, p_from: view.from, p_to: view.to };
    rpcC('dashboard_kpis', { ...a, p_filters: f });
    rpcC('dashboard_funnel', { ...a, p_project: pr || null });
    if (!Object.keys(base).length) { rpcC('product_perf', { ...a, p_project: pr || null }); rpcC('product_pnl', { ...a, p_project: pr || null }); }
  }
}

function updateRangeLabel() {
  const el = document.getElementById('range-label');
  if (el) el.textContent = `📅 ${view.from} → ${view.to}`;
}

// ---- الكروت ----
async function loadKpis() {
  updateRangeLabel();
  const area = document.getElementById('kpi-area');
  const { data, error } = await rpcC('dashboard_kpis', {
    p_workspace: view.workspace.id, p_from: view.from, p_to: view.to, p_filters: view.filters,
  });
  if (error) { area.innerHTML = `<div class="err-box">${esc(error.message)}</div>`; return; }
  const cur = data.current || {}, chg = data.change_pct || {};

  const group = (title, cards) => `
    <h3 class="group-title">${title}</h3>
    <div class="kpi-grid">
      ${cards.map(([k, label, kind]) => `
        <div class="kpi">
          <div class="kpi-label">${label} ${tip(TIPS[k])}</div>
          <div class="kpi-value">${fmt(cur[k], kind)}</div>
          ${NO_CHANGE.has(k) ? '' : changePill(chg[k])}
        </div>`).join('')}
    </div>`;

  area.innerHTML = group('📦 الأوردرات', ORDER_CARDS) + group('💰 الأرباح', PROFIT_CARDS) + group('🎯 المؤشرات', RATE_CARDS);
}

// ---- التقسيم ----
async function loadBreakdown() {
  const area = document.getElementById('bd-area');
  if (view.dimension === 'product_code' && !Object.entries(view.filters || {}).some(([k, v]) => k !== 'project' && v && v.length)) return productFullTable(area);
  const { data, error } = await rpcC('dashboard_breakdown', {
    p_workspace: view.workspace.id, p_from: view.from, p_to: view.to,
    p_dimension: view.dimension, p_filters: view.filters,
  });
  if (error) { area.innerHTML = `<div class="err-box">${esc(error.message)}</div>`; return; }
  if (!data.length) { area.innerHTML = `<div class="muted empty">مفيش بيانات في الفترة دي</div>`; return; }

  // المنتج: نجيب كمان الصافي بعد الإعلانات والمصاريف (نفس أرقام صفحة الأرباح)
  const isProduct = view.dimension === 'product_code';
  const noFilters = !Object.entries(view.filters || {}).some(([k, v]) => k !== 'project' && v && v.length);
  let pnl = null;
  if (isProduct && noFilters) return productFullTable(area);
  const showNet = isProduct && pnl;
  const netCell = (v) => `<td class="${Number(v) < 0 ? 'neg' : 'pos'}"><b>${fmt(v, 'money')}</b></td>`;
  const isStatus = view.dimension === 'status';
  const isSource = view.dimension === 'source';
  const label = (k) => isStatus ? (STATUS_LABEL[k] || k) : isSource ? (SOURCE_LABEL[k] || k) : k;

  area.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr>
          <th>${{product_code:'المنتج',governorate:'المحافظة',marketer_code:'المسوّق',status:'الحالة',platform:'المنصة'}[view.dimension]}</th>
          <th>أوردرات</th><th>متأكد</th><th>متسلّم</th><th>مرتجع</th>
          <th>ربح المتسلّم</th><th>CR</th><th>DR</th><th>NDR</th><th>صرف</th>
          ${showNet ? '<th>بعد الإعلانات</th><th>مصاريف</th><th>الصافي</th>' : ''}
        </tr></thead>
        <tbody>
          ${data.map((r) => `
            <tr>
              <td class="k">${esc(pName(label(r.key)) || '(فاضي)')}</td>
              <td>${fmt(r.orders)}</td>
              <td>${fmt(r.confirmed)}</td>
              <td>${fmt(r.delivered)}</td>
              <td>${fmt(r.returned)}</td>
              <td>${fmt(r.profit_delivered, 'money')}</td>
              <td>${r.confirmation_rate == null ? '—' : fmt(r.confirmation_rate, 'pct')}</td>
              <td>${r.delivery_rate == null ? '—' : fmt(r.delivery_rate, 'pct')}</td>
              <td>${Number(r.orders) ? fmt(Number(r.delivered) / Number(r.orders), 'pct') : '—'}</td>
              <td>${fmt(r.ad_spend, 'money')}</td>
              ${showNet ? (() => { const x = pnl[r.key]; if (!x) return '<td>—</td><td>—</td><td>—</td>';
                return netCell(Number(x.profit_closed) - Number(x.ads)) + `<td>${fmt(Number(x.direct_exp) + Number(x.shared_exp), 'money')}</td>` + netCell(x.net); })() : ''}
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
    ${showNet ? `<p class="muted" style="font-size:12px;margin:8px 0 0">«بعد الإعلانات» = ربح الأوردرات اللي اتقفلت (المتسلّم − خسارة المرتجع) − الصرف. «مصاريف» = مصاريف المنتج نفسه + نصيبه من المصاريف العامة حسب عدد المتسلّم. «الصافي» = بعد الإعلانات − المصاريف، ونفس رقم صفحة الأرباح.</p>`
      : isProduct ? '<p class="muted" style="font-size:12px;margin:8px 0 0">الصافي بعد الإعلانات والمصاريف بيظهر لما تشيل الفلاتر.</p>' : ''}`;
}

// ---- فلوس نقطة وشركة الشحن ----
// أسئلة للمحاسب القانوني قبل ما الأرقام دي تتعتمد
const QS = [
  "هل بندفع ضريبة القيمة المضافة 14% جنب النظام المبسط، ولا المبسط بيغني عنها؟ ولو بندفعها، إقرارها كل 3 شهور؟",
  "ضريبة الدخل في المبسط نسبة من الإيراد في السنة بس، ولا فيه أي ضريبة تانية على الربح؟ وبتتدفع مرة واحدة في السنة ولا على دفعات؟",
  "المبيعات اللي الضريبة بتتحسب عليها: إجمالي اللي العميل دفعه شامل الشحن؟ المرتجع والملغي بيتخصموا؟ والمبلغ شامل القيمة المضافة ولا من غيرها؟",
  "الشريحة بتتحدد على مبيعات السنة كلها؟ ولو عدّينا 3 مليون في نص السنة، النسبة الأعلى بتتطبق على السنة كلها؟",
  "المساهمة التكافلية 0.25% من الإيرادات بتتطبق علينا وإحنا في المبسط؟ وبتتدفع إمتى؟",
  "في القيمة المضافة، إيه الفواتير اللي ينفع نخصم ضريبتها: البضاعة، وفواتير نقطة (الشحن والتجهيز)، وإيزي أوردر، والإعلانات؟",
  "نقطة بتحصّل من العميل وتحوّل لنا: مين اللي يطلّع الإيصال الإلكتروني للعميل، إحنا ولا نقطة؟ وبيتعمل إزاي على كل أوردر بيتسلّم؟",
  "إعلانات ميتا وتيك توك: لو سجّلنا الرقم الضريبي، الاحتساب العكسي بيتسجّل في الإقرار إزاي؟ وهل ميتا بتشيل الـ 14% زي تيك توك؟",
  "التأمينات من يناير 2027: الحد الأدنى 3,200 ج والنسبة 21% ولا 22%؟ ونأمّن على كام مدير؟",
  "الشغل اللي فات من 17/8 قبل التأسيس: هل عليه ضرايب، ولا المبسط بيعفي من المحاسبة عن الفترة اللي قبل التسجيل؟"
];

async function loadTax() {
  const area = document.getElementById('tax-area');
  if (!area) return;
  const { data: d, error } = await rpcC('tax_estimate', { p_workspace: view.workspace.id, p_from: view.from, p_to: view.to });
  if (error || !d) { area.innerHTML = `<div class="err-box">${esc(error?.message || 'مفيش بيانات')}</div>`; return; }
  const pct = d.rate == null ? 'فوق 20 مليون (النظام العادي)' : `${(Number(d.rate) * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
  const box = (label, v, sub, cls = '') => `<div class="kpi ${cls}"><div class="kpi-label">${label}</div><div class="kpi-value">${fmt(v, 'money')}</div>${sub ? `<div class="muted" style="font-size:12px;margin-top:4px">${sub}</div>` : ''}</div>`;
  area.innerHTML = `
    <div class="kpi-grid">
      ${box('المبيعات في الفترة', d.period_sales, 'إجمالي الأوردرات المتسلّمة')}
      ${box(`ضريبة الدخل المبسطة (${pct})`, d.income_tax, 'نسبة من المبيعات، مش من الربح')}
      ${box('المساهمة التكافلية (0.25%)', d.takaful, 'من إجمالي الإيرادات، وبتتدفع مع الإقرار السنوي')}
      ${box('القيمة المضافة على المبيعات (14%)', d.vat_out, 'الحد الأقصى، وإقرارها كل 3 شهور. بيقل بضريبة فواتير المشتريات والشحن', 'kpi-bad')}
    </div>
    <h3 class="group-title" style="margin-top:14px">📅 على السنة</h3>
    <div class="kpi-grid">
      ${box('المبيعات المتوقعة في السنة', d.annual_est, `على مبيعات آخر 30 يوم مقفولين (${fmt(d.last30_sales, 'money')})`)}
      <div class="kpi"><div class="kpi-label">الشريحة</div><div class="kpi-value">${pct}</div></div>
      ${box('ضريبة الدخل في السنة', d.annual_income_tax, '')}
      ${box('القيمة المضافة في السنة (حد أقصى)', d.annual_vat_out, 'من غير خصم فواتير المشتريات', 'kpi-bad')}
    </div>
    <p class="note muted" style="font-size:12.5px;margin:10px 0 0">الشريحة بتتحدد بمبيعات السنة كلها، والنسبة بتتطبق على كل المبيعات. الشرايح: أقل من 500 ألف 0.4% · لحد 2 مليون 0.5% · لحد 3 مليون 0.75% · لحد 10 مليون 1% · لحد 20 مليون 1.5%. صفقة مش داخلة في الحسبة دي. الأرقام تقديرية للتخطيط لحد ما المحاسب القانوني يأكدها، وهو اللي يحسب الإقرار.</p>
    <details style="margin-top:12px"><summary><b>❓ أسئلة للمحاسب القانوني (${QS.length})</b></summary>
      <ol style="margin:8px 0 0;padding-inline-start:20px;line-height:1.9">${QS.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>
    </details>`;
}

async function loadSafqaMoney() {
  const area = document.getElementById('safqa-money');
  if (!area || view.filters.project !== 'safqa') return;
  const { data: d, error } = await rpcC('safqa_money', { p_workspace: view.workspace.id, p_from: view.from, p_to: view.to });
  if (error || !d) { area.innerHTML = `<div class="err-box">${esc(error?.message || 'مفيش بيانات')}</div>`; return; }
  const left = Number(d.delivered_all) - Number(d.received);
  const box = (label, v, sub) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${fmt(v, 'money')}</div>${sub ? `<div class="muted" style="font-size:12px">${sub}</div>` : ''}</div>`;
  area.innerHTML = `<div class="kpi-grid">
    ${box('عمولات اتسلّمت في الفترة', d.period_delivered, `${d.period_delivered_n} أوردر`)}
    ${box('عمولات جاية (لو اتسلّموا)', d.open, `${d.open_n} أوردر شغّال، منهم ${d.shipping_n} في الشحن`)}
    ${box('اتحوّل من صفقة', d.received, 'مسجّل في الخزنة «وارد صفقة»')}
    ${box('لسه عند صفقة', left, 'عمولات اتسلّمت ولسه ما اتحوّلتش')}
  </div>`;
}

async function loadFees() {
  const area = document.getElementById('fees-area');
  if (!area) return;
  const { data, error } = await supabase.rpc('provider_fees', { p_workspace: view.workspace.id, p_from: view.from, p_to: view.to });
  if (error) { area.innerHTML = `<div class="err-box">${esc(error.message)}</div>`; return; }
  const rows = data || [];
  if (!rows.length) { area.innerHTML = '<div class="muted empty">مفيش خصومات من نقطة في الفترة دي</div>'; return; }
  const keys = ['orders', 'fulfillment', 'packing', 'noqta_total', 'ship_delivered', 'ship_returns', 'ship_extra', 'ship_total', 'grand_total'];
  const t = Object.fromEntries(keys.map((k) => [k, rows.reduce((a, r) => a + Number(r[k] || 0), 0)]));
  const m = (v) => fmt(v, 'money');
  const card = (label, v, tp) => `<div class="kpi"><div class="kpi-label">${label} ${tip(tp)}</div><div class="kpi-value">${m(v)}</div></div>`;
  const line = (r, total) => `<tr${total ? ' style="font-weight:700;border-top:2px solid var(--border, #ddd)"' : ''}>
    <td class="k">${esc(total ? 'الإجمالي' : r.product)}</td><td>${fmt(r.orders)}</td>
    <td>${m(r.fulfillment)}</td><td>${m(r.packing)}</td><td><b>${m(r.noqta_total)}</b></td>
    <td>${m(r.ship_delivered)}</td><td>${m(r.ship_returns)}</td><td>${m(r.ship_extra)}</td><td><b>${m(r.ship_total)}</b></td>
    <td><b>${m(r.grand_total)}</b></td></tr>`;
  area.innerHTML = `
    <div class="kpi-grid">
      ${card('نقطة خدت', t.noqta_total, 'رسوم نقطة نفسها: 19 ج على كل أوردر بيخرج للشحن (تجهيز وتخزين) + 5 ج تغليف.')}
      ${card('شركة الشحن خدت', t.ship_total, 'شحن الأوردرات اللي اتسلّمت + شحن المرتجع + رسوم إضافية (فتح ومعاينة الشحنة، فروق مناطق زي الساحل).')}
      ${card('منهم شحن مرتجع', t.ship_returns, 'شحن الأوردرات اللي العميل رفضها، قبل أو بعد ما توصل له.')}
      ${card('الإجمالي', t.grand_total, 'كل اللي اتخصم من محفظتك في نقطة كمصاريف في الفترة دي.')}
    </div>
    <div class="table-wrap"><table class="wide-table">
      <thead><tr><th>المنتج</th><th>أوردرات</th>
        <th>تجهيز نقطة (19) ${tip('19 ج على كل أوردر بيخرج من مخزن نقطة.')}</th><th>تغليف (5) ${tip('5 ج تغليف على كل أوردر.')}</th><th>إجمالي نقطة</th>
        <th>شحن المتسلّم</th><th>شحن المرتجع</th><th>رسوم شحن إضافية ${tip('فتح ومعاينة الشحنة، وفروق الشحن لمناطق زي الساحل ومطروح.')}</th><th>إجمالي الشحن</th>
        <th>الإجمالي</th></tr></thead>
      <tbody>${rows.map((r) => line(r)).join('')}${line(t, true)}</tbody>
    </table></div>
    <p class="muted" style="font-size:12px;margin:8px 0 0">الأرقام دي من محفظة نقطة، بتاريخ الخصم مش بتاريخ الأوردر. ومتاحة من 23/11 (من وقت ما اتربطت المحفظة). الفلوس دي داخلة أصلًا في حساب ربح كل أوردر، يعني مش بتتخصم تاني من الصافي.</p>`;
}

// ---- شرح الأرقام (ⓘ) ----
document.addEventListener('click', (e) => {
  const b = e.target.closest('.info-i');
  document.querySelectorAll('.tip-pop').forEach((x) => { if (!b || x.dataset.for !== b.dataset.tip) x.remove(); });
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  if (document.querySelector('.tip-pop')) { document.querySelector('.tip-pop').remove(); return; }
  const pop = document.createElement('div'); pop.className = 'tip-pop'; pop.dataset.for = b.dataset.tip; pop.textContent = b.dataset.tip;
  document.body.appendChild(pop);
  const r = b.getBoundingClientRect(); const w = Math.min(300, window.innerWidth - 16);
  pop.style.width = w + 'px';
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  pop.style.top = (r.bottom + window.scrollY + 6) + 'px';
});

// ---- الفلاتر ----
async function loadOptions() {
  const { data, error } = await supabase.rpc('filter_options', {
    p_workspace: view.workspace.id, p_from: view.from, p_to: view.to,
  });
  if (error) return;
  view.options = data;
  renderFilters(document);
}

function renderFilters(root) {
  const host = (root.getElementById ? root : document).getElementById('filters');
  if (!host) return;
  const opt = view.options || {};
  host.innerHTML = FILTER_DEFS.map(([key, label]) => {
    let values = [];
    const pr = view.filters.project || '';
    const inProj = (name) => !pr || (isSafqaName(name) ? pr === 'safqa' : pr === 'noqta');
    if (key === 'product_code') values = (opt.product || []).filter((p) => inProj(p.name || p.code)).map((p) => ({ v: p.code, t: p.name || p.code }));
    else if (key === 'source') values = (opt[key] || []).filter((v) => !pr || (v === 'safqa') === (pr === 'safqa')).map((v) => ({ v, t: labelFor(key, v) }));
    else values = (opt[key] || []).map((v) => ({ v, t: labelFor(key, v) }));
    const active = view.filters[key] || [];
    if (!values.length && !active.length) return '';
    return `
      <details class="filter ${active.length ? 'has-active' : ''}">
        <summary>${label}${active.length ? ` <b>(${active.length})</b>` : ''}</summary>
        <div class="filter-opts">
          ${values.map((o) => `
            <label><input type="checkbox" data-filter="${key}" value="${esc(o.v)}" ${active.includes(String(o.v)) ? 'checked' : ''}/> ${esc(o.t)}</label>
          `).join('') || '<span class="muted">—</span>'}
        </div>
      </details>`;
  }).join('');

  host.querySelectorAll('input[data-filter]').forEach((inp) => {
    inp.onchange = async () => {
      const key = inp.dataset.filter, val = inp.value;
      const set = new Set(view.filters[key] || []);
      inp.checked ? set.add(val) : set.delete(val);
      if (set.size) view.filters[key] = [...set]; else delete view.filters[key];
      await Promise.all([loadKpis(), loadBreakdown()]);
    };
  });
}

function labelFor(key, v) {
  if (key === 'status') return STATUS_LABEL[v] || v;
  if (key === 'source') return SOURCE_LABEL[v] || v;
  return v;
}
