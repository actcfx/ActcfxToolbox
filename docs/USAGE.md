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

入口網站也在 `/fonts/` 提供字型檔，之後全站會改用這裡的檔案。內容由 [packages/shared/fonts/index.mjs](../packages/shared/fonts/index.mjs) 產生：

- `mplus.css` 是 M PLUS 2。`line.css` 的數字和英文用 M PLUS 2，中文用 Toolbox Sans TC，其他用 LINE Seed JP。
- `files/` 的檔名包含內容的 hash，在 `public/_headers` 設定快取一年。
- `OFL-*.txt` 是三個字體的授權。

Toolbox Sans TC 是把 LINE Seed TW 切成小檔的版本，因為授權保留原本的名稱而改名，檔案在 `packages/shared/fonts/toolbox-sans-tc/`。建置時不會重新產生。更新字體時：

1. 修改 [scripts/fonts/slice.py](../scripts/fonts/slice.py) 的版本和 integrity，執行 `uv run scripts/fonts/slice.py`（需要 [uv](https://docs.astral.sh/uv/)，約 2 分鐘）。
2. 執行 `uv run scripts/fonts/slice.py --check`，比較切片和來源的字元、字形、寬度和名稱。
3. 執行 `node tests/fonts.cjs`，檢查介面的字有沒有缺少。建置後用 `node tests/fonts.cjs dist` 檢查輸出的檔案。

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
3. 把這個專案的說明寫在 `projects/<slug>/docs/usage.md`，並在下面的「各專案的說明」加上連結。
4. 執行 `npm run og` 產生這個專案的連結預覽圖。有 `private` 的專案不會產生，`PageMeta` 的 `image` 用首頁的 `/og/site.png`。
5. `git push`，Cloudflare 會自動部署。

**修改專案**：改 `projects/<slug>/` 裡的檔案，然後 push。
**修改首頁**：網站名稱與副標在 `packages/shared/site.json`；首頁在 `src/pages/index.astro`；404 在 `src/pages/404.astro`；共用版型在 `src/layouts/Site.astro`；樣式在 `src/styles/home.css`。

**各專案的說明**寫在專案自己的 `projects/<slug>/docs/usage.md`，這份文件只寫全站共用的內容。這樣同時開發不同專案時，不會改到同一個檔案：
- [旅攜歸](../projects/trip/docs/usage.md)
- [題目練習](../projects/quiz/docs/usage.md)
- [短網址](../projects/short-link/docs/usage.md)
- [日語動詞整理](../projects/jp-verbs/docs/usage.md)

## 同時開發多個專案

每個專案用自己的 worktree 和 branch，每個 session 只改一個專案。下面的步驟由 Claude 執行：在 session 裡說「開 worktree 做 <專案>」就可以。

合併的順序是：功能 branch → `dev` → `beta`（測試網站）→ `main`（正式網站）。`dev` 用來集中完成的修改，不會部署。要在測試網站上確認時，再把 `dev` 合併到 `beta`。

1. 從本地的 `dev` 建立 branch 和 worktree，再複製不進 git 的設定檔並安裝套件：
   ```bash
   git worktree add -b feat/<名稱> .claude/worktrees/<名稱> dev
   cp .dev.vars .claude/worktrees/<名稱>/
   cp projects/trip/.env .claude/worktrees/<名稱>/projects/trip/
   cd .claude/worktrees/<名稱> && npm install
   ```
   不要直接用 `claude --worktree`：它預設從遠端的 `main` 建立 branch，不是 `dev`。
2. 共用的檔案（`packages/shared/`、`docs/`、入口網站、`scripts/`、`worker/index.js`、`wrangler.toml`、`package.json`、`package-lock.json`）需要修改時，用另外的小 branch 改，並先合併到 `dev`。
3. 每完成一個可以運作的小功能，就合併到 `dev`，不要累積很多 commit。
4. `dev` 更新後，其他 branch 馬上合併 `dev`。有衝突時，由正在開發那個專案的 session 處理。
5. 完成後用 `git worktree remove .claude/worktrees/<名稱>` 移除 worktree。

- `package-lock.json` 有衝突時，不要手動修改：先解決 `package.json` 的衝突，再執行 `npm install` 重新產生。
- 每個 worktree 都可以執行 `npm run dev`。埠號 3006 被占用時會改用下一個，瀏覽器的資料也會分開。旅攜歸的 plugin 只連到使用 4000 埠號的後端 API。
- `.worktreeinclude` 列出 Claude Code 建立 worktree 時要複製的檔案，只對 Claude Code 自己建立的 worktree 有效，所以第 1 步要手動複製。文件：https://code.claude.com/docs/en/worktrees

## Cloudflare 部署設定（一次性）

1. 把這個 repo 推到 GitHub。
2. Cloudflare 後台 → Workers & Pages → Create → Import a repository，選這個 repo。
3. Build command：`npm run build`（會建置入口網站和全部專案）；Deploy command：`npx wrangler deploy`（預設值）。
4. 部署完成後，到 Settings → Domains & Routes 綁定自己的網域。

### 測試網站（另一個網址）

測試網站由 `beta` branch 部署到另一個 Worker（`actcfxtoolbox-alpha`），設定在 `wrangler.toml` 的 `[env.alpha]`。Worker 和設定的名稱保留 alpha，網址和行程資料才不會改變。旅攜歸的 Durable Object 在測試網站是另一份，行程資料和正式版分開。有 Durable Object 的 Worker 不會產生 preview 網址，所以不用 branch preview，而是開一個獨立的 Worker。

1. 從本地 branch 建立 `beta` 並 push。
2. Cloudflare 後台 → Workers & Pages → Create → Import a repository，再選一次這個 repo；Worker 名稱填 `actcfxtoolbox-alpha`（要和 `[env.alpha]` 的 `name` 一樣）。
3. Production branch：`beta`；Build command：`npm run build`；Deploy command：`npx wrangler deploy --env alpha`。
4. 正式版的 Worker → Settings → Build → Branch control：關掉「Builds for non-production branches」，push 到 `beta` 時才不會也在正式版建置。
5. 網址：預設是 `actcfxtoolbox-alpha.<帳號>.workers.dev`；要自己的網域時，到 alpha Worker 的 Settings → Domains & Routes 加上（例如 `alpha.tool.actcfx.net`）。
6. 祕密值要另外設定一次：下面「祕密值」列出的每一個都執行 `npx wrangler secret put <名稱> --env alpha`。
7. 連結預覽圖：alpha Worker → Settings → Build → Variables and secrets 加上 `SITE_URL`，值是 alpha 的網址（例如 `https://alpha.tool.actcfx.net`）。預覽圖和連結（`og:image`、`og:url`）要完整網址，沒有設定時會指到正式版的 `https://tool.actcfx.net`。這是建置時的變數，不是執行時的。

之後把 `dev` 合併到 `beta` 並 push，測試網站就會更新；正式版只跟著 `main`。

## 版本號與發布（Git tag）

全站共用同一套版本號，格式為 `v<major>.<minor>.<patch>`（正式版 `main`）、`v<major>.<minor>.<patch>-<alpha|beta>`（測試分支 `alpha`／`beta`）與 `v<major>.<minor>.<patch>-dev`（尚未推上 `main`、`alpha` 或 `beta` 且沒有對應標籤的開發分支）。

- `major`（大版本）：只看 `version.json` 的 `major`，由維護者手動修改，和發布到 `main` 的次數無關。
- `minor`（發布次數）：該大版本發布到 `alpha` 或 `beta` 的累積次數，兩個分支共用同一個計數。只有 `major` 改變時才重新從 `1` 起算。`main` 沿用合併進來的 `minor` 並去掉後綴，例如 `v0.7.0-alpha` 合併到 `main` 後是 `v0.7.0`。這個正式版已經存在時（例如直接在 `main` 修正），改用這個大版本用過的最高 `minor` 加 `1`。
- `patch`（功能分支提交數）：尚未取得 `main`、`alpha` 或 `beta` 標籤的開發分支，領先最近基準分支（`beta`、`alpha` 或 `main`）的 commit 數，並加上 `-dev` 後綴。`main`、`alpha` 和 `beta` 固定是 `0`。若該 commit 已存在正式或 `alpha`／`beta` 標籤，則顯示該標籤版本且 `patch` 為 `0`。

是不是正式版只看後綴：沒有後綴是正式版，`-alpha`、`-beta` 和 `-dev` 都不是。

要提高大版本時，把 `version.json` 改成 `{ "major": <新的大版本>, "minor": 0 }`，和其他修改一樣先合併到 `dev`。下一次發布到 `beta` 就會是 `v<新的大版本>.1.0-beta`。

版本計算與顯示方式：

- 當你把改動合併或 push 到 `main`、`alpha` 或 `beta` 分支時，GitHub Actions（`.github/workflows/release-tag.yml`）會執行 `node scripts/release.mjs "${GITHUB_REF_NAME}" --auto-tag --push`，自動在該 commit 上建立並推送對應的 Git tag，不會額外寫入或修改受 `CODEOWNERS` 保護的分支檔案。
- `packages/shared/version.mjs` 在 Cloudflare Workers Builds 這類 CI shallow clone 環境建置時，會自動嘗試以 `git fetch --tags --quiet` 拉取遠端 tag（`main` 會同時取得完整的歷史，用來判斷哪些 tag 已經合併進來）；若 GitHub Actions 正在並行建立 tag 而 `HEAD` 尚未附上本通道的 tag（且也不是手動版本提交），則會自動算出這一次發布的版本，讓 Workers 部署畫面與自動建立的 Git tag 維持一致。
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

1. `wrangler.toml` 的 `run_worker_first = ["/*/api/*", "/s/*", "/.well-known/*"]` 讓 `/<slug>/api/*`、短網址與 `/.well-known/*`（例如旅攜歸 MCP OAuth 的說明文件）先進到 `worker/index.js`，其他網址直接回傳 `dist/` 的檔案。
2. 慣例：每個專案的 API 放在 `/<slug>/api/*`，程式放在專案自己的資料夾（例如 `projects/trip/worker/`），`worker/index.js` 只負責分派。Durable Object 的 class 也要從 `worker/index.js` 匯出。
3. 需要儲存資料時，在 `wrangler.toml` 綁定 KV、D1（SQLite）、R2（檔案）或 Durable Object，程式中用 `env.KV`、`env.DB` 存取。新增 Durable Object 時，要在 `[[migrations]]` 加一個新的 tag。目前旅攜歸另外使用 `OAUTH_KV`（KV namespace）與六組 rate limit 綁定（週期都是 60 秒；正式環境與 alpha 環境各自使用獨立的 `namespace_id`）：
   - `OAUTH_LIMIT`（`1001`／`1002`）：每個 IP 每分鐘 10 次，用於 `/trip/api/oauth/authorize`。
   - `OAUTH_TOKEN_LIMIT`（`1003`／`1004`）：每個 IP 每分鐘 30 次，用於 `POST /trip/api/oauth/token`。
   - `MCP_IP_LIMIT`（`1005`／`1006`）：每個 IP 每分鐘 120 次，用於 `/trip/api/mcp`。
   - `MCP_TOKEN_LIMIT`（`1007`／`1008`）：每個憑證的 SHA-256 雜湊每分鐘 60 次，用於 `/trip/api/mcp`（依序檢查 `Authorization: Bearer`、`x-trip-grant`、`x-trip-key`；沒有憑證 header 時只套用 IP 限制）。
   - `MAPS_API_LIMIT`（`1009`／`1010`）：每個 IP 每分鐘 60 次，共用在 `POST /trip/api/route`、`POST /trip/api/place/search`、`POST /trip/api/place/resolve`。
   - `TRIPS_CREATE_LIMIT`（`1011`／`1012`）：每個 IP 每分鐘 15 次，用於 `POST /trip/api/trips`。
   細節見[旅攜歸使用說明](../projects/trip/docs/usage.md)。
4. 本機測試：`npm run dev` 會一起開 `wrangler dev`；要測試建置後的整個網站，用 `npm run build && npx wrangler dev`。

文件：https://developers.cloudflare.com/workers/static-assets/、https://developers.cloudflare.com/durable-objects/

## 結構

```
src/pages/index.astro、404.astro  入口網站的首頁、404
src/pages/fonts/               輸出全站的字型檔（/fonts/）
src/layouts/Site.astro         入口網站的版型
src/styles/home.css            入口網站的樣式
src/components/composite/      入口網站的元件：首頁卡片、共用元件總覽
public/                        原封不動複製的檔案：網站圖示、site.webmanifest、og/ 預覽圖、_headers（Cloudflare 的快取設定）
projects/<slug>/               各專案（建置成 dist/<slug>/）
projects/<slug>/project.json   首頁卡片資訊
projects/<slug>/docs/usage.md  專案的說明
projects/<slug>/src/components/  專案專用的元件（預設只建立 composite/）
projects/trip/plugin/          旅攜歸的 Claude Code plugin（MCP 連線設定）
.claude-plugin/marketplace.json  列出這個 repo 的 Claude Code plugin
packages/shared/                    共用套件 @toolbox/shared：PageMeta.astro、site.json、版本號計算模組與 dev/ 工具
packages/shared/components/         共用元件：base/ 基礎元件、composite/ 組合元件（從 ui/index.ts 匯出）
packages/shared/fonts/              字型檔和 @font-face（見「字體」）
.github/workflows/release-tag.yml 推上 main、alpha、beta 時自動建立並推送 Git tag 的 GitHub Actions 設定
.worktreeinclude               Claude Code 建立 worktree 時要複製的檔案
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
scripts/fonts/slice.py         把 LINE Seed TW 切成小檔（手動執行）
scripts/version.mjs            顯示目前分支的版本號推算明細
scripts/release.mjs            更新 version.json、建立版本 commit 與 Git tag
worker/index.js                後端 API 的入口（依 /<slug>/api 分派到各專案）
wrangler.toml                  Cloudflare 部署設定（靜態檔案、Durable Object、migrations）
.dev.vars.example              wrangler dev 用的祕密值範本（複製成 .dev.vars）
```
