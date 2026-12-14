// 離線用：把 App 本身的檔案存在手機上，沒網路也打得開（資料則是 app.js 自己存的上一份）。
// 一律「先上網抓最新的，抓不到才用存著的」，改版後下次打開就是新版，不會卡在舊版。
// Google 的 API／登入請求完全不經過這裡。

const CACHE = 'wakeland-shell-v6';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/auth.js',
  'js/config.js',
  'js/sheets.js',
  'js/util.js',
  'js/i18n.js',
  'js/prefs.js',
  'js/menu.js',
  'js/edit.js',
  'js/production.js',
  'js/views/board.js',
  'js/views/list.js',
  'js/views/materialStorage.js',
  'js/views/materialCalc.js',
  'js/views/productStorage.js',
  'js/views/moldOut.js',
  'js/views/finishRecord.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/logo.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // cache: 'no-cache'：每次都跟伺服器確認一次（沒改過的檔案伺服器只回「沒變」，不會重新下載），
  // 不然瀏覽器會先拿自己快取裡還沒過期的舊檔（GitHub Pages 會讓檔案快取 10 分鐘）。
  // 開頁面的那種請求（navigate）不能帶設定直接重送，所以改用網址重抓。
  const fresh = request.mode === 'navigate'
    ? fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(request, { cache: 'no-cache' });
  event.respondWith(
    fresh
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })
        .then((hit) => hit || caches.match('index.html'))),
  );
});
