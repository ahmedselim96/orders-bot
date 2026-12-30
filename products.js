import { supabase, esc, toast, arabicError } from './supabaseClient.js';

function money(v) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ج';
}

export async function renderProducts(container, workspace) {
  container.innerHTML = `<section class="dash"><div class="loading">جاري تحميل المنتجات…</div></section>`;

  let { data: rows, error } = await supabase.rpc('products_by_group', { p_workspace: workspace.id });
  if (error) {
    container.innerHTML = `<section class="dash"><div class="card"><p class="muted">${esc(arabicError(error))}</p></div></section>`;
    return;
  }
  rows = rows || [];
  const [{ data: unlinked }, { data: groups }] = await Promise.all([
    supabase.rpc('unlinked_items', { p_workspace: workspace.id }),
    supabase.from('product_groups').select('name').eq('workspace_id', workspace.id).order('sort'),
  ]);
  const ul = unlinked || [];
  const gnames = (groups || []).map((g) => g.name);
  // منتجات جديدة جاية من الأوردرات ولسه مش مربوطة: تظهر كمان في قايمة الحملات، عشان تربط الحملة والمنتج ببعض في خطوة واحدة
  const newProducts = ul.filter((u) => u.kind === 'order' && !gnames.includes(u.item)).map((u) => u.item);
  const groupSelect = (item, kind) => `
    <select class="link-sel" data-kind="${kind}" data-item="${esc(item)}">
      <option value="">— اختار —</option>
      ${gnames.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}
      ${kind === 'campaign' ? newProducts.map((n) => `<option value="__order:${esc(n)}">🆕 ${esc(n)} (منتج جديد من الأوردرات)</option>`).join('') : ''}
      <option value="__new">➕ منتج جديد بنفس الاسم</option>
      ${kind === 'campaign' ? '<option value="حملات تجربة">🧪 حملة تجربة (من غير منتج)</option>' : ''}
    </select>`;
  const linkRows = (kind) => ul.filter((u) => u.kind === kind).map((u) => `
    <tr><td class="k">${esc(u.item)}</td>
      <td>${kind === 'campaign' ? money(u.spend) : `${u.n} أوردر`}</td><td class="muted">${esc(u.last_date || '')}</td>
      <td>${groupSelect(u.item, kind)}</td></tr>`).join('');

  container.innerHTML = `
    <section class="dash">
      <div class="card">
        <h2 style="margin:0 0 6px">🏷️ تكلفة المنتجات</h2>
        <p class="muted" style="margin:0 0 4px">التكلفة بتتحسب لوحدها من "شراء بضاعة" في الخزنة: (فلوس الشراء + النقل) ÷ عدد القطع. اكتبها هنا يدوي بس لمنتج لسه ما سجّلتلوش شراء — أول ما تسجّل شراء، تكلفته بتمشي على الخزنة.</p>
        <p class="note muted" style="font-size:12.5px;margin:0">الربح = إجمالي الأوردر − الشحن − (تكلفة الوحدة × الكمية)</p>
      </div>

      ${ul.length ? `<div class="card breakdown">
        <div class="bd-head"><h2>🔗 ربط المنتجات والحملات <span class="pill">${ul.length}</span></h2></div>
        <p class="muted" style="margin:0 0 10px">كل منتج في نقطة وكل حملة لازم تبقى تابعة لمنتج واحد، عشان التكلفة (من مشتريات الخزنة) والصرف يتحسبوا عليه صح. اختار المنتج واتحفظ على طول.</p>
        <p class="note muted" style="font-size:12.5px;margin:0 0 10px">منتج تيست جديد؟ من قايمة الحملة اختار اسمه اللي عليه 🆕، فالمنتج والحملة يتربطوا ببعض مرة واحدة.</p>
        ${ul.some((u) => u.kind === 'order') ? `<h3 class="group-title">منتجات من الأوردرات</h3><div class="table-wrap"><table>
          <thead><tr><th>الاسم في نقطة</th><th>أوردرات</th><th>آخر أوردر</th><th>تابع لـ</th></tr></thead>
          <tbody>${linkRows('order')}</tbody></table></div>` : ''}
        ${ul.some((u) => u.kind === 'campaign') ? `<h3 class="group-title">حملات إعلانية</h3><div class="table-wrap"><table>
          <thead><tr><th>الحملة</th><th>الصرف</th><th>آخر يوم</th><th>تابعة لـ</th></tr></thead>
          <tbody>${linkRows('campaign')}</tbody></table></div>` : ''}
      </div>` : ''}

      <div class="card breakdown">
        <div class="bd-head">
          <h2>المنتجات ${rows.length ? `<span class="pill">${rows.length}</span>` : ''}</h2>
          <button class="btn btn-ghost btn-sm" id="refresh-products" type="button">تحديث القائمة</button>
        </div>
        ${rows.length ? `
        <p class="muted" style="margin:0 0 10px">كل منتج بيظهر مرة واحدة، حتى لو اسمه مختلف في كل فلفلمنت. دوس على «الأسماء» تشوف هو مكتوب إزاي في كل مكان.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>المنتج</th><th>الأسماء في الفلفلمنتات</th><th>أوردرات</th><th>اتشترى</th><th>تكلفة القطعة</th><th>سعر البيع (اختياري)</th></tr></thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr>
                  <td class="k">${esc(r.grp)}${r.linked ? '' : ' <span class="muted">(مش مربوط)</span>'}</td>
                  <td><details><summary>${(r.variants || []).length} اسم</summary>
                    <ul class="pv-list">${(r.variants || []).map((v) => `<li>${esc(v.name)} <span class="muted">— ${esc(v.source)} · ${Number(v.orders || 0).toLocaleString('en-US')} أوردر</span></li>`).join('')}</ul></details></td>
                  <td>${Number(r.orders || 0).toLocaleString('en-US')}</td>
                  <td>${r.units_bought ? Number(r.units_bought).toLocaleString('en-US') + ' قطعة' : '—'}</td>
                  <td>${r.from_purchases
                    ? `<b>${money(r.unit_cost)}</b> <span class="muted" style="font-size:12px">من الخزنة</span>`
                    : `<input class="cost-inp" data-i="${i}" type="number" step="0.01" min="0" inputmode="decimal" style="width:110px" value="${r.unit_cost == null ? '' : esc(String(r.unit_cost))}" placeholder="0" />`}</td>
                  <td><input class="price-inp" data-i="${i}" type="number" step="0.01" min="0" inputmode="decimal" style="width:110px" value="${r.unit_price == null ? '' : esc(String(r.unit_price))}" placeholder="—" /></td>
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

  container.querySelectorAll('.link-sel').forEach((sel) => {
    sel.onchange = async () => {
      let g = sel.value;
      if (!g) return;
      if (g === '__new') g = sel.dataset.item;
      sel.disabled = true;
      if (g.startsWith('__order:')) {
        // الحملة على منتج جديد من الأوردرات: نعمل المنتج من الأوردرات الأول، وبعدين نربط الحملة بيه
        g = g.slice(8);
        const { error: oe } = await supabase.rpc('link_item', { p_workspace: workspace.id, p_kind: 'order', p_item: g, p_group: g });
        if (oe) { sel.disabled = false; return toast(arabicError(oe), true); }
      }
      const { error: le } = await supabase.rpc('link_item', { p_workspace: workspace.id, p_kind: sel.dataset.kind, p_item: sel.dataset.item, p_group: g });
      if (le) { sel.disabled = false; return toast(arabicError(le), true); }
      toast(`اتربط بـ «${g}».`);
      await renderProducts(container, workspace);
    };
  });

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
    const costs = [];
    rows.forEach((r, i) => {
      const ci = container.querySelector(`.cost-inp[data-i="${i}"]`);
      const pi = container.querySelector(`.price-inp[data-i="${i}"]`);
      const cost = ci ? ci.value.trim() : (r.unit_cost == null ? '' : String(r.unit_cost));
      (r.codes || []).forEach((code) => costs.push({ code, cost, price: pi ? pi.value.trim() : '' }));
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
