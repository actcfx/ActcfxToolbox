# Actcfx Toolbox


一些自己做的小工具與整理筆記

## 收錄內容

| 專案 | 說明 |
|---|---|
| [日語動詞整理](projects/jp-verbs/) | 大家的日本語動詞整理，共 45 課，448 個動詞，附自他配對與相關詞對照。 |

## 技術

- 這個 repo 是入口網站，每個工具是 `projects/` 底下的一個獨立專案。部署時只要部署這個 repo。
- 入口網站和專案都用 Astro 建置，互動元件用 Svelte。
- 首頁依各專案的 `project.json` 自動產生。
- 部署在 Cloudflare Workers（靜態資源）。
