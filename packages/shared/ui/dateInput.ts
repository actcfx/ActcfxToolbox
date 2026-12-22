// 日期欄位的輸入輔助函式：可以打 20261221、1221、2026/12/21、12/21；存的值是 ISO（2026-12-21），顯示是 2026/12/21。

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function toHalfWidth(raw: string): string {
    return raw.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/[／.\-－年月]/g, "/").replace(/日/g, "");
}

function toIso(y: number, m: number, d: number): string | null {
    if (y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1) return null;
    // 用 UTC 檢查那個月有沒有這一天（例如 2 月 30 日），不受時區影響
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 把輸入的文字轉成 ISO 日期；只有月和日時，年用 refYear。不是有效的日期時回傳 null */
export function parseDateInput(raw: string, refYear: number): string | null {
    const clean = toHalfWidth(raw).replace(/\s/g, "").replace(/\/+$/, "");
    if (/^\d{8}$/.test(clean)) return toIso(+clean.slice(0, 4), +clean.slice(4, 6), +clean.slice(6));
    if (/^\d{3,4}$/.test(clean)) return toIso(refYear, +clean.slice(0, -2), +clean.slice(-2));
    const full = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    if (full) return toIso(+full[1], +full[2], +full[3]);
    const short = clean.match(/^(\d{1,2})\/(\d{1,2})$/);
    return short ? toIso(refYear, +short[1], +short[2]) : null;
}

/** 輸入時只留下數字和斜線，連續的數字超過 4 碼時自動加上斜線（20261221 → 2026/12/21） */
export function formatDateInput(raw: string): string {
    const clean = toHalfWidth(raw).replace(/[^\d/]/g, "").replace(/\/{2,}/g, "/").slice(0, 10);
    const m = clean.match(/^(\d{4})\/?(\d+)$/);
    if (!m) return clean;
    const [, year, rest] = m;
    if (rest.length <= 2) return `${year}/${rest}`;
    // 前兩碼不可能是月份時（例如 312），第一碼是月、後面是日
    const cut = Number(rest.slice(0, 2)) <= 12 ? 2 : 1;
    return `${year}/${rest.slice(0, cut)}/${rest.slice(cut, cut + 2)}`;
}

/** 2026-12-21 → 2026/12/21；不是 ISO 日期時照原樣顯示 */
export function displayDate(iso: string): string {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.replaceAll("-", "/") : iso;
}

/** 2026-12-21 → 週一；沒有日期時是空字串 */
export function weekdayOf(iso: string): string {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? "週" + WEEKDAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] : "";
}
