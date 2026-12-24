// 題目格式：把 Markdown 解析成題目。這個檔案不使用瀏覽器的功能，之後 Worker（MCP）可以直接引用。
//
//   # 標題            整份題目的名稱，後面到第一題之前的文字是說明
//   ## 題目           每個 ## 是一題，開頭的題號會去掉
//   - ( ) 選項        單選
//   - [ ] 選項        多選
//   ____              填空（連續三個以上的底線）
//   以上都沒有        問答
//   ### 答案          寫在一題的最後，作答時不顯示。填空每格一行（1. 2. 3.），不同的說法用「 / 」分開；
//                     問答是參考答案。單選和多選的答案直接寫在選項上：(x)、[x]
import { createMarkdown } from "./markdown";

export type QuestionType = "single" | "multiple" | "blank" | "text";

export type Question = {
    /** 由題目內容算出來：調整順序或題號時不變，改了內容就是新的一題，舊答案不會接到別題 */
    id: string;
    type: QuestionType;
    /** 以下都是 Markdown */
    title: string;
    body: string;
    /** 單選和多選才有；答案用選項的順序（從 0 開始）記錄 */
    options: string[];
    /** 填空的格數，依照出現的順序（先 title 再 body）；其他題型是 0 */
    blanks: number;
    /** 出題時附的答案；沒有附就是 undefined */
    key?: AnswerKey;
};

export type AnswerKey = {
    /** 單選和多選：正確的選項 */
    picked?: number[];
    /** 填空：每一格可以接受的答案，第一個是主要的答案 */
    blanks?: string[][];
    /** 問答：參考答案（Markdown） */
    text?: string;
};

export type Quiz = {
    title: string;
    intro: string;
    questions: Question[];
    /** 給使用者看的提醒，例如題目裡含有答案 */
    warnings: string[];
};

/** 選項開頭的 ( )、[ ]；裡面有 x 代表出題時附了答案。也接受全形括號 */
const MARKER = /^(?:([(（])\s*([xX]?)\s*[)）]|\[\s*([xX]?)\s*\])(?:\s+|$)/;
const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+/;
/** 1.、2)、3、、Q4:、第 5 題 */
const NUMBER = /^(?:第\s*\d+\s*題(?:\s*[:：.．、]\s*|\s+|$|(?=[(（]))|Q?\d+\s*[.．、:：)）](?!\d)\s*)/i;

const KEY_HEAD = /^(?:參考)?(?:答案|解答)\s*[:：]?$|^answers?\s*:?$/i;

const md = createMarkdown();

/** AI 常把整份題目包在 ```md 裡，先拆掉 */
function clean(source: string): string {
    const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const fence = /^(`{3,}|~{3,})(?:md|markdown)[ \t]*\n([\s\S]*)\n\1$/i.exec(text.trim());
    return fence ? fence[2] : text;
}

/** 去掉前後的空行，以及題目之間的分隔線 */
function trimBlock(lines: string[]): string {
    let start = 0;
    let end = lines.length;
    while (start < end && !lines[start].trim()) start++;
    while (end > start && /^(?:-{3,}|\*{3,})?$/.test(lines[end - 1].trim())) end--;
    return lines.slice(start, end).join("\n");
}

function countBlanks(text: string): number {
    return md.parse(text, {}).reduce((n, token) => n + (token.children ?? []).filter((t) => t.type === "blank").length, 0);
}

/** 填空的答案：每格一行，不同的說法用前後有空白的「/」分開；只有一格時可以不寫編號 */
function blankKey(text: string, count: number): string[][] {
    const split = (line: string) => line.split(/\s+\/\s+|\s*／\s*/).map((s) => s.trim()).filter(Boolean);
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const numbered = lines.filter((l) => /^\d+[.)、．]/.test(l));
    if (!numbered.length && count === 1) return [split(lines.join(" "))];
    return numbered.map((l) => split(l.replace(/^\d+[.)、．]\s*/, "")));
}

/** 字串 → 短的固定編號（cyrb53，不是加密用途） */
function hash(text: string): string {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 2654435761);
        b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function parseQuiz(source: string): Quiz {
    const lines = clean(source).split("\n");
    const tokens = md.parse(lines.join("\n"), {});
    const warnings: string[] = [];

    // 只看最外層的標題，程式碼、引用和清單裡的 ## 不算
    const heads = tokens.flatMap((token, i) =>
        token.type === "heading_open" && token.level === 0 && token.map ? [{ tag: token.tag, start: token.map[0], end: token.map[1], text: tokens[i + 1].content.trim() }] : [],
    );
    const starts = heads.filter((h) => h.tag === "h2");
    const firstLine = starts[0]?.start ?? lines.length;
    const titleHead = heads.find((h) => h.tag === "h1" && h.start < firstLine);
    if (heads.some((h) => h.tag === "h1" && h.start > firstLine)) warnings.push("第一題後面還有 # 標題，會當成前一題的內容。每一題請用 ## 開頭。");

    const used = new Map<string, number>();

    const questions = starts.map((head, n): Question => {
        const last = starts[n + 1]?.start ?? lines.length;
        const answer = heads.find((h) => h.start >= head.end && h.start < last && h.tag !== "h1" && KEY_HEAD.test(h.text));
        const end = answer?.start ?? last;
        const body = lines.slice(head.end, end);
        const given = answer ? trimBlock(lines.slice(answer.end, last)) : "";
        const options: string[] = [];
        let multiple = false;
        const correct: number[] = [];
        let unmarked = false;

        tokens.forEach((list, i) => {
            if (!/^(bullet|ordered)_list_open$/.test(list.type) || list.level !== 0 || !list.map) return;
            if (list.map[0] < head.end || list.map[0] >= end) return;
            const close = tokens.findIndex((t, j) => j > i && t.level === 0 && t.type === list.type.replace("open", "close"));
            const items = tokens.slice(i, close).filter((t) => t.type === "list_item_open" && t.level === 1 && t.map);
            const parsed = items.map((item) => {
                const [first = "", ...rest] = lines.slice(item.map![0], item.map![1]);
                const bullet = BULLET.exec(first)?.[0] ?? "";
                const text = first.slice(bullet.length);
                const marker = MARKER.exec(text);
                const indent = new RegExp(`^ {0,${bullet.length}}`);
                return { marker, text: [text.slice(marker?.[0].length ?? 0), ...rest.map((l) => l.replace(indent, ""))].join("\n").trim() };
            });
            if (!parsed.some((p) => p.marker)) return; // 一般的清單，留在題目裡

            for (const { marker, text } of parsed) {
                if (marker?.[2] || marker?.[3]) correct.push(options.length);
                options.push(text);
                if (!marker) unmarked = true;
                else if (!marker[1]) multiple = true;
            }
            body.fill("", list.map[0] - head.end, list.map[1] - head.end);
        });

        const title = head.text.replace(NUMBER, "");
        const text = trimBlock(body);
        const blanks = options.length ? 0 : countBlanks(title) + countBlanks(text);
        const type: QuestionType = options.length ? (multiple ? "multiple" : "single") : blanks ? "blank" : "text";
        const key: AnswerKey = {};
        if (options.length) {
            if (correct.length) key.picked = correct;
            if (type === "single" && correct.length > 1) warnings.push(`第 ${n + 1} 題是單選，但是標記了 ${correct.length} 個答案。`);
        } else if (blanks && given) {
            const filled = blankKey(given, blanks);
            if (filled.length === blanks && filled.every((k) => k.length)) key.blanks = filled;
            else warnings.push(`第 ${n + 1} 題有 ${blanks} 格，答案的數量不同，所以不能自動批改。`);
        } else if (given) key.text = given;
        if (unmarked) warnings.push(`第 ${n + 1} 題有選項沒有加上 ( ) 或 [ ]，已經當成選項。`);
        if (!title && !text) warnings.push(`第 ${n + 1} 題沒有題目內容。`);

        const id = hash(JSON.stringify([type, title, text, options]));
        const seen = (used.get(id) ?? 0) + 1;
        used.set(id, seen);
        return { id: seen > 1 ? `${id}-${seen}` : id, type, title, body: text, options, blanks, ...(Object.keys(key).length && { key }) };
    });

    if (!questions.length) warnings.push("找不到題目。每一題請用 ## 開頭。");
    return { title: titleHead?.text ?? "", intro: trimBlock(lines.slice(titleHead?.end ?? 0, firstLine)), questions, warnings };
}
