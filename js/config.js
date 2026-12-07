// 網頁版（手機 App）的設定。
//
// CLIENT_ID：Google Cloud 上「網頁應用程式」類型的 OAuth 用戶端 ID
//   （跟電腦版用的 client_secret_*.json 不是同一個，那個是「電腦版應用程式」類型，
//    瀏覽器不能用）。建立方式見 webapp/README.md。
//   這個 ID 本來就會出現在網頁原始碼裡，不是密碼，放在這裡沒有問題。
//
// SPREADSHEET_ID：跟電腦版 constants.py 的 SPREADSHEET_ID 是同一份試算表。
export const CONFIG = {
  CLIENT_ID: '59642758242-k68mfl8agpla1tdnr07svpu3rde20fl2.apps.googleusercontent.com',
  SPREADSHEET_ID: '1UQ280qIezYruFF3Hw-g48TuU4xIGF64jVdeWG2MCYD0',
};
