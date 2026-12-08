// 解鎖後的「改資料」：詳細資料面板上方多一個輸入框 + 儲存。
//
// 寫入前一定先回雲端重讀那一列核對（原料名稱、改之前的數量都要跟畫面上一樣），
// 不一樣就不寫——電腦版存檔是整張覆寫，列的順序可能已經變了，
// 照手機上的舊列號寫會寫到別的原料上。
//
// 「更新日期」「紀錄」的規則跟電腦版一樣（tableutil.push_history）：
//   數量一改，更新日期蓋成今天；改之前的「日期 數量」收進紀錄最前面，
//   同一天改好幾次只留前一天以前的那筆。

import * as auth from './auth.js';
import { esc } from './util.js';
import { isUnlocked } from './menu.js';
import { AuthError, ScopeError } from './sheets.js';

export class StaleError extends Error {}

/** 今天，電腦版「更新日期」的格式：2026/12/08 */
export function todayStamp(now = new Date()) {
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}/${mm}/${dd}`;
}

/** 「紀錄」欄：把改之前的那筆放到最前面（同電腦版 push_history） */
export function pushHistory(text, day, quantity) {
  day = String(day || '').trim();
  quantity = String(quantity || '').trim();
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!day && !quantity) return lines.join('\n');
  const kept = lines.filter((line) => line.split(' ', 1)[0] !== day);
  return [`${day} ${quantity}`.trim(), ...kept].join('\n');
}

/** 輸入的內容整理一下：全形數字轉半形；只打數字的話補上單位 */
export function cleanAmount(text, unit = '') {
  let value = String(text || '')
    .replace(/[０-９．]/g, (ch) => '0123456789.'['０１２３４５６７８９．'.indexOf(ch)])
    .trim();
  // 開頭是 = + 的話試算表會當成公式
  value = value.replace(/^[=+]+/, '');
  if (unit && /^\d+(\.\d+)?$/.test(value)) value += unit;
  return value;
}

/** 核對：雲端現在的內容跟畫面上看到的不一樣就不寫 */
export function expectSame(actual, expected) {
  if (String(actual ?? '').trim() !== String(expected ?? '').trim()) {
    throw new StaleError('這筆資料剛剛在別的地方被改過，已經重新整理，請再看一次');
  }
}

/**
 * 詳細資料面板最上面的編輯區（沒解鎖就是空字串）。
 *   label：要改什麼（「數量」）
 *   value：輸入框原本的內容
 *   hint：輸入框下面的小字說明
 *   blocked：不能改的原因（有的話只顯示原因，不給輸入框）
 */
export function editorHtml({ label, value = '', hint = '', blocked = '' }) {
  if (!isUnlocked()) return '';
  let body;
  if (blocked) {
    body = `<p class="edit-msg error">${esc(blocked)}</p>`;
  } else if (!auth.canWrite()) {
    body = `
      <p class="edit-note">要改資料，還要讓這支手機取得 Google 試算表的編輯權限（只要授權一次）。</p>
      <button type="button" class="menu-btn edit-grant" data-action="grant-write">授權編輯</button>`;
  } else {
    body = `
      <div class="menu-form">
        <input type="text" name="value" value="${esc(value)}" autocomplete="off"
               enterkeyhint="done" aria-label="${esc(label)}">
        <button type="submit">儲存</button>
      </div>
      ${hint ? `<p class="edit-note">${esc(hint)}</p>` : ''}
      <p class="edit-msg" hidden></p>`;
  }
  return `
    <form class="edit-box" data-edit>
      <h3 class="edit-title">✏️ 修改${esc(label)}</h3>
      ${body}
    </form>`;
}

/**
 * 面板打開之後接上「儲存」：save(value) 負責核對 + 寫入。
 * 存好就關面板、通知 app.js 重新抓這個畫面的資料。
 */
export function bindEditor(sheetEl, save) {
  const form = sheetEl?.querySelector('[data-edit]');
  if (!form) return;
  const input = form.querySelector('input[name="value"]');
  const button = form.querySelector('button[type="submit"]');
  const msg = form.querySelector('.edit-msg');
  const say = (text, error = true) => {
    if (!msg) return;
    msg.textContent = text;
    msg.classList.toggle('error', error);
    msg.hidden = !text;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!input || button.disabled) return;
    if (!isUnlocked()) {
      say('已經上鎖，請從右上角選單重新解鎖');
      return;
    }
    const value = input.value.trim();
    if (!value) {
      say('請輸入內容');
      return;
    }
    button.disabled = true;
    input.disabled = true;
    say('儲存中…', false);
    try {
      await save(value);
      say('已儲存', false);
      window.dispatchEvent(new CustomEvent('wk:saved'));
      setTimeout(() => sheetEl.closest('.sheet-backdrop')?.remove(), 600);
    } catch (err) {
      button.disabled = false;
      input.disabled = false;
      if (err instanceof ScopeError) {
        say('這支手機還沒授權編輯，請按右上角選單裡的「授權編輯」');
      } else if (err instanceof AuthError) {
        say('登入已過期，請重新登入後再存一次');
      } else {
        say(err.message || String(err));
        // 資料被別人改過：背景重新抓一次，關掉面板再點一次就是新的
        if (err instanceof StaleError) window.dispatchEvent(new CustomEvent('wk:saved'));
      }
    }
  });
}
