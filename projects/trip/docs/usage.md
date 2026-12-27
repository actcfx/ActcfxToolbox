# 旅攜歸使用說明（維護用）

全站共用的架構、指令和部署方式在[使用說明](../../../docs/USAGE.md)。介面設計規則在 [design-style.md](design-style.md)。

- 應用程式唯一入口在 `/trip/`（`src/pages/index.astro`），介面元件位於 [src/components](../src/components/)，資料和互動邏輯在 `src/design/`：共用設計 token 與元件來自 `@toolbox/shared`、畫面資料的型別 `types.ts`、標籤的文字和顏色 `tags.ts`、將資料整理成卡片的邏輯 `timeline.ts`、元件總覽用的範例資料 `sample.ts`（正式的畫面不使用）、元件匯出入口 `ui/`、桌面版 `Desktop.svelte`、手機版 `Phone.svelte`。寬度 760px 以下用手機版，網址加 `?layout=phone` 或 `?layout=desktop` 可以強制指定；目前不保留舊版與 v1 相容層。
- 網址：`/trip/` 是首頁，列出這台裝置上的旅程，不會自動打開旅程或建立範例。`#/t/<localId>` 打開這台裝置上的旅程，`#/k/<key>` 打開共用的旅程。首頁是 [TripHome.svelte](../src/components/composite/TripHome.svelte)，建立旅程的表單是 [TripForm.svelte](../src/components/composite/TripForm.svelte)，網址和畫面的切換在 `src/design/state/session.ts`。
- 元件：介面專用元件從 `src/design/ui/index.ts` 引入，共用元件來自 `packages/shared/`。共用元件在 `/components/shared/`，旅攜歸元件在 `/components/trip/`（入口網站的 `src/pages/components/[scope].astro`、[共用範例](../../../src/components/composite/Catalog.svelte)、[旅攜歸範例](../src/components/composite/Catalog.svelte)）。
- 資料格式在 `src/lib/schema.ts`（zod，`schemaVersion: 2`）。同一份定義用在 YAML 匯入匯出（`src/lib/yaml.ts`）、Yjs 文件（`src/lib/ydoc.ts`）和 `trip.schema.json`（建置時由 `src/pages/trip.schema.json.ts` 產生）。改格式時，記得一起改給 AI 的說明（`src/lib/ai.ts`）和範例行程（`src/lib/sample.ts`）。
- 行程、子行程和交通的時間從開始的那一天往上加：隔天 01:30 存成 `"25:30"`，最多到 `"29:59"`。住宿、`startTime` 和 `dayStart` 只用 `"00:00"` 到 `"23:59"`。畫面用 30 小時制或 24 小時制顯示，由 `src/design/clock.svelte.ts` 轉換，設定存在這台裝置的 localStorage（`trip-clock`）。
- 畫面資料由 `src/design/docAdapter.ts` 從儲存的資料轉換，型別在 [types.ts](../src/design/types.ts)。時間長度（停留、排隊、提前到、交通）都存成分鐘數，顯示時才用 `durText`、`travelText` 轉成文字，不從文字反推數字。範例行程的畫面內容記錄在 `tests/view-format.test.ts` 的 snapshot；畫面內容真的要改時，用 `npm test -w @toolbox/trip -- -u` 更新。
- 行程狀態在 [src/design/state/](../src/design/state/)，畫面元件統一從 `src/design/order.svelte.ts` 引入。引用方向只能由上往下，上面的檔案不引用下面的檔案：
    - `base.svelte.ts`：目前打開的行程，以及讀寫 Yjs 文件的小工具。
    - `travelSync.svelte.ts`：查詢交通時間、快取和寫回結果。
    - `view.svelte.ts`：給畫面讀取的資料。
    - `session.ts`：首頁和旅程的切換、建立、移除、共用、快照和復原。
    - `expenses.ts`、`places.ts`：分帳、地點搜尋。
    - `items.ts`、`stays.ts`、`pool.ts`、`travelEdit.ts`：每天的行程、住宿、景點池、交通編輯。
    - `dragPreview.ts`：拖曳時的預覽。
- 編輯流程（打開、儲存、取消、刪除、放回景點池、交通編輯）在 `src/design/editFlow.svelte.ts`，電腦版和手機版共用；面板的樣子、手勢和拖曳留在 `Desktop.svelte` 和 `Phone.svelte`。
- 每個修改都是一個 Yjs transaction，並寫一筆變更紀錄。行程和景點池的修改在 `src/design/state/`；成員、花費、匯率和 YAML 匯入使用 `src/lib/ops.ts`。時間推算在 `schedule.ts`，住宿在 `stays.ts`，分帳在 `split.ts`，旅途中的提醒在 `timeline.ts` 和 `alerts.ts`，行事曆在 `ics.ts`，地圖網址和 KML 在 `links.ts`。
- 資料先存在瀏覽器的 IndexedDB；在伺服器建立的行程（Durable Object `TripRoom`，`projects/trip/worker/room.ts`）用 WebSocket 即時同步，並每 10 分鐘（有修改時）存一次快照。快照有以前刪除的內容，所以只有可編輯 key 可以讀取。WebSocket 3 秒內沒有完成同步時（例如 AI 聊天服務內建的瀏覽器不能用 WebSocket），會改用 HTTP（`/trip/api/room/<id>/state`）讀一次目前的內容，WebSocket 會繼續重試。可編輯 key 和唯讀 key 只把 SHA-256 存在伺服器上。
- Google Maps：瀏覽器用的 key 放在 `projects/trip/.env` 的 `PUBLIC_GOOGLE_MAPS_KEY`（範本 `.env.example`；僅需啟用 Maps JavaScript API，並限制 HTTP referrer）。伺服器用的 key 見[使用說明](../../../docs/USAGE.md#cloudflare-部署設定一次性)的「祕密值」（需啟用 Routes API 與 Places API (New)，負責路線計算、地點搜尋與網址解析）。沒有 key 時，地圖會改用真實經緯度等比例投影並提供地點清單與 Google／Apple 地圖連結，交通時間用直線距離估計。
- MCP（讓 AI 應用程式讀取行程）：端點是 `POST /trip/api/mcp`，程式在 [mcp.ts](../worker/mcp.ts)，使用官方 SDK `@modelcontextprotocol/server`。只支援在伺服器建立的行程（雲端共用），只有讀取的工具：`list_trips`（可以讀取的行程：id、名稱和日期）、`get_trip`（整個行程的摘要或完整 YAML）、`get_day`（一天的細節）、`get_pool`（景點池）。時間和「來不及」「勉強」用畫面的 `docToDesignView` 和 `buildDay` 計算，所以和畫面上一樣。
    - 一個連線可以讀取好幾個行程。這時 `get_trip`、`get_day` 和 `get_pool` 要用 `trip` 指定行程的 id，沒有指定時會回傳可以選的行程。只有一個可以讀取的行程時不用填。一個行程讀不到時，其他行程不受影響。
    - 目前只能在本機使用：正式的網站要等 OAuth 授權頁完成才開放，在那之前回傳 404。
    - 在 Claude Code 使用：先執行 `npm run dev`，再安裝 [plugin](../plugin/)：`/plugin marketplace add <這個 repo 的路徑>`、`/plugin install trip@actcfx-toolbox`、`/reload-plugins`。安裝時填 MCP 網址（終端機列出的後端 API 網址，後面加上 `/trip/api/mcp`）和行程 key。之後要換行程或埠號，用 `/plugin configure trip@actcfx-toolbox`。
    - 其他 AI 應用程式：網址相同，header 填 `Authorization: Bearer <key>`。
    - key 是分享連結 `#/k/` 後面的 `<tripId>.<secret>`，可編輯和唯讀的都可以；不接受放在網址裡的 key。直接用 key 連線時，只能讀取那一個行程，而且只有本機接受。
- AI 的讀取授權（grant）：存在每個行程的 `TripRoom`，程式在 [grants.ts](../worker/grants.ts)。MCP 端點還沒有使用它，要等 OAuth 授權頁完成。
    - 授權只能讀取目前的行程：`GET /trip/api/room/<id>/state`（完整的行程）和 `/info`（名稱和日期），header 是 `x-trip-grant: <密鑰>`。內容不包括變更紀錄和已經刪除的項目（見 [grant-state.ts](../worker/grant-state.ts)）。不能用 WebSocket、修改、讀取快照，也不能管理授權。
    - 管理授權的 header 是 `x-trip-key: <secret>`（行程 key 在 `.` 後面的部分），不接受網址裡的 key：

        | 請求 | 用途 |
        |---|---|
        | `GET /trip/api/room/<id>/grants` | 列出授權：`id`、`client`、`host`、`created`、`used`、`role` |
        | `POST /trip/api/room/<id>/grants` | 建立授權，內容是 `{ "client": "名稱", "host": "網域" }`，回傳 `id` 和 `secret` |
        | `DELETE /trip/api/room/<id>/grants/<grantId>` | 撤銷授權，下一個請求就會失效 |

    - 可編輯的 key 可以查看和撤銷全部的授權；唯讀的 key 只能查看和撤銷用唯讀的 key 建立的授權。
    - 密鑰只在建立時回傳一次，伺服器只存 SHA-256。90 天沒有使用的授權會失效。
    - 每個行程用可編輯和唯讀的 key 各可以建立 20 個授權。名稱最多 100 個字元，網域最多 255 個字元。看不見的字元會從名稱去掉，去掉後是空白的名稱不接受。
- 匯率：「更新匯率」由 Worker 向 open.er-api.com（ExchangeRate-API 的免費版）取得，快取 12 小時。歐洲央行的匯率沒有新台幣，所以沒有使用。
- 測試：`npm test -w @toolbox/trip`（單元測試，vitest）。後端同步測試是 `projects/trip/tests/e2e/sync-api.mjs`，MCP 測試是 `projects/trip/tests/e2e/mcp-api.mjs`，AI 讀取授權的測試是 `projects/trip/tests/e2e/grants-api.mjs`（都需要 `npx wrangler dev`），介面與互動的端對端測試在 `projects/trip/tests/design/`，用 `lib/open.cjs` 從首頁進入旅程。測試時可以在網址加上 `?now=2027-03-01T15:45`，用行程時區的這個時間模擬旅途中。
