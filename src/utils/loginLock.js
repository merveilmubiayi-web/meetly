import { supabase } from '../lib/supabase';

// Les compteurs vivent côté serveur (table login_attempts + fonctions SQL),
// pas dans l'app : impossible de les contourner en vidant le cache ou en changeant d'appareil.
async function callRpc(fn, email) {
  try {
    const { data, error } = await supabase.rpc(fn, { p_email: email });
    if (error) {
      console.warn(`[loginLock] ${fn}:`, error.message);
      return null;
    }
    return data;
  } catch (error) {
    console.warn(`[loginLock] ${fn}:`, error?.message || error);
    return null;
  }
}

export const checkLoginLock = (email) => callRpc('check_login_lock', email);
export const registerLoginFailure = (email) => callRpc('register_login_failure', email);
export const registerLoginSuccess = (email) => callRpc('register_login_success', email);

export function formatCountdown(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}
