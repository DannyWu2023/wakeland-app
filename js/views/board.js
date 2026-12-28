// 主畫面（生產排程）：Production 分頁，只看不改。
//
// 分頁結構（跟電腦版 MainWindow 一樣）：
//   第 1 列：Production | 150c | 180b | ... | 850 | task
//   第 2 列：ing   —— 機台有沒有在跑（TRUE 時電腦版的機台按鈕是綠字）
//   第 3 列：note  —— 機台備註
//   第 4 列起：每台機台的排程項目，一格一個（task 欄是「待安排」，手機版不顯示）
// 項目的底色是電腦版右鍵「變色」的標記。

import { esc } from '../util.js';
import { isLargestFont } from '../prefs.js';
import { isUnlocked } from '../menu.js';
import * as auth from '../auth.js';
import { AuthError, ScopeError } from '../sheets.js';
import { StaleError } from '../edit.js';
import { moveCutLine } from '../production.js';

// 總覽畫面分左右兩列，各自由上往下排：左邊 B廠、右邊 A廠
const LEFT_COLUMN = ['90', '120', '128', '150a', '180a', '180b', '150c'];
const RIGHT_COLUMN = ['250a', '250b', '398', '568', '850'];
const MACHINES = [...LEFT_COLUMN, ...RIGHT_COLUMN];
const STOP_MARKS = ['停機', '暫停'];

// 電腦版 ListWidgetItem 的前綴顏色
const PREFIX_CLASS = { '#': 'it-group', '@': 'it-at', '!': 'it-alert', '~': 'it-tilde', '-': 'it-dash' };

// 機台清單裡的分隔線（電腦版插入的是 28 個「-」）；至少 3 個，避免把單獨一個「-」當成分隔線
const CUT_LINE = /^[-—─–_]{3,}$/;

function isSeparator(text) {
  const t = text.trim();
  return t.length > 0 && /^[-—–_ ]+$/.test(t);
}

function isStop(text) {
  return STOP_MARKS.some((m) => text.includes(m));
}

function isProduct(text) {
  const t = text.trim();
  return Boolean(t) && !PREFIX_CLASS[t[0]] && !isSeparator(t);
}

export function parseProduction(sheet) {
  const values = sheet?.values || [];
  const colors = sheet?.colors || [];
  const header = (values[0] || []).map((h) => String(h).trim().toLowerCase());
  const column = (key) => {
    const c = header.indexOf(key);
    if (c < 0) return null;
    const cell = (r) => String(values[r]?.[c] ?? '');
    const items = [];
    // 「----------------------------」分隔線以下的訂單：平常不顯示，解鎖後才列在機台明細最下面
    const below = [];
    // 這一欄有內容的格子依序（含分隔線），移動分隔線存檔前拿來跟雲端核對
    const cells = [];
    let cut = false;
    for (let r = 3; r < values.length; r++) {
      const text = cell(r);
      if (!text.trim()) continue;
      cells.push(text);
      if (!cut && CUT_LINE.test(text.trim())) {
        cut = true;
        continue;
      }
      // i：不算分隔線的第幾筆，分隔線的位置用「在第幾筆前面」表示
      (cut ? below : items).push({ text, color: colors[r]?.[c] || null, i: items.length + below.length });
    }
    return {
      key, running: cell(1).trim().toUpperCase() === 'TRUE', note: cell(2).trim(), items, below, cells, hasCut: cut,
    };
  };
  const empty = (key) => ({ key, running: false, note: '', items: [], below: [], cells: [], hasCut: false });
  return { machines: MACHINES.map((key) => column(key) || empty(key)) };
}

/** 「#5556@31hr,12/8」→ { qty: '5556', hours: '31hr', date: '12/8' }（日期可能沒有）；看不懂回傳 null */
function parseGroupHeader(text) {
  const m = String(text || '').trim()
    .match(/^#\s*([\d,.]+)\s*@\s*([\d.]+\s*hr)\s*(?:[,，]\s*(.+))?$/i);
  return m ? { qty: m[1], hours: `${m[2].replace(/\s*hr$/i, '').trim()}hr`, date: (m[3] || '').trim() } : null;
}

/** 機台卡片上的摘要：目前在做什麼、第一組的數量／時數、有沒有暫停 */
function summarize(machine) {
  let group = '';
  let stop = '';
  for (const item of machine.items) {
    const t = item.text.trim();
    // 「@暫停,12/14生產」只顯示「12/14生產」（灰色標籤本身就代表暫停）；只寫「@暫停」就照樣顯示「暫停」
    if (isStop(t) && !stop) stop = t.replace(/^@/, '').replace(/^暫停\s*[,，]\s*(?=\S)/, '');
    if (t.startsWith('#') && !group) group = t.slice(1);
    if (isProduct(t)) {
      const lines = t.split('\n');
      const offset = lines[0].trim().startsWith('排產日') ? 1 : 0;
      const qty = lines.find((l) => /^\s*q\s*[:：]/i.test(l));
      return {
        product: lines[offset] || '',
        material: lines[offset + 1] || '',
        qty: qty ? qty.replace(/^\s*q\s*[:：]\s*/i, '') : '',
        group,
        stop,
      };
    }
  }
  return { product: '', material: '', qty: '', group, stop };
}

function label(key) {
  return key.toUpperCase();
}

const QTY_LINE = /^\s*q\s*[:：]\s*(.*)$/i;

/** 分組用的品名：第一行是「排產日…」時，品名在下一行（同電腦版 DropInList._product_key） */
function productKey(text) {
  const lines = text.trim().split('\n').map((l) => l.trim());
  if (lines[0]?.startsWith('排產日')) lines.shift();
  return lines[0] || '';
}

/** 「q: 2500-529+3600」→ 5571，加減都算（同電腦版 _parse_quantity_expr）；沒有數量回傳 null */
function quantityOf(text) {
  for (const line of text.split('\n')) {
    const m = line.match(QTY_LINE);
    if (!m) continue;
    let total = 0;
    for (const n of m[1].matchAll(/[+-]?\d+(?:\.\d+)?/g)) total += Math.trunc(Number(n[0]));
    return total;
  }
  return null;
}

// ---------------------------------------------------------------------
// Mold Info 查表：單重（也用來算用量）、模具位置、箱子／塑膠袋跟產品資料卡連結（「mold_info」欄）
// 用量：數量 × 單重(g) ÷ 25000（一包 25 公斤）
// ---------------------------------------------------------------------
const GRAMS_PER_BAG = 25000;
let moldRows = [];   // [{ name: 產品名稱(小寫), weight: 單重或 null, place: 模具位置或 '', box: 箱子或 '', bag: 袋子或 '', link: 資料卡網址或 '' }]，setData 時建好

/** 「-」「/////」這種是沒填，當成空的 */
function filled(value) {
  const text = String(value ?? '').trim();
  return /^[-/\s]*$/.test(text) ? '' : text;
}

function buildMoldRows(sheet) {
  const values = sheet?.values || [];
  const header = (values[0] || []).map((h) => String(h).trim());
  let nameCol = header.indexOf('產品名稱');
  if (nameCol < 0) nameCol = header.indexOf('mold_name');
  const weightCol = header.indexOf('重量');
  const placeCol = header.indexOf('模具位置');
  const boxCol = header.indexOf('箱子');
  const bagCol = header.indexOf('塑膠袋');
  // 欄名用「包含」比對，同電腦版 ProductInfoCardWindow 的 LINK_COLUMN_KEYWORDS
  const linkCol = header.findIndex((h) => h.toLowerCase().includes('mold_info'));
  if (nameCol < 0) return [];
  const list = [];
  for (const row of values.slice(1)) {
    const name = String(row[nameCol] ?? '').trim();
    if (!name) continue;
    const weight = weightCol < 0 ? NaN : Number(String(row[weightCol] ?? '').replace(/,/g, '').trim());
    const link = linkCol < 0 ? '' : String(row[linkCol] ?? '').trim();
    list.push({
      name: name.toLowerCase(),
      weight: Number.isFinite(weight) && weight > 0 ? weight : null,
      place: filled(row[placeCol]),
      // 「3號箱->」後面沒寫一箱幾個的，箭頭不顯示
      box: filled(row[boxCol]).replace(/\s*->$/, ''),
      bag: filled(row[bagCol]).replace(/\s*->$/, ''),
      // 只接受 http(s) 網址，儲存格裡寫的其他東西不當成連結
      link: /^https?:\/\//i.test(link) ? viewerUrl(link) : '',
    });
  }
  return list;
}

/**
 * 資料卡（OneDrive 上的 Excel）連結改成網頁版的網址：iPhone 上點「1drv.ms/x/…」
 * 會被 Excel App 攔下來、要求登入微軟帳號；改成 onedrive.live.com 而且不帶
 * 「ithint=file,xlsx」的網址，Excel App 不會攔，Safari 直接打開網頁版、不用登入。
 * redeem 是原本連結的 base64（同 1drv.ms 自己轉址時給的）。舊格式的連結照原樣
 */
function viewerUrl(link) {
  const m = link.match(/^https:\/\/1drv\.ms\/x\/c\/([0-9a-f]+)\/([\w-]+)/i);
  if (!m || /[^\x21-\x7e]/.test(link)) return link;
  const redeem = btoa(link).replace(/=+$/, '');
  return `https://onedrive.live.com/:x:/g/personal/${m[1].toUpperCase()}/${m[2]}?redeem=${encodeURIComponent(redeem)}`;
}

/**
 * 品名對應的 Mold Info 值：先找名稱完全相同、而且有這個值的那一列，
 * 找不到再用「品名包含在產品名稱裡」比對（同電腦版用量預測、雙擊開資料卡）
 */
function moldValue(product, field) {
  const key = String(product || '').trim().toLowerCase();
  if (!key || key === '-') return null;
  const rows = moldRows.filter((row) => row[field]);
  const hit = rows.find((row) => row.name === key) || rows.find((row) => row.name.includes(key));
  return hit ? hit[field] : null;
}

function unitWeightOf(product) {
  return moldValue(product, 'weight');
}

/** 品名：Mold Info 有資料卡連結的話做成連結，點了直接開資料卡 */
function productHtml(name, className) {
  const link = moldValue(name, 'link');
  const text = esc(name);
  // data-notr：印尼文模式也不翻產品名稱
  return `<div class="${className}" data-notr>${link
    ? `<a class="card-link" href="${esc(link)}" target="_blank" rel="noopener" data-card>${text}</a>`
    : text}</div>`;
}

/**
 * 「單重: 5g (共2.8包)」那一行：Mold Info 的單重，後面括號是這張訂單的用量。
 * 單重查不到就不顯示；算不出數量就只顯示單重。用量無條件進位到小數點第一位，不低估用料
 */
function weightField(product, qty) {
  const weight = unitWeightOf(product);
  if (weight === null) return ['單重', '', ''];
  const text = String(qty ?? '').replace(/,/g, '').trim();
  const count = Number(text);
  const bags = Math.ceil((count * weight / GRAMS_PER_BAG) * 10) / 10;
  return ['單重', `${weight}g`, 'big keep', text && Number.isFinite(count) ? `共${bags}包` : ''];
}

/** 「位置: 北側地板」那一行：Mold Info 的模具位置，查不到就不顯示 */
function placeField(product) {
  return ['位置', moldValue(product, 'place') || '', 'big'];
}

/**
 * 「袋子: 30*40」「箱子: 3號箱->200pcs」那兩行（Mold Info 的塑膠袋、箱子），沒填就不顯示。
 * 不用 moldValue：這個產品沒填的話，moldValue 會改拿名稱相近的別款，包裝就會是錯的；
 * 所以有完全同名的就只看同名的，完全沒有同名的才用「包含」比對
 */
function packFields(product) {
  const key = String(product || '').trim().toLowerCase();
  const same = moldRows.filter((row) => row.name === key);
  const near = key && key !== '-' && !same.length ? moldRows.find((row) => row.name.includes(key)) : null;
  const rows = near ? [near] : same;
  const pick = (field) => rows.find((row) => row[field])?.[field] || '';
  return [['袋子', pick('bag'), 'big'], ['箱子', pick('box'), 'big']];
}

/** 數量後面加單位：「5556」→「5556pcs」；不是純數字（例如寫了文字）就原樣顯示 */
function pcs(value) {
  const text = String(value ?? '').trim();
  return /^[\d,.]+$/.test(text) ? `${text}pcs` : text;
}

/** 完成日的顏色：就是今天的話綠色粗體，其他灰字。日期寫法是「12/8」（月/日） */
function dueTone(text) {
  const m = String(text || '').match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (!m) return 'muted';
  const today = new Date();
  return Number(m[1]) === today.getMonth() + 1 && Number(m[2]) === today.getDate() ? 'today' : 'muted';
}

/** 「原料／數量／總時間／完成日」那幾行，首頁卡片跟機台明細共用同一個格式 */
function fieldListHtml(fields, extraClass = '') {
  const rows = fields.filter(([, value]) => value);
  if (!rows.length) return '';
  return `<dl class="tile-fields${extraClass ? ` ${extraClass}` : ''}">${rows.map(([k, v, tone, raw]) =>
    `<div${tone ? ` class="${tone}"` : ''}><dt>${esc(k)}:</dt><dd${k === '原料' ? ' data-notr' : ''}>${esc(v)}${raw ? ` <span class="raw">(${esc(raw)})</span>` : ''}</dd></div>`).join('')}</dl>`;
}

/** 把一則訂單拆開：排產日、品名、原料、數量（原式與加總）、其餘的 remark 行 */
function parseOrder(text) {
  const lines = text.trim().split('\n');
  const schedule = lines[0].trim().startsWith('排產日') ? [lines.shift()] : [];
  const name = lines.shift() || '';
  const material = lines.shift() || '';
  let qtyRaw = '';
  const remarks = [];
  for (const line of lines) {
    const m = line.match(QTY_LINE);
    if (m && !qtyRaw) qtyRaw = m[1].trim();
    else if (line.trim()) remarks.push(line);
  }
  const qty = qtyRaw ? quantityOf(`q: ${qtyRaw}`) : null;
  return { schedule, name, material, qtyRaw, qty, remarks };
}

/** 數量欄：顯示加總；原本是「2500-544+3600」這種算式的話，原式放在後面括號裡 */
function qtyField(order) {
  if (order.qty === null) return ['數量', pcs(order.qtyRaw), 'big', ''];
  const total = String(order.qty);
  return ['數量', pcs(total), 'big', /[+-]/.test(order.qtyRaw) ? order.qtyRaw : ''];
}

/** remark（~交期~ 灰字、其他備註紅字）與排產日（綠字），跟電腦版的顏色一樣 */
function remarksHtml(order) {
  return order.remarks.map((line) => (/^~.*~$/.test(line.trim())
    ? `<div class="it-due">${esc(line)}</div>`
    : `<div class="it-note">${esc(line)}</div>`)).join('');
}

function scheduleHtml(order) {
  return order.schedule.map((line) => `<div class="it-schedule">${esc(line)}</div>`).join('');
}

/** 單筆訂單卡片：格式跟首頁一樣（品名 + 原料／數量／總時間／完成日），remark 留著 */
function orderCardHtml(item, header) {
  const order = parseOrder(item.text);
  const style = item.color ? ` style="background:${esc(item.color)}"` : '';
  return `
    <li class="it it-order"${style}>
      ${scheduleHtml(order)}
      ${productHtml(order.name, 'it-name')}
      ${fieldListHtml([
        ['原料', order.material, 'big'],
        qtyField(order),
        placeField(order.name),
        weightField(order.name, order.qty),
        ...packFields(order.name),
        ['總時間', header?.hours, 'muted'],
        ['完成日', header?.date, dueTone(header?.date)],
      ], 'lg')}
      ${remarksHtml(order)}
    </li>`;
}

/** 一個排程項目 → HTML（配色跟電腦版主畫面一樣） */
function itemHtml(item) {
  const text = item.text;
  const style = item.color ? ` style="background:${esc(item.color)}"` : '';
  if (isSeparator(text)) return '<li class="it-sep" aria-hidden="true"></li>';
  const prefix = PREFIX_CLASS[text.trim()[0]];
  if (prefix) return `<li class="it ${prefix}"${style}>${esc(text.trim())}</li>`;
  const lines = text.trim().split('\n');
  // 第一行是「排產日…」的話用綠字，品名、材質各往下挪一行
  const offset = lines[0].trim().startsWith('排產日') ? 1 : 0;
  const body = lines.map((line, i) => {
    if (i < offset) return `<div class="it-schedule">${esc(line)}</div>`;
    if (i === offset) return productHtml(line, 'it-name');
    if (i === offset + 1) return `<div class="it-material">${esc(line)}</div>`;
    if (QTY_LINE.test(line)) return `<div class="it-qty">${esc(line)}</div>`;
    if (/^~.*~$/.test(line.trim())) return `<div class="it-due">${esc(line)}</div>`;
    return `<div class="it-note">${esc(line)}</div>`;
  }).join('');
  return `<li class="it it-order"${style}>${body}</li>`;
}

/**
 * 把排程切成一段一段：連續、品名相同的訂單（2 筆以上）合成一組，其餘各自一段。
 * 跟電腦版一樣，碰到「#」彙總、品名不同就斷開；中間夾的分隔線／「!」「-」等標註
 * 不會切斷這一組（標註跟著收進組裡）
 */
function groupItems(items) {
  const blocks = [];
  let i = 0;
  while (i < items.length) {
    const text = items[i].text;
    if (!isProduct(text)) {
      blocks.push({ item: items[i], index: i });
      i++;
      continue;
    }
    const key = productKey(text);
    const members = [];
    let j = i;
    let lastOrder = i;
    while (j < items.length) {
      const t = items[j].text.trim();
      if (t.startsWith('#')) break;
      if (isProduct(t)) {
        if (productKey(t) !== key) break;
        lastOrder = j;
      }
      j++;
    }
    // 尾巴的標註不屬於這一組（例如組後面那條分隔線），留給下一段
    for (let k = i; k <= lastOrder; k++) members.push(items[k]);
    const orders = members.filter((m) => isProduct(m.text));
    if (orders.length >= 2) {
      blocks.push({ group: true, key, members, orders, index: i });
    } else {
      members.forEach((m, n) => blocks.push({ item: m, index: i + n }));
    }
    i = lastOrder + 1;
  }
  return blocks;
}

function groupHtml(block, machineKey, open, header) {
  const orders = block.orders.map((o) => parseOrder(o.text));
  const quantities = orders.map((o) => o.qty);
  const sum = quantities.every((q) => q === null)
    ? '' : String(quantities.reduce((total, q) => total + (q || 0), 0));
  const marked = block.members.some((m) => m.color);
  const id = `${machineKey}|${block.index}|${block.key}`;
  // 展開後每一筆只列自己的數量跟 remark（品名、原料、單重跟上面一樣，不重複）
  const members = block.members.map((item) => {
    if (!isProduct(item.text)) return itemHtml(item);
    const order = parseOrder(item.text);
    const style = item.color ? ` style="background:${esc(item.color)}"` : '';
    return `
      <li class="it it-order"${style}>
        ${scheduleHtml(order)}
        ${fieldListHtml([qtyField(order)], 'lg')}
        ${remarksHtml(order)}
      </li>`;
  }).join('');
  return `
    <li class="it-fold${marked ? ' has-mark' : ''}">
      <details data-fold="${esc(id)}"${open ? ' open' : ''}>
        <summary>
          <div class="fold-main">
            ${productHtml(block.key, 'it-name')}
            ${fieldListHtml([
              ['原料', orders[0].material, 'big'],
              ['數量', pcs(header?.qty || sum), 'big'],
              placeField(block.key),
              weightField(block.key, header?.qty || sum),
              ...packFields(block.key),
              ['總時間', header?.hours, 'muted'],
              ['完成日', header?.date, dueTone(header?.date)],
            ], 'lg')}
            <div class="fold-meta">${orders.length} 張訂單</div>
          </div>
          <span class="fold-caret" aria-hidden="true"></span>
        </summary>
        <ul class="items fold-items">${members}</ul>
      </details>
    </li>`;
}

export class BoardView {
  constructor() {
    this.title = '生產排程';
    // Mold Info 用來查單重、用量、位置、箱子／袋子跟產品資料卡連結
    this.sheets = [{ name: 'Production', colors: true }, { name: 'Mold Info', colors: false }];
    this.selected = null;   // 正在看哪一台機台（null = 總覽）
    this.openFolds = new Set();   // 使用者展開了哪幾組（重新整理資料後維持展開）
  }

  mount(root) {
    root.innerHTML = '<div class="board"></div>';
    this.el = root.querySelector('.board');
    this.el.addEventListener('click', (event) => {
      // 解鎖後移動分隔線：▲▼、儲存、取消
      const step = event.target.closest('[data-cut-step]');
      if (step) {
        this.stepCut(Number(step.dataset.cutStep));
        return;
      }
      if (event.target.closest('[data-cut-save]')) {
        this.saveCut();
        return;
      }
      if (event.target.closest('[data-cut-cancel]')) {
        this.cutDraft = null;
        this.render();
        return;
      }
      // 品名 → 開產品資料卡（新分頁），不要同時開機台明細或展開／收合那一組
      const card = event.target.closest('[data-card]');
      if (card) {
        event.preventDefault();
        window.open(card.href, '_blank', 'noopener');
        return;
      }
      const tile = event.target.closest('[data-machine]');
      if (tile) {
        this.selected = tile.dataset.machine;
        this.render();
        window.scrollTo(0, 0);
        return;
      }
      if (event.target.closest('[data-back]')) {
        this.selected = null;
        this.render();
      }
    });
    // 按住分隔線（▲▼ 以外的地方）拖動
    this.el.addEventListener('pointerdown', (event) => {
      const bar = event.target.closest('[data-cut]');
      if (!bar || event.target.closest('button')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      this.dragCut(bar, event);
    });
    // 格子是 role="button" 的 div，鍵盤 Enter／空白鍵也要能點
    this.el.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (!event.target.matches?.('[data-machine]')) return;
      event.preventDefault();
      event.target.click();
    });
    // 機台明細：左右滑換到上一台／下一台（順序同總覽：B廠由上往下，再接 A廠）
    let touch = null;
    this.el.addEventListener('touchstart', (event) => {
      if (!this.selected || event.touches.length !== 1) { touch = null; return; }
      // 拖分隔線的時候不要當成左右滑換機台
      if (event.target.closest?.('[data-cut]')) { touch = null; return; }
      const t = event.touches[0];
      // 從螢幕最左右邊緣開始的滑動是 Safari 的「上一頁／下一頁」手勢，不要搶
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) { touch = null; return; }
      touch = { x: t.clientX, y: t.clientY, time: Date.now() };
    }, { passive: true });
    this.el.addEventListener('touchend', (event) => {
      if (!touch || !this.selected) return;
      const t = event.changedTouches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      const quick = Date.now() - touch.time < 800;
      touch = null;
      // 夠長、明顯是橫向（不是上下捲動時手指歪掉）才換機台
      if (quick && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        this.step(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
    // 電腦上用鍵盤左右鍵也可以換
    document.addEventListener('keydown', (event) => {
      // 切到別的分頁時（生產排程藏起來了）不要動
      if (!this.selected || !this.el.offsetParent) return;
      if (event.target.closest?.('input, textarea, select')) return;
      if (event.key === 'ArrowRight') this.step(1);
      else if (event.key === 'ArrowLeft') this.step(-1);
    });
    // 字體大小改了：首頁要換單欄／雙欄
    window.addEventListener('wk:font', () => this.render());
    // 解鎖／上鎖：機台明細要多出／收起分隔線以下的訂單
    window.addEventListener('wk:lock', () => this.render());
    // <details> 的 toggle 事件不會往上傳，要用 capture 才收得到
    this.el.addEventListener('toggle', (event) => {
      const fold = event.target.closest?.('[data-fold]');
      if (!fold) return;
      if (fold.open) this.openFolds.add(fold.dataset.fold);
      else this.openFolds.delete(fold.dataset.fold);
    }, true);
  }

  setData(sheets) {
    moldRows = buildMoldRows(sheets['Mold Info']);
    this.data = parseProduction(sheets.Production);
    // 還沒存的分隔線移動：這台機台的內容沒變才留著；剛存好的那一次，新資料到了就換成雲端的
    const draft = this.cutDraft;
    if (draft) {
      const machine = this.data.machines.find((m) => m.key === draft.key);
      if (draft.saved || !machine || machine.cells.join('\u0001') !== draft.sig) this.cutDraft = null;
    }
    this.render();
  }

  /** 總覽上看得到的機台，依總覽順序（B廠由上往下，再接 A廠） */
  machineOrder() {
    return MACHINES.map((key) => this.data.machines.find((m) => m.key === key)).filter(Boolean);
  }

  /** 機台明細換到下一台（dir = 1）或上一台（dir = -1），到頭就接回另一端 */
  step(dir) {
    const order = this.machineOrder();
    const i = order.findIndex((m) => m.key === this.selected);
    if (i < 0 || order.length < 2) return;
    this.selected = order[(i + dir + order.length) % order.length].key;
    this.render();
    window.scrollTo(0, 0);
    // 往哪邊滑，新的那台就從哪邊進來
    this.el.classList.remove('slide-next', 'slide-prev');
    void this.el.offsetWidth;
    this.el.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
  }

  render() {
    if (!this.data) return;
    // 換到別台機台（或回總覽）、上鎖了：還沒存的分隔線移動就不要了
    if (this.cutDraft && (this.cutDraft.key !== this.selected || !isUnlocked())) this.cutDraft = null;
    if (this.cutNotice && this.cutNotice.key !== this.selected) this.cutNotice = null;
    if (this.selected) {
      const machine = this.data.machines.find((m) => m.key === this.selected);
      if (machine) {
        this.el.innerHTML = this.detailHtml(machine);
        return;
      }
      this.selected = null;
    }
    this.el.innerHTML = this.overviewHtml();
  }

  overviewHtml() {
    const tile = (m, place) => {
      const s = summarize(m);
      let status = '';
      // 暫停／停機用灰色（模具「未回廠」的紅色標籤不受影響）
      if (s.stop) status = `<span class="badge badge-pause">${esc(s.stop)}</span>`;
      else if (m.running) status = '<span class="badge badge-run">生產中</span>';
      // 數量／總時間／完成日取自這一組上方的「#數量@時數hr,日期」彙總；
      // 沒有彙總的話，數量改用第一筆訂單的 q（加減算出來）
      const header = parseGroupHeader(s.group ? `#${s.group}` : '');
      let qty = header?.qty || '';
      if (!qty && s.qty) {
        const sum = quantityOf(`q: ${s.qty}`);
        qty = sum === null ? s.qty : String(sum);
      }
      // 原料、數量、總時間黑字；完成日綠字（同電腦版「#」彙總那一行的綠）
      const body = s.product
        ? `${productHtml(s.product, 'tile-product')}
           ${fieldListHtml([
             ['原料', s.material, 'big clip'],
             ['數量', pcs(qty), 'big'],
             placeField(s.product),
             weightField(s.product, qty),
             ['總時間', header?.hours, 'muted'],
             ['完成日', header?.date, dueTone(header?.date)],
           ])}`
        : '<div class="tile-empty">沒有排程</div>';
      return `
        <div class="tile${s.stop ? ' paused' : ''}" role="button" tabindex="0" data-machine="${esc(m.key)}" style="${place}">
          <div class="tile-head"><span class="tile-name">${esc(label(m.key))}</span>${status}</div>
          ${body}
          ${m.note ? `<div class="tile-note">${esc(m.note)}</div>` : ''}
        </div>`;
    };
    // 兩廠排在同一個格線裡（第 1 列是廠名，第 2 列起一台一格），
    // 每一列一樣高，所以沒有排程的機台格子也跟旁邊的一樣大。
    // 字體選「最大」時改成單欄：B廠整排在上、A廠接在下面
    // （順序 90、120、128、150A、180A、180B、150C、250A、250B、398、568、850）
    const single = isLargestFont();
    const machinesOf = (keys) => keys.map((key) => this.data.machines.find((m) => m.key === key)).filter(Boolean);
    const left = machinesOf(LEFT_COLUMN);
    const right = machinesOf(RIGHT_COLUMN);
    const aHeadRow = single ? left.length + 2 : 1;
    const column = (list, col, firstRow) => list
      .map((m, i) => tile(m, `grid-column:${col};grid-row:${firstRow + i}`)).join('');
    return `
      <div class="tiles${single ? ' single' : ''}">
        <section class="tile-col" aria-labelledby="plant-b">
          <h3 class="plant-head" id="plant-b" style="grid-column:1;grid-row:1">B廠</h3>${column(left, 1, 2)}
        </section>
        <section class="tile-col" aria-labelledby="plant-a">
          <h3 class="plant-head" id="plant-a" style="grid-column:${single ? 1 : 2};grid-row:${aHeadRow}">A廠</h3>${column(right, single ? 1 : 2, aHeadRow + 1)}
        </section>
      </div>`;
  }

  detailHtml(machine) {
    // 「@」項目（例如「@暫停,12/14生產」）不列在下面，改顯示在機台名稱旁邊（同首頁灰色標籤）
    const stop = summarize(machine).stop;
    let head = '<span class="badge">未運轉</span>';
    if (stop) head = `<span class="badge badge-pause">${esc(stop)}</span>`;
    else if (machine.running) head = '<span class="badge badge-run">生產中</span>';
    const note = machine.note ? `<div class="machine-note">${esc(machine.note)}</div>` : '';
    let items;
    if (isUnlocked()) {
      items = this.cutEditHtml(machine);
    } else {
      const shown = machine.items.filter((item) => !item.text.trim().startsWith('@'));
      items = shown.length
        ? `<ul class="items">${this.blocksHtml(shown, machine.key)}</ul>`
        : '<p class="empty">沒有排程</p>';
    }
    // 右上角顯示第幾台／共幾台，提示可以左右滑
    const order = this.machineOrder();
    const pos = order.findIndex((m) => m.key === machine.key);
    const counter = pos >= 0 ? `<span class="detail-pos">${pos + 1} / ${order.length}</span>` : '';
    return `
      <div class="detail-head">
        <button class="back" type="button" data-back>‹ 全部機台</button>
        <h2>${esc(label(machine.key))}</h2>${head}${counter}
      </div>
      ${note}${items}`;
  }

  /** 這台機台現在的分隔線位置（在第幾筆前面）；有還沒存（或剛存好）的移動就用那個 */
  cutPosition(machine) {
    if (this.cutDraft?.key === machine.key) return this.cutDraft.position;
    return machine.hasCut ? machine.items.length : machine.items.length + machine.below.length;
  }

  /**
   * 解鎖後的機台明細：全部訂單列在一起，中間一條可以拖動的分隔線（線以下的訂單變淡）。
   * 移動之後下面出現「儲存／取消」，存檔見 production.js
   */
  cutEditHtml(machine) {
    const all = [...machine.items, ...machine.below];
    const original = machine.hasCut ? machine.items.length : all.length;
    const position = this.cutPosition(machine);
    const above = all.slice(0, position).filter((item) => !item.text.trim().startsWith('@'));
    const under = all.slice(position);
    const bar = `
      <li class="cut-bar" data-cut>
        <button type="button" class="cut-step" data-cut-step="-1" aria-label="分隔線往上移">▲</button>
        <span class="cut-label"><span class="cut-grip" aria-hidden="true">⠿</span><span>分隔線</span></span>
        <span class="cut-hint">按住上下拖動</span>
        <button type="button" class="cut-step" data-cut-step="1" aria-label="分隔線往下移">▼</button>
      </li>`;
    const list = `
      <ul class="items cut-edit" data-cut-list data-count="${all.length}">
        ${this.blocksHtml(above, machine.key, true)}${bar}${this.blocksHtml(under, `${machine.key}~below`, true)}
      </ul>`;
    let actions = '';
    const notice = this.cutNotice?.key === machine.key ? this.cutNotice : null;
    if (position === original && notice) {
      actions = `<div class="cut-actions done"><p class="edit-msg${notice.error ? ' error' : ''}">${esc(notice.text)}</p></div>`;
    } else if (position !== original) {
      actions = auth.canWrite()
        ? `<div class="cut-actions" data-cut-actions>
             <p class="cut-title">分隔線移動了，還沒儲存</p>
             <div class="cut-buttons">
               <button type="button" class="menu-btn" data-cut-cancel>取消</button>
               <button type="button" class="cut-save" data-cut-save>儲存</button>
             </div>
             <p class="edit-msg" hidden></p>
           </div>`
        : `<div class="cut-actions" data-cut-actions>
             <p class="edit-note">要儲存，還要讓這支手機取得 Google 試算表的編輯權限（只要授權一次）。</p>
             <div class="cut-buttons">
               <button type="button" class="menu-btn" data-cut-cancel>取消</button>
               <button type="button" class="cut-save" data-action="grant-write">授權編輯</button>
             </div>
           </div>`;
    }
    return `${list}${actions}`;
  }

  /** 分隔線在畫面上停在哪一格 → 「在第幾筆前面」 */
  static positionAt(list, bar, next = bar.nextElementSibling) {
    return next ? Number(next.dataset.at) : Number(list.dataset.count);
  }

  setCutDraft(position) {
    const machine = this.data.machines.find((m) => m.key === this.selected);
    if (!machine || !Number.isFinite(position)) return;
    this.cutDraft = { key: machine.key, position, sig: machine.cells.join('\u0001') };
    this.cutNotice = null;
    this.render();
  }

  /** ▲▼：分隔線往上／往下移一格 */
  stepCut(dir) {
    const bar = this.el.querySelector('[data-cut]');
    const list = bar?.parentElement;
    if (!list) return;
    if (dir < 0) {
      const prev = bar.previousElementSibling;
      if (prev) this.setCutDraft(BoardView.positionAt(list, bar, prev));
    } else {
      const next = bar.nextElementSibling;
      if (next) this.setCutDraft(BoardView.positionAt(list, bar, next.nextElementSibling));
    }
  }

  /** 按住分隔線拖動：線跟著手指走，放開的地方用橘線標出來；放開才真的移過去 */
  dragCut(bar, event) {
    const list = bar.parentElement;
    const others = [...list.children].filter((li) => li !== bar);
    const startY = event.clientY + window.scrollY;
    let y = event.clientY;
    let target;   // 放開的話會插在哪一格前面（undefined = 最後面）
    let frame = 0;
    try { bar.setPointerCapture(event.pointerId); } catch (_) { /* 舊瀏覽器沒有也沒關係 */ }
    bar.classList.add('dragging');
    document.body.classList.add('cut-dragging');

    const mark = () => {
      bar.style.transform = `translateY(${y + window.scrollY - startY}px)`;
      const hit = others.find((li) => {
        const r = li.getBoundingClientRect();
        return y < r.top + r.height / 2;
      });
      if (hit === target) return;
      list.querySelector('.cut-drop')?.classList.remove('cut-drop');
      list.classList.toggle('cut-drop-end', !hit);
      hit?.classList.add('cut-drop');
      target = hit;
    };
    // 拖到畫面上下緣就自動捲動（底下有分頁列跟儲存列，留多一點）
    const tick = () => {
      const top = 90;
      const bottom = window.innerHeight - 170;
      let dy = 0;
      if (y < top) dy = -Math.ceil((top - y) / 5);
      else if (y > bottom) dy = Math.ceil((y - bottom) / 5);
      if (dy) {
        window.scrollBy(0, dy);
        mark();
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (e) => {
      y = e.clientY;
      mark();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', end);
      bar.removeEventListener('pointercancel', end);
      document.body.classList.remove('cut-dragging');
      list.classList.remove('cut-drop-end');
      list.querySelector('.cut-drop')?.classList.remove('cut-drop');
      bar.classList.remove('dragging');
      bar.style.transform = '';
      this.setCutDraft(BoardView.positionAt(list, bar, target || null));
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    mark();
    frame = requestAnimationFrame(tick);
  }

  /** 分隔線底下的提示（已儲存／被別人改過），幾秒後自己消失 */
  showCutNotice(key, text, error = false, ms = 3000) {
    const notice = { key, text, error };
    this.cutNotice = notice;
    this.render();
    setTimeout(() => {
      if (this.cutNotice !== notice) return;
      this.cutNotice = null;
      this.render();
    }, ms);
  }

  async saveCut() {
    const draft = this.cutDraft;
    const machine = this.data.machines.find((m) => m.key === draft?.key);
    const box = this.el.querySelector('[data-cut-actions]');
    if (!machine || !box) return;
    const msg = box.querySelector('.edit-msg');
    const say = (text, error = true) => {
      msg.textContent = text;
      msg.classList.toggle('error', error);
      msg.hidden = !text;
    };
    if (!isUnlocked()) {
      say('已經上鎖，請從右上角選單重新解鎖');
      return;
    }
    box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    say('儲存中…', false);
    try {
      await moveCutLine({
        key: machine.key,
        expected: machine.cells,
        position: draft.position,
        isCut: (text) => CUT_LINE.test(text),
      });
      // 先停在新位置，重新抓回來的資料到了再換成雲端的內容；「已儲存」顯示幾秒
      this.cutDraft = { ...draft, saved: true };
      this.showCutNotice(machine.key, '分隔線位置已儲存');
      window.dispatchEvent(new CustomEvent('wk:saved'));
    } catch (err) {
      box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      if (err instanceof ScopeError) say('這支手機還沒授權編輯，請按右上角選單裡的「授權編輯」');
      else if (err instanceof AuthError) say('登入已過期，請重新登入後再存一次');
      else {
        say(err.message || String(err));
        if (err instanceof StaleError) {
          // 重新抓資料會重畫畫面，訊息改放在固定的提示框裡，才不會一閃就不見
          this.cutDraft = null;
          this.showCutNotice(machine.key, err.message, true, 8000);
          window.dispatchEvent(new CustomEvent('wk:saved'));
        }
      }
    }
  }

  /**
   * 機台明細的清單內容。
   * 「#數量@時數hr,日期」那一行不單獨顯示，拆成數量／總時間／完成日放進它下面那一筆訂單；
   * 連續、品名相同的訂單預設摺疊成一組（同電腦版），點一下展開
   */
  blocksHtml(list, foldKey, withPos = false) {
    let header = null;
    let headerAt = null;   // 「#」那一行自己的位置：分隔線放在這張卡片前面時，要放在「#」前面
    // 移動分隔線用：每一格標上「這一格從第幾筆開始」
    const at = (html, first) => {
      const start = headerAt ?? first.i;
      headerAt = null;
      return withPos ? html.replace(/^\s*<li/, `<li data-at="${start}"`) : html;
    };
    // 訂單卡片用掉「#」的數量／時數之後才清掉（中間夾的標註不會清，同原本）
    const used = (html) => {
      header = null;
      return html;
    };
    return groupItems(list).map((block) => {
      if (block.group) {
        return used(at(groupHtml(block, foldKey,
          this.openFolds.has(`${foldKey}|${block.index}|${block.key}`), header), block.members[0]));
      }
      const text = block.item.text.trim();
      if (text.startsWith('#')) {
        // 連續兩行「#」的話，前一行照樣不顯示（同原本）
        header = parseGroupHeader(text);
        headerAt ??= block.item.i;
        return '';
      }
      if (isProduct(text)) return used(at(orderCardHtml(block.item, header), block.item));
      return at(itemHtml(block.item), block.item);
    }).join('');
  }
}
