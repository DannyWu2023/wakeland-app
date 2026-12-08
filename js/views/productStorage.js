// 產品庫存：「產品庫存」分頁（位置｜產品名稱｜備註｜原料｜庫存量｜更新日期｜…｜紀錄）。
// 列的底色是電腦版的標記顏色。

import { esc, matches, showSheet, historyHtml, fieldsHtml } from '../util.js';
import { toTable, findColumn } from '../sheets.js';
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
      history: findColumn(header, '紀錄'),
    };
    const get = (row, c) => (c >= 0 ? row.cells[c] : '');
    this.rows = rows.map((row) => ({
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
    showSheet(row.name, fieldsHtml([
      ['庫存量', row.stock], ['位置', row.place], ['原料', row.material],
      ['備註', row.note], ['更新日期', row.date],
    ]) + '<h3 class="sheet-sub">庫存紀錄</h3>' + historyHtml(row.history));
  }
}
