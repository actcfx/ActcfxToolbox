// 作答：和題目分開儲存，用題目的 id 對應。
import type { Question } from "./quiz";

export type Answer = {
    /** 單選和多選：選了哪些選項（從 0 開始） */
    picked?: number[];
    /** 填空：每一格的內容 */
    blanks?: string[];
    /** 問答：Markdown */
    text?: string;
};

export type Answers = Record<string, Answer>;

/** 全部的空格都填了才算完成 */
export function isAnswered(q: Question, answer: Answer | undefined): boolean {
    if (!answer) return false;
    if (q.type === "blank") return Array.from({ length: q.blanks }, (_, i) => answer.blanks?.[i]?.trim()).every(Boolean);
    if (q.type === "text") return !!answer.text?.trim();
    return !!answer.picked?.some((i) => i >= 0 && i < q.options.length);
}
