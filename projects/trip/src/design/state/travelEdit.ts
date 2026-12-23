// 交通的詳細資訊和編輯：草稿、手動設定、改成自動計算、恢復自動計算。
import type { DirectionsPoint } from "../../lib/mapsApi";
import { indexIn, list, rootMap } from "../../lib/ydoc";
import type { Item as SchemaItem, Place as SchemaPlace, Travel as SchemaTravel } from "../../lib/schema";
import type { Day } from "../sample";
import { durText } from "../timeline";
import { modeTravelKey } from "../travel";
import {
    buildTravelDetail,
    TRAVEL_MODES,
    type TravelDetailData,
    type TravelEditorDraft,
    type TravelEditorResult,
    type TravelMode,
    travelToDraft,
} from "../travelPatch";
import { docToDesignView, travelResultToDocTravel, ZH_TO_TRAVEL_MODE } from "../docAdapter";
import { dayItemsArr, docRef, session } from "./base.svelte";
import { clearEdgeCache, syncTravels, travelCache, travelPending } from "./travelSync.svelte";
import { shownDays } from "./view.svelte";
import { endOfViewItem } from "./items";

export function travelHint(key: string, recalc: boolean): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const [dayN, id] = key.split(":");
    const di = Number(dayN.replace(/^D/, "")) - 1;
    if (!Number.isInteger(di) || di < 0 || !doc.days[di] || !id) return;

    if (recalc) {
        resetTravel(di, id);
        return;
    }

    store.transact("保留手動設定的交通時間", () => {
        const dayMap = list(rootMap(store.doc), "days").get(di);
        if (!dayMap) return;
        if (id === "hotel-pm") {
            const back = doc.days[di].back;
            if (back?.travel) dayMap.set("back", { ...back, travel: { ...back.travel, kept: key } });
            return;
        }
        const itemsArr = list(dayMap, "items");
        const idx = indexIn(itemsArr, id);
        if (idx >= 0) {
            const curTravel = itemsArr.get(idx).get("travel") as SchemaTravel | undefined;
            if (curTravel) itemsArr.get(idx).set("travel", { ...curTravel, kept: key });
        }
    });
}

function directionsPointOf(
    place: SchemaPlace | undefined,
    item: SchemaItem | undefined,
    fallbackName: string,
): DirectionsPoint | undefined {
    const name = place?.name?.trim() || fallbackName.trim() || undefined;
    const address =
        place?.address?.trim() ||
        place?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ||
        item?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ||
        undefined;
    const placeId = place?.googlePlaceId?.trim() || undefined;
    const hasCoords =
        place &&
        typeof place.lat === "number" &&
        Number.isFinite(place.lat) &&
        typeof place.lng === "number" &&
        Number.isFinite(place.lng);
    if (!name && !address && !placeId && !hasCoords) return undefined;
    return {
        ...(name ? { name } : {}),
        ...(address ? { address } : {}),
        ...(hasCoords ? { lat: place!.lat, lng: place!.lng } : {}),
        ...(placeId ? { placeId } : {}),
    };
}

export function draftForTravel(di: number, id: string): TravelEditorDraft | null {
    const ref = docRef();
    if (!ref) return null;
    const { doc } = ref;
    const viewDays = docToDesignView(doc, { travelCache, travelPending }).days;
    const d = viewDays[di];
    if (!d) return null;
    const schemaDay = doc.days[di];
    const placesById = new Map(doc.places.map((p) => [p.id, p]));

    if (id === "hotel-pm") {
        if (!d.back || !d.items.length) return null;
        const last = d.items[d.items.length - 1];
        const from = last.place || last.name.replace(/^(入住|退房) /, "");
        const to = d.back.name;
        const lastRaw = schemaDay?.items.find((x) => x.id === last.id);
        const originPlace =
            (lastRaw?.place ? placesById.get(lastRaw.place) : undefined) ??
            doc.places.find((p) => p.name === from);
        const destPlace =
            (schemaDay?.back?.place ? placesById.get(schemaDay.back.place) : undefined) ??
            doc.places.find((p) => p.name === to);
        const originPoint = directionsPointOf(originPlace, lastRaw, from);
        const destPoint = directionsPointOf(destPlace, undefined, to);
        const backTime = ((d.times.split("・")[1] || "").match(/^(\d{1,2}:\d{2}) 回飯店$/) || [])[1] || "";
        const lastEnd = endOfViewItem(last);
        const diff = d.back.min !== undefined ? d.back.min : backTime && lastEnd ? Math.max(0, calcEndDiff(lastEnd, backTime)) : 0;
        const curTravel = diff > 0 ? d.back.mode + " " + durText(diff) : "";
        const edge = from && to && from !== to ? `${from}→${to}` : "";
        const autoText = edge ? travelCache[edge] || "" : "";
        const pinned = !!d.back.travelPinned;
        const fallbackMode = (TRAVEL_MODES.includes(d.back.mode as TravelMode) ? d.back.mode : "大眾運輸") as TravelMode;
        const draft = travelToDraft(from, to, curTravel, pinned, autoText, d.back.travelMeta, fallbackMode);
        return {
            ...draft,
            ...(originPoint ? { originPoint } : {}),
            ...(destPoint ? { destPoint } : {}),
        };
    }

    const idx = d.items.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    const it = d.items[idx];
    const prev = idx > 0 ? d.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : d.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    const rawPrev = prev ? schemaDay?.items.find((x) => x.id === prev.id) : undefined;
    const rawIt = schemaDay?.items.find((x) => x.id === it.id);
    const originPlace =
        (rawPrev?.place ? placesById.get(rawPrev.place) : undefined) ??
        (!prev && schemaDay?.startPlace ? placesById.get(schemaDay.startPlace) : undefined) ??
        doc.places.find((p) => p.name === from);
    const destPlace =
        (rawIt?.place ? placesById.get(rawIt.place) : undefined) ??
        doc.places.find((p) => p.name === to);
    const originPoint = directionsPointOf(originPlace, rawPrev, from);
    const destPoint = directionsPointOf(destPlace, rawIt, to);
    const edge = from && to && from !== to ? `${from}→${to}` : "";
    const autoText = edge ? travelCache[edge] || "" : "";
    const draft = travelToDraft(from, to, it.travel, !!it.travelPinned, autoText, it.travelMeta);
    return {
        ...draft,
        ...(originPoint ? { originPoint } : {}),
        ...(destPoint ? { destPoint } : {}),
    };
}

function calcEndDiff(start: string, end: string): number {
    const [h1, m1] = start.split(":").map(Number);
    const [h2, m2] = end.split(":").map(Number);
    return h2 * 60 + m2 - (h1 * 60 + m1);
}

export function detailForTravel(di: number, id: string): TravelDetailData | null {
    const draft = draftForTravel(di, id);
    if (!draft) return null;
    const d = shownDays()[di];
    const legs = id === "hotel-pm" ? d?.back?.legs : d?.items.find((x) => x.id === id)?.legs;
    return buildTravelDetail(draft, legs);
}

function edgeEndpointsOf(vd: Day, id: string): { from: string; to: string } {
    if (id === "hotel-pm") {
        if (!vd.back || !vd.items.length) return { from: "", to: "" };
        const last = vd.items[vd.items.length - 1];
        const from = last.place || last.name.replace(/^(入住|退房) /, "");
        return { from, to: vd.back.name };
    }
    const idx = vd.items.findIndex((x) => x.id === id);
    if (idx === -1) return { from: "", to: "" };
    const it = vd.items[idx];
    const prev = idx > 0 ? vd.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : vd.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    return { from, to };
}

export function autoCalcTravel(di: number, id: string, mode: "transit" | "walk" | "drive"): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const { from, to } = edgeEndpointsOf(vd, id);
    clearEdgeCache(from, to, [mode]);
    const label = mode === "walk" ? "步行" : mode === "drive" ? "開車" : "大眾運輸";

    if (id === "hotel-pm" && vd.back) {
        store.transact(`依「${label}」自動計算第 ${di + 1} 天回飯店交通`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (doc.days[di]?.back ?? { name: vd.back!.name }) as Record<string, unknown>;
            dayMap.set("back", { ...curBack, name: curBack.name || vd.back!.name, travel: { mode } });
        });
        syncTravels(di);
        return;
    }

    store.transact(`依「${label}」自動計算前往「${vd.items.find((x) => x.id === id)?.name ?? id}」的交通`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = indexIn(itemsArr, id);
        if (pos >= 0) itemsArr.get(pos).set("travel", { mode });
    });
    syncTravels(di);
}

export function updateTravel(di: number, id: string, res: TravelEditorResult): void {
    if (res.auto && res.mode !== "飛機") {
        const autoMode = ZH_TO_TRAVEL_MODE[res.mode] as "transit" | "walk" | "drive";
        autoCalcTravel(di, id, autoMode);
        return;
    }
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const schemaMode = ZH_TO_TRAVEL_MODE[res.mode] ?? "transit";

    if (id === "hotel-pm" && vd.back) {
        const last = vd.items[vd.items.length - 1];
        const from = last ? last.place || last.name.replace(/^(入住|退房) /, "") : "";
        const edge = from && vd.back.name && from !== vd.back.name ? modeTravelKey(from, vd.back.name, schemaMode) : "";
        const nextTravel = travelResultToDocTravel(res, edge);
        store.transact(`修改第 ${di + 1} 天回飯店交通`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (doc.days[di]?.back ?? { name: vd.back!.name }) as Record<string, unknown>;
            dayMap.set("back", { ...curBack, name: vd.back!.name, travel: nextTravel });
        });
        return;
    }

    const idx = vd.items.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const it = vd.items[idx];
    const prev = idx > 0 ? vd.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : vd.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    const edge = from && to && from !== to ? modeTravelKey(from, to, schemaMode) : "";
    const nextTravel = travelResultToDocTravel(res, edge);

    store.transact(`修改前往「${it.name}」的交通`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = indexIn(itemsArr, id);
        if (pos >= 0) itemsArr.get(pos).set("travel", nextTravel);
    });
}

export function resetTravel(di: number, id: string): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    if (session.routesApiAvailable) {
        const { from, to } = edgeEndpointsOf(vd, id);
        clearEdgeCache(from, to);
    }

    if (id === "hotel-pm" && vd.back) {
        store.transact(`恢復第 ${di + 1} 天回飯店交通自動計算`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = doc.days[di]?.back;
            const { travel: _t, ...restBack } = (curBack ?? { name: vd.back!.name }) as Record<string, unknown>;
            dayMap.set("back", { ...restBack, name: curBack?.name || vd.back!.name });
        });
        syncTravels(di);
        return;
    }

    store.transact(`恢復「${vd.items.find((x) => x.id === id)?.name ?? id}」交通自動計算`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = indexIn(itemsArr, id);
        if (pos >= 0) itemsArr.get(pos).delete("travel");
    });
    syncTravels(di);
}
