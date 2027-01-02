import { supabase, esc, toast, arabicError } from './supabaseClient.js';

function money(v) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ج';
}

const LEDGER_TYPES = [
  ['capital', 'زيادة رأس مال', 'in'],
  ['noqta_in', 'وارد نقطة (تحويل من نقطة)', 'in'],
  ['safqa_in', 'وارد صفقة (تحويل عمولات)', 'in'],
  ['shopzy_in', 'وارد شوبزي', 'in'],
  ['ad_refund', 'فلوس رجعت من أكونت إعلانات', 'in'],
  ['other_in', 'وارد آخر', 'in'],
  ['purchase', 'شراء بضاعة', 'out'],
  ['inbound', 'نقل بضاعة للمخزن', 'out'],
  ['supplier_fee', 'مصاريف تحويل للمورد', 'out'],
  ['ad_topup', 'شحن حساب إعلاني', 'out'],
  ['easyorder', 'مصاريف إيزي أوردر', 'out'],
  ['partner_withdrawal', 'سحب شريك', 'out'],
  ['salary', 'مرتبات وعمولات', 'out'],
  ['expense', 'مصروف آخر', 'out'],
  ['transfer', 'تحويل بين البنك والمحفظة', 'xfer'],
];
const TYPE_LABEL = { ...Object.fromEntries(LEDGER_TYPES.map(([k, l]) => [k, l])) };
const HOLDER_LABEL = { bank: 'البنك', wallet: 'المحفظة' };

// تسميات كل الأنواع للعرض في معاينة الرفع
const IMPORT_LABEL = {
  capital: 'زيادة رأس مال', shopzy_in: 'وارد شوبزي', other_in: 'وارد آخر',
  purchase: 'شراء بضاعة', inbound: 'نقل للمخزن', supplier_fee: 'مصاريف مورد',
  ad_refund: 'رد رصيد إعلاني', ad_topup: 'شحن إعلاني', easyorder: 'مصاريف إيزي أوردر', partner_withdrawal: 'سحب شريك',
  expense: 'مصروف', transfer: 'تحويل',
};

let partnersCache = [];

export async function renderTreasury(container, workspace) {
  container.innerHTML = `<section class="dash"><div class="loading">جاري تحميل الخزنة…</div></section>`;

  const [bal, wallet, partners, profits, where, adb, npl, eob, eobS] = await Promise.all([
    supabase.rpc('treasury_balances', { p_workspace: workspace.id }),
    supabase.rpc('wallet_summary', { p_workspace: workspace.id }),
    supabase.rpc('partner_shares', { p_workspace: workspace.id }),
    supabase.rpc('partner_profit_shares', { p_workspace: workspace.id }),
    supabase.rpc('profit_whereabouts', { p_workspace: workspace.id }),
    supabase.rpc('ad_balances', { p_workspace: workspace.id }),
    supabase.rpc('noqta_pipeline', { p_workspace: workspace.id }),
    supabase.rpc('easyorders_balance', { p_workspace: workspace.id, p_store: 'noqta' }),
    supabase.rpc('easyorders_balance', { p_workspace: workspace.id, p_store: 'safqa' }),
  ]);

  if (bal.error) {
    const msg = /not allowed/.test(bal.error.message) ? 'الخزنة متاحة لصاحب الحساب والأدمن بس.' : bal.error.message;
    container.innerHTML = `<section class="dash"><div class="card"><p class="muted">${esc(msg)}</p></div></section>`;
    return;
  }

  const b = bal.data || {}, w = wallet.data || {}, ps = partners.data || [], pp = profits.data || [];
  partnersCache = ps;

  const [{ data: writeoffs }, { data: prodList }] = await Promise.all([
    supabase.from('inventory_writeoffs')
      .select('id, entry_date, product_name, qty, unit_cost, amount, kind, recipient, reason, partner_id, excluded_from_profit')
      .eq('workspace_id', workspace.id).order('entry_date', { ascending: false }).limit(30),
    supabase.from('products').select('name, unit_cost').eq('workspace_id', workspace.id).not('unit_cost', 'is', null),
  ]);

  const [{ data: groups }, { data: allProds }] = await Promise.all([
    supabase.from('product_groups').select('name').eq('workspace_id', workspace.id).order('sort'),
    supabase.from('products').select('name').eq('workspace_id', workspace.id),
  ]);
  const productChoices = [...new Set([...(groups || []).map((g) => g.name), ...(allProds || []).map((p) => p.name)]
    .filter((n) => n && !/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(n)))];
  const adAccounts = (adb.data || []).map((a) => ({ key: a.platform === 'tiktok' ? 'tiktok' : null, label: a.account, platform: a.platform }));
  { // مفتاح أكونت ميتا = meta:<id>
    const { data: accs } = await supabase.from('ad_accounts').select('external_id, name, platform').eq('workspace_id', workspace.id).eq('is_active', true);
    for (const a of adAccounts) if (a.platform !== 'tiktok') { const m = (accs || []).find((x) => x.name === a.label); a.key = m ? 'meta:' + m.external_id : null; }
  }

  const { data: claims } = await supabase
    .from('provider_claims')
    .select('id, source, product_name, kind, qty, unit_value, amount, status, settled_by, settled_date, claim_date')
    .eq('workspace_id', workspace.id)
    .order('status').order('claim_date', { ascending: false });

  const { data: transit } = await supabase
    .from('ledger_entries')
    .select('id, entry_date, amount, fee, product_code, note')
    .eq('workspace_id', workspace.id).eq('type', 'purchase').eq('received', false)
    .order('entry_date');

  const { data: entries } = await supabase
    .from('ledger_entries')
    .select('id, entry_date, type, amount, fee, holder, to_holder, partner_id, note')
    .eq('workspace_id', workspace.id)
    .order('entry_date', { ascending: false })
    .limit(25);

  container.innerHTML = `
    <section class="dash">
      <div>
        <h3 class="group-title">💰 الخزنة</h3>
        <div class="kpi-grid">
          <div class="kpi"><div class="kpi-label">البنك</div><div class="kpi-value">${money(b.bank)}</div></div>
          <div class="kpi"><div class="kpi-label">المحفظة</div><div class="kpi-value">${money(b.wallet)}</div></div>
          <div class="kpi"><div class="kpi-label">الإجمالي</div><div class="kpi-value">${money(b.total)}</div></div>
          ${Number(b.unassigned) ? `<div class="kpi"><div class="kpi-label">غير مخصّص</div><div class="kpi-value">${money(b.unassigned)}</div></div>` : ''}
        </div>
      </div>

      ${noqtaCard(npl.data)}
      ${where.data ? whereCard(where.data) : ''}
      ${adsCard(adb.data)}
      ${eoCard(eob.data, 'noqta')}
      ${eoCard(eobS.data, 'safqa')}

      ${(transit || []).length ? transitCard(transit) : ''}

      ${(claims || []).length ? claimsCard(claims) : ''}

      ${issueCard(writeoffs || [], prodList || [], ps)}

      ${w && (w.withdrawals_received || w.withdrawals_pending) ? `
      <div>
        <h3 class="group-title">🏦 سحوبات شوبزي</h3>
        <div class="kpi-grid">
          <div class="kpi"><div class="kpi-label">اتحوّلت</div><div class="kpi-value">${money(w.withdrawals_received)}</div></div>
          <div class="kpi"><div class="kpi-label">قيد التحويل</div><div class="kpi-value">${money(w.withdrawals_pending)}</div></div>
          <div class="kpi"><div class="kpi-label">اترفضت</div><div class="kpi-value">${money(w.withdrawals_rejected)}</div></div>
        </div>
      </div>` : ''}

      <div class="card">
        <h2 style="margin:0 0 12px">➕ حركة جديدة</h2>
        <form id="ledger-form" class="form ledger-form">
          <div class="lf-grid">
            <label>النوع
              <select name="type" id="lf-type">${LEDGER_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
            </label>
            <label>المبلغ<input name="amount" type="number" step="0.01" min="0" required /></label>
            <label id="lf-product-wrap" hidden>المنتج<input name="product" list="lf-products" maxlength="80" placeholder="اختار أو اكتب منتج جديد" /></label>
            <datalist id="lf-products">${productChoices.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
            <label id="lf-acc-wrap" hidden>الأكونت
              <select name="account_key">${(adAccounts || []).map((a) => `<option value="${esc(a.key)}">${esc(a.label)}</option>`).join('')}</select>
            </label>
            <label id="lf-proj-wrap" hidden><span id="lf-proj-label">المشروع</span>
              <select name="project" id="lf-proj"></select>
            </label>
            <label id="lf-qty-wrap" hidden>عدد القطع<input name="qty" type="number" step="1" min="0" /></label>
            <label><span id="lf-fee-label">الرسوم</span><input name="fee" type="number" step="0.01" min="0" value="0" /></label>
            <label>التاريخ<input name="entry_date" type="date" value="${new Date().toISOString().slice(0, 10)}" /></label>
            <label id="lf-holder-wrap">الخزينة
              <select name="holder"><option value="bank">البنك</option><option value="wallet">المحفظة</option></select>
            </label>
            <label id="lf-toholder-wrap" hidden>إلى خزينة
              <select name="to_holder"><option value="wallet">المحفظة</option><option value="bank">البنك</option></select>
            </label>
            <label id="lf-partner-wrap" hidden>الشريك
              <select name="partner_id"><option value="">—</option>${ps.map((p) => `<option value="${esc(p.partner_id)}">${esc(p.name)}</option>`).join('')}</select>
            </label>
            <label class="lf-note">ملاحظة<input name="note" type="text" maxlength="120" /></label>
            <label id="lf-received-wrap" hidden style="flex-direction:row;align-items:center;gap:6px"><input name="not_received" type="checkbox" /> البضاعة لسه ما وصلتش المخزن</label>
          </div>
          <button class="btn btn-primary" type="submit">إضافة</button>
        </form>
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px">⬆️ رفع ملف الخزنة (إكسيل أو CSV)</h2>
        <p class="muted" style="margin:0 0 12px">ارفع ملف فيه أعمدة زي: وارد، منصرف، البيان، المنتج، التاريخ. هنصنّف الحركات تلقائي ونوريك ملخص قبل ما نسجّل حاجة.</p>
        <input type="file" id="khazna-file" accept=".xlsx,.xls,.csv" />
        <div id="khazna-preview" style="margin-top:12px"></div>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>آخر الحركات</h2></div>
        <div class="table-wrap" id="entries-area">${entriesTable(entries, ps)}</div>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>الشركاء</h2></div>
        ${pp.length ? partnersTable(pp) : ps.length ? `<div class="muted">${esc(profits.error ? profits.error.message : '')}</div>` : `<div class="muted empty">مفيش شركاء</div>`}
        <form id="partner-form" class="form ledger-form" style="margin-top:12px">
          <div class="lf-grid">
            <label>شريك جديد<input name="name" type="text" maxlength="60" placeholder="الاسم" required /></label>
            <label>تاريخ الدخول<input name="join_date" type="date" value="${new Date().toISOString().slice(0, 10)}" /></label>
          </div>
          <button class="btn btn-ghost" type="submit">إضافة شريك</button>
        </form>
      </div>
    </section>`;

  wireLedgerForm(container, workspace);
  container.querySelectorAll('.eo-form').forEach((eoForm) => {
    eoForm.onsubmit = async (e) => {
      e.preventDefault();
      const usd = Number(new FormData(eoForm).get('usd'));
      const store = eoForm.dataset.store;
      const { error } = await supabase.rpc('set_easyorders_balance', { p_workspace: workspace.id, p_usd: usd, p_store: store });
      if (error) return toast(arabicError(error), true);
      toast(`اتحدّث رصيد إيزي أوردر ${store === 'safqa' ? 'صفقة' : 'نقطة'}.`);
      renderTreasury(container, workspace);
    };
  });
  wireClaims(container, workspace);
  container.querySelectorAll('.transit-arrived').forEach((b) => {
    b.onclick = async () => {
      const { error } = await supabase.from('ledger_entries').update({ received: true }).eq('id', b.dataset.id);
      if (error) return toast(arabicError(error), true);
      toast('اتسجّلت إنها وصلت المخزن.');
      renderTreasury(container, workspace);
    };
  });
  wireIssue(container, workspace, prodList || []);
  wireUpload(container, workspace);
}

// كارت "الربح فين": رأس المال + الربح الصافي = الكاش + البضاعة + اللي عند المزوّدين + رصيد الإعلانات
export function whereCard(d) {
  const row = (label, v, hint, strong) => `<tr><td class="k">${label}${hint ? `<div class="muted" style="margin:0;font-weight:400;font-size:12px">${hint}</div>` : ''}</td>
    <td class="${Number(v) < 0 ? 'neg' : ''}">${strong ? `<b>${money(v)}</b>` : money(v)}</td></tr>`;
  return `<div class="card breakdown">
    <div class="bd-head"><h2>💡 رأس المال والربح موجودين فين؟</h2></div>
    <p class="muted" style="margin:0 0 10px">الربح مش كله كاش في البنك: جزء منه بضاعة في المخزن، وجزء لسه عند شركة الشحن، وجزء رصيد في أكونتات الإعلانات.</p>
    <div class="table-wrap"><table><tbody>
      ${row('رأس المال', d.capital)}
      ${row('+ صافي ربح الشراكة', d.profit, 'المتسلّم − المرتجع − الإعلانات − المصاريف − التالف')}
      ${Number(d.withdrawals) ? row('− سحوبات الشركاء', -d.withdrawals) : ''}
      ${row('= المفروض يكون معاكم', d.should_have, '', true)}
      <tr><td colspan="2" class="muted" style="padding-top:14px">موزّع على:</td></tr>
      ${row('💰 كاش في الخزنة', d.cash, 'البنك + المحفظة')}
      ${Number(d.goods_in_transit) ? row('🚢 بضاعة في الطريق', d.goods_in_transit, 'اتدفع تمنها ولسه ما وصلتش المخزن') : ''}
      ${row('📦 بضاعة في المخزن', d.stock, `بالتكلفة: مشتريات ${money(d.purchases)} − تكلفة المتسلّم ${money(d.cogs_delivered)}${Number(d.writeoffs) ? ` − تالف ${money(d.writeoffs)}` : ''}`)}
      ${Number(d.claims) ? row('🧾 مستحقات عند المزوّدين', d.claims, 'مرتجع في الطريق + متسلّم مش محصّل + ناقص (من الجرد)') : ''}
      ${row('🚚 لسه عند نقطة', d.noqta, 'تقديري: صافي المتسلّم والمرتجع − اللي اتحوّل')}
      ${Number(d.safqa) ? row('🤝 عند صفقة', d.safqa, 'عمولات أوردرات اتسلّمت ولسه صفقة ما حوّلتهاش (سجّل التحويل «وارد صفقة»)') : ''}
      ${Number(d.shopzy) ? row('🏬 تسوية شوبزي', d.shopzy, Number(d.shopzy) < 0 ? 'شوبزي حوّلت أكتر من حساب أوردراتها عندنا بالمبلغ ده (فرق شحن أو رسوم في كشوفهم)' : 'لسه عند شوبزي: صافي أوردراتهم − اللي حوّلوه') : ''}
      ${row('📣 رصيد في أكونتات الإعلانات', d.ads_balance, 'من ميتا مباشرة، وتيك توك = اللي اتشحن − اللي اتصرف')}
      ${row('⚖️ فروقات وتسويات', d.other, 'تسويات شوبزي المقفولة، شحن أوردرات في الطريق، تقريب')}
      ${row('= المجموع', Number(d.cash)+Number(d.goods_in_transit||0)+Number(d.stock)+Number(d.claims||0)+Number(d.noqta)+Number(d.shopzy||0)+Number(d.safqa||0)+Number(d.ads_balance)+Number(d.other), Math.abs(Number(d.other)) <= 1000 ? '✓ مطابق للمفروض يكون معاكم' : '⚠️ الفرق كبير، راجع الخزنة', true)}
    </tbody></table></div>
  </div>`;
}

// فلوس نقطة: إيه اللي جاي ولسه فين
export function noqtaCard(d) {
  if (!d) return '';
  const DAYS = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
  const nx = d.next_payout ? new Date(d.next_payout + 'T12:00:00') : null;
  const nxTxt = nx ? `${DAYS[nx.getDay()]} ${String(nx.getDate()).padStart(2, '0')}/${String(nx.getMonth() + 1).padStart(2, '0')} بالليل` : '—';
  const ready = Math.max(0, Number(d.available) - Number(d.pending_costs));
  const lp = d.last_payout;
  const box = (label, v, sub, cls = '') => `<div class="kpi ${cls}"><div class="kpi-label">${label}</div><div class="kpi-value">${money(v)}</div>${sub ? `<div class="muted" style="font-size:12px;margin-top:4px">${sub}</div>` : ''}</div>`;
  return `<div class="card breakdown">
    <div class="bd-head"><h2>🚚 فلوسك عند نقطة — إيه اللي جاي</h2></div>
    <p class="muted" style="margin:0 0 10px">نقطة بتحوّل الحد والتلات والخميس بالليل، وبتحوّل بس فلوس الأوردرات اللي شركة الشحن سلّمتها لها فعلًا، ناقص مصاريفها.</p>
    <div class="kpi-grid">
      ${box('📦 في الشحن', d.in_shipping, `${d.in_shipping_cnt} أوردر — لو اتسلّموا`)}
      ${box('🕓 اتسلّمت ومستنية شركة الشحن', d.unsupplied, `${d.unsupplied_cnt} أوردر — هتنزل في التحويلات الجاية`)}
      ${box('✅ جاهز للتحويل الجاي', ready, `بيزيد كل ما شركة الشحن تسلّم نقطة · التحويل الجاي: ${nxTxt}${Number(d.pending_costs) ? ` · بعد خصم مصاريف ${money(d.pending_costs)}` : ''}`, 'kpi-good')}
      ${Number(d.pending_withdrawal) ? box('⏳ تحويل قيد التنفيذ', d.pending_withdrawal, 'نقطة طلبته ولسه ما وصلش البنك') : ''}
    </div>
    ${lp ? `<p class="muted" style="margin:10px 0 0;font-size:13px">آخر تحويل: <b>${money(lp.amount)}</b> يوم ${esc(String(lp.at).slice(0, 10))} — ${lp.recorded ? '✓ متسجّل في الخزنة' : lp.status === 'pending' ? '⏳ نقطة طلبته ولسه ما وصلش البنك — سجّله «وارد نقطة» أول ما يوصل' : '<b style="color:var(--err-text)">لسه مش متسجّل في الخزنة</b> (سجّله «وارد نقطة»)'}</p>` : ''}
    ${Number(d.stuck_cnt) ? `<p class="muted" style="margin:6px 0 0;font-size:13px">⚠️ ${d.stuck_cnt} أوردر اتسلّم من أكتر من أسبوع وفلوسه لسه ما وصلتش نقطة (${money(d.stuck_sum)}) — اسألهم عليه.</p>` : ''}
  </div>`;
}

// رصيد إيزي أوردر (تقديري) + تحديثه
function eoCard(d, store) {
  const est = d ? Number(d.est_usd) : null;
  const cls = est == null ? '' : est <= 0.5 ? 'kpi-bad' : est < 2 ? 'kpi-bad' : 'kpi-good';
  const nm = store === 'safqa' ? 'صفقة' : 'نقطة';
  return `<div class="card breakdown" id="eo-card-${store}">
    <div class="bd-head"><h2>🛒 رصيد إيزي أوردر ${nm}</h2></div>
    ${d ? `<div class="kpi-grid">
      <div class="kpi ${cls}"><div class="kpi-label">الرصيد التقديري دلوقتي</div><div class="kpi-value">$${est.toFixed(2)}</div>
        <div class="muted" style="font-size:12px;margin-top:4px">≈ ${Math.max(0, Math.floor(est / Number(d.per_order)))} أوردر · بيكفي ${d.days_left ?? '—'} يوم</div></div>
      <div class="kpi"><div class="kpi-label">الاستهلاك اليومي</div><div class="kpi-value">$${Number(d.per_day_usd).toFixed(2)}</div>
        <div class="muted" style="font-size:12px;margin-top:4px">0.04$ على كل أوردر (متوسط آخر 7 أيام)</div></div>
    </div>
    <p class="muted" style="margin:10px 0 0;font-size:12px">آخر رصيد كتبته: $${Number(d.anchor_usd).toFixed(2)} يوم ${esc(String(d.anchor_at).slice(0, 10))} — من وقتها ${d.orders_since} أوردر (−$${Number(d.used_usd).toFixed(2)})${Number(d.topups_usd) ? ` وشحنات +$${Number(d.topups_usd).toFixed(2)}` : ''}. التنبيه بيظهر تحت 2$.</p>`
    : `<p class="muted" style="margin:0">اكتب رصيد متجر ${nm} الحالي في إيزي أوردر، والسيستم هيحسب الاستهلاك (0.04$ على كل أوردر ${nm}) وينبّهك قبل ما يخلص. شحنات المتجر ده سجّلها في الخزنة «مصاريف إيزي أوردر» واختار «إيزي أوردر ${nm}».</p>`}
    <form class="row eo-form" data-store="${store}" style="gap:8px;margin-top:12px;align-items:center;flex-wrap:wrap">
      <label class="muted" style="font-size:13px">الرصيد اللي ظاهر في متجر ${nm} على إيزي أوردر دلوقتي ($)</label>
      <input name="usd" type="number" step="0.001" min="0" required style="max-width:140px" />
      <button class="btn" type="submit">تحديث</button>
    </form>
  </div>`;
}

// رصيد كل أكونت إعلانات لوحده
export function adsCard(rows) {
  if (!rows || !rows.length) return '';
  const ago = (ts) => { if (!ts) return ''; const m = Math.round((Date.now() - new Date(ts)) / 60000); return m < 60 ? `من ${m} دقيقة` : `من ${Math.round(m / 60)} ساعة`; };
  const list = rows.map((r) => {
    const calc = Number(r.topups) - Number(r.spend);
    const live = r.live_balance != null ? Number(r.live_balance) : null;
    return { ...r, calc, bal: live ?? calc, live };
  });
  const total = list.reduce((a, r) => a + r.bal, 0);
  const icon = (p) => (p === 'tiktok' ? '🎵' : '📘');
  return `<div class="card breakdown">
    <div class="bd-head"><h2>💳 رصيد أكونتات الإعلانات</h2></div>
    <div class="kpi-grid">${list.map((r) => `<div class="kpi"><div class="kpi-label">${icon(r.platform)} ${esc(r.account)}</div>
      <div class="kpi-value ${r.bal < 0 ? 'neg' : ''}">${money(r.bal)}</div>
      <div class="muted" style="font-size:12px;margin-top:4px">${r.live != null ? `من ميتا مباشرة · ${ago(r.live_at)}` : 'محسوب: اللي اتشحن − اللي اتصرف'}</div></div>`).join('')}
      <div class="kpi"><div class="kpi-label">الإجمالي</div><div class="kpi-value">${money(total)}</div></div>
    </div>
    <div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>الأكونت</th><th>اتشحن (من الخزنة)</th><th>اتصرف</th><th>الفرق</th><th>الرصيد الفعلي</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td class="k">${icon(r.platform)} ${esc(r.account)}</td><td>${money(r.topups)}</td><td>${money(r.spend)}</td><td>${money(r.calc)}</td><td>${r.live != null ? `<b>${money(r.live)}</b>${Math.abs(r.live - r.calc) > 50 ? `<div class="muted" style="font-size:11px">فرق ${money(r.live - r.calc)} عن الخزنة: غالبًا شحنة مش متسجّلة أو كريدت من ميتا</div>` : ''}` : '<span class="muted">—</span>'}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;
}

// بضاعة اتدفع تمنها ولسه ما وصلتش
function transitCard(rows) {
  const total = rows.reduce((a, r) => a + Number(r.amount || 0) + Number(r.fee || 0), 0);
  return `<div class="card breakdown">
    <div class="bd-head"><h2>🚢 بضاعة في الطريق (اتدفعت ولسه ما وصلتش)</h2></div>
    <p class="muted" style="margin:0 0 10px">الإجمالي: ${money(total)}. أول ما توصل المخزن دوس "وصلت".</p>
    <div class="table-wrap"><table>
      <thead><tr><th>تاريخ الدفع</th><th>المنتج</th><th>المبلغ</th><th>ملاحظة</th><th></th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.entry_date)}</td><td class="k">${esc(r.product_code || '—')}</td>
        <td>${money(Number(r.amount) + Number(r.fee || 0))}</td><td>${esc(r.note || '')}</td>
        <td><button class="btn btn-ghost transit-arrived" data-id="${esc(r.id)}" type="button">وصلت</button></td></tr>`).join('')}</tbody>
    </table></div>
  </div>`;
}

// مستحقات عند المزوّدين (من الجرد): قفلها لما تتسوّى
const CLAIM_KIND = { return_in_transit: 'مرتجع في شركة الشحن', delivered_uncollected: 'اتوصل ومش محصّل', missing: 'ناقص' };
const CLAIM_SETTLED = { goods: 'رجعت بضاعة', cash: 'اتدفعت فلوس', written_off: 'اتشطب (خسارة)' };
const SOURCE_LABEL = { shopzy: 'شوبزي', noqta: 'نقطة' };

function claimsCard(claims) {
  const open = claims.filter((c) => c.status === 'open');
  const closed = claims.filter((c) => c.status !== 'open');
  const total = open.reduce((a, c) => a + Number(c.amount || 0), 0);
  return `<div class="card breakdown">
    <div class="bd-head"><h2>🧾 مستحقات عند المزوّدين</h2></div>
    <p class="muted" style="margin:0 0 10px">المفتوح: ${money(total)}. لما المستحق يتسوّى اختار اتسوّى إزاي: لو اتدفع فلوس بيتسجل وارد في الخزنة تلقائي، ولو اتشطب بيتخصم من ربح الشراكة.</p>
    ${open.length ? `<div class="table-wrap"><table>
      <thead><tr><th>المزوّد</th><th>المنتج</th><th>النوع</th><th>العدد</th><th>القيمة</th><th>اتسوّى إزاي</th><th>المبلغ اللي وصل</th><th></th></tr></thead>
      <tbody>${open.map((c) => `<tr data-claim="${esc(c.id)}">
        <td>${esc(SOURCE_LABEL[c.source] || c.source)}</td><td class="k">${esc(c.product_name)}</td>
        <td>${esc(CLAIM_KIND[c.kind] || c.kind)}</td><td>${Number(c.qty)}</td><td>${money(c.amount)}</td>
        <td><select class="claim-how">${Object.entries(CLAIM_SETTLED).map(([k, l]) => `<option value="${k}"${k === 'cash' ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><input class="claim-amount" type="number" step="0.01" min="0" value="${Number(c.amount)}" style="max-width:110px" /></td>
        <td><button class="btn btn-ghost claim-settle" type="button">قفل</button></td></tr>`).join('')}</tbody>
    </table></div>` : `<div class="muted empty">مفيش مستحقات مفتوحة</div>`}
    ${closed.length ? `<details style="margin-top:10px"><summary class="muted">اللي اتقفل (${closed.length})</summary>
      <div class="table-wrap"><table><tbody>${closed.map((c) => `<tr data-claim="${esc(c.id)}">
        <td class="k">${esc(c.product_name)}</td><td>${esc(CLAIM_KIND[c.kind] || c.kind)} × ${Number(c.qty)}</td>
        <td>${esc(CLAIM_SETTLED[c.settled_by] || c.status)}</td><td>${esc(c.settled_date || '')}</td>
        <td><button class="btn btn-ghost claim-reopen" type="button">فتح تاني</button></td></tr>`).join('')}</tbody></table></div></details>` : ''}
  </div>`;
}

function wireClaims(root, workspace) {
  root.querySelectorAll('.claim-settle').forEach((b) => {
    b.onclick = async () => {
      const tr = b.closest('tr');
      const how = tr.querySelector('.claim-how').value;
      const amount = Number(tr.querySelector('.claim-amount').value) || 0;
      b.disabled = true;
      const { error } = await supabase.rpc('settle_provider_claim', {
        p_claim: tr.dataset.claim, p_how: how, p_amount: how === 'cash' ? amount : null,
      });
      if (error) { b.disabled = false; return toast(arabicError(error), true); }
      toast(how === 'cash' ? 'اتقفل واتسجل وارد في الخزنة.' : 'اتقفل.');
      renderTreasury(root, workspace);
    };
  });
  root.querySelectorAll('.claim-reopen').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('تفتح المستحق ده تاني؟ لو كان اتسجل له وارد في الخزنة هيتمسح.')) return;
      b.disabled = true;
      const { error } = await supabase.rpc('reopen_provider_claim', { p_claim: b.closest('tr').dataset.claim });
      if (error) { b.disabled = false; return toast(arabicError(error), true); }
      toast('اتفتح تاني.');
      renderTreasury(root, workspace);
    };
  });
}

// صرف بضاعة من غير بيع (عينات / تالف / ناقص / استخدام شخصي) + أوردر داخلي
const ISSUE_KIND = {
  sample_marketing: 'عينة تسويق (كرياتيف / UGC)',
  partner_personal: 'استخدام شخصي لشريك (سحب عليه)',
  damaged: 'تالف',
  missing: 'ناقص',
};

function issueCard(rows, prods, partners) {
  const names = [...new Map(prods.map((p) => [p.name, p.unit_cost])).entries()];
  const total = rows.filter((r) => !r.excluded_from_profit).reduce((a, r) => a + Number(r.amount || 0), 0);
  return `<div class="card breakdown">
    <div class="bd-head"><h2>📦 صرف بضاعة من غير بيع</h2></div>
    <p class="muted" style="margin:0 0 10px">لما بضاعة تطلع من المخزن من غير ما تتباع (عينة لكرياتيف أو UGC، تالف، ناقص، أو شريك خدها لنفسه). بتتخصم من المخزن بالتكلفة ومن غير ما تأثر على الخزنة. العينة والتالف بيتخصموا من ربح الشراكة، والاستخدام الشخصي بيتسجل سحب على الشريك.</p>
    <form id="issue-form" class="form ledger-form">
      <div class="lf-grid">
        <label>التاريخ<input name="entry_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></label>
        <label>المنتج<input name="product_name" list="issue-products" required placeholder="اكتب أو اختار" /></label>
        <datalist id="issue-products">${names.map(([n, c]) => `<option value="${esc(n)}">${money(c)}</option>`).join('')}</datalist>
        <label>العدد<input name="qty" type="number" step="1" min="1" value="1" required /></label>
        <label>تكلفة القطعة<input name="unit_cost" type="number" step="0.01" min="0" required /></label>
        <label>السبب<select name="kind" id="issue-kind">${Object.entries(ISSUE_KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label id="issue-partner-wrap" hidden>الشريك<select name="partner_id"><option value="">—</option>${partners.map((p) => `<option value="${esc(p.partner_id)}">${esc(p.name)}</option>`).join('')}</select></label>
        <label>راحت لمين<input name="recipient" type="text" maxlength="80" placeholder="مثلا: علي — كرياتيف" /></label>
        <label class="lf-note">ملاحظة<input name="reason" type="text" maxlength="120" /></label>
      </div>
      <button class="btn btn-primary" type="submit">تسجيل</button>
    </form>

    <form id="internal-form" class="form ledger-form" style="margin-top:14px">
      <p class="muted" style="margin:0 0 8px">📮 لو العينة اتبعتت كأوردر من نقطة: اكتب رقم الأوردر هنا بعد ما يظهر في المزامنة (كل ساعة). الأوردر هيتشال من المبيعات والنسب، وتكلفته (البضاعة + رسوم التغليف عند نقطة) تتحسب مصروف تسويق. ما تسجّلهوش كمان في الفورم اللي فوق. الشحن اللي المستلم دفعه للمندوب وعوّضته له: سجّله من "حركة جديدة" كـ "مصروف آخر".</p>
      <div class="lf-grid">
        <label>رقم الأوردر في نقطة<input name="code" type="text" required placeholder="مثلا 3494" /></label>
        <label class="lf-note">لمين / ليه<input name="note" type="text" maxlength="120" placeholder="عينات لعلي — UGC" /></label>
      </div>
      <button class="btn btn-ghost" type="submit">علّمه أوردر داخلي (عينة)</button>
    </form>

    ${rows.length ? `<div class="table-wrap" style="margin-top:14px"><table>
      <thead><tr><th>التاريخ</th><th>المنتج</th><th>العدد</th><th>القيمة</th><th>السبب</th><th>لمين</th><th></th></tr></thead>
      <tbody>${rows.map((r) => `<tr data-wo="${esc(r.id)}"><td>${esc(r.entry_date)}</td><td class="k">${esc(r.product_name)}</td>
        <td>${Number(r.qty)}</td><td>${money(r.amount)}</td><td>${esc(ISSUE_KIND[r.kind] || r.kind)}${r.excluded_from_profit ? ' (مستبعد)' : ''}</td>
        <td>${esc(r.recipient || r.reason || '')}</td><td><button class="btn btn-ghost wo-del" type="button">حذف</button></td></tr>`).join('')}
        <tr><td class="k" colspan="3">الإجمالي</td><td><b>${money(total)}</b></td><td colspan="3"></td></tr></tbody>
    </table></div>` : ''}
  </div>`;
}

function wireIssue(root, workspace, prods) {
  const form = root.querySelector('#issue-form');
  if (!form) return;
  const costOf = new Map(prods.map((p) => [p.name, p.unit_cost]));
  const prod = form.querySelector('[name=product_name]');
  const cost = form.querySelector('[name=unit_cost]');
  prod.addEventListener('change', () => { if (costOf.has(prod.value)) cost.value = costOf.get(prod.value); });
  const kind = form.querySelector('#issue-kind');
  const pWrap = form.querySelector('#issue-partner-wrap');
  kind.addEventListener('change', () => { pWrap.hidden = kind.value !== 'partner_personal'; });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    if (v.kind === 'partner_personal' && !v.partner_id) return toast('اختار الشريك.', true);
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    const { error } = await supabase.from('inventory_writeoffs').insert({
      workspace_id: workspace.id, entry_date: v.entry_date, product_name: v.product_name.trim(),
      qty: Number(v.qty), unit_cost: Number(v.unit_cost), kind: v.kind,
      recipient: v.recipient || null, reason: v.reason || null,
      partner_id: v.kind === 'partner_personal' ? v.partner_id : null,
    });
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    toast('اتسجل.');
    renderTreasury(root, workspace);
  };

  const iform = root.querySelector('#internal-form');
  iform.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(iform).entries());
    const btn = iform.querySelector('button[type=submit]'); btn.disabled = true;
    const { data, error } = await supabase.rpc('mark_order_internal', {
      p_workspace: workspace.id, p_order_code: v.code, p_internal: true, p_note: v.note || null,
    });
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    toast(`الأوردر ${data.order_code} بقى داخلي — تكلفته ${money(-data.profit)}.`);
    renderTreasury(root, workspace);
  };

  root.querySelectorAll('.wo-del').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('تحذف الحركة دي؟')) return;
      const { error } = await supabase.from('inventory_writeoffs').delete().eq('id', b.closest('tr').dataset.wo);
      if (error) return toast(arabicError(error), true);
      toast('اتحذفت.');
      renderTreasury(root, workspace);
    };
  });
}

// جدول الشركاء: رأس المال + نصيب كل شريك من الربح الصافي (بالفترات) − السحوبات
export function partnersTable(pp) {
  const sum = (k) => pp.reduce((a, p) => a + Number(p[k] || 0), 0);
  const cls = (v) => (Number(v) < 0 ? 'neg' : 'pos');
  return `<p class="muted" style="margin:0 0 10px">الربح الصافي = ربح الأوردرات المتسلّمة − صرف الإعلانات − مصاريف التشغيل. ربح كل يوم بيتقسم بنسبة رصيد كل شريك (رأس ماله + الأرباح اللي سايبها − سحوباته)، فاللي يسحب نسبته تقل من اليوم اللي بعده، واللي يسيب فلوسه نسبته تزيد.</p>
    <div class="table-wrap"><table>
    <thead><tr><th>الشريك</th><th>النسبة الحالية</th><th>رأس المال</th><th>نصيبه من الربح</th><th>سحوباته</th><th>الرصيد</th><th>الرصيد المتوقع</th></tr></thead>
    <tbody>${pp.map((p) => `<tr>
      <td class="k">${esc(p.name)}<div class="muted" style="margin:0;font-weight:400;font-size:12px">من ${esc(p.join_date)}${p.leave_date ? ' لحد ' + esc(p.leave_date) : ''}</div></td>
      <td>${Number(p.current_pct)}%</td>
      <td>${money(p.capital_in)}</td>
      <td class="${cls(p.profit_share)}">${money(p.profit_share)}</td>
      <td>${money(p.withdrawals)}</td>
      <td><b>${money(p.balance)}</b></td>
      <td>${money(p.expected_balance)}</td></tr>`).join('')}
      <tr><td class="k">الإجمالي</td><td></td><td><b>${money(sum('capital_in'))}</b></td><td><b>${money(sum('profit_share'))}</b></td>
      <td><b>${money(sum('withdrawals'))}</b></td><td><b>${money(sum('balance'))}</b></td><td><b>${money(sum('expected_balance'))}</b></td></tr>
    </tbody></table></div>
    <p class="muted" style="margin:10px 0 0;font-size:12px">الرصيد = رأس المال + نصيبه من الربح − سحوباته. النسبة الحالية = رصيده ÷ إجمالي أرصدة الشركاء. سحب الشريك بيتسجّل في الخزنة كـ «سحب شريك» باسمه. "المتوقع" بيضيف نصيبه من المكسب المتوقع للأوردرات اللي لسه مفتوحة (بالفوركاست).</p>`;
}

// ---------------------------------------------------------------------
// رفع ملف الخزنة (إكسيل / CSV)
// ---------------------------------------------------------------------
const numKw = (txt, ...kw) => kw.some((k) => txt.includes(k));

function categorize(hasIn, bayan, product) {
  const t = (bayan || '') + ' ' + (product || '');
  if (hasIn) {
    if (numKw(t, 'رصيد اول', 'اول المده', 'اول المدة')) return 'capital';
    if (numKw(t, 'شوبزي', 'شوبزى', 'shopzy')) return 'shopzy_in';
    // فلوس راجعة من رصيد إعلاني (مثلًا شريك صرف من الأكونت وردّها) = شحن إعلاني بالسالب، مش دخل
    if (numKw(t, 'رصيد اعلاني', 'رصيد اعلانى', 'رد رصيد', 'تيك توك', 'رصيد تيك', 'رصيد فيس')) return 'ad_refund';
    return 'other_in';
  }
  if (numKw(t, 'ايزي اوردر', 'ايزى اوردر', 'easy order', 'easyorder', 'ايزي اوردرز')) return 'easyorder';
  if (numKw(t, 'رصيد اعلاني', 'رصيد اعلانى', 'شحن فيس', 'شحن تيك', 'شحن اكونت', 'شحن حساب', 'شحن الاكونت', 'اعلان', 'فيسبوك', 'تيك توك', 'سناب', 'شجن اكونت')) return 'ad_topup';
  if (numKw(t, 'شراء', 'تصنيع', 'عينه', 'عينة', 'خامات', 'خامة', 'قطعه', 'قطعة', 'كرتون', 'تغليف', 'طباعه', 'طباعة')) return 'purchase';
  if (numKw(t, 'نقل', 'توصيل', 'شحن')) return 'expense';
  if (numKw(t, 'مرتب', 'راتب', 'عموله', 'عمولة', 'مكافأه', 'مكافأة', 'رسوم')) return 'expense';
  if (numKw(t, 'سحب شريك', 'سحب الشريك', 'ارباح الشركا', 'سحب ارباح')) return 'partner_withdrawal';
  // أي تحويل داخلي بيتعامل كصرف — الطرف التاني بيظهر كوارد فيتعادل الصافي
  return 'expense';
}

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[,،\s]/g, '').replace(/[^\d.\-]/g, ''));
  return isFinite(n) && String(v).trim() !== '' ? n : null;
};
const toStr = (v) => (typeof v === 'string' ? v.trim() : (v === 0 ? '0' : (v ? String(v).trim() : '')));
function toDateStr(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 60000) { // excel serial
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
  }
  if (typeof v === 'string' && v.trim()) { const d = new Date(v); return isNaN(d) ? null : d.toISOString().slice(0, 10); }
  return null;
}

function detectCols(headers) {
  const idx = { in: -1, out: -1, bal: -1, person: -1, status: -1, bayan: -1, product: -1, notes: -1, date: -1 };
  headers.forEach((h, i) => {
    const s = String(h || '').trim();
    if (idx.in < 0 && /^(وارد|الوارد|داخل|دخل|ايراد|إيراد|وارد\b)/.test(s)) idx.in = i;
    else if (idx.out < 0 && /^(منصرف|المنصرف|خارج|صرف|مصروف|صادر)/.test(s)) idx.out = i;
    else if (idx.bal < 0 && /رصيد/.test(s)) idx.bal = i;
    else if (idx.person < 0 && /(الشخص|بواسطة|المسؤول)/.test(s)) idx.person = i;
    else if (idx.status < 0 && /(حاله|حالة|status)/i.test(s)) idx.status = i;
    else if (idx.bayan < 0 && /(بيان|تفاصيل|وصف|البند|^بند|العمليه|العملية)/.test(s)) idx.bayan = i;
    else if (idx.product < 0 && /(منتج|صنف)/.test(s)) idx.product = i;
    else if (idx.notes < 0 && /(ملاحظ)/.test(s)) idx.notes = i;
    else if (idx.date < 0 && /(تاريخ|date)/i.test(s)) idx.date = i;
  });
  return idx;
}

function parseKhazna(matrix) {
  if (!matrix || !matrix.length) return { rows: [], summary: {}, inflow: 0, outflow: 0 };
  const headers = (matrix[0] || []).map((h) => String(h ?? '').trim());
  let idx = detectCols(headers);
  let start = 1;
  if (idx.in < 0 && idx.out < 0) { // مفيش هيدر واضح — ترتيب افتراضي زي ملف وفرها
    idx = { in: 0, out: 1, bal: 2, person: 3, status: 4, bayan: 5, product: 6, notes: 7, date: 8 };
    start = (toNum(headers[0]) === null && toNum(headers[1]) === null) ? 1 : 0;
  }
  const rows = [], summary = {}; let inflow = 0, outflow = 0;
  for (let i = start; i < matrix.length; i++) {
    const r = matrix[i] || [];
    const war = toNum(r[idx.in]);
    const mon = toNum(r[idx.out]);
    const bayan = toStr(r[idx.bayan]);
    const product = toStr(r[idx.product]);
    if (war === null && mon === null && !bayan && !product) continue;
    const hasIn = war !== null && mon === null;
    const amount = war !== null ? war : (mon !== null ? mon : 0);
    if (!(amount > 0)) continue;
    const type = categorize(hasIn, bayan, product);
    const person = toStr(r[idx.person]);
    let note = bayan;
    const extra = [];
    if (product && product !== bayan) extra.push(product);
    if (person) extra.push('بواسطة ' + person);
    if (extra.length) note = (note ? note + ' — ' : '') + extra.join(' | ');
    if (type === 'ad_refund') rows.push({ type: 'ad_topup', amount: -amount, note: note || null, product_code: product || null, entry_date: toDateStr(r[idx.date]) });
    else rows.push({ type, amount, note: note || null, product_code: product || null, entry_date: toDateStr(r[idx.date]) });
    summary[type] = (summary[type] || 0) + 1;
    if (hasIn) inflow += amount; else outflow += amount;
  }
  return { rows, summary, inflow, outflow };
}

function wireUpload(root, workspace) {
  const input = root.querySelector('#khazna-file');
  const preview = root.querySelector('#khazna-preview');
  if (!input) return;
  input.onchange = async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    preview.innerHTML = `<div class="muted">جاري قراءة الملف…</div>`;
    try {
      const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const sheetName = wb.SheetNames.find((n) => /خزن|khaz|treasur/i.test(n)) || wb.SheetNames[0];
      const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: null });
      const parsed = parseKhazna(matrix);
      if (!parsed.rows.length) { preview.innerHTML = `<div class="muted">مفيش حركات صالحة في الملف. اتأكد إن فيه أعمدة وارد/منصرف.</div>`; return; }
      await renderUploadPreview(preview, parsed, root, workspace);
    } catch (err) {
      preview.innerHTML = `<div class="muted">تعذّر قراءة الملف: ${esc(err && err.message ? err.message : String(err))}</div>`;
    }
  };
}

async function renderUploadPreview(preview, parsed, root, workspace) {
  let hasPrior = false;
  try {
    const { count } = await supabase.from('ledger_entries')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspace.id).like('ref', 'import:%');
    hasPrior = (count || 0) > 0;
  } catch (_e) { /* تجاهل */ }
  const net = parsed.inflow - parsed.outflow;
  const byType = Object.entries(parsed.summary).sort((a, b) => b[1] - a[1]);
  preview.innerHTML = `
    <div class="card" style="background:rgba(255,255,255,.03)">
      <p style="margin:0 0 10px"><b>${parsed.rows.length}</b> حركة — وارد <b>${money(parsed.inflow)}</b> · منصرف <b>${money(parsed.outflow)}</b> · الصافي <b>${money(net)}</b></p>
      <div class="table-wrap"><table>
        <thead><tr><th>النوع</th><th>عدد الحركات</th></tr></thead>
        <tbody>${byType.map(([t, c]) => `<tr><td class="k">${esc(IMPORT_LABEL[t] || t)}</td><td>${c}</td></tr>`).join('')}</tbody>
      </table></div>
      ${hasPrior ? `<label class="row" style="margin-top:12px;gap:8px;align-items:center">
        <input type="checkbox" id="khazna-replace" checked /> امسح أي استيراد سابق الأول (اختاره لو بترفع نفس الملف تاني عشان متتكررش الحركات)</label>` : ''}
      <div class="row" style="margin-top:12px">
        <button class="btn btn-primary" id="khazna-confirm" type="button">تأكيد الرفع</button>
        <button class="btn btn-ghost" id="khazna-cancel" type="button">إلغاء</button>
      </div>
    </div>`;
  preview.querySelector('#khazna-cancel').onclick = () => { preview.innerHTML = ''; const f = root.querySelector('#khazna-file'); if (f) f.value = ''; };
  preview.querySelector('#khazna-confirm').onclick = async () => {
    const btn = preview.querySelector('#khazna-confirm'); btn.disabled = true;
    try {
      const replace = preview.querySelector('#khazna-replace') && preview.querySelector('#khazna-replace').checked;
      if (replace) {
        const { error: de } = await supabase.from('ledger_entries').delete()
          .eq('workspace_id', workspace.id).like('ref', 'import:%');
        if (de) throw de;
      }
      const today = new Date().toISOString().slice(0, 10);
      const payload = parsed.rows.map((r) => ({
        workspace_id: workspace.id, entry_date: r.entry_date || today, type: r.type,
        amount: r.amount, fee: 0, holder: 'wallet', note: r.note, product_code: r.product_code, ref: 'import:treasury',
      }));
      for (let i = 0; i < payload.length; i += 200) {
        const { error } = await supabase.from('ledger_entries').insert(payload.slice(i, i + 200));
        if (error) throw error;
      }
      toast(`اترفعت ${payload.length} حركة في الخزنة.`);
      renderTreasury(root, workspace);
    } catch (err) { toast(arabicError(err), true); btn.disabled = false; }
  };
}

function entriesTable(entries, partners) {
  if (!entries || !entries.length) return `<div class="muted empty">مفيش حركات لسه</div>`;
  const pname = (id) => (partners.find((p) => p.partner_id === id) || {}).name || '';
  return `<table>
    <thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الرسوم</th><th>الخزينة</th><th>ملاحظة</th><th></th></tr></thead>
    <tbody>${entries.map((e) => `
      <tr>
        <td>${esc(e.entry_date)}</td>
        <td class="k">${esc(e.type === 'ad_topup' && Number(e.amount) < 0 ? 'فلوس رجعت من أكونت إعلانات' : (e.type === 'expense' && e.product_code === 'مرتبات' ? 'مرتبات وعمولات' : (TYPE_LABEL[e.type] || e.type)))}${e.partner_id ? ' — ' + esc(pname(e.partner_id)) : ''}</td>
        <td>${money(e.amount)}</td>
        <td>${e.fee ? money(e.fee) : '—'}</td>
        <td>${e.type === 'transfer' ? `${HOLDER_LABEL[e.holder] || '?'} ← ${HOLDER_LABEL[e.to_holder] || '?'}` : (HOLDER_LABEL[e.holder] || '—')}</td>
        <td>${esc(e.note || '')}</td>
        <td><button class="link del-entry" data-id="${esc(e.id)}" type="button">حذف</button></td>
      </tr>`).join('')}</tbody>
  </table>`;
}

function wireLedgerForm(root, workspace) {
  const form = root.querySelector('#ledger-form');
  const typeSel = form.querySelector('#lf-type');
  const toWrap = form.querySelector('#lf-toholder-wrap');
  const partnerWrap = form.querySelector('#lf-partner-wrap');

  const syncFields = () => {
    const t = typeSel.value;
    toWrap.hidden = t !== 'transfer';
    partnerWrap.hidden = !(t === 'partner_withdrawal' || t === 'capital');
    form.querySelector('#lf-received-wrap').hidden = t !== 'purchase';
    form.querySelector('#lf-product-wrap').hidden = t !== 'purchase';
    form.querySelector('#lf-qty-wrap').hidden = t !== 'purchase';
    const acc = form.querySelector('#lf-acc-wrap'); if (acc) acc.hidden = !(t === 'ad_topup' || t === 'ad_refund');
    // المشروع: إيزي أوردر حسب المتجر، والمصروف نقطة / صفقة / مشترك (بيتقسم بنسبة الأوردرات المتسلّمة)
    const pw = form.querySelector('#lf-proj-wrap'), ps = form.querySelector('#lf-proj');
    pw.hidden = !(t === 'easyorder' || t === 'expense' || t === 'salary');
    if (t === 'easyorder') { form.querySelector('#lf-proj-label').textContent = 'المتجر'; ps.innerHTML = '<option value="noqta">إيزي أوردر نقطة</option><option value="safqa">إيزي أوردر صفقة</option>'; }
    if (t === 'expense' || t === 'salary') { form.querySelector('#lf-proj-label').textContent = 'المشروع'; ps.innerHTML = '<option value="noqta">بجملتها نقطة</option><option value="safqa">بجملتها صفقة</option><option value="shared">مشترك (بيتقسم بنسبة الأوردرات المتسلّمة)</option>'; }
    form.querySelector('#lf-fee-label').textContent = t === 'purchase' ? 'نقل / توصيل للمخزن' : (['capital','shopzy_in','other_in','noqta_in','safqa_in','ad_refund'].includes(t) ? 'الرسوم' : 'رسوم تانية (إنستاباي بتتضاف لوحدها)');
  };
  typeSel.onchange = syncFields;
  syncFields();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    const amount = Number(v.amount);
    if (!(amount > 0)) return toast('اكتب مبلغ صحيح', true);
    let productCode = null;
    if (v.type === 'purchase') {
      if (!v.product || !v.product.trim()) return toast('اختار المنتج اللي اشتريته', true);
      if (!(Number(v.qty) > 0)) return toast('اكتب عدد القطع — منه بتتحسب تكلفة القطعة', true);
      const { data: g, error: ge } = await supabase.rpc('ensure_product_group', { p_workspace: workspace.id, p_name: v.product.trim() });
      if (ge) return toast(arabicError(ge), true);
      productCode = g;
    }
    const row = {
      workspace_id: workspace.id,
      entry_date: v.entry_date,
      type: v.type === 'ad_refund' ? 'ad_topup' : (v.type === 'noqta_in' || v.type === 'safqa_in' ? 'other_in' : (v.type === 'salary' ? 'expense' : v.type)),
      amount: v.type === 'ad_refund' ? -amount : amount,
      account_key: (v.type === 'ad_topup' || v.type === 'ad_refund') && v.account_key ? v.account_key : null,
      fee: Number(v.fee) || 0,
      holder: v.holder || null,
      to_holder: v.type === 'transfer' ? v.to_holder : null,
      partner_id: (v.type === 'partner_withdrawal' || v.type === 'capital') && v.partner_id ? v.partner_id : null,
      note: v.note || null,
      received: !(v.type === 'purchase' && v.not_received),
      product_code: v.type === 'noqta_in' ? 'وارد نقطة' : v.type === 'safqa_in' ? 'وارد صفقة' : v.type === 'salary' ? 'مرتبات' : productCode,
      project: (v.type === 'easyorder' || v.type === 'expense' || v.type === 'salary') ? (v.project || 'noqta') : (v.type === 'safqa_in' ? 'safqa' : null),
      qty: v.type === 'purchase' ? Number(v.qty) : null,
    };
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    const { error } = await supabase.from('ledger_entries').insert(row);
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    toast(v.type === 'purchase' ? 'اتسجّل الشراء — تكلفة القطعة والربح اتحدّثوا لوحدهم.' : 'اتسجّلت الحركة.');
    renderTreasury(root, workspace);
  };

  root.querySelectorAll('.del-entry').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('تحذف الحركة دي؟')) return;
      const { error } = await supabase.from('ledger_entries').delete().eq('id', b.dataset.id);
      if (error) return toast(arabicError(error), true);
      toast('اتحذفت.');
      renderTreasury(root, workspace);
    };
  });

  const pform = root.querySelector('#partner-form');
  pform.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(pform).entries());
    if (!v.name.trim()) return;
    const btn = pform.querySelector('button[type=submit]'); btn.disabled = true;
    const { data: p, error } = await supabase.from('partners')
      .insert({ workspace_id: workspace.id, name: v.name.trim(), join_date: v.join_date })
      .select('id').single();
    if (!error && p) {
      await supabase.from('partner_weights').insert({
        workspace_id: workspace.id, partner_id: p.id, from_date: v.join_date, weight: Number(v.weight) || 1,
      });
    }
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    toast('اتضاف الشريك.');
    renderTreasury(root, workspace);
  };
}
