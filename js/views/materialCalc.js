// 原料計算：「原料計算」分頁。第一欄是原料，後面每一欄是一天（最新的在左邊），
// 格子內容像「一樓　27包+13.5KG\n庫存　4包」。帶「(預測)」的是電腦版自動算出來的
// 預測值，跟電腦版一樣用淺黃底標出來。

import { esc, matches, showSheet } from '../util.js';
import { toTable, readRanges, writeCells, quoteSheet, columnLetter } from '../sheets.js';
import { editorHtml, bindEditor, cleanAmount, expectSame } from '../edit.js';
import { ListView } from './list.js';

const SHEET = '原料計算';
const PREDICTED_MARK = '(預測)';
const HISTORY_DAYS = 60;

// 格子分兩行：「一樓　27包」「庫存　4包」（同電腦版 WorkRecordWindow.split_cell / join_cell）
const FLOOR_LABEL = '一樓';
const STOCK_LABEL = '庫存';
const LABEL_GAP = '\u3000';

function splitCell(text) {
  const floor = [];
  let stock = '';
  for (const line of String(text || '').split('\n')) {
    const stripped = line.trim();
    let label = null;
    let value = stripped;
    for (const candidate of [STOCK_LABEL, FLOOR_LABEL]) {
      if (stripped.startsWith(candidate)) {
        label = candidate;
        value = stripped.slice(candidate.length).replace(/^[：:]+/, '').trim();
        break;
      }
    }
    if (label === STOCK_LABEL) stock = value;
    else if (value) floor.push(value);
  }
  return { floor: floor.join('\n'), stock };
}

function joinCell(floor, stock) {
  return `${FLOOR_LABEL}${LABEL_GAP}${floor}\n${STOCK_LABEL}${LABEL_GAP}${stock}`;
}

const stripPrediction = (text) => String(text || '').split(PREDICTED_MARK).join('');

/** 欄名「12/8」是不是今天 */
function isToday(name, now = new Date()) {
  const m = String(name || '').trim().match(/^(\d{1,2})\/(\d{1,2})$/);
  return Boolean(m) && Number(m[1]) === now.getMonth() + 1 && Number(m[2]) === now.getDate();
}

// 電腦版「原料計算」視窗開著的時候不能改：那邊存檔是整張覆寫，會把這裡改的蓋掉。
// 視窗鎖存在「視窗鎖」分頁：A 欄視窗名稱、B 欄「電腦名稱|最後活動時間|亂數」，
// 超過 5 分鐘沒更新就當作已經關了（同電腦版 windowlock.py）
const LOCK_SHEET = '視窗鎖';
const LOCK_STALE_MS = 300 * 1000;

async function desktopHolder() {
  let rows;
  try {
    [rows] = await readRanges([`${quoteSheet(LOCK_SHEET)}!A:B`]);
  } catch (err) {
    if (/Unable to parse range/i.test(err.message)) return null;   // 沒有這張分頁 = 沒人鎖
    throw err;
  }
  const row = (rows || []).find((r) => String(r[0] || '').trim() === SHEET);
  const parts = String(row?.[1] || '').trim().split('|');
  if (parts.length !== 3 || !parts[2]) return null;
  const m = parts[1].match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const stamp = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return Date.now() - stamp < LOCK_STALE_MS ? parts[0] : null;
}

function cellHtml(text) {
  const predicted = text.includes(PREDICTED_MARK);
  // data-tr-tokens：印尼文模式把「一樓／庫存／包／(預測)」逐詞換掉
  return `<div class="calc-cell${predicted ? ' predicted' : ''}" data-tr-tokens>${esc(text.trim()) || '<span class="muted">—</span>'}</div>`;
}

export class MaterialCalcView extends ListView {
  constructor() {
    super({
      title: '原料計算',
      sheets: [{ name: '原料計算', colors: false }],
      placeholder: '搜尋原料',
    });
  }

  prepare(sheets) {
    const { header, rows } = toTable(sheets[SHEET]);
    this.dates = header.slice(1);
    this.width = header.length;
    this.todayCol = header.findIndex((h, i) => i > 0 && isToday(h));
    this.todayLabel = this.todayCol > 0 ? header[this.todayCol] : '';
    this.rows = rows.map((row) => ({
      rowNumber: row.rowNumber,
      cells: row.cells,
      name: row.cells[0] || '',
      days: row.cells.slice(1),
    })).filter((row) => row.name.trim());
  }

  listHtml() {
    if (!this.rows) return '';
    const hits = this.rows.map((row, index) => ({ row, index }))
      .filter(({ row }) => matches(row.name, this.query));
    if (!hits.length) return this.emptyHtml();
    const latest = this.dates[0] || '';
    return `
      <p class="hint">顯示最新一天（${esc(latest)}），點一下看之前的日子</p>
      <div class="card">${hits.slice(0, this.limit).map(({ row, index }) => {
        const [supplier, ...rest] = row.name.split('\n');
        const title = rest.length ? rest.join(' ') : supplier;
        return `
          <button type="button" class="row row-calc" data-row="${index}">
            <div class="row-main">
              ${rest.length ? `<div class="row-sub" data-notr>${esc(supplier)}</div>` : ''}
              <div class="row-title" data-notr>${esc(title)}</div>
            </div>
            <div class="row-side">${cellHtml(row.days[0] || '')}</div>
          </button>`;
      }).join('')}</div>
      ${this.moreHtml(hits.length)}`;
  }

  openRow(index) {
    const row = this.rows[index];
    if (!row) return;
    const items = this.dates.slice(0, HISTORY_DAYS).map((date, i) => `
      <li><span class="history-date">${esc(date)}</span>${cellHtml(row.days[i] || '')}</li>`).join('');
    const now = new Date();
    const todayText = `${now.getMonth() + 1}/${now.getDate()}`;
    const current = this.todayCol > 0 ? row.cells[this.todayCol] : '';
    const sheet = showSheet(row.name.replace(/\n/g, ' '),
      editorHtml({
        label: `今天（${todayText}）一樓`,
        value: stripPrediction(splitCell(current).floor),
        hint: '只打數字會當成「包」，也可以打 27包+13.5kg。庫存那一行不會動。明天的預測值等電腦版打開原料計算時會重算。',
        blocked: this.todayCol > 0 ? ''
          : `試算表上還沒有今天（${todayText}）這一欄，要先在電腦版打開一次「原料計算」`,
      })
      + `<ul class="history calc-history">${items}</ul>
       <p class="hint">淺黃底 = 電腦版自動算的預測值</p>`);
    bindEditor(sheet, (value) => this.save(row, current, cleanAmount(value, '包')));
  }

  /** 改今天的一樓：電腦版沒開著才改；重讀表頭跟那一列核對，再寫那一格 */
  async save(row, shown, floor) {
    const holder = await desktopHolder();
    if (holder) {
      throw new Error(`電腦版的「原料計算」正開著（${holder}），請等那邊關掉再改，不然會被蓋掉`);
    }
    const last = columnLetter(this.width - 1);
    const [[head = []], [fresh = []]] = await readRanges([
      `${quoteSheet(SHEET)}!A1:${last}1`,
      `${quoteSheet(SHEET)}!A${row.rowNumber}:${last}${row.rowNumber}`,
    ]);
    expectSame(head[this.todayCol], this.todayLabel);   // 欄位沒有被插欄移動過
    expectSame(fresh[0], row.name);
    expectSame(fresh[this.todayCol], shown);
    // 人改過就不是預測值了，「(預測)」拿掉（同電腦版：不拿掉的話下次開窗又被重算蓋回去）
    const { stock } = splitCell(stripPrediction(fresh[this.todayCol]));
    await writeCells(SHEET, [{ row: row.rowNumber, col: this.todayCol, value: joinCell(floor, stock) }]);
  }
}
