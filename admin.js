import { supabase, esc, toast, arabicError } from './supabaseClient.js';

// لوحة الأدمن (صاحب Sellytiq بس): تفعيل وإيقاف وحذف حسابات العملا
const STATUS = { pending: '⏳ مستني التفعيل', active: '✅ شغّال', suspended: '⛔ موقوف' };

function fmt(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
}

export async function renderAdmin(container) {
  container.innerHTML = '<div class="loading">جاري التحميل…</div>';
  const { data: rows, error } = await supabase.rpc('admin_workspaces');
  if (error) { container.innerHTML = ''; return toast(arabicError(error), true); }
  const today = new Date().toISOString().slice(0, 10);
  const counts = { pending: 0, active: 0, suspended: 0 };
  rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
  container.innerHTML = `
    <section class="card">
      <h2>🛡️ لوحة الأدمن</h2>
      <p class="muted">كل حساب جديد بيفضل «مستني التفعيل»، ومحدش يقدر يشوف أو يربط أي حاجة لحد ما إنت تفعّله. ولو حطيت «مدفوع لحد»، الحساب بيتقفل لوحده بعد التاريخ ده لحد ما تمدّه.</p>
      <p><b>${rows.length}</b> حساب: ${counts.pending} مستني · ${counts.active} شغّال · ${counts.suspended} موقوف</p>
    </section>
    ${rows.map((r) => {
      const expired = r.status === 'active' && r.paid_until && r.paid_until < today;
      return `<section class="card adm-card" data-id="${esc(r.id)}" data-name="${esc(r.name)}">
        <div class="adm-head"><h3>${esc(r.name)}</h3><span class="adm-st adm-${esc(r.status)}">${STATUS[r.status] || esc(r.status)}${expired ? ' — الاشتراك خلص' : ''}</span></div>
        <dl class="meta adm-meta">
          <div><dt>صاحب الحساب</dt><dd>${esc(r.owner_email || '—')}</dd></div>
          <div><dt>اتعمل</dt><dd>${fmt(r.created_at)}</dd></div>
          <div><dt>آخر دخول</dt><dd>${fmt(r.owner_last_sign_in)}</dd></div>
          <div><dt>الأعضاء</dt><dd>${r.members}</dd></div>
          <div><dt>الأوردرات</dt><dd>${Number(r.orders).toLocaleString('en-US')}${r.last_order ? ` (آخر أوردر ${esc(r.last_order)})` : ''}</dd></div>
          <div><dt>الربط</dt><dd>${esc(r.integrations || 'لسه مفيش')}</dd></div>
        </dl>
        <div class="ledger-form"><div class="lf-grid">
          <label>الحالة<select class="adm-status">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}"${r.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>مدفوع لحد (فاضي = مفتوح)<input class="adm-paid" type="date" value="${esc(r.paid_until || '')}" /></label>
          <label class="lf-note">ملاحظة (مثلاً: دفع 500 ج بتاريخ…)<input class="adm-note" type="text" maxlength="200" value="${esc(r.admin_note || '')}" /></label>
        </div>
        <div class="row" style="gap:8px">
          <button class="btn btn-primary adm-save" type="button">حفظ</button>
          <button class="btn btn-danger adm-del" type="button">حذف الحساب وكل داتاه</button>
        </div></div>
      </section>`;
    }).join('')}`;

  container.querySelectorAll('.adm-card').forEach((card) => {
    const id = card.dataset.id; const name = card.dataset.name;
    card.querySelector('.adm-save').onclick = async (e) => {
      e.target.disabled = true;
      const { error: se } = await supabase.rpc('admin_set_workspace', {
        p_ws: id, p_status: card.querySelector('.adm-status').value,
        p_paid_until: card.querySelector('.adm-paid').value || null, p_note: card.querySelector('.adm-note').value,
      });
      e.target.disabled = false;
      if (se) return toast(arabicError(se), true);
      toast(`اتحفظ «${name}».`); renderAdmin(container);
    };
    card.querySelector('.adm-del').onclick = async () => {
      const typed = prompt(`الحذف نهائي ومش هيرجع: الأوردرات والخزنة والربط وكل حاجة.\nاكتب اسم الحساب بالظبط عشان تأكد: ${name}`);
      if (typed === null) return;
      const { error: de } = await supabase.rpc('admin_delete_workspace', { p_ws: id, p_confirm_name: typed.trim() });
      if (de) return toast(arabicError(de), true);
      toast(`اتمسح «${name}».`); renderAdmin(container);
    };
  });
}
