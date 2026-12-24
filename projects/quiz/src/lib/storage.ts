// 題目和作答都存在這台裝置的瀏覽器。作答用題目集的編號分開。
import type { Answers } from "./answers";

/** 一份匯入的題目。source 是原本的 Markdown，題數和進度都從它計算 */
export type SavedQuiz = { id: string; title: string; source: string; added: string };

const LIST = "quiz:list";

const key = (quizId: string) => `quiz:answers:${quizId}`;

export function loadAnswers(quizId: string): Answers {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(key(quizId)) ?? "{}");
        return saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Answers) : {};
    } catch {
        return {};
    }
}

/** 存不進去時（例如私密瀏覽或空間不夠）回傳 false */
export function saveAnswers(quizId: string, answers: Answers): boolean {
    try {
        localStorage.setItem(key(quizId), JSON.stringify(answers));
        return true;
    } catch {
        return false;
    }
}

const isSaved = (q: unknown): q is SavedQuiz => !!q && typeof q === "object" && ["id", "title", "source", "added"].every((k) => typeof (q as Record<string, unknown>)[k] === "string");

/** 全部的題目，新的在前 */
export function loadQuizzes(): SavedQuiz[] {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(LIST) ?? "[]");
        return Array.isArray(saved) ? saved.filter(isSaved) : [];
    } catch {
        return [];
    }
}

/** 加入一份題目。存不進去時回傳 null */
export function addQuiz(title: string, source: string): SavedQuiz | null {
    // 手機用 HTTP 連開發伺服器時沒有 crypto.randomUUID，所以用時間加亂數
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const quiz = { id, title, source, added: new Date().toISOString() };
    try {
        // 每次都重新讀取，不會蓋掉另一個分頁剛加入的題目
        localStorage.setItem(LIST, JSON.stringify([quiz, ...loadQuizzes()]));
        return quiz;
    } catch {
        return null;
    }
}

/** 刪除一份題目和它的作答 */
export function removeQuiz(id: string): void {
    try {
        localStorage.setItem(LIST, JSON.stringify(loadQuizzes().filter((q) => q.id !== id)));
        localStorage.removeItem(key(id));
    } catch {
        // 不能使用儲存空間時，本來就沒有資料可以刪除
    }
}
