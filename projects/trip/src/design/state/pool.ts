// 景點池：排入行程、放回景點池、新增和修改景點。每次操作都是單一 LOCAL_ORIGIN transaction，復原一次就會完整還原。
import { readDoc } from "../../lib/ops";
import { writeFold } from "../../lib/clear";
import { categoryOf, priorityOf, resolveNoTagFlag } from "../../lib/tagOf";
import { waitOf } from "../../lib/wait";
import { indexIn, list, mapFrom, patchYMap, rootMap } from "../../lib/ydoc";
import type { Place as SchemaPlace, PoolEntry as SchemaPoolEntry } from "../../lib/schema";
import { catTag, priorityTag, remindTag, tipTag } from "../tags";
import { infoIconOf, poolRows, type Row, type Sel } from "../timeline";
import {
    type ItemEditorDraft,
    type ItemEditorResult,
    type NoteDraft,
    poolEmptyDraft,
    poolEntryToDraft,
} from "../itemPatch";
import {
    CAT_TO_ZH,
    editorPartsToSchema,
    itemToPoolEntryData,
    mergeItemIntoPoolEntry,
    poolResultToSchema,
    PRI_TO_ZH,
    stripStayPrefix,
    ZH_TO_CAT,
    ZH_TO_PRI,
} from "../docAdapter";
import { dayItemsArr, docRef, nextId, nextUid } from "./base.svelte";
import { PART_NAME, type PartKind } from "./items";
import { clearEdgeCache, resetUnpinnedBackTravel, resetUnpinnedItemTravel, syncTravels } from "./travelSync.svelte";
import { shownDays } from "./view.svelte";
import { effectiveAddressOf, infoAddressOf, partRowsOf, placeNameOfRawItem, upsertResolvedPlace } from "./places";

export function buildPoolToDayItem(entry: SchemaPoolEntry, newId: string, places: SchemaPlace[]): Record<string, unknown> {
    const item: Record<string, unknown> = { id: newId };
    if (entry.place) {
        item.place = entry.place;
        // 自己取的名稱；和地點相同時不另外存
        if (entry.name && entry.name !== places.find((p) => p.id === entry.place)?.name) item.title = entry.name;
    } else item.title = entry.name || "景點";
    if (entry.category) item.category = entry.category;
    else if (entry.noCategory) item.noCategory = true;
    if (entry.priority) item.priority = entry.priority;
    else if (entry.noPriority) item.noPriority = true;
    if (entry.duration !== undefined) item.duration = entry.duration;
    if (entry.queue !== undefined) item.queue = entry.queue;
    if (entry.leadTime !== undefined) item.leadTime = entry.leadTime;
    if (entry.info) item.info = entry.info;
    if (entry.tips) item.tips = entry.tips;
    if (entry.notes) item.notes = entry.notes;
    return item;
}

/** 原子操作：從景點池移除並排入指定天數的指定位置，確保單次復原即同時回復兩側。 */
export function movePoolToDay(di: number, poolId: string, to: number, newItemId = nextId("add")): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const poolIdx = doc.pool.findIndex((x) => x.id === poolId);
    const entry = poolIdx >= 0 ? doc.pool[poolIdx] : undefined;
    if (!entry) return undefined;
    const placeName = entry.name ?? (entry.place ? doc.places.find((p) => p.id === entry.place)?.name : undefined) ?? poolId;
    const newItem = buildPoolToDayItem(entry, newItemId, doc.places);

    store.transact(`將「${placeName}」排入第 ${di + 1} 天`, () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const curIdx = indexIn(poolArr, entry.id);
        if (curIdx >= 0) poolArr.delete(curIdx, 1);
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) {
            const pos = Math.max(0, Math.min(to, itemsArr.length));
            itemsArr.insert(pos, [mapFrom(newItem)]);
        }
    });
    syncTravels(di);
    return newItemId;
}

/** 從景點池移除並接在行程的子行程或備案最後面，復原一次兩邊都回來。回傳它是第幾個；行程或景點不在時不動作，沒有回傳 */
export function movePoolToPart(di: number, itemId: string, kind: PartKind, poolId: string): number | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const entry = doc.pool.find((x) => x.id === poolId);
    const item = doc.days[di]?.items.find((x) => x.id === itemId);
    if (!entry || !item) return undefined;
    // 景點池的一筆可能只有地點，內容要從地點補齊
    const place = doc.places.find((p) => p.id === entry.place);
    const name = entry.name ?? place?.name ?? "景點";
    const category = categoryOf(entry, place);
    const duration = entry.duration ?? place?.duration;
    const row = {
        id: nextId(kind),
        name,
        ...(place ? { place: place.id } : {}),
        ...(category ? { category } : {}),
        ...(duration ? { duration } : {}),
        ...(entry.notes ? { note: entry.notes } : {}),
    };
    const key = kind === "sub" ? "subs" : "backups";
    const rows = partRowsOf(doc, item)[key] ?? [];
    const itemName = placeNameOfRawItem(item, new Map(doc.places.map((p) => [p.id, p])));
    store.transact(`將「${name}」加入「${itemName}」的${PART_NAME[kind]}`, () => {
        const itemsArr = dayItemsArr(store, di);
        const at = itemsArr ? indexIn(itemsArr, itemId) : -1;
        if (!itemsArr || at < 0) return;
        const poolArr = list(rootMap(store.doc), "pool");
        const from = indexIn(poolArr, poolId);
        if (from >= 0) poolArr.delete(from, 1);
        writeFold(store.doc, itemsArr.get(at));
        patchYMap(itemsArr.get(at), { [key]: [...rows, row] });
    });
    return rows.length;
}

export function addPlace(di: number, placeId: string, to: number, newItemId = nextId("add")): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const entry = doc.pool.find((x) => x.id === placeId) ?? doc.pool.find((x) => x.name === placeId);
    if (!entry) return undefined;
    const placeName = entry.name ?? (entry.place ? doc.places.find((p) => p.id === entry.place)?.name : undefined) ?? placeId;
    const newItem = buildPoolToDayItem(entry, newItemId, doc.places);
    store.transact(`加入「${placeName}」至第 ${di + 1} 天`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) {
            const pos = Math.max(0, Math.min(to, itemsArr.length));
            itemsArr.insert(pos, [mapFrom(newItem)]);
        }
    });
    syncTravels(di);
    return newItemId;
}

export function removePlace(id: string): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    if (!doc.pool.some((x) => x.id === id)) return;
    store.transact(`從景點池刪除「${id}」`, () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const idx = indexIn(poolArr, id);
        if (idx >= 0) poolArr.delete(idx, 1);
    });
}

export function movePlace(id: string, to: number): void {
    const ref = docRef();
    if (!ref) return;
    const { store } = ref;
    store.transact("調整景點池順序", () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const curIdx = indexIn(poolArr, id);
        if (curIdx < 0) return;
        const data = poolArr.get(curIdx).toJSON();
        poolArr.delete(curIdx, 1);
        const pos = Math.max(0, Math.min(to, poolArr.length));
        poolArr.insert(pos, [mapFrom(data)]);
    });
}

export function duplicatePlace(id: string): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const idx = doc.pool.findIndex((x) => x.id === id);
    if (idx < 0) return undefined;
    const copyId = "pool-" + nextUid();
    store.transact(`複製景點「${id}」`, () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const at = indexIn(poolArr, id);
        if (at < 0) return;
        const data = { ...(poolArr.get(at).toJSON() as Record<string, unknown>), id: copyId };
        poolArr.insert(at + 1, [mapFrom(data)]);
    });
    return copyId;
}

export function toPool(di: number, id: string, at: number): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const rawItem = doc.days[di]?.items.find((x) => x.id === id);
    if (!rawItem) return undefined;

    const placeById = new Map(doc.places.map((p) => [p.id, p]));
    const resolvedName = stripStayPrefix(rawItem.title || (rawItem.place ? placeById.get(rawItem.place)?.name : "") || id);
    const existingIds = new Set(doc.pool.map((x) => x.id));
    // 兩邊都有地點時，同一個地點才算同一筆（名稱也相同的優先）；有一邊沒有地點時比較名稱
    const sameName = (e: SchemaPoolEntry) => (e.name ?? (e.place ? placeById.get(e.place)?.name : "")) === resolvedName;
    const matches = doc.pool.filter((e) => (rawItem.place && e.place ? rawItem.place === e.place : sameName(e)));
    const existing = matches.find(sameName) ?? matches[0];

    const targetPoolId =
        existing
            ? existing.id
            : !existingIds.has(resolvedName)
              ? resolvedName
              : nextId("pool");

    store.transact(`將「${resolvedName}」放回景點池`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) {
            const idx = indexIn(itemsArr, id);
            if (idx >= 0) itemsArr.delete(idx, 1);
        }
        const poolArr = list(rootMap(store.doc), "pool");
        if (existing) {
            const curIdx = indexIn(poolArr, targetPoolId);
            if (curIdx >= 0) {
                const data = mergeItemIntoPoolEntry(existing, rawItem, placeById);
                poolArr.delete(curIdx, 1);
                const adjAt = curIdx < at ? at - 1 : at;
                const pos = Math.max(0, Math.min(adjAt, poolArr.length));
                poolArr.insert(pos, [mapFrom(data)]);
            }
        } else {
            const entryData = itemToPoolEntryData(rawItem, placeById);
            const pos = Math.max(0, Math.min(at, poolArr.length));
            poolArr.insert(pos, [mapFrom({ ...entryData, id: targetPoolId })]);
        }
    });
    syncTravels(di);
    return targetPoolId;
}

export function poolRowOf(di: number, id: string): Row | null {
    const it = shownDays()[di]?.items.find((x) => x.id === id);
    if (!it) return null;
    const det = it.detail;
    const [cat = "", pri = ""] = (det?.cat ?? it.cat ?? "").split("・");
    return poolRows([[it.name, cat, pri, it.stayMin ?? 0, it.queueMin ?? 0]])[0];
}

export function draftForPoolCreate(): ItemEditorDraft {
    return poolEmptyDraft();
}

export function draftForPoolEdit(poolId: string): ItemEditorDraft | null {
    const ref = docRef();
    if (!ref) return null;
    const { doc } = ref;
    const entry = doc.pool.find((x) => x.id === poolId);
    if (!entry) return null;
    const place = entry.place ? doc.places.find((p) => p.id === entry.place) : undefined;
    const name = entry.name ?? place?.name ?? "";
    const cat = categoryOf(entry, place);
    const pri = priorityOf(entry, place);
    const rawInfo = entry.info ?? place?.info ?? [];
    const rawTips = entry.tips ?? place?.tips ?? [];
    const notes: NoteDraft[] = rawTips.map((t) => ({
        kind: t.kind === "reminder" ? "remind" : t.kind,
        text: t.text,
    }));
    return poolEntryToDraft({
        name,
        duration: entry.duration ?? place?.duration,
        queue: waitOf([entry], place) || undefined,
        category: cat ? CAT_TO_ZH[cat] : "",
        priority: pri ? PRI_TO_ZH[pri] : "",
        info: rawInfo.map((f) => ({ k: f.k, v: f.v })),
        notes,
    });
}

export function createPoolPlace(res: ItemEditorResult): string {
    const ref = docRef();
    const id = "pool-" + nextUid();
    if (!ref) return id;
    const { store } = ref;
    const cleanName = res.name.trim();
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    const category = ZH_TO_CAT[res.category.trim()];
    const priority = ZH_TO_PRI[res.priority.trim()];

    store.transact(`新增景點「${cleanName || "新地點"}」`, () => {
        let pid: string | undefined;
        if (res.place) {
            pid = upsertResolvedPlace(store, res.place, {
                ...(parts.info?.length ? { info: parts.info } : {}),
                ...(parts.tips?.length ? { tips: parts.tips } : {}),
                ...(category ? { category } : {}),
                ...(priority ? { priority } : {}),
                ...(res.duration !== undefined && res.duration > 0 ? { duration: Math.round(res.duration) } : {}),
                ...(res.queue !== undefined && res.queue > 0 ? { queue: Math.round(res.queue) } : {}),
            });
        }
        const entry: Record<string, unknown> = poolResultToSchema(res, pid);
        if (pid && !entry.category && res.place?.category) {
            const targetPlace = readDoc(store.doc).places.find((p) => p.id === pid);
            if (targetPlace?.category) entry.noCategory = true;
        }
        const poolArr = list(rootMap(store.doc), "pool");
        poolArr.insert(0, [mapFrom({ ...entry, id })]);
    });
    return id;
}

/** 景點池地點的詳情（檢視），內容和編輯表單相同。place 是對應的地點，用來畫地圖 */
export function poolDetail(poolId: string): { sel: Sel; place?: SchemaPlace } | null {
    const d = draftForPoolEdit(poolId);
    const doc = docRef()?.doc;
    if (!d || !doc) return null;
    const placeId = doc.pool.find((x) => x.id === poolId)?.place;
    return {
        sel: {
            name: d.name,
            start: "",
            end: "",
            fixed: false,
            tags: [
                ...(catTag[d.category] ? [{ label: d.category, bg: catTag[d.category] }] : []),
                ...(priorityTag[d.priority] ? [{ label: d.priority, bg: priorityTag[d.priority] }] : []),
            ],
            ...(d.duration ? { stayMin: Number(d.duration) } : {}),
            ...(d.queue ? { queueMin: Number(d.queue) } : {}),
            places: false,
            subs: [],
            backups: [],
            info: d.info.map(({ k, v }) => ({ k, v, icon: infoIconOf(k) })),
            notes: d.notes.map(({ kind, text }) => {
                const [label, bg] = kind === "remind" ? ["提醒", remindTag] : tipTag[kind];
                return { kind: label, bg, text };
            }),
        },
        place: doc.places.find((p) => p.id === placeId),
    };
}

export function updatePoolPlace(poolId: string, res: ItemEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const existing = doc.pool.find((x) => x.id === poolId);
    if (!existing) return;
    const cleanName = res.name.trim();
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    const linkedPlace = existing.place ? doc.places.find((p) => p.id === existing.place) : undefined;
    const shownCat = categoryOf(existing, linkedPlace);
    const shownPri = priorityOf(existing, linkedPlace);
    const oldAddr = effectiveAddressOf(existing.info, linkedPlace);
    const newAddr = infoAddressOf(parts.info) || res.place?.address?.trim() || "";
    const addrChanged = newAddr !== oldAddr || !!res.place;
    const touchedDays = new Set<number>();
    const pairsToClear: [string, string][] = [];

    store.transact(`修改景點「${cleanName || linkedPlace?.name || poolId}」`, () => {
        let pid: string | undefined;
        if (res.place) {
            pid = upsertResolvedPlace(store, res.place, {
                info: parts.info ?? [],
                tips: parts.tips ?? [],
            });
        } else if (existing.place && (!linkedPlace || cleanName === (existing.name ?? linkedPlace.name) || cleanName === linkedPlace.name)) {
            pid = existing.place;
            if (addrChanged && newAddr) {
                const placesArr = list(rootMap(store.doc), "places");
                const pIdx = indexIn(placesArr, pid);
                if (pIdx >= 0) patchYMap(placesArr.get(pIdx), { address: newAddr });
            }
        }
        const built = poolResultToSchema(res, pid);
        // 有對應的地點時，把原本的數字或內容清空要存成 0 或空的清單，否則會變回地點的預設值。本來就沒有的不存，才會用（新）地點的預設值
        const targetPlace = pid ? readDoc(store.doc).places.find((p) => p.id === pid) : undefined;
        const samePlace = !!pid && pid === existing.place;
        const catFlag = resolveNoTagFlag({
            chosen: built.category,
            fallback: targetPlace?.category,
            samePlace,
            shown: shownCat,
            incomingPlaceHasTag: !!res.place?.category,
        });
        const priFlag = resolveNoTagFlag({
            chosen: built.priority,
            fallback: targetPlace?.priority,
            samePlace,
            shown: shownPri,
            incomingPlaceHasTag: false,
        });
        const cleared = (shown: number | undefined) => (pid && (samePlace ? shown !== undefined : !!shown) ? 0 : null);
        const emptied = (shown: unknown[] | undefined) => (pid && shown ? [] : null);
        const shownWait = waitOf([existing], linkedPlace);
        const waitFields =
            built.queue !== undefined
                ? { queue: built.queue, leadTime: 0 }
                : pid && (samePlace ? shownWait > 0 || existing.queue !== undefined || existing.leadTime !== undefined : shownWait > 0)
                  ? { queue: 0, leadTime: 0 }
                  : { queue: null, leadTime: null };
        const patch: Record<string, unknown> = {
            place: pid ?? null,
            name: built.name && !(samePlace && built.name === linkedPlace?.name) ? built.name : null,
            category: catFlag.value,
            priority: priFlag.value,
            noCategory: catFlag.noFlag,
            noPriority: priFlag.noFlag,
            duration: built.duration ?? cleared(existing.duration ?? linkedPlace?.duration),
            ...waitFields,
            info: built.info ?? emptied(existing.info ?? linkedPlace?.info),
            tips: built.tips ?? emptied(existing.tips ?? linkedPlace?.tips),
        };
        const poolArr = list(rootMap(store.doc), "pool");
        const idx = indexIn(poolArr, poolId);
        if (idx >= 0) patchYMap(poolArr.get(idx), patch);

        if (pid && addrChanged) {
            const latestDoc = readDoc(store.doc);
            const placesById = new Map(latestDoc.places.map((p) => [p.id, p]));
            const daysArr = list(rootMap(store.doc), "days");
            for (let di = 0; di < latestDoc.days.length; di++) {
                const d = latestDoc.days[di];
                const dayMap = daysArr.get(di);
                if (!dayMap) continue;
                const itemsArr = list(dayMap, "items");
                const startName = (d.startPlace ? placesById.get(d.startPlace)?.name : undefined) ?? d.startName ?? "";
                const backName = (d.back?.place ? placesById.get(d.back.place)?.name : undefined) ?? d.back?.name ?? "";

                if (d.startPlace === pid && d.items.length > 0) {
                    const firstName = placeNameOfRawItem(d.items[0], placesById);
                    pairsToClear.push([startName, firstName]);
                    resetUnpinnedItemTravel(itemsArr.get(0));
                    touchedDays.add(di);
                }
                if (d.back?.place === pid && d.items.length > 0) {
                    const lastName = placeNameOfRawItem(d.items[d.items.length - 1], placesById);
                    pairsToClear.push([lastName, backName]);
                    resetUnpinnedBackTravel(dayMap);
                    touchedDays.add(di);
                }
                for (let i = 0; i < d.items.length; i++) {
                    if (d.items[i].place !== pid) continue;
                    const curName = placeNameOfRawItem(d.items[i], placesById);
                    const prevName = i > 0 ? placeNameOfRawItem(d.items[i - 1], placesById) : startName;
                    const nextName = i + 1 < d.items.length ? placeNameOfRawItem(d.items[i + 1], placesById) : backName;
                    if (prevName && curName) pairsToClear.push([prevName, curName]);
                    if (curName && nextName) pairsToClear.push([curName, nextName]);
                    resetUnpinnedItemTravel(itemsArr.get(i));
                    if (i + 1 < d.items.length) resetUnpinnedItemTravel(itemsArr.get(i + 1));
                    else if (d.back) resetUnpinnedBackTravel(dayMap);
                    touchedDays.add(di);
                }
            }
        }
    });
    for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
    for (const di of touchedDays) syncTravels(di);
}
