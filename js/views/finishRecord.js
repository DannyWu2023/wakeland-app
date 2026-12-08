// 生產完成紀錄：「完成紀錄」分頁
// （完成日期｜機台｜產品名稱｜材質｜數量｜訂單資訊｜備註｜已確認｜標記顏色）。
// 照分頁的順序（新的在上面）依完成日期分組，可以用機台篩選。

import { esc, matches, showSheet, fieldsHtml, markColor, parseDate, formatDay } from '../util.js';
import { toTable, findColumn } from '../sheets.js';
import { ListView } from './list.js';

/** 機台排序：90 < 120 < 150A < 250A（數字段落照數值比） */
function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), 'zh-Hant', { numeric: true, sensitivity: 'base' });
}

export class FinishRecordView extends ListView {
  constructor() {
    super({
      title: '生產完成紀錄',
      sheets: [{ name: '完成紀錄', colors: false }],
      placeholder: '搜尋產品、材質、訂單',
    });
    this.chip = '';
  }

  prepare(sheets) {
    const { header, rows } = toTable(sheets['完成紀錄']);
    const col = {
      date: findColumn(header, '完成日期', '日期'),
      machine: findColumn(header, '機台'),
      name: findColumn(header, '產品名稱', '產品'),
      material: findColumn(header, '材質', '原料'),
      qty: findColumn(header, '數量'),
      order: findColumn(header, '訂單資訊', '訂單'),
      note: findColumn(header, '備註'),
      checked: findColumn(header, '已確認'),
      mark: findColumn(header, '標記顏色'),
    };
    const get = (row, c) => (c >= 0 ? row.cells[c] : '');
    this.rows = rows.map((row) => ({
      date: get(row, col.date).trim(),
      machine: get(row, col.machine).trim(),
      name: get(row, col.name),
      material: get(row, col.material),
      qty: get(row, col.qty),
      order: get(row, col.order),
      note: get(row, col.note).trim() === '-' ? '' : get(row, col.note),
      checked: col.checked >= 0 && get(row, col.checked).trim().toUpperCase() === 'TRUE',
      color: markColor(get(row, col.mark)),
    })).filter((row) => row.name.trim() || row.qty.trim());
    this.machines = [...new Set(this.rows.map((r) => r.machine).filter(Boolean))].sort(naturalCompare);
  }

  chipsHtml() {
    if (!this.machines) return '';
    return this.chipsFrom([['', '全部機台'], ...this.machines.map((m) => [m, m])]);
  }

  listHtml() {
    if (!this.rows) return '';
    const hits = this.rows.map((row, index) => ({ row, index })).filter(({ row }) =>
      (!this.chip || row.machine === this.chip)
      && matches(`${row.name} ${row.material} ${row.order} ${row.note} ${row.machine} ${row.date}`, this.query));
    if (!hits.length) return this.emptyHtml();

    // 連續同一天的放在同一組
    const groups = [];
    for (const hit of hits.slice(0, this.limit)) {
      const last = groups[groups.length - 1];
      if (last && last.date === hit.row.date) last.items.push(hit);
      else groups.push({ date: hit.row.date, items: [hit] });
    }
    return groups.map((group) => {
      const parsed = parseDate(group.date);
      const title = parsed ? formatDay(parsed) : (group.date || '沒有日期');
      return `
        <section class="group">
          <div class="group-head"><h3>${esc(title)}</h3><span class="group-sum">${group.items.length} 筆</span></div>
          <div class="card">${group.items.map(({ row, index }) => {
            const style = row.color ? ` style="background:${esc(row.color)}"` : '';
            return `
              <button type="button" class="row${row.checked ? ' done' : ''}" data-row="${index}"${style}>
                <div class="row-main">
                  <div class="row-title" data-notr>${esc(row.name)}</div>
                  ${row.material.trim() ? `<div class="row-sub" data-notr>${esc(row.material)}</div>` : ''}
                  ${row.order.trim() ? `<div class="row-sub" data-notr>${esc(row.order)}</div>` : ''}
                  ${row.note ? `<div class="row-sub row-note">${esc(row.note)}</div>` : ''}
                </div>
                <div class="row-side">
                  ${row.machine ? `<span class="badge">${esc(row.machine)}</span>` : ''}
                  <div class="row-qty">${esc(row.qty)}</div>
                </div>
              </button>`;
          }).join('')}</div>
        </section>`;
    }).join('') + this.moreHtml(hits.length);
  }

  openRow(index) {
    const row = this.rows[index];
    if (!row) return;
    showSheet(row.name, fieldsHtml([
      ['完成日期', row.date], ['機台', row.machine], ['材質', row.material],
      ['數量', row.qty], ['訂單資訊', row.order], ['備註', row.note],
      ['已確認', row.checked ? '是' : '否'],
    ]));
  }
}
