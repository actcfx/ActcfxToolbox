// 短網址代碼的格式。頁面和後端共用。隨機的代碼（worker/table.ts）也符合這個格式。
const CODE_RE = /^[a-z\d](?:[a-z\d-]{0,30}[a-z\d])?$/;

/** 大小寫當成相同的代碼，一律存成小寫 */
export const cleanCode = (text: string): string => text.trim().toLowerCase();

/** 代碼的格式錯誤，可以使用時是空字串。text 要先用 cleanCode 整理 */
export function codeError(text: string): string {
    if (CODE_RE.test(text)) return "";
    if (/[^a-z\d-]/.test(text)) return "只能使用英文、數字和 -";
    return text.length > 32 ? "最多 32 個字元" : "開頭和結尾不能是 -";
}
