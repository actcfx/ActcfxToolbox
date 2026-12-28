// 每天的行程和早晚的飯店：移動、複製、刪除、新增和修改。每次操作都是單一 LOCAL_ORIGIN transaction，復原一次就會完整還原。
import { parseTimeMin } from "@toolbox/shared/ui/timeInput";
import { readDoc } from "../../lib/ops";
import { writeFold } from "../../lib/clear";
import type { Place as SchemaPlace } from "../../lib/schema";
import { categoryOf, priorityOf, resolveNoTagFlag } from "../../lib/tagOf";
import { beforeMinutes, waitOf, waitPatch } from "../../lib/wait";
import type { TripStore } from "../../lib/store.svelte";
import { indexIn, list, mapFrom, patchYMap, rootMap } from "../../lib/ydoc";
import { addMin } from "../timeline";
import {
    backupToDraft, detailToDraftParts, emptyDraft, flightEmptyDraft, hotelToDraft, type ItemEditorDraft, type ItemEditorResult, itemToDraft, resultToBackupDraft,
    resultToSubDraft, subToDraft,
} from "../itemPatch";
import { editorPartsToSchema, endOfViewItem, hotelResultToPlacePatch, itemResultToDocPatch, stripStayPrefix } from "../docAdapter";
import { dayItemsArr, docRef, nextId, session, stripNulls } from "./base.svelte";
import { clearEdgeCache, resetUnpinnedBackTravel, resetUnpinnedItemTravel, syncTravels } from "./travelSync.svelte";
import { placeDetails, shownDays } from "./view.svelte";
import { effectiveAddressOf, infoAddressOf, partRowsOf, placeNameOfRawItem, upsertResolvedPlace } from "./places";

export const moveItem =
    (di: number) =>
    (id: string, to: number): string => {
        const ref = docRef();
        if (!ref) return id;
        const { store } = ref;
        store.transact(`調整第 ${di + 1} 天順序`, () => {
            const itemsArr = dayItemsArr(store, di);
            if (!itemsArr) return;
            const curIdx = indexIn(itemsArr, id);
            if (curIdx < 0) return;
            const data = itemsArr.get(curIdx).toJSON();
            itemsArr.delete(curIdx, 1);
            const pos = Math.max(0, Math.min(to, itemsArr.length));
            itemsArr.insert(pos, [mapFrom(data)]);
        });
        syncTravels(di);
        return id;
    };

export function moveToDay(from: number, id: string, to: number, at: number): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    if (!doc.days[from]?.items.some((x) => x.id === id) || !doc.days[to]) return undefined;
    store.transact(`將行程移至第 ${to + 1} 天`, () => {
        const srcArr = dayItemsArr(store, from);
        const dstArr = dayItemsArr(store, to);
        if (!srcArr || !dstArr) return;
        const idx = indexIn(srcArr, id);
        if (idx < 0) return;
        const data = srcArr.get(idx).toJSON();
        srcArr.delete(idx, 1);
        const pos = Math.max(0, Math.min(at, dstArr.length));
        dstArr.insert(pos, [mapFrom(data)]);
    });
    syncTravels(from);
    syncTravels(to);
    return id;
}

export const removeItem =
    (n: string) =>
    (id: string): void => {
        const ref = docRef();
        if (!ref) return;
        const di = Number(n.replace(/^D/, "")) - 1;
        if (!Number.isInteger(di) || di < 0 || !ref.doc.days[di]) return;
        const { store } = ref;
        store.transact(`從 ${n} 刪除行程`, () => {
            const itemsArr = dayItemsArr(store, di);
            if (!itemsArr) return;
            const idx = indexIn(itemsArr, id);
            if (idx >= 0) itemsArr.delete(idx, 1);
        });
        syncTravels(di);
    };

export function duplicateItem(di: number, id: string): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const rawItems = doc.days[di]?.items ?? [];
    const at = rawItems.findIndex((x) => x.id === id);
    if (at < 0) return undefined;
    const src = rawItems[at];
    const copyId = nextId("copy");
    const origin = src.origin || src.id;
    const copyData: Record<string, unknown> = { id: copyId, origin };
    if (src.place) copyData.place = src.place;
    if (src.title) copyData.title = src.title;
    if (src.category) copyData.category = src.category;
    else if (src.noCategory) copyData.noCategory = true;
    if (src.priority) copyData.priority = src.priority;
    else if (src.noPriority) copyData.noPriority = true;
    if (src.duration !== undefined) copyData.duration = src.duration;
    if (src.flight) {
        if (src.leadTime !== undefined) copyData.leadTime = src.leadTime;
    } else if (!src.kind && (src.queue !== undefined || src.leadTime !== undefined)) {
        const srcOrigin = src.origin ? doc.days.flatMap((d) => d.items).find((x) => x.id === src.origin) : undefined;
        const srcPlace = src.place ? doc.places.find((p) => p.id === src.place) : undefined;
        Object.assign(copyData, waitPatch(waitOf([src, srcOrigin], srcPlace)));
    }
    if (src.flight && src.clear) copyData.clear = src.clear;
    if (src.hold !== undefined) copyData.hold = src.hold;
    // 班機的時間是固定的，要一起複製；一般行程的複製依前一項推算時間
    if (src.flight) {
        copyData.flight = src.flight;
        if (src.start) copyData.start = src.start;
        if (src.end) copyData.end = src.end;
        if (src.endTimezone) copyData.endTimezone = src.endTimezone;
        if (src.booked) copyData.booked = src.booked;
    }
    if (src.subs?.length) copyData.subs = src.subs;
    if (src.backups?.length) copyData.backups = src.backups;
    if (src.info?.length) copyData.info = src.info;
    if (src.tips?.length) copyData.tips = src.tips;
    if (src.notes) copyData.notes = src.notes;

    store.transact(`複製第 ${di + 1} 天的行程`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) itemsArr.insert(at + 1, [mapFrom(copyData)]);
    });
    syncTravels(di);
    return copyId;
}

function insertIndexBeforeDepart(di: number, isDepart = false): number {
    const items = shownDays()[di]?.items ?? [];
    if (isDepart) return items.length;
    const dep = items.findIndex((x) => x.flight === "depart");
    return dep === -1 ? items.length : dep;
}

/** 新增行程的位置：降落排在當天最前面（已有的降落班機之後），起飛排在最後，其他的排在起飛班機之前 */
function insertIndexForCreate(di: number, flight?: "arrive" | "depart"): number {
    if (flight !== "arrive") return insertIndexBeforeDepart(di, flight === "depart");
    const items = shownDays()[di]?.items ?? [];
    const at = items.findIndex((x) => x.flight !== "arrive");
    return at === -1 ? items.length : at;
}

export function autoStartOf(di: number, id?: string): string {
    const d = shownDays()[di];
    if (!d) return "09:00";
    const checkout = !!d.start && (!d.back || d.back.name !== d.start.name);
    if (!id) {
        const at = insertIndexBeforeDepart(di);
        const prev = at > 0 ? d.items[at - 1] : null;
        const prevEnd = prev ? endOfViewItem(prev) : d.start ? addMin(d.start.time, checkout ? 15 : 0) : "";
        return prevEnd || "09:00";
    }
    const idx = d.items.findIndex((x) => x.id === id);
    if (idx === -1) return "";
    const it = d.items[idx];
    const prev = idx > 0 ? d.items[idx - 1] : null;
    const prevEnd = prev ? endOfViewItem(prev) : d.start ? addMin(d.start.time, checkout ? 15 : 0) : "";
    if (!prevEnd) return idx === 0 && !d.start ? "09:00" : it.time || "09:00";
    return addMin(prevEnd, (it.travel?.minutes ?? 0) + (it.leadMin ?? 0) + (it.queueMin ?? 0));
}

export function draftForItem(di: number, id: string): ItemEditorDraft | null {
    const d = shownDays()[di];
    if (!d) return null;
    const pDets = placeDetails();
    if (id === "hotel-am" && d.start) {
        const checkout = di === shownDays().length - 1 || !d.back || d.back.name !== d.start.name;
        return hotelToDraft("hotel-am", di, d.start.name, d.start.time, checkout, pDets[d.start.name]);
    }
    if (id === "hotel-pm" && d.back) {
        return hotelToDraft("hotel-pm", di, d.back.name, d.backTime ?? "", false, pDets[d.back.name]);
    }
    const it = d.items.find((x) => x.id === id);
    if (!it) return null;
    return itemToDraft(it, di, autoStartOf(di, id), it.detail || pDets[it.name]);
}

export function draftForCreate(di: number): ItemEditorDraft {
    return emptyDraft(di, autoStartOf(di));
}

export function draftForFlightCreate(di: number): ItemEditorDraft {
    return flightEmptyDraft(di);
}

/** base：修改之前的內容；有給時，只寫入和它不同的欄位 */
export function updateItem(di: number, id: string, res: ItemEditorResult, base?: ItemEditorResult): string {
    const ref = docRef();
    if (!ref) return id;
    const { store, doc } = ref;
    const srcDay = doc.days[di];
    const oldIdx = srcDay?.items.findIndex((x) => x.id === id) ?? -1;
    const stored = oldIdx >= 0 ? srcDay.items[oldIdx] : null;
    if (!stored || !srcDay) return id;

    const placesById = new Map(doc.places.map((p) => [p.id, p]));
    const place = stored.place ? placesById.get(stored.place) : undefined;
    // 表單的名稱包括畫面自動加上的「入住 」「退房 」，不能存進資料。舊資料可能已經存了這些字，比較名稱之前也要去掉
    if (stored.kind) {
        res = { ...res, name: stripStayPrefix(res.name) };
        if (base) base = { ...base, name: stripStayPrefix(base.name) };
    }
    const cleanTitle = stored.kind ? stripStayPrefix(stored.title ?? "") : stored.title;
    const rawItem = { ...stored, title: stored.kind && cleanTitle === place?.name ? undefined : cleanTitle || undefined };
    const resolvedPlaceName = rawItem.title || place?.name || "";
    const oldCurName = placeNameOfRawItem(rawItem, placesById);
    const oldStartName = (srcDay.startPlace ? placesById.get(srcDay.startPlace)?.name : undefined) ?? srcDay.startName ?? "";
    const oldBackName = (srcDay.back?.place ? placesById.get(srcDay.back.place)?.name : undefined) ?? srcDay.back?.name ?? "";
    const oldPrevName = oldIdx > 0 ? placeNameOfRawItem(srcDay.items[oldIdx - 1], placesById) : oldStartName;
    const oldNextName = oldIdx + 1 < srcDay.items.length ? placeNameOfRawItem(srcDay.items[oldIdx + 1], placesById) : oldBackName;
    const oldAddr = effectiveAddressOf(rawItem.info, place);
    const newAddr = infoAddressOf(res.info) || res.place?.address?.trim() || "";
    const effStart = res.dayIndex !== di ? autoStartOf(res.dayIndex) : autoStartOf(di, id);
    const existingWithParts = { ...rawItem, ...partRowsOf(doc, rawItem) };
    const patch = itemResultToDocPatch(existingWithParts, resolvedPlaceName, res, effStart);
    const old = base && itemResultToDocPatch(existingWithParts, resolvedPlaceName, base, autoStartOf(di, id));
    const isDep = rawItem.flight === "depart" || res.flight === "depart";
    // 班機沒有等候時間，機場的 leadTime 只給起飛班機使用
    const isFlight = !!(rawItem.flight || res.flight);
    const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    // 清單每次轉換都有新的 id，所以比較表單的內容
    const LISTS = { subs: "subs", backups: "backups", info: "info", tips: "notes" } as const;
    const untouched = new Set(
        old && base
            ? Object.keys(old).filter((k) => {
                  // noCategory/noPriority 與非班機的 queue/leadTime 由後面的配對邏輯統一決定，避免單獨比較時誤刪
                  if (k === "noCategory" || k === "noPriority") return false;
                  if (!isFlight && !rawItem.kind && (k === "queue" || k === "leadTime")) return false;
                  return k in LISTS
                      ? eq(res[LISTS[k as keyof typeof LISTS]], base[LISTS[k as keyof typeof LISTS]])
                      : eq(patch[k], old[k]);
              })
            : [],
    );
    // 沒有填等候或提前到機場時，畫面顯示複製來源或地點的預設值，所以和那個數字比較
    const origin = rawItem.origin ? doc.days.flatMap((d) => d.items).find((x) => x.id === rawItem.origin) : undefined;
    const shownCat = categoryOf(rawItem, origin, place);
    const shownPri = priorityOf(rawItem, origin, place);
    const shownWait = isFlight || rawItem.kind ? 0 : waitOf([rawItem, origin], place);
    const shownLead = isFlight ? beforeMinutes(rawItem, origin, place) : 0;
    const nextWait = isFlight || rawItem.kind ? 0 : (res.queue ?? 0);
    // 入住和退房沒有等候或提前抵達時間
    if (rawItem.kind) {
        delete patch.queue;
        delete patch.leadTime;
    }
    const oldBaseAddr = base ? infoAddressOf(base.info) : oldAddr;
    const nameTouched = !base || res.name.trim() !== base.name.trim();
    const addrChanged = base ? newAddr !== oldBaseAddr : newAddr !== oldAddr;
    const locationChanged = !!res.place || (nameTouched && res.name.trim() !== resolvedPlaceName) || addrChanged || res.dayIndex !== di;
    const queueFieldUntouched = !!(base && !isFlight && !rawItem.kind && eq(res.queue, base.queue) && !res.place);
    const timeChanged =
        (!untouched.has("start") && (patch.start ?? undefined) !== rawItem.start) ||
        (!untouched.has("end") && (patch.end ?? undefined) !== rawItem.end) ||
        (!untouched.has("duration") && (patch.duration ?? undefined) !== rawItem.duration) ||
        (!isFlight && !rawItem.kind && !queueFieldUntouched && nextWait !== shownWait) ||
        (isFlight && !untouched.has("leadTime") && (patch.leadTime ?? 0) !== shownLead) ||
        ("delay" in patch && !untouched.has("delay") && (patch.delay ?? undefined) !== rawItem.delay) ||
        (!untouched.has("clear") && JSON.stringify(patch.clear ?? undefined) !== JSON.stringify(rawItem.clear ?? undefined));
    const pairsToClear: [string, string][] = [];
    const curNameAfter = res.place?.name || res.name.trim() || oldCurName;

    store.transact(`修改「${res.name.trim() || resolvedPlaceName || id}」`, () => {
        if (res.place) {
            const pid = upsertResolvedPlace(store, res.place);
            patch.place = pid;
            patch.title = res.name.trim() === res.place.name ? null : res.name.trim();
            if (rawItem.place !== pid) {
                if (!rawItem.travel?.pinned) patch.travel = null;
            }
        } else if (rawItem.place && newAddr && newAddr !== oldAddr && (!base || addrChanged)) {
            if (!place?.address?.trim() || place.address.trim() === oldAddr) {
                const placesArr = list(rootMap(store.doc), "places");
                const pIdx = indexIn(placesArr, rawItem.place);
                if (pIdx >= 0) patchYMap(placesArr.get(pIdx), { address: newAddr });
            }
        }
        let queueUntouched = false;
        if (!isFlight && !rawItem.kind) {
            const targetPlaceId = typeof patch.place === "string" ? patch.place : (patch.place === null ? undefined : rawItem.place);
            const targetPlace = targetPlaceId ? readDoc(store.doc).places.find((p) => p.id === targetPlaceId) : undefined;
            const samePlace = !res.place || rawItem.place === targetPlaceId;
            queueUntouched = !!(base && eq(res.queue, base.queue) && samePlace);
            const fallbackCat = categoryOf(origin, targetPlace);
            const fallbackPri = priorityOf(origin, targetPlace);
            const catFlag = resolveNoTagFlag({
                chosen: patch.category as SchemaPlace["category"] | null | undefined,
                fallback: fallbackCat,
                samePlace,
                shown: shownCat,
                incomingPlaceHasTag: !!res.place?.category,
            });
            const priFlag = resolveNoTagFlag({
                chosen: patch.priority as SchemaPlace["priority"] | null | undefined,
                fallback: fallbackPri,
                samePlace,
                shown: shownPri,
                incomingPlaceHasTag: false,
            });
            patch.noCategory = catFlag.noFlag;
            patch.noPriority = priFlag.noFlag;
            if (queueUntouched) {
                delete patch.queue;
                delete patch.leadTime;
            } else if (samePlace && nextWait === shownWait) {
                // D7：未更動等候時間時不重寫舊欄位
                delete patch.queue;
                delete patch.leadTime;
            } else if (!samePlace && res.queue === undefined && shownWait === 0) {
                // 換到新地點且原本沒有等候時間（不是使用者清空的），不存 0，才會沿用新地點的預設 queue
                patch.queue = null;
                patch.leadTime = null;
            }
        }
        for (const k of untouched) delete patch[k];
        if (base && !isFlight && !rawItem.kind) {
            if (eq(res.category, base.category) && !res.place) {
                delete patch.category;
                delete patch.noCategory;
            }
            if (eq(res.priority, base.priority) && !res.place) {
                delete patch.priority;
                delete patch.noPriority;
            }
            if (queueUntouched) {
                delete patch.queue;
                delete patch.leadTime;
            }
        }
        const daysArr = list(rootMap(store.doc), "days");
        const srcDayMap = daysArr.get(di);
        const srcArr = srcDayMap ? list(srcDayMap, "items") : undefined;
        if (!srcDayMap || !srcArr) return;
        const idx = indexIn(srcArr, id);
        if (idx < 0) return;
        if (!isFlight && !rawItem.kind && !queueUntouched && ("queue" in patch || "leadTime" in patch)) {
            // 修改來源的等候時間前，先把只填了其中一個欄位的舊複製項目固定成合併後的數字
            const curDoc = readDoc(store.doc);
            const curPlaces = new Map(curDoc.places.map((p) => [p.id, p]));
            curDoc.days.forEach((d, cdi) => {
                const cDayMap = daysArr.get(cdi);
                const cArr = cDayMap ? list(cDayMap, "items") : undefined;
                if (!cArr) return;
                for (const c of d.items) {
                    if (c.origin === id && !c.flight && !c.kind && (c.queue === undefined) !== (c.leadTime === undefined)) {
                        const cIdx = indexIn(cArr, c.id);
                        if (cIdx >= 0) {
                            const cPlace = c.place ? curPlaces.get(c.place) : undefined;
                            patchYMap(cArr.get(cIdx), waitPatch(waitOf([c, rawItem], cPlace)));
                        }
                    }
                }
            });
        }
        const m = srcArr.get(idx);
        writeFold(store.doc, m);
        patchYMap(m, patch);

        if (res.dayIndex !== di) {
            const dstDayMap = daysArr.get(res.dayIndex);
            const dstArr = dstDayMap ? list(dstDayMap, "items") : undefined;
            if (!dstDayMap || !dstArr) return;
            const data = m.toJSON();
            srcArr.delete(idx, 1);
            if (idx < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx));
            else resetUnpinnedBackTravel(srcDayMap);

            const at = insertIndexBeforeDepart(res.dayIndex, isDep);
            const newPos = Math.max(0, Math.min(at, dstArr.length));
            dstArr.insert(newPos, [mapFrom(data)]);
            resetUnpinnedItemTravel(dstArr.get(newPos));
            if (newPos + 1 < dstArr.length) resetUnpinnedItemTravel(dstArr.get(newPos + 1));
            else resetUnpinnedBackTravel(dstDayMap);

            const afterDoc = readDoc(store.doc);
            const afterPlaces = new Map(afterDoc.places.map((p) => [p.id, p]));
            const dstDay = afterDoc.days[res.dayIndex];
            const dstStart = (dstDay?.startPlace ? afterPlaces.get(dstDay.startPlace)?.name : undefined) ?? dstDay?.startName ?? "";
            const dstBack = (dstDay?.back?.place ? afterPlaces.get(dstDay.back.place)?.name : undefined) ?? dstDay?.back?.name ?? "";
            const newPrev = newPos > 0 ? placeNameOfRawItem(dstDay?.items[newPos - 1], afterPlaces) : dstStart;
            const newNext = dstDay && newPos + 1 < dstDay.items.length ? placeNameOfRawItem(dstDay.items[newPos + 1], afterPlaces) : dstBack;
            pairsToClear.push([oldPrevName, oldCurName], [oldCurName, oldNextName], [oldPrevName, oldNextName], [newPrev, curNameAfter], [curNameAfter, newNext]);
        } else if (locationChanged) {
            resetUnpinnedItemTravel(srcArr.get(idx));
            if (idx + 1 < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx + 1));
            else resetUnpinnedBackTravel(srcDayMap);
            pairsToClear.push([oldPrevName, oldCurName], [oldCurName, oldNextName], [oldPrevName, curNameAfter], [curNameAfter, oldNextName]);
        } else if (session.routesApiAvailable && timeChanged) {
            resetUnpinnedItemTravel(srcArr.get(idx), { onlyUnavailable: true });
            if (idx + 1 < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx + 1), { onlyTransitOrUnavailable: true });
            else resetUnpinnedBackTravel(srcDayMap, { onlyTransitOrUnavailable: true });
            pairsToClear.push([oldPrevName, oldCurName], [oldCurName, oldNextName]);
        } else {
            resetUnpinnedItemTravel(srcArr.get(idx), { onlyUnavailable: true });
            if (idx + 1 < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx + 1), { onlyUnavailable: true });
            else resetUnpinnedBackTravel(srcDayMap, { onlyUnavailable: true });
        }
    });
    for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
    syncTravels(di);
    if (res.dayIndex !== di) syncTravels(res.dayIndex);
    return id;
}

/** 行程底下的子行程或備案 */
export type PartKind = "sub" | "backup";
export const PART_NAME = { sub: "子行程", backup: "備案" };

const partsOf = (di: number, id: string) => {
    const it = shownDays()[di]?.items.find((x) => x.id === id);
    return it ? detailToDraftParts(it.detail) : null;
};

/** 子行程或備案的表單；index 是第幾個，null 是新增 */
export function draftForPart(di: number, id: string, kind: PartKind, index: number | null): ItemEditorDraft | null {
    const parts = partsOf(di, id);
    if (!parts) return null;
    if (kind === "sub") return index === null ? subToDraft(null) : parts.subs[index] ? subToDraft(parts.subs[index]) : null;
    return index === null ? backupToDraft(null) : parts.backups[index] ? backupToDraft(parts.backups[index]) : null;
}

/** 新增、修改或刪除（res 是 null）一個子行程或備案，行程的其他內容不動 */
export function updatePart(di: number, id: string, kind: PartKind, index: number | null, res: ItemEditorResult | null): void {
    const ref = docRef();
    const parts = partsOf(di, id);
    const raw = ref?.doc.days[di]?.items.find((x) => x.id === id);
    if (!ref || !raw || !parts || (index === null && !res)) return;
    const { store, doc } = ref;
    const old = partRowsOf(doc, raw);
    // index 是 null 時接在最後面
    const put = <T extends { name: string }>(rows: T[], next: T | null): { rows: T[]; name: string } | null => {
        if (index !== null && !rows[index]) return null;
        const at = index ?? rows.length;
        return { rows: [...rows.slice(0, at), ...(next ? [next] : []), ...rows.slice(at + 1)], name: next?.name || rows[at]?.name || "" };
    };
    let patch: Record<string, unknown>;
    let name: string;
    if (kind === "sub") {
        const out = put(parts.subs, res && resultToSubDraft(res));
        if (!out) return;
        patch = { subs: editorPartsToSchema({ subs: out.rows }, old).subs };
        name = out.name;
    } else {
        const out = put(parts.backups, res && resultToBackupDraft(res));
        if (!out) return;
        patch = { backups: editorPartsToSchema({ backups: out.rows }, old).backups };
        name = out.name;
    }
    store.transact(`${!res ? "刪除" : index === null ? "新增" : "修改"}${PART_NAME[kind]}「${name}」`, () => {
        const arr = dayItemsArr(store, di);
        const idx = arr ? indexIn(arr, id) : -1;
        if (arr && idx >= 0) {
            writeFold(store.doc, arr.get(idx));
            patchYMap(arr.get(idx), patch);
        }
    });
}

/** 延誤彈窗要顯示的內容：名稱、原定的時間和目前延誤幾分鐘 */
export function delayDraft(di: number, id: string): { name: string; time: string; minutes: number; flight: boolean } | null {
    const it = shownDays()[di]?.items.find((x) => x.id === id);
    const raw = docRef()?.doc.days[di]?.items.find((x) => x.id === id);
    return it && raw ? { name: it.name, time: it.timeLoading ? "" : it.time, minutes: raw.delay ?? 0, flight: !!raw.flight } : null;
}

/** 只修改延誤的分鐘數（0 是沒有延誤）；下一段交通的出發時間改變，需要時重新查詢 */
export function setDelay(di: number, id: string, minutes: number): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const day = doc.days[di];
    const at = day?.items.findIndex((x) => x.id === id) ?? -1;
    if (!day || at < 0) return;
    const next = Math.max(0, Math.round(minutes));
    if (next === (day.items[at].delay ?? 0)) return;
    const placesById = new Map(doc.places.map((p) => [p.id, p]));
    const name = placeNameOfRawItem(day.items[at], placesById);
    const backName = (day.back?.place ? placesById.get(day.back.place)?.name : undefined) ?? day.back?.name ?? "";
    const nextName = at + 1 < day.items.length ? placeNameOfRawItem(day.items[at + 1], placesById) : backName;
    const requery = session.routesApiAvailable;
    store.transact(next ? `「${name}」延誤 ${next} 分` : `清除「${name}」的延誤`, () => {
        const dayMap = list(rootMap(store.doc), "days").get(di);
        const arr = dayItemsArr(store, di);
        const idx = arr ? indexIn(arr, id) : -1;
        if (!dayMap || !arr || idx < 0) return;
        patchYMap(arr.get(idx), { delay: next || null });
        if (!requery) return;
        if (idx + 1 < arr.length) resetUnpinnedItemTravel(arr.get(idx + 1), { onlyTransitOrUnavailable: true });
        else resetUnpinnedBackTravel(dayMap, { onlyTransitOrUnavailable: true });
    });
    if (requery) clearEdgeCache(name, nextName);
    syncTravels(di);
}

export function createItem(res: ItemEditorResult): string {
    const ref = docRef();
    const di = res.dayIndex;
    const id = nextId("new");
    if (!ref) return id;
    const { store } = ref;
    const effStart = autoStartOf(di);
    const patch = stripNulls(itemResultToDocPatch(null, "", res, effStart));
    const at = insertIndexForCreate(di, res.flight);
    const pairsToClear: [string, string][] = [];

    store.transact(`${res.flight ? "新增班機" : "新增行程"}「${res.name.trim()}」`, () => {
        if (res.place) {
            const pid = upsertResolvedPlace(store, res.place, res.flight ? { category: "transport" } : undefined);
            patch.place = pid;
            if (res.name.trim() === res.place.name) delete patch.title;
            if (!res.flight && !patch.category && res.place.category) {
                const targetPlace = readDoc(store.doc).places.find((p) => p.id === pid);
                if (targetPlace?.category) patch.noCategory = true;
            }
        }
        const dayMap = list(rootMap(store.doc), "days").get(di);
        const itemsArr = dayMap ? list(dayMap, "items") : undefined;
        if (!dayMap || !itemsArr) return;
        const pos = Math.max(0, Math.min(at, itemsArr.length));
        itemsArr.insert(pos, [mapFrom({ ...patch, id })]);
        if (pos + 1 < itemsArr.length) resetUnpinnedItemTravel(itemsArr.get(pos + 1));
        else resetUnpinnedBackTravel(dayMap);

        const afterDoc = readDoc(store.doc);
        const afterPlaces = new Map(afterDoc.places.map((p) => [p.id, p]));
        const curDay = afterDoc.days[di];
        const startName = (curDay?.startPlace ? afterPlaces.get(curDay.startPlace)?.name : undefined) ?? curDay?.startName ?? "";
        const backName = (curDay?.back?.place ? afterPlaces.get(curDay.back.place)?.name : undefined) ?? curDay?.back?.name ?? "";
        const prevName = pos > 0 ? placeNameOfRawItem(curDay?.items[pos - 1], afterPlaces) : startName;
        const newName = placeNameOfRawItem(curDay?.items[pos], afterPlaces);
        const nextName = curDay && pos + 1 < curDay.items.length ? placeNameOfRawItem(curDay.items[pos + 1], afterPlaces) : backName;
        pairsToClear.push([prevName, newName], [newName, nextName]);
    });
    for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
    syncTravels(di);
    return id;
}

function upsertHotelPlace(
    store: TripStore,
    targetName: string,
    curPlaceId: string | undefined,
    placePatch: { info: unknown[]; tips: unknown[] },
    nextAddr?: string,
): string {
    const placesArr = list(rootMap(store.doc), "places");
    const doc = readDoc(store.doc);
    let placeId: string | undefined;
    const byName = doc.places.find((p) => p.name === targetName);
    if (byName) {
        placeId = byName.id;
    } else if (curPlaceId && doc.places.find((p) => p.id === curPlaceId)?.name === targetName) {
        placeId = curPlaceId;
    }
    const addrPatch = nextAddr !== undefined ? { address: nextAddr || null } : {};
    if (placeId) {
        const idx = indexIn(placesArr, placeId);
        if (idx >= 0) patchYMap(placesArr.get(idx), { ...placePatch, ...addrPatch });
        return placeId;
    }
    const newPid = nextId("p_hotel");
    placesArr.push([mapFrom({ id: newPid, name: targetName, category: "hotel", ...placePatch, ...(nextAddr ? { address: nextAddr } : {}) })]);
    return newPid;
}

export function updateHotel(di: number, kind: "hotel-am" | "hotel-pm", res: ItemEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const schemaDay = doc.days[di];
    const placesById = new Map(doc.places.map((p) => [p.id, p]));
    const cleanName = res.name.trim();
    const placePatch = hotelResultToPlacePatch(res);
    const newAddr = infoAddressOf(res.info) || res.place?.address?.trim() || "";
    const pairsToClear: [string, string][] = [];

    if (kind === "hotel-am" && vd.start) {
        const targetName = cleanName || vd.start.name;
        const oldHotelName = vd.start.name;
        const oldPlace = schemaDay?.startPlace ? placesById.get(schemaDay.startPlace) : doc.places.find((p) => p.name === oldHotelName);
        const oldAddr = effectiveAddressOf(oldPlace?.info, oldPlace);
        const nextTime = res.start && parseTimeMin(res.start) !== null ? res.start : vd.start.time;
        const locationChanged = !!res.place || targetName !== oldHotelName || newAddr !== oldAddr;
        const timeChanged = nextTime !== vd.start.time;
        const firstName = schemaDay?.items.length ? placeNameOfRawItem(schemaDay.items[0], placesById) : "";
        store.transact(`修改出發飯店「${targetName}」`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const pid = res.place
                ? upsertResolvedPlace(store, res.place, placePatch)
                : upsertHotelPlace(store, targetName, schemaDay?.startPlace, placePatch, newAddr !== oldAddr ? newAddr : undefined);
            dayMap.set("startTime", nextTime);
            dayMap.set("startPlace", pid);
            const placeName = res.place?.name || readDoc(store.doc).places.find((p) => p.id === pid)?.name;
            if (targetName !== placeName) dayMap.set("startName", targetName);
            else dayMap.delete("startName");
            if (firstName && (locationChanged || (session.routesApiAvailable && timeChanged))) {
                const itemsArr = list(dayMap, "items");
                resetUnpinnedItemTravel(itemsArr.get(0), locationChanged ? undefined : { onlyTransitOrUnavailable: true });
                pairsToClear.push([oldHotelName, firstName], [targetName, firstName]);
            }
        });
        for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
        syncTravels(di);
    } else if (kind === "hotel-pm" && vd.back) {
        const targetName = cleanName || vd.back.name;
        const oldHotelName = vd.back.name;
        const oldPlace = schemaDay?.back?.place ? placesById.get(schemaDay.back.place) : doc.places.find((p) => p.name === oldHotelName);
        const oldAddr = effectiveAddressOf(oldPlace?.info, oldPlace);
        const locationChanged = !!res.place || targetName !== oldHotelName || newAddr !== oldAddr;
        const lastName = schemaDay?.items.length ? placeNameOfRawItem(schemaDay.items[schemaDay.items.length - 1], placesById) : "";
        store.transact(`修改回程飯店「${targetName}」`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (schemaDay?.back ?? {}) as Record<string, unknown>;
            const pid = res.place
                ? upsertResolvedPlace(store, res.place, placePatch)
                : upsertHotelPlace(store, targetName, curBack.place as string | undefined, placePatch, newAddr !== oldAddr ? newAddr : undefined);
            dayMap.set("back", { ...curBack, place: pid, name: targetName });
            if (lastName && locationChanged) {
                resetUnpinnedBackTravel(dayMap);
                pairsToClear.push([lastName, oldHotelName], [lastName, targetName]);
            }
        });
        for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
        syncTravels(di);
    }
}
