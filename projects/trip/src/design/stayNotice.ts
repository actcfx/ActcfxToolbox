// 住宿的提醒：不影響儲存，所以不放在頁面上，打開住宿管理或儲存飯店後用通知顯示（onNotice）。
import type { TripDoc } from "../lib/schema";
import { missingNights, overlappingStays, stayWarnings } from "../lib/stays";

type Doc = Pick<TripDoc, "trip" | "days" | "stays" | "places">;

/** 整個旅程的提醒：還沒安排住宿的晚上、日期重疊的飯店 */
export function tripReminders(doc: Doc): string[] {
    const date = (iso: string) => {
        const i = doc.days.findIndex((d) => d.date === iso);
        const [, m, d] = iso.split("-").map(Number);
        return `${i < 0 ? "" : `D${i + 1} `}${m}/${d}`;
    };
    const name = (place: string) => doc.places.find((p) => p.id === place)?.name || "未命名飯店";
    const nights = missingNights(doc);
    return [
        ...(nights.length ? [`尚有 ${nights.length} 晚未安排住宿：${nights.map(date).join("、")}`] : []),
        ...overlappingStays(doc).map(([a, b]) => `「${name(a.place)}」和「${name(b.place)}」的住宿日期重疊`),
    ];
}

function allReminders(doc: Doc): string[] {
    const times = doc.stays.flatMap((s) => stayWarnings(s).filter((w) => w.kind !== "dates").map((w) => ({ key: `${s.id}:${w.message}`, text: w.message })));
    return [...times.map((t) => `${t.key}\n${t.text}`), ...tripReminders(doc).map((t) => `${t}\n${t}`)];
}

/** 執行一次修改，回傳修改後才出現的提醒；原本就有的不再說一次 */
export function newReminders(read: () => Doc | null | undefined, change: () => void): string[] {
    const doc = read();
    const before = new Set(doc ? allReminders(doc) : []);
    change();
    const after = read();
    return after ? allReminders(after).filter((r) => !before.has(r)).map((r) => r.slice(r.indexOf("\n") + 1)) : [];
}
