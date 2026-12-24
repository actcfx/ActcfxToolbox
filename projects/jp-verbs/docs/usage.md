# 日語動詞整理使用說明（維護用）

全站共用的架構、指令和部署方式在[使用說明](../../../docs/USAGE.md)。

- 舊版例外：[Icon.astro](../src/components/base/Icon.astro) 保留在日語動詞整理，預計隨舊版移除。
- 資料在 `src/data/jp-verbs.json`（課次、每一列的辭書形、ます形、て形、類別、說明）。改資料只要改這個檔案。
- 頁面在 `src/pages/index.astro`，表格由 [Lesson.astro](../src/components/composite/Lesson.astro) 和 [VerbRow.astro](../src/components/composite/VerbRow.astro) 產生，資料型別在 `_types.ts`。
- 樣式在 `src/pages/_jp-verbs.css`；互動程式在 `src/pages/_scripts/`（`_main.js`：頂欄、索引、折疊、課次總覽；`_layout.js`：版面切換、換行動畫、保持畫面位置；`_ui.js`：提示框、說明區塊動畫；`_head-*.js`：第一次顯示前就要執行的部分）。
- 互動程式之後會改寫成 Svelte 元件。
