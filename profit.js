import { supabase, esc, toast, arabicError } from './supabaseClient.js';
import { partnersTable, whereCard, adsCard } from './treasury.js';
import { tip } from './dashboard.js';

// الأرباح شهر بشهر + الفوركاست + ربح كل منتج + الشركاء
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (m) => { const [y, mm] = m.split('-'); return `${AR_MONTHS[Number(mm) - 1]} ${y}`; };
const money = (v) => (v == null || !isFinite(v) ? '—' : Math.round(Number(v)).toLocaleString('en-US') + ' ج');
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
  const [mRes, pRes, wRes, aRes] = await Promise.all([
    supabase.rpc('monthly_pnl', { p_workspace: workspace.id }),
    supabase.rpc('partner_profit_shares', { p_workspace: workspace.id }),
    supabase.rpc('profit_whereabouts', { p_workspace: workspace.id }),
    supabase.rpc('ad_balances', { p_workspace: workspace.id }),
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

    ${partners.length ? salaryCard(months, partners) : ''}
    ${w ? whereCard(w) : ''}
    ${adsCard(aRes.data)}
    <section class="card breakdown" id="growth-card"><div class="loading">جاري التحميل…</div></section>`;

  renderGrowth(container.querySelector('#growth-card'), workspace);
  wireSalary(container, months, partners);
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


// ---- المؤشرات (ROAS / ROI ...) + مخطط الهدف ----
const num = (v, d = 1) => (v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
const pc0 = (v) => (v == null || !isFinite(v) ? '—' : Math.round(v * 100) + '%');
const GT = {
  roas: 'ROAS = إيراد الأوردرات المتسلّمة ÷ صرف الإعلانات. يعني كل جنيه إعلانات جاب كام جنيه مبيعات متسلّمة. «أقل حد» = الـ ROAS اللي تحته بتخسر (بعد تكلفة البضاعة والشحن ونقطة والمرتجع).',
  cpp: 'CPP = صرف الإعلانات ÷ عدد الأوردرات المتسلّمة = تكلفة الإعلان على الأوردر اللي اتسلّم فعلًا. «أقصى حد» = ربح الأوردر المتسلّم بعد خسارة المرتجع؛ لو الـ CPP عدّاه تبقى خسران.',
  cpo: 'CPO = صرف الإعلانات ÷ كل الأوردرات اللي جت (قبل التأكيد). «أقصى حد» = أعلى CPO تقدر تدفعه من غير خسارة بنسب التأكيد والتسليم الحالية.',
  aov: 'AOV = متوسط قيمة الأوردر المتسلّم. لو زوّدته (باندل، قطعتين، upsell) الربح بيزيد من غير صرف إعلانات زيادة.',
  roi_ads: 'ROI الإعلانات = صافي الربح بعد الإعلانات ÷ الإعلانات. 100% يعني كل جنيه إعلانات رجّع جنيه مكسب صافي فوقه.',
  margin: 'هامش الربح الصافي = الربح بعد الإعلانات والمصاريف ÷ إيراد المتسلّم.',
  roi_cap: 'ROI رأس المال = صافي الربح من أول المشروع ÷ رأس المال اللي اتحط.',
  roi_month: 'العائد الشهري = المكسب الصافي المتوقع في الشهر بالمعدل الحالي ÷ الفلوس اللي معاكم دلوقتي (رأس المال + الأرباح). ده معدل نمو فلوسكم في الشهر.',
};
const tipBtn = (k) => tip(GT[k]);
async function renderGrowth(el, workspace) {
  if (!el) return;
  const { data: g, error } = await supabase.rpc('growth_snapshot', { p_workspace: workspace.id, p_days: 30 });
  if (error || !g) { el.innerHTML = `<div class="muted empty">${error ? esc(arabicError(error)) : 'مفيش داتا'}</div>`; return; }
  const N = (k) => Number(g[k]) || 0;
  const d = N('delivered_cnt'), rev = N('revenue_delivered'), ads = N('ad_spend'), days = N('days');
  const grossAfterReturns = N('profit_delivered') + N('return_loss');           // ربح قبل الإعلانات بعد خسارة المرتجع
  const fcDel = d + (N('forecast_profit_delivered') - N('profit_delivered')) / (N('avg_profit') || 1);
  const pace = N('forecast_net_after_expenses') / days;                            // مكسب صافي متوقع في اليوم
  const netPerDel = fcDel ? N('forecast_net_after_expenses') / fcDel : 0;
  const m = {
    aov: d ? rev / d : null, roas: ads ? rev / ads : null, be_roas: grossAfterReturns > 0 ? rev / grossAfterReturns : null,
    cpp: d ? ads / d : null, be_cpp: d ? grossAfterReturns / d : null, cpo: N('cpo'), max_cpo: N('max_cpp'),
    roi_ads: ads ? N('net_profit') / ads : null, margin: rev ? N('net_after_expenses') / rev : null,
    roi_cap: N('capital') ? N('profit_all') / N('capital') : null,
    roi_month: N('equity') ? (pace * 30) / N('equity') : null,
  };
  const card = (label, val, sub, t, cls = '') => `<div class="kpi ${cls}"><div class="kpi-label">${label} ${tipBtn(t)}</div><div class="kpi-value">${val}</div>${sub ? `<div class="muted" style="font-size:12px">${sub}</div>` : ''}</div>`;
  const good = (a, b) => (a != null && b != null ? (a >= b ? 'kpi-good' : 'kpi-bad') : '');
  // اقتراحات حسب الأرقام
  const tips = [];
  if (m.roas && m.be_roas) {
    if (m.roas >= m.be_roas * 1.6) tips.push(`ROAS ${num(m.roas)} وأقل حد ${num(m.be_roas)}: فيه مساحة تزوّد الصرف على المنتجات الكسبانة تدريجي (20–30% كل يومين) وتراقب الـ CPP ما يعدّيش ${money(m.be_cpp)}.`);
    else if (m.roas < m.be_roas * 1.15) tips.push(`ROAS ${num(m.roas)} قريب من حد الخسارة ${num(m.be_roas)}: وقّف الحملات اللي الـ CPP فيها أعلى من ${money(m.be_cpp)} قبل ما تزوّد صرف.`);
  }
  if (N('confirmation_rate') && N('confirmation_rate') < 0.65) tips.push(`نسبة التأكيد ${pc0(N('confirmation_rate'))}: كل 5% زيادة في التأكيد ≈ ${num((N('orders') * 0.05 * N('delivery_rate') * netPerDel) / days * 30, 0)} ج مكسب زيادة في الشهر من غير ما تصرف جنيه إعلانات زيادة.`);
  if (N('delivery_rate') && N('delivery_rate') < 0.65) tips.push(`نسبة التسليم من المؤكد ${pc0(N('delivery_rate'))}: كل 5% زيادة ≈ ${num((N('confirmed') * 0.05 * netPerDel) / days * 30, 0)} ج في الشهر. ركّز على تأكيد العنوان والميعاد ورسالة قبل الشحن.`);
  if (N('stock') && N('equity') && N('stock') / N('equity') > 0.5) tips.push(`${pc0(N('stock') / N('equity'))} من فلوسكم بضاعة في المخزن: بيع الراكد (عروض/باندل) بيحوّله كاش يتصرف على الإعلانات.`);

  const defTarget = Math.ceil((N('equity') * 1.5) / 50000) * 50000;
  const defDate = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  el.innerHTML = `
    <div class="bd-head"><h2>🎯 المؤشرات والهدف</h2></div>
    <p class="muted" style="margin:0 0 10px">آخر ${days} يوم (${esc(g.from)} → ${esc(g.to)}). الأرقام المتوقعة بتحسب الأوردرات اللي لسه في الطريق بنسبة التسليم المعتادة.</p>
    <div class="kpi-grid">
      ${card('ROAS', num(m.roas), `أقل حد (تعادل): ${num(m.be_roas)}`, 'roas', good(m.roas, m.be_roas))}
      ${card('CPP', money(m.cpp), `أقصى حد: ${money(m.be_cpp)}`, 'cpp', good(m.be_cpp, m.cpp))}
      ${card('CPO', money(m.cpo), `أقصى حد: ${money(m.max_cpo)}`, 'cpo', good(m.max_cpo, m.cpo))}
      ${card('AOV', money(m.aov), '', 'aov')}
      ${card('ROI الإعلانات', pc0(m.roi_ads), '', 'roi_ads', good(m.roi_ads, 0))}
      ${card('هامش الربح الصافي', pc0(m.margin), '', 'margin', good(m.margin, 0))}
      ${card('ROI رأس المال', pc0(m.roi_cap), `من أول المشروع (${num(N('days_since_start'), 0)} يوم)`, 'roi_cap')}
      ${card('العائد الشهري', pc0(m.roi_month), `≈ ${money(pace * 30)} في الشهر`, 'roi_month')}
    </div>
    <h3 style="margin:18px 0 8px">عشان نوصل لـ…</h3>
    <form id="goal-form" class="view-ok" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
      <label>رأس المال المستهدف (ج)<input id="goal-t" type="number" min="0" step="1000" value="${defTarget}"></label>
      <label>قبل يوم<input id="goal-d" type="date" value="${defDate}"></label>
    </form>
    <div id="goal-out" style="margin-top:10px"></div>
    ${tips.length ? `<h3 style="margin:18px 0 8px">💡 اقتراحات من أرقامك</h3><ul style="margin:0;padding-inline-start:20px;line-height:1.9">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
  const out = el.querySelector('#goal-out');
  const calc = () => {
    const T = Number(el.querySelector('#goal-t').value) || 0;
    const end = new Date(el.querySelector('#goal-d').value);
    const left = Math.max(1, Math.ceil((end - Date.now()) / 864e5));
    const need = T - N('equity');
    if (need <= 0) { out.innerHTML = `<p class="pos">✅ إنتوا عدّيتوا الهدف ده: معاكم ${money(N('equity'))}.</p>`; return; }
    const perDay = need / left;
    const eta = pace > 0 ? Math.ceil(need / pace) : null;
    const etaDate = eta ? new Date(Date.now() + eta * 864e5).toISOString().slice(0, 10) : null;
    const curDel = fcDel / days, reqDel = netPerDel > 0 ? perDay / netPerDel : null;
    const ndr = N('forecast_ndr') || N('net_delivery_rate');
    const reqOrders = reqDel && ndr ? reqDel / ndr : null;
    const curOrders = N('orders') / days;
    const ok = pace >= perDay;
    out.innerHTML = `<div class="table-wrap"><table><tbody>
      <tr><td class="k">معاكم دلوقتي</td><td>${money(N('equity'))}</td></tr>
      <tr><td class="k">محتاجين تكسبوا</td><td><b>${money(need)}</b> في ${num(left, 0)} يوم = ${money(perDay)} في اليوم</td></tr>
      <tr><td class="k">بتكسبوا دلوقتي (متوقع)</td><td class="${ok ? 'pos' : 'neg'}">${money(pace)} في اليوم ${ok ? '✅ كفاية' : `(محتاجين ×${num(perDay / (pace || 1))})`}</td></tr>
      <tr><td class="k">بالمعدل ده هتوصلوا</td><td>${etaDate ? `بعد ${num(eta, 0)} يوم (حوالي ${etaDate})` : '—'}</td></tr>
      ${ok ? '' : `<tr><td class="k">عشان توصلوا في الميعاد محتاجين</td><td>
        ${reqDel ? `<b>${num(reqDel)}</b> أوردر متسلّم في اليوم (دلوقتي ${num(curDel)})` : '—'}<br>
        ${reqOrders ? `= حوالي <b>${num(reqOrders, 0)}</b> أوردر في اليوم بنسبة NDR ${pc0(ndr)} (دلوقتي ${num(curOrders, 0)})` : ''}<br>
        ${reqOrders && m.cpo ? `= صرف إعلانات حوالي <b>${money(reqOrders * m.cpo)}</b> في اليوم لو الـ CPO فضل ${money(m.cpo)} (دلوقتي ${money(ads / days)})` : ''}
      </td></tr>`}
    </tbody></table></div>
    <p class="muted" style="font-size:12px;margin:6px 0 0">الحساب بيفترض إن المكسب كله بيتساب في الشغل (من غير سحوبات)، وإن المكسب في الأوردر المتسلّم بعد الإعلانات والمصاريف فاضل ${money(netPerDel)}. لما الصرف يزيد غالبًا الـ CPO بيغلى شوية، فاعتبر ده أقل تقدير.</p>`;
  };
  el.querySelector('#goal-t').oninput = calc; el.querySelector('#goal-d').onchange = calc; calc();
}


// ---- لو الربح اتوزع مرتب شهري على الشركاء + هدف الدخل الشهري ----
function monthPartners(partners, m) {
  const end = m + '-31', start = m + '-01';
  return partners.filter((p) => (!p.join_date || p.join_date <= end) && (!p.leave_date || p.leave_date >= start)).length || 1;
}
function fullMonthNet(r) {
  // الشهر الحالي: المتوقع لحد النهارده متمدّد على الشهر كله
  if (r.month !== nowMonth()) return Number(r.net);
  const [y, mm] = r.month.split('-').map(Number);
  const dim = new Date(y, mm, 0).getDate();
  const day = Number(new Date(Date.now() + 2 * 3600000).toISOString().slice(8, 10));
  return (Number(r.net_fc) / day) * dim;
}
function salaryCard(months, partners) {
  const rows = [...months].sort((a, b) => a.month.localeCompare(b.month));
  return `<section class="card breakdown" id="salary-card">
    <div class="bd-head"><h2>💼 لو الربح اتوزّع مرتب شهري</h2></div>
    <p class="muted" style="margin:0 0 10px">صافي ربح كل شهر (بعد الإعلانات والمصاريف) مقسوم على الشركاء اللي كانوا موجودين في الشهر ده. ده حساب بس، مش سحب فعلي.</p>
    <div class="table-wrap"><table>
      <thead><tr><th>الشهر</th><th>صافي الربح</th><th>عدد الشركاء</th><th>مرتب كل شريك</th></tr></thead>
      <tbody>${rows.map((r) => {
        const n = monthPartners(partners, r.month), net = fullMonthNet(r), cur = r.month === nowMonth();
        return `<tr><td class="k">${monthName(r.month)}${cur ? ' <span class="muted" style="font-size:11px">(متوقع للشهر كله)</span>' : ''}</td>
          <td class="${cls(net)}">${money(net)}</td><td>${n}</td><td class="${cls(net)}"><b>${money(net / n)}</b></td></tr>`;
      }).join('')}</tbody>
    </table></div>
    <h3 style="margin:18px 0 8px">هدف الدخل الشهري</h3>
    <form id="sal-form" class="view-ok" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px">عايز كل شريك ياخد في الشهر (ج)<input id="sal-t" type="number" min="0" step="1000" value="50000"></label>
    </form>
    <div id="sal-out" style="margin-top:10px"></div>
  </section>`;
}
function wireSalary(container, months, partners) {
  const el = container.querySelector('#salary-card'); if (!el) return;
  const rows = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const last = rows[rows.length - 1]; if (!last) return;
  const n = partners.filter((p) => !p.leave_date).length || 1;
  const now = fullMonthNet(last);
  // ربح الأوردر المتسلّم بعد الإعلانات والمصاريف (من آخر شهر مقفول)
  const closed = rows.filter((r) => r.month !== nowMonth()).slice(-1)[0];
  const perDel = closed && Number(closed.delivered) ? Number(closed.net) / Number(closed.delivered) : null;
  const curDel = closed ? Number(closed.delivered) : null;
  const calc = () => {
    const T = Number(el.querySelector('#sal-t').value) || 0;
    const need = T * n;
    const out = el.querySelector('#sal-out');
    if (now >= need) { out.innerHTML = `<p class="pos">✅ الشهر ده بيغطي ${money(T)} لكل شريك.</p>`; return; }
    const x = need / Math.max(now, 1);
    const sc = [0.10, 0.15, 0.20, 0.30].map((g) => {
      const mths = Math.ceil(Math.log(x) / Math.log(1 + g));
      const d = new Date(); d.setMonth(d.getMonth() + mths);
      return `<tr><td>${Math.round(g * 100)}% في الشهر</td><td>${mths} شهر</td><td>${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}</td></tr>`;
    }).join('');
    out.innerHTML = `<div class="table-wrap"><table><tbody>
      <tr><td class="k">محتاجين صافي ربح في الشهر</td><td><b>${money(need)}</b> (${n} شركاء × ${money(T)})</td></tr>
      <tr><td class="k">الشهر ده (متوقع)</td><td>${money(now)} = ${money(now / n)} لكل شريك</td></tr>
      <tr><td class="k">يعني محتاجين</td><td><b>×${num(x)}</b> من الربح الحالي</td></tr>
      ${perDel ? `<tr><td class="k">بالأوردرات</td><td>حوالي <b>${num(need / perDel, 0)}</b> أوردر متسلّم في الشهر (${num(need / perDel / 30, 0)} في اليوم)، دلوقتي ${num(curDel, 0)} في الشهر، لو الصافي في الأوردر فضل ${money(perDel)}</td></tr>` : ''}
    </tbody></table></div>
    <p class="muted" style="margin:10px 0 6px">هنوصل إمتى؟ على حسب الربح بيكبر قد إيه كل شهر:</p>
    <div class="table-wrap"><table><thead><tr><th>لو الربح بيزيد</th><th>هنوصل بعد</th><th>حوالي</th></tr></thead><tbody>${sc}</tbody></table></div>
    <p class="muted" style="font-size:12px;margin:6px 0 0">الربح بيكبر لما المكسب يتساب في الشغل (بضاعة وإعلانات أكتر). لو الشركاء سحبوا كل الربح، النمو بيقف.</p>`;
  };
  el.querySelector('#sal-t').oninput = calc; calc();
}
