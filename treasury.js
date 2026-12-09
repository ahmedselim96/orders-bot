import { supabase, esc, toast, arabicError } from './supabaseClient.js';

function money(v) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('ar-EG', { maximumFractionDigits: 0 }) + ' ج';
}

const LEDGER_TYPES = [
  ['capital', 'زيادة رأس مال', 'in'],
  ['other_in', 'وارد آخر', 'in'],
  ['purchase', 'شراء بضاعة', 'out'],
  ['inbound', 'نقل بضاعة للمخزن', 'out'],
  ['supplier_fee', 'مصاريف تحويل للمورد', 'out'],
  ['ad_topup', 'شحن حساب إعلاني', 'out'],
  ['easyorder', 'مصاريف إيزي أوردر', 'out'],
  ['partner_withdrawal', 'سحب شريك', 'out'],
  ['expense', 'مصروف آخر', 'out'],
  ['transfer', 'تحويل بين البنك والمحفظة', 'xfer'],
];
const TYPE_LABEL = Object.fromEntries(LEDGER_TYPES.map(([k, l]) => [k, l]));
const HOLDER_LABEL = { bank: 'البنك', wallet: 'المحفظة' };

let partnersCache = [];

export async function renderTreasury(container, workspace) {
  container.innerHTML = `<section class="dash"><div class="loading">جاري تحميل الخزنة…</div></section>`;

  const [bal, wallet, partners] = await Promise.all([
    supabase.rpc('treasury_balances', { p_workspace: workspace.id }),
    supabase.rpc('wallet_summary', { p_workspace: workspace.id }),
    supabase.rpc('partner_shares', { p_workspace: workspace.id }),
  ]);

  if (bal.error) {
    const msg = /not allowed/.test(bal.error.message) ? 'الخزنة متاحة لصاحب الحساب والأدمن بس.' : bal.error.message;
    container.innerHTML = `<section class="dash"><div class="card"><p class="muted">${esc(msg)}</p></div></section>`;
    return;
  }

  const b = bal.data || {}, w = wallet.data || {}, ps = partners.data || [];
  partnersCache = ps;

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
            <label>الرسوم<input name="fee" type="number" step="0.01" min="0" value="0" /></label>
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
          </div>
          <button class="btn btn-primary" type="submit">إضافة</button>
        </form>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>آخر الحركات</h2></div>
        <div class="table-wrap" id="entries-area">${entriesTable(entries, ps)}</div>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>الشركاء</h2></div>
        ${ps.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الشريك</th><th>النسبة</th><th>رأس المال</th><th>المسحوبات</th><th>الصافي</th></tr></thead>
          <tbody>${ps.map((p) => `<tr><td class="k">${esc(p.name)}</td><td>${p.current_weight}</td>
            <td>${money(p.capital_in)}</td><td>${money(p.withdrawals)}</td><td class="pos">${money(p.net)}</td></tr>`).join('')}</tbody>
        </table></div>` : `<div class="muted empty">مفيش شركاء</div>`}
        <form id="partner-form" class="form ledger-form" style="margin-top:12px">
          <div class="lf-grid">
            <label>شريك جديد<input name="name" type="text" maxlength="60" placeholder="الاسم" required /></label>
            <label>تاريخ الدخول<input name="join_date" type="date" value="${new Date().toISOString().slice(0, 10)}" /></label>
            <label>النسبة<input name="weight" type="number" step="0.1" min="0.1" value="1" /></label>
          </div>
          <button class="btn btn-ghost" type="submit">إضافة شريك</button>
        </form>
      </div>
    </section>`;

  wireLedgerForm(container, workspace);
}

function entriesTable(entries, partners) {
  if (!entries || !entries.length) return `<div class="muted empty">مفيش حركات لسه</div>`;
  const pname = (id) => (partners.find((p) => p.partner_id === id) || {}).name || '';
  return `<table>
    <thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الرسوم</th><th>الخزينة</th><th>ملاحظة</th><th></th></tr></thead>
    <tbody>${entries.map((e) => `
      <tr>
        <td>${esc(e.entry_date)}</td>
        <td class="k">${esc(TYPE_LABEL[e.type] || e.type)}${e.partner_id ? ' — ' + esc(pname(e.partner_id)) : ''}</td>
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
  };
  typeSel.onchange = syncFields;
  syncFields();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    const amount = Number(v.amount);
    if (!(amount > 0)) return toast('اكتب مبلغ صحيح', true);
    const row = {
      workspace_id: workspace.id,
      entry_date: v.entry_date,
      type: v.type,
      amount,
      fee: Number(v.fee) || 0,
      holder: v.holder || null,
      to_holder: v.type === 'transfer' ? v.to_holder : null,
      partner_id: (v.type === 'partner_withdrawal' || v.type === 'capital') && v.partner_id ? v.partner_id : null,
      note: v.note || null,
    };
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    const { error } = await supabase.from('ledger_entries').insert(row);
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    toast('اتسجّلت الحركة.');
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
