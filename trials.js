import { supabase, esc, toast, arabicError } from './supabaseClient.js';

function money(v) { return v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ج'; }
function pct(v) { return v == null ? '—' : (Number(v) * 100).toFixed(0) + '%'; }
function verdictCls(v) {
  if (!v) return '';
  if (v.includes('سكيل')) return 'pill-up';
  if (v.includes('وقف')) return 'pill-down';
  return 'pill-flat';
}

export async function renderTrials(container, workspace) {
  container.innerHTML = `<section class="dash"><div class="loading">جاري تحميل التجارب…</div></section>`;
  const { data, error } = await supabase.rpc('dashboard_trials', { p_workspace: workspace.id });
  if (error) {
    container.innerHTML = `<section class="dash"><div class="card"><p class="muted">${esc(error.message)}</p></div></section>`;
    return;
  }
  const rows = data || [];
  const { data: tests } = await supabase.rpc('stock_test_products', { p_workspace: workspace.id });
  const tst = tests || [];
  const vcls = (k) => (k === 'buy' ? 'pill-up' : k === 'stop' ? 'pill-down' : 'pill-flat');

  container.innerHTML = `
    <section class="dash">
      <div class="card">
        <h2 style="margin:0 0 6px">🧪 تجارب المنتجات</h2>
        <p class="muted">كل منتج تحت التجربة بياخد حكم أوتوماتيك: سكيل، وقف، أو كمّل مراقبة — من أرقامك الفعلية.</p>
        <form id="trial-form" class="form ledger-form">
          <div class="lf-grid">
            <label>كود المنتج<input name="product_code" required maxlength="60" placeholder="EG... أو اسم المنتج" /></label>
            <label>الاسم<input name="name" maxlength="80" /></label>
            <label>تاريخ البداية<input name="started_at" type="date" value="${new Date().toISOString().slice(0, 10)}" /></label>
          </div>
          <button class="btn btn-primary" type="submit">ابدأ تجربة</button>
        </form>
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>🧪 منتجات تحت الاختبار (قبل الاستوك)</h2></div>
        <p class="muted" style="margin:0 0 10px">بيظهر هنا تلقائي أي منتج عليه أوردرات "في انتظار الاستوك" ولسه ما اتشحنش منه حاجة. القاعدة: لو التأكيد عدّى 50% من أول 10 أوردرات اتكلموا ← هات استوك، غير كده ← وقّف الإعلان.</p>
        ${tst.length ? `<div class="table-wrap"><table>
          <thead><tr><th>المنتج</th><th>من</th><th>أوردرات</th><th>اتكلموا</th><th>متأكد</th><th>ملغي</th><th>التأكيد</th><th>الصرف</th><th>تكلفة الأوردر</th><th>تكلفة المتأكد</th><th>الحكم</th></tr></thead>
          <tbody>${tst.map((t) => `
            <tr>
              <td class="k">${esc(t.product)}</td>
              <td>${esc(t.first_order)}</td>
              <td>${t.orders}</td><td>${t.decided}</td><td>${t.confirmed}</td><td>${t.cancelled}</td>
              <td>${pct(t.cr)}</td>
              <td>${money(t.spend)}</td><td>${money(t.cpo)}</td><td>${money(t.cost_per_confirmed)}</td>
              <td><span class="pill ${vcls(t.verdict_kind)}">${esc(t.verdict)}</span></td>
            </tr>`).join('')}</tbody>
        </table></div>` : `<div class="muted empty">مفيش منتجات تحت الاختبار دلوقتي</div>`}
      </div>

      <div class="card breakdown">
        <div class="bd-head"><h2>التجارب الشغّالة</h2></div>
        ${rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>المنتج</th><th>عمرها</th><th>أوردرات</th><th>CR</th><th>DR</th><th>NDR</th><th>الصافي</th><th>الحكم</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr>
              <td class="k">${esc(r.name || r.product_code)}</td>
              <td>${r.age_days} يوم</td>
              <td>${r.orders}</td>
              <td>${pct(r.cr)}</td>
              <td>${pct(r.dr)}</td>
              <td>${Number(r.orders) ? pct(Number(r.delivered) / Number(r.orders)) : '—'}</td>
              <td class="${Number(r.net) >= 0 ? 'pos' : ''}">${money(r.net)}</td>
              <td><span class="pill ${verdictCls(r.verdict)}">${esc(r.verdict)}</span></td>
              <td>
                <button class="link trial-scale" data-code="${esc(r.product_code)}" type="button">سكيل</button> ·
                <button class="link trial-kill" data-code="${esc(r.product_code)}" type="button">وقف</button>
              </td>
            </tr>`).join('')}</tbody>
        </table></div>` : `<div class="muted empty">مفيش تجارب شغّالة — ابدأ واحدة فوق</div>`}
      </div>
    </section>`;

  const form = container.querySelector('#trial-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    if (!v.product_code.trim()) return;
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    const { error: err } = await supabase.from('product_trials').insert({
      workspace_id: workspace.id, product_code: v.product_code.trim(),
      name: v.name.trim() || null, started_at: v.started_at,
    });
    btn.disabled = false;
    if (err) return toast(/duplicate|unique/i.test(err.message) ? 'المنتج ده عليه تجربة بالفعل' : arabicError(err), true);
    toast('بدأت التجربة.');
    renderTrials(container, workspace);
  };

  const setStatus = async (code, status, label) => {
    const { error: err } = await supabase.from('product_trials')
      .update({ status }).eq('workspace_id', workspace.id).eq('product_code', code);
    if (err) return toast(arabicError(err), true);
    toast(label);
    renderTrials(container, workspace);
  };
  container.querySelectorAll('.trial-scale').forEach((b) => { b.onclick = () => setStatus(b.dataset.code, 'scaled', 'اتعلّمت سكيل.'); });
  container.querySelectorAll('.trial-kill').forEach((b) => { b.onclick = () => setStatus(b.dataset.code, 'killed', 'اتوقفت.'); });
}
