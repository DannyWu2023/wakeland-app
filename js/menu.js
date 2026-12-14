// 右上角「☰」選單：字體大小、語言（中文／印尼文）、解鎖、帳號。
// 選單自己的文字依語言直接寫好兩種，整個選單標了 data-notr，不經過自動翻譯。

import * as auth from './auth.js';
import { esc } from './util.js';
import { getLang, setLang } from './i18n.js';
import { FONT_STEPS, fontStep, setFontStep } from './prefs.js';

// ---------------------------------------------------------------------
// 解鎖：密碼預設 0000，解鎖後可以改密碼。
// 密碼存在這支手機上（只存雜湊，不存明碼），每支手機各自一組。
// 解鎖狀態只維持到關掉網頁／App 為止。
// 注意：這只是畫面上的一道門，真正能不能改試算表，看的是 Google 帳號有沒有編輯權限。
// ---------------------------------------------------------------------
const PIN_KEY = 'wkpref:pin';
const UNLOCK_KEY = 'wkpref:unlocked';
const DEFAULT_PIN = '0000';

async function hash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wakeland:${text}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function checkPin(pin) {
  const saved = localStorage.getItem(PIN_KEY);
  return saved ? (await hash(pin)) === saved : pin === DEFAULT_PIN;
}

export function isUnlocked() {
  return sessionStorage.getItem(UNLOCK_KEY) === '1';
}

function setUnlocked(on) {
  if (on) sessionStorage.setItem(UNLOCK_KEY, '1');
  else sessionStorage.removeItem(UNLOCK_KEY);
  document.body.classList.toggle('unlocked', on);
  window.dispatchEvent(new Event('wk:lock'));
}

// ---------------------------------------------------------------------
// 畫面
// ---------------------------------------------------------------------
const L = (zh, id) => (getLang() === 'id' ? id : zh);

function segHtml(name, options, active) {
  return `<div class="menu-seg" role="group">${options.map(([value, text]) => `
    <button type="button" data-${name}="${value}" class="${value === active ? 'active' : ''}"
            aria-pressed="${value === active}">${esc(text)}</button>`).join('')}</div>`;
}

function lockHtml(message = '') {
  if (!isUnlocked()) {
    return `
      <form class="menu-form" data-form="unlock">
        <input type="password" inputmode="numeric" autocomplete="off" name="pin"
               placeholder="${esc(L('輸入密碼', 'Masukkan kata sandi'))}" aria-label="${esc(L('密碼', 'Kata sandi'))}">
        <button type="submit">${esc(L('解鎖', 'Buka'))}</button>
      </form>
      ${message ? `<p class="menu-msg error">${esc(message)}</p>` : ''}`;
  }
  return `
    <p class="menu-status">🔓 ${esc(L('已解鎖', 'Terbuka'))}</p>
    <p class="menu-note">${esc(L('可以改：原料庫存的數量、原料計算今天的一樓、產品庫存的庫存量（點一筆資料就會看到修改欄），還有生產排程機台明細裡分隔線的位置（按住拖動）。',
      'Bisa diubah: jumlah stok bahan, lantai 1 hari ini di perhitungan bahan, stok produk (ketuk data untuk mengubah), dan posisi garis pemisah di detail mesin jadwal produksi (tahan & geser).'))}</p>
    ${auth.canWrite() ? '' : `
    <p class="menu-note">${esc(L('這支手機還沒授權編輯 Google 試算表。', 'Ponsel ini belum diizinkan mengedit Google Sheets.'))}</p>
    <button type="button" class="menu-btn" data-action="grant-write">${esc(L('授權編輯', 'Izinkan edit'))}</button>`}
    <form class="menu-form" data-form="pin">
      <input type="password" inputmode="numeric" autocomplete="new-password" name="pin"
             placeholder="${esc(L('新密碼', 'Kata sandi baru'))}" aria-label="${esc(L('新密碼', 'Kata sandi baru'))}">
      <button type="submit">${esc(L('改密碼', 'Ubah'))}</button>
    </form>
    ${message ? `<p class="menu-msg">${esc(message)}</p>` : ''}
    <button type="button" class="menu-btn" data-lock>${esc(L('上鎖', 'Kunci'))}</button>`;
}

function accountHtml() {
  const signedIn = Boolean(auth.getToken());
  return `
    <p class="menu-note">${esc(signedIn ? L('已用 Google 帳號登入', 'Sudah masuk dengan akun Google') : L('目前沒有登入', 'Belum masuk'))}</p>
    ${signedIn || auth.hasSignedInBefore()
      ? `<button type="button" class="menu-btn danger-text" data-action="logout">${esc(L('登出並清除手機上的資料', 'Keluar dan hapus data di ponsel'))}</button>`
      : `<button type="button" class="menu-btn" data-action="login">${esc(L('登入', 'Masuk'))}</button>`}`;
}

function panelHtml(lockMessage) {
  return `
    <section class="menu-sec">
      <h3>${esc(L('字體大小', 'Ukuran huruf'))}</h3>
      ${segHtml('font', FONT_STEPS.map((s, i) => [String(i), getLang() === 'id' ? s.id : s.zh]), String(fontStep()))}
    </section>
    <section class="menu-sec">
      <h3>${esc(L('語言', 'Bahasa'))}</h3>
      ${segHtml('lang', [['zh', '中文'], ['id', 'Bahasa Indonesia']], getLang())}
    </section>
    <section class="menu-sec">
      <h3>${esc(L('解鎖', 'Buka kunci'))}</h3>
      <div data-lock-area>${lockHtml(lockMessage)}</div>
    </section>
    <section class="menu-sec">
      <h3>${esc(L('帳號', 'Akun'))}</h3>
      ${accountHtml()}
    </section>`;
}

// ---------------------------------------------------------------------
// 開關與事件
// ---------------------------------------------------------------------
export function initMenu(button) {
  const panel = document.createElement('div');
  panel.className = 'menu-panel';
  panel.id = 'menu-panel';
  panel.hidden = true;
  panel.setAttribute('data-notr', '');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', L('選單', 'Menu'));
  document.body.appendChild(panel);
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  document.body.classList.toggle('unlocked', isUnlocked());

  const render = (lockMessage) => { panel.innerHTML = panelHtml(lockMessage); };
  const open = () => {
    render();
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  };
  const close = () => {
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (panel.hidden) open(); else close();
  });
  // 點選單外面、按 Esc 就收起來。
  // 點外面那一下只用來收選單，不會順便點到後面的東西（例如打開機台）。
  document.addEventListener('click', (event) => {
    // 用點下去當時的路徑判斷（選單裡按了按鈕會重畫，按到的元素已經不在畫面上）
    const path = event.composedPath();
    if (panel.hidden || path.includes(panel) || path.includes(button)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) close();
  });

  panel.addEventListener('click', (event) => {
    // 只找選單裡的按鈕：<html> 本身也掛著 data-font（字體大小），
    // 不限定 button 的話點輸入框也會被當成按了字體、整個選單重畫，輸入框就打不了字
    const font = event.target.closest('button[data-font]');
    if (font) {
      setFontStep(Number(font.dataset.font));
      render();
      return;
    }
    const lang = event.target.closest('button[data-lang]');
    if (lang) {
      if (lang.dataset.lang !== getLang()) {
        setLang(lang.dataset.lang);
        location.reload();   // 重新載入，整頁換成新語言
      }
      return;
    }
    if (event.target.closest('button[data-lock]')) {
      setUnlocked(false);
      render();
    }
  });

  panel.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const pin = form.elements.pin.value.trim();
    if (form.dataset.form === 'unlock') {
      if (await checkPin(pin)) {
        setUnlocked(true);
        render();
      } else {
        render(L('密碼錯誤', 'Kata sandi salah'));
        panel.querySelector('input[name="pin"]')?.focus();
      }
    } else if (form.dataset.form === 'pin') {
      if (!pin) {
        render(L('請輸入新密碼', 'Masukkan kata sandi baru'));
        return;
      }
      localStorage.setItem(PIN_KEY, await hash(pin));
      render(L('密碼已更改（只改這支手機）', 'Kata sandi diubah (hanya di ponsel ini)'));
    }
  });
}
