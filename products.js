import { supabase, esc, toast, arabicError } from './supabaseClient.js';

function money(v) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('ar-EG', { maximumFractionDigits: 0 }) + ' ج';
}

export async function renderProducts(container, workspace) {
  container.innerHTML = `<section class="dash"><div class="loading">جاري تحميل المنتجات…</div></section>`;

  let { data: rows, error } = await supabase
    .from('products')
    .select('product_code, name, stock, unit_cost, unit_price')
    .eq('workspace_id', workspace.id)
    .order('name');
  if (error) {
    container.innerHTML = `<section class="dash"><div class="card"><p class="muted">${esc(arabicError(error))}</p></div></section>`;
    return;
  }
  rows = rows || [];

  container.innerHTML = `
    <section class="dash">
      <div class="card">
        <h2 style="margin:0 0 6px">🏷️ تكلفة المنتجات</h2>
        <p class="muted" style="margin:0 0 4px">التكلفة بتتحسب لوحدها من "شراء بضاعة" في الخزنة: (فلوس الشراء + النقل) ÷ عدد القطع. اكتبها هنا يدوي بس لمنتج لسه ما سجّلتلوش شراء — أول ما تسجّل شراء، تكلفته بتمشي على الخزنة.</p>
        <p class="note muted" style="font-size:12.5px;margin:0">الربح = إجمالي الأوردر − الشحن − (تكلفة الوحدة × الكمية)</p>
      </div>

      <div class="card breakdown">
        <div class="bd-head">
          <h2>المنتجات ${rows.length ? `<span class="pill">${rows.length}</span>` : ''}</h2>
          <button class="btn btn-ghost btn-sm" id="refresh-products" type="button">تحديث القائمة</button>
        </div>
        ${rows.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>المنتج</th><th>الكود</th><th>المخزون</th><th>تكلفة الوحدة</th><th>سعر البيع (اختياري)</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td class="k">${esc(r.name || r.product_code)}</td>
                  <td class="muted">${esc(r.product_code)}</td>
                  <td>${r.stock == null ? '—' : esc(String(r.stock))}</td>
                  <td><input class="cost-inp" data-code="${esc(r.product_code)}" type="number" step="0.01" min="0"
                        inputmode="decimal" style="width:110px" value="${r.unit_cost == null ? '' : esc(String(r.unit_cost))}" placeholder="0" /></td>
                  <td><input class="price-inp" data-code="${esc(r.product_code)}" type="number" step="0.01" min="0"
                        inputmode="decimal" style="width:110px" value="${r.unit_price == null ? '' : esc(String(r.unit_price))}" placeholder="—" /></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="row" style="margin-top:14px">
          <button class="btn btn-primary" id="save-costs" type="button">حفظ التكاليف وحساب الأرباح</button>
        </div>
        ` : `<div class="muted empty">مفيش منتجات لسه — دوس «تحديث القائمة» بعد أول مزامنة لأوردراتك.</div>`}
      </div>
    </section>`;

  const refreshBtn = container.querySelector('#refresh-products');
  if (refreshBtn) refreshBtn.onclick = async () => {
    refreshBtn.disabled = true;
    try {
      await supabase.rpc('refresh_products_catalog', { p_workspace: workspace.id });
      toast('اتحدّثت القائمة.');
      await renderProducts(container, workspace);
    } catch (err) { toast(arabicError(err), true); refreshBtn.disabled = false; }
  };

  const saveBtn = container.querySelector('#save-costs');
  if (saveBtn) saveBtn.onclick = async () => {
    const costs = [...container.querySelectorAll('.cost-inp')].map((inp) => {
      const code = inp.dataset.code;
      const priceInp = container.querySelector(`.price-inp[data-code="${CSS.escape(code)}"]`);
      return { code, cost: inp.value.trim(), price: priceInp ? priceInp.value.trim() : '' };
    });
    saveBtn.disabled = true;
    try {
      const { data, error } = await supabase.rpc('set_product_costs', { p_workspace: workspace.id, p_costs: costs });
      if (error) throw error;
      toast(`اتحفظت التكاليف واتعاد حساب ${data ?? ''} أوردر. شوف الأرباح في اللوحة.`);
      await renderProducts(container, workspace);
    } catch (err) { toast(arabicError(err), true); saveBtn.disabled = false; }
  };
}
