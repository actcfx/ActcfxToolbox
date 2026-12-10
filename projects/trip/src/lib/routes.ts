// 自動計算交通時間：有 Google Routes（伺服器設定了 key）就用它，沒有就用直線距離粗估。
// 結果存在項目的 travel（minutes、distance、key），只有起點、終點或方式改變時才重算。
import type { Place, Travel, TripDoc } from "./schema";
import { estimateTravel, placeMap, scheduleDay } from "./schedule";
import { setTravel } from "./ops";
import type { TripStore } from "./store.svelte";
import { tripTimeline } from "./timeline";

const API = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/api`;

let routesAvailable: Promise<boolean> | undefined;
export function hasRoutes(): Promise<boolean> {
    routesAvailable ??= fetch(`${API}/config`)
        .then((r) => (r.ok ? r.json() : { routes: false }))
        .then((c: { routes?: boolean }) => !!c.routes)
        .catch(() => false);
    return routesAvailable;
}

const hasCoords = (p?: Place) => p?.lat !== undefined && p?.lng !== undefined;

export function travelKey(from: Place, to: Place, mode: string, exact: boolean): string {
    return `${exact ? "g" : "est"}|${from.id}>${to.id}|${mode}`;
}

export function isEstimate(t?: Travel): boolean {
    return !!t?.key?.startsWith("est|");
}

/** 呼叫 Worker 代理的 Routes API */
export async function routeMinutes(store: TripStore, from: Place, to: Place, mode: Travel["mode"], departure?: number) {
    if (mode === "flight" || mode === "other") return undefined;
    const point = (p: Place) => (p.googlePlaceId ? { placeId: p.googlePlaceId } : { lat: p.lat, lng: p.lng });
    const r = await fetch(`${API}/route`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-trip-key": store.entry.key ?? "" },
        body: JSON.stringify({ origin: point(from), destination: point(to), mode, departure }),
    });
    if (!r.ok) return undefined;
    return (await r.json()) as { minutes: number; distance?: number };
}

let running = false;

/**
 * 找出需要（重新）計算交通時間的項目並更新。
 * - travel.auto === false：手動填的，不動
 * - 沒有 travel：預設大眾運輸、自動計算
 * - key 和目前的起訖點、方式不同：重算
 */
export async function refreshTravel(store: TripStore, doc: TripDoc) {
    if (running || store.readonly) return;
    running = true;
    try {
        const exact = store.shared && (await hasRoutes());
        const places = placeMap(doc);
        const timeline = tripTimeline(doc);
        let calls = 0;
        for (const day of doc.days) {
            const sched = scheduleDay(doc, day, places);
            const timed = timeline.find((t) => t.schedule.date === day.date);
            for (const s of sched.slots) {
                const t = s.item.travel;
                // 手動填的分鐘數（auto 不是 true）不動；只有方式沒有分鐘數的才幫忙算
                if (s.skipped || (t && t.auto !== true && t.minutes !== undefined)) continue;
                const from = s.from;
                const to = s.place;
                if (!from || !to || from.id === to.id) {
                    if (t?.minutes && t.auto) store.run(setTravel, day.date, s.item.id, { mode: t.mode, auto: true, minutes: 0, key: "same" });
                    continue;
                }
                const mode = t?.mode ?? "transit";
                const want = travelKey(from, to, mode, exact && hasCoords(from) && hasCoords(to));
                if (t?.key === want && t.minutes !== undefined) continue;
                // 已經有精確結果，就不要用估計值蓋掉
                if (t?.key === travelKey(from, to, mode, true) && !want.startsWith("g|")) continue;
                let minutes: number | undefined;
                let distance: number | undefined;
                if (want.startsWith("g|") && calls < 20) {
                    calls++;
                    const departAt = timed?.slots.find((x) => x.item.id === s.item.id)?.departAt;
                    const r = await routeMinutes(store, from, to, mode, departAt).catch(() => undefined);
                    if (r) ({ minutes, distance } = r);
                }
                const key = minutes !== undefined ? want : travelKey(from, to, mode, false);
                minutes ??= estimateTravel(from, to, mode);
                if (t?.minutes === minutes && t.key === key) continue;
                store.run(setTravel, day.date, s.item.id, { mode, auto: true, minutes, ...(distance ? { distance } : {}), key, ...(t?.from ? { from: t.from } : {}) });
            }
        }
    } finally {
        running = false;
    }
}
