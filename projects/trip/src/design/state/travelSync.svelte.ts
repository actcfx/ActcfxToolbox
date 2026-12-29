// 交通時間：查詢結果的快取、每一段路上次用的交通方式、向伺服器查詢路線、把結果寫回行程，以及清除過期的結果。
import { untrack } from "svelte";
import { transitAirportCoords, transitHasArrive, transitHasDepart } from "../../lib/transit";
import { parseTime, zonedToEpoch } from "../../lib/time";
import { fetchRouteApiWithStatus, getMapsConfig } from "../../lib/mapsApi";
import type { TripStore } from "../../lib/store.svelte";
import { indexIn, list, rootMap } from "../../lib/ydoc";
import type { Item as SchemaItem, Place as SchemaPlace, Travel as SchemaTravel, TripDoc } from "../../lib/schema";
import { lateTime } from "../clock";
import { type AutoTravelMode, baseTravelKey, dayTravelKey, modeTravelKey, type TravelModes } from "../travel";
import { rollStepTimes } from "../travelPatch";
import type { TravelInfo } from "../types";
import {
    docToDesignView,
    type PendingEdge,
    schemaTravelToDesign,
    seedTravelCacheFromDoc,
    TRAVEL_MODE_TO_ZH,
    ZH_TO_TRAVEL_MODE,
} from "../docAdapter";
import { clearRecord, docRef, ensureRoom, session } from "./base.svelte";

// 交通時間非同步查詢快取與等待中狀態（供串接地圖服務時顯示「計算中」與完整轉乘段落）
export const travelCache = $state<Record<string, TravelInfo>>({});

export const travelDetailCache = new Map<string, SchemaTravel>();
export const travelPending = $state<Record<string, boolean>>({});
export const inflight = new Set<string>();
const edgeSeq = new Map<string, number>();

// 地點移走之後，原本那段路的交通會被換掉。記住交通方式，移回來時才會是原本的步行、開車或腳踏車。
// 只在旅程打開的期間有效，不存進行程。
export const travelModes = $state<TravelModes>({});

const isAutoMode = (mode: SchemaTravel["mode"]): mode is AutoTravelMode => mode !== "flight" && mode !== "other";

export function rememberTravelMode(di: number, baseKey: string, mode: AutoTravelMode): void {
    travelModes[dayTravelKey(di, baseKey)] = mode;
    travelModes[baseKey] = mode;
}

/** 記住行程裡自動計算的交通方式。以行程的內容為準，所以其他裝置改過的方式會蓋掉記住的方式 */
function rememberTravelModes(doc: TripDoc): void {
    untrack(() => {
        doc.days.forEach((d, di) => {
            for (const t of [...d.items.map((it) => it.travel), d.back?.travel]) {
                if (t?.key && !t.pinned && isAutoMode(t.mode)) rememberTravelMode(di, baseTravelKey(t.key, t.mode), t.mode);
            }
        });
    });
}

/** 清除全部的快取和記住的交通方式：打開另一份旅程，或整份內容被換掉時使用 */
export function clearTravelCaches(): void {
    clearRecord(travelCache);
    travelDetailCache.clear();
    clearRecord(travelModes);
}

export function mergeTravelCacheFromDoc(doc: TripDoc): void {
    rememberTravelModes(doc);
    const seeded = seedTravelCacheFromDoc(doc);
    untrack(() => {
        for (const [k, v] of Object.entries(seeded)) {
            if (!(k in travelCache)) travelCache[k] = v;
        }
    });
    for (const d of doc.days) {
        for (const it of d.items) {
            const t = it.travel;
            if (t && !t.pinned && t.key && t.minutes !== undefined && t.minutes > 0) {
                if (!travelDetailCache.has(t.key)) travelDetailCache.set(t.key, t);
                if (t.mode !== "transit" && !t.key.includes("|")) {
                    const mk = `${t.key}|${t.mode}`;
                    if (!travelDetailCache.has(mk)) travelDetailCache.set(mk, t);
                }
            }
        }
        const bt = d.back?.travel;
        if (bt && !bt.pinned && bt.key && bt.minutes !== undefined && bt.minutes > 0) {
            if (!travelDetailCache.has(bt.key)) travelDetailCache.set(bt.key, bt);
            if (bt.mode !== "transit" && !bt.key.includes("|")) {
                const mk = `${bt.key}|${bt.mode}`;
                if (!travelDetailCache.has(mk)) travelDetailCache.set(mk, bt);
            }
        }
    }
}

export function syncTravelCacheFromActiveDoc(): void {
    const doc = session.store?.data;
    if (doc) mergeTravelCacheFromDoc(doc);
}

function buildCachedTravelObj(edgeKey: string): SchemaTravel {
    const rich = travelDetailCache.get(edgeKey);
    if (rich) return { ...rich, key: edgeKey };
    const { mode, minutes } = travelCache[edgeKey];
    const schemaMode = ZH_TO_TRAVEL_MODE[mode];
    if (minutes <= 0) return { mode: schemaMode, source: "unavailable", key: edgeKey };
    return { mode: schemaMode, minutes, key: edgeKey };
}

function applyFetchedEdge(edgeKey: string, travelObj: SchemaTravel): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    const view = untrack(() => docToDesignView(store.data!, { travelCache, travelPending: {}, travelModes }));
    const targets = view.pendingEdges.filter((e) => e.key === edgeKey);
    if (!targets.length) return;
    store.transact(
        "",
        () => {
            for (const t of targets) {
                const dayMap = list(rootMap(store.doc), "days").get(t.di);
                if (!dayMap) continue;
                if (t.id === "hotel-pm") {
                    const curBack = (dayMap.get("back") as Record<string, unknown> | undefined) ?? {};
                    dayMap.set("back", { ...curBack, travel: travelObj });
                } else {
                    const itemsArr = list(dayMap, "items");
                    const idx = indexIn(itemsArr, t.id);
                    if (idx >= 0) itemsArr.get(idx).set("travel", travelObj);
                }
            }
        },
        true,
    );
}

async function resolveEdgeTravel(store: TripStore, doc: TripDoc, edge: PendingEdge): Promise<SchemaTravel> {
    const cfg = await getMapsConfig();
    session.routesApiAvailable = cfg.routes;
    session.placesApiAvailable = cfg.places;
    const mode =
        edge.mode === "walk" || edge.mode === "transit" || edge.mode === "drive" || edge.mode === "bicycle"
            ? edge.mode
            : "transit";
    const modeLabel = TRAVEL_MODE_TO_ZH[mode] ?? "大眾運輸";
    if (store.readonly) {
        return { mode, source: "unavailable", reason: "唯讀模式無法查詢路線", key: edge.key };
    }
    if (cfg.offline) {
        return { mode, source: "unavailable", reason: "無法連線，連上網路後再重新計算", key: edge.key };
    }
    if (!cfg.routes) {
        return { mode, source: "unavailable", reason: "尚未設定路線查詢 API，無法自動計算", key: edge.key };
    }

    const places = new Map(doc.places.map((p) => [p.id, p]));
    const fromPlace = (edge.fromPlaceId ? places.get(edge.fromPlaceId) : undefined) ?? doc.places.find((p) => p.name === edge.from);
    const toPlace = (edge.toPlaceId ? places.get(edge.toPlaceId) : undefined) ?? doc.places.find((p) => p.name === edge.to);
    const fromItem = edge.fromItemId ? doc.days[edge.fromDayIndex ?? edge.di]?.items.find((x) => x.id === edge.fromItemId) : undefined;
    const toItem = edge.toItemId ? doc.days[edge.di]?.items.find((x) => x.id === edge.toItemId) : undefined;
    const fromLeg: "depart" | "arrive" | undefined = fromItem?.transit
        ? (transitHasArrive(fromItem.transit) ? "arrive" : "depart")
        : undefined;
    const toLeg: "depart" | "arrive" | undefined = toItem?.transit
        ? (transitHasDepart(toItem.transit) ? "depart" : "arrive")
        : undefined;
    const pointOf = (p?: SchemaPlace, it?: SchemaItem, leg?: "depart" | "arrive") => {
        const placeId = p?.googlePlaceId?.trim();
        const hasCoords =
            p &&
            typeof p.lat === "number" &&
            Number.isFinite(p.lat) &&
            typeof p.lng === "number" &&
            Number.isFinite(p.lng);
        const addr =
            p?.address?.trim() ||
            p?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ||
            it?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ||
            "";
        const out: { placeId?: string; lat?: number; lng?: number; address?: string } = {};
        if (placeId) out.placeId = placeId;
        if (hasCoords) {
            out.lat = p!.lat;
            out.lng = p!.lng;
        } else if (!placeId && it?.transit?.mode === "flight") {
            const ac = transitAirportCoords(it.transit, leg);
            if (ac) {
                out.lat = ac.lat;
                out.lng = ac.lng;
            }
        }
        if (addr.length >= 2) out.address = addr;
        return out.placeId || (out.lat !== undefined && out.lng !== undefined) || out.address ? out : null;
    };
    const origin = pointOf(fromPlace, fromItem, fromLeg);
    const destination = pointOf(toPlace, toItem, toLeg);
    if (!origin && !destination) {
        return { mode, source: "unavailable", reason: "起點與終點缺少地址或座標，無法計算路線", key: edge.key };
    }
    if (!origin) {
        return { mode, source: "unavailable", reason: `起點「${edge.from}」缺少地址或座標，無法計算路線`, key: edge.key };
    }
    if (!destination) {
        return { mode, source: "unavailable", reason: `終點「${edge.to}」缺少地址或座標，無法計算路線`, key: edge.key };
    }

    try {
        const tripKey = await ensureRoom();
        if (!tripKey) {
            return { mode, source: "unavailable", reason: "無法建立同步房間，暫時無法查詢路線", key: edge.key };
        }
        const dayDate = doc.days[edge.di]?.date;
        const depMin = parseTime(edge.departTime);
        const tz = doc.days[edge.di]?.timezone || doc.trip.timezone || "Asia/Tokyo";
        const departure =
            mode === "transit" && dayDate && depMin !== undefined
                ? zonedToEpoch(dayDate, depMin, tz)
                : undefined;
        const res = await fetchRouteApiWithStatus(tripKey, {
            origin,
            destination,
            mode,
            ...(departure ? { departure } : {}),
            timezone: tz,
        });
        if (res.ok && res.route.minutes > 0) {
            // 地圖 API 只回傳幾點幾分：半夜過後的時間換成這一天的時間（25:10）
            const [whole] = rollStepTimes([{ depart: lateTime(res.route.depart, depMin), arrive: res.route.arrive }]);
            const steps = res.route.steps?.length
                ? rollStepTimes(res.route.steps.map((s, i) => (i ? s : { ...s, ...(s.depart ? { depart: lateTime(s.depart, depMin) } : {}) })))
                : undefined;
            return {
                mode,
                minutes: res.route.minutes,
                ...(res.route.distance !== undefined ? { distance: res.route.distance } : {}),
                ...(whole.depart ? { depart: whole.depart } : {}),
                ...(whole.arrive ? { arrive: whole.arrive } : {}),
                ...(steps ? { steps } : {}),
                source: res.route.source ?? "google",
                key: edge.key,
            };
        }
        let reason: string;
        if (!res.ok) {
            if (res.status === 404 && res.code === "jp_transit_unconfigured") {
                reason = "Google 路線 API 不支援日本大眾運輸，請設定 NAVITIME 金鑰或改用其他交通方式";
            } else if (res.status === 404) {
                reason =
                    mode === "transit"
                        ? "地圖 API 查無大眾運輸路線（可能為不支援地區、公車路段或無法通行）"
                        : `地圖 API 查無「${modeLabel}」路線`;
            } else if (res.status === 429) {
                reason = "路線查詢已達配額上限，請稍後再試";
            } else if (res.status === 501) {
                reason = "尚未設定路線查詢 API，無法自動計算";
            } else {
                reason = "路線查詢失敗，請稍後再試或改用手動設定";
            }
        } else {
            reason = `地圖 API 查無「${modeLabel}」路線`;
        }
        return { mode, source: "unavailable", reason, key: edge.key };
    } catch {
        return { mode, source: "unavailable", reason: "路線查詢失敗，請稍後再試或改用手動設定", key: edge.key };
    }
}

export function syncTravels(di: number): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    // 剛移走的地點還留著原本那段路的交通，要在換成新的交通之前記住
    rememberTravelModes(doc);
    const view = untrack(() => docToDesignView(doc, { travelCache, travelPending, travelModes }));
    const edges = view.pendingEdges.filter((e) => e.di === di);
    if (!edges.length) return;

    const cached = edges.filter((e) => e.key in travelCache);
    if (cached.length && !store.readonly) {
        store.transact(
            "",
            () => {
                const dayMap = list(rootMap(store.doc), "days").get(di);
                if (!dayMap) return;
                const itemsArr = list(dayMap, "items");
                for (const e of cached) {
                    const travelObj = buildCachedTravelObj(e.key);
                    if (e.id === "hotel-pm") {
                        const curBack = (dayMap.get("back") as Record<string, unknown> | undefined) ?? {};
                        dayMap.set("back", { ...curBack, travel: travelObj });
                    } else {
                        const idx = indexIn(itemsArr, e.id);
                        if (idx >= 0) itemsArr.get(idx).set("travel", travelObj);
                    }
                }
            },
            true,
        );
    }

    for (const e of edges) {
        if (e.key in travelCache || inflight.has(e.key)) continue;
        const seq = (edgeSeq.get(e.key) ?? 0) + 1;
        edgeSeq.set(e.key, seq);
        inflight.add(e.key);
        travelPending[e.key] = true;
        resolveEdgeTravel(store, doc, e)
            .then((travelObj) => {
                if (edgeSeq.get(e.key) !== seq) return;
                delete travelPending[e.key];
                inflight.delete(e.key);
                // 失敗的結果只寫進行程，不留在快取：地點再移到這裡時會重新查詢
                const { info } = schemaTravelToDesign(travelObj);
                if (info && travelObj.source !== "unavailable") {
                    travelCache[e.key] = info;
                    travelDetailCache.set(e.key, travelObj);
                }
                applyFetchedEdge(e.key, travelObj);
            })
            .catch(() => {
                if (edgeSeq.get(e.key) !== seq) return;
                delete travelPending[e.key];
                inflight.delete(e.key);
            });
    }
}

export function syncAllDays(): void {
    const doc = session.store?.data;
    if (!doc) return;
    for (let i = 0; i < doc.days.length; i++) syncTravels(i);
}

// 丟掉一段交通的快取；序號加一，正在查詢的結果回來時就不會再寫入
function dropEdge(k: string): void {
    delete travelCache[k];
    travelDetailCache.delete(k);
    delete travelPending[k];
    inflight.delete(k);
    edgeSeq.set(k, (edgeSeq.get(k) ?? 0) + 1);
}

export function clearEdgeCache(from: string, to: string, modes: ("transit" | "walk" | "drive")[] = ["transit", "walk", "drive"]): void {
    if (!from || !to || from === to) return;
    for (const m of modes) dropEdge(modeTravelKey(from, to, m));
}

/** 清除從這個地點出發或到這個地點的所有交通快取 */
export function clearEdgesForPlace(name: string): void {
    if (!name) return;
    const keys = new Set([...Object.keys(travelCache), ...travelDetailCache.keys(), ...Object.keys(travelPending), ...inflight]);
    for (const k of keys) {
        if (k.split("|")[0].split("→").includes(name)) dropEdge(k);
    }
}

function shouldResetTravel(
    rawTravel: SchemaTravel | undefined,
    opts?: { onlyTransitOrUnavailable?: boolean; onlyUnavailable?: boolean },
): boolean {
    if (!rawTravel || rawTravel.pinned) return false;
    const isUnavail = rawTravel.source === "unavailable" || !!rawTravel.reason;
    if (opts?.onlyUnavailable) return isUnavail;
    if (opts?.onlyTransitOrUnavailable) return isUnavail || rawTravel.mode === "transit";
    return true;
}

export function resetUnpinnedItemTravel(
    itemMap: { get(k: string): unknown; delete(k: string): void; set(k: string, v: unknown): void } | undefined,
    opts?: { onlyTransitOrUnavailable?: boolean; onlyUnavailable?: boolean },
): void {
    if (!itemMap) return;
    const raw = itemMap.get("travel") as SchemaTravel | undefined;
    if (!shouldResetTravel(raw, opts)) return;
    if (raw?.mode && raw.mode !== "transit") {
        itemMap.set("travel", { mode: raw.mode });
    } else {
        itemMap.delete("travel");
    }
}

export function resetUnpinnedBackTravel(
    dayMap: { get(k: string): unknown; set(k: string, v: unknown): void } | undefined,
    opts?: { onlyTransitOrUnavailable?: boolean; onlyUnavailable?: boolean },
): void {
    if (!dayMap) return;
    const curBack = dayMap.get("back") as { name?: string; stay?: string; place?: string; travel?: SchemaTravel } | undefined;
    if (!curBack?.travel || !shouldResetTravel(curBack.travel, opts)) return;
    const { travel, ...rest } = curBack;
    if (travel.mode && travel.mode !== "transit") {
        dayMap.set("back", { ...rest, travel: { mode: travel.mode } });
    } else {
        dayMap.set("back", rest);
    }
}
