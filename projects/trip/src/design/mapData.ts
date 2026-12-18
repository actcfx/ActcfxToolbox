// 地圖顯示資料轉換：把 TripDoc（與拖曳預覽用的 Day）整理成真實座標標記、折線、導航連結與後備投影座標。
import type { Place, TravelMode, TripDoc } from "../lib/schema";
import { appleMapsUrl, dayRouteUrl, directionsUrl, mapsPlaceUrl } from "../lib/links";
import { formatDayLabel } from "./docAdapter";
import { hotelsOf, stopsOf } from "./timeline";
import type { Day } from "./sample";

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
    dimmed: boolean;
    hot?: boolean;
    mapsUrl: string;
    appleUrl: string;
    navUrl: string;
}

export interface MapPolyline {
    dayIndex: number;
    points: { lat: number; lng: number }[];
}

export interface MapDataset {
    stops: MapStop[];
    polylines: MapPolyline[];
    navUrl?: string;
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
}

interface RawStopEntry {
    id: string;
    name: string;
    place: Place;
    mode: TravelMode;
}

export function buildDayMapData(
    doc: TripDoc,
    dayIndex: number,
    opts?: { selectedId?: string; hot?: boolean; designDay?: Day },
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
    const addHotel = (place: Place, displayName: string, id: string) => {
        const clean = displayName.replace(/^(入住|退房)\s*/, "").trim() || place.name;
        const found = hotelGroups.find(
            (h) => (place.id && h.place.id === place.id) || h.name === clean,
        );
        if (found) {
            if (!found.ids.includes(id)) found.ids.push(id);
        } else {
            hotelGroups.push({ name: clean, ids: [id], place });
        }
    };

    const rawStops: RawStopEntry[] = [];
    let morningPlace: Place | undefined;
    let eveningPlace: Place | undefined;
    let backMode: TravelMode = "transit";

    if (opts?.designDay) {
        const dd = opts.designDay;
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
            for (const id of h.ids) addHotel(p, h.name, id);
        }
        if (dd.back?.name) {
            eveningPlace = resolvePlaceForStop(doc, schemaDay?.back?.place, dd.back.name);
            backMode = toTravelMode(dd.back.mode ?? schemaDay?.back?.travel?.mode);
            addHotel(eveningPlace, dd.back.name, "hotel-pm");
        }
        for (const it of stopsOf(dd)) {
            const schemaIt = schemaDay?.items.find((x) => x.id === it.id);
            const p = resolvePlaceForStop(doc, schemaIt?.place, it.place || it.name);
            const mode = toTravelMode(schemaIt?.travel?.mode ?? it.travel.split(" ")[0]);
            rawStops.push({ id: it.id, name: it.name, place: p, mode });
        }
    } else if (schemaDay) {
        morningPlace = inferMorningHotelPlace(doc, dayIndex);
        if (morningPlace) {
            addHotel(morningPlace, schemaDay.startName || morningPlace.name, "hotel-am");
        }
        for (const it of schemaDay.items) {
            if (it.kind === "checkin") {
                const p = resolvePlaceForStop(doc, it.place, it.title || "飯店");
                addHotel(p, it.title || p.name, it.id);
                continue;
            }
            if (it.kind === "checkout") continue;
            const p = resolvePlaceForStop(doc, it.place, it.title || "行程");
            rawStops.push({
                id: it.id,
                name: it.title || p.name,
                place: p,
                mode: toTravelMode(it.travel?.mode),
            });
        }
        if (schemaDay.back) {
            eveningPlace = resolvePlaceForStop(doc, schemaDay.back.place, schemaDay.back.name || "飯店");
            backMode = toTravelMode(schemaDay.back.travel?.mode);
            addHotel(eveningPlace, schemaDay.back.name || eveningPlace.name, "hotel-pm");
        }
    }

    const orderedPlaces: Place[] = [];
    if (morningPlace) orderedPlaces.push(morningPlace);
    for (const s of rawStops) orderedPlaces.push(s.place);
    if (eveningPlace) orderedPlaces.push(eveningPlace);

    const stops: MapStop[] = [];
    for (const h of hotelGroups) {
        const selected = hasSel && h.ids.includes(selectedId);
        const mapsUrl = mapsPlaceUrl(h.place);
        let navUrl = mapsUrl;
        if (h.ids.includes("hotel-pm") && rawStops.length > 0) {
            navUrl = directionsUrl(rawStops[rawStops.length - 1].place, h.place, backMode);
        }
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
            dimmed: hasSel && !selected,
            hot: hot && selected,
            mapsUrl,
            appleUrl: appleMapsUrl(h.place),
            navUrl,
        });
    }

    let prevPlace = morningPlace;
    rawStops.forEach((s, i) => {
        const selected = hasSel && s.id === selectedId;
        const mapsUrl = mapsPlaceUrl(s.place);
        const navUrl = prevPlace ? directionsUrl(prevPlace, s.place, s.mode) : mapsUrl;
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
            dimmed: hasSel && !selected,
            hot: hot && selected,
            mapsUrl,
            appleUrl: appleMapsUrl(s.place),
            navUrl,
        });
        prevPlace = s.place;
    });

    const routePts = orderedPlaces.filter(hasCoords).map((p) => ({ lat: p.lat, lng: p.lng }));
    const polylines: MapPolyline[] = routePts.length >= 2 ? [{ dayIndex, points: routePts }] : [];

    const selectedStop = hasSel ? stops.find((s) => s.selected) : undefined;
    const navUrl = selectedStop
        ? selectedStop.navUrl
        : orderedPlaces.length >= 2
          ? dayRouteUrl(orderedPlaces)
          : orderedPlaces.length === 1
            ? mapsPlaceUrl(orderedPlaces[0])
            : undefined;

    const missingCoords = stops.filter((s) => !hasCoords(s)).length;
    return { stops, polylines, navUrl, missingCoords };
}

export function buildOverviewMapData(
    doc: TripDoc,
    mapDay: number,
    opts?: { selectedDay?: number; selectedId?: string },
): MapDataset {
    if (mapDay >= 0 && mapDay < doc.days.length) {
        return buildDayMapData(doc, mapDay, {
            selectedId: opts?.selectedDay === mapDay ? opts.selectedId : undefined,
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
): ProjectedPin[] {
    if (width <= 0 || height <= 0) return [];
    const valid = stops.filter((s): s is MapStop & { lat: number; lng: number } => hasCoords(s));
    if (!valid.length) return [];

    if (valid.length === 1) {
        return [{ stop: valid[0], x: width / 2, y: height / 2 }];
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
        return pts.map(({ stop }) => ({ stop, x: width / 2, y: height / 2 }));
    }

    const safePadX = Math.min(pad, width * 0.25);
    const safePadY = Math.min(pad, height * 0.25);
    const innerW = Math.max(1, width - safePadX * 2);
    const innerH = Math.max(1, height - safePadY * 2);
    const scale = Math.min(
        spanX > 1e-9 ? innerW / spanX : Infinity,
        spanY > 1e-9 ? innerH / spanY : Infinity,
    );
    const usedW = spanX * scale;
    const usedH = spanY * scale;
    const offsetX = safePadX + (innerW - usedW) / 2;
    const offsetY = safePadY + (innerH - usedH) / 2;

    return pts.map(({ stop, px, py }) => ({
        stop,
        x: offsetX + (px - minX) * scale,
        y: offsetY + (py - minY) * scale,
    }));
}

export interface LayoutPin {
    stop: MapStop;
    x: number;
    y: number;
    anchorX: number;
    anchorY: number;
    nudged: boolean;
    clusterKey?: string;
}

export interface MapCluster {
    key: string;
    x: number;
    y: number;
    stops: MapStop[];
    expanded: boolean;
    hasSelected: boolean;
    hasHot: boolean;
    allDimmed: boolean;
}

export interface MapPinLayout {
    raw: ProjectedPin[];
    pins: LayoutPin[];
    clusters: MapCluster[];
}

export interface PinLayoutOptions {
    pad?: number;
    minDist?: number;
    clusterMinSize?: number;
    expandedClusterKey?: string | null;
}

/** 計算無金鑰後備地圖的標記排版：小群組重疊自動環狀推開，大群組收合為可點擊展開的群聚圓點。 */
export function layoutMapPins(
    stops: MapStop[],
    width: number,
    height: number,
    opts?: PinLayoutOptions,
): MapPinLayout {
    const pad = opts?.pad ?? 36;
    const minDist = opts?.minDist ?? 36;
    const clusterMinSize = opts?.clusterMinSize ?? 4;
    const raw = projectStopsToBox(stops, width, height, pad);
    if (!raw.length) return { raw, pins: [], clusters: [] };

    const safePad = Math.min(pad, width * 0.16, height * 0.16);
    const minX = safePad;
    const maxX = Math.max(safePad, width - safePad);
    const minY = safePad;
    const maxY = Math.max(safePad, height - safePad);
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

    // 以 minDist 距離建立連通分量，識別重疊點群組
    const visited = new Uint8Array(raw.length);
    const components: number[][] = [];
    for (let i = 0; i < raw.length; i++) {
        if (visited[i]) continue;
        visited[i] = 1;
        const queue = [i];
        const comp: number[] = [];
        while (queue.length) {
            const cur = queue.shift()!;
            comp.push(cur);
            for (let j = 0; j < raw.length; j++) {
                if (visited[j]) continue;
                const d = Math.hypot(raw[cur].x - raw[j].x, raw[cur].y - raw[j].y);
                if (d < minDist) {
                    visited[j] = 1;
                    queue.push(j);
                }
            }
        }
        components.push(comp);
    }

    const pins: LayoutPin[] = [];
    const clusters: MapCluster[] = [];

    for (const comp of components) {
        if (comp.length === 1) {
            const p = raw[comp[0]];
            pins.push({
                stop: p.stop,
                x: p.x,
                y: p.y,
                anchorX: p.x,
                anchorY: p.y,
                nudged: false,
            });
            continue;
        }

        const compPoints = comp.map((idx) => raw[idx]);
        const compStops = compPoints.map((p) => p.stop);
        const rawCx = compPoints.reduce((sum, p) => sum + p.x, 0) / compPoints.length;
        const rawCy = compPoints.reduce((sum, p) => sum + p.y, 0) / compPoints.length;
        const cx = clamp(rawCx, minX, maxX);
        const cy = clamp(rawCy, minY, maxY);

        if (comp.length >= clusterMinSize) {
            const key = "c:" + compStops.map((s) => `${s.dayIndex}:${s.id}`).sort().join("|");
            const hasSelected = compStops.some((s) => s.selected);
            const hasHot = compStops.some((s) => !!s.hot);
            const allDimmed = compStops.every((s) => s.dimmed);
            const expanded = opts?.expandedClusterKey === key || hasSelected || hasHot;
            clusters.push({
                key,
                x: cx,
                y: cy,
                stops: compStops,
                expanded,
                hasSelected,
                hasHot,
                allDimmed,
            });
            if (expanded) {
                const count = comp.length;
                const radius = Math.max(minDist * 1.15, (minDist * count) / (2 * Math.PI) + 4);
                for (let k = 0; k < count; k++) {
                    const angle = -Math.PI / 2 + (2 * Math.PI * k) / count;
                    const x = clamp(cx + Math.cos(angle) * radius, minX, maxX);
                    const y = clamp(cy + Math.sin(angle) * radius, minY, maxY);
                    pins.push({
                        stop: compPoints[k].stop,
                        x,
                        y,
                        anchorX: cx,
                        anchorY: cy,
                        nudged: true,
                        clusterKey: key,
                    });
                }
            }
            continue;
        }

        // 2 到 clusterMinSize - 1 個重疊點：依相對質心的方位排序後均勻環狀展開
        const ordered = compPoints
            .map((p, idx) => {
                const dx = p.x - rawCx;
                const dy = p.y - rawCy;
                const dist = Math.hypot(dx, dy);
                return { p, idx, angle: dist > 1e-6 ? Math.atan2(dy, dx) : NaN };
            })
            .sort((a, b) => {
                if (Number.isNaN(a.angle) && Number.isNaN(b.angle)) return a.idx - b.idx;
                if (Number.isNaN(a.angle)) return 1;
                if (Number.isNaN(b.angle)) return -1;
                return a.angle - b.angle || a.idx - b.idx;
            });

        const count = ordered.length;
        const radius = minDist / (2 * Math.sin(Math.PI / count)) + 3;
        const startAngle = Number.isNaN(ordered[0].angle) ? -Math.PI / 2 : ordered[0].angle;
        for (let k = 0; k < count; k++) {
            const p = ordered[k].p;
            const angle = startAngle + (2 * Math.PI * k) / count;
            const x = clamp(cx + Math.cos(angle) * radius, minX, maxX);
            const y = clamp(cy + Math.sin(angle) * radius, minY, maxY);
            pins.push({
                stop: p.stop,
                x,
                y,
                anchorX: p.x,
                anchorY: p.y,
                nudged: Math.hypot(x - p.x, y - p.y) > 4,
            });
        }
    }

    // 確定性成對排斥，確保展開後或鄰近圓點之間彼此距離至少達 minDist
    for (let iter = 0; iter < 18; iter++) {
        let moved = false;
        for (let i = 0; i < pins.length; i++) {
            for (let j = i + 1; j < pins.length; j++) {
                const a = pins[i];
                const b = pins[j];
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let d = Math.hypot(dx, dy);
                if (d >= minDist) continue;
                moved = true;
                if (d < 1e-4) {
                    const ang = (i + 1) * 2.39996;
                    dx = Math.cos(ang);
                    dy = Math.sin(ang);
                    d = 1;
                }
                const push = (minDist - d) / 2 + 0.5;
                const ux = dx / d;
                const uy = dy / d;
                a.x = clamp(a.x - ux * push, minX, maxX);
                a.y = clamp(a.y - uy * push, minY, maxY);
                b.x = clamp(b.x + ux * push, minX, maxX);
                b.y = clamp(b.y + uy * push, minY, maxY);
            }
        }
        if (!moved) break;
    }

    for (const p of pins) {
        if (!p.clusterKey) {
            p.nudged = Math.hypot(p.x - p.anchorX, p.y - p.anchorY) > 4;
        }
    }

    return { raw, pins, clusters };
}
