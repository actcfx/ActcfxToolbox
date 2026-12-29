// 計算項目加入或移動到指定日期時的預設插入索引（純函式，不修改輸入資料）。
import { distanceKm, placeMap, scheduleDay } from "./schedule";
import type { BackupItem, Day, Item, Place, PoolEntry, SubItem, Transit, TripDoc } from "./schema";
import { morningStay, nightStay } from "./stays";
import { parseTime } from "./time";
import { transitAirportCoords, transitHasDepart } from "./transit";

export type MoveTargetItem =
    | Item
    | PoolEntry
    | SubItem
    | BackupItem
    | (Partial<Pick<Item, "id" | "place" | "start" | "booked" | "transit" | "kind">> & { time?: string });

interface EndpointCoords {
    entry?: Place;
    exit?: Place;
}

const EPS = 1e-9;

function isFlight(item: Item): boolean {
    return !item.skipped && item.transit?.mode === "flight";
}

function isOvernightBothFlight(item: Item, targetDate: string): boolean {
    return (
        isFlight(item) &&
        item.transit!.show === "both" &&
        Boolean(item.transit!.arriveDate && item.transit!.arriveDate > targetDate)
    );
}

function flightHasDepart(item: Item): boolean {
    return isFlight(item) && (item.transit!.show === "depart" || item.transit!.show === "both");
}

function flightHasArrive(item: Item, targetDate: string): boolean {
    return (
        isFlight(item) &&
        (item.transit!.show === "arrive" || (item.transit!.show === "both" && !isOvernightBothFlight(item, targetDate)))
    );
}

function range(min: number, max: number): number[] {
    const out: number[] = [];
    for (let i = min; i <= max; i++) out.push(i);
    return out;
}

/** 依日期與班機顯示方式計算可插入的合法索引清單（遞增、必非空）。 */
function allowedPositions(doc: TripDoc, baseItems: Item[], targetDate: string): number[] {
    // 規則 4（優先於 1–3）：show 為 both 且 arriveDate 晚於目標日期（隔天才降落），在目標日期只算起飛，不能排在它之後。
    let hardMax = baseItems.length;
    for (let i = 0; i < baseItems.length; i++) {
        if (isOvernightBothFlight(baseItems[i], targetDate)) {
            hardMax = i;
            break;
        }
    }

    const isFirstDay = targetDate === doc.trip.start && targetDate !== doc.trip.end;
    const isLastDay = targetDate === doc.trip.end && targetDate !== doc.trip.start;

    if (isLastDay) {
        // 規則 1：旅程最後一天（且非第一天），不能排在當天第一個起飛之後；該起飛前若有降落，也不能排在降落之前。
        let maxIdx = hardMax;
        for (let i = 0; i < hardMax; i++) {
            if (flightHasDepart(baseItems[i])) {
                maxIdx = i;
                break;
            }
        }
        let minIdx = 0;
        for (let i = maxIdx - 1; i >= 0; i--) {
            if (flightHasArrive(baseItems[i], targetDate)) {
                minIdx = i + 1;
                break;
            }
        }
        return range(minIdx, maxIdx);
    }

    if (isFirstDay) {
        // 規則 2：旅程第一天（且非最後一天），不能排在當天最後一個降落之前；降落後若有起飛，也不能排在起飛之後。
        let minIdx = 0;
        for (let i = hardMax - 1; i >= 0; i--) {
            if (flightHasArrive(baseItems[i], targetDate)) {
                minIdx = i + 1;
                break;
            }
        }
        let maxIdx = hardMax;
        for (let i = minIdx; i < hardMax; i++) {
            if (flightHasDepart(baseItems[i])) {
                maxIdx = i;
                break;
            }
        }
        return range(minIdx, maxIdx);
    }

    // 規則 3：其他日子與只有一天的旅程。
    let minIdx = 0;
    let maxIdx = hardMax;
    let openDepart: number | null = null;
    const forbidden: [number, number][] = [];

    for (let i = 0; i < hardMax; i++) {
        const item = baseItems[i];
        if (!isFlight(item)) continue;
        const dep = flightHasDepart(item);
        const arr = flightHasArrive(item, targetDate);

        if (dep && arr) {
            // 同日 both 班機：若前面已有未配對的起飛，封鎖兩者之間並結束空中狀態；否則不限制前後。
            if (openDepart !== null) {
                forbidden.push([openDepart + 1, i]);
                openDepart = null;
            }
        } else if (dep) {
            if (openDepart === null) openDepart = i;
        } else if (arr) {
            if (openDepart !== null) {
                forbidden.push([openDepart + 1, i]);
                openDepart = null;
            } else {
                minIdx = i + 1;
            }
        }
    }

    if (openDepart !== null) maxIdx = Math.min(maxIdx, openDepart);

    const out: number[] = [];
    for (let pos = minIdx; pos <= maxIdx; pos++) {
        if (!forbidden.some(([a, b]) => pos >= a && pos <= b)) out.push(pos);
    }
    return out.length > 0 ? out : [maxIdx];
}

function targetTimeString(item: MoveTargetItem): string | undefined {
    if ("start" in item && item.start) return item.start;
    if ("time" in item && item.time) return item.time;
    if ("transit" in item && item.transit) {
        return transitHasDepart(item.transit) ? item.transit.departTime : item.transit.arriveTime;
    }
    return undefined;
}

function placeCoord(places: Map<string, Place>, placeId?: string): Place | undefined {
    if (!placeId) return undefined;
    const place = places.get(placeId);
    if (!place || place.lat === undefined || place.lng === undefined) return undefined;
    return place;
}

function transitCoord(places: Map<string, Place>, transit: Transit, leg: "depart" | "arrive"): Place | undefined {
    const placeId = leg === "depart" ? transit.fromPlace : transit.toPlace;
    const linked = placeCoord(places, placeId);
    if (linked) return linked;
    if (transit.mode === "flight") {
        const airport = transitAirportCoords(transit, leg);
        if (airport) return { id: "", name: airport.name, lat: airport.lat, lng: airport.lng };
    }
    return undefined;
}

function itemCoords(places: Map<string, Place>, item: { place?: string; transit?: Transit }): EndpointCoords {
    const transit = item.transit;
    if (transit) {
        if (transit.show === "depart") {
            const c = transitCoord(places, transit, "depart") ?? placeCoord(places, item.place);
            return { entry: c, exit: c };
        }
        if (transit.show === "arrive") {
            const c = transitCoord(places, transit, "arrive") ?? placeCoord(places, item.place);
            return { entry: c, exit: c };
        }
        const dep = transitCoord(places, transit, "depart");
        const arr = transitCoord(places, transit, "arrive");
        const fb = placeCoord(places, item.place);
        return { entry: dep ?? fb ?? arr, exit: arr ?? fb ?? dep };
    }
    const c = placeCoord(places, item.place);
    return { entry: c, exit: c };
}

function eveningEndCoord(doc: TripDoc, day: Day, places: Map<string, Place>): Place | undefined {
    if (day.back?.place) return placeCoord(places, day.back.place);
    if (day.back?.stay) {
        const stay = doc.stays.find((s) => s.id === day.back!.stay);
        return placeCoord(places, stay?.place);
    }
    return placeCoord(places, nightStay(doc, day.date)?.place);
}

/** 回傳可直接交給 addItem / moveItem 使用的插入索引；若找不到目標日期則回傳 0。 */
export function movePosition(doc: TripDoc, item: MoveTargetItem, targetDate: string): number {
    const targetDay = doc.days.find((d) => d.date === targetDate);
    if (!targetDay) return 0;

    // 若目標項目已存在於該天，先排除自己，讓回傳索引可直接用於 moveItem。
    const baseItems = item.id ? targetDay.items.filter((x) => x.id !== item.id) : targetDay.items;
    if (baseItems.length === 0) return 0;

    // 依日期與班機顯示方式計算合法插入位置（硬邊界）。
    const allowed = allowedPositions(doc, baseItems, targetDate);
    if (allowed.length === 1) return allowed[0];
    const lastAllowed = allowed[allowed.length - 1];

    const places = placeMap(doc);

    // 固定時間／有時間的項目：依原定時間排序（排除現場延誤）。
    const targetMin = parseTime(targetTimeString(item));
    if (targetMin !== undefined) {
        const planDay: Day = {
            ...targetDay,
            items: baseItems.map((x) => (x.delay === undefined ? x : { ...x, delay: undefined })),
        };
        const sched = scheduleDay(doc, planDay, places);
        for (let k = 0; k < allowed.length - 1; k++) {
            const pos = allowed[k];
            const slot = sched.slots[pos];
            if (!slot.skipped && slot.begin > targetMin) return pos;
        }
        return lastAllowed;
    }

    // 彈性項目沒有座標：放到當天末尾，但仍受起飛班機邊界限制。
    const moving = itemCoords(places, {
        place: item.place,
        transit: "transit" in item ? item.transit : undefined,
    });
    const movingEntry = moving.entry ?? moving.exit;
    const movingExit = moving.exit ?? moving.entry;
    if (!movingEntry || !movingExit) return lastAllowed;

    // 彈性項目有座標：在合法區間內找最小繞路距離的位置。
    const coords = baseItems.map((x) => itemCoords(places, x));
    const morningStart = placeCoord(places, targetDay.startPlace) ?? placeCoord(places, morningStay(doc, targetDate)?.place);
    const eveningEnd = eveningEndCoord(doc, targetDay, places);

    let bestIdx = lastAllowed;
    let bestDetour = Infinity;
    let hasRef = false;

    for (const pos of allowed) {
        let prev: Place | undefined;
        for (let j = pos - 1; j >= 0; j--) {
            if (baseItems[j].skipped) continue;
            if (coords[j].exit) {
                prev = coords[j].exit;
                break;
            }
        }
        if (!prev) prev = morningStart;

        let next: Place | undefined;
        for (let j = pos; j < baseItems.length; j++) {
            if (baseItems[j].skipped) continue;
            if (coords[j].entry) {
                next = coords[j].entry;
                break;
            }
        }
        if (!next) next = eveningEnd;

        if (!prev && !next) continue;

        let detour: number;
        if (prev && next) {
            detour = (distanceKm(prev, movingEntry) ?? 0) + (distanceKm(movingExit, next) ?? 0) - (distanceKm(prev, next) ?? 0);
        } else if (prev) {
            detour = distanceKm(prev, movingEntry) ?? 0;
        } else {
            detour = distanceKm(movingExit, next) ?? 0;
        }

        // 距離相同時保留較早的位置。
        if (!hasRef || detour < bestDetour - EPS) {
            hasRef = true;
            bestDetour = detour;
            bestIdx = pos;
        }
    }

    return hasRef ? bestIdx : lastAllowed;
}
