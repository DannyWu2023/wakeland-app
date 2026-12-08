// 模具出廠紀錄：「模具出廠紀錄」分頁
// （產品名稱｜更改原因｜維修原因｜地點｜出廠日期｜回廠日期｜簽收人｜價格｜備註｜已確認｜標記顏色）。
// 排序跟電腦版 MoldOutRecordWindow 一樣：
//   1) 標記顏色：黃 → 紅 → 其他　2) 沒打勾的在上面
//   3) 回廠日期（空白最上面，再來新到舊）　4) 出廠日期（同上）

import { esc, matches, showSheet, fieldsHtml, markColor, parseDate, MARK } from '../util.js';
import { toTable, findColumn } from '../sheets.js';
import { ListView } from './list.js';

const COLOR_TIER = { [MARK.yellow]: 0, [MARK.red]: 1 };

function dateKey(text) {
  if (!String(text || '').trim()) return [0, 0];
  const date = parseDate(text);
  return date ? [1, -date.getTime()] : [2, 0];
}

/** 待出廠：還沒打勾、也還沒填出廠日期 */
function isNotOut(row) {
  return !row.checked && !row.out.trim();
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

export class MoldOutView extends ListView {
  constructor() {
    super({
      title: '模具出廠紀錄',
      sheets: [{ name: '模具出廠紀錄', colors: false }],
      placeholder: '搜尋產品、地點、原因',
    });
    this.chip = 'all';
  }

  prepare(sheets) {
    const { header, rows } = toTable(sheets['模具出廠紀錄']);
    const col = {
      name: findColumn(header, '產品名稱', '模具名稱'),
      change: findColumn(header, '更改原因'),
      repair: findColumn(header, '維修原因'),
      place: findColumn(header, '地點'),
      out: findColumn(header, '出廠日期'),
      back: findColumn(header, '回廠日期'),
      signer: findColumn(header, '簽收人'),
      price: findColumn(header, '價格'),
      note: findColumn(header, '備註'),
      checked: findColumn(header, '已確認'),
      mark: findColumn(header, '標記顏色'),
    };
    const get = (row, c) => (c >= 0 ? row.cells[c] : '');
    this.rows = rows.map((row) => ({
      name: get(row, col.name),
      change: get(row, col.change),
      repair: get(row, col.repair),
      place: get(row, col.place),
      out: get(row, col.out),
      back: get(row, col.back),
      signer: get(row, col.signer),
      price: get(row, col.price),
      note: get(row, col.note),
      // 分頁還沒有「已確認」欄時，電腦版預設全部當作已確認
      checked: col.checked < 0 ? true : get(row, col.checked).trim().toUpperCase() === 'TRUE',
      color: markColor(get(row, col.mark)),
    })).filter((row) => row.name.trim());

    const sortKey = (row) => [
      COLOR_TIER[row.color] ?? 2,
      row.checked ? 1 : 0,
      ...dateKey(row.back),
      ...dateKey(row.out),
    ];
    const keyed = this.rows.map((row) => ({ row, key: sortKey(row) }));
    keyed.sort((a, b) => compareKeys(a.key, b.key));
    this.rows = keyed.map(({ row }) => row);
  }

  chipsHtml() {
    if (!this.rows) return '';
    // 待出廠：還沒打勾、也還沒填出廠日期（已經出廠的算在「未回廠」）
    const notOut = this.rows.filter(isNotOut).length;
    const out = this.rows.filter((r) => r.out.trim() && !r.back.trim()).length;
    return this.chipsFrom([
      ['all', `全部 ${this.rows.length}`],
      ['notout', `待出廠 ${notOut}`],
      ['out', `未回廠 ${out}`],
    ]);
  }

  listHtml() {
    if (!this.rows) return '';
    const hits = this.rows.map((row, index) => ({ row, index })).filter(({ row }) => {
      if (this.chip === 'notout' && !isNotOut(row)) return false;
      if (this.chip === 'out' && !(row.out.trim() && !row.back.trim())) return false;
      return matches(`${row.name} ${row.place} ${row.change} ${row.repair} ${row.signer} ${row.note}`, this.query);
    });
    if (!hits.length) return this.emptyHtml();
    return `
      <div class="card">${hits.slice(0, this.limit).map(({ row, index }) => {
        // 不顯示標記底色（標記顏色只用來排序）
        const reason = [row.change, row.repair].filter((v) => v.trim()).join('／');
        let trip = '';
        if (row.out.trim() || row.back.trim()) {
          const back = row.back.trim()
            ? esc(row.back)
            : (row.out.trim() ? '<span class="badge badge-stop">未回廠</span>' : '');
          trip = `<div class="row-sub">出廠 ${esc(row.out) || '—'} → 回廠 ${back || '—'}</div>`;
        }
        return `
          <button type="button" class="row plain${row.checked ? ' done' : ''}" data-row="${index}">
            <div class="row-main">
              <div class="row-title" data-notr>${esc(row.name)}</div>
              ${reason ? `<div class="row-title row-reason">${esc(reason)}</div>` : ''}
              ${trip}
            </div>
            <div class="row-side">
              ${row.place ? `<span class="badge">${esc(row.place)}</span>` : ''}
              ${row.checked ? '<div class="row-check" aria-label="已回廠">✓ 已回廠</div>' : ''}
            </div>
          </button>`;
      }).join('')}</div>
      ${this.moreHtml(hits.length)}`;
  }

  openRow(index) {
    const row = this.rows[index];
    if (!row) return;
    showSheet(row.name, fieldsHtml([
      ['地點', row.place], ['更改原因', row.change], ['維修原因', row.repair],
      ['出廠日期', row.out], ['回廠日期', row.back || (row.out ? '尚未回廠' : '')],
      ['簽收人', row.signer], ['價格', row.price], ['備註', row.note],
      ['已確認', row.checked ? '是' : '否'],
    ]));
  }
}
