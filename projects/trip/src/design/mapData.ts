// 地圖顯示資料轉換：把 TripDoc（與拖曳預覽用的 Day）整理成真實座標標記、折線、路線和導航的連結與後備投影座標。
import type { IconName } from "@toolbox/shared/icons";
import { transitAirportCoords, transitDisplayName, transitHasArrive, transitHasDepart } from "../lib/transit";
import type { Item as SchemaItem, Place, TravelMode, TripDoc } from "../lib/schema";
import { appleMapsUrl, dayRouteUrl, directionsUrl, mapsPlaceUrl } from "../lib/links";
import { formatDayLabel } from "./docAdapter";
import { hotelsOf, stopsOf, toMin } from "./timeline";
import type { Day } from "./types";

export interface MapStop {
    id: string;
    dayIndex: number;
    dayLabel: string;
    order: string;
    name: string;
    lat?: number;
    lng?: number;
    address?: string;
    googlePlaceId?: string;
    category?: string;
    kind: "hotel" | "stop";
    selected: boolean;
    /** 這個地點的資訊開著；看交通時目的地只是標出來（selected），沒有打開 */
    opened: boolean;
    dimmed: boolean;
    hot?: boolean;
    mapsUrl: string;
    appleUrl: string;
    /** 從目前位置到這裡的路線 */
    navUrl: string;
}

export interface MapPolyline {
    dayIndex: number;
    points: { lat: number; lng: number }[];
}

/** 地圖上按鈕的文字和圖示：「路線」從固定的起點到終點，「導航」到一個地點 */
const NAV_BUTTON = {
    route: { navLabel: "路線", navIcon: "route" },
    place: { navLabel: "導航", navIcon: "nav" },
} as const satisfies Record<string, { navLabel: string; navIcon: IconName }>;

export interface MapDataset {
    stops: MapStop[];
    polylines: MapPolyline[];
    /** 按鈕的連結、文字和圖示，三個一起決定；沒有連結就不顯示按鈕 */
    navUrl?: string;
    navLabel?: string;
    navIcon?: IconName;
    missingCoords: number;
}

export interface ProjectedPin {
    stop: MapStop;
    x: number;
    y: number;
}

function hasCoords(p: { lat?: number; lng?: number }): p is { lat: number; lng: number } {
    return typeof p.lat === "number" && Number.isFinite(p.lat) && typeof p.lng === "number" && Number.isFinite(p.lng);
}

function samePlace(a: Place, b: Place): boolean {
    if (a.id && b.id && a.id === b.id) return true;
    return hasCoords(a) && hasCoords(b) && a.lat === b.lat && a.lng === b.lng && a.name === b.name;
}

function resolvePlaceForStop(doc: TripDoc, placeId: string | undefined, name: string): Place {
    if (placeId) {
        const byId = doc.places.find((p) => p.id === placeId);
        if (byId) return byId;
    }
    const cleanName = name.replace(/^(入住|退房)\s*/, "").trim();
    if (cleanName) {
        const byName = doc.places.find((p) => p.name === cleanName || p.name === name);
        if (byName) return byName;
    }
    return {
        id: placeId || cleanName || name,
        name: cleanName || name || "未命名地點",
    };
}

function resolveTransitStopPlace(doc: TripDoc, rawItem: SchemaItem, leg: "depart" | "arrive"): Place {
    const tr = rawItem.transit!;
    const placeId =
        leg === "depart"
            ? (tr.fromPlace ?? (tr.show === "depart" ? rawItem.place : undefined))
            : (tr.toPlace ?? (tr.show === "arrive" ? rawItem.place : undefined));
    const stopText = leg === "depart" ? tr.from : tr.to;
    const label = transitDisplayName(tr, rawItem.title, leg) || stopText || "行程";
    let p = resolvePlaceForStop(doc, placeId, label);
    if (!hasCoords(p) && tr.mode === "flight") {
        const ac = transitAirportCoords(tr, leg);
        if (ac) p = { ...p, lat: ac.lat, lng: ac.lng, name: placeId && p.id === placeId ? p.name : ac.name };
    }
    return p;
}

function inferMorningHotelPlace(doc: TripDoc, dayIndex: number): Place | undefined {
    const d = doc.days[dayIndex];
    if (!d) return undefined;
    if (d.startPlace) {
        const p = doc.places.find((x) => x.id === d.startPlace);
        if (p) return p;
    }
    if (d.startName) {
        return resolvePlaceForStop(doc, undefined, d.startName);
    }
    const stay = doc.stays.find((s) => s.checkIn.date < d.date && d.date <= s.checkOut.date);
    if (stay) {
        const p = doc.places.find((x) => x.id === stay.place);
        if (p) return p;
    }
    return undefined;
}

function toTravelMode(mode: string | undefined): TravelMode {
    if (mode === "步行" || mode === "walk") return "walk";
    if (mode === "開車" || mode === "drive") return "drive";
    if (mode === "腳踏車" || mode === "bicycle") return "bicycle";
    if (mode === "飛機" || mode === "flight") return "flight";
    return "transit";
}

interface RawHotelGroup {
    name: string;
    ids: string[];
    place: Place;
    /** 前往飯店的交通方式，依行程的 id */
    modes: Record<string, TravelMode>;
}

interface RawStopEntry {
    id: string;
    name: string;
    place: Place;
    mode: TravelMode;
}

/**
 * 一天的地圖。按鈕依打開的詳細資訊決定：
 * - 交通：「路線」，那一段路（和交通詳細資訊的 mapsUrl 相同，沒有就不顯示）
 * - 行程和選到的地點：「導航」，從目前位置到那裡
 * - 都沒有：「路線」，整天的路線。整天只有一個地點時沒有路線，用「導航」打開那個地點
 */
export function buildDayMapData(
    doc: TripDoc,
    dayIndex: number,
    opts?: { selectedId?: string; hot?: boolean; designDay?: Day; travel?: { mapsUrl?: string } | null },
): MapDataset {
    const schemaDay = doc.days[dayIndex];
    if (!schemaDay && !opts?.designDay) {
        return { stops: [], polylines: [], navUrl: undefined, missingCoords: 0 };
    }
    const dayLabel = opts?.designDay?.n ?? `D${dayIndex + 1}`;
    const selectedId = opts?.selectedId ?? "";
    const hasSel = !!selectedId;
    const hot = !!opts?.hot;

    const hotelGroups: RawHotelGroup[] = [];
    const addHotel = (place: Place, displayName: string, id: string, mode?: TravelMode) => {
        const clean = displayName.replace(/^(入住|退房)\s*/, "").trim() || place.name;
        let group = hotelGroups.find(
            (h) => (place.id && h.place.id === place.id) || h.name === clean,
        );
        if (!group) {
            group = { name: clean, ids: [], place, modes: {} };
            hotelGroups.push(group);
        }
        if (!group.ids.includes(id)) group.ids.push(id);
        if (mode) group.modes[id] = mode;
    };

    const rawStops: RawStopEntry[] = [];
    const timelinePlaces: Place[] = [];
    let earlyProjectedCount = 0;
    let morningPlace: Place | undefined;
    let eveningPlace: Place | undefined;

    if (opts?.designDay) {
        const dd = opts.designDay;
        if (dd.start?.time) {
            const startMin = toMin(dd.start.time);
            for (const it of dd.items) {
                const ownerDi = it.ownerDay ?? dayIndex;
                const schemaIt = doc.days[ownerDi]?.items.find((x) => x.id === it.id);
                const arrTime = it.arriveTime || it.time;
                if (it.projected && schemaIt?.transit && arrTime && toMin(arrTime) <= startMin) earlyProjectedCount++;
                else break;
            }
        }
        if (dd.start?.name) {
            morningPlace = resolvePlaceForStop(doc, schemaDay?.startPlace, dd.start.name);
            addHotel(morningPlace, dd.start.name, "hotel-am");
        }
        for (const h of hotelsOf(dd)) {
            if (h.ids.includes("hotel-am") && morningPlace) {
                for (const id of h.ids) addHotel(morningPlace, h.name, id);
                continue;
            }
            const checkinItem = schemaDay?.items.find((x) => h.ids.includes(x.id) && x.kind === "checkin");
            const p = resolvePlaceForStop(
                doc,
                checkinItem?.place ?? (h.ids.includes("hotel-pm") ? schemaDay?.back?.place : undefined),
                h.name,
            );
            for (const id of h.ids) {
                const checkin = dd.items.find((x) => x.id === id);
                const mode = schemaDay?.items.find((x) => x.id === id)?.travel?.mode ?? checkin?.travel?.mode;
                addHotel(p, h.name, id, checkin && toTravelMode(mode));
            }
        }
        if (dd.back?.name) {
            eveningPlace = resolvePlaceForStop(doc, schemaDay?.back?.place, dd.back.name);
            addHotel(eveningPlace, dd.back.name, "hotel-pm", toTravelMode(dd.back.mode ?? schemaDay?.back?.travel?.mode));
        }
        // 依當天時間軸順序蒐集路線點，包含當天入住的飯店
        for (const it of dd.items) {
            if (it.name.startsWith("退房")) continue;
            const ownerDi = it.ownerDay ?? dayIndex;
            const schemaIt = doc.days[ownerDi]?.items.find((x) => x.id === it.id);
            if (it.name.startsWith("入住")) {
                const group = hotelGroups.find((h) => h.ids.includes(it.id));
                timelinePlaces.push(group?.place ?? resolvePlaceForStop(doc, schemaIt?.place, it.place || it.name));
                continue;
            }
            const mode = toTravelMode(schemaIt?.travel?.mode ?? it.travel?.mode);
            if (schemaIt?.transit) {
                const tr = schemaIt.transit;
                if (it.projected) {
                    const arrP = resolveTransitStopPlace(doc, schemaIt, "arrive");
                    const arrName = it.arriveName || transitDisplayName(tr, schemaIt.title, "arrive") || it.name;
                    rawStops.push({ id: it.id, name: arrName, place: arrP, mode });
                    timelinePlaces.push(arrP);
                } else if (tr.show === "both" && !it.crossDayNote) {
                    const depP = resolveTransitStopPlace(doc, schemaIt, "depart");
                    const arrP = resolveTransitStopPlace(doc, schemaIt, "arrive");
                    const depName = it.departName || transitDisplayName(tr, schemaIt.title, "depart") || it.name;
                    const arrName = it.arriveName || transitDisplayName(tr, schemaIt.title, "arrive") || it.name;
                    rawStops.push({ id: it.id, name: depName, place: depP, mode });
                    rawStops.push({ id: it.id, name: arrName, place: arrP, mode: toTravelMode(tr.mode === "flight" ? "flight" : "transit") });
                    timelinePlaces.push(depP, arrP);
                } else {
                    const leg = transitHasDepart(tr) ? "depart" : "arrive";
                    const p = resolveTransitStopPlace(doc, schemaIt, leg);
                    const stopName =
                        (leg === "depart" ? it.departName : it.arriveName) ||
                        transitDisplayName(tr, schemaIt.title, leg) ||
                        it.name;
                    rawStops.push({ id: it.id, name: stopName, place: p, mode });
                    timelinePlaces.push(p);
                }
                continue;
            }
            const p = resolvePlaceForStop(doc, schemaIt?.place, it.place || it.name);
            rawStops.push({ id: it.id, name: it.name, place: p, mode });
            timelinePlaces.push(p);
        }
    } else if (schemaDay) {
        morningPlace = inferMorningHotelPlace(doc, dayIndex);
        if (morningPlace) {
            addHotel(morningPlace, schemaDay.startName || morningPlace.name, "hotel-am");
        }
        // 其他天出發、當天抵達的跨日交通班次
        for (let otherDi = 0; otherDi < doc.days.length; otherDi++) {
            if (otherDi === dayIndex) continue;
            for (const otherIt of doc.days[otherDi].items) {
                if (otherIt.transit?.show === "both" && otherIt.transit.arriveDate === schemaDay.date) {
                    const arrP = resolveTransitStopPlace(doc, otherIt, "arrive");
                    const arrName = transitDisplayName(otherIt.transit, otherIt.title, "arrive") || otherIt.title || arrP.name;
                    rawStops.push({
                        id: otherIt.id,
                        name: arrName,
                        place: arrP,
                        mode: toTravelMode(otherIt.transit.mode === "flight" ? "flight" : "transit"),
                    });
                    timelinePlaces.push(arrP);
                }
            }
        }
        for (const it of schemaDay.items) {
            if (it.kind === "checkin") {
                const p = resolvePlaceForStop(doc, it.place, it.title || "飯店");
                addHotel(p, it.title || p.name, it.id, toTravelMode(it.travel?.mode));
                timelinePlaces.push(p);
                continue;
            }
            if (it.kind === "checkout") continue;
            if (it.transit) {
                const tr = it.transit;
                const mode = toTravelMode(it.travel?.mode);
                if (tr.show === "both") {
                    const depP = resolveTransitStopPlace(doc, it, "depart");
                    const depName = transitDisplayName(tr, it.title, "depart") || it.title || depP.name;
                    rawStops.push({ id: it.id, name: depName, place: depP, mode });
                    timelinePlaces.push(depP);
                    if (!tr.arriveDate || tr.arriveDate === schemaDay.date) {
                        const arrP = resolveTransitStopPlace(doc, it, "arrive");
                        const arrName = transitDisplayName(tr, it.title, "arrive") || it.title || arrP.name;
                        rawStops.push({
                            id: it.id,
                            name: arrName,
                            place: arrP,
                            mode: toTravelMode(tr.mode === "flight" ? "flight" : "transit"),
                        });
                        timelinePlaces.push(arrP);
                    }
                } else {
                    const leg = transitHasArrive(tr) && !transitHasDepart(tr) ? "arrive" : "depart";
                    const p = resolveTransitStopPlace(doc, it, leg);
                    const stopName = transitDisplayName(tr, it.title, leg) || it.title || p.name;
                    rawStops.push({ id: it.id, name: stopName, place: p, mode });
                    timelinePlaces.push(p);
                }
                continue;
            }
            const p = resolvePlaceForStop(doc, it.place, it.title || "行程");
            rawStops.push({
                id: it.id,
                name: it.title || p.name,
                place: p,
                mode: toTravelMode(it.travel?.mode),
            });
            timelinePlaces.push(p);
        }
        if (schemaDay.back) {
            eveningPlace = resolvePlaceForStop(doc, schemaDay.back.place, schemaDay.back.name || "飯店");
            addHotel(eveningPlace, schemaDay.back.name || eveningPlace.name, "hotel-pm", toTravelMode(schemaDay.back.travel?.mode));
        }
    }

    // 退房沒有自己的點，選到時標出那間飯店
    for (const it of schemaDay?.items ?? []) {
        if (it.kind !== "checkout") continue;
        const place = resolvePlaceForStop(doc, it.place, it.title || "飯店");
        const group = hotelGroups.find((h) => h.place.id === place.id);
        if (group && !group.ids.includes(it.id)) group.ids.push(it.id);
    }

    const orderedPlaces: Place[] = [];
    const pushOrdered = (p: Place) => {
        const prev = orderedPlaces[orderedPlaces.length - 1];
        if (!prev || !samePlace(prev, p)) orderedPlaces.push(p);
    };
    if (earlyProjectedCount > 0) {
        for (const p of timelinePlaces.slice(0, earlyProjectedCount)) pushOrdered(p);
        if (morningPlace) pushOrdered(morningPlace);
        for (const p of timelinePlaces.slice(earlyProjectedCount)) pushOrdered(p);
    } else {
        if (morningPlace) pushOrdered(morningPlace);
        for (const p of timelinePlaces) pushOrdered(p);
    }
    if (eveningPlace) pushOrdered(eveningPlace);

    const stops: MapStop[] = [];
    for (const h of hotelGroups) {
        const selected = hasSel && h.ids.includes(selectedId);
        const primaryId = h.ids.includes(selectedId) ? selectedId : h.ids[0];
        stops.push({
            id: primaryId,
            dayIndex,
            dayLabel,
            order: "0",
            name: h.name,
            lat: h.place.lat,
            lng: h.place.lng,
            address: h.place.address,
            googlePlaceId: h.place.googlePlaceId,
            category: h.place.category,
            kind: "hotel",
            selected,
            opened: selected && !opts?.travel,
            dimmed: hasSel && !selected,
            hot: hot && selected,
            mapsUrl: mapsPlaceUrl(h.place),
            appleUrl: appleMapsUrl(h.place),
            navUrl: directionsUrl(h.place, h.modes[primaryId] ?? h.modes["hotel-pm"]),
        });
    }

    rawStops.forEach((s, i) => {
        const selected = hasSel && s.id === selectedId;
        stops.push({
            id: s.id,
            dayIndex,
            dayLabel,
            order: String(i + 1),
            name: s.name,
            lat: s.place.lat,
            lng: s.place.lng,
            address: s.place.address,
            googlePlaceId: s.place.googlePlaceId,
            category: s.place.category,
            kind: "stop",
            selected,
            opened: selected && !opts?.travel,
            dimmed: hasSel && !selected,
            hot: hot && selected,
            mapsUrl: mapsPlaceUrl(s.place),
            appleUrl: appleMapsUrl(s.place),
            navUrl: directionsUrl(s.place, s.mode),
        });
    });

    const routePts = orderedPlaces.filter(hasCoords).map((p) => ({ lat: p.lat, lng: p.lng }));
    const polylines: MapPolyline[] = routePts.length >= 2 ? [{ dayIndex, points: routePts }] : [];

    const selectedStop = hasSel ? stops.find((s) => s.selected) : undefined;
    const nav: { navUrl?: string; navLabel: string; navIcon: IconName } = opts?.travel
        ? { navUrl: opts.travel.mapsUrl, ...NAV_BUTTON.route }
        : selectedStop
          ? { navUrl: selectedStop.navUrl, ...NAV_BUTTON.place }
          : orderedPlaces.length === 1
            ? { navUrl: mapsPlaceUrl(orderedPlaces[0]), ...NAV_BUTTON.place }
            : { navUrl: dayRouteUrl(orderedPlaces), ...NAV_BUTTON.route };

    const missingCoords = stops.filter((s) => !hasCoords(s)).length;
    return { stops, polylines, ...(nav.navUrl ? nav : {}), missingCoords };
}

/** 景點池的一個地點：只有這個點和「導航」。沒有座標時沒有地圖 */
export function buildPlaceMapData(place: Place | undefined, id: string, name: string): MapDataset | undefined {
    if (!place || !hasCoords(place)) return undefined;
    const navUrl = directionsUrl(place, "transit");
    const stop: MapStop = {
        id,
        dayIndex: 0,
        dayLabel: "",
        order: "",
        name,
        lat: place.lat,
        lng: place.lng,
        address: place.address,
        googlePlaceId: place.googlePlaceId,
        category: place.category,
        kind: "stop",
        selected: true,
        opened: true,
        dimmed: false,
        mapsUrl: mapsPlaceUrl(place),
        appleUrl: appleMapsUrl(place),
        navUrl,
    };
    return { stops: [stop], polylines: [], navUrl, ...NAV_BUTTON.place, missingCoords: 0 };
}

export function buildOverviewMapData(
    doc: TripDoc,
    mapDay: number,
    opts?: { selectedDay?: number; selectedId?: string; designDay?: Day },
): MapDataset {
    if (mapDay >= 0 && mapDay < doc.days.length) {
        return buildDayMapData(doc, mapDay, {
            selectedId: opts?.selectedDay === mapDay ? opts.selectedId : undefined,
            designDay: opts?.designDay,
        });
    }
    const stops: MapStop[] = [];
    const polylines: MapPolyline[] = [];
    let missingCoords = 0;
    const hasSel = opts?.selectedDay !== undefined && !!opts?.selectedId;

    for (let di = 0; di < doc.days.length; di++) {
        const dayData = buildDayMapData(doc, di, {
            selectedId: opts?.selectedDay === di ? opts.selectedId : undefined,
        });
        missingCoords += dayData.missingCoords;
        for (const s of dayData.stops) {
            const selected = hasSel && opts?.selectedDay === di && s.selected;
            stops.push({
                ...s,
                order: String(di + 1),
                dayLabel: formatDayLabel(doc.days[di].date),
                selected,
                opened: selected,
                dimmed: hasSel && !selected,
            });
        }
        polylines.push(...dayData.polylines);
    }

    return { stops, polylines, navUrl: undefined, missingCoords };
}

/** 將具備經緯度的地點等比例投影至指定寬高容器內，用於沒有 Maps JS 金鑰時的後備地圖。 */
export function projectStopsToBox(
    stops: MapStop[],
    width: number,
    height: number,
    pad = 36,
    padTop?: number,
): ProjectedPin[] {
    if (width <= 0 || height <= 0) return [];
    const valid = stops.filter((s): s is MapStop & { lat: number; lng: number } => hasCoords(s));
    if (!valid.length) return [];

    // 每一邊的留白最多是四分之一；上面另外指定時最多是一半，所以很矮的地圖也有地方畫
    const safePadX = Math.min(pad, width * 0.25);
    const safePadY = Math.min(pad, height * 0.25);
    const safePadTop = padTop === undefined ? safePadY : Math.min(padTop, height * 0.5);
    const innerW = Math.max(1, width - safePadX * 2);
    const innerH = Math.max(1, height - safePadTop - safePadY);
    const center = { x: safePadX + innerW / 2, y: safePadTop + innerH / 2 };

    if (valid.length === 1) {
        return [{ stop: valid[0], ...center }];
    }

    const avgLat = valid.reduce((sum, s) => sum + s.lat, 0) / valid.length;
    const cosLat = Math.max(0.15, Math.cos((avgLat * Math.PI) / 180));

    const pts = valid.map((stop) => ({
        stop,
        px: stop.lng * cosLat,
        py: -stop.lat,
    }));

    const minX = Math.min(...pts.map((p) => p.px));
    const maxX = Math.max(...pts.map((p) => p.px));
    const minY = Math.min(...pts.map((p) => p.py));
    const maxY = Math.max(...pts.map((p) => p.py));

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    if (spanX < 1e-9 && spanY < 1e-9) {
        return pts.map(({ stop }) => ({ stop, ...center }));
    }

    const scale = Math.min(
        spanX > 1e-9 ? innerW / spanX : Infinity,
        spanY > 1e-9 ? innerH / spanY : Infinity,
    );
    const usedW = spanX * scale;
    const usedH = spanY * scale;
    const offsetX = safePadX + (innerW - usedW) / 2;
    const offsetY = safePadTop + (innerH - usedH) / 2;

    return pts.map(({ stop, px, py }) => ({
        stop,
        x: offsetX + (px - minX) * scale,
        y: offsetY + (py - minY) * scale,
    }));
}

/** 圓點和上面的按鈕至少離多遠（px） */
const BUTTON_GAP = 4;

/** 圓點都要在按鈕下面時，上面的留白。buttonBottom 是按鈕下緣離地圖上緣的距離，pinSize 是最大的圓點 */
export const padBelowButton = (buttonBottom: number, pinSize: number) => buttonBottom + BUTTON_GAP + pinSize / 2;

/** 比這個近的地點疊成一疊（px） */
const PILE_DIST = 10;
/** 一疊裡，下面每一層往右下移的距離（px） */
const PILE_STEP = 5;
/** 最上面的地點下面，最多看得到幾層 */
const PILE_LAYERS = 2;

/** 一疊裡看得到的一個圓點 */
export interface PileLayer {
    stop: MapStop;
    size: number;
    /** 左上角離最上面那個圓點左上角的距離（x 和 y 相同） */
    offset: number;
    /** 和全部圓點的上下順序，越大越上面 */
    z: number;
}

/** 位置幾乎相同的地點疊成一疊；沒有重疊的地點是只有一個的一疊 */
export interface MapPile {
    /** 選到的地點改變時不變 */
    key: string;
    /** 整疊的地點，依行程順序 */
    stops: MapStop[];
    top: MapStop;
    /** 點一下要打開的地點：先是最上面的，已經打開時是行程順序的下一個，最後回到第一個 */
    next: MapStop;
    /** 看得到的圓點，由下往上 */
    layers: PileLayer[];
    /** 整疊的左上角和大小 */
    x: number;
    y: number;
    size: number;
}

export interface MapPinLayout {
    raw: ProjectedPin[];
    /** 依行程順序 */
    piles: MapPile[];
}

/** 疊放的順序，小的在上面：選到的、主題色的、沒有變灰的；相同時依行程順序 */
const stackRank = (s: MapStop) => (s.selected ? 0 : s.hot ? 1 : s.dimmed ? 3 : 2);

/** 已經換算成像素的地點：位置幾乎相同的疊成一疊，下面的圓點往右下露出邊緣。Google 地圖和後備地圖共用。 */
export function stackPins(raw: ProjectedPin[], sizeOf: (stop: MapStop) => number): MapPile[] {
    // 依行程順序分疊，不看選到哪一個，所以輪流打開的順序不會改變
    const groups: { key: string; pins: ProjectedPin[] }[] = [];
    raw.forEach((p, i) => {
        const near = groups.find((g) => Math.hypot(g.pins[0].x - p.x, g.pins[0].y - p.y) < PILE_DIST);
        if (near) near.pins.push(p);
        else groups.push({ key: String(i), pins: [p] });
    });

    const piles = groups.map(({ key, pins }): MapPile => {
        const [top, ...under] = [...pins].sort((a, b) => stackRank(a.stop) - stackRank(b.stop));
        const topSize = sizeOf(top.stop);
        const layers = [
            { stop: top.stop, size: topSize, offset: 0, z: 0 },
            ...under.slice(0, PILE_LAYERS).map(({ stop }, i) => {
                const size = sizeOf(stop);
                // 圓點比上面的小時多移一點，露出的邊緣才會一樣寬
                const shift = PILE_STEP * (i + 1) + (topSize - size) / (2 * Math.SQRT2);
                return { stop, size, offset: (topSize - size) / 2 + shift, z: 0 };
            }),
        ];
        const opened = pins.findIndex((p) => p.stop.opened);
        return {
            key,
            stops: pins.map((p) => p.stop),
            top: top.stop,
            next: opened < 0 ? top.stop : pins[(opened + 1) % pins.length].stop,
            layers: layers.reverse(),
            x: top.x - topSize / 2,
            y: top.y - topSize / 2,
            size: Math.max(...layers.map((l) => l.offset + l.size)),
        };
    });
    // 每一疊最上面的圓點都在全部的下層上面，下層才不會蓋住旁邊的地點
    [...piles]
        .sort((a, b) => stackRank(b.top) - stackRank(a.top) || piles.indexOf(b) - piles.indexOf(a))
        .forEach((pile, i) => {
            for (const l of pile.layers) l.z = l.stop === pile.top ? piles.length + i : i;
        });

    return piles;
}

/** 沒有金鑰時的後備地圖：依經緯度放進指定的寬高，再疊成一疊一疊。 */
export function layoutMapPins(
    stops: MapStop[],
    width: number,
    height: number,
    opts: { pad?: number; padTop?: number; size: (stop: MapStop) => number },
): MapPinLayout {
    const raw = projectStopsToBox(stops, width, height, opts.pad, opts.padTop);
    return { raw, piles: stackPins(raw, opts.size) };
}
