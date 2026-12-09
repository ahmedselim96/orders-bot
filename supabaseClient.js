import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---- أدوات مشتركة ----
export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

let toastTimer;
export function toast(message, isError = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('toast-error', isError);
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4000);
}

export function arabicError(error) {
  const msg = error?.message || String(error);
  if (/Invalid login credentials/i.test(msg)) return 'الإيميل أو الباسورد غلط.';
  if (/Email not confirmed/i.test(msg)) return 'لازم تأكد الإيميل الأول من الرسالة اللي وصلتلك.';
  if (/User already registered/i.test(msg)) return 'الإيميل ده متسجل قبل كده. ادخل بتسجيل الدخول.';
  if (/Password should be/i.test(msg)) return 'الباسورد قصير. خليه 8 حروف أو أكتر.';
  if (/not allowed/i.test(msg)) return 'معندكش صلاحية على الحاجة دي.';
  return msg;
}

export function localStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function localStorageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* مش مهم */ }
}
