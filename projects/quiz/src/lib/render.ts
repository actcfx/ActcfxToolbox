// 把題目、選項和答案轉成 HTML。內容不執行 HTML（見 markdown.ts），所以可以直接用 {@html} 顯示。
import { ic } from "@toolbox/shared/icons";
import type { Mark } from "./grade";
import { createMarkdown } from "./markdown";

type Env = { next?: number } & GapOptions;
export type GapOptions = {
    values?: string[];
    /** 有值時填空是輸入欄位，label 是無障礙名稱的開頭，例如「第 3 題」 */
    label?: string;
    /** 批改後每一格的結果 */
    marks?: Mark[];
    /** 每一格的答案：答錯和沒有寫的時候，寫出第一個（主要的）答案 */
    keys?: string[][];
};

const md = createMarkdown();
const esc = md.utils.escapeHtml;
const icon = (d: string) => `<svg viewBox="0 0 56 56" aria-hidden="true"><path d="${d}" fill="currentColor" /></svg>`;
// 填空：作答時是輸入欄位；批改後顯示作答、結果和答案；其他地方只顯示第幾格
md.renderer.rules.blank = (_tokens, _index, _options, rendererEnv) => {
    const env = (rendererEnv ?? {}) as Env;
    const i = env.next ?? 0;
    env.next = i + 1;
    const value = env.values?.[i]?.trim() ?? "";
    if (env.label) return `<input class="gap" type="text" data-gap="${i}" value="${esc(value)}" aria-label="${esc(env.label)}第 ${i + 1} 格" autocomplete="off" autocapitalize="off" spellcheck="false">`;
    const mark = env.marks?.[i];
    if (!mark) return `<span class="gap${value ? " filled" : ""}">${value ? esc(value) : i + 1}</span>`;
    if (mark === "right") return `<span class="gap right">${icon(ic.check)}${esc(value)}</span>`;
    const key = md.renderInline(env.keys?.[i]?.[0] ?? "");
    return `<span class="gap ${value ? "wrong" : "missed"}"><span class="sr">${value ? "答錯，" : "沒有作答，"}答案是</span>${value ? `<s>${esc(value)}</s>` : ""}<span>${key}</span></span>`;
};
// 寬的表格在自己的範圍裡左右捲動
md.renderer.rules.table_open = () => `<div class="scroll"><table>`;
md.renderer.rules.table_close = () => `</table></div>`;

/** 一題用同一個 renderer，先 inline(title) 再 block(body)，填空的編號才會接續 */
export function createRenderer(options: GapOptions = {}) {
    const env: Env = { next: 0, ...options };
    return { inline: (text: string) => md.renderInline(text, env), block: (text: string) => md.render(text, env) };
}
