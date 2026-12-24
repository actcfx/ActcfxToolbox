# 使用說明（維護用）

這個 repo 是入口網站（首頁、404、網站圖示、連結預覽圖）。每個工具是 `projects/<slug>/` 底下的一個獨立專案，網址是 `/<slug>/`。建置時，入口網站和全部專案合併成同一個 `dist/`，所以部署時只要部署這個 repo。

入口網站和專案目前都用 [Astro](https://docs.astro.build/) 建置，互動元件用 [Svelte](https://svelte.dev/)。專案之間用 [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces) 管理，共用一個 `node_modules/`。需要 Node 22.23.4 以上，第一次使用先跑 `npm install`。

## 架構

- 入口網站：`src/`、`public/`、根目錄的 `astro.config.mjs`。
- 專案：`projects/<slug>/`，每個專案有自己的 `package.json`、`astro.config.mjs`（`base: "/<slug>/"`）和 `project.json`（首頁卡片資訊）。
- 共用的部分：`packages/shared/`（套件名稱 `@toolbox/shared`），包括 `PageMeta.astro`（`<head>` 的圖示與連結預覽標籤）、`site.json`（網站名稱與副標）、共用元件（`components/`）和開發工具。
- 元件放在使用它的地方：共用元件在 `packages/shared/components/`，專案專用的在 `projects/<slug>/src/components/`，入口網站的在 `src/components/`。專案只引用自己的檔案和 `@toolbox/shared`，不引用其他專案或入口網站。
- 網站圖示和連結預覽圖只放在入口網站的 `public/`，專案用絕對路徑（`/favicon.svg`、`/og/<slug>.png`）引用。

每個專案只要符合下面的約定，就可以被入口網站建置和部署，不管它用什麼工具做：

1. 在專案資料夾執行 `npm run build`，會把靜態檔案輸出到專案自己的 `dist/`。
2. 輸出的檔案假設網址在 `/<slug>/` 底下（Astro 用 `base`，Vite 用 `base`，其他工具也有類似設定）。
3. 在專案資料夾執行 `npm run dev -- --port <埠號> --host 127.0.0.1`，會開一個開發伺服器，所有網址（包括原始碼和 WebSocket）都以 `/<slug>/` 開頭。
4. 有 `project.json`（`title`、`description`、`date`、`tags`、`hidden`、`private`）。

所以之後可以：

- 改用其他工具：例如換成 Vite + Svelte 或純 HTML，只要符合上面的約定。
- 拆成獨立的 repo：把 `projects/<slug>/` 換成 git submodule（`git submodule add <repo網址> projects/<slug>`）。這時 `@toolbox/shared` 要改成從 git 或 npm 安裝，Cloudflare 的建置也要打開 submodule。

## 指令

| 指令 | 用途 |
|---|---|
| `npm run dev` | 開入口網站、全部專案的開發伺服器和後端 API（`wrangler dev`），存檔後自動更新（見下面「開發伺服器」） |
| `npm run dev -- jp-verbs` | 只開入口網站和指定的專案（可以列多個） |
| `npm run dev -- --host` | 讓同一個網路的其他裝置也能連 |
| `npm run dev:hub` | 只開入口網站 |
| `npm run build` | 建置入口網站和全部專案，合併到 `dist/` |
| `npm run build -- jp-verbs` | 只重新建置指定的專案，其他專案沿用上次的 `projects/<slug>/dist/` |
| `npm run preview` | 預覽 `dist/` 的建置結果（包括全部專案） |
| `npm run new <slug> [標題]` | 建立新專案 `projects/<slug>/` |
| `npm run icons` | 從 `assets/favicon.svg` 和 `assets/icon.svg` 重新產生網站圖示 |
| `npm run og` | 重新截取連結預覽圖 `public/og/*.png`（頁面最上方的內容改了之後執行） |

## 開發伺服器

`npm run dev` 只用一個埠號（根目錄 `package.json` 的 `devPort`，目前是 3006），網址和部署後相同：入口網站在 `/`，專案在 `/<slug>/`。加上 `--host` 時，其他裝置可以用終端機列出的 IP 網址、這台電腦的名稱（例如 `home.local`）或 Tailscale 名稱（`*.ts.net`）打開。

瀏覽器的資料（localStorage、IndexedDB）跟著埠號走，所以不要修改 `devPort`，否則會看不到原本的資料。埠號被占用時，會往後找空的，並在終端機提醒。

入口網站和每個專案仍然各有一個開發伺服器，但是只在這台電腦內部使用。[scripts/dev.mjs](../scripts/dev.mjs) 依網址的第一段，把請求（包括 WebSocket）轉給負責的伺服器：

| 網址 | 負責的伺服器 |
|---|---|
| `/<slug>/api/*`、`/s/<代碼>` | 後端 API（`wrangler dev`） |
| `/<slug>/*` | 那個專案 |
| 其他 | 入口網站 |

- 後端 API 的埠號是 `package.json` 的 `devApiPort`（目前是 4000）。旅攜歸的 plugin 直接連到這個埠號，所以不要修改。只有這台電腦連得到。
- Astro 開發時的原始碼網址（`/src/`、`/@vite/`）原本沒有專案的前綴，會互相衝突。`packages/shared/dev/links-integration.mjs` 讓它們以 `/<slug>/` 開頭，只在開發時載入。
- 每個開發伺服器大約占 400 到 700 MB 的記憶體。專案多了以後，用 `npm run dev -- <slug>` 只開正在改的專案。

## 查看元件來自哪裡（Svelte Inspector）

`npm run dev` 開的開發伺服器會打開 Svelte Inspector（`scripts/dev.mjs` 設定環境變數 `SVELTE_INSPECTOR_TOGGLE`）：

1. 在頁面上按一下 Cmd+X（Linux 和 Windows 是 Super 鍵或 Windows 鍵 + X），打開檢查模式。
2. 把滑鼠移到元素上，會顯示那個 Svelte 元件的檔案和行數，例如 `packages/shared/components/base/Button.svelte:42`。路徑開頭是元件屬於哪個套件或專案，`base`、`composite` 是基礎元件或組合元件。
3. 點一下或按 Enter，在編輯器裡打開那個檔案；方向鍵上、下移到外層或內層的元件。
4. 按 Esc 或再按一次 Cmd+X 關掉。按住 Cmd+X 不放時，放開就會關掉。

只看得到 Svelte 元件（`.astro` 元件看不到），也不會出現在 `dist/` 或部署的網站上。要換按鍵：`SVELTE_INSPECTOR_TOGGLE=control-shift npm run dev`。單獨在專案資料夾開伺服器時沒有這個工具。

## 字體

全站使用 [M PLUS 2](https://fonts.google.com/specimen/M+PLUS+2)（套件 `@fontsource-variable/m-plus-2`，字型檔跟著網站一起部署，不連 Google）。字型檔依字元範圍切成很多小檔，瀏覽器只下載頁面用到的部分。M PLUS 2 沒有的字（例如「值」「啟」「夠」「查」）會改用後面列的系統字體。

## 網站圖示與連結預覽

- 修改圖示原始檔後，執行 `npm run icons` 重新產生 `public/` 內的圖示。
    - 分頁使用 `assets/favicon.svg`，將狐頭放大 25%，略微縮小尾巴，方便在小尺寸下辨認。輸出為 `favicon.svg` 和 `favicon.ico`（16、32、48 px）。
    - 主畫面使用 `assets/icon.svg` 的蜷睡北極狐。輸出為 `apple-touch-icon.png`、`icon-192.png` 和 `icon-512.png`（淺灰底滿版方形，系統會自己裁成圓角）。
- 連結預覽圖（Open Graph，1200×630）由 `npm run og` 產生：先建置入口網站和全部專案。首頁（`public/og/site.png`，404 也用這張）和旅攜歸（`public/og/trip.png`）是深色的空物件示意圖：文字都換成色條，只在頂欄保留網站圖示（`assets/favicon.svg`）和標題。其他專案用 Chromium 截取網頁最上方 1200×630 的畫面（深色模式）。截圖時會暫時將字體覆寫為 `PingFang TC`（Linux 環境退回 `Noto Sans CJK TC`），避免缺字造成字體混排；網站本體維持使用 M PLUS 2。這些圖會進 git，因為 Cloudflare 建置時沒有瀏覽器可以產生它們。改了頁面最上方的內容或旅攜歸版面後，記得重跑。
- `npm run og` 需要 Playwright 的 Chromium，第一次先跑 `npx playwright install chromium`。
- 各頁面的 `<head>` 標籤由 `packages/shared/PageMeta.astro` 產生。預覽圖要完整網址，網域設定在每個 `astro.config.mjs` 的 `site`：預設是 `https://tool.actcfx.net`，建置時有環境變數 `SITE_URL` 就用它（alpha 版用）。

## 上架新專案

1. 執行 `npm run new <slug> [標題]`，會建立 `projects/<slug>/`（`project.json`、`package.json`、`astro.config.mjs`、`src/pages/index.astro`），並執行 `npm install` 把新專案連結到 `node_modules/`。
   - 網址會是 `你的網域/<slug>/`。slug 用小寫英數和 `-`，不能和入口網站的頁面同名。
   - 專案裡的連結：回首頁用 `/`；專案內的網址要加上 `/<slug>/`，或用 Astro 的 `import.meta.env.BASE_URL`。
   - 需要互動的部分寫成 Svelte 元件（`.svelte`）。圖片等不需要處理的檔案放在專案的 `public/`。
2. 填寫 `project.json`（首頁卡片資訊）：
   ```json
   {
     "title": "日語動詞整理",
     "description": "首頁卡片上的一句話介紹",
     "date": "2026-11-23",
     "tags": ["日語", "學習"],
     "hidden": false
   }
   ```
   - 首頁依 `date` 排序，新的在前。
   - `hidden: true`：網址仍然打得開，但首頁不列出。
   - `private`（可以不寫）：只有自己使用的專案，值是檢查密碼的 API，例如短網址的 `"api/links"`（`GET /<slug>/api/links`，header 是 `Authorization: Bearer <密碼>`，密碼先用 `encodeURIComponent` 編碼）。首頁把它排在最後，卡片顯示「尚未開放」，點了這幾個字才輸入密碼。登入後密碼記在那台裝置，卡片變回一般的樣子。這只是不讓別人注意到，真正的檢查要寫在專案的 worker。
   - 資料夾名稱用 `_` 開頭（例如 `projects/_draft`）：不建置，可當草稿。
3. 執行 `npm run og` 產生這個專案的連結預覽圖。有 `private` 的專案不會產生，`PageMeta` 的 `image` 用首頁的 `/og/site.png`。
4. `git push`，Cloudflare 會自動部署。

**修改專案**：改 `projects/<slug>/` 裡的檔案，然後 push。
**修改首頁**：網站名稱與副標在 `packages/shared/site.json`；首頁在 `src/pages/index.astro`；404 在 `src/pages/404.astro`；共用版型在 `src/layouts/Site.astro`；樣式在 `src/styles/home.css`。

**旅攜歸**（`projects/trip/`）：
- 應用程式唯一入口在 `/trip/`（`src/pages/index.astro`），介面元件位於 [src/components](../projects/trip/src/components/)，資料和互動邏輯在 `src/design/`：共用設計 token 與元件來自 `@toolbox/shared`、畫面資料的型別 `types.ts`、標籤的文字和顏色 `tags.ts`、將資料整理成卡片的邏輯 `timeline.ts`、元件總覽用的範例資料 `sample.ts`（正式的畫面不使用）、元件匯出入口 `ui/`、桌面版 `Desktop.svelte`、手機版 `Phone.svelte`。寬度 760px 以下用手機版，網址加 `?layout=phone` 或 `?layout=desktop` 可以強制指定；目前不保留舊版與 v1 相容層。
- 網址：`/trip/` 是首頁，列出這台裝置上的旅程，不會自動打開旅程或建立範例。`#/t/<localId>` 打開這台裝置上的旅程，`#/k/<key>` 打開共用的旅程。首頁是 [TripHome.svelte](../projects/trip/src/components/composite/TripHome.svelte)，建立旅程的表單是 [TripForm.svelte](../projects/trip/src/components/composite/TripForm.svelte)，網址和畫面的切換在 `src/design/state/session.ts`。
- 元件：介面專用元件從 `src/design/ui/index.ts` 引入，共用元件來自 `packages/shared/`。共用元件在 `/components/shared/`，旅攜歸元件在 `/components/trip/`（入口網站的 `src/pages/components/[scope].astro`、[共用範例](../src/components/composite/Catalog.svelte)、[旅攜歸範例](../projects/trip/src/components/composite/Catalog.svelte)）。
- 資料格式在 `src/lib/schema.ts`（zod，`schemaVersion: 2`）。同一份定義用在 YAML 匯入匯出（`src/lib/yaml.ts`）、Yjs 文件（`src/lib/ydoc.ts`）和 `trip.schema.json`（建置時由 `src/pages/trip.schema.json.ts` 產生）。改格式時，記得一起改給 AI 的說明（`src/lib/ai.ts`）和範例行程（`src/lib/sample.ts`）。
- 行程、子行程和交通的時間從開始的那一天往上加：隔天 01:30 存成 `"25:30"`，最多到 `"29:59"`。住宿、`startTime` 和 `dayStart` 只用 `"00:00"` 到 `"23:59"`。畫面用 30 小時制或 24 小時制顯示，由 `src/design/clock.svelte.ts` 轉換，設定存在這台裝置的 localStorage（`trip-clock`）。
- 畫面資料由 `src/design/docAdapter.ts` 從儲存的資料轉換，型別在 [types.ts](../projects/trip/src/design/types.ts)。時間長度（停留、排隊、提前到、交通）都存成分鐘數，顯示時才用 `durText`、`travelText` 轉成文字，不從文字反推數字。範例行程的畫面內容記錄在 `tests/view-format.test.ts` 的 snapshot；畫面內容真的要改時，用 `npm test -w @toolbox/trip -- -u` 更新。
- 行程狀態在 [src/design/state/](../projects/trip/src/design/state/)，畫面元件統一從 `src/design/order.svelte.ts` 引入。引用方向只能由上往下，上面的檔案不引用下面的檔案：
    - `base.svelte.ts`：目前打開的行程，以及讀寫 Yjs 文件的小工具。
    - `travelSync.svelte.ts`：查詢交通時間、快取和寫回結果。
    - `view.svelte.ts`：給畫面讀取的資料。
    - `session.ts`：首頁和旅程的切換、建立、移除、共用、快照和復原。
    - `expenses.ts`、`places.ts`：分帳、地點搜尋。
    - `items.ts`、`stays.ts`、`pool.ts`、`travelEdit.ts`：每天的行程、住宿、景點池、交通編輯。
    - `dragPreview.ts`：拖曳時的預覽。
- 編輯流程（打開、儲存、取消、刪除、放回景點池、交通編輯）在 `src/design/editFlow.svelte.ts`，電腦版和手機版共用；面板的樣子、手勢和拖曳留在 `Desktop.svelte` 和 `Phone.svelte`。
- 每個修改都是一個 Yjs transaction，並寫一筆變更紀錄。行程和景點池的修改在 `src/design/state/`；成員、花費、匯率和 YAML 匯入使用 `src/lib/ops.ts`。時間推算在 `schedule.ts`，住宿在 `stays.ts`，分帳在 `split.ts`，旅途中的提醒在 `timeline.ts` 和 `alerts.ts`，行事曆在 `ics.ts`，地圖網址和 KML 在 `links.ts`。
- 資料先存在瀏覽器的 IndexedDB；在伺服器建立的行程（Durable Object `TripRoom`，`projects/trip/worker/room.ts`）用 WebSocket 即時同步，並每 10 分鐘（有修改時）存一次快照。WebSocket 3 秒內沒有完成同步時（例如 AI 聊天服務內建的瀏覽器不能用 WebSocket），會改用 HTTP（`/trip/api/room/<id>/state`）讀一次目前的內容，WebSocket 會繼續重試。可編輯 key 和唯讀 key 只把 SHA-256 存在伺服器上。
- Google Maps：瀏覽器用的 key 放在 `projects/trip/.env` 的 `PUBLIC_GOOGLE_MAPS_KEY`（範本 `.env.example`；僅需啟用 Maps JavaScript API，並限制 HTTP referrer）。伺服器用的 key 見上面的「祕密值」（需啟用 Routes API 與 Places API (New)，負責路線計算、地點搜尋與網址解析）。沒有 key 時，地圖會改用真實經緯度等比例投影並提供地點清單與 Google／Apple 地圖連結，交通時間用直線距離估計。
- MCP（讓 AI 應用程式讀取行程）：端點是 `POST /trip/api/mcp`，程式在 [mcp.ts](../projects/trip/worker/mcp.ts)，使用官方 SDK `@modelcontextprotocol/server`。只支援在伺服器建立的行程（雲端共用），只有讀取的工具：`get_trip`（整個行程的摘要或完整 YAML）、`get_day`（一天的細節）、`get_pool`（景點池）。時間和「來不及」「勉強」用畫面的 `docToDesignView` 和 `buildDay` 計算，所以和畫面上一樣。
    - 目前只能在本機使用：正式的網站要等 OAuth 授權頁完成才開放，在那之前回傳 404。
    - 在 Claude Code 使用：先執行 `npm run dev`，再安裝 [plugin](../projects/trip/plugin/)：`/plugin marketplace add <這個 repo 的路徑>`、`/plugin install trip@actcfx-toolbox`、`/reload-plugins`。安裝時填 MCP 網址（終端機列出的後端 API 網址，後面加上 `/trip/api/mcp`）和行程 key。之後要換行程或埠號，用 `/plugin configure trip@actcfx-toolbox`。
    - 其他 AI 應用程式：網址相同，header 填 `Authorization: Bearer <key>`。
    - key 是分享連結 `#/k/` 後面的 `<tripId>.<secret>`，可編輯和唯讀的都可以；不接受放在網址裡的 key。
- 匯率：「更新匯率」由 Worker 向 open.er-api.com（ExchangeRate-API 的免費版）取得，快取 12 小時。歐洲央行的匯率沒有新台幣，所以沒有使用。
- 測試：`npm test -w @toolbox/trip`（單元測試，vitest）。後端同步測試是 `projects/trip/tests/e2e/sync-api.mjs`，MCP 測試是 `projects/trip/tests/e2e/mcp-api.mjs`（都需要 `npx wrangler dev`），介面與互動的端對端測試在 `projects/trip/tests/design/`，用 `lib/open.cjs` 從首頁進入旅程。測試時可以在網址加上 `?now=2027-03-01T15:45`，用行程時區的這個時間模擬旅途中。

**題目練習**（`projects/quiz/`）：
- 匯入 Markdown 題目，在網頁上作答、批改，再把題目和作答匯出給 AI 檢查。題目和作答都存在瀏覽器的 localStorage（`quiz:list`、`quiz:answers:<id>`），清除瀏覽器資料就會消失，也不會同步到其他裝置。
- 網址是 `/quiz/`，打開一份題目時是 `/quiz/#/<id>`，打開分享連結時是 `/quiz/#/s/<代碼>`。
- 分享：在對話框按「複製連結」時，才把題目（包括答案，不包括作答）存到伺服器，連結是 `/s/<代碼>`。對方按「加入並作答」後，題目才存進對方的瀏覽器。後端在短網址專案，限制見下面的「短網址」。
- 元件在 [src/components/composite](../projects/quiz/src/components/composite/)：入口 `QuizApp.svelte`、題目清單 `QuizList.svelte`、匯入 `ImportForm.svelte`、作答畫面 `QuizAnswer.svelte`、一題 `QuestionBlock.svelte`、匯出 `ExportForm.svelte`、分享 `ShareForm.svelte`、打開分享連結 `SharedQuiz.svelte`、題目摘要 `QuizSummary.svelte`。元件總覽在 `/components/quiz/`。選項使用共用元件 `ChoiceRow`。
- 資料邏輯在 [src/lib](../projects/quiz/src/lib/)：讀取題目 `quiz.ts`、批改 `grade.ts`、匯出 `export.ts`、把 Markdown 和數學式（KaTeX）轉成 HTML `render.ts`、儲存 `storage.ts`、分享 `share.ts`。`quiz.ts`、`grade.ts` 和 `export.ts` 不使用瀏覽器的功能，之後做 MCP 時可以在 Worker 裡使用。
- 題目格式（給 AI 的說明在 `guide.ts`，改格式時要一起改）：
    ````md
    # 題目的名稱

    ## 單選題
    - (x) 正確的選項
    - ( ) 其他選項

    ## 多選題
    - [x] 正確的選項
    - [ ] 其他選項

    ## 填空題，$1 + 1 =$ ____，日文的讀音是 ____。

    ### 答案
    1. 2
    2. に / ニ

    ## 問答題

    ### 答案
    參考解答
    ````
    - 每一題用 `##` 開頭。沒有選項也沒有 `____` 的題目是問答題。
    - 答案可以不寫。沒有答案的題目不能自動批改，只能匯出給 AI 檢查。
    - 填空題的答案每格一行，格數要和題目相同。不同的正確說法用 ` / ` 分開，批改時全部接受，畫面只顯示第一個。
- 批改規則：比對時忽略空白、全形和半形的差別，以及最後的句號。填空題每格算一個結果，其他題型每題算一個。多選題要全部選對才算答對。顏色的意思在整個專案都相同：

    | 顏色 | 結果 |
    |---|---|
    | 綠色 | 答對，或問答題和參考解答相同 |
    | 藍色 | 問答題和參考解答不同，不代表答錯 |
    | 紅色 | 答錯 |
    | 黃色 | 沒有作答，或多選題該選卻沒有選的選項 |

- 範例題目是 `src/data/sample.md`，元件總覽和測試用的是 `src/data/catalog.md`。兩份都附有答案，部署後任何人都看得到。
- 測試：`npm test -w @toolbox/quiz`（單元測試，vitest）。瀏覽器測試是 `npm run build -- quiz && node projects/quiz/tests/e2e/answer.cjs [截圖資料夾]`。匯出的內容真的要改時，用 `npm test -w @toolbox/quiz -- -u` 更新 snapshot。

**短網址**（`projects/short-link/`）：
- 把任何 http 或 https 網址縮成 `/s/<代碼>`（6 個小寫英數字）。相同的網址用同一個代碼。只有自己使用（`project.json` 的 `private`），所以建立、查看和刪除都需要密碼；打開短網址不需要。
- 頁面在 `/short-link/`，元件是 [ShortLinkApp.svelte](../projects/short-link/src/components/composite/ShortLinkApp.svelte)。呼叫後端的程式在 `src/lib/links.ts`；檢查網址的 `src/lib/url.ts` 由頁面和後端共用。
- 後端在 [worker/](../projects/short-link/worker/)，也負責題目練習的分享。`index.ts` 是 API（端點列在檔案開頭），`store.ts` 是 Durable Object `LinkStore`，`table.ts` 是資料表和次數限制。`/s/*` 也要列在 `wrangler.toml` 的 `run_worker_first`。
- 密碼是祕密值 `SHORT_LINK_PASSWORD`，部署前要先設定（見下面的「祕密值」）。沒有設定時不能登入，但是分享題目和打開 `/s/<代碼>` 不受影響。登入後密碼記在那台裝置；換了密碼，每台裝置都要重新輸入。
- 限制：

    | 項目 | 限制 |
    |---|---|
    | 密碼錯誤 | 每個 IP 每分鐘 10 次 |
    | 網址長度 | 8,000 個字元 |
    | 分享題目的次數 | 每個 IP 每分鐘 10 次，全部加起來每天新增 100 份 |
    | 分享題目的大小和保留時間 | 100 KB、1 年（再分享相同的題目會重新計算） |

- 短網址會保留到刪除為止。刪除後馬上失效，不能復原。
- 測試：`npm test -w @toolbox/short-link`（單元測試，vitest）。後端測試是 `projects/short-link/tests/e2e/api.mjs`，瀏覽器測試是 `projects/short-link/tests/e2e/page.cjs`（包括分享題目和首頁的卡片），執行的方法寫在檔案開頭。

**日語動詞整理**（`projects/jp-verbs/`）：
- 舊版例外：[Icon.astro](../projects/jp-verbs/src/components/base/Icon.astro) 保留在日語動詞整理，預計隨舊版移除。
- 資料在 `src/data/jp-verbs.json`（課次、每一列的辭書形、ます形、て形、類別、說明）。改資料只要改這個檔案。
- 頁面在 `src/pages/index.astro`，表格由 [Lesson.astro](../projects/jp-verbs/src/components/composite/Lesson.astro) 和 [VerbRow.astro](../projects/jp-verbs/src/components/composite/VerbRow.astro) 產生，資料型別在 `_types.ts`。
- 樣式在 `src/pages/_jp-verbs.css`；互動程式在 `src/pages/_scripts/`（`_main.js`：頂欄、索引、折疊、課次總覽；`_layout.js`：版面切換、換行動畫、保持畫面位置；`_ui.js`：提示框、說明區塊動畫；`_head-*.js`：第一次顯示前就要執行的部分）。
- 互動程式之後會改寫成 Svelte 元件。

## Cloudflare 部署設定（一次性）

1. 把這個 repo 推到 GitHub。
2. Cloudflare 後台 → Workers & Pages → Create → Import a repository，選這個 repo。
3. Build command：`npm run build`（會建置入口網站和全部專案）；Deploy command：`npx wrangler deploy`（預設值）。
4. 部署完成後，到 Settings → Domains & Routes 綁定自己的網域。

### alpha 版（另一個網址，測試用）

`alpha` branch 部署到另一個 Worker（`actcfxtoolbox-alpha`），設定在 `wrangler.toml` 的 `[env.alpha]`。旅攜歸的 Durable Object 在 alpha 是另一份，行程資料和正式版分開。有 Durable Object 的 Worker 不會產生 preview 網址，所以不用 branch preview，而是開一個獨立的 Worker。

1. 從本地 branch 建立 `alpha` 並 push。
2. Cloudflare 後台 → Workers & Pages → Create → Import a repository，再選一次這個 repo；Worker 名稱填 `actcfxtoolbox-alpha`（要和 `[env.alpha]` 的 `name` 一樣）。
3. Production branch：`alpha`；Build command：`npm run build`；Deploy command：`npx wrangler deploy --env alpha`。
4. 正式版的 Worker → Settings → Build → Branch control：關掉「Builds for non-production branches」，push 到 `alpha` 時才不會也在正式版建置。
5. 網址：預設是 `actcfxtoolbox-alpha.<帳號>.workers.dev`；要自己的網域時，到 alpha Worker 的 Settings → Domains & Routes 加上（例如 `alpha.tool.actcfx.net`）。
6. 祕密值要另外設定一次：下面「祕密值」列出的每一個都執行 `npx wrangler secret put <名稱> --env alpha`。
7. 連結預覽圖：alpha Worker → Settings → Build → Variables and secrets 加上 `SITE_URL`，值是 alpha 的網址（例如 `https://alpha.tool.actcfx.net`）。預覽圖和連結（`og:image`、`og:url`）要完整網址，沒有設定時會指到正式版的 `https://tool.actcfx.net`。這是建置時的變數，不是執行時的。

之後把要測試的修改 merge（或 push）到 `alpha`，alpha 網址就會更新；正式版只跟著 `main`。

## 版本號與發布（Git tag）

全站共用同一套版本號，格式為 `v<major>.<minor>.<patch>`（正式版 `main`）、`v<major>.<minor>.<patch>-<alpha|beta>`（測試分支 `alpha`／`beta`）與 `v<major>.<minor>.<patch>-dev`（尚未推上 `main`、`alpha` 或 `beta` 且沒有對應標籤的開發分支）。

- `major`（大版本）：累積的正式發布次數（從 `v1.0.0` 起算，目前尚未正式發布，維持 `0`）。
- `minor`（預發布次數）：該大版本週期內發布到 `alpha` 或 `beta` 的累積次數。從 `alpha` 進入 `beta` 時共用這一個計數並繼續遞增；發布新的 `main` 正式版後，下一輪預發布的 `minor` 會重新從 `1` 起算（在 `main` 上固定為 `0`）。
- `patch`（功能分支提交數）：尚未取得 `main`、`alpha` 或 `beta` 標籤的開發分支，領先最近基準分支（`beta`、`alpha` 或 `main`）的 commit 數，並加上 `-dev` 後綴。若該 commit 已存在正式或 `alpha`／`beta` 標籤，則顯示該標籤版本且 `patch` 為 `0`。

版本計算與顯示方式：

- 當你把改動合併或 push 到 `main`、`alpha` 或 `beta` 分支時，GitHub Actions（`.github/workflows/release-tag.yml`）會執行 `node scripts/release.mjs "${GITHUB_REF_NAME}" --auto-tag --push`，自動在該 commit 上建立並推送對應的 Git tag，不會額外寫入或修改受 `CODEOWNERS` 保護的分支檔案。
- `packages/shared/version.mjs` 在 Cloudflare Workers Builds 這類 CI shallow clone 環境建置時，會自動嘗試以 `git fetch --tags --quiet` 拉取遠端 tag；若 GitHub Actions 正在並行建立 tag 而 `HEAD` 尚未附上本通道的 tag（且也不是手動版本提交），則會自動預加這一次版本進位，讓 Workers 部署畫面與自動建立的 Git tag 維持一致。
- 本機開發則結合 `version.json` 與目前分支的可達 Git tag 計算，不主動遞增；如要在本機手動預定版本並更新 `version.json`，仍可執行 `npm run release -- <alpha|beta|main>`。
- 建置時由 `@toolbox/shared/version-plugin` 自動計算並透過 `@toolbox/shared/appVersion` 注入畫面，目前顯示在入口網站首頁頁尾右側，以及旅攜歸電腦版與手機版的「更多」分頁。在 `npm run dev` 開發模式中，`@toolbox/shared/version-plugin` 會監聽 `.git/HEAD`、`.git/refs`、`.git/packed-refs` 與 `version.json`，新增 commit、切換分支或更新標籤時會自動重新計算並重新整理畫面，無須重啟開發伺服器。

常用指令：

- 查看目前版本推算結果：`npm run version:show`
- 預覽自動 tag 模式會產生的 Git tag（不修改 Git 狀態）：`npm run release -- <alpha|beta|main> --auto-tag --dry-run --push`
- 預覽手動更新 `version.json` 與建立版本 commit 的結果：`npm run release -- <alpha|beta|main> --dry-run`
- 在本機手動更新 `version.json`、建立 commit 與 Git tag：`npm run release -- <alpha|beta|main>`（完成後再執行 `git push && git push origin <tag>`）

靜態檔案的設定在 `wrangler.toml` 的 `[assets]`。`dist/` 裡的檔案是純靜態檔案；但旅攜歸的同步、共用和行事曆訂閱需要 Worker 和 Durable Object，所以整個網站要部署在 Cloudflare Workers 才有完整功能。

祕密值（不要寫進 `wrangler.toml`）：

- `GOOGLE_MAPS_SERVER_KEY`：旅攜歸呼叫 Google Routes API 與 Places API (New) 用的伺服器端 key（路線計算、地點搜尋與網址解析）。執行 `npx wrangler secret put GOOGLE_MAPS_SERVER_KEY` 設定；本機開發放在根目錄的 `.dev.vars`（範本是 `.dev.vars.example`，不進 git）。
- `NAVITIME_RAPIDAPI_KEY`：旅攜歸查詢日本大眾運輸路線的備援（NAVITIME Route totalnavi 的 RapidAPI key）。設定的方法相同。
- `SHORT_LINK_PASSWORD`：建立短網址用的密碼。設定的方法相同。請用很長的隨機文字，知道密碼的人可以用這個網域建立轉址。

修改 `.dev.vars` 後，要重新啟動 `npm run dev` 才會生效。每個設定要自己一行。

## 後端 API

用同一個 Worker 處理 API，其他網址照常回傳靜態檔案。

1. `wrangler.toml` 的 `run_worker_first = ["/*/api/*", "/s/*"]` 讓 `/<slug>/api/*` 和短網址先進到 `worker/index.js`，其他網址直接回傳 `dist/` 的檔案。
2. 慣例：每個專案的 API 放在 `/<slug>/api/*`，程式放在專案自己的資料夾（例如 `projects/trip/worker/`），`worker/index.js` 只負責分派。Durable Object 的 class 也要從 `worker/index.js` 匯出。
3. 需要儲存資料時，在 `wrangler.toml` 綁定 KV、D1（SQLite）、R2（檔案）或 Durable Object，程式中用 `env.KV`、`env.DB` 存取。新增 Durable Object 時，要在 `[[migrations]]` 加一個新的 tag。
4. 本機測試：`npm run dev` 會一起開 `wrangler dev`；要測試建置後的整個網站，用 `npm run build && npx wrangler dev`。

文件：https://developers.cloudflare.com/workers/static-assets/、https://developers.cloudflare.com/durable-objects/

## 結構

```
src/pages/index.astro、404.astro  入口網站的首頁、404
src/layouts/Site.astro         入口網站的版型
src/styles/home.css            入口網站的樣式
src/components/composite/      入口網站的元件：首頁卡片、共用元件總覽
public/                        原封不動複製的檔案：網站圖示、site.webmanifest、og/ 預覽圖
projects/<slug>/               各專案（建置成 dist/<slug>/）
projects/<slug>/project.json   首頁卡片資訊
projects/<slug>/src/components/  專案專用的元件（預設只建立 composite/）
projects/trip/plugin/          旅攜歸的 Claude Code plugin（MCP 連線設定）
.claude-plugin/marketplace.json  列出這個 repo 的 Claude Code plugin
packages/shared/                    共用套件 @toolbox/shared：PageMeta.astro、site.json、版本號計算模組與 dev/ 工具
packages/shared/components/         共用元件：base/ 基礎元件、composite/ 組合元件（從 ui/index.ts 匯出）
.github/workflows/release-tag.yml 推上 main、alpha、beta 時自動建立並推送 Git tag 的 GitHub Actions 設定
version.json                        版本號基準紀錄（記錄目前大版本與預發布次數，配合 Git tag 與 Cloudflare shallow clone）
assets/favicon.svg             分頁圖示的原始檔
assets/icon.svg                主畫面圖示的原始檔
astro.config.mjs               入口網站的 Astro 設定
scripts/projects.mjs           列出 projects/ 底下的專案
scripts/build.mjs              建置入口網站和全部專案，合併到 dist/
scripts/dev.mjs                開全部開發伺服器
scripts/new.mjs                建立新專案
scripts/icons.mjs              產生分頁與主畫面圖示
scripts/og.mjs                 截取連結預覽圖
scripts/version.mjs            顯示目前分支的版本號推算明細
scripts/release.mjs            更新 version.json、建立版本 commit 與 Git tag
worker/index.js                後端 API 的入口（依 /<slug>/api 分派到各專案）
wrangler.toml                  Cloudflare 部署設定（靜態檔案、Durable Object、migrations）
.dev.vars.example              wrangler dev 用的祕密值範本（複製成 .dev.vars）
```
