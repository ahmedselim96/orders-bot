import { supabase, esc, toast, arabicError } from './supabaseClient.js';
import { partnersTable } from './treasury.js';

// الأرباح شهر بشهر + الفوركاست + ربح كل منتج + الشركاء
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (m) => { const [y, mm] = m.split('-'); return `${AR_MONTHS[Number(mm) - 1]} ${y}`; };
const money = (v) => (v == null || !isFinite(v) ? '—' : Math.round(Number(v)).toLocaleString('ar-EG') + ' ج');
const pct = (v) => (v == null ? '—' : (Number(v) * 100).toFixed(1) + '%');
const cls = (v) => (Number(v) < 0 ? 'neg' : 'pos');
const verdict = (v) => (Number(v) >= 0 ? '<span class="pill pill-up">✅ مكسب</span>' : '<span class="pill pill-down">🔻 خسارة</span>');
const nowMonth = () => new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 7);

function monthBounds(m) {
  const [y, mm] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  return [`${m}-01`, `${m}-${String(last).padStart(2, '0')}`];
}

export async function renderProfit(container, workspace) {
  container.innerHTML = '<div class="loading">جاري التحميل…</div>';
  const [mRes, pRes, wRes] = await Promise.all([
    supabase.rpc('monthly_pnl', { p_workspace: workspace.id }),
    supabase.rpc('partner_profit_shares', { p_workspace: workspace.id }),
    supabase.rpc('profit_whereabouts', { p_workspace: workspace.id }),
  ]);
  if (mRes.error) { container.innerHTML = ''; return toast(arabicError(mRes.error), true); }
  const months = (mRes.data || []).filter((r) => Number(r.orders) || Number(r.ads) || Number(r.expenses));
  const cur = nowMonth();
  const thisM = months.find((r) => r.month === cur);
  const lastM = months.find((r) => r.month < cur);
  const total = months.reduce((a, r) => a + Number(r.net), 0);
  const totalFc = months.reduce((a, r) => a + Number(r.net_fc), 0);
  const partners = pRes.data || [];
  const w = wRes.data;

  const card = (title, v, sub) => `<div class="kpi"><div class="kpi-label">${title}</div>
    <div class="kpi-value ${cls(v)}">${money(v)}</div>${sub ? `<div class="muted" style="font-size:12px;margin-top:4px">${sub}</div>` : ''}</div>`;

  container.innerHTML = `
    <section class="card">
      <h2>💰 الأرباح</h2>
      <div class="kpi-grid">
        ${lastM ? card(`${monthName(lastM.month)} (الشهر اللي فات)`, lastM.net, (Number(lastM.net) >= 0 ? '✅ مكسب' : '🔻 خسارة') + (Number(lastM.open_orders) + Number(lastM.pending_orders) ? ` — والمتوقع بعد ما يتقفل ${money(lastM.net_fc)}` : ' — الشهر اتقفل')) : ''}
        ${thisM ? card(`${monthName(thisM.month)}: اللي اتحقق لحد النهارده`, thisM.net, `${thisM.open_orders} أوردر في الطريق و${thisM.pending_orders} مستني تأكيد`) : ''}
        ${thisM ? card(`${monthName(thisM.month)}: المتوقع (فوركاست)`, thisM.net_fc, Number(thisM.net_fc) >= 0 ? '↗️ رايحين على مكسب' : '↘️ رايحين على خسارة') : ''}
        ${card('إجمالي المكسب من أول يوم', total, `والمتوقع بعد الأوردرات المفتوحة ${money(totalFc)}`)}
      </div>
      <p class="muted" style="font-size:12px;margin:10px 0 0">الصافي = ربح الأوردرات المتسلّمة (الإيراد − الشحن والفلفلمنت − تكلفة القطع) − خسارة المرتجع − الإعلانات − كل المصاريف (مرتبات، اشتراكات، EasyOrders، كرياتيف، رسوم تحويل، توالف وعينات). الأوردر بيتحسب على الشهر اللي اتعمل فيه.</p>
    </section>

    <section class="card breakdown">
      <div class="bd-head"><h2>📅 شهر بشهر</h2></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الشهر</th><th>أوردرات</th><th>متسلّم</th><th>مرتجع</th><th>مفتوح</th><th>CR</th><th>DR</th><th>DR متوقع</th><th>NDR</th><th>NDR متوقع</th>
          <th>ربح الأوردرات</th><th>الإعلانات</th><th>المصاريف</th><th>الصافي</th><th>الصافي المتوقع</th><th></th></tr></thead>
        <tbody>${months.map((r) => {
          const open = Number(r.open_orders) + Number(r.pending_orders);
          return `<tr>
          <td class="k">${monthName(r.month)}</td>
          <td>${r.orders}</td><td>${r.delivered}</td><td>${r.returned}</td><td>${open || '—'}</td>
          <td>${pct(r.cr)}</td><td>${pct(r.dr)}</td><td>${open ? pct(r.dr_fc) : '—'}</td>
          <td>${pct(r.ndr)}</td><td>${open ? pct(r.ndr_fc) : '—'}</td>
          <td class="${cls(r.profit_closed)}">${money(r.profit_closed)}</td>
          <td>${money(r.ads)}</td><td>${money(r.expenses)}</td>
          <td class="${cls(r.net)}"><b>${money(r.net)}</b></td>
          <td class="${cls(r.net_fc)}">${open ? money(r.net_fc) : '—'}</td>
          <td>${verdict(open ? r.net_fc : r.net)}</td></tr>`;
        }).join('')}
        <tr style="font-weight:700;border-top:2px solid var(--border)"><td class="k">الإجمالي</td><td colspan="12"></td>
          <td class="${cls(total)}">${money(total)}</td><td class="${cls(totalFc)}">${money(totalFc)}</td><td></td></tr>
        </tbody></table></div>
      <p class="muted" style="font-size:12px;margin:10px 0 0">
        <b>الفوركاست:</b> كل أوردر مفتوح (متأكد أو في الشحن) بيتحسب بنسبة التسليم الفعلية لنفس المنتج في آخر 60 يوم:
        المكسب المتوقع = DR × ربح الأوردر لو اتسلّم + (1 − DR) × متوسط خسارة المرتجع. الأوردر اللي لسه مستني تأكيد بيتضرب كمان في نسبة التأكيد.
        أوردرات «في انتظار الاستوك» مش داخلة في الفوركاست. <b>DR</b> = المتسلّم ÷ (المتسلّم + المرتجع). <b>NDR</b> = المتسلّم ÷ كل الأوردرات.</p>
    </section>

    <section class="card breakdown">
      <div class="bd-head"><h2>📦 ربح كل منتج</h2>
        <select id="pp-month" class="view-ok">${months.map((r) => `<option value="${r.month}">${monthName(r.month)}</option>`).join('')}<option value="all">من أول يوم</option></select></div>
      <div id="pp-area"><div class="loading">جاري التحميل…</div></div>
      <p class="muted" style="font-size:12px;margin:10px 0 0">المصروف اللي مكتوب عليه اسم منتج (زي كرياتيف أو توالف) بيروح للمنتج ده على طول. باقي المصاريف العامة (مرتبات، اشتراكات، EasyOrders، رسوم تحويل) بتتوزع على المنتجات على حسب عدد الأوردرات المتسلّمة لكل منتج في نفس الفترة.</p>
    </section>

    <section class="card breakdown">
      <div class="bd-head"><h2>🤝 الشركاء</h2></div>
      ${partners.length ? partnersTable(partners) : '<div class="muted empty">مفيش شركاء متسجّلين. لو الشغل شراكة، ضيف الشركاء من صفحة الخزنة.</div>'}
    </section>

    ${w ? `<section class="card">
      <h2>🧮 مراجعة الأرقام</h2>
      <p class="muted" style="margin:0 0 8px">رأس المال + المكسب من أول يوم − سحوبات الشركاء لازم يساوي الفلوس والبضاعة اللي موجودة فعلًا.</p>
      <dl class="meta adm-meta">
        <div><dt>المفروض يكون معاكم</dt><dd>${money(w.should_have)}</dd></div>
        <div><dt>كاش في الخزنة</dt><dd>${money(w.cash)}</dd></div>
        <div><dt>عند الفلفلمنت</dt><dd>${money(w.noqta)}</dd></div>
        <div><dt>بضاعة في المخزن (بالتكلفة)</dt><dd>${money(Number(w.stock) + Number(w.goods_in_transit || 0))}</dd></div>
        <div><dt>رصيد أكونتات الإعلانات</dt><dd>${money(w.ads_balance)}</dd></div>
        <div><dt>مستحقات عند المزوّدين</dt><dd>${money(w.claims)}</dd></div>
        <div><dt>فرق مش متفسّر</dt><dd class="${Math.abs(Number(w.other)) > 1000 ? 'neg' : ''}">${money(w.other)}</dd></div>
      </dl>
    </section>` : ''}`;

  const sel = container.querySelector('#pp-month');
  const loadProducts = async () => {
    const area = container.querySelector('#pp-area');
    area.innerHTML = '<div class="loading">جاري التحميل…</div>';
    const [from, to] = sel.value === 'all' ? ['2000-01-01', '2100-01-01'] : monthBounds(sel.value);
    const { data, error } = await supabase.rpc('product_pnl', { p_workspace: workspace.id, p_from: from, p_to: to });
    if (error) { area.innerHTML = `<div class="err-box">${esc(error.message)}</div>`; return; }
    const rows = (data || []).filter((r) => Number(r.orders) || Number(r.ads) || Number(r.direct_exp));
    if (!rows.length) { area.innerHTML = '<div class="muted empty">مفيش بيانات في الفترة دي</div>'; return; }
    const s = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
    const anyOpen = rows.some((r) => Number(r.open_orders));
    area.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>المنتج</th><th>أوردرات</th><th>متسلّم</th><th>مرتجع</th><th>مفتوح</th><th>DR</th><th>NDR</th>${anyOpen ? '<th>NDR متوقع</th>' : ''}
        <th>ربح الأوردرات</th><th>الإعلانات</th><th>مصاريف خاصة بيه</th><th>نصيبه من المصاريف العامة</th><th>الصافي</th>${anyOpen ? '<th>الصافي المتوقع</th>' : ''}</tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td class="k">${esc(r.product)}</td><td>${r.orders}</td><td>${r.delivered}</td><td>${r.returned}</td><td>${Number(r.open_orders) || '—'}</td>
        <td>${pct(r.dr)}</td><td>${pct(r.ndr)}</td>${anyOpen ? `<td>${Number(r.open_orders) ? pct(r.ndr_fc) : '—'}</td>` : ''}
        <td class="${cls(r.profit_closed)}">${money(r.profit_closed)}</td><td>${money(r.ads)}</td>
        <td>${money(r.direct_exp)}</td><td>${money(r.shared_exp)}</td>
        <td class="${cls(r.net)}"><b>${money(r.net)}</b></td>${anyOpen ? `<td class="${cls(r.net_fc)}">${money(r.net_fc)}</td>` : ''}</tr>`).join('')}
        <tr style="font-weight:700;border-top:2px solid var(--border)"><td class="k">الإجمالي</td>
          <td>${s('orders')}</td><td>${s('delivered')}</td><td>${s('returned')}</td><td>${s('open_orders') || '—'}</td><td></td><td></td>${anyOpen ? '<td></td>' : ''}
          <td>${money(s('profit_closed'))}</td><td>${money(s('ads'))}</td><td>${money(s('direct_exp'))}</td><td>${money(s('shared_exp'))}</td>
          <td class="${cls(s('net'))}">${money(s('net'))}</td>${anyOpen ? `<td class="${cls(s('net_fc'))}">${money(s('net_fc'))}</td>` : ''}</tr>
      </tbody></table></div>`;
  };
  if (sel) { sel.onchange = loadProducts; loadProducts(); }
}
