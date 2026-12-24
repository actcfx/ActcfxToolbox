// 時間顯示方式的計算（不含狀態，Worker 和測試也可以用）。目前的設定在 clock.svelte.ts。
export type ClockHours = 24 | 30;

/** 行程和交通的時間最多到 29:59 */
export const MAX_HOUR = 29;

/**
 * 從開始那一天往上加的時間（"25:30"）→ 畫面上的時間和後面的「隔天」。
 * hours 是多少小時之前直接往上加：30 小時制到 29:59，24 小時制到 23:59。
 */
export function nextDayParts(t: string, hours: ClockHours): { text: string; day: string } {
    const m = /^(\d{2,3}):(\d{2})$/.exec(t);
    if (!m || Number(m[1]) < hours) return { text: t, day: "" };
    const days = Math.floor(Number(m[1]) / 24);
    return { text: `${String(Number(m[1]) % 24).padStart(2, "0")}:${m[2]}`, day: days === 1 ? "隔天" : `${days} 天後` };
}

/** 地圖 API 回傳的當地時間（只有幾點幾分）→ 這一天的時間：比出發時間早 12 小時以上就是隔天 */
export function lateTime(t: string | undefined, departMin: number | undefined): string | undefined {
    const m = t ? /^(\d{2}):(\d{2})$/.exec(t) : null;
    if (!m || departMin === undefined || Number(m[1]) * 60 + Number(m[2]) >= departMin - 720 || Number(m[1]) + 24 > MAX_HOUR) return t;
    return `${Number(m[1]) + 24}:${m[2]}`;
}
