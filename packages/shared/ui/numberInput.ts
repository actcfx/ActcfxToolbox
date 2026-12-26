// 數字欄位的輸入規則：欄位和表單用同一個判斷，所以畫面上有錯的欄位一定不能儲存。

export interface NumberRule {
    /** 最小值；沒有給就可以輸入負數 */
    min?: number;
    /** 可以有小數（金額、匯率）；分鐘只能是整數 */
    decimal?: boolean;
    /** 正在輸入：只打了小數點時還不算錯 */
    typing?: boolean;
}

/** 全形數字換成半形，去掉中文和注音（貼上「90 分」會變成 90）；沒有剩下任何字時原樣保留，才看得到哪裡有錯 */
export function cleanNumber(raw: string): string {
    const half = raw.replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
    const ascii = half.replace(/[^\x20-\x7e]/g, "").trim();
    return ascii || raw.trim();
}

/** 錯誤訊息；空白和正確的數字是空字串 */
export function numberError(raw: string, { min, decimal = false, typing = false }: NumberRule = {}): string {
    const s = raw.trim();
    if (!s || (typing && decimal && s === ".")) return "";
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return "請輸入數字";
    if (min !== undefined && Number(s) < min) return `不可小於 ${min}`;
    if (!decimal && s.includes(".")) return "請輸入整數";
    return "";
}

/** 分鐘的欄位可以儲存：空白，或 0 以上的整數 */
export const minutesOk = (raw: string): boolean => numberError(raw, { min: 0 }) === "";

/**
 * 離開空白的欄位時要用的值。
 * keep 的欄位點下去時原本的字還在，所以空白是使用者刪除的，要清除；其他欄位點下去就先清空，空白是沒有輸入，要恢復。
 * 剛才輸入錯誤（wrong）時一律恢復：刪掉錯的字是在修正，不是要清除原本的值。
 */
export const blankResult = (saved: string, { keep, wrong }: { keep: boolean; wrong: boolean }): string => (keep && !wrong ? "" : saved);
