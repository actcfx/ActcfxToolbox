// Google Routes API v2 與 Places API (New) 的純邏輯與 SSRF 安全解析，供 Worker 與單元測試共用。
import type { Category, StepMode, TravelStep } from "../src/lib/schema";

export interface PlaceCandidate {
    googlePlaceId: string;
    name: string;
    address?: string;
    lat?: number;
    lng?: number;
    category?: Category;
    openHours?: string;
    url?: string;
}

export interface ComputedRoute {
    minutes: number;
    distance?: number;
    depart?: string;
    arrive?: string;
    steps?: TravelStep[];
}

export interface RawRouteStep {
    travelMode?: string;
    staticDuration?: string;
    distanceMeters?: number;
    transitDetails?: {
        stopDetails?: {
            departureStop?: { name?: string };
            arrivalStop?: { name?: string };
            departureTime?: string;
            arrivalTime?: string;
        };
        transitLine?: {
            name?: string;
            nameShort?: string;
            vehicle?: { type?: string };
        };
        headsign?: string;
        stopCount?: number;
    };
}

export interface RawGooglePlace {
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    primaryType?: string;
    googleMapsUri?: string;
    regularOpeningHours?: { weekdayDescriptions?: string[] };
}

export const TRANSIT_ROUTE_FIELD_MASK = [
    "routes.duration",
    "routes.distanceMeters",
    "routes.legs.steps.travelMode",
    "routes.legs.steps.staticDuration",
    "routes.legs.steps.distanceMeters",
    "routes.legs.steps.transitDetails.stopDetails",
    "routes.legs.steps.transitDetails.transitLine.name",
    "routes.legs.steps.transitDetails.transitLine.nameShort",
    "routes.legs.steps.transitDetails.transitLine.vehicle.type",
    "routes.legs.steps.transitDetails.headsign",
    "routes.legs.steps.transitDetails.stopCount",
].join(",");

// Text Search 僅請求 Pro Tier 欄位（不請求 regularOpeningHours，避免觸發 Enterprise 計費）
export const PLACES_SEARCH_FIELD_MASK = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.location",
    "places.primaryType",
    "places.googleMapsUri",
].join(",");

export const PLACE_DETAIL_FIELD_MASK = [
    "id",
    "displayName",
    "formattedAddress",
    "location",
    "primaryType",
    "googleMapsUri",
    "regularOpeningHours.weekdayDescriptions",
].join(",");

export const PLACE_TEXT_DETAIL_FIELD_MASK = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.location",
    "places.primaryType",
    "places.googleMapsUri",
    "places.regularOpeningHours.weekdayDescriptions",
].join(",");

export function mapVehicleTypeToStepMode(vehicleType?: string): StepMode {
    switch (vehicleType) {
        case "HIGH_SPEED_TRAIN":
            return "shinkansen";
        case "SUBWAY":
        case "METRO_RAIL":
            return "subway";
        case "COMMUTER_TRAIN":
        case "HEAVY_RAIL":
        case "MONORAIL":
        case "TRAM":
        case "CABLE_CAR":
        case "FUNICULAR":
        case "GONDOLA_LIFT":
            return "train";
        case "LONG_DISTANCE_TRAIN":
        case "RAIL":
            return "rail";
        case "BUS":
        case "INTERCITY_BUS":
        case "TROLLEYBUS":
            return "bus";
        case "SHARE_TAXI":
            return "taxi";
        default:
            return "train";
    }
}

export function formatIsoToHHMM(iso: string | undefined, timezone = "Asia/Tokyo"): string | undefined {
    if (!iso) return undefined;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return undefined;
    const safeFormat = (tz: string) => {
        const s = new Intl.DateTimeFormat("en-GB", {
            timeZone: tz,
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        }).format(new Date(ms));
        return s.startsWith("24:") ? `00:${s.slice(3)}` : s;
    };
    try {
        return safeFormat(timezone);
    } catch {
        return safeFormat("Asia/Tokyo");
    }
}

function parseStaticSec(dur?: string): number {
    if (!dur) return 0;
    const n = parseInt(dur, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

const RAIL_DIRECT_SET = new Set<StepMode>(["train", "subway"]);

interface ParsedEntry {
    step: TravelStep;
    departIso?: string;
    arriveIso?: string;
}

/** 將 Google Routes API v2 的 legs[0].steps 轉成行程用的 TravelStep[] 與起訖時間 */
export function parseRoutesSteps(
    rawSteps: RawRouteStep[] | undefined,
    timezone = "Asia/Tokyo",
): { steps: TravelStep[]; depart?: string; arrive?: string } {
    if (!rawSteps?.length) return { steps: [] };

    const rawParsed: ParsedEntry[] = [];
    for (const s of rawSteps) {
        const sec = parseStaticSec(s.staticDuration);
        if (s.transitDetails) {
            const td = s.transitDetails;
            const sd = td.stopDetails;
            const departIso = sd?.departureTime;
            const arriveIso = sd?.arrivalTime;
            const depart = formatIsoToHHMM(departIso, timezone);
            const arrive = formatIsoToHHMM(arriveIso, timezone);
            let minutes = sec > 0 ? Math.max(1, Math.round(sec / 60)) : undefined;
            if (minutes === undefined && departIso && arriveIso) {
                const diff = Math.round((Date.parse(arriveIso) - Date.parse(departIso)) / 60_000);
                if (Number.isFinite(diff) && diff > 0) minutes = diff;
            }
            const line = td.transitLine?.name?.trim() || td.transitLine?.nameShort?.trim() || undefined;
            const from = sd?.departureStop?.name?.trim() || undefined;
            const to = sd?.arrivalStop?.name?.trim() || undefined;
            const noteParts = [
                td.headsign?.trim() ? `往 ${td.headsign.trim()}` : "",
                td.stopCount && td.stopCount > 0 ? `${td.stopCount} 站` : "",
            ].filter(Boolean);
            const step: TravelStep = {
                mode: mapVehicleTypeToStepMode(td.transitLine?.vehicle?.type),
                ...(minutes !== undefined ? { minutes } : {}),
                ...(depart ? { depart } : {}),
                ...(arrive ? { arrive } : {}),
                ...(line ? { line } : {}),
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
                ...(noteParts.length ? { note: noteParts.join("・") } : {}),
            };
            rawParsed.push({ step, departIso, arriveIso });
            continue;
        }
        if (s.travelMode === "WALK" || sec > 0) {
            if (sec <= 0) continue;
            rawParsed.push({ step: { mode: "walk", minutes: Math.max(1, Math.round(sec / 60)) } });
        }
    }

    if (!rawParsed.length) return { steps: [] };

    // 合併兩段大眾運輸之間 10 分鐘以內的轉乘步行
    const entries: ParsedEntry[] = [];
    for (let i = 0; i < rawParsed.length; i++) {
        const cur = rawParsed[i];
        const prev = entries[entries.length - 1];
        const next = rawParsed[i + 1];
        if (
            cur.step.mode === "walk" &&
            (cur.step.minutes ?? 0) <= 10 &&
            prev &&
            prev.step.mode !== "walk" &&
            next &&
            next.step.mode !== "walk"
        ) {
            const station = prev.step.to || next.step.from;
            next.step.link = {
                kind: "transfer",
                ...(station ? { station } : {}),
                ...(cur.step.minutes ? { minutes: cur.step.minutes } : {}),
            };
            continue;
        }
        entries.push(cur);
    }

    // 相鄰兩段皆為大眾運輸（乘車）且尚未指定轉乘時，判斷為直通運轉或站內轉乘
    for (let i = 1; i < entries.length; i++) {
        const prev = entries[i - 1];
        const cur = entries[i];
        if (prev.step.mode === "walk" || cur.step.mode === "walk") continue;
        if (cur.step.link) continue;
        const sameStation = !!(prev.step.to && cur.step.from && prev.step.to === cur.step.from);
        const sameTime = !!(prev.step.arrive && cur.step.depart && prev.step.arrive === cur.step.depart);
        const station = prev.step.to || cur.step.from;
        if (RAIL_DIRECT_SET.has(prev.step.mode) && RAIL_DIRECT_SET.has(cur.step.mode) && sameStation && sameTime) {
            cur.step.link = { kind: "direct", ...(station ? { station } : {}) };
            continue;
        }
        let gapMin: number | undefined;
        if (prev.arriveIso && cur.departIso) {
            const d = Math.round((Date.parse(cur.departIso) - Date.parse(prev.arriveIso)) / 60_000);
            if (Number.isFinite(d) && d > 0) gapMin = d;
        }
        cur.step.link = {
            kind: "transfer",
            ...(station ? { station } : {}),
            ...(gapMin ? { minutes: gapMin } : {}),
        };
    }

    // 推算整體出發／抵達時刻（計入首尾步行時間）
    let depart: string | undefined;
    const firstTransitIdx = entries.findIndex((e) => e.departIso);
    if (firstTransitIdx >= 0) {
        let leadMin = 0;
        for (let i = 0; i < firstTransitIdx; i++) leadMin += entries[i].step.minutes ?? 0;
        const ms = Date.parse(entries[firstTransitIdx].departIso!) - leadMin * 60_000;
        depart = formatIsoToHHMM(new Date(ms).toISOString(), timezone);
    }

    let arrive: string | undefined;
    let lastTransitIdx = -1;
    for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].arriveIso) {
            lastTransitIdx = i;
            break;
        }
    }
    if (lastTransitIdx >= 0) {
        let tailMin = 0;
        for (let i = lastTransitIdx + 1; i < entries.length; i++) tailMin += entries[i].step.minutes ?? 0;
        const ms = Date.parse(entries[lastTransitIdx].arriveIso!) + tailMin * 60_000;
        arrive = formatIsoToHHMM(new Date(ms).toISOString(), timezone);
    }

    return {
        steps: entries.map((e) => e.step),
        ...(depart ? { depart } : {}),
        ...(arrive ? { arrive } : {}),
    };
}

// ── Google Maps 網址安全驗證與解析 ──

const SHORT_MAPS_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const FULL_MAPS_HOSTS = new Set([
    "maps.google.com",
    "www.google.com",
    "google.com",
    "maps.google.co.jp",
    "www.google.co.jp",
    "google.co.jp",
    "maps.google.com.tw",
    "www.google.com.tw",
    "google.com.tw",
]);

export function validateGoogleMapsUrl(raw: string): URL | null {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 2048) return null;
    let u: URL;
    try {
        u = new URL(trimmed);
    } catch {
        return null;
    }
    if (u.protocol !== "https:") return null;
    if (u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    if (host === "goo.gl") {
        return u.pathname.startsWith("/maps") ? u : null;
    }
    if (host === "maps.app.goo.gl") {
        return u.pathname.length > 1 ? u : null;
    }
    if (!FULL_MAPS_HOSTS.has(host)) return null;
    if (!host.startsWith("maps.") && !u.pathname.startsWith("/maps")) return null;
    return u;
}

export async function expandGoogleMapsUrl(
    raw: string,
    fetchImpl: typeof fetch = fetch,
    maxHops = 5,
): Promise<URL | null> {
    let cur = validateGoogleMapsUrl(raw);
    if (!cur) return null;
    let hops = 0;
    while (SHORT_MAPS_HOSTS.has(cur.hostname.toLowerCase()) && hops < maxHops) {
        const res = await fetchImpl(cur.toString(), {
            method: "GET",
            redirect: "manual",
            headers: { "user-agent": "ActcfxToolbox/1.0" },
        });
        await res.body?.cancel?.();
        if (res.status < 300 || res.status >= 400) break;
        const loc = res.headers.get("location");
        if (!loc) return null;
        let nextStr: string;
        try {
            nextStr = new URL(loc, cur).toString();
        } catch {
            return null;
        }
        const validated = validateGoogleMapsUrl(nextStr);
        if (!validated) return null;
        cur = validated;
        hops++;
    }
    if (SHORT_MAPS_HOSTS.has(cur.hostname.toLowerCase())) return null;
    return cur;
}

function safeDecode(s: string): string {
    try {
        return decodeURIComponent(s.replace(/\+/g, " ")).trim();
    } catch {
        return s.replace(/\+/g, " ").trim();
    }
}

function parseCoordPair(s: string | null | undefined): { lat: number; lng: number } | undefined {
    if (!s) return undefined;
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s);
    if (!m) return undefined;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return undefined;
    }
    return { lat, lng };
}

export function parseGoogleMapsUrl(u: URL): {
    placeId?: string;
    query?: string;
    lat?: number;
    lng?: number;
} {
    const out: { placeId?: string; query?: string; lat?: number; lng?: number } = {};
    const qPlaceId = u.searchParams.get("query_place_id")?.trim();
    if (qPlaceId && /^[A-Za-z0-9_-]{10,}$/.test(qPlaceId)) out.placeId = qPlaceId;

    const rawQ = u.searchParams.get("q") || u.searchParams.get("query") || "";
    if (!out.placeId && rawQ.startsWith("place_id:")) {
        const pid = rawQ.slice(9).trim();
        if (/^[A-Za-z0-9_-]{10,}$/.test(pid)) out.placeId = pid;
    }

    const fullPath = `${u.pathname}${u.search}${u.hash}`;
    if (!out.placeId) {
        const m1s = /!1s(ChIJ[A-Za-z0-9_-]+)/.exec(fullPath);
        if (m1s?.[1]) out.placeId = m1s[1];
    }

    // 精確圖釘座標 (!3d...!4d...) 優先於檢視中心 (@lat,lng)
    const mPin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(fullPath);
    if (mPin) {
        const p = parseCoordPair(`${mPin[1]},${mPin[2]}`);
        if (p) {
            out.lat = p.lat;
            out.lng = p.lng;
        }
    }
    if (out.lat === undefined) {
        const mAt = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(fullPath);
        if (mAt) {
            const p = parseCoordPair(`${mAt[1]},${mAt[2]}`);
            if (p) {
                out.lat = p.lat;
                out.lng = p.lng;
            }
        }
    }

    const qCoord = parseCoordPair(rawQ) ?? parseCoordPair(u.searchParams.get("ll"));
    if (out.lat === undefined && qCoord) {
        out.lat = qCoord.lat;
        out.lng = qCoord.lng;
    }

    const mPlacePath = /\/maps\/(?:place|search)\/([^/@]+)/.exec(u.pathname);
    if (mPlacePath?.[1]) {
        const decoded = safeDecode(mPlacePath[1]);
        if (decoded && !parseCoordPair(decoded)) out.query = decoded;
    } else if (rawQ && !rawQ.startsWith("place_id:") && !parseCoordPair(rawQ)) {
        out.query = rawQ.trim();
    }

    return out;
}

// ── Google Places API (New) 正規化 ──

const TYPE_MAP: [string, Category][] = [
    ["restaurant", "food"],
    ["cafe", "food"],
    ["bakery", "food"],
    ["bar", "food"],
    ["ramen", "food"],
    ["sushi", "food"],
    ["izakaya", "food"],
    ["meal", "food"],
    ["food", "food"],
    ["hotel", "hotel"],
    ["lodging", "hotel"],
    ["hostel", "hotel"],
    ["resort", "hotel"],
    ["ryokan", "hotel"],
    ["inn", "hotel"],
    ["shopping", "shop"],
    ["store", "shop"],
    ["market", "shop"],
    ["mall", "shop"],
    ["department_store", "shop"],
    ["airport", "transport"],
    ["station", "transport"],
    ["transit", "transport"],
    ["terminal", "transport"],
    ["ferry", "transport"],
    ["bus_stop", "transport"],
    ["tourist_attraction", "sight"],
    ["museum", "sight"],
    ["park", "sight"],
    ["shrine", "sight"],
    ["temple", "sight"],
    ["landmark", "sight"],
    ["castle", "sight"],
    ["aquarium", "sight"],
    ["zoo", "sight"],
    ["amusement", "sight"],
    ["observation_deck", "sight"],
    ["place_of_worship", "sight"],
];

export function mapPrimaryTypeToCategory(primaryType?: string): Category | undefined {
    if (!primaryType) return undefined;
    const low = primaryType.toLowerCase();
    for (const [needle, cat] of TYPE_MAP) {
        if (low.includes(needle)) return cat;
    }
    return undefined;
}

export function formatOpeningHours(weekdays?: string[]): string | undefined {
    if (!weekdays?.length) return undefined;
    const times = weekdays.map((line) => {
        const idx = line.search(/[:：]/);
        return idx >= 0 ? line.slice(idx + 1).trim() : line.trim();
    });
    const first = times[0];
    if (first && times.every((t) => t === first)) return first;
    return weekdays.join("\n");
}

export function normalizeGooglePlace(raw: RawGooglePlace): PlaceCandidate | undefined {
    const id = raw.id?.trim();
    const name = raw.displayName?.text?.trim();
    if (!id || !name) return undefined;
    const category = mapPrimaryTypeToCategory(raw.primaryType);
    const openHours = formatOpeningHours(raw.regularOpeningHours?.weekdayDescriptions);
    return {
        googlePlaceId: id,
        name,
        ...(raw.formattedAddress?.trim() ? { address: raw.formattedAddress.trim() } : {}),
        ...(raw.location?.latitude !== undefined && raw.location?.longitude !== undefined
            ? { lat: raw.location.latitude, lng: raw.location.longitude }
            : {}),
        ...(category ? { category } : {}),
        ...(openHours ? { openHours } : {}),
        ...(raw.googleMapsUri?.trim() ? { url: raw.googleMapsUri.trim() } : {}),
    };
}
