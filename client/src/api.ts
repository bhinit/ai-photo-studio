/**
 * API base URL helper.
 *
 * Web dev (browser): VITE_API_BASE is unset -> defaults to '/api', which Vite
 * proxies to http://localhost:8787 (see vite.config.ts).
 *
 * Android (Capacitor WebView): 'localhost' on the device means the device
 * itself, not your dev machine. Set VITE_API_BASE to your computer's LAN IP,
 * e.g. VITE_API_BASE=http://192.168.1.50:8787/api, then rebuild the web app
 * and resync to Android.
 */
export const API_BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/+$/, '');

export function apiUrl(path: string) {
  return `${API_BASE}${path}`;
}
