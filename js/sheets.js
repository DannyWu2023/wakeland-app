// 讀 Google 試算表，外加一份存在手機上的快取：
// 開畫面時先顯示上次的內容（沒網路也看得到），再去雲端抓最新的。

import { CONFIG } from './config.js';
import { getToken, clearToken } from './auth.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets/';
const CACHE_PREFIX = 'wk:sheet:';

export class AuthError extends Error {}

export function quoteSheet(name) {
  return `'${String(name).replace(/'/g, "''")}'`;
}

/** 授權範圍不夠（只有唯讀權限卻要寫入） */
export class ScopeError extends Error {}

async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  if (!token) throw new AuthError('尚未登入');
  const writing = method !== 'GET';
  let response;
  try {
    response = await fetch(API + CONFIG.SPREADSHEET_ID + path, {
      method,
      headers: body
        ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
        : { Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new Error('連不上 Google，請確認網路');
  }
  if (response.status === 401) {
    clearToken();
    throw new AuthError('登入已過期');
  }
  if (!response.ok) {
    let message = response.statusText;
    try { message = (await response.json()).error.message; } catch (_) { /* 用 statusText */ }
    if (response.status === 403 && /scope/i.test(message)) {
      throw new ScopeError('還沒授權編輯試算表');
    }
    if (response.status === 403) {
      throw new Error(writing
        ? `這個 Google 帳號沒有試算表的編輯權限（${message}）`
        : `沒有這份試算表的讀取權限（${message}）`);
    }
    throw new Error(`${writing ? '儲存' : '讀取'}失敗：${response.status} ${message}`);
  }
  return response.json();
}

/** 把 Sheets API 的顏色（0~1 浮點數）轉成 #rrggbb；沒有底色或白色回傳 null */
function colorHex(color) {
  if (!color || !Object.keys(color).length) return null;
  const part = (v) => Math.round((v || 0) * 255).toString(16).padStart(2, '0');
  const hex = `#${part(color.red)}${part(color.green)}${part(color.blue)}`;
  return hex === '#ffffff' ? null : hex;
}

/** 只要內容（快） */
async function fetchValues(name) {
  const data = await api(`/values/${encodeURIComponent(quoteSheet(name))}?majorDimension=ROWS`);
  return { values: data.values || [], colors: null };
}

/** 內容加每一格的底色（分頁上用底色當標記的那幾張表要用） */
async function fetchWithColors(name) {
  const fields = 'sheets(data(rowData(values(formattedValue,userEnteredFormat.backgroundColor))))';
  const data = await api(
    `?ranges=${encodeURIComponent(quoteSheet(name))}&fields=${encodeURIComponent(fields)}`);
  const rows = data.sheets?.[0]?.data?.[0]?.rowData || [];
  const values = rows.map((row) => (row.values || []).map((cell) => cell.formattedValue ?? ''));
  const colors = rows.map((row) => (row.values || []).map(
    (cell) => colorHex(cell.userEnteredFormat?.backgroundColor)));
  // 分頁底下常有一大片「有格式、沒內容」的空白列，去掉
  while (values.length && values[values.length - 1].every((v) => v === '')) {
    values.pop();
    colors.pop();
  }
  return { values, colors };
}

export function cached(name) {
  try {
    return JSON.parse(localStorage.getItem(CACHE_PREFIX + name));
  } catch (_) {
    return null;
  }
}

export async function load(name, { colors = false } = {}) {
  const sheet = colors ? await fetchWithColors(name) : await fetchValues(name);
  const entry = { ...sheet, time: Date.now() };
  try {
    localStorage.setItem(CACHE_PREFIX + name, JSON.stringify(entry));
  } catch (_) {
    // 手機空間不夠存快取就算了，畫面照樣顯示
  }
  return entry;
}

/**
 * 分頁轉成好用的格式：header 是表頭，rows 每一列 {cells, colors, rowNumber}。
 * cells 依表頭長度補齊，表頭以外多出來的格子保留在 raw。
 */
export function toTable(sheet) {
  const values = sheet?.values || [];
  const colors = sheet?.colors || [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const raw = values[r] || [];
    if (!raw.some((v) => String(v).trim() !== '')) continue;
    rows.push({
      rowNumber: r + 1,
      cells: header.map((_, c) => String(raw[c] ?? '')),
      raw,
      colors: colors[r] || [],
    });
  }
  return { header, rows };
}

/** 依關鍵字找欄位：先找完全相同的欄名，再找「包含」的 */
export function findColumn(header, ...keywords) {
  for (const key of keywords) {
    const i = header.indexOf(key);
    if (i >= 0) return i;
  }
  for (const key of keywords) {
    const i = header.findIndex((h) => h.includes(key));
    if (i >= 0) return i;
  }
  return -1;
}

// ---------------------------------------------------------------------
// 寫入（解鎖後才用得到）
// ---------------------------------------------------------------------

/** 第幾欄（0 起算）→ A、B…Z、AA… */
export function columnLetter(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** 一次讀好幾個範圍（存檔前核對用，不進快取）；回傳每個範圍的 values */
export async function readRanges(ranges) {
  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const data = await api(`/values:batchGet?${query}&majorDimension=ROWS`);
  return (data.valueRanges || []).map((vr) => vr.values || []);
}

/**
 * 寫入幾個儲存格：cells 是 [{ row（1 起算）, col（0 起算）, value }]。
 * 跟電腦版一樣用 USER_ENTERED（日期、數字會變成試算表的日期、數字）。
 */
export async function writeCells(sheetName, cells) {
  const data = cells.map(({ row, col, value }) => ({
    range: `${quoteSheet(sheetName)}!${columnLetter(col)}${row}`,
    values: [[value]],
  }));
  await api('/values:batchUpdate', {
    method: 'POST',
    body: { valueInputOption: 'USER_ENTERED', data },
  });
}

/** 分頁名稱 → sheetId（改底色要用）；查一次就記住 */
const sheetIds = new Map();
export async function getSheetId(name) {
  if (sheetIds.has(name)) return sheetIds.get(name);
  const data = await api(`?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`);
  for (const s of data.sheets || []) sheetIds.set(s.properties.title, s.properties.sheetId);
  if (!sheetIds.has(name)) throw new Error(`找不到「${name}」分頁`);
  return sheetIds.get(name);
}

/** 一欄連續寫好幾格：從第 startRow 列（1 起算）往下寫 values（同電腦版用 USER_ENTERED） */
export async function writeColumn(sheetName, col, startRow, values) {
  const letter = columnLetter(col);
  await api('/values:batchUpdate', {
    method: 'POST',
    body: {
      valueInputOption: 'USER_ENTERED',
      data: [{
        range: `${quoteSheet(sheetName)}!${letter}${startRow}:${letter}${startRow + values.length - 1}`,
        majorDimension: 'COLUMNS',
        values: [values.map((v) => v ?? '')],
      }],
    },
  });
}

/** 「#rrggbb」→ Sheets API 的顏色（0~1）；null 是白色（同電腦版清掉標記的做法） */
function apiColor(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return { red: 1, green: 1, blue: 1 };
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255);
  return { red: r, green: g, blue: b };
}

/** 一欄連續幾格的底色：從第 startRow 列（1 起算）往下，colors 是 #rrggbb 或 null */
export async function setColumnBackgrounds(sheetName, col, startRow, colors) {
  const sheetId = await getSheetId(sheetName);
  await api(':batchUpdate', {
    method: 'POST',
    body: {
      requests: [{
        updateCells: {
          range: {
            sheetId,
            startRowIndex: startRow - 1,
            endRowIndex: startRow - 1 + colors.length,
            startColumnIndex: col,
            endColumnIndex: col + 1,
          },
          rows: colors.map((hex) => ({ values: [{ userEnteredFormat: { backgroundColor: apiColor(hex) } }] })),
          fields: 'userEnteredFormat.backgroundColor',
        },
      }],
    },
  });
}
