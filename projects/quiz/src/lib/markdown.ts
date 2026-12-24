// 題目用的 Markdown：解析（quiz.ts）和顯示共用同一個設定，兩邊看到的結構才會一樣。
// 題目可能來自別人或 AI：markdown-it 預設不執行 HTML（html: false），KaTeX 預設不允許 \href 等指令，不要打開。
import { katex } from "@mdit/plugin-katex";
import MarkdownIt from "markdown-it";

/** 連續三個以上的底線是填空 */
const BLANK = /_{3,}/y;

export function createMarkdown() {
    const md = new MarkdownIt({ html: false });
    // 數學式：$...$、$$...$$，以及 ChatGPT 常用的 \(...\)、\[...\]
    md.use(katex, { delimiters: "all", throwOnError: false });
    // 不支援底線式標題：題目之間的「---」很常緊接在文字後面，不能把那行文字變成標題
    md.disable("lheading");

    md.inline.ruler.before("emphasis", "blank", (state, silent) => {
        BLANK.lastIndex = state.pos;
        const found = BLANK.exec(state.src);
        if (!found) return false;
        if (!silent) state.push("blank", "", 0).content = found[0];
        state.pos += found[0].length;
        return true;
    });
    // 自己一行的 ____ 在 Markdown 是分隔線，在題目裡是填空
    md.core.ruler.after("block", "blank-line", (state) => {
        state.tokens = state.tokens.flatMap((token) => {
            if (token.type !== "hr" || !token.markup.startsWith("_")) return [token];
            const open = new state.Token("paragraph_open", "p", 1);
            const inline = new state.Token("inline", "", 0);
            const close = new state.Token("paragraph_close", "p", -1);
            inline.content = "____";
            inline.children = [];
            for (const t of [open, inline, close]) {
                t.block = true;
                t.map = token.map;
                t.level = t === inline ? token.level + 1 : token.level;
            }
            return [open, inline, close];
        });
    });
    md.renderer.rules.blank = () => `<span data-blank>____</span>`;
    return md;
}
