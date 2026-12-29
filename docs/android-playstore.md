# MiBand Pulse Google Play Store 上架與審核實戰手冊

本文件彙整 MiBand Pulse（`dev.cmwang.mibandpulse`）在 Google Play Console 送審所需的簽章 AAB 建置、Nightly Internal Testing 自動上傳、商店素材、中英文文案、資料安全表單（Data Safety）與健康應用程式聲明（Health Apps Declaration）。

---

## 1. 專案內已備妥的合規項目與素材

- **Play Store 簽章 AAB（自動關閉檢查更新與外部贊助，保留目前版本號顯示）**：
  - `.github/workflows/mobile.yml` 在每次推送 `main`（偵測到 `ANDROID_KEYSTORE_*` Secrets 時）、每次 `v*` Release Tag 以及手動 `workflow_dispatch`（`playstore_release=true`）時，都會以 `npm run build:mobile:playstore`（`VITE_DISTRIBUTION_CHANNEL=playstore`）建置並簽署產出 `miband-pulse-<version>-playstore.aab`，並驗證產物不含 `paypal.com`、`api.github.com` 或 GitHub Releases 網址。
  - **Nightly 自動推送至 Google Play Internal testing**：`.github/workflows/playstore-nightly.yml` 會在 `mobile.yml` 於 `main` 分支 `push` 成功後自動下載 `miband-pulse-android-aab`，並透過 `scripts/upload-play-internal.mjs` 上傳至 `internal` 測試軌道（不碰 Production）。需設定 Secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` 與 Variable `AUTO_PLAYSTORE_NIGHTLY = true`。
- **最小權限與安全強化**：
  - `AndroidManifest.xml` 僅宣告 `INTERNET`、`ACCESS_NETWORK_STATE` 與選用之 `ACCESS_COARSE_LOCATION`（僅在手動開啟戶外跑步溫濕度補償時請求，四捨五入至 0.1°），並設定 `android:allowBackup="false"` 與 `android:usesCleartextTraffic="false"`。
  - 小米帳密與 Token 以 `AndroidKeyStore` AES-256-GCM 加密存於本機；健康數據僅存於本機 SQLite。
  - 首頁未登入時提供「試用範例資料」模式（本機記憶體合成數據，不觸碰 SQLite／Keychain／統計），方便新使用者與審核員立即體驗。
- **商店視覺素材**（可透過 `npm run playstore:assets` 重新產生）：
  - `docs/screenshots/playstore/app-icon-512.png`（`512×512` 滿版無透明角 PNG）
  - `docs/screenshots/playstore/feature-graphic-1024x500.png`（`1024×500` 繁體中文）
  - `docs/screenshots/playstore/feature-graphic-en-1024x500.png`（`1024×500` English）
  - `docs/screenshots/playstore/phone/` 與 `phone-en/`（`1242×2208`，9:16 比例，符合 Play 精選推薦最低 1080 px 規格）
  - `docs/screenshots/playstore/tablet/`（`1920×1200`）
- **官方合規網址**：
  - 隱私權政策：`https://cmwang.dev/miband-pulse/privacy.html`
  - 使用條款：`https://cmwang.dev/miband-pulse/terms.html`
  - 技術支援：`https://cmwang.dev/miband-pulse/support.html`

---

## 2. Main Store Listing（商店資訊文案）

### 繁體中文（台灣 `zh-TW`）

- **應用程式名稱（30 字內）**：`MiBand Pulse`
- **簡短說明（80 字內）**：
  `免費開源的小米手環分析工具：恢復度、夜間 HRV、60 天基準、異常雷達、睡眠深度與運動負荷。`
- **完整說明**：
  ```text
  MiBand Pulse 是一款免費、無廣告、免訂閱且開源的第三方小米手環健康與訓練趨勢分析工具（支援搭配官方 Mi Fitness 同步之 Xiaomi Smart Band 8 / 9 / 10 / 11 等裝置）。

  【核心功能】
  • 恢復度、負荷與睡眠評分：結合夜間 HRV、靜息心率與睡眠表現，每日提供清楚的恢復狀態與目標負荷建議。
  • 60 天個人基準與身體異常雷達：持續比對靜息心率、夜間 HRV、睡眠血氧中位數與呼吸頻率，當多項指標偏離個人基準時及早提醒休息。
  • 睡眠深度與午睡紀錄：完整呈現深睡、淺睡、REM、清醒、入睡耗時、夜醒次數與日間小睡。
  • 訓練負荷與心肺體能：追蹤每週運動負荷、心率區間、估算 VO₂ max 與有氧效率趨勢，並支援選用戶外跑步溫濕度補償。
  • 跨時區旅行保護與自律神經壓力：自動偵測時區變化並在適應期保護恢復度基準。
  • 本機隱私優先：直接連線小米官方端點，帳密以 AndroidKeyStore AES-256-GCM 加密保存於本機（停用雲端備份），健康數據僅存本機 SQLite，絕不經由開發者伺服器。
  • 免登入先體驗：首次開啟即可點選「試用範例資料」完整瀏覽所有圖表與功能。

  【免責聲明】
  MiBand Pulse 僅供日常健康與健身趨勢參考，並非醫療器材，不得用於診斷、治療或預防任何疾病。本專案為獨立第三方開源應用程式，與小米公司無關。
  ```

### English (`en-US`)

- **App name**：`MiBand Pulse`
- **Short description（80 chars max）**：
  `Free, open-source Mi Band companion for Recovery, HRV, Sleep & Strain tracking.`
- **Full description**：
  ```text
  MiBand Pulse is a free, ad-free, open-source third-party wellness and fitness analytics app for Xiaomi Smart Band wearables synced via Mi Fitness (including Smart Band 8, 9, 10, and 11).

  Key Features:
  • Daily Recovery, Strain & Sleep Scores: Combines overnight HRV, resting heart rate, and sleep stages into clear daily readiness and target strain guidance.
  • 60-Day Personal Baseline & Health Monitor: Tracks shifts across resting HR, overnight HRV, median SpO₂, and breath rate against your own baseline.
  • Sleep Depth & Naps: Deep, light, REM, awake stages, sleep latency, awakenings, and daytime naps.
  • Training Load & Cardio Fitness: Weekly strain balance, heart-rate zones, estimated VO₂ max, and aerobic efficiency trends, with optional outdoor running weather heat/humidity adjustment.
  • Travel & Timezone Protection: Detects timezone shifts and adapts recovery baselines during jet-lag recovery.
  • Privacy-First & On-Device: Connects directly to official Xiaomi endpoints with zero developer relay server. Credentials are encrypted in AndroidKeyStore (cloud backup disabled) and health metrics stay strictly in on-device SQLite.
  • Try Sample Data: Tap "Try Sample Data" on launch to explore every chart and view before connecting an account.

  Disclaimer:
  MiBand Pulse is strictly a general wellness and fitness tool, not a medical device, and is not intended to diagnose, treat, cure, or prevent any disease. Not affiliated with Xiaomi Inc.
  ```

---

## 3. App Content & Data Safety 對照

- **Privacy Policy**：`https://cmwang.dev/miband-pulse/privacy.html`
- **Ads**：No
- **App access**：All or some functionality is restricted → 說明同步需使用本人小米 Mi Fitness 帳號（新裝置可能觸發小米 OTP／驗證碼），審核員可直接點擊首頁 **「Try Sample Data / 試用範例資料」** 立即完整體驗所有頁面與圖表。
- **Health apps**：Activity & fitness、Sleep management、Stress management / relaxation（非醫療器材、非臨床診斷）。
- **Content rating (IARC)**：Reference, News, or Educational / Utility / Health & Fitness（無 UGC、無廣告）→ 全年齡（Everyone / 3+）。
- **Target audience**：18 and over（避免觸發兒童政策審查）。
- **Data Safety**：
  - Collected = Yes, Encrypted in transit = Yes, Shared = No
  - Account creation：My app does not allow users to create an account
  - **Location → Approximate location**：Collected = Yes, Optional = Yes, Purpose = App functionality（選用天氣補償，0.1° 網格送至 Open-Meteo）
  - **App activity → App interactions**：Collected = Yes, Optional = Yes, Purpose = Analytics（Umami，設定可關閉）
  - **App info and performance → Diagnostics**：Collected = Yes, Optional = Yes, Purpose = Analytics, App functionality
  - **Device or other IDs**：Collected = Yes, Optional = Yes, Purpose = Analytics（本機隨機安裝 UUID）
