# 旅攜歸：待辦事項和接手需要的上下文

更新日期：2026-12-11。介面設計先看[全站設計規範](../../../docs/DESIGN.md)，再看[旅攜歸專屬規範](design-style.md)。

## 1. 現在在做什麼

- 旅攜歸（`projects/trip/`）以 `/trip/` 為唯一版本（元件在 [components/trip](../../../components/trip/)，資料和互動邏輯在 `src/design/`，目前正在從記憶體範例 `sample.ts` 串接至 `src/lib/` 與 Durable Object 後端）。
- 目前的重點是行程表和景點池的互動：拖移改變順序、拖到別天、拖進拖出景點池、改變後重新計算交通和時間、各種動畫。
- 設計原本以 Claude 畫布原型（https://claude.ai/artifact/QomJBJnFvQEGEbZma4U31f）為準；**2026-12-10 起暫停同步畫布，只改程式**，畫布已經落後程式很多。

## 2. Git 狀態

- branch：`feat/trip-planner`（最後的 commit `3124281 Feat: Add trip planner and alpha deployment`）。
- **之後的改動全部還沒有 commit**：SITE_URL（alpha 的預覽圖）、新版面的所有元件和互動、這兩份文件、`tests/design/`。
- `alpha` branch 停在 `3124281`，所以 alpha 網站沒有拖移等新功能。要更新 alpha：先 commit，再 merge 或 push 到 `alpha`（Cloudflare 的 `actcfxtoolbox-alpha` Worker 會自動部署）。
- 規則：每一個會改變 git 狀態的操作（commit、push、PR、切換 branch）都要先問使用者，每次允許只限當次。說「commit」時，先跑 `git diff --cached`，寫好 commit message 給使用者看，同意後才 commit。commit 不寫 co-author，也不提 Claude。不要直接在 main 上 commit。

## 3. 程式的結構

Svelte 元件在 [components/trip/composite](../../../components/trip/composite/)。下表其餘相對路徑以 `src/design/` 為起點。

| 檔案 | 內容 |
|---|---|
| [共用 tokens.css](../../../packages/shared/tokens.css) | 顏色、陰影、曲線、字重（淺色、深色、手機） |
| `sample.ts` | 範例資料（行程、景點池、子行程、注意事項）；`Item` 的欄位說明 |
| `timeline.ts` | 把一天的資料整理成畫面用的列和卡片（`buildDay`、`Row`、`Block`）；景點池的列（`poolRows`）；子行程和備案的列（`detailRows`）；行程表加上放的位置（`slotted`、`dragIdsOf`）；地圖的點（`pinsOf`） |
| `order.svelte.ts` | 拖移後的狀態（順序、刪掉、加入、移到別天、放回景點池）和**重新計算**（`arrange`）；拖移時的預覽（`previewDrop`、`dragging`、`withoutItem`）；移動的保險（`keepItem`） |
| `travel.ts` | 兩個地點之間的交通時間（現在是假資料，之後換成 Google Maps Routes API 或 Apple MapKit，介面不變） |
| `shared.svelte.ts` | 電腦和手機共用的狀態（分頁、哪一天、打開的行程、篩選…），換版面時留著 |
| `Desktop.svelte`、`Phone.svelte` | 電腦版、手機版的頁面（寬度 760px 以下用手機版） |
| [Catalog.svelte](../../../components/trip/composite/Catalog.svelte) | 入口網站提供旅攜歸元件總覽（`/components/trip/`） |
| `ui/` | [旅攜歸元件](../src/design/ui/index.ts)和[共用元件](../../../packages/shared/ui/index.ts)，用 `phone` 切換版面 |
| `ui/reorder.ts` | 拖移的手勢和「放在第幾個」的判斷（`use:reorder`）；放的位置由列表自己畫 |
| `ui/motion.ts` | 行程卡拖移和刪除動畫。[共用動畫](../../../packages/shared/ui/motion.ts)處理列表重新排列和換頁 |
| [共用 spring.ts](../../../packages/shared/ui/spring.ts) | JavaScript 用的同一條 spring 曲線 |

### 重新計算的規則（`order.svelte.ts` 的 `arrange`）

- 從第一個改變的地方（前一個行程換了）開始往後算；拖回原本的順序就恢復原本的資料。
- **交通**：前一個地點換了才重新計算（`estimateTravel`）。手動調整過的交通（`travelPinned`）不重新計算，旁邊出現紅色「!」，點開可以「重新計算」或「保留」。
- **時間**：彈性行程 = 前一個結束 + 交通 + 提前到 + 排隊，停留的長度不變。預約（`fixed`）、手動調整過（`pinned`）、班機的時間固定，顯示成藍色。
- **趕不上固定行程時**：只有預約前的「彈性時間」會跟著縮短或畫掉顯示「沒有了」，不再自動刪除其他行程或附屬行程；來不及抵達的固定行程只顯示「來不及」（或保留時間內的「勉強」），不顯示「+N」，也不會把晚到傳遞給後面的行程。
- 飯店的出發、抵達不是固定時間；晚上回飯店的時間跟著最後一個行程改。

## 4. 執行和測試

- 開發：`npm run dev -- trip --host`（從 3000 開始找埠號；旅攜歸通常是 3001，網址 `http://localhost:3001/trip/`）。開發伺服器偶爾會給舊的模組，用 `touch` 改過的檔案就好。
- 建置：`npm run build -w @toolbox/trip`。
- 單元測試：`npm test -w @toolbox/trip`（vitest，目前 60 項）。
- 型別檢查：`npx svelte-check --workspace projects/trip --threshold error`。目前有 4 個舊的錯誤（`ImportExport.svelte`、`PlaceEditor.svelte`、`Desktop.svelte` 的 `Sel | null`、`TripCard.svelte` 的 snippet 型別），不是這次的改動造成的。
- **畫面和互動的檢查**（Playwright，在 `tests/design/`，要先開開發伺服器）：

  ```
  NODE_PATH=$PWD/node_modules node projects/trip/tests/design/<檢查>.cjs http://localhost:3001/trip/ <截圖資料夾>
  ```

  全部跑一次：`sh projects/trip/tests/design/run-all.sh`（截圖放在 `/tmp/trip-design-shots/`）。每個檔案開頭有註解說明它檢查什麼。網址加 `?debug=drag` 會在畫面上列出拖移收到的觸控事件（查手機的問題用）。

## 5. 使用者的工作規則（摘要；完整的在 `CLAUDE.md` 和記憶）

- 回覆用繁體中文（台灣用語），依 ASD-STE100 寫；少用「逐O」；不要電報式的短語；附 APA 格式的來源。
- 程式碼縮排四個空白；引用程式碼附連結；改了或新增檔案要說改了什麼、為什麼。
- 做測試要說做了哪些、輸出在哪裡；每次跑之前先 `git diff`。
- 只在專案資料夾、`/tmp`、`~/.claude/` 讀寫。
- **大的功能不要一次做完**：先說計畫，等確認；前端分成小項目。
- 使用者說「先不管手機」時，手機只維持能用，不做新的互動。

## 6. 待辦事項

### 使用者排進來的（還沒做）

1. **手機切換頁面時的動畫改成左右移動**（切換分頁、日期）。
2. **拖起和放下的動畫時間一致**：拖起（`shrinkToPool`，0.47 秒）和放下（`land` 約 0.75 秒、`growIn` 約 0.6 秒）的時間不一樣。

### 手機（之前說先不管）

3. 手機還沒有電腦的這些行為：拖起時預覽拿掉的樣子（時間重新計算）、浮起來的卡片縮成景點池變種、`growIn` 的動畫、地圖顯示拖著的行程。放的位置、排序和加入的框、`reflow`、`land` 已經是共用的。
4. `?debug=drag` 的診斷顯示：確認 iPhone 上拖移沒問題後拿掉（`ui/reorder.ts` 的 `dbg`）。

### 要等功能

5. **復原、重做**：按鈕還沒有功能。
6. **編輯時間和交通**：編輯按鈕還沒有功能。改了時間就設定 `pinned`，改了交通就設定 `travelPinned`（之後就不會被重新計算）。
7. **交通時間接 Google Maps 或 Apple 地圖**：換掉 `travel.ts` 的 `estimateTravel`。地圖現在是示意圖（4 個固定的點位）。

### 之後才做（等使用者提起）

8. **貼 Google 地圖網址加入景點池／自動帶入**：Worker 展開短網址、讀網址裡的名稱和座標、用 Places API (New) 查。先確認後端的範圍，再做原型。接上後，於新增或編輯行程表單的「名稱」欄輸入地點名稱或貼上 Google 地圖網址時，也應自動帶入地點名稱、地址、座標與建議分類。
9. **「更多」分頁放旅行用的 App**：做到「更多」那一部分時再確認要列哪些。
10. 整體計畫的其他階段（同步、分享、Google Maps、提醒…）在 `~/.claude/plans/google-map-splendid-blossom.md`。

### 還沒釐清

11. 使用者之前說「總覽的卡片點擊…整個卡片動作」，問了細節但還沒有回覆。

### 小的整理

12. `tokens.css` 深色模式（`@media (prefers-color-scheme: dark)`）裡有 4 行重複、縮排不對的變數（`--chip-on`、`--card-shadow`、`--card-lift`、`--card-float`），值一樣，可以刪掉重複的。
13. `TimelineBlock` 和 `ItemDetail` 還是一個元件用 `phone` 參數切換；做手機的互動時再拆成電腦版和手機版。

## 7. 這一段時間的重要決定（2026-12-10～11）

- 景點卡（PlaceCard）刪掉，全部用行程卡（TripCard）；子行程和備案也用行程卡的模板。
- 拖移改成**資料驅動**：放的位置是列表裡的一項，所有動畫集中在 `ui/motion.ts`。舊的做法（疊上去的虛線框、自己推開卡片、遮罩）都刪掉了。
- 拖起來就當作拿掉了；景點池的卡片拖進行程是「移過去」（景點池不再留著）。
- 可以點的提示和按鈕一樣（元件自己的底色變深）；可以拖的再往上浮。
- 飛機可以拖（固定時間）；飯店不能拖。
- 打開行程資訊時：其他行程可以點、可以拖；拖它自己時資訊先收起，放下後還在行程表裡就再打開。
