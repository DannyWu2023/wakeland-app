// 產品庫存：「產品庫存」分頁（位置｜產品名稱｜備註｜原料｜庫存量｜更新日期｜…｜紀錄）。
// 列的底色是電腦版的標記顏色。

import { esc, matches, showSheet, historyHtml, fieldsHtml } from '../util.js';
import { toTable, findColumn, readRanges, writeCells, quoteSheet, columnLetter } from '../sheets.js';
import { editorHtml, bindEditor, todayStamp, pushHistory, cleanAmount, expectSame } from '../edit.js';
import { ListView } from './list.js';

export class ProductStorageView extends ListView {
  constructor() {
    super({
      title: '產品庫存',
      sheets: [{ name: '產品庫存', colors: true }],
      placeholder: '搜尋產品、位置、原料',
    });
  }

  prepare(sheets) {
    const { header, rows } = toTable(sheets['產品庫存']);
    const col = {
      place: findColumn(header, '位置'),
      name: findColumn(header, '產品名稱', '品名', '產品'),
      note: findColumn(header, '備註'),
      material: findColumn(header, '原料', '材質'),
      stock: findColumn(header, '庫存量', '庫存', '數量'),
      date: findColumn(header, '更新日期', '更新'),
      history: header.indexOf('紀錄'),
    };
    // 找庫存量時跳過更新日期那一欄（同電腦版：「更新日期-數量」這種欄名會誤中）
    if (col.stock === col.date) {
      col.stock = header.findIndex((h, i) => i !== col.date && /庫存量|庫存|數量/.test(h));
    }
    this.col = col;
    this.width = header.length;
    const get = (row, c) => (c >= 0 ? row.cells[c] : '');
    this.rows = rows.map((row) => ({
      rowNumber: row.rowNumber,
      place: get(row, col.place),
      name: get(row, col.name),
      note: get(row, col.note),
      material: get(row, col.material),
      stock: get(row, col.stock),
      date: get(row, col.date),
      history: get(row, col.history),
      color: [col.name, col.stock, col.place].map((c) => row.colors[c]).find(Boolean) || '',
    })).filter((row) => row.name.trim());
  }

  listHtml() {
    if (!this.rows) return '';
    const hits = this.rows.map((row, index) => ({ row, index }))
      .filter(({ row }) => matches(`${row.name} ${row.place} ${row.material} ${row.note}`, this.query));
    if (!hits.length) return this.emptyHtml();
    return `
      <div class="card">${hits.slice(0, this.limit).map(({ row, index }) => {
        const style = row.color ? ` style="background:${esc(row.color)}"` : '';
        // 第一行品名、第二行原料、有位置的話放第三行，備註在最後
        return `
          <button type="button" class="row" data-row="${index}"${style}>
            <div class="row-main">
              <div class="row-title" data-notr>${esc(row.name)}</div>
              ${row.material ? `<div class="row-sub" data-notr>${esc(row.material)}</div>` : ''}
              ${row.place.trim() ? `<div class="row-sub">📍 ${esc(row.place)}</div>` : ''}
              ${row.note ? `<div class="row-sub">${esc(row.note)}</div>` : ''}
            </div>
            <div class="row-side">
              <div class="row-qty">${esc(row.stock)}</div>
              <div class="row-date">${esc(row.date)}</div>
            </div>
          </button>`;
      }).join('')}</div>
      ${this.moreHtml(hits.length)}`;
  }

  openRow(index) {
    const row = this.rows[index];
    if (!row) return;
    const editable = this.col.stock >= 0 && this.col.name >= 0 && this.col.date >= 0;
    const sheet = showSheet(row.name, editorHtml({
      label: '庫存量',
      value: row.stock,
      hint: '更新日期會自動改成今天，改之前的數量會記進庫存紀錄。',
      blocked: editable ? '' : '找不到「庫存量」或「更新日期」欄，不能修改',
    }) + fieldsHtml([
      ['庫存量', row.stock], ['位置', row.place], ['原料', row.material],
      ['備註', row.note], ['更新日期', row.date],
    ]) + '<h3 class="sheet-sub">庫存紀錄</h3>' + historyHtml(row.history));
    bindEditor(sheet, (value) => this.save(row, cleanAmount(value)));
  }

  /** 改庫存量：先重讀那一列核對，再寫庫存量、更新日期（今天）、紀錄 */
  async save(row, stock) {
    const { col } = this;
    const last = columnLetter(Math.max(this.width, col.history + 1) - 1);
    const [[fresh = []]] = await readRanges([
      `${quoteSheet('產品庫存')}!A${row.rowNumber}:${last}${row.rowNumber}`]);
    expectSame(fresh[col.name], row.name);
    expectSame(fresh[col.stock], row.stock);
    const today = todayStamp();
    const prevDate = String(fresh[col.date] ?? '').trim();
    const cells = [
      { row: row.rowNumber, col: col.stock, value: stock },
      { row: row.rowNumber, col: col.date, value: today },
    ];
    if (col.history >= 0 && prevDate !== today) {
      cells.push({ row: row.rowNumber, col: col.history,
        value: pushHistory(fresh[col.history], prevDate, fresh[col.stock]) });
    }
    await writeCells('產品庫存', cells);
  }
}
