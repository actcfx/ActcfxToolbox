// 時間的顯示方式：30 小時制（預設）和 24 小時制，記在這台裝置，不影響同行的人。
// 行程資料的時間一律從開始的那一天往上加（隔天 01:30 是 "25:30"），這裡只決定畫面怎麼寫：
//   30 小時制：25:30；隔天 06:00 起寫成「07:00 隔天」
//   24 小時制：01:30 隔天
import { nextDayParts, type ClockHours } from "./clock";

export { MAX_HOUR } from "./clock";

const KEY = "trip-clock";

function load(): ClockHours {
    try {
        return localStorage.getItem(KEY) === "24" ? 24 : 30;
    } catch {
        return 30;
    }
}

export const clock = $state<{ hours: ClockHours }>({ hours: load() });

export function toggleClock() {
    clock.hours = clock.hours === 30 ? 24 : 30;
    try {
        localStorage.setItem(KEY, String(clock.hours));
    } catch {
        // 私密瀏覽等情況不能存，只影響這一次
    }
}

/** 一個時間 → 要顯示的時間，和後面的「隔天」（沒有跨日時是空字串） */
export const clockParts = (t: string) => nextDayParts(t, clock.hours);

/** 文字裡的每一個時間都換成目前的顯示方式，例如 "23:00–25:00" → "23:00–01:00 隔天" */
export const clockText = (text: string) =>
    text.replace(/\d{2,3}:\d{2}/g, (t) => {
        const { text: shown, day } = clockParts(t);
        return day ? `${shown} ${day}` : shown;
    });

/** 時間欄位裡的提示：欄位最多輸入到 29:59，所以兩種顯示方式都用 30 小時制 */
export function fieldTime(t: string): string {
    const { text, day } = nextDayParts(t, 30);
    return day ? `${text} ${day}` : text;
}
