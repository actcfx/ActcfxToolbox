# Actcfx Toolbox 設計規範

入口網站和 `projects/` 下的工具共用這份規範。新增或修改介面時，先選用[共用元件](../packages/shared/ui/index.ts)。共用樣式以 [tokens.css](../packages/shared/tokens.css) 為準。各工具的文件只記錄專屬版面、資料狀態和互動，例如[旅攜歸設計規範](../projects/trip/docs/design-style.md)。

### 使用這份規範

| 目前要決定什麼 | 從哪裡開始 |
|---|---|
| 畫面要放哪些內容 | [資訊與版面](#1-資訊與版面)、[文字與圖示](#3-文字與圖示) |
| 字要多大、間距和尺寸用多少 | [文字與圖示](#3-文字與圖示)、[尺寸與間距](#4-尺寸與間距) |
| 要用哪種控制項 | [元件與操作](#5-元件與操作) |
| 使用者怎麼知道可以點或拖 | [卡片和陰影](#6-卡片和陰影)、[動畫](#7-動畫) |
| 要套用哪個顏色 | [顏色與主題](#2-顏色與主題) |
| 如何確認設計符合規範 | [交付前檢查](#8-交付前檢查) |

所有元件和變種都列在 `/components/` 的元件總覽。新增元件或變種時，先放進元件總覽，再用到畫面上。

## 1. 資訊與版面

- **只留有用的字**。保留名稱、數值、單位、必要的操作標籤和錯誤訊息。控制項已能表達的狀態不用再寫一次。空白區域不用補解說。用白話直接的文字說明，避免空泛修飾詞或內部技術名詞（例如資料結構版本號）。
- **用明暗區分層次**。電腦由下往上是頁面、區塊、卡片。手機省略區塊，直接在頁面上排卡片。兩種主題都是上層較亮。
- **用間距分組**。卡片和列表使用無框色塊。同一張卡片內的列相隔 2px（[尺寸與間距](#4-尺寸與間距)的例外之一）。保留鍵盤焦點和拖放位置等有操作意義的外框。
- **依內容決定版面切換點**。窄畫面先保留主要內容和常用操作。桌面可並排的詳情，手機可放到底部面板。滑鼠滑過才出現的操作，也要能用鍵盤和觸控完成。
- **同工具維持一致內容寬度**。同一個工具內性質相同的單欄分頁或視圖使用同一個 `max-width`，切換分頁時版心不左右跳動。
- **載入時保留空間、避免跳動**。非同步資料和圖片預留預期高度或空間；資料載入完成前不先顯示「尚無資料」，避免畫面先閃空狀態再跳出內容。

## 2. 顏色與主題

在頁面或共用版型載入 `@toolbox/shared/tokens.css`。預設跟隨系統，手動切換使用[主題工具](../packages/shared/theme.ts)。手機版容器加上 `.phone`，套用手機的表面、陰影和觸控樣式。

1. 大部分的顏色要低彩度。鮮豔的顏色只留給需要注意的少數東西（主要按鈕）。
2. 灰階測試：把畫面變成灰色時，層次還要看得出來（明暗決定層次，不是色相）。
3. 一個主色加大量中性色：約 60% 底色、30% 文字和表面、10% 強調色。
4. 只用 [tokens.css](../packages/shared/tokens.css) 的變數，不在元件裡寫色碼，也不臨時調顏色。需要新的顏色時，先加進 tokens.css，寫明用途，並把兩種主題的值寫在同一行：`var(--if-light, 淺色的值) var(--if-dark, 深色的值)`。
5. 顏色依用途命名（`--ink2`、`--warn`），不依外觀。
6. 黃色留給主要操作和選中狀態。靜態強調用藍色色階。錯誤和刪除用紅色（`--warn`），提醒用深黃色（`--remind`），都搭配文字或圖示。
7. 每個狀態都要設計：一般、滑過、按下、鍵盤選到、停用。鍵盤選到的樣式見[尺寸與間距](#4-尺寸與間距)。
8. 深色模式不是反轉：用深灰、越上層越亮，鮮豔的顏色降低彩度。
9. 要閱讀的字對比至少 4.5:1，而且要在字實際會放的每一種底色上都做到（頁面、區塊、卡片、按鈕底色、資訊列）。不只用顏色表達（同時用字或圖示）。
    - 放在 `--sec-soft`（資訊列）上的藍字用 `--sec-text`，不用 `--accent-text`（對比只有 4.18:1）。
    - 停用狀態（透明度 0.35，沒有底色的圖示按鈕 0.2，電腦頂欄的圖示按鈕 0.28）不受 4.5:1 限制，但要搭配游標或其他提示。按鈕停用時留在原位，不隱藏。
10. 淺色模式的陰影取自藍色色階最深的一階 `#253456`。深色模式用半透明黑色。
11. 標籤（Tag）：淺色的底加深色的字（深色模式：低彩度的暗底加淺灰字）。字不用標籤的色相。
12. 圖表的分類用 `--cat-*`，彩度比其他顏色高，才分得出來；只用在圖形上，字仍然用 `--ink` 和 `--ink2`。旁邊一定有名稱和數值，不只靠顏色。顏色跟著分類，不隨順序改變。新增或修改時，任兩個顏色在一般視覺和紅綠色盲下都要分得出來。

### 主要的顏色

| 用途 | 淺色 | 深色 | 變數 |
|---|---|---|---|
| 頁面底色 | `#E5E5EA` | `#000000` | `--bg` |
| 區塊 | `#F2F2F7` | `#1C1C1E` | `--panel` |
| 卡片 | `#FFFFFF` | `#2C2C2E` | `--fill` |
| 文字 | `#1D1D1F` | `#F5F5F7` | `--ink` |
| 次要文字 | `#5A5A5F` | `#AEAEB2` | `--ink2` |
| 主要操作、選中狀態 | `#F7CB0D` | `#E4BF3D` | `--accent` |
| 不能點的強調 | `#4C6293` | `#8BA4DA` | `--accent-text` |
| 資訊列底色 | `#BBDAFA` | `#253456` | `--sec-soft` |
| 錯誤、刪除 | `#C21F2C` | `#FE5C5C` | `--warn` |
| 提醒 | `#856900` | `#E4BF3D` | `--remind` |

手機沒有「區塊」這一層：淺色頁面底色是 `#F2F2F7`、卡片 `#FFFFFF`。深色頁面底色是 `#111113`（不用純黑，卡片的陰影才看得到）、卡片 `#1C1C1E`。

## 3. 文字與圖示

- 字體：M PLUS 2（可變字重），沒有的字改用系統字體（`--font`）。
- **字重只用兩級**：一般 400（`--regular`）、粗 700（`--bold`），標籤也一樣。有顏色的字和強調的控制項（主要按鈕、選中的分頁和選項）用粗。
- **字級一律用偶數**，只從下表挑。行高是 4 的倍數。電腦和手機一樣。

| 用途 | 字級 | 行高 | 字重 | 變數 |
|---|---|---|---|---|
| 標籤、28px 的小選項和篩選、手機分頁列的字、版本號和計數 | 12px | 16px | 一般 | `--text-xs`、`--line-xs` |
| 補充資訊、時間、按鈕（包括 32px 的小按鈕）、分頁、分段控制和輸入欄的字 | 14px | 20px | 一般（強調用粗） | `--text-s`、`--line-s` |
| 內文、列表名稱、大控制項的字 | 16px | 24px | 一般 | `--text-m`、`--line-m` |
| 頂欄標題 | 18px | 24px | 粗 | `--text-l`、`--line-l` |
| 小標題（h3） | 20px | 28px | 粗 | `--text-h3`、`--line-h3` |
| 區塊標題（h2） | 24px | 32px | 粗 | `--text-h2`、`--line-h2` |
| 頁面標題（h1） | 32px | 40px | 粗 | `--text-h1`、`--line-h1` |
| 首頁大標 | 56px | 64px | 粗 | `--text-display`、`--line-display` |

- 不用 11、13、15、17px 這類奇數字級。小於 12px 的字不用。奇數字級改成小一級的偶數（13px 改成 12px），但不小於 12px。
- 行高用 px 寫，不用 1.4、1.5 這類倍數，避免算出 19.6px 這種不是 4 的倍數的值。
- 時間和小字一樣大（14px）。程式碼和元件名稱也用同一套字級，等寬字體（`--font-mono`）只用在程式碼。
- **日期與分隔符全站統一**：完整日期用補零的 `YYYY/MM/DD`（例如 `2026/12/08`），日期時間用 `YYYY/MM/DD HH:mm`，日期區間用 `YYYY/MM/DD – MM/DD`（跨年兩邊都寫年份），行程內短日期用 `M/D（週）`（例如 `3/1（一）`）。同一行並列多項次要資訊時，統一用半形中點加前後空格 ` · ` 分隔（例如 `一般動詞 · 5 個動詞`），不混用全形 `・` 或其他符號。
- **對齊只用 CSS 的對齊**（grid 的 `align-self`、flex 的 `align-items`），不用 px 或 em 的位移。在 Chromium 調好的位移在 iPhone Safari 會偏。修正字體上下空隙不一樣的位移是例外（見[尺寸與間距](#4-尺寸與間距)的〈例外〉）。
- 色塊和圖示旁的字用 `text-box: trim-both cap alphabetic`（class `.t`），讓字的框剛好是字的大小，再用 `align-items: center` 置中。
- 優先使用[共用圖示](../packages/shared/icons.ts)。圖示一律使用單色 SVG，不用 emoji 充當圖示，也不用星星（✨）這類裝飾符號。只有圖示的按鈕要提供可供螢幕報讀軟體讀取的操作名稱。同一個畫面有好幾個文字相同的按鈕時，用 `Button` 的 `ariaLabel` 寫完整的名稱（例如「複製帳戶」），裡面要有按鈕上的文字。
- 圖示大小用 12px（12px 的字旁邊）、16px（小按鈕、列表內、14px 的字旁邊、電腦頂欄）、20px（圖示按鈕、44px 的按鈕、電腦頂欄的返回）或 24px（手機的分頁列）。

## 4. 尺寸與間距

**排版用的 px 一律是 4 的倍數**：間距（`padding`、`margin`、`gap`）、寬、高、圓角、位置和位移都一樣。不是 4 的倍數時，改成最接近的 4 的倍數；剛好在中間時（例如 6、10、14px）往下取。

間距、圓角、字級和控制項高度都有變數，寫在 [tokens.css](../packages/shared/tokens.css)。元件引用變數，不直接寫數字；間距、圓角、字級和行高由單元測試 [design-tokens.test.ts](../projects/trip/tests/design-tokens.test.ts) 檢查，`npm test -w @toolbox/trip` 會執行。

| 項目 | 可用的值 |
|---|---|
| 間距 | 4、8、12、16、20、24、32、40、48、64px。變數是 `--space-1` 到 `--space-16`，名稱的數字乘以 4px，例如 `--space-3` 是 12px。 |
| 圓角 | 4px（小色塊，`--radius-xs`）、8px（一般按鈕、輸入欄，`--radius-s`）、12px（卡片、44px 的大按鈕，`--radius-m`）、16px（區塊、面板、頂欄，`--radius-l`）、高度的一半（膠囊和圓形，`--radius-full`）。**裡面的圓角 = 外面的圓角 − 兩者之間的距離**：例如外框 `padding: 4px`、裡面的按鈕圓角 8px，外框的圓角就是 12px。調整時先保留裡面元件自己的圓角，再算外框。外框加上 `.nest`（[tokens.css](../packages/shared/tokens.css)），裡面的元件用 `var(--radius-inner)`，就會自動計算；預設是圓角 12px、距離 4px，其他數值用 `--nest-radius` 和 `--nest-gap` 設定。距離大於或等於外框的圓角時，裡面的圓角不受限制。 |
| 連續圓角 | 全部的圓角都是連續圓角（`corner-shape: superellipse(1.5)`），由 `tokens.css` 統一設定。同樣的數值看起來比較方，所以 `--radius-*` 會乘以 `--corner-scale`（1.35）；上面寫的是放大前的數值。膠囊和圓形要寫 `corner-shape: round`，單元測試會檢查。瀏覽器不支援時，使用一般的圓角和原本的數值。 |
| 四邊的留白 | 同一層的上、下、左、右看起來要相等，從看得到的字或圖示量到邊緣。文字的行高、靠右對齊的欄位和沒有底色的圖示按鈕本身就有留白，所以數值要扣掉這些距離，例如行程列寫 `16px 16px 16px 12px`。例外：景點池的卡片左右是 12px，小字才放得下；按鈕和輸入欄依下面的高度規則。 |
| 控制項高度 | 24px（跟著內容臨時出現的小按鈕，`--control-2xs`）、28px（小選項、篩選，`--control-xs`）、32px（小按鈕、分頁、分段控制、選項，`--control-s`）、36px（一般按鈕、輸入欄，`--control-m`）、44px（大，手機，`--control-l`） |
| 按鈕的留白和圓角 | 依高度換算，再取 4 的倍數：左右留白約高度的 1/3，圓角約高度的 0.22。32px 和 36px 的按鈕是留白 12px、圓角 8px；44px 的按鈕是留白 16px、圓角 12px。沒有底色的按鈕（`link`、`plain`）留白比較小，避免字和旁邊的東西離太遠。電腦頂欄裡有文字的按鈕都是 36px，由 `TopBar` 設定，不分 `sm` 和預設。 |
| 圖示按鈕 | 32px（小，`--control-s`）、36px（電腦頂欄，由 `TopBar` 設定）、40px（一般，`--control-icon`）、44px（大，手機頂欄，`--control-l`）。圖示是 20px；32px 的按鈕和電腦頂欄用 16px，電腦頂欄的返回按鈕旁邊是 18px 的粗體標題，用 20px。不能按的圖示透明度是 0.2，電腦頂欄是 0.28。圓角：32px 到 40px 用 8px（頂欄圓角 16px − 按鈕到邊緣的 8px），44px 用 12px。 |
| 標籤高度 | 16px（小）、20px（一般） |
| 頂欄高度 | 56px（電腦）、60px（手機，`--topbar-phone`）。電腦的圖示按鈕和有文字的按鈕是 36px，離左右邊緣 8px；`NavBar` 是 40px 的圓角底軌（圓角 12px、留白 4px、離頂欄上下邊緣 8px），內層分頁 32px（圓角 8px、左右留白 12px），滑過選中的分頁時底色會變深。圖示按鈕之間 4px，有文字的按鈕和前面的按鈕距離 8px。手機的圖示按鈕也離上下和左右邊緣 8px。手機的 `actions` 有自訂的操作時，離螢幕右邊 16px。 |
| 手機分頁列 | 高 64px（`--tabbar-height`），離底部 12px（`--tabbar-gap`）。`--tabbar-clear` 是它總共佔用的高度，含 iPhone 的 Home 指示條。捲動內容底部的留白是 `calc(var(--tabbar-clear) + var(--space-10))`。 |
| 捲軸 | 滑塊 6px，外圍共 10px，顏色用 `--sep`。圓角區塊裡會捲動的元素加上 `.inset-scroll`（[tokens.css](../packages/shared/tokens.css)）和 `use:scrollHide`（[scrollbar.ts](../packages/shared/ui/scrollbar.ts)）。平常隱藏，捲動中或滑鼠靠近捲軸時才出現，停止 0.8 秒後淡出。滑過滑塊時變深，抓住時更深。捲軸兩端留 12px，不排到圓角外面；圓角是 16px 時把 `--scroll-inset` 設成 `16px`。內容仍然捲到區塊的邊緣。使用滑鼠時，捲軸固定佔用右邊的 10px，沒有超出高度時也保留。這個寬度算在右邊的留白裡面，所以左右的留白看起來相等，寬度也不會跳動。容器左右的 padding 要大於 10px，右邊寫成 `calc(var(--space-5) - var(--scroll-w))`；元件不用自己設定 `overflow-y`。觸控裝置使用系統的捲軸，不佔寬度，`--scroll-w` 是 0。 |
| 最小觸控範圍 | 電腦 32×32px，手機 44×44px。看起來比較小的控制項，用透明的外圍補足（手機的按鈕往外多 8px，見 `tokens.css`；分頁列的分頁往上下多 4px，見 `NavBar`）。 |

**例外**（都不是排版用的間距）：

- 線和框的粗細：1px、2px。包括拖放位置的虛線框。
- 鍵盤選到的外框：`outline: 2px solid currentColor`，`outline-offset: 2px`。所有控制項都用這一組，不另外設計。
- 同一張卡片內的列、同一個控制項內的選項（分頁、分段控制）相隔 2px（`--space-row`）。
- 修正字體上下空隙不一樣的位移（例如 `--note-shift`、圖示的 `-0.28em`）。只用在 `text-box` 修不到的地方，並在程式旁邊寫明原因。
- 陰影的位移和模糊（見[陰影對照表](#陰影對照表)）。
- 依內容或比例算出來的值（例如 `Splitter` 的比例、文字寬度、`1fr`）。

除了上面修正字體空隙的例外，不要用 1px、2px 或 0.1em 這類小位移去對齊文字，改用 CSS 的對齊（見[文字與圖示](#3-文字與圖示)）。

## 5. 元件與操作

### 元件放在哪裡

1. **基礎元件預設共用**。單一控制項或顯示單位放在 [shared/base](../packages/shared/components/base/)，即使目前只有一個專案使用。例如 [Button](../packages/shared/components/base/Button.svelte) 即使含有圖示，仍只執行一個動作。
2. **組合元件依用途分類**。能跨工具使用的組合放在 [shared/composite](../packages/shared/components/composite/)，例如 [ThemeToggle](../packages/shared/components/composite/ThemeToggle.svelte) 結合圖示按鈕、旋轉動畫和主題切換。依賴專案資料或流程的組合放在 [hub](../src/components/composite/)、[trip](../projects/trip/src/components/composite/)、[quiz](../projects/quiz/src/components/composite/) 或 [jp-verbs](../projects/jp-verbs/src/components/composite/) 的 `composite/`，例如 [TripCard](../projects/trip/src/components/composite/TripCard.svelte)。
3. 路由和版型留在原本的 `src/pages/` 和 `src/layouts/`。狀態、資料轉換與動畫留在各自的模組。新增共用元件時，同步更新對應的套件匯出入口。

**舊版例外**。各專案預設只建立 `composite/`。日語動詞整理的舊版 [Icon.astro](../projects/jp-verbs/src/components/base/Icon.astro) 暫留在該專案的 `components/base/`，預計隨舊版移除。新元件請使用共用基礎元件或其變種。

### 新增元件前的設計覆核

共用元件已經過設計。設計草圖、撰寫新頁面或修改既有介面時，都先查閱 `/components/` 的元件總覽和[共用元件目錄](../packages/shared/components/)。這項規則也適用於頁面內的單一區塊或控制項。

1. **先用現有元件**。先看現有參數和變種，再嘗試組合。例如分類導覽用 `NavBar`，章節連結用帶有 `href` 的 `Button`。不要在頁面內重新製作相同的外觀與互動。
2. **確認缺少的功能**。如果現有組合無法完成操作，先評估能否擴充現有元件。只有確實需要獨立元件時，才提出新增方案。
3. **提交設計覆核**。覆核由專案擁有者（actcfx）確認。說明使用情境、評估過的共用元件與限制、需要獨立元件的原因。附上設計草圖或互動說明，列出主要狀態、電腦與手機的差異，以及預計放置的位置。

**共用和專案專屬元件都要先通過設計覆核，才能新增。** 等待覆核時，可繼續完成使用現有元件的部分。

### 選用元件

- **涉及元件的改動只改那個元件**：狀態（滑過、按下、選中）是元件自己元素的樣式，需要時用 CSS 變數傳給子元件。不用遮罩或頁面的程式去模擬。只有涉及元件之間的互動時，才改其他檔案。
- **禁止彈窗套彈窗**：開啟 `ModalDialog` 或 `BottomSheet` 後，次級流程一律在原面板內切換內容或原地展開，不在已開啟的彈窗上再疊第二層彈窗。

| 要做的事 | 元件與用法 |
|---|---|
| 執行動作或前往連結 | [Button](../packages/shared/components/base/Button.svelte) 的 `primary` 用於主要動作，`soft` 用於次要動作。警告操作用 `tone="warn"`。提供 `href` 時使用連結。跟著內容臨時出現的按鈕用 `pill`，例如交通提示的「重新計算」和「保留」；一直都在的按鈕不用 `pill`。浮在捲動內容上面的主要動作用 `floating`：圓角矩形，有陰影，停用時底色也不透明。 |
| 安排頂欄 | [TopBar](../packages/shared/components/composite/TopBar.svelte) 只有一列：左側放返回、標題和狀態，右側放常用操作。電腦的 [NavBar](../packages/shared/components/composite/NavBar.svelte) 放在頂欄中間。手機用兩個元件的 `phone` 變體：TopBar 只放標題和操作，NavBar 獨立固定在畫面底部，位置由元件決定，頁面不用再包一層。頁面的 viewport 加 `viewport-fit=cover`，內容底部留 120px 加安全區。標題用 `text-box` 切到字的大小，和旁邊的圖示置中。寬度不夠時，先截斷標題。離開工具、回到上一層的按鈕都用 `ic.back`，不用房子圖示。頂欄不放章節導覽；章節導覽用頂欄下方一條帶錨點連結的 NavBar。例外是日語動詞新頁面：章節連結放在頂欄的 `tabs`。寬度 760px 以下時，頂欄沒有面板底色，第一列和手機的頂欄相同，章節連結放在第二列，對齊頁面的內容；這一列和旅攜歸手機的日期列一樣高 40px，分頁 32px，觸控範圍 48px。 |
| 切換深淺 | `ThemeToggle`。放在頂欄右側，所有頁面用同一個。頂欄沒有其他操作時，`TopBar` 會自己放，不用傳 `actions`。 |
| 列出可以點的項目 | [ListRow](../packages/shared/components/composite/ListRow.svelte)，用於行程、快照、帳目和設定選項。一列只有一個主要動作，其他操作放在 `actions`。相鄰的列用 `gap: 2px` 排成一組。放在白色的底部面板上時，外層把 `--row-bg` 設成 `var(--sub)`。浮動清單（搜尋結果、地圖的地點清單）用 `variant="result"`；搜尋結果再加上 `option`，外層用 `role="listbox"`。多欄排列（例如 jp-verbs 的課次總覽）用 `variant="card"`，外層用 grid 和 `gap: var(--space-2)`。和行程卡同一類的清單（例如旅攜歸的花費明細）用 `variant="entry"`：一張一張分開的卡片，標籤和補充資訊在第二行，外層用 `gap: var(--space-2)`。編號這類不是圖示的內容放在 `lead`。佔滿整列寬度的內容（例如進度條）放在 `below`，在名稱和值的下面。`sub` 和 `value` 是文字，需要排版時（例如上下對齊的金額）傳入 snippet。 |
| 用圖示操作 | `IconButton` 用於工具列，滑過時出現灰底。`RowActions` 用於行程卡。卡片和列表列上的圖示按鈕都沒有灰底：滑過時圖示變深，按下時變淡。`ListRow` 的 `actions` 已經設定好；其他卡片放 `IconButton` 時，在外層加上 `.bare-ib`（[tokens.css](../packages/shared/tokens.css)）。圖示用 `Icon` 和[共用圖示](../packages/shared/icons.ts)。 |
| 顯示成員和同步狀態 | `Avatar`。`name` 傳入完整的名稱，圓圈裡只顯示第一個字，字的大小是圓的一半。放在標籤裡時用 `ChoiceChip` 的 `lead`。白字的對比至少 4.5:1：`color` 太淺時，圓圈的底色自動調深（[contrast.ts](../packages/shared/ui/contrast.ts)），只改顯示，不改存的顏色。`color` 用 `#rrggbb`，其他寫法不會調整。 |
| 浮在內容上方的面板 | `GlassSurface`（半透明底）。 |
| 需要按住才執行的操作 | `HoldTarget`，用在誤按代價高的操作。 |
| 篩選或切換檢視 | `ChoiceChip` 和 `FilterGroup` 用於篩選，`Segmented` 用於互斥的檢視，`NavBar` 用於分頁。選項的數量不固定時（例如地圖上的天數）用 `Segmented` 的 `tone="chip"`：每一段至少 48px，放不下時整列可以左右滑動，選中的一段自動捲到看得到的地方。 |
| 作答選擇題 | [ChoiceRow](../packages/shared/components/base/ChoiceRow.svelte)，整列都可以點，內容可以放數學式和程式碼。單選用 `type="radio"`，多選用 `type="checkbox"`。相鄰的列用 `gap: var(--space-row)` 排成一組，底色用 `--row-bg`。批改後用 `result` 顯示結果，這時不能修改：綠色是選對，紅色是選錯，黃色是該選卻沒有選。黃色在這裡不代表選中。內容的右邊要放 ✓ 或 ✗ 圖示，不能只靠顏色分辨。短的選項用 `ChoiceChip`。 |
| 顯示分類或補充資訊 | `Tag` 顯示資料分類，`MetaLine` 排列標籤、圖示和短文字。可選的分類用篩選控制項。 |
| 輸入或選取資料 | `TextField` 和 `SelectField` 保留欄位名稱，讓填入資料後仍能辨識欄位。日期用 `type="date"`，不直接用瀏覽器的日期欄位（格式會跟著瀏覽器語言改變）。時間用 `type="time"`，可以輸入的最大小時是 `maxHour`（預設 23）。數字用 `type="number"`，加上 `align="right"`；單位（「分」）用 `unit` 放在後面，幣別用 `prefix` 放在前面。只能複製的內容用 `readonly`。密碼用 `type="password"`。程式碼（YAML）用 `type="code"`，名稱、字串、數值和註解有不同的顏色。頁面上的文字原地變成欄位時用 `keep`，字的大小用 `textSize` 對齊原本的文字。`SelectField` 只放圖示或標籤時用 `short`；選項很多、打字比較快時用 `search`（例如幣別）。`ChoiceChip` 和手機的欄位排在同一列時用 `touch`。 |
| 調整版面或顯示更多操作 | [電腦版](../packages/shared/ui/desktop/index.ts)用 `Splitter` 調整區塊比例，用 `ModalDialog` 集中處理一項工作。[手機版](../packages/shared/ui/phone/index.ts)用 `BottomSheet` 取代對話框並顯示詳情，`SwipeRow` 顯示列操作。`BottomSheet` 裡的刪除按鈕（有 `data-danger`）整顆都看得到時才有作用，不然點了只捲到看得到的地方。鍵盤打開時，`BottomSheet` 把正在輸入的欄位捲到鍵盤和浮動的按鈕上面，捲動停下來後再檢查一次；手指捲過內容後就不再捲，等到換欄位或鍵盤改變。內容的左右留白是 `--body-l`、`--body-r`（兩個元件都有），要貼到面板邊緣的區塊用負的邊距抵掉。 |

共用元件從 `@toolbox/shared/ui` 引入。版面差異先用現有的 `phone` 變種處理。平台專屬操作從 `@toolbox/shared/ui/desktop` 或 `@toolbox/shared/ui/phone` 引入。各工具的資料和業務規則留在工具內。

**數字和時間欄位的錯誤：**

- 打錯的字留在欄位裡，下面顯示原因：「請輸入數字」、「不可小於 0」、「請輸入整數」或「時間須為 00:00–23:59」。
- 欄位有錯時，`value` 就是打錯的字，所以表單要自己檢查並停止儲存。分鐘用 [numberInput.ts](../packages/shared/ui/numberInput.ts) 的 `minutesOk`，時間用 [timeInput.ts](../packages/shared/ui/timeInput.ts) 的 `normalizeTime`，和欄位是同一套規則。
- 刪掉打錯的字再離開，會恢復原本的值。
- 刪掉正確的值再離開：`keep` 的欄位會清空，其他欄位恢復原本的值，有 `clearable` 時用清除按鈕清空。

### 按鈕與連結

先判斷點選後會發生什麼，再決定外觀。同一個畫面、面板或表單內只留一顆 `primary` 主要按鈕。按鈕文字直接寫出動作和對象（例如「儲存名稱」、「刪除住宿」、「還原快照」），避免「套用」、「確定」、「確定刪除」這類泛用詞，也要區分「繼續」和「儲存並繼續」。

| 使用情境 | 建議寫法 | 避免的做法與原因 |
|---|---|---|
| 儲存表單 | 「儲存」用 `primary`，「取消」用 `soft`。 | 兩個按鈕都用黃色，會讓主要動作難以辨識。 |
| 刪除項目 | 用「刪除住宿」、「刪除題目」等動詞加對象的寫法，搭配警告色。 | 「確定」或「確定刪除」沒有說明對象，視覺掃描時容易誤判。 |
| 開啟另一個工具 | 用帶有 `href` 的連結。需要按鈕外觀時，可將 `href` 傳給 `Button`。 | 用一般按鈕模擬連結，會失去瀏覽器的「在新分頁開啟」操作。 |

[Button 的實作](../packages/shared/components/base/Button.svelte)只在原生按鈕上套用 `disabled`。如果目的頁尚未開放，顯示狀態文字即可，避免留下仍可操作的連結。例外是只有自己使用的專案（`project.json` 的 `private`）：首頁的「尚未開放」實際上是按鈕，點了會換成密碼欄位，卡片維持變淡的樣子。

### 標籤與篩選

以[入口網站的工具列表](../src/components/composite/HomeGrid.svelte)為例，同一個分類名稱出現在兩個位置，操作也不同。

- **列表上方**用 [FilterGroup](../packages/shared/components/composite/FilterGroup.svelte)。選取分類會改變可見的工具，控制項要顯示選取狀態。選取的標籤在文字右邊顯示 x，表示再點一次就會取消。看得到的 x 約是字級的三分之二，標籤會因此變寬；「全部」不能取消，所以不顯示 x。
- **卡片內**用 [Tag](../packages/shared/components/base/Tag.svelte)。標籤只說明工具的分類。點選標籤所在區域會開啟工具，和點選卡片其他區域的結果相同。

標籤有不同種類時，每一種用一組 FilterGroup，例如景點池的「分類」和「優先度」。畫面上不顯示每一組的名稱，`label` 只給螢幕報讀軟體使用。同一組選多個時，符合其中一個就顯示；不同組要同時符合。每一組最後都有「無」，代表沒有這種標籤的地點。

如果需要讓卡片內的分類也能篩選，將篩選按鈕移到卡片連結外，讓兩個動作各有獨立的鍵盤焦點。

- **標籤只標註例外與重要差異**。常態數值或預設狀態（例如住宿晚數、預設分攤方式）寫成純文字副標，不要清單每一列都貼滿標籤，讓警告或例外狀態更明顯。
- **不在大標題上方放裝飾性膠囊標籤**。頁面或區塊大標題上方不加眉標（eyebrow pill）。工具列表卡片配合上方 `FilterGroup` 顯示所屬分類屬於例外。

## 6. 卡片和陰影

- 卡片圓角 12px。

| 卡片用途 | 滑鼠移入時 | 操作範圍 |
|---|---|---|
| 靜態摘要 | 維持原樣 | 只讓卡片內的控制項回應操作。 |
| 開啟內容 | 改變底色，顯示指標游標 | 整張卡片指向同一個目的地。 |
| 拖移排序 | 顯示手掌游標，卡片浮起 | 拖移時保留放置位置。操作內部按鈕時不開始拖移。 |

- **可以點的提示**：直接改變每一列的底色，不疊遮罩。淺色模式滑過時混入 5% 的藍黑色，按下時混入 10%。深色模式分別混入 6% 和 11% 的白色。用 `--tint-ink`、`--tint-hover` 和 `--tint-press` 控制。操作卡片內的按鈕或在手機往左滑時，卡片底色不變。
- **按鈕的狀態**：灰底和黃底按鈕換成 `--sub-*`、`--accent-*`。透明的按鈕用半透明的 `--ghost-*`，放在頁面底色和卡片上都看得出來。滑過和一般狀態的亮度（L*）至少差 5，按下至少差 10。打開選單或區塊的按鈕，在打開期間維持按下的底色（`Button` 用 `open`）。有顏色的字在底色變深時混進 `--ink`，對比維持 4.5:1。
- **可以拖的提示**：滑過 0.08 秒後往上浮 4px，陰影變成 `--card-float`。不能拖的卡片只有可以點的提示，不往上浮。拖動中其他卡片不會浮起來。
- **陰影**依狀態選用 `--card-shadow`、`--card-lift` 和 `--card-float`。浮窗用 `--pop-shadow`，浮在內容上面的按鈕用 `--float-shadow`。卡片有陰影表示可以拖；可以點但是不能拖的卡片沒有陰影。各主題的數值見[陰影對照表](#陰影對照表)。

## 7. 動畫

**動畫實作獨立共用，標準行為由元件負責。** 使用元件就能取得完整互動。設計前先在 `/components/#motion` 試用現有動畫。需要調整時，先判斷由哪一層負責。

| 層級 | 責任 | 範例 |
|---|---|---|
| 動畫基礎 | 定義曲線、時間與手勢速度。 | [tokens.css](../packages/shared/tokens.css) 提供 `--ease-smooth-out`、`--ease-in-out` 和時間倍數 `--motion-scale`。[motion.ts](../packages/shared/ui/motion.ts) 提供同樣的曲線、時間倍數 `MOTION_SCALE` 和標準時間。[spring.ts](../packages/shared/ui/spring.ts) 提供 `springTo` 和速度追蹤。 |
| 通用動畫 | 把相同的動作寫成可重用的函式，處理中斷與減少動態效果。 | [glide.ts](../packages/shared/ui/glide.ts) 移動選取底色。[motion.ts](../packages/shared/ui/motion.ts) 處理排序、浮窗、面板、選單、對話框、按鈕文字、檢視和編輯、換頁和主題切換。 |
| 元件行為 | 決定觸發時機、作用對象與最終狀態。 | [Button](../packages/shared/components/base/Button.svelte) 自行處理滑過和按下。[NavBar](../packages/shared/components/composite/NavBar.svelte) 和 [Segmented](../packages/shared/components/composite/Segmented.svelte) 都用 `glide`。[BottomSheet](../packages/shared/components/composite/BottomSheet.svelte) 協調面板、背景和拖曳；`onclose` 沒有關閉面板時，面板滑回打開的位置。 |

頁面只傳入資料、狀態和事件，不覆寫元件的標準動畫。若多個元件必須同步，由共同的上層協調順序和位置。例如列表決定新順序，再讓 `reflow` 移動各列。[旅攜歸的行程卡動畫](../projects/trip/src/design/ui/motion.ts)則協調景點池與行程表之間的移動。

### 選用動畫

| 情境 | 動畫與使用方式 | 曲線與時間 |
|---|---|---|
| 滑過、按下、淡入淡出 | 只改變元件本身的顏色、透明度或陰影。 | 預設曲線，滑過 150 ms，淡入淡出 250 ms。 |
| 滑動選取底色 | `glide` 只移動底色，選項的位置不變。剛選中的選項，自己的底色（按下或灰底）和滑塊用同樣的曲線和時間淡出，滑塊抵達時剛好接手，中間不會空掉。選項自己有灰底，或底色是半透明時（旅攜歸的日期列、手機的分頁列），用 `mask`：滑塊只在滑動時出現，沒有滑動時由選項自己畫選中的底色。順序是滑塊蓋上舊選項、舊選項換回平常的底色、滑塊移動、新選項換成選中的底色、滑塊消失。滑動中選項的底色不播放漸變，也不留下按下的顏色。減少動態效果時，選中的底色直接換。 | 預設曲線，250 ms。 |
| 浮窗進出 | `transition:popSlide` 從右側滑入，向右滑出。關到一半再打開時，從目前的位置繼續。 | 預設曲線，開啟 400 ms，關閉 350 ms。 |
| 切換主題 | `revealCircle` 從按鈕中心向外展開，圖示同時旋轉 180°。動畫中再按一次，圓從目前的大小收回去。切換的瞬間不播元件自己的換色動畫。 | 預設曲線，400 ms。 |
| 電腦切換分頁或日期 | 新內容用 `.page-in` 從側邊滑進來 8px，模糊 3px 變清楚並淡入；舊內容用 `out:pageOut` 留在原位，往反方向滑 8px、變模糊並淡出，兩邊同時播放。外層用 grid 把新舊內容放在同一格，舊內容的大小和位置不變。往後從右側進入，往前從左側進入。換分頁時新面板的底色固定不動，只有裡面的內容移動，畫面才不會閃。 | 預設曲線，250 ms。 |
| 下拉選單、對話框 | `transition:fadeZoom`。選單從靠近欄位的一側由 0.97 倍展開，關閉時縮到 0.99 倍。對話框由 0.96 倍展開，背景同步淡入。關到一半再打開時，從目前的狀態繼續。 | 預設曲線，開啟 250 ms，關閉 150 ms。 |
| 按鈕文字改變 | `swapLabel` 由 Button 自動使用。舊文字先往上離開，新文字再從下方進入；回到原本的文字時方向相反，新文字從上方進入。移動 4px 並模糊 2px。按鈕寬度跟著改變。 | 淡入淡出用 `ease-in-out`，位移和寬度用預設曲線。離開和進入各 150 ms，依序播放。 |
| 列表重新排列 | `reflow` 依每個項目的識別碼追蹤原位置。 | 預設曲線，300 ms。旅攜歸的拖移、放下和刪除動畫同時播放，用同樣的曲線和時間。 |
| 檢視和編輯 | `settle(root, change)`。留下來的元素加上 `data-keep="名稱"`，會變成欄位的文字再加上 `data-text`，用字的位置對齊，所以字不會跳動。新的內容跟著打開的空間出現，欄位的底色淡入。root 要有 `position: relative`。 | 預設曲線，350 ms；欄位的單位和按鈕淡入 250 ms。 |
| 原地展開、收起內容 | 內容高度不固定時，用 `grid-template-rows` 在 `0fr` 和 `1fr` 之間改變高度；高度已知時直接改變 `height`。箭頭同時旋轉。一組展開時另一組收起，兩邊用同樣的時間，總高度才不會變。 | 預設曲線，展開 350 ms，收起 250 ms。 |
| 側邊索引 | [IndexRail](../packages/shared/components/composite/IndexRail.svelte) 自行處理。目前位置的標記滑到新的刻度，靠近的刻度放大。 | 預設曲線，出現、標記和放大 250 ms，離開和還原 150 ms。 |
| 手勢放開 | `springTo` 從放手的位置和速度繼續移動。 | 臨界阻尼 spring，依剩餘距離與速度停下。 |
| 底部面板與背景 | `sheetIn / sheetOut` 搭配 `scrimIn / scrimOut`。面板上浮並淡入。關閉時，面板從目前的位置往下移 40px 並淡出，背景也一起淡出，三者同時開始，也同時結束。點背景、往下拉和往下甩都用同一套動畫。拉的時候面板跟著手指；拉得不夠多時，用 `springTo` 彈回打開的位置。 | 預設曲線，面板和背景開啟 400 ms，關閉 250 ms。 |
| 手機換頁 | `slideIn / slideOut`，移動距離、模糊和時間和電腦換頁相同。需保留頁面狀態時用 `slideAway / slideBack`。往後從右側進入，往前從左側進入。 | 預設曲線，進入和離開都是 250 ms。 |
| 側邊捷徑 | `dockSlide` 從目標所在的側邊進出。 | 預設曲線，出現 250 ms，退出 150 ms。 |

**曲線依用途選擇，不另外寫其他曲線：**

| 用途 | 曲線 |
|---|---|
| 預設：滑過、開啟、關閉、移動、改變大小 | `--ease-smooth-out`（程式裡是 `SMOOTH_OUT`），`cubic-bezier(0.22, 1, 0.36, 1)` |
| 在同一個位置替換內容，例如按鈕文字 | `--ease-in-out`（程式裡是 `SWAP_EASE`），只用在透明度和模糊 |
| 手勢放開後繼續移動 | `springTo`。固定的曲線無法延續手指的速度。 |

- **基準時間照 transitions.dev。** 滑過和關閉選單 150 ms（`QUICK_MS`），選單和對話框開啟、滑動底色、換頁和淡入淡出 250 ms（`FAST_MS`），排序和拖移 300 ms（`MOVE_MS`），關閉浮窗 350 ms（`MEDIUM_MS`），開啟浮窗和底部面板、切換主題 400 ms（`SLOW_MS`）。
- **實際時間 = 基準時間 × 時間倍數。** 時間倍數目前是 1.5，寫在 tokens.css 的 `--motion-scale` 和 motion.ts 的 `MOTION_SCALE`，兩個值要相同（單元測試會檢查）。CSS 寫成 `calc(0.25s * var(--motion-scale, 1))`，程式用 motion.ts 的常數或 `scaleMs(基準時間)`。要一起調快或調慢時，只改這兩個值。重複播放的提示（例如脈動和轉圈）和手勢的彈簧動畫不乘時間倍數。
- **移動距離短。** 預設曲線起步很快，同樣的時間，距離越長看起來越快。換頁只移動 8px，用模糊和淡入淡出補足變化。
- **關閉比開啟快。** 選單、對話框、浮窗、底部面板和離開的頁面，關閉的時間比開啟短。
- **最後 1px 要提早走完。** 文字變清楚以後，位置和大小不再改變，以免結尾閃一下。

表內為基準時間，實際時間要乘上時間倍數，實作以共用模組為準。動畫途中仍可操作。系統開啟「減少動態效果」時，略過位移和擴散，直接呈現結果。

### 新增動畫前的設計覆核

1. 先使用元件內建的動畫，再考慮重用或組合通用動畫。
2. 若仍無法表達狀態變化，說明現有動畫的限制，附上觸發條件、起訖狀態、曲線、時間、連續操作和減少動態效果時的行為。
3. **新增共用或專案專屬動畫前，須先通過設計覆核。** 通過後，將動畫示範、適用情境和使用元件放到對應的元件總覽。

## 8. 交付前檢查

1. 分別檢查電腦和手機的淺色、深色畫面。確認灰階下仍看得出層次，長文字不遮住操作。
2. 用滑鼠、鍵盤和觸控完成主要操作。檢查焦點、停用狀態和按鈕的觸控範圍（電腦 32×32px、手機 44×44px）。
3. 檢查字級都是表裡的偶數，排版用的 px 都是 4 的倍數（例外見[尺寸與間距](#4-尺寸與間距)）。
4. 在動畫途中再次操作，並開啟「減少動態效果」重試。兩次的最終狀態應相同。
5. 修改共用元件時，檢查使用它的頁面。可對照[入口網站](../src/components/composite/HomeGrid.svelte)和 `/components/` 的[元件總覽](../src/components/composite/Catalog.svelte)。
6. 檢查沒有裝飾性反模式：無意義彩色左框線、發光或裝飾性漸層、emoji 或星星（✨）圖示、無意義的即時狀態點、過度巢狀外框線，以及同一面板出現多顆 `primary` 主要按鈕。

### 鍵盤與觸控驗收範例

| 操作 | 通過條件 |
|---|---|
| 用 Tab 和 Shift + Tab 依序移入、移出操作區 | 焦點清楚可見，順序符合畫面，能離開每個控制項。 |
| 分別用 Enter 和空白鍵啟動一般按鈕 | 每次只執行一次動作。停用的按鈕不執行動作。 |
| 用 Enter 開啟工具卡片 | 前往該工具，卡片內的靜態標籤不增加停靠點。 |
| 用手指點卡片內的操作按鈕 | 只執行按鈕的動作，卡片沒有同時開啟或移動。 |

## 參考資料

下列文件提供規範的寫作方式。元件名稱、樣式和範例依本專案的實作編寫。

- Government Digital Service. (n.d.). [*Button*](https://design-system.service.gov.uk/components/button/). GOV.UK Design System. 參考操作文案與範例的寫法。
- IBM. (n.d.). [*Button: Usage*](https://carbondesignsystem.com/components/button/usage/). Carbon Design System. 參考適用情境、使用限制與按鈕層級。
- U.S. General Services Administration. (n.d.). [*Button accessibility tests*](https://designsystem.digital.gov/components/button/accessibility-tests/). U.S. Web Design System. 參考鍵盤操作與通過條件的寫法。
- Kurt, G. [@gkurttech]. (2026, December 24). [*How to unslop your UI*](https://x.com/gkurttech/status/2136014514784989589) [Video]. X. 參考精簡文案、避免彈窗套彈窗、例外標籤與載入防跳動原則。
- Kurt, G. [@gkurttech]. (2026, December 25). [*How to unslop your UI, part 2*](https://x.com/gkurttech/status/2136422260567314558) [Video]. X. 參考禁用發光漸層、emoji 圖示、假即時燈點與具體動作按鈕原則。
- Kurt, G. [@gkurttech]. (2026, December 27). [*How to unslop your UI, part 3*](https://x.com/gkurttech/status/2137095387035128179) [Video]. X. 參考日期格式統一、單一主要按鈕、減少多餘框線與頁面寬度一致原則。

## 附錄

### 陰影對照表

| 用途 | 電腦 · 淺色 | 電腦 · 深色 | 手機 · 淺色 | 手機 · 深色 |
|---|---|---|---|---|
| 一般（可以拖的卡片） `--card-shadow` | `0 1px 2px rgba(37, 52, 86, 0.08), 0 2px 8px rgba(37, 52, 86, 0.08)` | `0 1px 2px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.35)` | `0 1px 2px rgba(37, 52, 86, 0.1), 0 3px 12px rgba(37, 52, 86, 0.12)` | `0 1px 3px rgba(0, 0, 0, 0.7), 0 4px 16px rgba(0, 0, 0, 0.75)` |
| 滑過、按住 `--card-lift` | `0 2px 4px rgba(37, 52, 86, 0.1), 0 6px 16px rgba(37, 52, 86, 0.14)` | `0 2px 4px rgba(0, 0, 0, 0.55), 0 6px 18px rgba(0, 0, 0, 0.5)` | `0 4px 8px rgba(37, 52, 86, 0.12), 0 12px 32px rgba(37, 52, 86, 0.2)` | `0 4px 10px rgba(0, 0, 0, 0.8), 0 14px 36px rgba(0, 0, 0, 0.85)` |
| 拖起來 `--card-float` | `0 8px 16px rgba(37, 52, 86, 0.14), 0 20px 44px rgba(37, 52, 86, 0.24)` | `0 8px 16px rgba(0, 0, 0, 0.6), 0 20px 44px rgba(0, 0, 0, 0.6)` | `0 8px 16px rgba(37, 52, 86, 0.14), 0 20px 44px rgba(37, 52, 86, 0.24)` | `0 8px 16px rgba(0, 0, 0, 0.6), 0 20px 44px rgba(0, 0, 0, 0.6)` |
| 浮窗 `--pop-shadow` | `0 8px 28px rgba(37, 52, 86, 0.18), 0 1px 3px rgba(37, 52, 86, 0.12)` | `0 8px 28px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.12)` | `（同電腦）` | `（同電腦）` |
| 浮在內容上面的按鈕 `--float-shadow` | `0 1px 4px rgba(37, 52, 86, 0.2)` | `0 1px 2px rgba(0, 0, 0, 0.6), 0 2px 8px rgba(0, 0, 0, 0.5)` | `（同電腦）` | `（同電腦）` |

### 全部的顏色變數

色表對照 [tokens.css](../packages/shared/tokens.css)。每個變數的淺色和深色寫在同一行，系統深色模式和手動切換使用同一組值。手機（`.phone`）另外覆寫的只有 `--bg`、`--panel`、`--card`、`--fill` 和陰影：淺色 `#f2f2f7`、`#ffffff`、`#ffffff`、`#ffffff`。深色 `#111113`、`#1c1c1e`、`#1c1c1e`、`#1c1c1e`。

| 變數 | 淺色 | 深色 |
|---|---|---|
| `--bg` | `#e5e5ea` | `#000000` |
| `--panel` | `#f2f2f7` | `#1c1c1e` |
| `--panel-clear` | `rgba(242, 242, 247, 0)` | `rgba(28, 28, 30, 0)` |
| `--card` | `#ffffff` | `#1c1c1e` |
| `--fill` | `#ffffff` | `#2c2c2e` |
| `--sub` | `#e9e9eb` | `#2c2c2e` |
| `--ink` | `#1d1d1f` | `#f5f5f7` |
| `--ink2` | `#5a5a5f` | `#aeaeb2` |
| `--sep` | `#d2d2d7` | `#38383a` |
| `--map-bg` | `#eeebe5` | `#242426` |
| `--card-shadow` | `0 1px 2px rgba(37, 52, 86, 0.08), 0 2px 8px rgba(37, 52, 86, 0.08)` | `0 1px 2px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.35)` |
| `--card-lift` | `0 2px 4px rgba(37, 52, 86, 0.1), 0 6px 16px rgba(37, 52, 86, 0.14)` | `0 2px 4px rgba(0, 0, 0, 0.55), 0 6px 18px rgba(0, 0, 0, 0.5)` |
| `--card-float` | `0 8px 16px rgba(37, 52, 86, 0.14), 0 20px 44px rgba(37, 52, 86, 0.24)` | `0 8px 16px rgba(0, 0, 0, 0.6), 0 20px 44px rgba(0, 0, 0, 0.6)` |
| `--accent-hover` | `#dfb700` | `#ffd940` |
| `--accent-press` | `#c19d00` | `#c19d00` |
| `--sub-hover` | `#d9d9de` | `#424245` |
| `--sub-press` | `#c5c5cc` | `#565659` |
| `--ghost-hover` | `rgba(37, 52, 86, 0.1)` | `rgba(255, 255, 255, 0.12)` |
| `--ghost-press` | `rgba(37, 52, 86, 0.2)` | `rgba(255, 255, 255, 0.22)` |
| `--chip-on-hover` | `#f1f1f5` | `#4a4a4d` |
| `--chip-on-press` | `#e3e3e8` | `#5a5a5d` |
| `--tint-ink` | `rgb(37, 52, 86)` | `#ffffff` |
| `--tint-hover` | `5%` | `6%` |
| `--tint-press` | `10%` | `11%` |
| `--glass` | `rgba(255, 255, 255, 0.72)` | `rgba(44, 44, 46, 0.72)` |
| `--glass-edge` | `rgba(0, 0, 0, 0.06)` | `rgba(255, 255, 255, 0.08)` |
| `--tab-on` | `rgba(37, 52, 86, 0.08)` | `rgba(255, 255, 255, 0.14)` |
| `--swipe-copy` | `#4c6293` | `（同淺色）` |
| `--swipe-edit` | `#8e8e93` | `（同淺色）` |
| `--swipe-delay` | `#a0622a` | `（同淺色）` |
| `--scrim` | `rgba(0, 0, 0, 0.25)` | `rgba(0, 0, 0, 0.5)` |
| `--chip-on` | `#ffffff` | `#3a3a3c` |
| `--pin-off` | `#c7c7cc` | `#48484a` |
| `--pop-shadow` | `0 8px 28px rgba(37, 52, 86, 0.18), 0 1px 3px rgba(37, 52, 86, 0.12)` | `0 8px 28px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.12)` |
| `--float-shadow` | `0 1px 4px rgba(37, 52, 86, 0.2)` | `0 1px 2px rgba(0, 0, 0, 0.6), 0 2px 8px rgba(0, 0, 0, 0.5)` |
| `--accent` | `#f7cb0d` | `#e4bf3d` |
| `--accent-ink` | `#1d1d1f` | `（同淺色）` |
| `--accent-text` | `#4c6293` | `#8ba4da` |
| `--sec` | `#8ba4da` | `（同淺色）` |
| `--sec-text` | `#354a79` | `#aac4fc` |
| `--sec-soft` | `#bbdafa` | `#253456` |
| `--warn` | `#c21f2c` | `#fe5c5c` |
| `--remind` | `#856900` | `#e4bf3d` |
| `--ok` | `#aed056` | `（同淺色）` |
| `--code-string` | `#3a5a1c` | `#bcd894` |
| `--code-value` | `#8a3b12` | `#ffbd8a` |
| `--shadow-rgb` | `37, 52, 86` | `0, 0, 0` |
| `--tag-ink` | `#1d1d1f` | `#e5e5ea` |
| `--tag-none` | `#bdbfc8` | `#5e5e60` |
| `--tag-sight` | `#c9eaf2` | `#395860` |
| `--tag-food` | `#ffdcbc` | `#6d4a26` |
| `--tag-shop` | `#e3defe` | `#544b74` |
| `--tag-other` | `#e3e1eb` | `#53515a` |
| `--tag-pitfall` | `#fbb2bb` | `#6e323c` |
| `--tag-info` | `#d9ecb5` | `#4b592b` |
| `--tag-must` | `#fadadb` | `#664a4c` |
| `--tag-want` | `#d5e7e7` | `#465656` |
| `--tag-booked` | `#d4def7` | `#323d5e` |
| `--cat-food` | `#f47230` | `#e76624` |
| `--cat-transit` | `#257de0` | `#338ced` |
| `--cat-stay` | `#771acc` | `#8953ba` |
| `--cat-ticket` | `#00b894` | `#00a888` |
| `--cat-shop` | `#c01085` | `#c8107a` |
| `--cat-other` | `#8a8a90` | `#8e8e93` |

其他：字體 `--font`：`"M PLUS 2 Variable", "M PLUS 2", system-ui, -apple-system, "PingFang TC", "Noto Sans TC", sans-serif`。等寬字體 `--font-mono`：`ui-monospace, SFMono-Regular, Menlo, monospace`，後面接 `--font`。字重 `--regular` 400、`--bold` 700。動畫 `--ease-smooth-out`、`--ease-in-out`、`--motion-scale`。
