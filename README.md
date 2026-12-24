# Actcfx Toolbox

個人開發的網頁小工具與學習整理入口網站，線上網址為 [tool.actcfx.net](https://tool.actcfx.net)。

這個儲存庫是入口網站本身，每個工具都放在 `projects/` 底下作為獨立專案，建置時再合併成單一輸出目錄，並透過 Cloudflare Workers 統一提供靜態網頁與後端 API。

## 收錄專案

| 專案 | 網址路徑 | 說明 |
|---|---|---|
| [旅攜歸](projects/trip/) | `/trip/` | 多人即時同步旅遊行程規劃工具。支援景點池、拖曳排程、自動計算交通時間（Google Routes API 與日本大眾運輸 NAVITIME 備援）、當地原名地點搜尋、互動地圖、住宿與分帳管理、行事曆（`.ics`）訂閱，以及 YAML 與 KML 匯入匯出。 |
| [題目練習](projects/quiz/) | `/quiz/` | 匯入 AI 或自己寫的 Markdown 題目，在網頁上作答和自動批改，再把題目和作答匯出給 AI 檢查。支援單選、多選、填空、問答、數學式與程式碼。資料存在瀏覽器裡，也可以用連結分享題目。 |
| [日語動詞整理](projects/jp-verbs/) | `/jp-verbs/` | 《大家的日本語》動詞整理，收錄 45 課共 448 個動詞，提供自他動詞配對、相關詞對照、分類篩選與課程索引。 |
| [短網址](projects/short-link/) | `/short-link/` | 將網址縮短成 `/s/<代碼>`，需要密碼才能建立與管理，打開短網址則不需要。同時提供題目練習的分享連結。 |

## 架構與技術

- **單一儲存庫多專案架構**：透過 npm workspaces 管理入口網站（`src/`）、各工具專案（`projects/<slug>/`）與共用套件（`packages/shared/`，套件名稱 `@toolbox/shared`）。首頁卡片依照各專案的 `project.json` 自動產生，建置時將入口網站與所有專案合併到 `dist/`。
- **前端技術**：使用 Astro 7、Svelte 5 與 TypeScript 建置，搭配共用的設計系統元件與樣式變數（`@toolbox/shared`），全站使用自行託管的 M PLUS 2 字體，並支援深淺色主題與桌面／手機版面。
- **後端與即時同步**：部署在 Cloudflare Workers，透過 `worker/index.js` 處理所有 `/<slug>/api/*` 與短網址 `/s/*` 請求，其餘路徑直接回傳 `dist/` 靜態檔案。旅攜歸以 Durable Objects（`TripRoom`，搭配 SQLite 儲存）、Yjs 與 IndexedDB 實現離線編輯與多人即時同步，同時提供路線計算、地點搜尋與網址解析、匯率查詢及行事曆訂閱端點。短網址與分享的題目存放在另一個 Durable Object（`LinkStore`）。
- **環境與版本管理**：正式環境（`actcfxtoolbox`，對應 `main`）與測試環境（`actcfxtoolbox-alpha`，對應 `alpha`）分別部署至獨立的 Cloudflare Worker，各自擁有獨立的 Durable Object 資料。推送至 `main`、`alpha` 或 `beta` 時，由 GitHub Actions（`.github/workflows/release-tag.yml`）自動建立版本 Git 標籤。

## 本機開發

### 環境需求

- Node.js `22.23.4` 以上

### 安裝與啟動

```bash
npm install
npm run dev
```

`npm run dev` 會同時啟動入口網站、所有專案的開發伺服器，以及 `wrangler dev` 後端 API，全部在 <http://localhost:3006/>。加上 `-- --host` 可以讓其他裝置連線。如果只需要開發單一工具，可以加上專案名稱來節省記憶體：

```bash
npm run dev -- trip
```

### 選用環境變數

未設定時，網站與基本排程功能仍可正常運作；若要在本機啟用旅攜歸的完整地圖、地點搜尋與路線計算，或登入短網址，請建立以下檔案（均已列於 `.gitignore`，不會進入 Git）：

- **根目錄 `.dev.vars`**（參考 [`.dev.vars.example`](.dev.vars.example) 與 [`wrangler.toml`](wrangler.toml)）：
    - `GOOGLE_MAPS_SERVER_KEY`：伺服器端使用的 Google Maps 金鑰，需啟用 Routes API 與 Places API (New)。
    - `NAVITIME_RAPIDAPI_KEY`：日本大眾運輸路線備援使用的 NAVITIME Route（totalnavi）RapidAPI 金鑰。
    - `SHORT_LINK_PASSWORD`：短網址的密碼。
- **`projects/trip/.env`**（參考 [`projects/trip/.env.example`](projects/trip/.env.example)）：
    - `PUBLIC_GOOGLE_MAPS_KEY`：瀏覽器端互動地圖使用的金鑰，僅需啟用 Maps JavaScript API 並限制 HTTP referrer。

## 常用指令

| 指令 | 說明 |
|---|---|
| `npm run dev` | 啟動入口網站、所有專案開發伺服器與 `wrangler dev` 後端 API |
| `npm run dev:hub` | 只啟動入口網站的開發伺服器 |
| `npm run build` | 建置入口網站與所有專案，並合併輸出至 `dist/` |
| `npm run preview` | 預覽 `dist/` 的靜態建置結果（需要測試 API 時請執行 `npm run build && npx wrangler dev`） |
| `npm test -w @toolbox/trip` | 執行旅攜歸的 Vitest 單元測試 |
| `npm test -w @toolbox/quiz` | 執行題目練習的 Vitest 單元測試 |
| `npm test -w @toolbox/short-link` | 執行短網址的 Vitest 單元測試 |
| `npm run new <slug> [標題]` | 在 `projects/<slug>/` 建立新專案樣板 |
| `npm run og` | 重新產生 1200×630 連結預覽圖至 `public/og/`（需先安裝 Playwright Chromium） |
| `npm run icons` | 從 `assets/favicon.svg` 和 `assets/icon.svg` 重新產生分頁與主畫面圖示 |
| `npm run version:show` | 顯示目前分支計算出的版本號 |

## 目錄結構

```text
src/                入口網站頁面（首頁、404）、版型與樣式
public/             靜態資源（網站圖示、web manifest、Open Graph 預覽圖）
projects/           各獨立工具專案（trip、quiz、jp-verbs、short-link）
packages/shared/    共用元件（components/）、設計變數、圖示、版本計算與開發外掛（@toolbox/shared）
worker/             Cloudflare Worker 入口，依 /<slug>/api/* 分派後端 API，並處理短網址 /s/*
scripts/            多專案開發、建置、新增專案、圖示、預覽圖與版本發布腳本
docs/USAGE.md       全站的維護、架構約定與 Cloudflare 部署說明（各專案的說明在 projects/<slug>/docs/）
wrangler.toml       Cloudflare Workers（正式版與 alpha 版）與 Durable Objects 設定
```

## 維護與部署說明

設計入口網站或工具介面時，請參閱[全站設計規範](docs/DESIGN.md)。

更詳細的新專案約定、Cloudflare Workers（正式版與 alpha 版）部署步驟、版本標籤規則與連結預覽圖產生方式，請參閱 [docs/USAGE.md](docs/USAGE.md)。
