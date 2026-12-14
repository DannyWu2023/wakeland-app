// 解鎖後在機台明細移動「----------------------------」分隔線，存回 Production 分頁。
//
// 為什麼要先拿電腦版的鎖：電腦版登入中的人，登出時會把整張 Production 覆寫回去，
// 手機在這中間改的東西會被蓋掉、兩邊都不會發現。所以手機存檔照電腦版的規矩來
// （見 session.py）：
//   1. Register 分頁 user3 那一格是空的／FALSE（沒人登入）才繼續，不然告訴使用者誰在用
//   2. 把那一格寫成手機自己的代號「手機|月/日 時:分|亂數」，再讀回來確認真的是自己的
//      （同一瞬間電腦版也在登入的話，只有一邊會拿到）
//   3. 重新抓 Production，這台機台的內容要跟畫面上看到的一樣才寫，不一樣就不寫
//   4. 寫這一欄的內容跟底色（右鍵「變色」的標記跟著訂單一起移動）
//   5. 不管成功失敗都把鎖放掉（那一格還是自己的代號才放，被別人接手了就不動）
// 鎖著的這幾秒內電腦版按登入，會看到「使用中：手機 …」，再按一次就好。

import { load, readRanges, writeCells, writeColumn, setColumnBackgrounds, quoteSheet } from './sheets.js';
import { StaleError } from './edit.js';

const PRODUCTION = 'Production';
const REGISTER = 'Register';
const SLOT_COLUMN = 'user3';
// 電腦版插入的分隔線（MainWindow 生成鈕：輸入框空白時加的那一項）
export const CUT_TEXT = '----------------------------';
// 機台的排程從第 4 列開始（第 1 列表頭、第 2 列 ing、第 3 列 note）
const FIRST_ROW = 4;

function isLocked(value) {
  return !['', 'FALSE'].includes(String(value ?? '').trim().toUpperCase());
}

/** 那一格的內容 → 給人看的「誰在用」（同電腦版 session.owner_label） */
function ownerLabel(value) {
  const text = String(value ?? '').trim();
  if (text.toUpperCase() === 'TRUE') return '舊版電腦程式';
  const parts = text.split('|');
  return parts.length >= 2 ? parts.slice(0, 2).join(' ') : text;
}

function newToken(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const rand = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `手機|${p(now.getMonth() + 1)}/${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}|${rand}`;
}

async function readSlot() {
  const [rows] = await readRanges([`${quoteSheet(REGISTER)}!1:2`]);
  const col = (rows[0] || []).map((h) => String(h).trim()).indexOf(SLOT_COLUMN);
  if (col < 0) throw new Error(`Register 分頁找不到「${SLOT_COLUMN}」欄，這次沒有存檔`);
  return { col, value: String(rows[1]?.[col] ?? '') };
}

async function acquireLock() {
  const slot = await readSlot();
  if (isLocked(slot.value)) {
    throw new Error(`電腦版現在有人登入中（${ownerLabel(slot.value)}），`
      + '他登出後才能存，不然他登出時會把這次的修改蓋掉');
  }
  const token = newToken();
  await writeCells(REGISTER, [{ row: 2, col: slot.col, value: token }]);
  const check = await readSlot();
  if (check.value.trim() !== token) {
    throw new Error(`電腦版剛好有人登入（${ownerLabel(check.value)}），這次沒有存檔`);
  }
  return { col: slot.col, token };
}

async function releaseLock(lock) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const now = await readSlot();
      if (now.value.trim() === lock.token) {
        await writeCells(REGISTER, [{ row: 2, col: lock.col, value: 'FALSE' }]);
      }
      return;
    } catch (_) {
      // 網路斷一下就再試一次；還是不行的話，電腦版登入時會看到「使用中：手機」，強制接手就好
    }
  }
}

/** Production 分頁裡某台機台那一欄：第 4 列起每一格的 { text, color } */
function columnCells(sheet, key) {
  const values = sheet.values || [];
  const colors = sheet.colors || [];
  const col = (values[0] || []).map((h) => String(h).trim().toLowerCase()).indexOf(key);
  if (col < 0) throw new Error(`Production 分頁找不到 ${key.toUpperCase()} 這一欄`);
  const cells = [];
  for (let r = FIRST_ROW - 1; r < values.length; r++) {
    cells.push({ text: String(values[r]?.[col] ?? ''), color: colors[r]?.[col] || null });
  }
  return { col, cells };
}

/**
 * 把機台 key 的分隔線移到第 position 筆（不算分隔線本身，0 起算）的前面。
 *   expected：畫面上看到的這一欄（有內容的格子依序，含分隔線），跟雲端不一樣就不寫
 *   isCut：判斷一格是不是分隔線
 */
export async function moveCutLine({ key, expected, position, isCut }) {
  const lock = await acquireLock();
  try {
    const sheet = await load(PRODUCTION, { colors: true });
    const { col, cells } = columnCells(sheet, key);
    const filled = cells.filter((c) => c.text.trim());
    const same = filled.length === expected.length
      && filled.every((c, i) => c.text.trim() === String(expected[i]).trim());
    if (!same) throw new StaleError('這台機台的排程剛剛在別的地方被改過，已經重新整理，請再移一次');

    const cutAt = filled.findIndex((c) => isCut(c.text.trim()));
    const orders = filled.filter((_, i) => i !== cutAt);
    const line = cutAt >= 0 ? filled[cutAt] : { text: CUT_TEXT, color: null };
    const next = [...orders.slice(0, position), line, ...orders.slice(position)];
    // 原本中間有空格的話一併往上收（電腦版存檔也是這樣排），多出來的格子清空
    const length = Math.max(cells.length, next.length);
    const pad = (list, blank) => [...list, ...Array(length - list.length).fill(blank)];
    await writeColumn(PRODUCTION, col, FIRST_ROW, pad(next.map((c) => c.text), ''));
    await setColumnBackgrounds(PRODUCTION, col, FIRST_ROW, pad(next.map((c) => c.color), null));
  } finally {
    await releaseLock(lock);
  }
}
