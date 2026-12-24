// 自動批改：單選、多選和填空。問答的答案不只一種，只比較和參考解答是不是一樣，不同的留給 AI 檢查。
import { isAnswered, type Answer, type Answers } from "./answers";
import type { Question } from "./quiz";

/** differs：問答和參考解答不同，不代表錯；none：沒有作答 */
export type Mark = "right" | "differs" | "wrong" | "none";

/** 比對時忽略空白、全形半形的差別，以及最後的句號 */
const plain = (text: string) =>
    text
        .normalize("NFKC")
        .replace(/[\s$]/g, "")
        .replace(/[。.]$/, "");

/** 這一題能不能自動批改 */
export const canGrade = (q: Question) => !!(q.key?.picked || q.key?.blanks);

/** 選擇題和問答一個結果，填空每格一個；沒有附答案時是空的 */
export function grade(q: Question, answer: Answer | undefined): Mark[] {
    if (q.key?.picked) {
        if (!isAnswered(q, answer)) return ["none"];
        return [answer!.picked!.join() === q.key.picked.join() ? "right" : "wrong"];
    }
    if (q.key?.text) {
        if (!isAnswered(q, answer)) return ["none"];
        return [plain(answer!.text!) === plain(q.key.text) ? "right" : "differs"];
    }
    return (q.key?.blanks ?? []).map((accept, i) => {
        const value = plain(answer?.blanks?.[i] ?? "");
        return !value ? "none" : accept.some((a) => plain(a) === value) ? "right" : "wrong";
    });
}

/** 有沒有需要 AI 檢查的地方：答案沒有列出的說法也可能是對的。沒有作答的不用檢查 */
export function needsCheck(q: Question, answer: Answer | undefined): boolean {
    const marks = grade(q, answer);
    return marks.length ? marks.some((m) => m === "wrong" || m === "differs") : isAnswered(q, answer);
}

/** 每一種結果有幾個 */
export function summary(questions: Question[], answers: Answers): Record<Mark, number> {
    const count = { right: 0, differs: 0, wrong: 0, none: 0 };
    for (const q of questions) for (const mark of grade(q, answers[q.id])) count[mark]++;
    return count;
}
