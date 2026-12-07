// 清單型畫面的共用骨架：上面一個搜尋框 + 一排篩選按鈕，下面是清單，
// 點一筆跳出詳細資料。各畫面只要實作 prepare / chipsHtml / listHtml / openRow。

import { esc } from '../util.js';

export const PAGE_SIZE = 150;

export class ListView {
  constructor({ title, sheets, placeholder }) {
    this.title = title;
    this.sheets = sheets;
    this.placeholder = placeholder || '搜尋';
    this.query = '';
    this.chip = '';
    this.limit = PAGE_SIZE;
  }

  mount(root) {
    root.innerHTML = `
      <div class="filters">
        <input class="search" type="search" inputmode="search" autocomplete="off"
               placeholder="${esc(this.placeholder)}" aria-label="${esc(this.placeholder)}">
        <div class="chips" role="group"></div>
      </div>
      <div class="list"></div>`;
    this.searchEl = root.querySelector('.search');
    this.chipsEl = root.querySelector('.chips');
    this.listEl = root.querySelector('.list');

    this.searchEl.addEventListener('input', () => {
      this.query = this.searchEl.value;
      this.limit = PAGE_SIZE;
      this.updateChipsVisibility();
      this.renderList();
    });
    this.chipsEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-chip]');
      if (!chip) return;
      this.chip = chip.dataset.chip;
      this.limit = PAGE_SIZE;
      // 只換按鈕的選取狀態，不重畫整排（重畫的話橫向捲動位置會跳回最左邊）
      this.chipsEl.querySelectorAll('[data-chip]').forEach((node) => {
        const active = node === chip;
        node.classList.toggle('active', active);
        node.setAttribute('aria-pressed', String(active));
      });
      this.renderList();
      chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    this.listEl.addEventListener('click', (event) => {
      if (event.target.closest('[data-more]')) {
        this.limit += PAGE_SIZE;
        this.renderList();
        return;
      }
      const row = event.target.closest('[data-row]');
      if (row) this.openRow(Number(row.dataset.row));
    });
  }

  setData(sheets) {
    this.prepare(sheets);
    this.renderChips();
    this.renderList();
  }

  renderChips() {
    this.chipsEl.innerHTML = this.chipsHtml();
    this.updateChipsVisibility();
  }

  /** 沒有按鈕就整排藏起來；hideChipsWhileSearching 的畫面在搜尋時也藏起來（搜尋是跨全部分類） */
  updateChipsVisibility() {
    const searching = this.hideChipsWhileSearching && this.query.trim();
    this.chipsEl.hidden = !this.chipsEl.innerHTML.trim() || Boolean(searching);
  }

  renderList() {
    this.listEl.innerHTML = this.listHtml();
  }

  /** 篩選按鈕列：options 是 [值, 顯示文字] */
  chipsFrom(options) {
    return options.map(([value, text]) => `
      <button type="button" class="chip${value === this.chip ? ' active' : ''}"
              data-chip="${esc(value)}" aria-pressed="${value === this.chip}">${esc(text)}</button>`).join('');
  }

  /** 超過一頁時，清單最下面的「顯示更多」 */
  moreHtml(total) {
    if (total <= this.limit) return '';
    return `<button type="button" class="more" data-more>顯示更多（還有 ${total - this.limit} 筆）</button>`;
  }

  emptyHtml() {
    return this.query ? '<p class="empty">找不到符合的資料</p>' : '<p class="empty">沒有資料</p>';
  }

  // 子類別實作
  prepare() {}
  chipsHtml() { return ''; }
  listHtml() { return ''; }
  openRow() {}
}
