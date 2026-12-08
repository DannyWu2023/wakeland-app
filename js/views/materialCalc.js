// 原料計算：「原料計算」分頁。第一欄是原料，後面每一欄是一天（最新的在左邊），
// 格子內容像「一樓　27包+13.5KG\n庫存　4包」。帶「(預測)」的是電腦版自動算出來的
// 預測值，跟電腦版一樣用淺黃底標出來。

import { esc, matches, showSheet } from '../util.js';
import { toTable } from '../sheets.js';
import { ListView } from './list.js';

const PREDICTED_MARK = '(預測)';
const HISTORY_DAYS = 60;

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
    const { header, rows } = toTable(sheets['原料計算']);
    this.dates = header.slice(1);
    this.rows = rows.map((row) => ({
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
    showSheet(row.name.replace(/\n/g, ' '),
      `<ul class="history calc-history">${items}</ul>
       <p class="hint">淺黃底 = 電腦版自動算的預測值</p>`);
  }
}
