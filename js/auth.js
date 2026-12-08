// Google 登入（OAuth 2.0，瀏覽器直接拿 access token）。
//
// 刻意用「整頁轉址」而不是彈出視窗：iPhone「加入主畫面」之後是全螢幕模式，
// 彈出視窗在那個模式下常常回不來；整頁轉到 Google、登入完再轉回本頁最穩。
//
// access token 有效一小時。過期後如果這支手機之前登入過，會自動用
// prompt=none 安靜地再要一次（Google 那邊還記得登入狀態的話，畫面只會閃一下）；
// 要不到才請使用者手動按登入。

import { CONFIG } from './config.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
// 平常只要唯讀權限；解鎖之後要改資料，才另外要「編輯試算表」的權限
// （只有按了「授權編輯」的手機才會要，其他人維持唯讀）
const READ_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const WRITE_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const TOKEN_KEY = 'wk:token';
const STATE_KEY = 'wk:oauth-state';
const EVER_KEY = 'wk:signed-in-before';
const SILENT_KEY = 'wk:silent-attempt';
const WANT_WRITE_KEY = 'wk:want-write';       // 這支手機授權過編輯：之後自動續登也要編輯權限
const ASKED_WRITE_KEY = 'wk:oauth-write';     // 這一趟登入有沒有要編輯權限
// 安靜登入失敗後，多久之內不要再自動試（避免一直轉址繞圈）
const SILENT_RETRY_MS = 5 * 60 * 1000;

export function isConfigured() {
  return Boolean(CONFIG.CLIENT_ID);
}

// 一律轉回「資料夾網址」（…/wakeland-app/），不管是從 …/index.html 還是 …/ 打開的，
// 這樣 Google Cloud 上只要登記一組重新導向 URI
function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

function randomState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 開程式時先呼叫：如果網址是從 Google 登入轉回來的，把 token 收下來並清掉網址上的參數 */
export function handleRedirect() {
  const hash = location.hash || '';
  if (!hash.includes('access_token=') && !hash.includes('error=')) return null;
  const params = new URLSearchParams(hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);

  const expected = localStorage.getItem(STATE_KEY);
  const askedWrite = localStorage.getItem(ASKED_WRITE_KEY) === '1';
  localStorage.removeItem(STATE_KEY);
  localStorage.removeItem(ASKED_WRITE_KEY);
  if (!expected || params.get('state') !== expected) return { error: 'state_mismatch' };
  if (params.get('error')) {
    // 要編輯權限被拒（或安靜續登要不到）：之後先回到只要唯讀
    if (askedWrite) localStorage.removeItem(WANT_WRITE_KEY);
    return { error: params.get('error') };
  }

  const token = params.get('access_token');
  const seconds = Number(params.get('expires_in')) || 3600;
  // 提早一分鐘當作過期，避免剛好在請求途中失效
  const exp = Date.now() + seconds * 1000 - 60 * 1000;
  const scope = params.get('scope') || '';
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp, scope }));
  if (scope.split(' ').includes(WRITE_SCOPE)) localStorage.setItem(WANT_WRITE_KEY, '1');
  localStorage.setItem(EVER_KEY, '1');
  localStorage.removeItem(SILENT_KEY);
  return { ok: true };
}

export function getToken() {
  try {
    const saved = JSON.parse(localStorage.getItem(TOKEN_KEY));
    if (saved && saved.token && saved.exp > Date.now()) return saved.token;
  } catch (_) { /* 壞掉的內容當作沒登入 */ }
  return null;
}

/** 目前的登入有沒有「編輯試算表」的權限 */
export function canWrite() {
  try {
    const saved = JSON.parse(localStorage.getItem(TOKEN_KEY));
    return Boolean(saved?.token && saved.exp > Date.now()
      && String(saved.scope || '').split(' ').includes(WRITE_SCOPE));
  } catch (_) {
    return false;
  }
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function hasSignedInBefore() {
  return localStorage.getItem(EVER_KEY) === '1';
}

/** 現在適不適合自動做一次「安靜登入」 */
export function canTrySilent() {
  if (!isConfigured() || !hasSignedInBefore()) return false;
  const last = Number(localStorage.getItem(SILENT_KEY) || 0);
  return Date.now() - last > SILENT_RETRY_MS;
}

/**
 * 轉到 Google 登入頁。silent=true 時不顯示任何畫面，失敗就直接帶錯誤碼回來。
 * write=true 是要「編輯試算表」的權限（解鎖後改資料用）。
 */
export function signIn({ silent = false, write = false } = {}) {
  const state = randomState();
  const wantWrite = write || localStorage.getItem(WANT_WRITE_KEY) === '1';
  localStorage.setItem(STATE_KEY, state);
  if (wantWrite) localStorage.setItem(ASKED_WRITE_KEY, '1');
  else localStorage.removeItem(ASKED_WRITE_KEY);
  if (silent) localStorage.setItem(SILENT_KEY, String(Date.now()));
  const params = new URLSearchParams({
    client_id: CONFIG.CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: wantWrite ? `${READ_SCOPE} ${WRITE_SCOPE}` : READ_SCOPE,
    include_granted_scopes: 'true',
    state,
  });
  if (silent) params.set('prompt', 'none');
  location.assign(`${AUTH_URL}?${params}`);
}

export function signOut() {
  const token = getToken();
  clearToken();
  localStorage.removeItem(EVER_KEY);
  localStorage.removeItem(SILENT_KEY);
  localStorage.removeItem(WANT_WRITE_KEY);
  if (token) {
    // 順便把這個 token 作廢；失敗也沒關係，一小時後自己就過期了
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }).catch(() => {});
  }
}
