// 印尼文模式：畫面上的固定文字（標題、欄名、按鈕、狀態…）翻成印尼文。
// 做法是畫好之後把文字「整段」對照替換，所以：
//   - 只有整段文字剛好是下面列出來的字詞（或符合下面的格式）才會翻
//   - 產品名稱、原料名稱另外標了 data-notr，就算剛好跟字詞一樣也不會翻
//   - 試算表裡自己打的備註、原因這種自由文字不在對照表裡，維持中文
// 切回中文時重新載入頁面，畫面就恢復原本的中文。

const LANG_KEY = 'wkpref:lang';

export function getLang() {
  return localStorage.getItem(LANG_KEY) === 'id' ? 'id' : 'zh';
}

export function setLang(lang) {
  localStorage.setItem(LANG_KEY, lang === 'id' ? 'id' : 'zh');
}

/** 整段完全相同才翻 */
const EXACT = {
  // 分頁、標題
  '生產排程': 'Jadwal Produksi',
  '原料庫存': 'Stok Bahan Baku',
  '原料計算': 'Perhitungan Bahan',
  '產品庫存': 'Stok Produk',
  '模具紀錄': 'Catatan Cetakan',
  '模具出廠紀錄': 'Catatan Cetakan Keluar',
  '生產紀錄': 'Catatan Produksi',
  '生產完成紀錄': 'Catatan Produksi Selesai',
  '功能': 'Menu',
  '重新整理': 'Muat ulang',
  '帳號': 'Akun',
  '選單': 'Menu',
  // 更新時間、提示列、登入
  '剛剛更新': 'Baru diperbarui',
  '更新中…': 'Memperbarui…',
  '登入': 'Masuk',
  '重試': 'Coba lagi',
  '顯示的是上次的資料，登入後才會更新': 'Menampilkan data terakhir, masuk untuk memperbarui',
  '登入已取消': 'Login dibatalkan',
  '需要重新登入 Google': 'Perlu masuk ulang ke Google',
  'Wakeland 生產管理': 'Wakeland Manajemen Produksi',
  '用有權限開生產管理試算表的 Google 帳號登入。': 'Masuk dengan akun Google yang punya akses ke spreadsheet produksi.',
  '使用 Google 帳號登入': 'Masuk dengan akun Google',
  '關於': 'Tentang',
  '隱私權政策': 'Kebijakan Privasi',
  '分隔線': 'Garis pemisah',
  '按住上下拖動': 'Tahan & geser naik/turun',
  '分隔線往上移': 'Geser garis ke atas',
  '分隔線往下移': 'Geser garis ke bawah',
  '分隔線移動了，還沒儲存': 'Garis pemisah dipindah, belum disimpan',
  '分隔線位置已儲存': 'Posisi garis pemisah tersimpan',
  '取消': 'Batal',
  '這台機台的排程剛剛在別的地方被改過，已經重新整理，請再移一次': 'Jadwal mesin ini baru diubah di tempat lain, sudah dimuat ulang, silakan geser lagi',
  '要儲存，還要讓這支手機取得 Google 試算表的編輯權限（只要授權一次）。': 'Untuk menyimpan, ponsel ini perlu izin edit Google Sheets (cukup sekali).',
  // 底部面板
  '完成': 'Selesai',
  '關閉': 'Tutup',
  // 生產排程
  'B廠': 'Pabrik B',
  'A廠': 'Pabrik A',
  '生產中': 'Produksi',
  '未運轉': 'Tidak jalan',
  '暫停': 'Jeda',
  '停機': 'Berhenti',
  '沒有排程': 'Tidak ada jadwal',
  '‹ 全部機台': '‹ Semua mesin',
  '全部機台': 'Semua mesin',
  '原料:': 'Bahan:',
  '數量:': 'Jumlah:',
  '單重:': 'Berat:',
  '位置:': 'Lokasi:',
  '箱子:': 'Kemasan:',
  '袋子:': 'Plastik:',
  '總時間:': 'Total waktu:',
  '完成日:': 'Selesai:',
  // 清單共用
  '找不到符合的資料': 'Data tidak ditemukan',
  '沒有資料': 'Tidak ada data',
  '空的': 'Kosong',
  '搜尋': 'Cari',
  '搜尋原料、備註': 'Cari bahan, catatan',
  '搜尋原料': 'Cari bahan',
  '搜尋產品、位置、原料': 'Cari produk, lokasi, bahan',
  '搜尋產品、地點、原因': 'Cari produk, lokasi, alasan',
  '搜尋產品、材質、訂單': 'Cari produk, bahan, pesanan',
  '沒有歷史紀錄': 'Tidak ada riwayat',
  '沒有日期': 'Tanpa tanggal',
  // 原料庫存的區域
  '地板區': 'Area Lantai',
  '其他': 'Lainnya',
  '小架子': 'Rak Kecil',
  '水塔區': 'Area Menara Air',
  '未分區': 'Tanpa area',
  '中央地板': 'Lantai Tengah',
  '北側地板': 'Lantai Utara',
  '北側': 'Sisi Utara',
  // 原料計算
  '淺黃底 = 電腦版自動算的預測值': 'Latar kuning muda = nilai prediksi otomatis dari versi komputer',
  // 欄名（詳細資料面板）
  '位置': 'Lokasi',
  '數量': 'Jumlah',
  '備註': 'Catatan',
  '更新日期': 'Tanggal diperbarui',
  '數量紀錄': 'Riwayat jumlah',
  '庫存量': 'Stok',
  '原料': 'Bahan',
  '庫存紀錄': 'Riwayat stok',
  '地點': 'Lokasi',
  '更改原因': 'Alasan perubahan',
  '維修原因': 'Alasan perbaikan',
  '出廠日期': 'Tanggal keluar',
  '回廠日期': 'Tanggal kembali',
  '尚未回廠': 'Belum kembali',
  '簽收人': 'Penerima',
  '價格': 'Harga',
  '已確認': 'Dikonfirmasi',
  '是': 'Ya',
  '否': 'Tidak',
  '完成日期': 'Tanggal selesai',
  '機台': 'Mesin',
  '材質': 'Bahan',
  '訂單資訊': 'Info pesanan',
  // 模具紀錄
  '未回廠': 'Belum kembali',
  '✓ 已回廠': '✓ Sudah kembali',
  '已回廠': 'Sudah kembali',
  // 解鎖後修改
  '儲存': 'Simpan',
  '儲存中…': 'Menyimpan…',
  '已儲存': 'Tersimpan',
  '請輸入內容': 'Isi dulu',
  '授權編輯': 'Izinkan edit',
  '✏️ 修改數量': '✏️ Ubah jumlah',
  '✏️ 修改庫存量': '✏️ Ubah stok',
  '只打數字會當成「包」；公斤請打 kg，例如 13kg。更新日期會自動改成今天。':
    'Angka saja = sak; untuk kg ketik kg, misalnya 13kg. Tanggal diperbarui otomatis jadi hari ini.',
  '更新日期會自動改成今天，改之前的數量會記進庫存紀錄。':
    'Tanggal diperbarui otomatis jadi hari ini, jumlah lama dicatat di riwayat stok.',
  '只打數字會當成「包」，也可以打 27包+13.5kg。庫存那一行不會動。明天的預測值等電腦版打開原料計算時會重算。':
    'Angka saja = sak, bisa juga 27包+13.5kg. Baris stok tidak berubah. Prediksi besok dihitung ulang saat versi komputer membuka perhitungan bahan.',
  '要改資料，還要讓這支手機取得 Google 試算表的編輯權限（只要授權一次）。':
    'Untuk mengubah data, ponsel ini perlu izin edit Google Sheets (cukup sekali).',
  '已經上鎖，請從右上角選單重新解鎖': 'Terkunci, buka lagi dari menu kanan atas',
  '登入已過期，請重新登入後再存一次': 'Login kedaluwarsa, masuk lagi lalu simpan ulang',
  '這支手機還沒授權編輯，請按右上角選單裡的「授權編輯」': 'Ponsel ini belum diizinkan edit, tekan "Izinkan edit" di menu kanan atas',
  '這筆資料剛剛在別的地方被改過，已經重新整理，請再看一次': 'Data ini baru diubah di tempat lain, sudah dimuat ulang, cek lagi',
};

const LAYERS = { 一: 1, 二: 2, 三: 3, 四: 4 };
const WEEKDAYS = { 日: 'Min', 一: 'Sen', 二: 'Sel', 三: 'Rab', 四: 'Kam', 五: 'Jum', 六: 'Sab' };

/** 有數字、日期夾在中間的固定格式 */
const PATTERNS = [
  [/^(\d+) 分鐘前更新$/, (m) => `Diperbarui ${m[1]} menit lalu`],
  [/^(\d+) 小時前更新$/, (m) => `Diperbarui ${m[1]} jam lalu`],
  [/^(\d+\/\d+) 更新$/, (m) => `Diperbarui ${m[1]}`],
  [/^(\d+) 張訂單$/, (m) => `${m[1]} pesanan`],
  [/^(\d+) 筆$/, (m) => `${m[1]} data`],
  [/^全部 (\d+)$/, (m) => `Semua ${m[1]}`],
  [/^待出廠 (\d+)$/, (m) => `Menunggu keluar ${m[1]}`],
  [/^未回廠 (\d+)$/, (m) => `Belum kembali ${m[1]}`],
  [/^([\d.]+)\s*包$/, (m) => `${m[1]} sak`],
  [/^\(共([\d.]+)包\)$/, (m) => `(${m[1]} sak)`],
  [/^暫停[,，]\s*(.+?)\s*生產$/, (m) => `Jeda, produksi ${m[1]}`],
  [/^(\d+\/\d+)\s*生產$/, (m) => `Produksi ${m[1]}`],
  [/^電腦版現在有人登入中（(.+)），他登出後才能存，不然他登出時會把這次的修改蓋掉$/,
    (m) => `Ada yang masuk di versi komputer (${m[1]}). Simpan setelah dia keluar, kalau tidak perubahan ini akan tertimpa`],
  [/^電腦版剛好有人登入（(.+)），這次沒有存檔$/, (m) => `Baru saja ada yang masuk di versi komputer (${m[1]}), tidak disimpan`],
  [/^暫停[,，]\s*(.+)$/, (m) => `Jeda, ${m[1]}`],
  // 機台明細的箱子：「籃子->120pcs」「料袋->500pcs」「3號箱+隔板*6->1000pcs」「61號箱+2隔板->3pcs」
  [/^籃子(->[\d.,]+(?:pcs)?)?$/, (m) => `Keranjang${m[1] || ''}`],
  [/^料袋(->[\d.,]+(?:pcs)?)?$/, (m) => `Karung bahan${m[1] || ''}`],
  [/^(\d+)號箱(?:\+(\d*)隔板(?:\*(\d+))?)?(->[\d.,]+(?:pcs)?)?$/, (m) => {
    const dividers = m[2] || m[3];
    const extra = /隔板/.test(m[0]) ? ` + ${dividers ? `${dividers} ` : ''}sekat` : '';
    return `Kardus no. ${m[1]}${extra}${m[4] || ''}`;
  }],
  [/^架子(\d)$/, (m) => `Rak ${m[1]}`],
  [/^架子(\d)-第([一二三四])層$/, (m) => `Rak ${m[1]} - Tingkat ${LAYERS[m[2]]}`],
  [/^D區架子(\d)$/, (m) => `Rak D${m[1]}`],
  [/^D區架子(\d)-第([一二三四])層$/, (m) => `Rak D${m[1]} - Tingkat ${LAYERS[m[2]]}`],
  [/^📍 (.+)$/, (m) => `📍 ${translate(m[1]) ?? m[1]}`],
  [/^([\d.]+) 包 \/ 可容納 (\d+) 包$/, (m) => `${m[1]} sak / kapasitas ${m[2]} sak`],
  [/^已放 ([\d.]+) 包，可容納 (\d+) 包$/, (m) => `Terisi ${m[1]} sak, kapasitas ${m[2]} sak`],
  [/^顯示更多（還有 (\d+) 筆）$/, (m) => `Tampilkan lagi (${m[1]} lagi)`],
  [/^顯示最新一天（(.+)），點一下看之前的日子$/, (m) => `Menampilkan hari terbaru (${m[1]}), ketuk untuk hari sebelumnya`],
  [/^(\d{2}\/\d{2})（([日一二三四五六])）$/, (m) => `${m[1]} (${WEEKDAYS[m[2]]})`],
  [/^出廠 (.*?) → 回廠(.*)$/, (m) => `Keluar ${m[1]} → Kembali${m[2]}`],
  [/^✏️ 修改今天（(\d+\/\d+)）一樓$/, (m) => `✏️ Ubah lantai 1 hari ini (${m[1]})`],
  [/^試算表上還沒有今天（(\d+\/\d+)）這一欄，要先在電腦版打開一次「原料計算」$/,
    (m) => `Kolom hari ini (${m[1]}) belum ada, buka dulu perhitungan bahan di versi komputer`],
  [/^電腦版的「原料計算」正開著（(.+)），請等那邊關掉再改，不然會被蓋掉$/,
    (m) => `Perhitungan bahan sedang dibuka di komputer (${m[1]}), tunggu ditutup dulu`],
];

/** 原料計算的格子（「一樓　27包+13.5KG(預測)」）：格式固定，逐詞替換 */
const TOKENS = [
  [/一樓/g, 'Lantai 1'],
  [/二樓/g, 'Lantai 2'],
  [/庫存/g, 'Stok'],
  [/\(預測\)/g, '(prediksi)'],
  [/包/g, ' sak'],
];

/** 一段文字的印尼文；不認得就回傳 null（維持原文） */
export function translate(text) {
  const key = String(text).trim();
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(EXACT, key)) return EXACT[key];
  for (const [re, fn] of PATTERNS) {
    const m = key.match(re);
    if (m) return fn(m);
  }
  return null;
}

function skip(el) {
  return !el || el.closest('[data-notr], [translate="no"], script, style, textarea');
}

function translateText(node) {
  if (skip(node.parentElement)) return;
  const data = node.data;
  if (!/[㐀-鿿]/.test(data)) return;
  let out = null;
  if (node.parentElement.closest('[data-tr-tokens]')) {
    out = TOKENS.reduce((s, [re, to]) => s.replace(re, to), data);
  } else {
    const m = data.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const t = translate(m[2]);
    if (t !== null) out = m[1] + t + m[3];
  }
  if (out !== null && out !== data) node.data = out;
}

const ATTRS = ['placeholder', 'aria-label', 'title'];

function translateAttrs(el) {
  if (skip(el)) return;
  for (const name of ATTRS) {
    const value = el.getAttribute(name);
    if (!value) continue;
    const t = translate(value);
    if (t !== null && t !== value) el.setAttribute(name, t);
  }
}

function translateTree(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    translateText(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateAttrs(root);
  root.querySelectorAll('[placeholder], [aria-label], [title]').forEach(translateAttrs);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) translateText(node);
}

let observer = null;

/** 印尼文模式就翻整頁，之後畫面有變動也自動翻 */
export function startTranslating() {
  if (getLang() !== 'id' || observer) return;
  document.documentElement.lang = 'id';
  translateTree(document.body);
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') translateText(record.target);
      else record.addedNodes.forEach(translateTree);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
