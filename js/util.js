// 各畫面共用的小工具

export function esc(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 搜尋：不分大小寫、全形半形視為相同，用空白隔開的每個字都要符合 */
export function normalize(text) {
  return String(text ?? '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/　/g, ' ')
    .toLowerCase();
}

export function matches(haystack, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = normalize(haystack);
  return words.every((w) => text.includes(w));
}

// ---------------------------------------------------------------------
// 標記底色：跟電腦版 colorutil.py 同一套（基準色以 15% 疊在白底上）
// ---------------------------------------------------------------------
function tint(hex, alpha = 0.15) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return '#' + rgb.map((v) => Math.round(255 * (1 - alpha) + v * alpha)
    .toString(16).padStart(2, '0')).join('');
}

export const MARK = {
  yellow: '#fff59d',
  green: tint('#2e7d32'),
  orange: tint('#ef6c00'),
  red: tint('#b22222'),
};

const LEGACY = {
  '#fef6e0': MARK.yellow,
  '#a5d6a7': MARK.green,
  '#ffcc80': MARK.orange,
  '#ef9a9a': MARK.red,
  '#fbc02d': MARK.yellow,
  '#2e7d32': MARK.green,
  '#ef6c00': MARK.orange,
  '#b22222': MARK.red,
};

/** 「標記顏色」欄存的色碼 → 畫面上要用的底色（舊的濃色換成現在的淡色） */
export function markColor(hex) {
  const key = String(hex || '').trim().toLowerCase();
  if (!key) return '';
  return LEGACY[key] || (/^#[0-9a-f]{6}$/.test(key) ? key : '');
}

// ---------------------------------------------------------------------
// 日期
// ---------------------------------------------------------------------
const WEEKDAYS = '日一二三四五六';

/** 認得「2026-12-04」「2026/12/4」「2026 12/04」這幾種寫法；看不懂回傳 null */
export function parseDate(text) {
  const m = String(text || '').match(/(\d{4})\D{1,3}(\d{1,2})\D{1,3}(\d{1,2})/);
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDay(date) {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${mm}/${dd}（${WEEKDAYS[date.getDay()]}）`;
}

export function timeAgo(ms) {
  if (!ms) return '';
  const diff = Math.max(0, Date.now() - ms);
  const min = Math.round(diff / 60000);
  if (min < 1) return '剛剛更新';
  if (min < 60) return `${min} 分鐘前更新`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} 小時前更新`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} 更新`;
}

// ---------------------------------------------------------------------
// 底部彈出的詳細資料面板
// ---------------------------------------------------------------------
export function showSheet(title, bodyHtml) {
  closeSheet();
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head">
        <h2 data-notr>${esc(title)}</h2>
        <button class="sheet-close" type="button" aria-label="關閉">完成</button>
      </div>
      <div class="sheet-body">${bodyHtml}</div>
    </div>`;
  wrap.addEventListener('click', (event) => {
    if (event.target === wrap || event.target.closest('.sheet-close')) closeSheet();
  });
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  return wrap.querySelector('.sheet');
}

export function closeSheet() {
  document.querySelectorAll('.sheet-backdrop').forEach((node) => node.remove());
}

/** 「紀錄」欄（一行一筆，新的在前）轉成清單 HTML */
export function historyHtml(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '<p class="muted">沒有歷史紀錄</p>';
  return `<ul class="history">${lines.map((line) => {
    const m = line.match(/^(\d{4}\D\d{1,2}\D\d{1,2})\s+(.*)$/);
    return m
      ? `<li><span class="history-date">${esc(m[1])}</span><span>${esc(m[2])}</span></li>`
      : `<li><span>${esc(line)}</span></li>`;
  }).join('')}</ul>`;
}

/** 這幾欄的內容是原料名稱，印尼文模式不翻 */
const NAME_LABELS = ['原料', '材質'];

/** 詳細資料面板裡的「欄名：內容」清單 */
export function fieldsHtml(pairs) {
  const rows = pairs.filter(([, value]) => String(value ?? '').trim() !== '');
  if (!rows.length) return '';
  return `<dl class="fields">${rows.map(([label, value]) =>
    `<dt>${esc(label)}</dt><dd${NAME_LABELS.includes(label) ? ' data-notr' : ''}>${esc(value)}</dd>`).join('')}</dl>`;
}
