# 旅攜歸使用說明（維護用）

全站共用的架構、指令和部署方式在[使用說明](../../../docs/USAGE.md)。介面設計規則在 [design-style.md](design-style.md)。

- 應用程式唯一入口在 `/trip/`（`src/pages/index.astro`），介面元件位於 [src/components](../src/components/)，資料和互動邏輯在 `src/design/`：共用設計 token 與元件來自 `@toolbox/shared`、畫面資料的型別 `types.ts`、標籤的文字和顏色 `tags.ts`、將資料整理成卡片的邏輯 `timeline.ts`、元件總覽用的範例資料 `sample.ts`（正式的畫面不使用）、元件匯出入口 `ui/`、桌面版 `Desktop.svelte`、手機版 `Phone.svelte`。寬度 760px 以下用手機版，網址加 `?layout=phone` 或 `?layout=desktop` 可以強制指定；目前不保留舊版與 v1 相容層。
- 網址：`/trip/` 是首頁，列出這台裝置上的旅程，不會自動打開旅程或建立範例。`#/t/<localId>` 打開這台裝置上的旅程，`#/k/<key>` 打開共用的旅程。首頁是 [TripHome.svelte](../src/components/composite/TripHome.svelte)，建立旅程的表單是 [TripForm.svelte](../src/components/composite/TripForm.svelte)，網址和畫面的切換在 `src/design/state/session.ts`。
- 元件：介面專用元件從 `src/design/ui/index.ts` 引入，共用元件來自 `packages/shared/`。共用元件在 `/components/shared/`，旅攜歸元件在 `/components/trip/`（入口網站的 `src/pages/components/[scope].astro`、[共用範例](../../../src/components/composite/Catalog.svelte)、[旅攜歸範例](../src/components/composite/Catalog.svelte)）。
- 資料格式在 `src/lib/schema.ts`（zod，`schemaVersion: 2`）。同一份定義用在 YAML 匯入匯出（`src/lib/yaml.ts`）、Yjs 文件（`src/lib/ydoc.ts`）和 `trip.schema.json`（建置時由 `src/pages/trip.schema.json.ts` 產生）。改格式時，記得一起改給 AI 的說明（`src/lib/ai.ts`）和範例行程（`src/lib/sample.ts`）。
- 行程、子行程和交通的時間從開始的那一天往上加：隔天 01:30 存成 `"25:30"`，最多到 `"29:59"`。住宿、`startTime` 和 `dayStart` 只用 `"00:00"` 到 `"23:59"`。畫面用 30 小時制或 24 小時制顯示，由 `src/design/clock.svelte.ts` 轉換，設定存在這台裝置的 localStorage（`trip-clock`）。
- 畫面資料由 `src/design/docAdapter.ts` 從儲存的資料轉換，型別在 [types.ts](../src/design/types.ts)。時間長度（停留、等候、提前到機場、交通）都存成分鐘數，顯示時才用 `durText`、`travelText` 轉成文字，不從文字反推數字。範例行程的畫面內容記錄在 `tests/view-format.test.ts` 的 snapshot；畫面內容真的要改時，用 `npm test -w @toolbox/trip -- -u` 更新。
- 行程狀態在 [src/design/state/](../src/design/state/)，畫面元件統一從 `src/design/order.svelte.ts` 引入。引用方向只能由上往下，上面的檔案不引用下面的檔案：
    - `base.svelte.ts`：目前打開的行程，以及讀寫 Yjs 文件的小工具。
    - `travelSync.svelte.ts`：查詢交通時間、快取和寫回結果。也記住每一段路上次用的交通方式（先看同一天，再看其他天），地點移走再移回來時沿用；只在旅程打開的期間有效，不存進行程。查詢失敗的結果只寫進行程，不留在快取。
    - `view.svelte.ts`：給畫面讀取的資料。
    - `session.ts`：首頁和旅程的切換、建立、移除、共用、快照和復原。
    - `expenses.ts`、`places.ts`：分帳（花費、成員、匯率、還錢）、地點搜尋。
    - `items.ts`、`stays.ts`、`pool.ts`、`travelEdit.ts`：每天的行程、住宿、景點池、交通編輯。
    - `dragPreview.ts`：拖曳時的預覽。
- 編輯流程（打開、儲存、取消、刪除、放回景點池、交通編輯）在 `src/design/editFlow.svelte.ts`，電腦版和手機版共用；面板的樣子、手勢和拖曳留在 `Desktop.svelte` 和 `Phone.svelte`。
- 刪除前的確認在 `src/design/confirmDelete.svelte.ts`：元件呼叫 `askDelete(名稱, 刪除的函式)` 或 `await confirmDelete(名稱)`，`Desktop.svelte` 和 `Phone.svelte` 只負責顯示對話框。新增刪除功能時也用它。
- 飯店的預計入住時間早於入住時間時，只有表單會擋下來（`src/lib/stays.ts` 的 `plannedCheckInEarly`）。資料格式和 MCP 不檢查，所以以前的行程可以正常打開。
- 每個修改都是一個 Yjs transaction，並寫一筆變更紀錄。行程和景點池的修改在 `src/design/state/`；成員、花費、匯率和 YAML 匯入使用 `src/lib/ops.ts`。時間推算在 `schedule.ts`，住宿在 `stays.ts`，分帳在 `split.ts`（金額的文字也用這裡的 `formatMoney`），旅途中的提醒在 `timeline.ts` 和 `alerts.ts`，行事曆在 `ics.ts`，地圖網址和 KML 在 `links.ts`。
- 資料先存在瀏覽器的 IndexedDB；在伺服器建立的行程（Durable Object `TripRoom`，`projects/trip/worker/room.ts`）用 WebSocket 即時同步，並每 10 分鐘（有修改時）存一次快照。快照有以前刪除的內容，所以只有可編輯 key 可以讀取。WebSocket 3 秒內沒有完成同步時（例如 AI 聊天服務內建的瀏覽器不能用 WebSocket），會改用 HTTP（`/trip/api/room/<id>/state`）讀一次目前的內容，WebSocket 會繼續重試。唯讀連結一律用 HTTP 讀取內容，WebSocket 只用來通知行程有修改，每次連上時都會重新讀取一次。在伺服器建立的行程最多等 IndexedDB 2 秒，打不開或太慢時會直接連線，較晚讀到的內容再合併進來；只存在這台裝置的行程會等到 IndexedDB 讀完才顯示。可編輯 key 和唯讀 key 只把 SHA-256 存在伺服器上。
- Google Maps：瀏覽器用的 key 放在 `projects/trip/.env` 的 `PUBLIC_GOOGLE_MAPS_KEY`（範本 `.env.example`；僅需啟用 Maps JavaScript API，並限制 HTTP referrer）。伺服器用的 key 見[使用說明](../../../docs/USAGE.md#cloudflare-部署設定一次性)的「祕密值」（需啟用 Routes API 與 Places API (New)，負責路線計算、地點搜尋與網址解析）。沒有 key 時，地圖會改用真實經緯度等比例投影並提供地點清單與 Google／Apple 地圖連結，交通時間用直線距離估計。
- 共用的 key 和連結：key 是 `<tripId>.<secret>`，分成可編輯和唯讀兩種，伺服器只存 SHA-256。唯讀 key 由伺服器從可編輯 key 計算（HMAC-SHA-256，[viewSecret.ts](../src/lib/viewSecret.ts) 的 `viewSecretOf`，瀏覽器和伺服器共用），所以拿同一個可編輯連結的裝置都有同一個唯讀連結，也不能從唯讀 key 反推可編輯 key。
    - `POST /trip/api/trips` 建立行程，回傳可編輯和唯讀的 key。
    - `POST /trip/api/room/<id>/view-key` 取得唯讀 key，每次都相同，回傳 `{ "view": "<tripId>.<secret>" }`。header 是 `x-trip-key: <可編輯的 secret>`，不接受網址裡的 key。唯讀 key、錯誤的 key 和 AI 的授權都會得到 403。
    - 打開共用面板或「匯入與匯出」時，可以編輯的裝置會自動取得唯讀 key。取得以後，關閉旅程以前不會再送出請求。取得以前，「匯入與匯出」不顯示「複製訂閱網址」。
    - 建立行程時的唯讀 key 和計算出來的不同時，兩個都有效，畫面只顯示計算出來的。
    - 行事曆訂閱網址是 `/trip/api/cal/<key>.ics`。畫面上的網址只放唯讀 key，因為拿到網址的人也會拿到裡面的 key。伺服器也接受放了可編輯 key 的網址，但是不要把這種網址交給別人。
- 成員的收款方式（例如銀行帳號）：有可編輯或唯讀連結的人都讀得到，伺服器只存密文。加密的是一整串文字，畫面才切成銀行代號和帳戶（[paymentText.ts](../src/design/paymentText.ts)）。程式在 [payment.ts](../src/lib/payment.ts)（加密）、[paymentDoc.ts](../src/lib/paymentDoc.ts)（Yjs 文件）和 `store.svelte.ts`。
    - 只存在這台裝置的旅程存在 `members[].payment`（原本的文字）。共用的旅程只用 `members[].paymentEnc`（`enc:v1:<base64url(IV + 密文)>`），解開的文字只留在記憶體。
    - 加密用 AES-GCM-256，金鑰用 HKDF-SHA-256 從唯讀的密鑰計算，所以可以編輯的裝置離線時也能用。密文綁定旅程和成員，複製到別的成員或旅程就解不開。不要修改 `viewSecretOf` 和金鑰的計算方式，否則已經存下來的內容會讀不到。
    - 開始共用時，先把全部的收款方式換成密文，並清掉 Yjs 歷史和 IndexedDB 裡原本的文字，才開始連線。有填過收款方式的旅程，復原紀錄會在這時清空。換到一半就關閉網頁時，旅程清單的 `unsealed` 會留著，下次打開時先完成才連線。
    - 不是 https 的網址（localhost 除外）沒有 `crypto.subtle`：不能讀取，也不能儲存；旅程有收款方式時不能開始共用。
    - 讀不到時（上面的情況、建立行程時隨機產生的舊唯讀 key、內容損壞）顯示「無法讀取收款方式」，存下來的內容不會改變。可以加密的裝置可以在分帳設定填新的內容。
    - 伺服器不接受 `members[].payment`：儲存、存快照和回傳以前都會拿掉（`room.ts`）。唯讀連結的 `/state` 有密文。
    - 匯出的檔案（YAML、行事曆、KML）和「複製給 AI」都沒有收款方式。匯入 YAML 時一律保留原本的，檔案裡寫的不使用；要刪除時在分帳設定清空。快照的差異只寫「收款方式」。
    - 保護的範圍是伺服器儲存的資料外洩。裝置連線時會把連結的密鑰傳給伺服器，所以改過的伺服器程式可以解密；拿到連結的人也都讀得到。密文的長度看得出原本的文字大約多長。
- MCP（讓 AI 應用程式讀取與修改行程）：端點是 `POST /trip/api/mcp`，程式在 [mcp.ts](../worker/mcp.ts)（時間表整理在 [view.ts](../worker/view.ts)，寫入驗證與保護規則在 [mutate.ts](../worker/mutate.ts)），使用官方 SDK `@modelcontextprotocol/server`。只支援在伺服器建立的行程（雲端共用）：
    - 讀取工具（4 個）：`list_trips`（可以存取的行程：id、名稱、日期與 `access` 讀寫權限）、`get_trip`（整個行程的摘要或完整 YAML，附 `rev`）、`get_day`（一天的細節，附 `rev`）、`get_pool`（景點池，附 `rev`）。時間和「來不及」「勉強」用畫面的 `docToDesignView` 和 `buildDay` 計算，所以和畫面上一樣。
    - 寫入工具（9 個，只有連線中至少一個行程有修改權限時才會註冊）：`add_to_pool`、`add_items`、`update_items`、`move_items`、`delete_items`、`update_trip`、`manage_places`、`manage_stays_and_bookings`、`manage_expenses_and_members`。所有寫入都支援批次、選填 `rev` 樂觀鎖定（衝突回傳 `409` 與最新 `rev`）與 `summary`；`TripRoom` 會在暫存文件試跑驗證成功後才建立寫入前快照（`AI 修改前備份`）、以單一 Yjs transaction 寫入一筆合併變更紀錄（作者標註 `<應用程式名稱>（AI）` 或 `本機 MCP（AI）`），並立刻寫入 SQLite `doc` 資料表。
    - 成員的收款方式不提供給 AI，密文也不提供：授權讀取的 `/state`、讀取工具和 YAML 都去掉，寫入工具也不能填，修改成員時會保留原本的內容。`rev` 不包括收款方式。
    - 還錢方式（`settlement.paid[].method`，可以不填）只有 `cash`（現金）、`transfer`（轉帳）、`mobile`（行動支付）、`other`（其他），不記帳號，匯出的 YAML 和 JSON Schema 都有。`manage_expenses_and_members` 用 `addTransfers` 新增時可以填，用 `updateTransfers`（`{ id, patch: { method } }`，`null` 是清除）修改；其他值會回傳錯誤，並說明可以填什麼。讀到不認得的值時（比較新的版本寫的）當成沒有填，其他內容照常顯示。
    - 保護與提醒：`booked`（已預約）與 `flight`（班機）項目的時間、狀態、移動、互換備案與刪除預設受保護，須帶入 `force: true` 才會放行並在 `warnings` 提醒核對時間；住宿自動產生的入住／退房項目禁止直接改時間、移動或刪除（須透過 `manage_stays_and_bookings`）；仍被住宿使用的地點不可刪除；一般刪除會直接執行，並在回應 `warnings` 列出已刪除內容與可還原的寫入前快照編號（`snapshotId`）。
    - 一個連線可以存取好幾個行程。這時其他工具要用 `trip` 指定行程的 id，沒有指定時會回傳可以選的行程。只有一個可以存取的行程時不用填。一個行程讀不到時，其他行程不受影響。
    - 有設定 `OAUTH_KV` 時，非本機與本機都可以透過 OAuth token 連接 MCP 端點；沒有設定 `OAUTH_KV` 時，OAuth 網址回傳 404，非本機的 `/trip/api/mcp` 也回傳 404。直接用行程 key 呼叫 `/trip/api/mcp` 仍然只在本機接受（可編輯 key 開放全部 13 個工具，唯讀 key 只有 4 個讀取工具）。
    - 在 Claude Code 使用：先執行 `npm run dev`，再安裝 [plugin](../plugin/)：`/plugin marketplace add <這個 repo 的路徑>`、`/plugin install trip@actcfx-toolbox`、`/reload-plugins`。安裝時填 MCP 網址（終端機列出的後端 API 網址，後面加上 `/trip/api/mcp`）和行程 key。之後要換行程或埠號，用 `/plugin configure trip@actcfx-toolbox`。
    - 其他 AI 應用程式：網址相同，header 填 `Authorization: Bearer <key>`。
    - key 是分享連結 `#/k/` 後面的 `<tripId>.<secret>`，可編輯和唯讀的都可以；不接受放在網址裡的 key。直接用 key 連線時，只能存取那一個行程，而且只有本機接受。
- MCP 的 OAuth 授權：後端程式在 [oauth.ts](../worker/oauth.ts)，協定的部分使用 `@cloudflare/workers-oauth-provider`，資料存在 KV（`OAUTH_KV`）。只要有設定 `OAUTH_KV` 就會開放（沒有設定時不開放）。授權頁 `/trip/connect/`（[connect.astro](../src/pages/connect.astro)、[ConnectPage.svelte](../src/components/composite/ConnectPage.svelte)、[connect.ts](../src/lib/connect.ts)）與「更多」分頁裡的「開發者選項」（[DeveloperSheet.svelte](../src/components/composite/DeveloperSheet.svelte)，在「更多」最下方 2 秒內連點版本號 5 次無提示解鎖，狀態存於 `localStorage` 的 `trip-dev-mode`）都已完成。
    - 流程：應用程式連到 MCP 端點，得到 401 和說明文件的網址；開啟 `GET /trip/api/oauth/authorize`，瀏覽器轉到授權頁；使用者選擇行程並對可編輯行程個別切換「只能讀取｜可以修改」（預設只能讀取）後同意；應用程式用授權碼在 `POST /trip/api/oauth/token` 換取 token。
    - 授權頁使用的 API（網址都是 `/trip/api/oauth/authorize`）：

        | 請求 | 用途 |
        |---|---|
        | `GET`，沿用原本的查詢字串，header 是 `Accept: application/json` | 回傳 `handle`、應用程式的名稱和網域（`client`）、接收授權的網域（`redirect.host`，`redirect.local` 表示是這台電腦上的程式）和 `scope`（支援 `trip:read`、`trip:write` 與 `offline_access`） |
        | `POST { "handle", "approve": true, "trips": [{ "key": "<tripId>.<secret>", "perm": "read" \| "write" }] }` | 同意，最多 20 個行程，每個行程可設 `read` 或 `write`（也向下相容舊的 `keys` 陣列，全部視為 `read`）。回傳要前往的網址 `redirect` |
        | `POST { "handle", "approve": false }` | 拒絕，回傳要前往的網址 `redirect` |

    - `handle` 只能用一次，10 分鐘內有效，而且只能在同一個瀏覽器使用。有行程不能授權時，全部的行程都不會授權，回應有 `error`（`invalid_trip`、`write_requires_edit`、`too_many_grants` 或 `temporarily_unavailable`）、有問題的 `trips` 和新的 `handle`。
    - 應用程式要用自己網站上的說明文件（Client ID Metadata Document）證明身分，不開放自行註冊。只接受 PKCE S256，redirect URI 要完全相同（本機的網址可以用其他埠號）。
    - 同意時，每個選擇的行程各建立一個授權（見下一項），密鑰加密後和 token 存在一起。行程的 key 不會存在 KV。只有至少一個行程設為 `write` 且應用程式有申請 `trip:write` 時，token 才會核發 `trip:write`；若應用程式只申請 `trip:read`，授權頁維持純唯讀。
    - access token 的期限是 1 小時；更新 token 每次使用都會更換，90 天沒有使用就失效。
    - 在一個行程撤銷授權後，下一個請求就無法再存取那個行程，其他行程不受影響。全部的行程都撤銷後，下一次更新 token 時要重新授權。
    - 應用程式自己撤銷 token 後，token 馬上失效，但行程的授權清單仍然會列出它，直到 90 天沒有使用或手動撤銷。
    - 次數限制（Cloudflare Rate Limiting，計算方式是大約的，週期都是 60 秒；程式在 [rate-limit.ts](../worker/rate-limit.ts)，`OAUTH_LIMIT` 在 [oauth.ts](../worker/oauth.ts)）：未設定綁定時會略過，超過限制時回傳 `429 Too Many Requests`、`cache-control: no-store` 與 `retry-after: 60`（除了 `OAUTH_LIMIT` 回傳 `{ "error": "too_many_requests" }` 外，其餘端點回傳 `{ "error": "rate_limited", "message": "請求過於頻繁，請稍後再試。" }`）。

        | 綁定 | 端點 | 計數依據 | 上限（每 60 秒） | `namespace_id`（正式／alpha） |
        |---|---|---|---|---|
        | `OAUTH_LIMIT` | `GET`、`POST /trip/api/oauth/authorize` | 用戶端 IP（`cf-connecting-ip`） | 10 次 | `1001`／`1002` |
        | `OAUTH_TOKEN_LIMIT` | `POST /trip/api/oauth/token` | 用戶端 IP（`cf-connecting-ip`） | 30 次 | `1003`／`1004` |
        | `MCP_IP_LIMIT` | `/trip/api/mcp` | 用戶端 IP（`cf-connecting-ip`） | 120 次 | `1005`／`1006` |
        | `MCP_TOKEN_LIMIT` | `/trip/api/mcp` | 憑證的 SHA-256 雜湊（`Authorization: Bearer`、`x-trip-grant` 或 `x-trip-key`；不傳原始密鑰，沒有憑證時略過） | 60 次 | `1007`／`1008` |
        | `MAPS_API_LIMIT` | `POST /trip/api/route`、`POST /trip/api/place/search`、`POST /trip/api/place/resolve` | 用戶端 IP（`cf-connecting-ip`） | 60 次 | `1009`／`1010` |
        | `TRIPS_CREATE_LIMIT` | `POST /trip/api/trips` | 用戶端 IP（`cf-connecting-ip`） | 15 次 | `1011`／`1012` |

      MCP 的限制會在呼叫 `oauth.ts` 或 `serveMcp` 之前執行，所以未授權的大量請求也會先被擋下。
- AI 的授權（grant）：存在每個行程的 `TripRoom`，程式在 [grants.ts](../worker/grants.ts)。OAuth 的 token 用它存取行程。
    - 授權預設只能讀取目前的行程：`GET /trip/api/room/<id>/state`（完整的行程）和 `/info`（名稱和日期），header 是 `x-trip-grant: <密鑰>`。內容不包括變更紀錄和已經刪除的項目（見 [grant-state.ts](../worker/grant-state.ts)）。具備 `perm: "write"` 的授權另外可以呼叫 `POST /trip/api/room/<id>/mutate`。不能用 WebSocket、讀取快照，也不能管理授權。
    - 管理授權的 header 是 `x-trip-key: <secret>`（行程 key 在 `.` 後面的部分），不接受網址裡的 key：

        | 請求 | 用途 |
        |---|---|
        | `GET /trip/api/room/<id>/grants` | 列出授權：`id`、`client`、`host`、`created`、`used`、`role`、`perm` |
        | `POST /trip/api/room/<id>/grants` | 建立授權，內容是 `{ "client": "名稱", "host": "網域", "perm"?: "read" \| "write" }`（唯讀 key 要求 `write` 回傳 403），回傳 `id`、`secret` 和 `perm` |
        | `DELETE /trip/api/room/<id>/grants/<grantId>` | 撤銷授權，下一個請求就會失效 |

    - 可編輯的 key 可以查看和撤銷全部的授權；唯讀的 key 只能查看和撤銷用唯讀的 key 建立的授權。
    - 密鑰只在建立時回傳一次，伺服器只存 SHA-256。90 天沒有使用的授權會失效。
    - 每個行程用可編輯和唯讀的 key 各可以建立 20 個授權。名稱最多 100 個字元，網域最多 255 個字元。看不見的字元會從名稱去掉，去掉後是空白的名稱不接受。
- 匯率：「更新匯率」由 Worker 向 open.er-api.com（ExchangeRate-API 的免費版）取得，快取 12 小時。歐洲央行的匯率沒有新台幣，所以沒有使用。
- 離線使用：Service Worker（`/trip/sw.js`，範圍 `/trip/`）把網頁程式存在這台裝置，打開過一次以後，沒有網路也能打開和修改旅程，恢復網路後自動同步。程式在 [offline/](../offline/)：`sw.js` 是 Service Worker 的範本，`integration.mjs` 在建置時填入檔案清單和版本，`stop.js` 用在緊急停用。頁面上的狀態和設定在 [offline.svelte.ts](../src/design/offline.svelte.ts)。
    - 儲存的檔案：`/trip/` 的 HTML，以及它用到的 `/trip/_astro/` 檔案（JS、CSS 和字體，約 4 MB，介面的圖示包含在 JS 裡）。頁面載入完成後才開始下載。
    - 不處理的請求：`/trip/api/*`、`/trip/connect/`、`/trip/` 以外的頁面、其他網域，以及不是 GET 的請求。快取裡沒有旅程的內容和 key。離線時不能用 Google 地圖、搜尋地點、計算交通時間和更新匯率。
    - 版本：由檔案的內容計算，寫在 HTML 的 `<meta name="trip-build">`。每個版本有自己的快取 `trip-app:<版本>`，全部的檔案都下載完成才啟用，所以不同版本的檔案不會混用。任何一個檔案失敗時，繼續使用原本的版本。
    - 更新：HTML 一律先向網路拿，3 秒沒有回應、斷線或伺服器錯誤（5xx）時才用存下來的，所以部署後下一次打開就是新版。檔名有 hash 的檔案先用存下來的。每次打開時檢查 `sw.js`，新版本在背景下載，內容沒有改變的字體直接從舊版本複製。舊版本的頁面都關閉後，才刪除舊版本的快取。
    - 「更多」頁的「離線使用」預設打開，設定存在這台裝置的 localStorage（`trip-offline`，關閉時是 `0`）。關閉時解除註冊並刪除快取。
    - 「更多」頁的「清除快取」重新下載最新版，全部下載完成後才換掉存下來的檔案，所以下載失敗時不會失去離線版本。沒有網路時不能按。它不會重新整理頁面，也不會刪除旅程、草稿和設定。右邊的大小是解壓縮後的大小。
    - 開發伺服器和不是 https 的網址（localhost 除外）不使用 Service Worker，兩個設定顯示「無法使用」。要在本機測試時，執行 `npm run build && npx wrangler dev`。
    - 緊急停用：
        1. Cloudflare 後台 → Worker → Settings → Build → Build variables and secrets，加上 `TRIP_OFFLINE`，值是 `off`。正式網站和測試網站要分開設定。
        2. 重新建置最新的 commit（重試最近一次的建置，或 push 一個 commit）。這時 `/trip/sw.js` 會換成 `stop.js`。
        3. 用 `curl -s https://<網域>/trip/sw.js | head -2` 確認內容是緊急停用用的 Service Worker。
        4. 已經安裝的裝置連上網路並打開旅攜歸時，會解除註冊並刪除快取；如果那一次仍然顯示舊版，再打開一次就會恢復。旅程不受影響。
        5. 問題修正後，刪除 `TRIP_OFFLINE` 並重新部署，裝置會自動重新安裝。
    - 不要直接刪除 `sw.js` 或這個功能的程式：找不到 `sw.js` 時，瀏覽器會繼續使用已經安裝的 Service Worker。要移除功能時，先部署緊急停用的版本。
    - 主畫面的 App：manifest 是 [manifest.webmanifest](../public/manifest.webmanifest)，由 [AppManifest.astro](../src/components/composite/AppManifest.astro) 換掉入口網站的。裡面不寫 `start_url`，瀏覽器會使用加入主畫面時的網址，所以在共用的旅程頁（`#/k/`）加入時，會直接打開那份旅程。iOS 的主畫面 App 和 Safari 分開儲存資料，只存在 Safari 的旅程（`#/t/`）在 App 裡看不到，要先開啟共用。第一次打開時要有網路。
- 測試：`npm test -w @toolbox/trip`（單元測試，vitest）。離線使用的測試是 `projects/trip/tests/e2e/service-worker.cjs`，使用建置後的檔案，並自己開伺服器模擬斷線和部署新版（用法在檔案開頭）。其他畫面測試使用開發伺服器，所以不會受到 Service Worker 影響；用建置後的網站執行時，要在 `newContext` 加上 `serviceWorkers: "block"`，否則 Playwright 可能攔截不到請求。後端同步測試是 `projects/trip/tests/e2e/sync-api.mjs`，唯讀 key 的測試是 `projects/trip/tests/e2e/view-key-api.mjs`，收款方式加密的測試是 `projects/trip/tests/e2e/payment-share.cjs`（用瀏覽器共用旅程，並搜尋傳送的內容和伺服器的檔案），MCP 測試是 `projects/trip/tests/e2e/mcp-api.mjs`（讀取、全部的寫入工具、修改前的快照，以及應該被拒絕的修改），AI 授權的測試是 `projects/trip/tests/e2e/grants-api.mjs`（讀取和修改的授權），OAuth 的測試是 `projects/trip/tests/e2e/oauth-api.mjs`，包括只能修改選了「可以修改」的行程（都需要 `npx wrangler dev`；OAuth 的測試還需要 `OAUTH_KV`、`OAUTH_LIMIT` 和網路連線），介面與互動的端對端測試在 `projects/trip/tests/design/`，用 `lib/open.cjs` 從首頁進入旅程。
