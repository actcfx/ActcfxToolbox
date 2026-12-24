// 程式碼上色（TextField 的 type="code"）：把 YAML 切成一段一段的文字，顏色由元件決定。
// 只看語法，不檢查內容對不對；全部接起來一定和原本的文字相同（疊在輸入框下面，差一個字就會對不齊）
export type CodeKind = "key" | "string" | "value" | "comment";
export type CodeToken = { text: string; kind?: CodeKind };

// 引號裡的文字；還沒打完、沒有結尾的引號，到這一行結束為止
const QUOTED = /"(?:[^"\\]|\\.)*"?|'(?:[^']|'')*'?/y;
// 欄位名稱：後面是冒號，冒號後面是空白或行尾（12:30、https:// 不算）
const KEY = /(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#[\]{},:][^#:]*(?::(?=\S)[^#:]*)*)(?=:(?:\s|$))/y;
const FLOW_KEY = /(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#[\]{},:][^#:[\]{},]*)(?=:(?:\s|$))/y;
// 開頭的空白和清單的「-」
const INDENT = /\s*(?:-(?:\s+|$))*/y;
const BLOCK_START = /[|>][+-]?\d?[+-]?\s*(?:#.*)?$/y;
// 數字、日期、時間、是非和空值
const VALUE = /^(?:[-+]?(?:\d[\d_]*)?\.?\d+(?:e[-+]?\d+)?|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}:\d{2}(?::\d{2})?|true|false|null|~)$/i;

export function highlightYaml(source: string): CodeToken[] {
    const tokens: CodeToken[] = [];
    const push = (text: string, kind?: CodeKind) => {
        const last = tokens.at(-1);
        if (!text) return;
        if (last && last.kind === kind) last.text += text;
        else tokens.push({ text, kind });
    };
    // 多行文字（| 或 >）開始的那一層縮排；縮排比它深的行都是內容
    let block: number | null = null;

    source.split("\n").forEach((line, i) => {
        if (i) push("\n");
        if (block !== null) {
            if (!line.trim() || line.search(/\S/) > block) return push(line, "string");
            block = null;
        }
        // 註解、文件的分隔線、AI 回傳的 ``` 標記
        if (/^\s*#|^```|^(?:---|\.\.\.)\s*$/.test(line)) return push(line, "comment");

        let at = 0;
        const eat = (re: RegExp) => {
            re.lastIndex = at;
            const text = re.exec(line)?.[0] ?? "";
            at += text.length;
            return text;
        };
        const indent = eat(INDENT);
        push(indent);
        const key = eat(KEY);
        push(key, "key");
        if (key) push(line[at++]);
        // 沒有名稱的清單內容，縮排從最後一個「-」算起
        const level = key ? indent.length : indent.lastIndexOf("-");

        let depth = 0;
        while (at < line.length) {
            push(eat(/\s+/y));
            if (at >= line.length) break;
            const c = line[at];
            if (c === "#" && /\s/.test(line[at - 1] ?? " ")) return push(line.slice(at), "comment");
            if (!depth && (c === "|" || c === ">")) {
                const start = eat(BLOCK_START);
                if (start) {
                    block = level;
                    const note = start.indexOf("#");
                    push(note < 0 ? start : start.slice(0, note));
                    if (note >= 0) push(start.slice(note), "comment");
                    return;
                }
            }
            if ("[]{},".includes(c)) {
                if (c === "[" || c === "{") depth++;
                else if (c !== ",") depth = Math.max(0, depth - 1);
                push(c);
                at++;
                continue;
            }
            if (depth) {
                const name = eat(FLOW_KEY);
                if (name) {
                    push(name, "key");
                    push(line[at++]);
                    continue;
                }
            }
            if (c === '"' || c === "'") {
                push(eat(QUOTED), "string");
                continue;
            }
            // 沒有引號的文字：到註解為止；在 [ ] 或 { } 裡，也到逗號或括號為止
            const text = eat(depth ? /(?:[^\s,[\]{}]|\s+(?![\s#]))+/y : /(?:\S|\s+(?![\s#]))+/y) || line[at++];
            push(text, VALUE.test(text.trim()) ? "value" : undefined);
        }
    });
    return tokens;
}
