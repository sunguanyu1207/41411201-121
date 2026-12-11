import { STORAGE_KEYS } from './config.js';

/**
 * 讀取與儲存本機設定 (GAS URL、通行碼、幣別等)
 */
export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      gasUrl: parsed.gasUrl || '',
      token: parsed.token || '',
      currency: parsed.currency || 'NT$',
      oneTapShortcut: Boolean(parsed.oneTapShortcut),
    };
  } catch {
    return { gasUrl: '', token: '', currency: 'NT$', oneTapShortcut: false };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
}

export function loadCachedData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveCachedData(data) {
  localStorage.setItem(STORAGE_KEYS.CACHE, JSON.stringify(data));
}

export function loadPendingQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.QUEUE);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePendingQueue(queue) {
  localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(queue));
}

export function isGasConfigured(settings) {
  return Boolean(settings && settings.gasUrl && settings.gasUrl.trim().startsWith('https://'));
}

/**
 * 呼叫 GAS Web App GET API
 */
export async function gasGet(settings, action = 'getAll') {
  if (!isGasConfigured(settings)) {
    throw new Error('尚未設定 Google Apps Script 網址');
  }
  const base = settings.gasUrl.trim();
  const sep = base.includes('?') ? '&' : '?';
  const url = `${base}${sep}action=${encodeURIComponent(action)}&token=${encodeURIComponent(settings.token || '')}&_t=${Date.now()}`;

  const res = await fetch(url, { method: 'GET', redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`連線失敗 (HTTP ${res.status})`);
  }
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || '試算表回傳錯誤');
  }
  return json;
}

/**
 * 呼叫 GAS Web App POST API
 * 使用 text/plain;charset=utf-8 避免觸發瀏覽器 CORS OPTIONS preflight
 */
export async function gasPost(settings, payload) {
  if (!isGasConfigured(settings)) {
    throw new Error('尚未設定 Google Apps Script 網址');
  }
  const url = settings.gasUrl.trim();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify({
      ...payload,
      token: settings.token || '',
    }),
  });
  if (!res.ok) {
    throw new Error(`同步失敗 (HTTP ${res.status})`);
  }
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || '試算表寫入失敗');
  }
  return json;
}
