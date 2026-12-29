// 地點：搜尋、解析網址、寫入地點資料，以及讀取地址和名稱。
import { transitDisplayName } from "../../lib/transit";
import {
    getMapsConfig,
    type PlaceCandidate,
    type PlaceSearchResponse,
    resolvePlaceApi,
    searchPlacesWithStatus,
} from "../../lib/mapsApi";
import { readDoc } from "../../lib/ops";
import type { TripStore } from "../../lib/store.svelte";
import { indexIn, list, mapFrom, patchYMap, rootMap } from "../../lib/ydoc";
import type {
    InfoEntry as SchemaInfoEntry,
    Item as SchemaItem,
    Place as SchemaPlace,
    Tip as SchemaTip,
    TripDoc,
} from "../../lib/schema";
import type { ResolvedPlaceData } from "../itemPatch";
import { ensureRoom, nextId, session } from "./base.svelte";

export const isPlacesAvailable = (): boolean => session.placesApiAvailable === true;

export async function searchPlaces(query: string): Promise<PlaceSearchResponse> {
    const store = session.store;
    if (!store?.data || store.readonly) return { status: "disabled", places: [] };
    const cfg = await getMapsConfig();
    session.routesApiAvailable = cfg.routes;
    session.placesApiAvailable = cfg.places;
    if (cfg.offline) {
        return { status: "error", places: [], message: "目前離線，無法搜尋地點；請檢查網路後再試，或直接手動輸入。" };
    }
    if (!cfg.places) return { status: "disabled", places: [] };
    const wasShared = store.shared;
    try {
        const key = await ensureRoom();
        if (!key) {
            return { status: "error", places: [], message: "尚未開啟雲端共用，無法搜尋地點；請先開啟共用，或直接手動輸入。" };
        }
        const withCoord = store.data.places.find((p) => p.lat !== undefined && p.lng !== undefined);
        return await searchPlacesWithStatus(
            key,
            query,
            withCoord ? { lat: withCoord.lat, lng: withCoord.lng } : undefined,
        );
    } catch (err) {
        if ((typeof navigator !== "undefined" && navigator.onLine === false) || err instanceof TypeError) {
            return { status: "error", places: [], message: "網路連線異常，無法搜尋地點；請檢查網路後再試，或直接手動輸入。" };
        }
        if (!wasShared) {
            return { status: "error", places: [], message: "無法開啟雲端共用，所以不能搜尋地點，請稍後再試或直接手動輸入。" };
        }
        return { status: "error", places: [], message: "搜尋地點失敗，請稍後再試或直接手動輸入。" };
    }
}

export async function resolvePlace(input: { url?: string; placeId?: string }): Promise<PlaceCandidate | null> {
    const store = session.store;
    if (!store || store.readonly) return null;
    const cfg = await getMapsConfig();
    if (!cfg.places) return null;
    try {
        const key = await ensureRoom();
        if (!key) return null;
        return await resolvePlaceApi(key, input);
    } catch {
        return null;
    }
}

export function upsertResolvedPlace(
    store: TripStore,
    resolved: ResolvedPlaceData,
    extra?: {
        info?: SchemaInfoEntry[];
        tips?: SchemaTip[];
        category?: SchemaPlace["category"];
        priority?: SchemaPlace["priority"];
        duration?: number;
        queue?: number;
        leadTime?: number;
    },
): string {
    const placesArr = list(rootMap(store.doc), "places");
    const doc = readDoc(store.doc);
    const existing =
        doc.places.find((p) => p.googlePlaceId && p.googlePlaceId === resolved.googlePlaceId) ??
        doc.places.find((p) => p.name === resolved.name);
    const patch: Record<string, unknown> = {
        name: resolved.name,
        googlePlaceId: resolved.googlePlaceId,
        ...(resolved.lat !== undefined ? { lat: resolved.lat } : {}),
        ...(resolved.lng !== undefined ? { lng: resolved.lng } : {}),
        ...(resolved.address ? { address: resolved.address } : {}),
        ...(extra?.category ? { category: extra.category } : resolved.category ? { category: resolved.category } : {}),
        ...(extra?.priority ? { priority: extra.priority } : {}),
        ...(extra?.duration !== undefined ? { duration: extra.duration } : {}),
        ...(extra?.queue !== undefined ? { queue: extra.queue } : {}),
        ...(extra?.leadTime !== undefined ? { leadTime: extra.leadTime } : {}),
        ...(resolved.openHours ? { openHours: resolved.openHours } : {}),
        ...(resolved.url ? { url: resolved.url } : {}),
        ...(extra?.info ? { info: extra.info } : {}),
        ...(extra?.tips ? { tips: extra.tips } : {}),
    };
    if (existing) {
        const idx = indexIn(placesArr, existing.id);
        if (idx >= 0) patchYMap(placesArr.get(idx), patch);
        return existing.id;
    }
    const newPid = nextId("p_g");
    placesArr.push([mapFrom({ id: newPid, ...patch })]);
    return newPid;
}

export function infoAddressOf(info?: { k: string; v: string }[]): string {
    return info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ?? "";
}

export function effectiveAddressOf(info?: { k: string; v: string }[], place?: SchemaPlace): string {
    return infoAddressOf(info) || place?.address?.trim() || infoAddressOf(place?.info) || "";
}

export function placeNameOfRawItem(it: SchemaItem | undefined, places: Map<string, SchemaPlace>): string {
    if (!it) return "";
    if (it.transit) {
        const pName = it.place ? places.get(it.place)?.name : undefined;
        const tn = transitDisplayName(it.transit, pName || it.title);
        if (tn) return tn;
    }
    if (it.place && places.has(it.place)) return places.get(it.place)!.name;
    return (it.title || "").replace(/^(入住|退房) /, "") || it.id;
}

/** 行程的子行程和備案；複製出來的行程自己沒有時，用來源的 */
export function partRowsOf(doc: TripDoc, it: SchemaItem): Pick<SchemaItem, "subs" | "backups"> {
    const origin = it.origin ? doc.days.flatMap((d) => d.items).find((x) => x.id === it.origin) : undefined;
    return { subs: it.subs ?? origin?.subs, backups: it.backups ?? origin?.backups };
}
