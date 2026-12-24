// 匯出：把題目和答案整理成一份 Markdown，直接貼給 AI 檢查。
import { isAnswered, type Answer, type Answers } from "./answers";
import { grade, needsCheck } from "./grade";
import type { Question, QuestionType, Quiz } from "./quiz";

export const TYPE_NAME: Record<QuestionType, string> = { single: "單選", multiple: "多選", blank: "填空", text: "問答" };

export const CHECK_GUIDE = `請檢查我的作答。每一題請說明：
- 對、部分正確或錯。先自己解題，再和我的答案比較。
- 錯在哪裡，以及正確的答案和理由。
- 沒有作答的題目，先給提示，不要直接給答案。
題目本身有錯或答案不只一種時，請直接指出來。最後整理我需要複習的觀念。

選擇題的 (x) 和 [x] 是我選的選項，不是正確答案。`;

const quote = (text: string) =>
    text
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
const indent = (text: string) => text.replace(/\n(?=.)/g, "\n  ");

function optionLines(q: Question, answer: Answer | undefined): string {
    const [open, close] = q.type === "single" ? ["(", ")"] : ["[", "]"];
    return q.options.map((text, i) => `- ${open}${answer?.picked?.includes(i) ? "x" : " "}${close} ${indent(text)}`).join("\n");
}

function answerText(q: Question, answer: Answer | undefined): string {
    if (q.type === "blank" && answer?.blanks?.some((b) => b.trim()))
        return Array.from({ length: q.blanks }, (_, i) => `${i + 1}. ${answer.blanks?.[i]?.replace(/\s+/g, " ").trim() || "（沒有填）"}`).join("\n");
    if (!isAnswered(q, answer)) return "（沒有作答）";
    // 問答的內容放在引用裡，答案裡的標題才不會和題目混在一起
    return q.type === "text" ? quote(answer!.text!.trim()) : "";
}

/** 批改後才匯出的部分：網頁的結果和參考解答 */
function resultText(q: Question, answer: Answer | undefined): string {
    const marks = grade(q, answer);
    const wrong = marks.flatMap((m, i) => (m === "right" ? [] : [i + 1]));
    const result = !marks.length ? "" : !wrong.length ? "答對" : marks[0] === "differs" ? "和參考解答不同" : q.type === "blank" ? `第 ${wrong.join("、")} 格答錯` : "答錯";
    const key = q.key?.blanks?.map((k, i) => `${i + 1}. ${k.join(" / ")}`).join("\n") ?? q.key?.picked?.map((i) => `- ${indent(q.options[i])}`).join("\n") ?? (q.key?.text ? quote(q.key.text) : "");
    return [result && `**網頁批改：** ${result}`, key && `**參考解答：**\n\n${key}`].filter(Boolean).join("\n\n");
}

export type ExportOptions = {
    /** 傳空字串時只匯出題目和答案 */
    guide?: string;
    /** 已經批改：加上結果和參考解答 */
    graded?: boolean;
    /** 只匯出需要 AI 檢查的題目 */
    only?: boolean;
};

export function exportMarkdown(quiz: Quiz, answers: Answers, { guide = CHECK_GUIDE, graded = false, only = false }: ExportOptions = {}): string {
    if (graded) guide = guide.replace("沒有作答的題目，先給提示，不要直接給答案。", "沒有作答的題目當成答錯，請說明答案和理由。");
    if (guide && graded) guide += "\n\n「網頁批改」只比對文字，參考解答也不一定列出全部的說法。我的答案和參考解答不同，但是合理時，也算對。";
    const parts = [guide, guide && "---", `# ${quiz.title || "題目練習"}`, quiz.intro];
    quiz.questions.forEach((q, i) => {
        const answer = answers[q.id];
        if (only && !needsCheck(q, answer)) return;
        const text = answerText(q, answer);
        parts.push(`## 第 ${i + 1} 題（${TYPE_NAME[q.type]}）`, q.title, q.body, optionLines(q, answer), text && `**我的答案：**\n\n${text}`, graded ? resultText(q, answer) : "");
    });
    return parts.filter(Boolean).join("\n\n") + "\n";
}
