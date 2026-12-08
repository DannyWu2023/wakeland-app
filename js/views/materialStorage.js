// 原料庫存：「原料庫存」分頁（區域｜原料｜備註｜數量｜更新日期｜紀錄）。
// 依「區域」分組，排列方式跟電腦版 MaterialStorageWindow 的分頁一樣，
// 每一層顯示總包數跟可容納包數。

import { esc, matches, showSheet, historyHtml, fieldsHtml } from '../util.js';
import { toTable, findColumn } from '../sheets.js';
import { ListView } from './list.js';

const TAB_LAYOUT = [
  ['地板區', ['地板區']],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`架子${n}`,
    ['第一層', '第二層', '第三層', '第四層'].map((layer) => `架子${n}-${layer}`)]),
  ['D區架子1', ['D區架子1-第一層', 'D區架子1-第二層', 'D區架子1-第三層']],
  ['D區架子2', ['D區架子2-第一層', 'D區架子2-第二層', 'D區架子2-第三層']],
  ['其他', ['小架子', '水塔區']],
];

// 每一層放得下幾包（跟電腦版 _capacity_map 一樣）；沒列的區域沒有固定容量
const CAPACITY = {};
for (let n = 1; n <= 6; n++) {
  Object.assign(CAPACITY, {
    [`架子${n}-第一層`]: 25, [`架子${n}-第二層`]: 20,
    [`架子${n}-第三層`]: 15, [`架子${n}-第四層`]: 20,
  });
}
Object.assign(CAPACITY, {
  'D區架子1-第一層': 30, 'D區架子1-第二層': 25, 'D區架子1-第三層': 15,
  'D區架子2-第一層': 60, 'D區架子2-第二層': 40, 'D區架子2-第三層': 30,
});

const KG_PER_BAG = 25;

/** 「數量」換算成公斤：7 / 7kg / 7公斤 → 7 公斤；7包 → 175 公斤；看不懂當 0（同電腦版） */
export function quantityKg(text) {
  const raw = String(text || '').trim()
    .replace(/[０-９．，]/g, (ch) => '0123456789.,'['０１２３４５６７８９．，'.indexOf(ch)])
    .replace(/,/g, '');
  const m = raw.match(/^[+-]*(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  const value = Number(m[1]);
  return raw.includes('包') ? value * KG_PER_BAG : value;
}

function totalBags(rows) {
  const kg = rows.reduce((sum, row) => sum + quantityKg(row.qty), 0);
  return Math.ceil((kg / KG_PER_BAG) * 10) / 10;
}

export class MaterialStorageView extends ListView {
  constructor() {
    super({
      title: '原料庫存',
      sheets: [{ name: '原料庫存', colors: true }],
      placeholder: '搜尋原料、備註',
    });
    this.chip = TAB_LAYOUT[0][0];
    this.hideChipsWhileSearching = true;
  }

  prepare(sheets) {
    const { header, rows } = toTable(sheets['原料庫存']);
    const col = {
      area: findColumn(header, '區域'),
      name: findColumn(header, '原料'),
      note: findColumn(header, '備註'),
      qty: findColumn(header, '數量'),
      date: findColumn(header, '更新日期', '更新'),
      history: findColumn(header, '紀錄'),
    };
    const get = (row, c) => (c >= 0 ? row.cells[c] : '');
    this.rows = rows.map((row) => ({
      area: get(row, col.area).trim(),
      name: get(row, col.name),
      note: get(row, col.note),
      qty: get(row, col.qty),
      date: get(row, col.date),
      history: get(row, col.history),
      color: [col.name, col.qty, col.note, col.area].map((c) => row.colors[c]).find(Boolean) || '',
    })).filter((row) => row.name.trim() || row.qty.trim());

    // 分頁上有、但不在固定版面裡的區域，一律放到「其他」最後面
    const known = new Set(TAB_LAYOUT.flatMap(([, areas]) => areas));
    const extra = [...new Set(this.rows.map((r) => r.area))].filter((a) => !known.has(a));
    this.layout = TAB_LAYOUT.map(([tab, areas]) =>
      [tab, tab === '其他' ? [...areas, ...extra] : areas]);
  }

  chipsHtml() {
    return this.chipsFrom(this.layout.map(([tab]) => [tab, tab]));
  }

  rowHtml(row, index, showArea) {
    const style = row.color ? ` style="background:${esc(row.color)}"` : '';
    return `
      <button type="button" class="row" data-row="${index}"${style}>
        <div class="row-main">
          <div class="row-title" data-notr>${esc(row.name)}</div>
          ${row.note ? `<div class="row-sub">${esc(row.note)}</div>` : ''}
          ${showArea ? `<div class="row-title row-place">📍 ${esc(row.area || '未分區')}</div>` : ''}
        </div>
        <div class="row-side">
          <div class="row-qty">${esc(row.qty)}</div>
          <div class="row-date">${esc(row.date)}</div>
        </div>
      </button>`;
  }

  listHtml() {
    if (!this.rows) return '';
    if (this.query.trim()) {
      const hits = this.rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => matches(`${row.name} ${row.note} ${row.area}`, this.query));
      if (!hits.length) return this.emptyHtml();
      return `<div class="card">${hits.map(({ row, index }) => this.rowHtml(row, index, true)).join('')}</div>`;
    }
    const areas = (this.layout.find(([tab]) => tab === this.chip) || this.layout[0])[1];
    return areas.map((area) => {
      const rows = this.rows.map((row, index) => ({ row, index })).filter(({ row }) => row.area === area);
      const bags = totalBags(rows.map(({ row }) => row));
      const cap = CAPACITY[area];
      const pct = cap ? Math.min(100, Math.round((bags / cap) * 100)) : 0;
      const meter = cap
        ? `<div class="meter${bags > cap ? ' over' : ''}" role="img" aria-label="已放 ${bags} 包，可容納 ${cap} 包"><span style="width:${pct}%"></span></div>`
        : '';
      return `
        <section class="group">
          <div class="group-head">
            <h3>${esc(area)}</h3>
            <span class="group-sum">${bags} 包${cap ? ` / 可容納 ${cap} 包` : ''}</span>
          </div>
          ${meter}
          <div class="card">${rows.length
            ? rows.map(({ row, index }) => this.rowHtml(row, index, false)).join('')
            : '<p class="empty small">空的</p>'}</div>
        </section>`;
    }).join('');
  }

  openRow(index) {
    const row = this.rows[index];
    if (!row) return;
    showSheet(row.name, fieldsHtml([
      ['位置', row.area], ['數量', row.qty], ['備註', row.note], ['更新日期', row.date],
    ]) + '<h3 class="sheet-sub">數量紀錄</h3>' + historyHtml(row.history));
  }
}
