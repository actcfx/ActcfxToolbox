// 時間和時區的換算。行程裡的時間都是「當地的牆上時間」（HH:MM），
// 用 Intl 換算成絕對時間（epoch 毫秒），所以不受裝置所在時區影響。

export const MIN = 60_000;
export const DAY_MIN = 24 * 60;

/** "09:30" → 570 */
export function parseTime(t: string | undefined | null): number | undefined {
    if (!t) return undefined;
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return undefined;
    return Number(m[1]) * 60 + Number(m[2]);
}

/** 570 → "09:30"；超過一天會加上 "+1" */
export function formatTime(min: number | undefined, withDay = true): string {
    if (min === undefined || !Number.isFinite(min)) return "--:--";
    const total = Math.round(min);
    const day = Math.floor(total / DAY_MIN);
    const m = ((total % DAY_MIN) + DAY_MIN) % DAY_MIN;
    const s = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    return withDay && day !== 0 ? `${s}${day > 0 ? "+" : ""}${day}` : s;
}

/** 分鐘數 → 「1 小時 20 分」 */
export function formatDuration(min: number | undefined): string {
    if (min === undefined || !Number.isFinite(min)) return "";
    const m = Math.round(Math.abs(min));
    const h = Math.floor(m / 60);
    const r = m % 60;
    const s = h ? (r ? `${h} 小時 ${r} 分` : `${h} 小時`) : `${r} 分`;
    return min < 0 ? `-${s}` : s;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string) {
    let f = fmtCache.get(tz);
    if (!f) {
        f = new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            hourCycle: "h23",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        });
        fmtCache.set(tz, f);
    }
    return f;
}

function zonedParts(epoch: number, tz: string) {
    const p: Record<string, number> = {};
    for (const x of partsFormatter(tz).formatToParts(new Date(epoch))) {
        if (x.type !== "literal") p[x.type] = Number(x.value);
    }
    return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** 時區在某個時刻相對 UTC 的偏移（分鐘） */
export function tzOffset(epoch: number, tz: string): number {
    const p = zonedParts(epoch, tz);
    const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return Math.round((asUTC - Math.floor(epoch / 1000) * 1000) / MIN);
}

/** 當地日期 + 當天第幾分鐘（可以超過 24 小時）→ epoch 毫秒 */
export function zonedToEpoch(date: string, minutes: number, tz: string): number {
    const [y, m, d] = date.split("-").map(Number);
    const guess = Date.UTC(y, m - 1, d, 0, 0) + minutes * MIN;
    let epoch = guess - tzOffset(guess, tz) * MIN;
    // 夏令時間切換附近再修正一次
    const off2 = tzOffset(epoch, tz);
    epoch = guess - off2 * MIN;
    return epoch;
}

/** epoch 毫秒 → 當地日期和當天第幾分鐘 */
export function epochToZoned(epoch: number, tz: string): { date: string; minutes: number } {
    const p = zonedParts(epoch, tz);
    const date = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
    return { date, minutes: p.hour * 60 + p.minute + p.second / 60 };
}

/** 兩個日期相差幾天（b - a） */
export function daysBetween(a: string, b: string): number {
    const [y1, m1, d1] = a.split("-").map(Number);
    const [y2, m2, d2] = b.split("-").map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / (DAY_MIN * MIN));
}

export function addDays(date: string, n: number): string {
    const [y, m, d] = date.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
}

/** 這台裝置的今天（往後 days 天）；不能用 toISOString，它是 UTC，台灣早上 8 點前會是前一天 */
export function localDate(days = 0, now = new Date()): string {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 日期範圍："2027/03/01 – 03/05"，跨年時兩邊都寫年份 */
export function formatDateRange(start: string | undefined, end: string | undefined): string {
    if (!start) return "";
    const a = start.replaceAll("-", "/");
    if (!end || end === start) return a;
    const b = end.replaceAll("-", "/");
    return `${a} – ${a.slice(0, 4) === b.slice(0, 4) ? b.slice(5) : b}`;
}

/** 把 ISO-8601、Unix 毫秒、舊資料 RFC 2822 或純日期字串轉成裝置時區的 YYYY/MM/DD */
export function formatTimestampDate(raw: string | number | undefined): string {
    if (raw === undefined || raw === "") return "";
    if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed) return "";
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed.replaceAll("-", "/");
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

/** start 到 end 的每一天（含頭尾） */
export function dateRange(start: string, end: string): string[] {
    const n = daysBetween(start, end);
    if (!(n >= 0) || n > 366) return [];
    return Array.from({ length: n + 1 }, (_, i) => addDays(start, i));
}

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
/** "2027-03-01" → "3/1（一）" */
export function formatDate(date: string, withWeekday = true): string {
    const [y, m, d] = date.split("-").map(Number);
    const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return withWeekday ? `${m}/${d}（${WEEKDAY[w]}）` : `${m}/${d}`;
}

/** 把 a 時區的牆上時間換成 b 時區的牆上時間（以 a 的 date 當作第 0 天的分鐘數） */
export function convertWallTime(date: string, minutes: number, fromTz: string, toTz: string): number {
    if (fromTz === toTz) return minutes;
    const epoch = zonedToEpoch(date, minutes, fromTz);
    const z = epochToZoned(epoch, toTz);
    return daysBetween(date, z.date) * DAY_MIN + z.minutes;
}

/** "-30m" → -30；"2h" → 120 */
export function parseOffset(s: string | undefined): number | undefined {
    if (!s) return undefined;
    const m = /^(-?\d+)([mh])$/.exec(s.trim());
    if (!m) return undefined;
    return Number(m[1]) * (m[2] === "h" ? 60 : 1);
}

/** 營業時間 "09:00-17:00,18:00-22:00" → [[540,1020],[1080,1320]]；結束早於開始表示跨夜 */
export function parseOpenHours(s: string | undefined): [number, number][] | undefined {
    if (!s) return undefined;
    const out: [number, number][] = [];
    for (const part of s.split(/[,，、]/)) {
        const m = /^\s*(\d{1,2}:\d{2})\s*[-–~～]\s*(\d{1,2}:\d{2})\s*$/.exec(part);
        if (!m) continue;
        const a = parseTime(m[1])!;
        let b = parseTime(m[2])!;
        if (b <= a) b += DAY_MIN;
        out.push([a, b]);
    }
    return out.length ? out : undefined;
}
