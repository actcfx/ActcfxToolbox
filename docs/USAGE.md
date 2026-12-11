# 使用說明（維護用）

這個 repo 是入口網站（首頁、404、網站圖示、連結預覽圖）。每個工具是 `projects/<slug>/` 底下的一個獨立專案，網址是 `/<slug>/`。建置時，入口網站和全部專案合併成同一個 `dist/`，所以部署時只要部署這個 repo。

入口網站和專案目前都用 [Astro](https://docs.astro.build/) 建置，互動元件用 [Svelte](https://svelte.dev/)。專案之間用 [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces) 管理，共用一個 `node_modules/`。需要 Node 22.23.4 以上，第一次使用先跑 `npm install`。

## 架構

- 入口網站：`src/`、`public/`、根目錄的 `astro.config.mjs`。
- 專案：`projects/<slug>/`，每個專案有自己的 `package.json`、`astro.config.mjs`（`base: "/<slug>/"`）和 `project.json`（首頁卡片資訊）。
- 共用的部分：`packages/shared/`（套件名稱 `@toolbox/shared`），包括 `PageMeta.astro`（`<head>` 的圖示與連結預覽標籤）、`site.json`（網站名稱與副標）和開發工具。
- 網站圖示和連結預覽圖只放在入口網站的 `public/`，專案用絕對路徑（`/favicon.svg`、`/og/<slug>.png`）引用。

每個專案只要符合下面的約定，就可以被入口網站建置和部署，不管它用什麼工具做：

1. 在專案資料夾執行 `npm run build`，會把靜態檔案輸出到專案自己的 `dist/`。
2. 輸出的檔案假設網址在 `/<slug>/` 底下（Astro 用 `base`，Vite 用 `base`，其他工具也有類似設定）。
3. 在專案資料夾執行 `npm run dev -- --port <埠號>`，會開一個提供 `/<slug>/` 的開發伺服器。
4. 有 `project.json`（`title`、`description`、`date`、`tags`、`hidden`）。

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
| `npm run icons` | 從 `assets/icon.svg` 重新產生網站圖示 |
| `npm run og` | 重新截取連結預覽圖 `public/og/*.png`（頁面最上方的內容改了之後執行） |

## 開發伺服器

`npm run dev` 從 3000 開始找空的埠號：入口網站用第一個，每個專案再各用一個（例如 jp-verbs 用 3001）。終端機會列出每個網址。只要打開入口網站的網址：在首頁點專案卡片，會自動轉到那個專案的伺服器；在專案頁按「回到首頁」，會轉回入口網站。

為什麼不共用一個埠號：每個 Astro 開發伺服器都會用 `/@vite/`、`/src/` 這類網址提供原始碼，兩個伺服器放在同一個埠號會互相衝突。埠號不會不夠用（一台電腦有六萬多個），而且只在本機開發時使用，部署後不需要。比較要注意的是記憶體：每個開發伺服器大約占 400 到 700 MB。專案多了以後，用 `npm run dev -- <slug>` 只開正在改的專案。

伺服器之間的轉址寫在 `packages/shared/dev/links-integration.mjs`，只在開發時載入。

有 `worker/index.js` 時，`npm run dev` 也會從 8787 開始找空的埠號，開一個 `wrangler dev` 提供後端 API。各專案的開發伺服器把 `/<slug>/api`（包括 WebSocket）轉到這個埠號（例如 `projects/trip/astro.config.mjs` 的 `vite.server.proxy`）。

## 本機留言工具

`npm run dev` 預覽時，每個頁面左下角會出現「✎ 留言」按鈕（快捷鍵 Alt+C）。進入留言模式後點頁面上的元素，輸入意見後送出。留言存在根目錄的 `.feedback/notes.jsonl`（不進 git），頁面上會用紅色數字標出位置。單獨在專案資料夾開伺服器時，留言存在那個專案的 `.feedback/`。這個工具只在開發伺服器載入（`packages/shared/dev/feedback-integration.mjs`），不會出現在 `dist/` 或部署的網站上。

## 字體

全站使用 [M PLUS 2](https://fonts.google.com/specimen/M+PLUS+2)（套件 `@fontsource-variable/m-plus-2`，字型檔跟著網站一起部署，不連 Google）。字型檔依字元範圍切成很多小檔，瀏覽器只下載頁面用到的部分。M PLUS 2 沒有的字（例如「值」「啟」「夠」「查」）會改用後面列的系統字體。

## 網站圖示與連結預覽

- 網站圖示的原始檔是 `assets/icon.svg`（照狐狸 emoji 的形狀畫的北極狐頭：寬耳朵、往外翹的臉頰毛，全白，只有深色的外框、眼睛和鼻子；透明背景）。改了之後執行 `npm run icons`，會產生 `public/favicon.svg`、`favicon.ico`（16、32、48px）和主畫面用的 `apple-touch-icon.png`、`icon-192.png`、`icon-512.png`（淺灰底滿版方形，系統會自己裁成圓角）。`public/site.webmanifest` 列出這些圖示。
- 連結預覽圖（Open Graph，1200×630）由 `npm run og` 產生：先建置入口網站和全部專案，再用 Chromium 截取每個網頁最上方 1200×630 的畫面（深色模式）。首頁是 `public/og/site.png`（404 也用這張），每個專案是 `public/og/<slug>.png`。這些圖會進 git，因為 Cloudflare 建置時沒有瀏覽器可以產生它們。改了頁面最上方的內容後，記得重跑。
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
   - 資料夾名稱用 `_` 開頭（例如 `projects/_draft`）：不建置，可當草稿。
3. 執行 `npm run og` 產生這個專案的連結預覽圖。
4. `git push`，Cloudflare 會自動部署。

**修改專案**：改 `projects/<slug>/` 裡的檔案，然後 push。
**修改首頁**：網站名稱與副標在 `packages/shared/site.json`；首頁在 `src/pages/index.astro`；404 在 `src/pages/404.astro`；共用版型在 `src/layouts/Site.astro`；樣式在 `src/styles/home.css`。

**旅攜歸**（`projects/trip/`）：
- `/trip/` 是新版面（還沒有功能的前端模板），`/trip/old/` 是舊版有功能的 App。新版面完成後會取代舊版。
- 舊版 App 是一個 Svelte 單頁 App（`src/pages/old.astro` 只載入 `src/components/App.svelte`）。網址用 hash：`#/` 是行程清單，`#/t/<id>` 打開這台裝置上的行程，`#/k/<tripId>.<secret>` 是共用連結（連結用目前這一頁的網址，所以會打開 `/trip/old/`）。
- 新版面在 `/trip/`（`src/pages/index.astro`），程式在 `src/design/`：顏色和字重 `tokens.css`、圖示 `icons.ts`、範例資料 `sample.ts`、把資料整理成卡片的邏輯 `timeline.ts`、元件 `ui/`、桌面版 `Desktop.svelte`、手機版 `Phone.svelte`。寬度 760px 以下用手機版，網址加 `?layout=phone` 或 `?layout=desktop` 可以強制指定。設計以 Claude 畫布原型為準；要改版面時先改畫布，再改程式。
- 元件：共用的元件從 `src/design/ui/index.ts` 引入；電腦和手機互動不一樣的元件分成 `ui/desktop/` 和 `ui/phone/`（名稱相同，例如頂欄 `TopBar`、日期列 `DateStrip`、手機的底部面板 `BottomSheet`）。所有元件和變種列在 `/trip/components/`（`src/pages/components.astro`、`src/design/Catalog.svelte`），和畫布的「元件總覽」看板一樣。新頁面用這些元件組合，謹慎新增元件。
- 資料格式在 `src/lib/schema.ts`（zod）。同一份定義用在 YAML 匯入匯出（`src/lib/yaml.ts`）、Yjs 文件（`src/lib/ydoc.ts`）和 `trip.schema.json`（建置時由 `src/pages/trip.schema.json.ts` 產生）。改格式時，記得一起改給 AI 的說明（`src/lib/ai.ts`）和範例行程（`src/lib/sample.ts`）。
- 所有修改都經過 `src/lib/ops.ts`：每個操作是一個 Yjs transaction，並寫一筆變更紀錄。時間推算在 `schedule.ts`，住宿在 `stays.ts`，分帳在 `split.ts`，旅途中的提醒在 `timeline.ts` 和 `alerts.ts`，行事曆在 `ics.ts`，地圖網址和 KML 在 `links.ts`。
- 資料先存在瀏覽器的 IndexedDB；按「共用」後在伺服器建立一份行程（Durable Object `TripRoom`，`projects/trip/worker/room.ts`），用 WebSocket 即時同步，並每 10 分鐘（有修改時）存一次快照。可編輯 key 和唯讀 key 只把 SHA-256 存在伺服器上。
- Google Maps：瀏覽器用的 key 放在 `projects/trip/.env` 的 `PUBLIC_GOOGLE_MAPS_KEY`（範本 `.env.example`；要啟用 Maps JavaScript API 和 Places API (New)，並限制 HTTP referrer）。伺服器用的 key 見上面的「祕密值」（要啟用 Routes API）。沒有 key 時，地圖改成地點清單和 Google／Apple 地圖連結，交通時間用直線距離估計。
- 匯率：「更新匯率」由 Worker 向 open.er-api.com（ExchangeRate-API 的免費版）取得，快取 12 小時。歐洲央行的匯率沒有新台幣，所以沒有使用。
- 測試：`npm test -w @toolbox/trip`（單元測試，vitest）。畫面和同步的測試在 `projects/trip/tests/e2e/`，要先開伺服器：`sync-api.mjs`（需要 `npx wrangler dev`）、`ui.mjs <網址> <截圖資料夾> [chromium|webkit]`、`dnd.mjs <網址>`（這兩個測舊版 App，網址用 `/trip/old/`）。測試時可以在網址加上 `?now=2027-03-01T15:45`，用行程時區的這個時間模擬旅途中。

**日語動詞整理**（`projects/jp-verbs/`）：
- 資料在 `src/data/jp-verbs.json`（課次、每一列的辭書形、ます形、て形、類別、說明）。改資料只要改這個檔案。
- 頁面在 `src/pages/index.astro`，表格由 `src/pages/_components/Lesson.astro` 和 `_components/VerbRow.astro` 產生，資料型別在 `_types.ts`。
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
6. 祕密值要另外設定一次：`npx wrangler secret put GOOGLE_MAPS_SERVER_KEY --env alpha`。
7. 連結預覽圖：alpha Worker → Settings → Build → Variables and secrets 加上 `SITE_URL`，值是 alpha 的網址（例如 `https://alpha.tool.actcfx.net`）。預覽圖和連結（`og:image`、`og:url`）要完整網址，沒有設定時會指到正式版的 `https://tool.actcfx.net`。這是建置時的變數，不是執行時的。

之後把要測試的修改 merge（或 push）到 `alpha`，alpha 網址就會更新；正式版只跟著 `main`。

靜態檔案的設定在 `wrangler.toml` 的 `[assets]`。`dist/` 裡的檔案是純靜態檔案；但旅攜歸的同步、共用和行事曆訂閱需要 Worker 和 Durable Object，所以整個網站要部署在 Cloudflare Workers 才有完整功能。

祕密值（不要寫進 `wrangler.toml`）：

- `GOOGLE_MAPS_SERVER_KEY`：旅攜歸計算交通時間用的 Google Routes API key。執行 `npx wrangler secret put GOOGLE_MAPS_SERVER_KEY` 設定；本機開發放在根目錄的 `.dev.vars`（範本是 `.dev.vars.example`，不進 git）。

## 後端 API

用同一個 Worker 處理 API，其他網址照常回傳靜態檔案。

1. `wrangler.toml` 的 `run_worker_first = ["/*/api/*"]` 讓 `/<slug>/api/*` 先進到 `worker/index.js`，其他網址直接回傳 `dist/` 的檔案。
2. 慣例：每個專案的 API 放在 `/<slug>/api/*`，程式放在專案自己的資料夾（例如 `projects/trip/worker/`），`worker/index.js` 只負責分派。Durable Object 的 class 也要從 `worker/index.js` 匯出。
3. 需要儲存資料時，在 `wrangler.toml` 綁定 KV、D1（SQLite）、R2（檔案）或 Durable Object，程式中用 `env.KV`、`env.DB` 存取。新增 Durable Object 時，要在 `[[migrations]]` 加一個新的 tag。
4. 本機測試：`npm run dev` 會一起開 `wrangler dev`；要測試建置後的整個網站，用 `npm run build && npx wrangler dev`。

文件：https://developers.cloudflare.com/workers/static-assets/、https://developers.cloudflare.com/durable-objects/

## 結構

```
src/pages/index.astro、404.astro  入口網站的首頁、404
src/layouts/Site.astro         入口網站的版型
src/styles/home.css            入口網站的樣式
public/                        原封不動複製的檔案：網站圖示、site.webmanifest、og/ 預覽圖
projects/<slug>/               各專案（建置成 dist/<slug>/）
projects/<slug>/project.json   首頁卡片資訊
packages/shared/               共用套件 @toolbox/shared：PageMeta.astro、site.json、dev/（開發工具）
assets/icon.svg                網站圖示的原始檔
assets/icon-toolbox.svg        舊版圖示（北極狐趴在工具提箱裡），留著備用，不會被 npm run icons 使用
astro.config.mjs               入口網站的 Astro 設定
scripts/projects.mjs           列出 projects/ 底下的專案
scripts/build.mjs              建置入口網站和全部專案，合併到 dist/
scripts/dev.mjs                開全部開發伺服器
scripts/new.mjs                建立新專案
scripts/icons.mjs              從 assets/icon.svg 產生網站圖示
scripts/og.mjs                 截取連結預覽圖
worker/index.js                後端 API 的入口（依 /<slug>/api 分派到各專案）
wrangler.toml                  Cloudflare 部署設定（靜態檔案、Durable Object、migrations）
.dev.vars.example              wrangler dev 用的祕密值範本（複製成 .dev.vars）
```
