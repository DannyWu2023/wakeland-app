// 這支手機上的個人設定：字體大小。
// 存在 localStorage 的「wkpref:」開頭（登出清資料時只清「wk:」開頭，設定會留著）。

const FONT_KEY = 'wkpref:font';

/** 字體大小四段：目前的大小是最小的「標準」，最大 1.4 倍（約 iPhone 內建最大字） */
export const FONT_STEPS = [
  { zoom: 1, zh: '標準', id: 'Standar' },
  { zoom: 1.15, zh: '大', id: 'Besar' },
  { zoom: 1.3, zh: '更大', id: 'Lebih besar' },
  { zoom: 1.4, zh: '最大', id: 'Terbesar' },
];

export function fontStep() {
  const i = Number(localStorage.getItem(FONT_KEY));
  return Number.isInteger(i) && i >= 0 && i < FONT_STEPS.length ? i : 0;
}

/** 字體選「最大」時，生產排程首頁改成單欄（兩欄會太擠） */
export function isLargestFont() {
  return fontStep() === FONT_STEPS.length - 1;
}

export function applyFont() {
  document.documentElement.style.setProperty('--ui-zoom', String(FONT_STEPS[fontStep()].zoom));
  // 給 CSS 用：字大到某一段時，有些地方改排法（例如原料計算的兩欄改上下）
  document.documentElement.dataset.font = String(fontStep());
}

export function setFontStep(i) {
  localStorage.setItem(FONT_KEY, String(i));
  applyFont();
  // 讓畫面（例如生產排程首頁的單欄／雙欄）重畫
  window.dispatchEvent(new Event('wk:font'));
}
