// 一天的時間推算：固定時間、彈性項目、交通、等候、提前到機場、營業時間、提早結束的加碼選項。
// 所有時間都是「這天的當地時間，從 00:00 起算的分鐘數」，可以超過 1440（過午夜）。
import { transitDisplayName, transitDurationMin, transitHasDepart } from "./transit";
import type { Day, Item, Place, TravelMode, TripDoc } from "./schema";
import { DAY_MIN, convertWallTime, parseOpenHours, parseTime } from "./time";
import { morningStay } from "./stays";
import { beforeMinutes } from "./wait";

export type ConflictKind = "late" | "window" | "closed" | "order";
export interface Conflict {
    kind: ConflictKind;
    message: string;
}

export interface Slot {
    item: Item;
    index: number;
    place?: Place;
    label: string;
    fixed: boolean;
    skipped: boolean;
    from?: Place;
    travel: number;
    leadTime: number;
    queue: number;
    duration: number;
    /** 從上一站出發的時間 */
    depart: number;
    /** 抵達時間 */
    arrive: number;
    /** 活動開始（等候之後；固定項目就是 start），包括延誤 */
    begin: number;
    end: number;
    /** 固定項目前的空檔（上一項結束到該出發之間），負數表示來不及 */
    gap: number;
    conflicts: Conflict[];
}

export interface DaySchedule {
    date: string;
    timezone: string;
    startPlace?: Place;
    dayStart: number;
    slots: Slot[];
    end: number;
}

export const DEFAULT_DURATION = 60;
export const STAY_ITEM_DURATION = 15;

export function placeMap(doc: Pick<TripDoc, "places">): Map<string, Place> {
    return new Map(doc.places.map((p) => [p.id, p]));
}

export function itemLabel(item: Item, place?: Place): string {
    if (item.kind === "checkin") return `入住 ${place?.name ?? ""}`.trim();
    if (item.kind === "checkout") return `退房 ${place?.name ?? ""}`.trim();
    if (item.transit) return transitDisplayName(item.transit, item.title || place?.name) || "（未命名）";
    return item.title || place?.name || "（未命名）";
}

export function dayTimezone(doc: TripDoc, day: Pick<Day, "timezone">): string {
    return day.timezone || doc.trip.timezone;
}

/** 推算一天的時間表 */
export function scheduleDay(doc: TripDoc, day: Day, places = placeMap(doc)): DaySchedule {
    const tz = dayTimezone(doc, day);
    const dayStart = parseTime(day.startTime) ?? parseTime(doc.trip.dayStart) ?? 9 * 60;
    const stay = morningStay(doc, day.date);
    const startPlace = (day.startPlace ? places.get(day.startPlace) : undefined) ?? (stay ? places.get(stay.place) : undefined);
    const itemsById = new Map(doc.days.flatMap((d) => d.items).map((it) => [it.id, it]));
    let cursor = dayStart;
    let prevPlace = startPlace;
    const slots: Slot[] = [];

    day.items.forEach((item, index) => {
        const place = item.place ? places.get(item.place) : undefined;
        const origin = item.origin ? itemsById.get(item.origin) : undefined;
        const label = itemLabel(item, place);
        const fromId = item.travel?.from;
        const from = fromId ? places.get(fromId) : prevPlace;
        const wait = beforeMinutes(item, origin, place);
        const leadTime = item.transit && transitHasDepart(item.transit) ? wait : 0;
        const queue = item.transit || item.kind ? 0 : wait;
        const duration = item.duration ?? place?.duration ?? (item.kind ? STAY_ITEM_DURATION : DEFAULT_DURATION);
        const travel = item.travel?.minutes ?? 0;
        const conflicts: Conflict[] = [];
        const planned = parseTime(item.start ?? (item.transit ? (transitHasDepart(item.transit) ? item.transit.departTime : item.transit.arriveTime) : undefined));
        const fixed = planned !== undefined;
        // 延誤：交通班次的 start 是原定的時間，時間不固定的行程從推算的時間再往後；其他固定時間的行程沒有延誤
        const delay = item.transit || !fixed ? (item.delay ?? 0) : 0;
        const start = (planned ?? 0) + delay;

        if (item.skipped) {
            slots.push({
                item, index, place, label, fixed, skipped: true, from, travel: 0, leadTime, queue, duration,
                depart: cursor, arrive: cursor, begin: cursor, end: cursor, gap: 0, conflicts,
            });
            return;
        }

        let depart: number, arrive: number, begin: number, gap = 0;
        if (fixed) {
            // 這天第一個項目就是固定時間時，出門時間配合它，不算空檔
            const target = start - wait;
            depart = target - travel;
            if (slots.every((s) => s.skipped)) cursor = depart;
            gap = depart - cursor;
            if (gap < 0) conflicts.push({ kind: "late", message: `會晚 ${-gap} 分鐘出發（應該 ${fmt(depart)} 出發）` });
            arrive = Math.max(target, cursor + travel);
            begin = start;
        } else {
            depart = cursor;
            arrive = cursor + travel;
            let ready = arrive;
            const earliest = parseTime(item.window?.earliest);
            if (earliest !== undefined) ready = Math.max(ready, earliest);
            const hours = parseOpenHours(place?.openHours);
            if (hours) {
                const next = hours.find(([, b]) => ready < b);
                if (next) ready = Math.max(ready, next[0]);
            }
            begin = ready + wait + delay;
        }

        let end = begin + duration;
        const bothTransitDur =
            item.transit?.show === "both" ? transitDurationMin(item.transit, day.date, tz, item.start, item.end) : undefined;
        const fixedEnd = parseTime(item.end);
        if (bothTransitDur !== undefined && bothTransitDur >= 0) {
            end = begin + bothTransitDur;
        } else if (fixedEnd !== undefined) {
            let e = item.endTimezone ? convertWallTime(day.date, fixedEnd, item.endTimezone, tz) : fixedEnd;
            if (item.transit) e += delay;
            // 交通班次、另一個時區或固定時間的行程可以在隔天結束；時間不固定的行程，結束時間已經過了就當成一開始就結束（過半夜存成 25:30）
            if (fixed || item.transit || item.endTimezone) while (e < begin) e += DAY_MIN;
            end = Math.max(begin, e);
        }
        const actualEnd = parseTime(item.actualEnd);
        if (actualEnd !== undefined) {
            let e = actualEnd;
            while (e < begin - DAY_MIN / 2) e += DAY_MIN;
            end = Math.max(e, arrive);
        }

        const latest = parseTime(item.window?.latest);
        if (latest !== undefined && begin > latest) {
            conflicts.push({ kind: "window", message: `開始時間 ${fmt(begin)} 晚於最晚時間 ${item.window!.latest}` });
        }
        const hours = parseOpenHours(place?.openHours);
        if (hours && !item.kind && fixedEnd === undefined) {
            const inside = hours.some(([a, b]) => (begin >= a && end <= b) || (begin >= a + DAY_MIN && end <= b + DAY_MIN));
            if (!inside) conflicts.push({ kind: "closed", message: `不在營業時間內（${place!.openHours}）` });
        }

        slots.push({
            item, index, place, label, fixed, skipped: false, from, travel, leadTime, queue, duration,
            depart, arrive, begin, end, gap, conflicts,
        });
        cursor = end + (item.clear?.minutes ?? 0);
        if (place) prevPlace = place;
    });

    // 固定時間的順序顛倒（後面的固定項目比前面的早）
    let lastFixed = -Infinity;
    for (const s of slots) {
        if (!s.fixed || s.skipped) continue;
        if (s.begin < lastFixed) s.conflicts.push({ kind: "order", message: "固定時間比前面的項目早，順序可能要調整" });
        lastFixed = s.begin;
    }

    return { date: day.date, timezone: tz, startPlace, dayStart, slots, end: cursor };
}

function fmt(min: number) {
    const m = ((Math.round(min) % DAY_MIN) + DAY_MIN) % DAY_MIN;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// ── 距離和交通時間的粗估（沒有 Google Routes 結果時使用）──

export function distanceKm(a?: Place, b?: Place): number | undefined {
    if (a?.lat === undefined || a?.lng === undefined || b?.lat === undefined || b?.lng === undefined) return undefined;
    const R = 6371;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const x =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
}

/** 直線距離粗估移動分鐘數（沒有 Google Routes 結果時使用）。大眾運輸在 1.2 公里內當成走路。 */
export function estimateTravel(a?: Place, b?: Place, mode: TravelMode = "transit"): number {
    if (a && b && a.id === b.id) return 0;
    const km = distanceKm(a, b);
    if (km === undefined) return 15;
    const walk = Math.max(1, Math.round((km * 1.3 * 60) / 4.5));
    switch (mode) {
        case "walk":
            return walk;
        case "bicycle":
            return Math.max(1, Math.round((km * 1.3 * 60) / 14));
        case "drive":
            return Math.round(5 + km * 1.6);
        case "flight":
            return Math.round(90 + km / 12);
        default:
            return km <= 1.2 ? walk : Math.round(10 + km * 2.5);
    }
}

// ── 提早結束的加碼選項 ──

export interface EarlyOption {
    place: Place;
    duration: number;
    /** 加碼需要的總時間：過去 + 停留 + 從那裡到下一站，減掉原本直接去下一站的時間 */
    need: number;
    fits: boolean;
    fromPool: boolean;
}

export interface EarlyResult {
    available: number;
    next?: Slot;
    options: EarlyOption[];
}

/** 第 index 個項目在 actualEnd 結束時，到下一站之前有多少時間，以及哪些加碼選項來得及 */
export function earlyOptions(
    doc: TripDoc,
    schedule: DaySchedule,
    index: number,
    actualEnd: number,
    places = placeMap(doc),
): EarlyResult {
    const slot = schedule.slots[index];
    const next = schedule.slots.slice(index + 1).find((s) => !s.skipped);
    const nextDepart = next ? next.depart : Infinity;
    const available = nextDepart - actualEnd;
    const here = slot?.place;
    const used = new Set<string>();
    for (const d of doc.days) for (const it of d.items) if (it.place) used.add(it.place);

    let cands: { place: Place; duration?: number; fromPool: boolean }[] = (slot?.item.backups ?? [])
        .filter((b) => !!b.place)
        .map((b) => ({ place: places.get(b.place!)!, duration: b.duration, fromPool: false }))
        .filter((o) => o.place);
    if (!cands.length) {
        const poolIds = doc.pool.length
            ? [...new Set(doc.pool.map((e) => e.place).filter((id): id is string => !!id))]
            : doc.places.filter((p) => !used.has(p.id)).map((p) => p.id);
        cands = poolIds
            .map((id) => places.get(id))
            .filter((p): p is Place => !!p && !used.has(p.id) && p.category !== "hotel" && p.category !== "transport")
            .map((p) => ({ place: p, fromPool: true }))
            .sort((a, b) => (distanceKm(here, a.place) ?? 99) - (distanceKm(here, b.place) ?? 99))
            .slice(0, 5);
    }
    const direct = next ? next.travel : 0;
    const options = cands.map(({ place, duration, fromPool }) => {
        const dur = duration ?? place.duration ?? 30;
        const back = next?.place ? estimateTravel(place, next.place) : 0;
        const need = estimateTravel(here, place) + (place.queue ?? 0) + dur + back - direct;
        return { place, duration: dur, need, fits: need <= available, fromPool };
    });
    options.sort((a, b) => Number(b.fits) - Number(a.fits) || a.need - b.need);
    return { available, next, options };
}
