# 題目練習使用說明（維護用）

全站共用的架構、指令和部署方式在[使用說明](../../../docs/USAGE.md)。

- 匯入 Markdown 題目，在網頁上作答、批改，再把題目和作答匯出給 AI 檢查。題目和作答都存在瀏覽器的 localStorage（`quiz:list`、`quiz:answers:<id>`），清除瀏覽器資料就會消失，也不會同步到其他裝置。
- 網址是 `/quiz/`，打開一份題目時是 `/quiz/#/<id>`，打開分享連結時是 `/quiz/#/s/<代碼>`。
- 分享：在對話框按「複製連結」時，才把題目（包括答案，不包括作答）存到伺服器，連結是 `/s/<代碼>`。對方按「加入並作答」後，題目才存進對方的瀏覽器。後端在短網址專案，限制見[短網址的說明](../../short-link/docs/usage.md)。
- 元件在 [src/components/composite](../src/components/composite/)：入口 `QuizApp.svelte`、題目清單 `QuizList.svelte`、匯入 `ImportForm.svelte`、作答畫面 `QuizAnswer.svelte`、一題 `QuestionBlock.svelte`、匯出 `ExportForm.svelte`、分享 `ShareForm.svelte`、打開分享連結 `SharedQuiz.svelte`、題目摘要 `QuizSummary.svelte`。元件總覽在 `/components/quiz/`。選項使用共用元件 `ChoiceRow`。
- 資料邏輯在 [src/lib](../src/lib/)：讀取題目 `quiz.ts`、批改 `grade.ts`、匯出 `export.ts`、把 Markdown 和數學式（KaTeX）轉成 HTML `render.ts`、儲存 `storage.ts`、分享 `share.ts`。`quiz.ts`、`grade.ts` 和 `export.ts` 不使用瀏覽器的功能，之後做 MCP 時可以在 Worker 裡使用。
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
