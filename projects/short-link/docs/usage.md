# 短網址使用說明（維護用）

全站共用的架構、指令和部署方式在[使用說明](../../../docs/USAGE.md)。

- 把任何 http 或 https 網址縮成 `/s/<代碼>`。只有自己使用（`project.json` 的 `private`），所以建立、查看和刪除都需要密碼；打開短網址不需要。
- 代碼：
    - 沒有自訂時，由伺服器產生 6 個小寫英數字，相同的網址用同一個代碼。
    - 自訂代碼可以使用英文、數字和 `-`，開頭和結尾不能是 `-`。大寫會改成小寫，打開時不分大小寫。
    - 一個網址可以同時有隨機的代碼和很多個自訂代碼。只有自訂代碼的網址，再次縮短而沒有寫代碼時，會產生隨機的代碼。
    - 自訂代碼和分享的題目共用 `/s/`，不會取代已經有其他內容的代碼（API 回傳 409）。過期的題目最多 1 天後刪除，刪除後它的代碼才可以使用。
    - 自訂代碼在資料表的 `hash` 欄位是 `code:<代碼>`，不是網址的 SHA-256。
- 頁面在 `/short-link/`，元件是 [ShortLinkApp.svelte](../src/components/composite/ShortLinkApp.svelte)。呼叫後端的程式在 `src/lib/links.ts`；檢查網址的 `src/lib/url.ts` 和檢查代碼的 `src/lib/code.ts` 由頁面和後端共用。
- 後端在 [worker/](../worker/)，也負責題目練習的分享。`index.ts` 是 API（端點列在檔案開頭），`store.ts` 是 Durable Object `LinkStore`，`table.ts` 是資料表和次數限制。`/s/*` 也要列在 `wrangler.toml` 的 `run_worker_first`。
- 密碼是祕密值 `SHORT_LINK_PASSWORD`，部署前要先設定（見[使用說明](../../../docs/USAGE.md#cloudflare-部署設定一次性)的「祕密值」）。沒有設定時不能登入，但是分享題目和打開 `/s/<代碼>` 不受影響。登入後密碼記在那台裝置；換了密碼，每台裝置都要重新輸入。
- 限制：

    | 項目 | 限制 |
    |---|---|
    | 密碼錯誤 | 每個 IP 每分鐘 10 次 |
    | 網址長度 | 8,000 個字元 |
    | 自訂代碼長度 | 32 個字元 |
    | 分享題目的次數 | 每個 IP 每分鐘 10 次，全部加起來每天新增 100 份 |
    | 分享題目的大小和保留時間 | 100 KB、1 年（再分享相同的題目會重新計算） |

- 短網址會保留到刪除為止。刪除後馬上失效，不能復原。
- 測試：`npm test -w @toolbox/short-link`（單元測試，vitest）。後端測試是 `projects/short-link/tests/e2e/api.mjs`，瀏覽器測試是 `projects/short-link/tests/e2e/page.cjs`（包括分享題目和首頁的卡片）和 `projects/short-link/tests/e2e/password.cjs`（顯示密碼的按鈕），執行的方法寫在檔案開頭。
