import { renderSetup } from './setup.js';
import { renderAdmin } from './admin.js';
import { supabase, esc, toast, arabicError, localStorageGet, localStorageSet } from './supabaseClient.js';
import { SUPABASE_URL } from './config.js';
import { renderDashboard } from './dashboard.js';
import { renderTreasury } from './treasury.js';
import { renderTrials } from './trials.js';
import { renderProducts } from './products.js';
import { renderProfit } from './profit.js';
import { renderModerator, renderModeratorAdmin } from './moderator.js';

const app = document.getElementById('app');
const wsSelect = document.getElementById('workspace-select');
const logoutBtn = document.getElementById('logout-btn');
const nav = document.getElementById('nav');

const state = { user: null, workspaces: [], currentWs: null, page: 'dashboard', role: null, platformAdmin: null, platformAdminFor: null };

// ---------------------------------------------------------------------
// مصادر الربط
// ---------------------------------------------------------------------
const PROVIDERS = [
  { id: 'taager', name: 'تاجر', desc: 'سحب الأوردرات وحالاتها وأرباحها من حساب تاجر.',
    fields: [
      { key: 'email', label: 'الإيميل', type: 'text', autocomplete: 'off' },
      { key: 'password', label: 'الباسورد', type: 'password', autocomplete: 'new-password' },
    ],
    toSecret: (v) => JSON.stringify({ email: v.email.trim(), password: v.password }) },
  { id: 'shopzy', name: 'شوبزي', desc: 'سحب الأوردرات والحالة والمستحق من لوحة شوبزي.',
    fields: [
      { key: 'email', label: 'الإيميل', type: 'text', autocomplete: 'off' },
      { key: 'password', label: 'الباسورد', type: 'password', autocomplete: 'new-password' },
    ],
    toSecret: (v) => JSON.stringify({ email: v.email.trim(), password: v.password }) },
  { id: 'noqta', name: 'نقطة', desc: 'سحب كل الأوردرات والحالات والتسليم والمرتجع والتحصيل من نظام نقطة (ASEL) عن طريق التوكن.',
    fields: [{ key: 'token', label: 'توكن نقطة (Webhook Token)', type: 'password', autocomplete: 'off' }],
    toSecret: (v) => v.token.trim() },
  { id: 'noqta_api', name: 'نقطة — المخزن والمحفظة', desc: 'سحب المخزن وحركاته والمحفظة والسحوبات من نقطة. من لوحة نقطة ← مفاتيح الـ API ← اكتب اسم (مثلًا Sellytiq) ← إنشاء مفتاح، وانسخه هنا. المفتاح قراءة بس.',
    fields: [{ key: 'token', label: 'مفتاح الـ API (بيبدأ بـ nqm_)', type: 'password', autocomplete: 'off' }],
    toSecret: (v) => v.token.trim() },
  { id: 'meta', name: 'Meta Ads', desc: 'سحب الصرف اليومي. التوكن لازم يكون System User بصلاحية ads_read بس.',
    fields: [
      { key: 'token', label: 'System User Token', type: 'password', autocomplete: 'off' },
      { key: 'ad_accounts', label: 'أرقام الحسابات الإعلانية (بفاصلة)', type: 'text', placeholder: 'act_123, act_456', isSetting: true },
    ],
    toSecret: (v) => v.token.trim(),
    toSettings: (v) => ({ ad_account_ids: v.ad_accounts.split(/[,،\s]+/).map((s) => s.trim()).filter(Boolean).map((s) => (s.startsWith('act_') ? s : `act_${s}`)) }) },
  { id: 'safqa', name: 'صفقة', desc: 'سحب أوردرات صفقة وحالاتها وأرباحك منها (قراءة بس). من صفقة ← أدوات صفقة ← ربط الذكاء الاصطناعي ← مفتاح جديد، وانسخ المفتاح هنا.',
    fields: [{ key: 'token', label: 'مفتاح صفقة', type: 'password', autocomplete: 'off' }],
    toSecret: (v) => v.token.trim() },
  { id: 'safqa_public', name: 'صفقة — تحديثات لحظية', kind: 'safqapub',
    desc: 'صفقة بتبعت لنا كل تغيير في حالة الأوردر أول بأول، ومعاه اسم العميل ورقمه كامل وسبب الإلغاء أو المرتجع، وكمان أسعار الشحن. ده إضافة على ربط صفقة اللي فوق، مش بديل.' },
  { id: 'easyorders', name: 'EasyOrders', kind: 'webhook',
    desc: 'تسوية الأوردرات — بنكشف اللي اتعمل في إيزي أوردر وماوصلش نقطة. اعمل الرابط ده وضيفه في EasyOrders ← Webhooks كـ webhook جديد (سيب أي ويبهوك موجود زي ما هو).' },
  { id: 'telegram', name: 'إنذارات تليجرام', kind: 'telegram',
    desc: 'الإنذارات المهمة (منتج خلص، نقطة ما حوّلتش، رصيد الإعلانات أو إيزي أوردر قرب يخلص) بتتبعت على جروب الشركاء في تليجرام.' },
  { id: 'tiktok', name: 'TikTok Ads', desc: 'محتاج تطبيق مطوّرين وموافقة الحساب. مرحلة لاحقة.', disabled: true, fields: [] },
];

const STATUS_LABELS = {
  pending: { text: 'مستني أول سينك', cls: 'badge-wait' },
  connected: { text: 'شغّال', cls: 'badge-ok' },
  error: { text: 'فيه مشكلة', cls: 'badge-err' },
  disabled: { text: 'متوقف', cls: 'badge-off' },
};

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
}

// ---------------------------------------------------------------------
// تسجيل الدخول
// ---------------------------------------------------------------------
function renderAuth(mode = 'login') {
  wsSelect.classList.add('hidden');
  logoutBtn.classList.add('hidden');
  nav.classList.add('hidden');
  const isLogin = mode === 'login';
  app.innerHTML = `
    <section class="card auth-card">
      <h1>${isLogin ? 'تسجيل الدخول' : 'حساب جديد'}</h1>
      <form id="auth-form" class="form" novalidate>
        <label>الإيميل<input name="email" type="email" required autocomplete="email" /></label>
        <label>الباسورد<input name="password" type="password" required minlength="8" autocomplete="${isLogin ? 'current-password' : 'new-password'}" /></label>
        <button class="btn btn-primary" type="submit">${isLogin ? 'دخول' : 'إنشاء الحساب'}</button>
      </form>
      <p class="muted switch">${isLogin ? 'معندكش حساب؟' : 'عندك حساب؟'}
        <button class="link" type="button" id="switch-mode">${isLogin ? 'اعمل حساب' : 'سجّل دخول'}</button></p>
      ${isLogin ? '<p class="muted switch"><button class="link" type="button" id="forgot">نسيت الباسورد؟</button></p>' : ''}
    </section>`;

  document.getElementById('switch-mode').onclick = () => renderAuth(isLogin ? 'signup' : 'login');
  const forgotBtn = document.getElementById('forgot');
  if (forgotBtn) forgotBtn.onclick = async () => {
    const email = (document.querySelector('#auth-form [name=email]')?.value || '').trim();
    if (!email) return toast('اكتب إيميلك فوق الأول، وبعدين دوس نسيت الباسورد.', true);
    forgotBtn.disabled = true;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      if (error) throw error;
      toast('بعتنالك رابط على الإيميل. افتحه (وبُص في السبام) وحط باسورد جديد.');
    } catch (err) { toast(arabicError(err), true); } finally { forgotBtn.disabled = false; }
  };
  document.getElementById('auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = form.email.value.trim(), password = form.password.value;
    if (!email || password.length < 8) return toast('اكتب إيميل صحيح وباسورد 8 حروف أو أكتر.', true);
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) { toast('اتعمل الحساب. افتح الإيميل وأكّد، وبعدين سجّل دخول.'); renderAuth('login'); }
      }
    } catch (err) { toast(arabicError(err), true); } finally { btn.disabled = false; }
  };
}

// إعادة تعيين الباسورد (بعد الضغط على رابط الإيميل)
function renderResetPassword() {
  wsSelect.classList.add('hidden');
  logoutBtn.classList.add('hidden');
  nav.classList.add('hidden');
  app.innerHTML = `
    <section class="card auth-card">
      <h1>باسورد جديد</h1>
      <p class="muted">اكتب باسورد جديد تفتكره.</p>
      <form id="reset-form" class="form" novalidate>
        <label>الباسورد الجديد<input name="password" type="password" required minlength="8" autocomplete="new-password" /></label>
        <label>تأكيد الباسورد<input name="confirm" type="password" required minlength="8" autocomplete="new-password" /></label>
        <button class="btn btn-primary" type="submit">حفظ الباسورد</button>
      </form>
    </section>`;
  document.getElementById('reset-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const p = f.password.value, c = f.confirm.value;
    if (p.length < 8) return toast('الباسورد لازم 8 حروف أو أكتر.', true);
    if (p !== c) return toast('الباسوردان مش زي بعض.', true);
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const { error } = await supabase.auth.updateUser({ password: p });
      if (error) throw error;
      toast('اتغيّر الباسورد. أهلاً بيك.');
      try { history.replaceState(null, '', window.location.pathname); } catch (_e) {}
      state.page = 'dashboard';
      await route();
    } catch (err) { toast(arabicError(err), true); btn.disabled = false; }
  };
}

// ---------------------------------------------------------------------
// العملا
// ---------------------------------------------------------------------
async function loadWorkspaces() {
  const { data, error } = await supabase.from('workspaces').select('id, name, currency, created_at, status, paid_until').order('created_at');
  if (error) throw error;
  state.workspaces = data;
  let mine = new Set(data.map((w) => w.id));
  if (state.platformAdmin && state.user) {
    const { data: ms } = await supabase.from('workspace_members').select('workspace_id').eq('user_id', state.user.id);
    mine = new Set((ms || []).map((m) => m.workspace_id));
  }
  const saved = localStorageGet('currentWs');
  state.currentWs = data.find((w) => w.id === saved) || data.find((w) => mine.has(w.id)) || data[0] || null;
  const opt = (w) => `<option value="${esc(w.id)}">${esc(w.name)}${w.status === 'pending' ? ' ⏳' : w.status === 'suspended' ? ' ⛔' : ''}</option>`;
  const own = data.filter((w) => mine.has(w.id));
  const others = data.filter((w) => !mine.has(w.id));
  wsSelect.innerHTML = (state.platformAdmin ? '<option value="__admin">🛡️ لوحة الأدمن</option>' : '')
    + own.map(opt).join('')
    + (others.length ? `<optgroup label="العملا">${others.map(opt).join('')}</optgroup>` : '')
    + '<option value="__new">+ عميل جديد</option>';
  if (state.page === 'admin' && state.platformAdmin) wsSelect.value = '__admin';
  else if (state.currentWs) wsSelect.value = state.currentWs.id;
  state.role = null;
  if (state.currentWs && state.user) {
    const { data: m } = await supabase.from('workspace_members').select('role')
      .eq('workspace_id', state.currentWs.id).eq('user_id', state.user.id).maybeSingle();
    // أدمن المنصة وهو فاتح حساب عميل مش عضو فيه: قراية بس
    state.role = m?.role || (state.platformAdmin ? 'viewer' : null);
  }
  wsSelect.classList.toggle('hidden', data.length === 0 && !state.platformAdmin);
}

function renderCreateWorkspace(canCancel = false) {
  nav.classList.add('hidden');
  app.innerHTML = `
    <section class="card auth-card">
      <h1>عميل جديد</h1>
      <p class="muted">كل عميل ليه داتا منفصلة، ومحدش يشوف داتا التاني.</p>
      <form id="ws-form" class="form">
        <label>اسم العميل أو المشروع<input name="name" required maxlength="80" placeholder="مثلاً: متجر أحمد - تاجر" /></label>
        <button class="btn btn-primary" type="submit">إنشاء</button>
        ${canCancel ? '<button class="btn btn-ghost" type="button" id="ws-cancel">رجوع</button>' : ''}
      </form>
    </section>`;
  if (canCancel) document.getElementById('ws-cancel').onclick = () => route();
  document.getElementById('ws-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = e.currentTarget.name.value.trim(); if (!name) return;
    const btn = e.currentTarget.querySelector('button[type=submit]'); btn.disabled = true;
    const { data, error } = await supabase.from('workspaces').insert({ name }).select('id').single();
    btn.disabled = false;
    if (error) return toast(arabicError(error), true);
    localStorageSet('currentWs', data.id); toast('اتعمل الحساب.'); await route();
  };
}

// ---------------------------------------------------------------------
// صفحة الربط
// ---------------------------------------------------------------------
async function renderIntegrations() {
  const ws = state.currentWs;
  const { data: rows, error } = await supabase.from('integrations')
    .select('id, provider, label, status, settings, last_sync_at, last_error, secret_id').eq('workspace_id', ws.id);
  if (error) return toast(arabicError(error), true);
  const byProvider = Object.fromEntries(rows.map((r) => [r.provider, r]));

  app.innerHTML = `
    <section class="page-head"><h1>ربط المصادر — ${esc(ws.name)}</h1>
      <p class="muted">الباسوردات والتوكنز بتتحفظ متشفرة، ومحدش يقدر يقراها من الواجهة.</p></section>
    <section class="grid">${PROVIDERS.map((p) => providerCard(p, byProvider[p.id])).join('')}</section>`;

  for (const p of PROVIDERS) {
    if (p.disabled) continue;
    if (p.kind === 'webhook') { wireWebhookCard(p, byProvider[p.id]); continue; }
    if (p.kind === 'telegram') { wireTelegramCard(p, byProvider[p.id]); continue; }
    if (p.kind === 'safqapub') { wireSafqaPubCard(p, byProvider[p.id]); continue; }
    document.getElementById(`form-${p.id}`).onsubmit = (e) => saveIntegration(e, p, byProvider[p.id]);
    const del = document.getElementById(`del-${p.id}`);
    if (del) del.onclick = () => deleteIntegration(p, byProvider[p.id]);
  }
}

// --- كروت الويبهوك (EasyOrders) ---
function webhookUrl(providerId, ws, secret) {
  return `${SUPABASE_URL}/functions/v1/${providerId === 'easyorders' ? 'easyorders-webhook' : providerId}?ws=${ws.id}&secret=${secret}`;
}

function webhookCard(p, row) {
  const status = row ? STATUS_LABELS[row.status] : null;
  const secret = row?.settings?.webhook_secret;
  const url = secret ? webhookUrl(p.id, state.currentWs, secret) : '';
  return `
    <article class="card provider">
      <div class="provider-head"><h2>${esc(p.name)}</h2>
        ${status ? `<span class="badge ${status.cls}">${status.text}</span>` : `<span class="badge badge-off">مش مربوط</span>`}</div>
      <p class="muted">${esc(p.desc)}</p>
      ${row ? `<dl class="meta"><div><dt>آخر أوردر وصل</dt><dd>${formatDate(row.last_sync_at)}</dd></div>
        ${row.last_error ? `<div class="err"><dt>آخر خطأ</dt><dd>${esc(row.last_error)}</dd></div>` : ''}</dl>` : ''}
      ${url ? `
        <label>رابط الويبهوك (انسخه وحطه في EasyOrders)
          <input id="wh-url-${p.id}" type="text" readonly value="${esc(url)}" /></label>
        <div class="row">
          <button class="btn btn-primary" type="button" id="wh-copy-${p.id}">نسخ الرابط</button>
          <button class="btn btn-ghost" type="button" id="wh-regen-${p.id}">رابط جديد</button>
          <button class="btn btn-danger" type="button" id="del-${p.id}">فصل</button>
        </div>
        <p class="muted" style="font-size:13px;margin-top:8px">في EasyOrders: Webhooks ← أضف webhook جديد ← الصق الرابط كامل ← حدث «إنشاء أوردر» ← احفظ. لو عملت «رابط جديد» لازم تحدّث الرابط في EasyOrders.</p>
      ` : `
        <div class="row"><button class="btn btn-primary" type="button" id="wh-gen-${p.id}">اعمل رابط الويبهوك</button></div>
      `}
    </article>`;
}

function wireWebhookCard(p, row) {
  const gen = document.getElementById(`wh-gen-${p.id}`);
  const regen = document.getElementById(`wh-regen-${p.id}`);
  const copy = document.getElementById(`wh-copy-${p.id}`);
  const del = document.getElementById(`del-${p.id}`);
  if (gen) gen.onclick = () => generateWebhook(p);
  if (regen) regen.onclick = () => { if (confirm('هيتعمل رابط جديد والقديم هيبطل. لازم تحدّث الرابط في EasyOrders بعدها. تأكيد؟')) generateWebhook(p); };
  if (copy) copy.onclick = async () => {
    const inp = document.getElementById(`wh-url-${p.id}`);
    try { await navigator.clipboard.writeText(inp.value); toast('اتنسخ الرابط.'); }
    catch { inp.select(); try { document.execCommand('copy'); } catch (_e) {} toast('اتنسخ الرابط — دوس Ctrl+C لو مانسخش.'); }
  };
  if (del) del.onclick = () => deleteIntegration(p, row);
}

async function generateWebhook(p) {
  const ws = state.currentWs;
  const rand = (crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(16) + Math.random().toString(16).slice(2))).replace(/-/g, '');
  const secret = 'eowh_' + rand.slice(0, 32);
  try {
    const { data: row, error } = await supabase.from('integrations')
      .upsert({ workspace_id: ws.id, provider: p.id, label: 'main', status: 'pending', settings: { webhook_secret: secret } },
        { onConflict: 'workspace_id,provider,label' }).select('id').single();
    if (error) throw error;
    const { error: se } = await supabase.rpc('set_integration_secret', { p_integration_id: row.id, p_secret: secret });
    if (se) throw se;
    toast('اتعمل الرابط. انسخه وحطه في EasyOrders.');
    await renderIntegrations();
  } catch (err) { toast(arabicError(err), true); }
}

// --- إنذارات تليجرام ---
function telegramCard(p, row) {
  const status = row ? STATUS_LABELS[row.status] : null;
  const chat = row?.settings?.chat_title;
  return `
    <article class="card provider">
      <div class="provider-head"><h2>${esc(p.name)}</h2>
        ${status ? `<span class="badge ${status.cls}">${row.status === 'connected' && chat ? 'شغّال' : status.text}</span>` : `<span class="badge badge-off">مش مربوط</span>`}</div>
      <p class="muted">${esc(p.desc)}</p>
      ${row ? `<dl class="meta">${chat ? `<div><dt>الجروب</dt><dd>${esc(chat)}</dd></div>` : ''}
        ${row.last_error ? `<div class="err"><dt>ملاحظة</dt><dd>${esc(row.last_error)}</dd></div>` : ''}</dl>` : ''}
      <ol class="muted" style="font-size:13px;margin:6px 0 10px;padding-inline-start:18px;line-height:1.9">
        <li>في تليجرام افتح <b>@BotFather</b> ← ابعت <code>/newbot</code> ← اختار اسم ← هيبعتلك <b>توكن</b>.</li>
        <li>ضيف البوت الجديد لجروب الشركاء، وابعت أي رسالة في الجروب (مثلًا: تجربة).</li>
        <li>الصق التوكن هنا ودوس «حفظ وربط».</li>
      </ol>
      <form id="tg-form" class="row" style="gap:8px;flex-wrap:wrap">
        <input name="token" type="password" autocomplete="off" placeholder="${row ? 'التوكن محفوظ — الصق توكن جديد لو عايز تغيّره' : '123456789:AA...'}" style="flex:1;min-width:220px" ${row ? '' : 'required'} />
        <button class="btn btn-primary" type="submit">${row ? 'حفظ وربط' : 'حفظ وربط'}</button>
        ${row ? `<button class="btn btn-ghost" type="button" id="tg-test">رسالة تجربة</button><button class="btn btn-danger" type="button" id="del-telegram">فصل</button>` : ''}
      </form>
    </article>`;
}

function wireTelegramCard(p, row) {
  const ws = state.currentWs;
  const run = async (test) => {
    const { data, error } = await supabase.functions.invoke('notify-telegram', { body: { workspace_id: ws.id, test } });
    if (error) return toast(arabicError(error), true);
    const o = (data && data.out && data.out[0]) || {};
    if (o.error) toast('تليجرام: ' + o.error, true);
    else if (o.waiting_group) toast('البوت لسه مش شايف الجروب: ضيفه للجروب وابعت أي رسالة هناك، وبعدين دوس «رسالة تجربة».', true);
    else toast(test ? 'اتبعتت رسالة تجربة للجروب ✓' : 'اتربط ✓ — شوف الجروب.');
    await renderIntegrations();
  };
  document.getElementById('tg-form').onsubmit = async (e) => {
    e.preventDefault();
    const token = String(new FormData(e.target).get('token') || '').trim();
    if (token) {
      const { error } = await supabase.rpc('set_telegram_token', { p_workspace: ws.id, p_token: token });
      if (error) return toast(arabicError(error), true);
    }
    await run(false);
  };
  const test = document.getElementById('tg-test');
  if (test) test.onclick = () => run(true);
  const del = document.getElementById('del-telegram');
  if (del) del.onclick = () => deleteIntegration(p, row);
}

// --- صفقة: Public API (ويب هوك الحالات + المفتاح + أسعار الشحن) ---
function safqaPubConnectUrl(token) {
  const hook = (k) => `${SUPABASE_URL}/functions/v1/safqa-hook?t=${token}&k=${k}`;
  const q = new URLSearchParams({ name: 'وفرها', redirectUrl: hook('done'), productHook: hook('product'), orderHook: hook('order'), callbackAPI: hook('callback') });
  return `https://aff.safka-eg.com/intergations/apiSafkaKeys/connect?${q.toString()}`;
}

function safqaPubCard(p, row) {
  const s = row?.settings || {};
  const linked = !!row?.secret_id;
  const badge = linked ? `<span class="badge badge-ok">شغّال</span>` : row ? `<span class="badge badge-wait">مستني الموافقة من صفقة</span>` : `<span class="badge badge-off">مش مربوط</span>`;
  return `
    <article class="card provider">
      <div class="provider-head"><h2>${esc(p.name)}</h2>${badge}</div>
      <p class="muted">${esc(p.desc)}</p>
      ${linked ? `<dl class="meta">
        <div><dt>اتربط</dt><dd>${formatDate(s.key_at)}</dd></div>
        <div><dt>آخر تحديث وصل</dt><dd>${s.last_hook_at ? formatDate(s.last_hook_at) : 'لسه — هيوصل أول ما حالة أوردر تتغيّر'}</dd></div>
        <div><dt>تحديثات وصلت</dt><dd>${Number(s.hooks || 0)}</dd></div>
        <div><dt>أسعار الشحن</dt><dd>${s.prices_at ? 'اتسحبت ' + formatDate(s.prices_at) : 'لسه'}</dd></div>
        ${row.last_error ? `<div class="err"><dt>آخر خطأ</dt><dd>${esc(row.last_error)}</dd></div>` : ''}</dl>` : `
      <ol class="muted" style="font-size:13px;margin:6px 0 10px;padding-inline-start:18px;line-height:1.9">
        <li>دوس «اربط صفقة» — هتفتح صفحة صفقة (لازم تكون عامل دخول على صفقة في نفس المتصفح).</li>
        <li>دوس «السماح». المفتاح بيوصل لنا لوحده ويتحفظ متشفر — مش هتنسخ حاجة.</li>
        <li>ارجع هنا واعمل ريفريش.</li>
      </ol>`}
      <div class="row">
        <button class="btn ${linked ? 'btn-ghost' : 'btn-primary'}" type="button" id="sp-connect">${linked ? 'إعادة الربط' : 'اربط صفقة'}</button>
        ${linked ? `<button class="btn btn-ghost" type="button" id="sp-refresh">تحديث</button>` : ''}
        ${row ? `<button class="btn btn-danger" type="button" id="del-safqa_public">فصل</button>` : ''}
      </div>
    </article>`;
}

function wireSafqaPubCard(p, row) {
  const ws = state.currentWs;
  const c = document.getElementById('sp-connect');
  if (c) c.onclick = async () => {
    const win = window.open('about:blank', '_blank');
    const { data, error } = await supabase.rpc('safqa_public_connect', { p_workspace: ws.id });
    if (error || !data?.token) { if (win) win.close(); return toast(arabicError(error || new Error('مفيش توكن')), true); }
    const url = safqaPubConnectUrl(data.token);
    if (win) win.location.href = url; else window.location.href = url;
  };
  const r = document.getElementById('sp-refresh');
  if (r) r.onclick = () => renderIntegrations();
  const del = document.getElementById('del-safqa_public');
  if (del) del.onclick = () => deleteIntegration(p, row);
}

function providerCard(p, row) {
  if (p.kind === 'safqapub') return safqaPubCard(p, row);
  if (p.kind === 'webhook') return webhookCard(p, row);
  if (p.kind === 'telegram') return telegramCard(p, row);
  const status = row ? STATUS_LABELS[row.status] : null;
  const hasSecret = !!row?.secret_id;
  const settingsValue = (key) => key === 'ad_accounts' ? (row?.settings?.ad_account_ids || []).join(', ') : '';
  return `
    <article class="card provider ${p.disabled ? 'is-disabled' : ''}">
      <div class="provider-head"><h2>${esc(p.name)}</h2>
        ${status ? `<span class="badge ${status.cls}">${status.text}</span>` : `<span class="badge badge-off">${p.disabled ? 'قريباً' : 'مش مربوط'}</span>`}</div>
      <p class="muted">${esc(p.desc)}</p>
      ${row ? `<dl class="meta"><div><dt>آخر سينك</dt><dd>${formatDate(row.last_sync_at)}</dd></div>
        ${row.last_error ? `<div class="err"><dt>آخر خطأ</dt><dd>${esc(row.last_error)}</dd></div>` : ''}</dl>` : ''}
      ${p.disabled ? '' : `
        <form id="form-${p.id}" class="form" autocomplete="off">
          ${p.fields.map((f) => `<label>${esc(f.label)}
            <input name="${f.key}" type="${f.type}" autocomplete="${f.autocomplete || 'off'}"
              placeholder="${esc(f.placeholder || (hasSecret && !f.isSetting ? 'محفوظ — اكتب جديد للتغيير' : ''))}"
              value="${f.isSetting ? esc(settingsValue(f.key)) : ''}" /></label>`).join('')}
          <div class="row"><button class="btn btn-primary" type="submit">${hasSecret ? 'تحديث' : 'ربط'}</button>
            ${row ? `<button class="btn btn-danger" type="button" id="del-${p.id}">فصل</button>` : ''}</div>
        </form>`}
    </article>`;
}

async function saveIntegration(e, provider, existing) {
  e.preventDefault();
  const form = e.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const secretFields = provider.fields.filter((f) => !f.isSetting);
  const filledSecret = secretFields.every((f) => (values[f.key] || '').trim() !== '');
  const anySecretTyped = secretFields.some((f) => (values[f.key] || '').trim() !== '');
  if (!existing?.secret_id && !filledSecret) return toast('كمّل كل الخانات.', true);
  if (anySecretTyped && !filledSecret) return toast('لو هتغيّر البيانات، اكتبها كلها من جديد.', true);

  const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
  try {
    const payload = { workspace_id: state.currentWs.id, provider: provider.id, label: 'main' };
    // بنضيف على الإعدادات القديمة بدل ما نمسحها (فيها حاجات السيستم بيحفظها زي اللي اتسحب قبل كده)
    if (provider.toSettings) payload.settings = { ...(existing?.settings || {}), ...provider.toSettings(values) };
    const { data: row, error } = await supabase.from('integrations')
      .upsert(payload, { onConflict: 'workspace_id,provider,label' }).select('id').single();
    if (error) throw error;
    if (filledSecret) {
      const { error: se } = await supabase.rpc('set_integration_secret', { p_integration_id: row.id, p_secret: provider.toSecret(values) });
      if (se) throw se;
    }
    if (provider.id === 'noqta' && filledSecret) {
      toast('اتحفظ — جاري أول مزامنة لنقطة، استنى لحظات...');
      try { await supabase.functions.invoke('sync-noqta', { body: { integration_id: row.id } }); toast('خلصت مزامنة نقطة.'); }
      catch (_e) { toast('هتشتغل المزامنة تلقائي خلال ساعة.', true); }
      await renderIntegrations(); return;
    }
    if (provider.id === 'safqa' && filledSecret) {
      toast('اتحفظ — بنجرّب الربط مع صفقة...');
      try {
        const { data } = await supabase.functions.invoke('sync-safqa', { body: { integration_id: row.id } });
        const o = data?.out?.[0] || {};
        if (o.error) toast('صفقة: ' + o.error, true); else toast('اتربطت صفقة ✓');
      } catch (_e) { toast('ماقدرناش نوصل لصفقة دلوقتي — جرّب تاني بعد شوية.', true); }
      await renderIntegrations(); return;
    }
    if (provider.id === 'meta') {
      toast('اتحفظ — جاري سحب صرف الإعلانات، استنى لحظات...');
      try { await supabase.functions.invoke('sync-meta', { body: { workspace_id: state.currentWs.id } }); toast('خلص سحب صرف Meta.'); }
      catch (_e) { toast('الصرف هيتسحب تلقائي خلال 6 ساعات.', true); }
      await renderIntegrations(); return;
    }
    toast(`اتحفظ ربط ${provider.name}.`); await renderIntegrations();
  } catch (err) { toast(arabicError(err), true); } finally { btn.disabled = false; }
}

async function deleteIntegration(provider, row) {
  if (!row || !confirm(`متأكد إنك عايز تفصل ${provider.name}؟`)) return;
  const { error } = await supabase.from('integrations').delete().eq('id', row.id);
  if (error) return toast(arabicError(error), true);
  toast(`اتفصل ${provider.name}.`); await renderIntegrations();
}

// ---------------------------------------------------------------------
// الفريق: المدير يضيف مسوقين (مشاهدة بس) أو مديرين
// ---------------------------------------------------------------------
const ROLE_LABELS = { owner: 'صاحب الحساب', admin: 'مدير (تعديل)', viewer: 'مسوق (مشاهدة بس)', moderator: 'مودريتور (لوحتها بس)' };

async function renderTeam() {
  const ws = state.currentWs;
  app.innerHTML = '<div class="loading">جاري التحميل…</div>';
  const { data: rows, error } = await supabase.rpc('team_list', { p_workspace: ws.id });
  if (error) { app.innerHTML = ''; return toast(arabicError(error), true); }
  app.innerHTML = `
    <section class="card">
      <h2>👥 الفريق</h2>
      <p class="muted">ضيف المسوقين بإيميل وباسورد إنت بتحددهم. المسوق بيشوف كل اللوحة بس مايقدرش يعدّل أي حاجة. المدير بيقدر يعدّل زيك.</p>
      <form id="team-form" class="form ledger-form">
        <label>الإيميل<input name="email" type="email" required autocomplete="off" /></label>
        <label>الباسورد (لو حساب جديد)<input name="password" type="text" minlength="8" autocomplete="new-password" placeholder="8 حروف أو أرقام على الأقل" /></label>
        <label>الدور<select name="role"><option value="viewer">مسوق (مشاهدة بس)</option><option value="admin">مدير (تعديل)</option><option value="moderator">مودريتور (لوحة أوردراتها وعمولتها بس)</option></select></label>
        <button class="btn btn-primary" type="submit">إضافة</button>
      </form>
      <p class="muted" style="font-size:12px">لو الإيميل عنده حساب أصلًا، هيتضاف للمشروع بالباسورد بتاعه، والباسورد اللي هنا مش هيتغيّر. ابعت للمسوق: لينك الموقع app.sellytiq.com + الإيميل + الباسورد.</p>
    </section>
    <section class="card">
      <div class="table-wrap"><table class="table">
        <thead><tr><th>الإيميل</th><th>الدور</th><th>من</th><th></th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td>${esc(r.email)}${r.is_me ? ' <span class="muted">(إنت)</span>' : ''}</td>
          <td>${esc(ROLE_LABELS[r.role] || r.role)}</td>
          <td>${formatDate(r.created_at)}</td>
          <td>${r.role !== 'owner' && !r.is_me ? `<button class="btn btn-ghost btn-sm team-del" data-id="${esc(r.user_id)}" data-email="${esc(r.email)}" type="button">شيل</button>` : ''}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  app.querySelector('#team-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget; const v = Object.fromEntries(new FormData(f).entries());
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const { data, error: fe } = await supabase.functions.invoke('team-add', {
        body: { workspace_id: ws.id, email: v.email.trim(), password: v.password, role: v.role },
      });
      if (fe) {
        let msg = fe.message;
        try { const b = await fe.context.json(); if (b?.error) msg = b.error; } catch (_e) { /* */ }
        throw new Error(msg);
      }
      toast(data?.existing_account ? 'اتضاف (الحساب كان موجود بالباسورد بتاعه).' : data?.updated ? 'اتغيّر الدور.' : 'اتضاف — ابعتله الإيميل والباسورد.');
      await renderTeam();
    } catch (err) { toast(err.message || 'حصلت مشكلة', true); } finally { btn.disabled = false; }
  };
  app.querySelectorAll('.team-del').forEach((b) => {
    b.onclick = async () => {
      if (!confirm(`متأكد إنك عايز تشيل ${b.dataset.email} من المشروع؟`)) return;
      const { error: de } = await supabase.rpc('team_remove', { p_workspace: ws.id, p_user: b.dataset.id });
      if (de) return toast(arabicError(de), true);
      toast('اتشال.'); await renderTeam();
    };
  });
}

// ---------------------------------------------------------------------
// التنقل
// ---------------------------------------------------------------------
function workspaceOpen(ws) {
  if (!ws || ws.status !== 'active') return false;
  const today = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
  return !ws.paid_until || ws.paid_until >= today;
}

function renderLocked(ws) {
  const msg = ws.status === 'pending'
    ? 'حسابك اتعمل، ومستني التفعيل من فريق Sellytiq. هنكلمك قريب، وأول ما يتفعّل هتقدر تربط متجرك وتشوف لوحتك.'
    : 'الحساب ده موقوف حاليًا. كلّم فريق Sellytiq عشان تجدّد الاشتراك وترجع تشتغل.';
  app.innerHTML = `<section class="card auth-card"><h1>${ws.status === 'pending' ? '⏳ مستني التفعيل' : '⛔ الحساب موقوف'}</h1>
    <p class="muted">${msg}</p><p class="muted">اسم الحساب: <b>${esc(ws.name)}</b></p>
    <button class="btn btn-ghost" id="locked-refresh" type="button">تحديث</button></section>`;
  document.getElementById('locked-refresh').onclick = () => route();
}

function renderNav() {
  nav.classList.remove('hidden');
  nav.querySelectorAll('[data-page]').forEach((b) => b.classList.toggle('nav-on', b.dataset.page === state.page));
}

async function route() {
  if (!state._safqaBack && new URLSearchParams(window.location.search).get('safqa') === 'connected') {
    state._safqaBack = true; state.page = 'integrations';
    try { history.replaceState(null, '', window.location.pathname); } catch (_e) {}
    setTimeout(() => toast('اتربطت صفقة ✓ — التحديثات هتوصل أول ما حالة أي أوردر تتغيّر.'), 800);
  }
  if (!state.user) return renderAuth();
  logoutBtn.classList.remove('hidden');
  if (state.platformAdminFor !== state.user.id) {
    const { data: pa } = await supabase.rpc('is_platform_admin');
    state.platformAdmin = !!pa; state.platformAdminFor = state.user.id;
  }
  try { await loadWorkspaces(); }
  catch (err) { app.innerHTML = ''; return toast(arabicError(err), true); }
  document.querySelector('[data-page="admin"]')?.classList.toggle('hidden', !state.platformAdmin);
  if (state.page === 'admin' && state.platformAdmin) { renderNav(); return renderAdmin(app); }
  document.body.classList.remove('role-moderator');
  if (!state.currentWs && !state.platformAdmin) {
    // مودريتور: بتشوف لوحتها بس
    const { data: mw } = await supabase.rpc('my_moderator_workspaces');
    if (mw && mw.length) {
      document.body.classList.add('role-moderator');
      wsSelect.classList.add('hidden'); renderNav();
      return renderModerator(app, mw[0]);
    }
  }
  if (!state.currentWs) return renderCreateWorkspace(false);
  if (!workspaceOpen(state.currentWs) && !state.platformAdmin) { renderNav(); return renderLocked(state.currentWs); }
  const viewer = state.role === 'viewer';
  document.body.classList.toggle('role-viewer', viewer);
  if (viewer && ['integrations', 'team', 'setup'].includes(state.page)) state.page = 'dashboard';
  renderNav();
  if (state.page === 'team') await renderTeam();
  else if (state.page === 'setup') await renderSetup(app, state.currentWs);
  else if (state.page === 'integrations') await renderIntegrations();
  else if (state.page === 'treasury') await renderTreasury(app, state.currentWs);
  else if (state.page === 'products') await renderProducts(app, state.currentWs);
  else if (state.page === 'trials') await renderTrials(app, state.currentWs);
  else if (state.page === 'profit') await renderProfit(app, state.currentWs);
  else if (state.page === 'moderators') await renderModeratorAdmin(app, state.currentWs, !viewer);
  else await renderDashboard(app, state.currentWs);
}

nav.onclick = (e) => {
  const btn = e.target.closest('[data-page]');
  if (!btn) return;
  state.page = btn.dataset.page;
  route();
};

wsSelect.onchange = async () => {
  if (wsSelect.value === '__new') return renderCreateWorkspace(true);
  if (wsSelect.value === '__admin') { state.page = 'admin'; return route(); }
  if (state.page === 'admin') state.page = 'dashboard';
  localStorageSet('currentWs', wsSelect.value);
  await route();
};

logoutBtn.onclick = (e) => {
  // الخروج = لينك ?logout=1 بيمسح الدخول قبل ما الصفحة تحمّل (بيشتغل حتى لو الجافاسكريبت وقع)
  e.preventDefault();
  try { Object.keys(localStorage).filter((k) => k.startsWith('sb-')).forEach((k) => localStorage.removeItem(k)); } catch (_e) { /* */ }
  try { supabase.auth.signOut({ scope: 'local' }).catch(() => {}); } catch (_e) { /* */ }
  window.location.replace('./?logout=1');
};

// فاتح / غامق: بيتحفظ على الجهاز، وأول مرة غامق
const themeBtn = document.getElementById('theme-btn');
function currentTheme() {
  return document.documentElement.dataset.theme
    || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function paintThemeBtn() { if (themeBtn) themeBtn.textContent = currentTheme() === 'dark' ? '☀️' : '🌙'; }
if (themeBtn) {
  paintThemeBtn();
  themeBtn.onclick = () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* ignore */ }
    paintThemeBtn();
  };
}

let initialized = false;
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    state.user = session?.user ?? null;
    initialized = true;
    setTimeout(renderResetPassword, 0);
    return;
  }
  const newUser = session?.user ?? null;
  const changed = newUser?.id !== state.user?.id;
  state.user = newUser;
  if (!initialized || changed) { initialized = true; setTimeout(route, 0); }
});
