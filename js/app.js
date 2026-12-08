// 程式進入點：底部分頁列、上方標題列、登入狀態、資料讀取與快取。

import * as auth from './auth.js';
import { load, cached, AuthError } from './sheets.js';
import { esc, timeAgo, closeSheet } from './util.js';
import { getLang, startTranslating, translate } from './i18n.js';
import { applyFont } from './prefs.js';
import { initMenu } from './menu.js';
import { BoardView } from './views/board.js';
import { MaterialStorageView } from './views/materialStorage.js';
import { MaterialCalcView } from './views/materialCalc.js';
import { ProductStorageView } from './views/productStorage.js';
import { MoldOutView } from './views/moldOut.js';
import { FinishRecordView } from './views/finishRecord.js';

// 同一個畫面在這段時間內重新打開，不會再去雲端抓（按右上角重新整理一定會抓）
const STALE_MS = 60 * 1000;
const TAB_KEY = 'wk:tab';

const svg = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const ICONS = {
  board: svg('<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  material: svg('<path d="M12 3 3 7.5 12 12l9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>'),
  product: svg('<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>'),
  mold: svg('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.5 17.3a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.3-.4-.4-2.3 2.9-2.1Z"/>'),
  finish: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16.5 9.5"/>'),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  menu: svg('<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>'),
};

const TABS = [
  { id: 'board', label: '生產排程', icon: ICONS.board, views: [new BoardView()] },
  { id: 'material', label: '原料庫存', icon: ICONS.material,
    views: [new MaterialStorageView(), new MaterialCalcView()], segments: ['原料庫存', '原料計算'] },
  { id: 'product', label: '產品庫存', icon: ICONS.product, views: [new ProductStorageView()] },
  { id: 'mold', label: '模具紀錄', icon: ICONS.mold, views: [new MoldOutView()] },
  { id: 'finish', label: '生產紀錄', icon: ICONS.finish, views: [new FinishRecordView()] },
];

const els = {
  title: document.getElementById('title'),
  stamp: document.getElementById('stamp'),
  refresh: document.getElementById('refresh'),
  menu: document.getElementById('menu'),
  segment: document.getElementById('segment'),
  banner: document.getElementById('banner'),
  views: document.getElementById('views'),
  welcome: document.getElementById('welcome'),
  tabbar: document.getElementById('tabbar'),
};

const state = { tab: 'board', sub: {}, loading: 0 };
const containers = new Map();   // view -> 它的 <section>
const meta = new Map();         // view -> { time: 資料的時間, fetched: 上次抓雲端的時間 }

function currentTab() {
  return TABS.find((t) => t.id === state.tab) || TABS[0];
}

function currentView() {
  const tab = currentTab();
  return tab.views[state.sub[tab.id] || 0];
}

// ---------------------------------------------------------------------
// 畫面
// ---------------------------------------------------------------------
function renderTabbar() {
  els.tabbar.innerHTML = TABS.map((tab) => `
    <button type="button" class="tab${tab.id === state.tab ? ' active' : ''}" data-tab="${tab.id}"
            aria-current="${tab.id === state.tab ? 'page' : 'false'}">
      ${tab.icon}<span>${esc(tab.label)}</span>
    </button>`).join('');
}

function renderSegment() {
  const tab = currentTab();
  if (!tab.segments) {
    els.segment.hidden = true;
    els.segment.innerHTML = '';
    return;
  }
  const active = state.sub[tab.id] || 0;
  els.segment.hidden = false;
  els.segment.innerHTML = `<div class="segmented" role="tablist">${tab.segments.map((label, i) => `
    <button type="button" role="tab" aria-selected="${i === active}" class="${i === active ? 'active' : ''}"
            data-sub="${i}">${esc(label)}</button>`).join('')}</div>`;
}

function updateStamp() {
  const view = currentView();
  const info = meta.get(view);
  els.stamp.textContent = state.loading ? '更新中…' : (info?.time ? timeAgo(info.time) : '');
  els.refresh.classList.toggle('spinning', state.loading > 0);
}

function showBanner(message, action) {
  const button = action === 'login'
    ? '<button type="button" class="banner-btn" data-action="login">登入</button>'
    : (action === 'retry' ? '<button type="button" class="banner-btn" data-action="retry">重試</button>' : '');
  els.banner.innerHTML = `<span>${esc(message)}</span>${button}`;
  els.banner.hidden = false;
}

function hideBanner() {
  els.banner.hidden = true;
  els.banner.innerHTML = '';
}

function containerFor(view) {
  let section = containers.get(view);
  if (!section) {
    section = document.createElement('section');
    section.className = 'view';
    els.views.appendChild(section);
    view.mount(section);
    containers.set(view, section);
  }
  return section;
}

function welcomeHtml() {
  if (!auth.isConfigured()) {
    return `
      <div class="welcome">
        <img src="icons/icon-192.png" alt="" width="96" height="96">
        <h2>還沒設定 Google 登入</h2>
        <p>請在 <code>webapp/js/config.js</code> 填入 Google Cloud「網頁應用程式」OAuth 用戶端 ID，步驟見 <code>webapp/README.md</code>。</p>
      </div>`;
  }
  return `
    <div class="welcome">
      <img class="welcome-logo" src="icons/logo.svg" alt="Wakeland Co. Ltd" width="1000" height="100">
      <button type="button" class="primary" data-action="login">使用 Google 帳號登入</button>
      <p class="welcome-links"><a href="about.html">關於</a> · <a href="privacy.html">隱私權政策</a></p>
    </div>`;
}

/** 先用手機上存的上一份資料把畫面畫出來；全部分頁都有快取才畫 */
function applyCache(view) {
  const data = {};
  let time = Infinity;
  for (const sheet of view.sheets) {
    const entry = cached(sheet.name);
    if (!entry) return false;
    data[sheet.name] = entry;
    time = Math.min(time, entry.time || 0);
  }
  view.setData(data);
  meta.set(view, { ...(meta.get(view) || {}), time });
  return true;
}

async function refreshView(view, { force = false } = {}) {
  const info = meta.get(view) || {};
  if (!force && info.fetched && Date.now() - info.fetched < STALE_MS) return;
  if (!auth.isConfigured()) {
    if (!info.time) showWelcome(view);
    return;
  }
  if (!auth.getToken()) {
    needLogin();
    return;
  }
  state.loading++;
  updateStamp();
  try {
    const entries = await Promise.all(view.sheets.map((s) => load(s.name, { colors: s.colors })));
    const data = {};
    view.sheets.forEach((s, i) => { data[s.name] = entries[i]; });
    view.setData(data);
    meta.set(view, { time: Date.now(), fetched: Date.now() });
    if (view === currentView()) {
      els.welcome.hidden = true;
      containerFor(view).hidden = false;
      hideBanner();
    }
  } catch (err) {
    if (err instanceof AuthError) needLogin();
    else if (view === currentView()) showBanner(err.message, 'retry');
  } finally {
    state.loading--;
    updateStamp();
  }
}

/** 這個畫面手機上還沒有任何資料：改顯示歡迎／登入畫面 */
function showWelcome(view) {
  containerFor(view).hidden = true;
  els.welcome.innerHTML = welcomeHtml();
  els.welcome.hidden = false;
  hideBanner();
}

function needLogin() {
  if (auth.canTrySilent()) {
    // 之前登入過：安靜地向 Google 再要一次權限（畫面會閃一下）
    auth.signIn({ silent: true });
    return;
  }
  const view = currentView();
  if (!meta.get(view)?.time) showWelcome(view);
  else showBanner('顯示的是上次的資料，登入後才會更新', 'login');
}

function show(tabId, sub) {
  closeSheet();
  state.tab = TABS.some((t) => t.id === tabId) ? tabId : 'board';
  const tab = currentTab();
  if (sub !== undefined) state.sub[tab.id] = sub;
  localStorage.setItem(TAB_KEY, JSON.stringify({ tab: state.tab, sub: state.sub }));

  const view = currentView();
  els.title.textContent = view.title;
  document.title = `${(getLang() === 'id' && translate(view.title)) || view.title}｜Wakeland`;
  renderTabbar();
  renderSegment();
  hideBanner();

  for (const section of containers.values()) section.hidden = true;
  els.welcome.hidden = true;
  const section = containerFor(view);
  section.hidden = false;
  if (!meta.get(view)?.time) applyCache(view);
  window.scrollTo(0, 0);
  updateStamp();
  refreshView(view);
}

// ---------------------------------------------------------------------
// 事件
// ---------------------------------------------------------------------
els.tabbar.addEventListener('click', (event) => {
  const button = event.target.closest('[data-tab]');
  if (!button) return;
  if (button.dataset.tab === state.tab) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  show(button.dataset.tab);
});

els.segment.addEventListener('click', (event) => {
  const button = event.target.closest('[data-sub]');
  if (button) show(state.tab, Number(button.dataset.sub));
});

els.refresh.addEventListener('click', () => refreshView(currentView(), { force: true }));

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'login') auth.signIn();
  else if (action === 'grant-write') auth.signIn({ write: true });
  else if (action === 'retry') refreshView(currentView(), { force: true });
  else if (action === 'logout') {
    auth.signOut();
    Object.keys(localStorage).filter((k) => k.startsWith('wk:')).forEach((k) => localStorage.removeItem(k));
    location.reload();
  }
});

// 解鎖後改了資料（或核對時發現資料已經變了）：重新抓目前這個畫面
window.addEventListener('wk:saved', () => refreshView(currentView(), { force: true }));

// 從背景切回來（例如鎖屏後再打開）時，資料太舊就自動更新
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    updateStamp();
    refreshView(currentView());
  }
});
setInterval(updateStamp, 30 * 1000);

// ---------------------------------------------------------------------
// 啟動
// ---------------------------------------------------------------------
// 搜尋列要黏在標題列正下方，標題列高度會隨瀏海／字體大小變，量實際高度
const topbar = document.querySelector('.topbar');
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--topbar-h', `${topbar.offsetHeight}px`);
}).observe(topbar);

els.refresh.innerHTML = ICONS.refresh;
els.menu.innerHTML = ICONS.menu;
applyFont();
initMenu(els.menu);

const redirect = auth.handleRedirect();
let saved = {};
try { saved = JSON.parse(localStorage.getItem(TAB_KEY)) || {}; } catch (_) { /* 用預設 */ }
state.sub = saved.sub || {};
show(saved.tab || 'board');
startTranslating();   // 印尼文模式：翻整頁，之後畫面有變動也自動翻
if (redirect?.error) {
  showBanner(redirect.error === 'access_denied' ? '登入已取消' : '需要重新登入 Google', 'login');
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* 沒有離線功能也能用 */ });
}
