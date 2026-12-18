// 時間欄位純數字輸入輔助函式：自動補上冒號、轉換如 823 → 08:23、支援退格刪除與失焦補齊。

function toHalfWidth(raw: string): string {
    return raw
        .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .replace(/：/g, ":");
}

/**
 * 即時格式化時間輸入字串。
 * 會在數字超過 23 點或達 3 碼以上時自動加上冒號，並在刪除到冒號處時連同冒號一併清除。
 */
export function formatTimeInput(raw: string, prev: string): string {
    const clean = toHalfWidth(raw).replace(/[^0-9:]/g, "");
    const deleting = raw.length < prev.length;
    const ci = clean.indexOf(":");

    if (ci !== -1) {
        const h = clean.slice(0, ci).replace(/\D/g, "").slice(0, 2);
        const m = clean.slice(ci + 1).replace(/\D/g, "").slice(0, 2);
        // 從 "08:" 往前刪除時，連同冒號一起移除，避免游標卡在冒號後方無法往回刪
        if (deleting && m === "" && prev.includes(":") && prev.length > clean.length) {
            return h;
        }
        if (h === "" && m === "") return "";
        return `${h}:${m}`;
    }

    const d = clean.slice(0, 4);
    if (d.length <= 1) return d;
    if (d.length === 2) {
        return !deleting && Number(d) > 23 ? `0${d[0]}:${d[1]}` : d;
    }
    if (d.length === 3) {
        return Number(d.slice(0, 2)) > 23 ? `0${d[0]}:${d.slice(1)}` : `${d.slice(0, 2)}:${d[2]}`;
    }
    return `${d.slice(0, 2)}:${d.slice(2)}`;
}

/**
 * 失焦或按下 Enter 時將時間正規化為 HH:MM，並回傳格式與數值是否有效。
 */
export function normalizeTime(raw: string): { value: string; valid: boolean } {
    const s = toHalfWidth(raw).trim();
    if (!s) return { value: "", valid: true };

    let h = -1;
    let min = -1;

    const colon = s.match(/^(\d{1,2}):(\d{0,2})$/);
    if (colon) {
        h = Number(colon[1]);
        min = colon[2] === "" ? 0 : Number(colon[2]);
    } else if (/^\d{1,4}$/.test(s)) {
        if (s.length <= 2) {
            if (s.length === 2 && Number(s) > 23) {
                h = Number(s[0]);
                min = Number(s[1]);
            } else {
                h = Number(s);
                min = 0;
            }
        } else if (s.length === 3) {
            if (Number(s.slice(0, 2)) <= 23) {
                h = Number(s.slice(0, 2));
                min = Number(s[2]);
            } else {
                h = Number(s[0]);
                min = Number(s.slice(1));
            }
        } else {
            h = Number(s.slice(0, 2));
            min = Number(s.slice(2));
        }
    } else {
        return { value: s, valid: false };
    }

    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return {
            value: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
            valid: true,
        };
    }
    return { value: s, valid: false };
}

/**
 * 輸入過程中判斷目前字元是否已經確定超出有效範圍（00:00–23:59）。
 */
export function isTimePartiallyInvalid(raw: string): boolean {
    const clean = toHalfWidth(raw).replace(/[^0-9:]/g, "");
    if (!clean) return false;
    const ci = clean.indexOf(":");
    if (ci === -1) return false;

    const h = clean.slice(0, ci).replace(/\D/g, "");
    const m = clean.slice(ci + 1).replace(/\D/g, "");
    return (h.length === 2 && Number(h) > 23) || (m.length === 2 && Number(m) > 59);
}

/**
 * 將嚴格 HH:MM 字串轉為從 00:00 起算的分鐘數，無效格式或超出範圍時回傳 null。
 */
export function parseTimeMin(hhmm: string): number | null {
    const m = hhmm.match(/^(\d{2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
}

/**
 * 將分鐘數轉回 HH:MM 字串（跨日自動以 24 小時取餘數）。
 */
export function formatTimeMin(totalMin: number): string {
    if (!Number.isFinite(totalMin) || totalMin < 0) return "";
    const wrapped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
    const h = String(Math.floor(wrapped / 60)).padStart(2, "0");
    const min = String(wrapped % 60).padStart(2, "0");
    return `${h}:${min}`;
}

/**
 * 依開始時間與停留分鐘數計算結束時間；輸入不完整或為負數時回傳空字串。
 */
export function calcEndTime(startHHMM: string, durationRaw: string): string {
    const start = parseTimeMin(startHHMM);
    if (start === null || durationRaw.trim() === "") return "";
    const dur = Number(durationRaw);
    if (!Number.isFinite(dur) || dur < 0) return "";
    return formatTimeMin(start + Math.round(dur));
}

/**
 * 計算開始時間與結束時間之間的停留分鐘數；任一無效或結束早於開始時回傳 null。
 */
export function calcDurationMin(startHHMM: string, endHHMM: string): number | null {
    const start = parseTimeMin(startHHMM);
    const end = parseTimeMin(endHHMM);
    if (start === null || end === null || end < start) return null;
    return end - start;
}
