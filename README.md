# 桃園市新屋區石磊里｜里民服務平台（第一階段）

本專案提供：
- 公開首頁、通報表單、公開案件列表、案件查詢、案件地圖
- Supabase 資料庫 SQL、RLS、照片 Storage bucket
- Edge Function：安全建立案件（案件編號由資料庫產生）
- Leaflet + OpenStreetMap 地圖

## 部署前準備
1. 建立 Supabase 專案。
2. 在 Supabase SQL Editor 執行 `supabase/schema.sql` 全文。
3. 在 Supabase Dashboard → Storage 確認已建立 `report-photos` bucket（SQL 會建立）。
4. 部署 Edge Function `submit-report`，並設定環境變數：
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ALLOWED_ORIGIN`：正式 GitHub Pages 網址，例如 `https://你的帳號.github.io`
5. 在 Supabase → Project Settings → API 複製 Project URL 和 anon/public key。
6. 將 `js/config.js` 的 `SUPABASE_URL`、`SUPABASE_ANON_KEY` 填入。
7. 將整個專案內容上傳 GitHub repository，GitHub → Settings → Pages → Deploy from a branch，選 `main` / `/ (root)`。
8. 部署 Edge Function：
   ```bash
   supabase functions deploy submit-report
   supabase secrets set ALLOWED_ORIGIN=https://你的帳號.github.io
   ```
   Supabase CLI 部署時會自動提供 `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`。
9. 在 `js/config.js` 將 `FUNCTION_URL` 設為：
   `https://你的專案代碼.supabase.co/functions/v1/submit-report`

## 重要安全說明
- 前台只能讀取 `public_reports`、`public_report_photos`、`public_report_updates` 等公開 View；不授予匿名使用者讀取 `reports` 個資主表的權限。
- 案件新增透過 Edge Function 使用 service role key，該金鑰只存在 Supabase Edge Function Secrets，絕不可放進 GitHub。
- Storage 照片目前屬公開案件照片，請提醒通報人不要上傳含人臉、車牌、住家門牌、個人文件等敏感內容。第一版照片 bucket 為公開讀取。
- 第一階段沒有 CAPTCHA、簡訊驗證或 LINE 綁定；正式對外宣傳前，建議加入 CAPTCHA / rate limit 及 LINE 綁定驗證。
- 里長後台尚未在第一階段開放。資料表及 RLS 已預留管理員角色、處理紀錄和內部備註。

## 目前案件狀態
`待確認`、`已受理`、`處理中`、`已轉交權責單位`、`已完成`、`暫無法處理`。
第一階段公開列表以「待確認」為預設；後續由管理後台更新。

## 地圖
使用 Leaflet 與 OpenStreetMap 公開圖磚。請遵守 OpenStreetMap tile usage policy；若流量增加，應改用合適的地圖服務或自架圖磚。
\n\n## 地址自動帶入更新\n通報頁面定位或手動點選地圖後，會使用 OpenStreetMap Nominatim 反向地理編碼查詢地址，並填入「問題地點」欄位。地址可手動修改；若服務無回傳或網路失敗，仍可自行輸入。此服務可能無法精確到門牌，請送出前確認。\n