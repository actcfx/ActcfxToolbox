// 飯店住宿（stays）的純 Yjs 寫入操作：供 order.svelte.ts（包在單一 transaction 內）與單元測試共用。
// 注意：新版介面由 resolveDayStart / timeline.ts 自動在退房與換飯店當天早晨顯示「退房」與「辦理退房 15 分」，
// 因此這裡只同步 kind: "checkin" 項目，不建立重複的 kind: "checkout" 項目。
import type * as Y from "yjs";
import { readDoc } from "../lib/ops";
import { transitDisplayName, transitHasDepart } from "../lib/transit";
import type {
    Day as SchemaDay,
    Item as SchemaItem,
    Place as SchemaPlace,
    Travel as SchemaTravel,
} from "../lib/schema";
import { indexIn, list, mapFrom, patchYMap, rootMap } from "../lib/ydoc";
import { editorPartsToSchema } from "./docAdapter";
import type { StayEditorResult } from "./stayPatch";

export interface StayMutationResult {
    stayId: string;
    touchedDays: number[];
    hotelNamesToClear: string[];
    pairsToClear: [string, string][];
}

function infoAddressOf(info?: { k: string; v: string }[]): string {
    return info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ?? "";
}

function effectivePlaceAddress(place?: SchemaPlace): string {
    return place?.address?.trim() || infoAddressOf(place?.info) || "";
}

function placeNameOfRawItem(it: SchemaItem | undefined, places: Map<string, SchemaPlace>): string {
    if (!it) return "";
    if (it.transit) {
        const tn = transitDisplayName(it.transit);
        if (tn) return tn;
    }
    if (it.place && places.has(it.place)) return places.get(it.place)!.name;
    return (it.title || "").replace(/^(入住|退房) /, "") || it.id;
}

function resetUnpinnedItemTravel(
    itemMap: { get(k: string): unknown; delete(k: string): void; set(k: string, v: unknown): void } | undefined,
): void {
    if (!itemMap) return;
    const raw = itemMap.get("travel") as SchemaTravel | undefined;
    if (!raw || raw.pinned) return;
    if (raw.mode && raw.mode !== "transit") {
        itemMap.set("travel", { mode: raw.mode });
    } else {
        itemMap.delete("travel");
    }
}

function resetUnpinnedBackTravel(
    dayMap: { get(k: string): unknown; set(k: string, v: unknown): void } | undefined,
): void {
    if (!dayMap) return;
    const curBack = dayMap.get("back") as { name?: string; stay?: string; place?: string; travel?: SchemaTravel } | undefined;
    if (!curBack?.travel || curBack.travel.pinned) return;
    const { travel, ...rest } = curBack;
    if (travel.mode && travel.mode !== "transit") {
        dayMap.set("back", { ...rest, travel: { mode: travel.mode } });
    } else {
        dayMap.set("back", rest);
    }
}

function insertIndexBeforeDepartRaw(day: SchemaDay): number {
    const dep = day.items.findIndex((x) => x.transit && transitHasDepart(x.transit));
    return dep === -1 ? day.items.length : dep;
}

function upsertStayPlaceInDoc(
    ydoc: Y.Doc,
    res: StayEditorResult,
    oldPlaceId: string | undefined,
    idGen: (prefix: string) => string,
): { placeId: string; hotelName: string } {
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    const cleanName = res.name.trim();
    const newAddr = infoAddressOf(parts.info) || res.place?.address?.trim() || "";
    const placesArr = list(rootMap(ydoc), "places");
    const doc = readDoc(ydoc);

    if (res.place) {
        const targetName = cleanName || res.place.name;
        const existing =
            doc.places.find((p) => p.googlePlaceId && p.googlePlaceId === res.place!.googlePlaceId) ??
            doc.places.find((p) => p.name === cleanName || p.name === res.place!.name);
        const patch: Record<string, unknown> = {
            name: targetName,
            category: "hotel",
            googlePlaceId: res.place.googlePlaceId,
            ...(res.place.lat !== undefined ? { lat: res.place.lat } : {}),
            ...(res.place.lng !== undefined ? { lng: res.place.lng } : {}),
            ...(newAddr || res.place.address ? { address: newAddr || res.place.address } : {}),
            ...(res.place.openHours ? { openHours: res.place.openHours } : {}),
            ...(res.place.url ? { url: res.place.url } : {}),
            info: parts.info ?? [],
            tips: parts.tips ?? [],
        };
        if (existing) {
            const idx = indexIn(placesArr, existing.id);
            if (idx >= 0) patchYMap(placesArr.get(idx), patch);
            return { placeId: existing.id, hotelName: targetName };
        }
        const newPid = idGen("p_hotel");
        placesArr.push([mapFrom({ id: newPid, ...patch })]);
        return { placeId: newPid, hotelName: targetName };
    }

    const oldPlace = oldPlaceId ? doc.places.find((p) => p.id === oldPlaceId) : undefined;
    if (oldPlaceId && oldPlace && oldPlace.name === cleanName) {
        const idx = indexIn(placesArr, oldPlaceId);
        if (idx >= 0) {
            patchYMap(placesArr.get(idx), {
                category: "hotel",
                info: parts.info ?? [],
                tips: parts.tips ?? [],
                address: newAddr || null,
            });
        }
        return { placeId: oldPlaceId, hotelName: cleanName };
    }

    const byName = doc.places.find((p) => p.name === cleanName);
    if (byName) {
        const idx = indexIn(placesArr, byName.id);
        if (idx >= 0) {
            patchYMap(placesArr.get(idx), {
                category: "hotel",
                info: parts.info ?? [],
                tips: parts.tips ?? [],
                ...(newAddr ? { address: newAddr } : {}),
            });
        }
        return { placeId: byName.id, hotelName: cleanName };
    }

    const newPid = idGen("p_hotel");
    placesArr.push([
        mapFrom({
            id: newPid,
            name: cleanName,
            category: "hotel",
            info: parts.info ?? [],
            tips: parts.tips ?? [],
            ...(newAddr ? { address: newAddr } : {}),
        }),
    ]);
    return { placeId: newPid, hotelName: cleanName };
}

function luggageOf(res: StayEditorResult): { before: boolean; after: boolean } | undefined {
    if (!res.luggageBefore && !res.luggageAfter) return undefined;
    return { before: res.luggageBefore, after: res.luggageAfter };
}

/**
 * 在既有 Y.Doc 中建立飯店住宿與入住項目，並標記受影響天數以供重算交通。
 */
export function applyCreateStayInDoc(
    ydoc: Y.Doc,
    res: StayEditorResult,
    idGen: (prefix: string) => string,
): StayMutationResult {
    const { placeId, hotelName } = upsertStayPlaceInDoc(ydoc, res, undefined, idGen);
    const stayId = idGen("s");
    const luggage = luggageOf(res);
    const stayData: Record<string, unknown> = {
        id: stayId,
        place: placeId,
        checkIn: { date: res.checkInDate, time: res.checkInTime || "15:00" },
        checkOut: { date: res.checkOutDate, time: res.checkOutTime || "11:00" },
        ...(res.plannedCheckIn ? { plannedCheckIn: res.plannedCheckIn } : {}),
        ...(res.plannedCheckOut ? { plannedCheckOut: res.plannedCheckOut } : {}),
        ...(luggage ? { luggage } : {}),
    };
    list(rootMap(ydoc), "stays").push([mapFrom(stayData)]);

    const touchedDays = new Set<number>();
    const pairsToClear: [string, string][] = [];
    const daysArr = list(rootMap(ydoc), "days");
    const docBefore = readDoc(ydoc);
    const ciDi = docBefore.days.findIndex((d) => d.date === res.checkInDate);

    if (ciDi >= 0) {
        const dayMap = daysArr.get(ciDi);
        const itemsArr = dayMap ? list(dayMap, "items") : undefined;
        if (dayMap && itemsArr) {
            const pos = Math.max(0, Math.min(insertIndexBeforeDepartRaw(docBefore.days[ciDi]), itemsArr.length));
            const checkinItem: Record<string, unknown> = {
                id: idGen("in"),
                kind: "checkin",
                stay: stayId,
                place: placeId,
                duration: 15,
                ...(res.plannedCheckIn ? { start: res.plannedCheckIn } : {}),
            };
            itemsArr.insert(pos, [mapFrom(checkinItem)]);
            if (pos + 1 < itemsArr.length) resetUnpinnedItemTravel(itemsArr.get(pos + 1));
            else resetUnpinnedBackTravel(dayMap);

            const afterDoc = readDoc(ydoc);
            const placesById = new Map(afterDoc.places.map((p) => [p.id, p]));
            const curDay = afterDoc.days[ciDi];
            const startName = (curDay?.startPlace ? placesById.get(curDay.startPlace)?.name : undefined) ?? curDay?.startName ?? "";
            const backName = (curDay?.back?.place ? placesById.get(curDay.back.place)?.name : undefined) ?? curDay?.back?.name ?? "";
            const prevName = pos > 0 ? placeNameOfRawItem(curDay?.items[pos - 1], placesById) : startName;
            const nextName = curDay && pos + 1 < curDay.items.length ? placeNameOfRawItem(curDay.items[pos + 1], placesById) : backName;
            if (prevName && hotelName) pairsToClear.push([prevName, hotelName]);
            if (hotelName && nextName) pairsToClear.push([hotelName, nextName]);
            touchedDays.add(ciDi);
        }
    }

    const docAfter = readDoc(ydoc);
    for (let di = 0; di < docAfter.days.length; di++) {
        const d = docAfter.days[di];
        const dayMap = daysArr.get(di);
        if (!dayMap) continue;
        const morningCovered = res.checkInDate < d.date && d.date <= res.checkOutDate;
        const nightCovered = res.checkInDate <= d.date && d.date < res.checkOutDate && di < docAfter.days.length - 1;
        if (morningCovered && !d.startPlace) {
            const itemsArr = list(dayMap, "items");
            if (itemsArr.length > 0) resetUnpinnedItemTravel(itemsArr.get(0));
            touchedDays.add(di);
        }
        if (nightCovered && !d.back?.stay && !d.back?.place && !d.back?.name) {
            resetUnpinnedBackTravel(dayMap);
            touchedDays.add(di);
        }
    }

    return {
        stayId,
        touchedDays: [...touchedDays].sort((a, b) => a - b),
        hotelNamesToClear: hotelName ? [hotelName] : [],
        pairsToClear,
    };
}

/**
 * 更新既有飯店住宿資料與對應日期的入住項目，清除過期的 day 層飯店參照並標記受影響天數。
 */
export function applyUpdateStayInDoc(
    ydoc: Y.Doc,
    stayId: string,
    res: StayEditorResult,
    idGen: (prefix: string) => string,
): StayMutationResult | null {
    const initialDoc = readDoc(ydoc);
    const oldStay = initialDoc.stays.find((s) => s.id === stayId);
    if (!oldStay) return null;

    const oldPlace = initialDoc.places.find((p) => p.id === oldStay.place);
    const oldHotelName = oldPlace?.name ?? "";
    const oldAddr = effectivePlaceAddress(oldPlace);
    const newAddr = infoAddressOf(res.info) || res.place?.address?.trim() || "";

    const { placeId: nextPlaceId, hotelName: nextHotelName } = upsertStayPlaceInDoc(ydoc, res, oldStay.place, idGen);
    const locationChanged =
        nextPlaceId !== oldStay.place ||
        nextHotelName !== oldHotelName ||
        newAddr !== oldAddr ||
        !!res.place;

    const staysArr = list(rootMap(ydoc), "stays");
    const stayIdx = indexIn(staysArr, stayId);
    if (stayIdx < 0) return null;
    const luggage = luggageOf(res);
    patchYMap(staysArr.get(stayIdx), {
        place: nextPlaceId,
        checkIn: { date: res.checkInDate, time: res.checkInTime || "15:00" },
        checkOut: { date: res.checkOutDate, time: res.checkOutTime || "11:00" },
        plannedCheckIn: res.plannedCheckIn || null,
        plannedCheckOut: res.plannedCheckOut || null,
        luggage: luggage ?? null,
    });

    const touchedDays = new Set<number>();
    const pairsToClear: [string, string][] = [];
    const daysArr = list(rootMap(ydoc), "days");

    // 移除此住宿可能殘留的舊版 checkout 項目，避免與退房日早晨的 hotel-am 重複顯示。
    const docPreClean = readDoc(ydoc);
    const prePlaces = new Map(docPreClean.places.map((p) => [p.id, p]));
    for (let di = 0; di < docPreClean.days.length; di++) {
        const d = docPreClean.days[di];
        const dayMap = daysArr.get(di);
        if (!dayMap) continue;
        const itemsArr = list(dayMap, "items");
        for (let i = d.items.length - 1; i >= 0; i--) {
            const it = d.items[i];
            if (it.stay === stayId && it.kind === "checkout") {
                const startName = (d.startPlace ? prePlaces.get(d.startPlace)?.name : undefined) ?? d.startName ?? "";
                const backName = (d.back?.place ? prePlaces.get(d.back.place)?.name : undefined) ?? d.back?.name ?? "";
                const prevName = i > 0 ? placeNameOfRawItem(d.items[i - 1], prePlaces) : startName;
                const nextName = i + 1 < d.items.length ? placeNameOfRawItem(d.items[i + 1], prePlaces) : backName;
                itemsArr.delete(i, 1);
                if (i < itemsArr.length) resetUnpinnedItemTravel(itemsArr.get(i));
                else resetUnpinnedBackTravel(dayMap);
                if (prevName && nextName) pairsToClear.push([prevName, nextName]);
                touchedDays.add(di);
            }
        }
    }

    const docAfterClean = readDoc(ydoc);
    const cleanPlaces = new Map(docAfterClean.places.map((p) => [p.id, p]));
    let oldCiDi = -1;
    let oldCiIdx = -1;
    let oldCiId = "";
    for (let di = 0; di < docAfterClean.days.length; di++) {
        const idx = docAfterClean.days[di].items.findIndex((it) => it.stay === stayId && it.kind === "checkin");
        if (idx >= 0) {
            oldCiDi = di;
            oldCiIdx = idx;
            oldCiId = docAfterClean.days[di].items[idx].id;
            break;
        }
    }
    const newCiDi = docAfterClean.days.findIndex((d) => d.date === res.checkInDate);

    if (oldCiDi === newCiDi && newCiDi >= 0) {
        const dayMap = daysArr.get(newCiDi);
        const itemsArr = dayMap ? list(dayMap, "items") : undefined;
        if (dayMap && itemsArr && oldCiIdx >= 0) {
            const itemMap = itemsArr.get(oldCiIdx);
            patchYMap(itemMap, {
                place: nextPlaceId,
                title: null,
                start: res.plannedCheckIn || null,
            });
            if (locationChanged) {
                resetUnpinnedItemTravel(itemMap);
                if (oldCiIdx + 1 < itemsArr.length) resetUnpinnedItemTravel(itemsArr.get(oldCiIdx + 1));
                else resetUnpinnedBackTravel(dayMap);
            }
            touchedDays.add(newCiDi);
        }
    } else {
        if (oldCiDi >= 0) {
            const oldDay = docAfterClean.days[oldCiDi];
            const oldDayMap = daysArr.get(oldCiDi);
            const oldItemsArr = oldDayMap ? list(oldDayMap, "items") : undefined;
            if (oldDayMap && oldItemsArr && oldCiIdx >= 0) {
                const startName = (oldDay.startPlace ? cleanPlaces.get(oldDay.startPlace)?.name : undefined) ?? oldDay.startName ?? "";
                const backName = (oldDay.back?.place ? cleanPlaces.get(oldDay.back.place)?.name : undefined) ?? oldDay.back?.name ?? "";
                const prevName = oldCiIdx > 0 ? placeNameOfRawItem(oldDay.items[oldCiIdx - 1], cleanPlaces) : startName;
                const nextName = oldCiIdx + 1 < oldDay.items.length ? placeNameOfRawItem(oldDay.items[oldCiIdx + 1], cleanPlaces) : backName;
                oldItemsArr.delete(oldCiIdx, 1);
                if (oldCiIdx < oldItemsArr.length) resetUnpinnedItemTravel(oldItemsArr.get(oldCiIdx));
                else resetUnpinnedBackTravel(oldDayMap);
                if (prevName && nextName) pairsToClear.push([prevName, nextName]);
                touchedDays.add(oldCiDi);
            }
        }
        if (newCiDi >= 0) {
            const docForInsert = readDoc(ydoc);
            const newDay = docForInsert.days[newCiDi];
            const newDayMap = daysArr.get(newCiDi);
            const newItemsArr = newDayMap ? list(newDayMap, "items") : undefined;
            if (newDay && newDayMap && newItemsArr) {
                const pos = Math.max(0, Math.min(insertIndexBeforeDepartRaw(newDay), newItemsArr.length));
                const checkinItem: Record<string, unknown> = {
                    id: oldCiId || idGen("in"),
                    kind: "checkin",
                    stay: stayId,
                    place: nextPlaceId,
                    duration: 15,
                    ...(res.plannedCheckIn ? { start: res.plannedCheckIn } : {}),
                };
                newItemsArr.insert(pos, [mapFrom(checkinItem)]);
                if (pos + 1 < newItemsArr.length) resetUnpinnedItemTravel(newItemsArr.get(pos + 1));
                else resetUnpinnedBackTravel(newDayMap);
                touchedDays.add(newCiDi);
            }
        }
    }

    const docDays = readDoc(ydoc);
    for (let di = 0; di < docDays.days.length; di++) {
        const d = docDays.days[di];
        const dayMap = daysArr.get(di);
        if (!dayMap) continue;
        const wasMorning = oldStay.checkIn.date < d.date && d.date <= oldStay.checkOut.date;
        const isMorning = res.checkInDate < d.date && d.date <= res.checkOutDate;
        const wasNight = oldStay.checkIn.date <= d.date && d.date < oldStay.checkOut.date;
        const isNight = res.checkInDate <= d.date && d.date < res.checkOutDate && di < docDays.days.length - 1;

        if (wasMorning && (d.startPlace === oldStay.place || !d.startPlace)) {
            if (!isMorning) {
                if (d.startPlace === oldStay.place) {
                    dayMap.delete("startPlace");
                    dayMap.delete("startName");
                    dayMap.delete("startTime");
                }
                const itemsArr = list(dayMap, "items");
                if (itemsArr.length > 0) resetUnpinnedItemTravel(itemsArr.get(0));
                touchedDays.add(di);
            } else {
                if (d.startPlace === oldStay.place) {
                    dayMap.delete("startPlace");
                    dayMap.delete("startName");
                }
                if (d.date === oldStay.checkOut.date || d.date === res.checkOutDate) {
                    dayMap.delete("startTime");
                }
                if (locationChanged) {
                    const itemsArr = list(dayMap, "items");
                    if (itemsArr.length > 0) resetUnpinnedItemTravel(itemsArr.get(0));
                }
                touchedDays.add(di);
            }
        } else if (!wasMorning && isMorning && !d.startPlace) {
            const itemsArr = list(dayMap, "items");
            if (itemsArr.length > 0) resetUnpinnedItemTravel(itemsArr.get(0));
            touchedDays.add(di);
        }

        if (
            wasNight &&
            d.back &&
            (d.back.stay === stayId ||
                d.back.place === oldStay.place ||
                (!d.back.stay && !d.back.place && !d.back.name))
        ) {
            if (!isNight) {
                dayMap.delete("back");
                touchedDays.add(di);
            } else if (locationChanged) {
                const pinnedTravel = d.back.travel?.pinned ? d.back.travel : undefined;
                dayMap.set("back", {
                    stay: stayId,
                    place: nextPlaceId,
                    ...(pinnedTravel ? { travel: pinnedTravel } : {}),
                });
                touchedDays.add(di);
            } else if (d.back.stay === stayId || d.back.place === oldStay.place) {
                const nextBack: Record<string, unknown> = {
                    ...d.back,
                    stay: stayId,
                    place: nextPlaceId,
                };
                if (nextBack.name === oldHotelName) delete nextBack.name;
                dayMap.set("back", nextBack);
            }
        } else if (!wasNight && isNight && !d.back?.stay && !d.back?.place && !d.back?.name) {
            resetUnpinnedBackTravel(dayMap);
            touchedDays.add(di);
        }
    }

    return {
        stayId,
        touchedDays: [...touchedDays].sort((a, b) => a - b),
        hotelNamesToClear: [oldHotelName, nextHotelName].filter(Boolean),
        pairsToClear,
    };
}

/**
 * 刪除飯店住宿、對應的入住項目與過期的 day 層飯店參照，並標記受影響天數以重算交通。
 */
export function applyDeleteStayInDoc(ydoc: Y.Doc, stayId: string): StayMutationResult | null {
    const doc = readDoc(ydoc);
    const oldStay = doc.stays.find((s) => s.id === stayId);
    if (!oldStay) return null;

    const oldPlace = doc.places.find((p) => p.id === oldStay.place);
    const oldHotelName = oldPlace?.name ?? "";
    const placesById = new Map(doc.places.map((p) => [p.id, p]));
    const staysArr = list(rootMap(ydoc), "stays");
    const stayIdx = indexIn(staysArr, stayId);
    if (stayIdx >= 0) staysArr.delete(stayIdx, 1);

    const touchedDays = new Set<number>();
    const pairsToClear: [string, string][] = [];
    const daysArr = list(rootMap(ydoc), "days");

    for (let di = 0; di < doc.days.length; di++) {
        const d = doc.days[di];
        const dayMap = daysArr.get(di);
        if (!dayMap) continue;
        const itemsArr = list(dayMap, "items");

        for (let i = d.items.length - 1; i >= 0; i--) {
            if (d.items[i].stay === stayId) {
                const startName = (d.startPlace ? placesById.get(d.startPlace)?.name : undefined) ?? d.startName ?? "";
                const backName = (d.back?.place ? placesById.get(d.back.place)?.name : undefined) ?? d.back?.name ?? "";
                const prevName = i > 0 ? placeNameOfRawItem(d.items[i - 1], placesById) : startName;
                const nextName = i + 1 < d.items.length ? placeNameOfRawItem(d.items[i + 1], placesById) : backName;
                itemsArr.delete(i, 1);
                if (i < itemsArr.length) resetUnpinnedItemTravel(itemsArr.get(i));
                else resetUnpinnedBackTravel(dayMap);
                if (prevName && nextName) pairsToClear.push([prevName, nextName]);
                touchedDays.add(di);
            }
        }

        const wasMorning = oldStay.checkIn.date < d.date && d.date <= oldStay.checkOut.date;
        const wasNight = oldStay.checkIn.date <= d.date && d.date < oldStay.checkOut.date;
        if (wasMorning && d.startPlace === oldStay.place) {
            dayMap.delete("startPlace");
            dayMap.delete("startName");
            dayMap.delete("startTime");
            if (itemsArr.length > 0) resetUnpinnedItemTravel(itemsArr.get(0));
            touchedDays.add(di);
        }
        if (
            wasNight &&
            d.back &&
            (d.back.stay === stayId ||
                d.back.place === oldStay.place ||
                (!d.back.stay && !d.back.place && !d.back.name))
        ) {
            dayMap.delete("back");
            touchedDays.add(di);
        }
    }

    return {
        stayId,
        touchedDays: [...touchedDays].sort((a, b) => a - b),
        hotelNamesToClear: oldHotelName ? [oldHotelName] : [],
        pairsToClear,
    };
}
