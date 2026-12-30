// Google Routes API v2 與 Places API (New) 的純邏輯與 SSRF 安全解析，供 Worker 與單元測試共用。
import type { Category, StepMode, TravelStep } from "../src/lib/schema";
import { formatMoney } from "../src/lib/split";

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

export type RouteSource = "google" | "navitime";

export interface ComputedRoute {
    minutes: number;
    distance?: number;
    depart?: string;
    arrive?: string;
    steps?: TravelStep[];
    source?: RouteSource;
}

export interface RawNavitimePoint {
    type: "point";
    name?: string;
    node_id?: string;
    node_types?: string[];
    coord?: { lat?: number; lon?: number };
}

export interface RawNavitimeMove {
    type: "move" | "transport";
    move?: string;
    line_name?: string;
    from_time?: string;
    to_time?: string;
    time?: number;
    distance?: number;
    transport?: {
        type?: string;
        name?: string;
        destination?: { name?: string; id?: string };
        fare?: { unit_0?: number; ticket?: number };
    };
}

export type RawNavitimeSection = RawNavitimePoint | RawNavitimeMove | { type?: string };

export interface RawNavitimeResponse {
    items?: {
        summary?: {
            time?: number;
            distance?: number;
            move?: {
                time?: number;
                distance?: number;
                fare?: { unit_0?: number; ticket?: number };
            };
        };
        sections?: RawNavitimeSection[];
    }[];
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
    displayName?: { text?: string; languageCode?: string };
    formattedAddress?: string;
    postalAddress?: { regionCode?: string };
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

// Text Search 僅請求 Pro Tier 欄位（places.postalAddress 同屬 Pro Tier，不請求 regularOpeningHours 避免觸發 Enterprise 計費）
export const PLACES_SEARCH_FIELD_MASK = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.postalAddress",
    "places.location",
    "places.primaryType",
    "places.googleMapsUri",
].join(",");

export const PLACE_DETAIL_FIELD_MASK = [
    "id",
    "displayName",
    "formattedAddress",
    "postalAddress",
    "location",
    "primaryType",
    "googleMapsUri",
    "regularOpeningHours.weekdayDescriptions",
].join(",");

export const PLACE_TEXT_DETAIL_FIELD_MASK = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.postalAddress",
    "places.location",
    "places.primaryType",
    "places.googleMapsUri",
    "places.regularOpeningHours.weekdayDescriptions",
].join(",");

export const PLACE_LOCAL_NAME_FIELD_MASK = "displayName,formattedAddress";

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

// ── 日本範圍判斷與 NAVITIME RapidAPI（route_transit）備援解析 ──

export function isInJapan(lat: number, lng: number): boolean {
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= 24.0 &&
        lat <= 46.0 &&
        lng >= 122.5 &&
        lng <= 154.0
    );
}

/** 將 epoch 毫秒格式化成 JST 本地時間字串 YYYY-MM-DDTHH:mm:ss（不含時區位移） */
export function formatJstLocalTime(epochMs: number): string {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    }).formatToParts(new Date(epochMs));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const hh = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")}T${hh}:${get("minute")}:${get("second")}`;
}

const SUBWAY_LINE_RE = /地下鉄|メトロ|都営|市営地下鉄|Osaka\s*Metro/i;
const NAVITIME_TRAIN_TYPE_MAP: Record<string, string> = {
    rapid_train: "快速",
    express_train: "急行",
    limited_express: "特急",
    liner: "ライナー",
};

function cleanNavitimeStopName(raw?: string): string | undefined {
    const name = raw?.trim();
    if (!name) return undefined;
    const low = name.toLowerCase();
    if (low === "start" || low === "goal") return undefined;
    return name;
}

function mapNavitimeStepMode(moveKind: string, line?: string): StepMode {
    if (moveKind === "walk") return "walk";
    if (moveKind === "superexpress_train" || (line && line.includes("新幹線"))) return "shinkansen";
    if (moveKind === "subway" || (line && SUBWAY_LINE_RE.test(line))) return "subway";
    if (moveKind === "bus" || moveKind === "local_bus" || moveKind === "highway_bus" || moveKind === "shuttle_bus") {
        return "bus";
    }
    if (moveKind === "taxi") return "taxi";
    if (moveKind === "domestic_flight" || moveKind === "flight") return "flight";
    return "train";
}

interface NavitimeParsedEntry {
    step: TravelStep;
    fromTime?: string;
    toTime?: string;
}

/** 將 NAVITIME RapidAPI /route_transit 回應轉為行程用的 ComputedRoute（不含時刻表 depart/arrive） */
export function parseNavitimeRoute(raw: RawNavitimeResponse | null | undefined): ComputedRoute | null {
    const item = raw?.items?.[0];
    if (!item) return null;

    const sections = item.sections ?? [];
    const rawParsed: NavitimeParsedEntry[] = [];

    for (let i = 0; i < sections.length; i++) {
        const sec = sections[i];
        if (!sec || (sec.type !== "move" && sec.type !== "transport")) continue;
        const s = sec as RawNavitimeMove;
        const moveKind = (s.move || s.transport?.type || "").toLowerCase();
        const line = (s.line_name || s.transport?.name || "").trim() || undefined;
        const mode = mapNavitimeStepMode(moveKind, line);

        let minutes: number | undefined;
        if (typeof s.time === "number" && Number.isFinite(s.time) && s.time > 0) {
            minutes = Math.round(s.time);
        } else if (s.from_time && s.to_time) {
            const diff = Math.round((Date.parse(s.to_time) - Date.parse(s.from_time)) / 60_000);
            if (Number.isFinite(diff) && diff > 0) minutes = diff;
        }
        if (mode === "walk" && (!minutes || minutes <= 0)) continue;

        const mappedType = NAVITIME_TRAIN_TYPE_MAP[moveKind];
        const trainType = mappedType && (!line || !line.includes(mappedType)) ? mappedType : undefined;

        let from: string | undefined;
        let to: string | undefined;
        if (mode !== "walk") {
            const prevSec = sections[i - 1];
            const nextSec = sections[i + 1];
            if (prevSec?.type === "point") from = cleanNavitimeStopName((prevSec as RawNavitimePoint).name);
            if (nextSec?.type === "point") to = cleanNavitimeStopName((nextSec as RawNavitimePoint).name);
        }

        const destName = s.transport?.destination?.name?.trim();
        const fareRaw = s.transport?.fare?.unit_0 ?? s.transport?.fare?.ticket;
        const fare = typeof fareRaw === "number" && Number.isFinite(fareRaw) && fareRaw > 0 ? Math.round(fareRaw) : undefined;
        const noteParts = [
            destName ? `往 ${destName}` : "",
            fare !== undefined ? `約 ${formatMoney(fare, "JPY")}` : "",
        ].filter(Boolean);

        const step: TravelStep = {
            mode,
            ...(minutes !== undefined ? { minutes } : {}),
            ...(line && mode !== "walk" ? { line } : {}),
            ...(trainType && mode !== "walk" ? { trainType } : {}),
            ...(from ? { from } : {}),
            ...(to ? { to } : {}),
            ...(noteParts.length && mode !== "walk" ? { note: noteParts.join("・") } : {}),
        };
        rawParsed.push({ step, fromTime: s.from_time, toTime: s.to_time });
    }

    // 合併兩段乘車之間 10 分鐘以內的轉乘步行
    const entries: NavitimeParsedEntry[] = [];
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

    // 相鄰兩段皆為乘車且尚未指定銜接時，判斷為直通運轉或轉乘
    for (let i = 1; i < entries.length; i++) {
        const prev = entries[i - 1];
        const cur = entries[i];
        if (prev.step.mode === "walk" || cur.step.mode === "walk") continue;
        if (cur.step.link) continue;
        const station = prev.step.to || cur.step.from;
        const sameStation = !!(prev.step.to && cur.step.from && prev.step.to === cur.step.from);
        let gapMin: number | undefined;
        if (prev.toTime && cur.fromTime) {
            const pMs = Date.parse(prev.toTime);
            const cMs = Date.parse(cur.fromTime);
            if (Number.isFinite(pMs) && Number.isFinite(cMs)) {
                gapMin = Math.round((cMs - pMs) / 60_000);
            }
        }
        const sameTime = !!(prev.toTime && cur.fromTime && prev.toTime === cur.fromTime) || gapMin === 0;
        if (RAIL_DIRECT_SET.has(prev.step.mode) && RAIL_DIRECT_SET.has(cur.step.mode) && sameStation && sameTime) {
            cur.step.link = { kind: "direct", ...(station ? { station } : {}) };
            continue;
        }
        cur.step.link = {
            kind: "transfer",
            ...(station ? { station } : {}),
            ...(gapMin !== undefined && gapMin > 0 ? { minutes: gapMin } : {}),
        };
    }

    const steps = entries.map((e) => e.step);
    let minutes = 0;
    if (steps.length > 0) {
        minutes = steps.reduce((sum, st) => {
            const linkMin = st.link?.kind === "transfer" && st.link.minutes && st.link.minutes > 0 ? st.link.minutes : 0;
            return sum + (st.minutes ?? 0) + linkMin;
        }, 0);
    } else {
        const summaryMin = item.summary?.move?.time ?? item.summary?.time;
        if (typeof summaryMin === "number" && Number.isFinite(summaryMin) && summaryMin > 0) {
            minutes = Math.round(summaryMin);
        }
    }
    if (!(minutes > 0)) return null;

    const rawDist = item.summary?.move?.distance ?? item.summary?.distance;
    const distance = typeof rawDist === "number" && Number.isFinite(rawDist) && rawDist > 0 ? Math.round(rawDist) : undefined;

    return {
        minutes,
        ...(distance !== undefined ? { distance } : {}),
        ...(steps.length ? { steps } : {}),
        source: "navitime",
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

// ── Google Places API (New) 正規化與當地語言判斷 ──

const REGION_LOCAL_LANGUAGE: Record<string, string> = {
    JP: "ja",
    TW: "zh-TW",
    HK: "zh-HK",
    MO: "zh-HK",
    CN: "zh-CN",
    KR: "ko",
    TH: "th",
    VN: "vi",
    ID: "id",
    MY: "ms",
    FR: "fr",
    DE: "de",
    AT: "de",
    CH: "de",
    IT: "it",
    ES: "es",
    PT: "pt",
    NL: "nl",
    SE: "sv",
    NO: "no",
    DK: "da",
    FI: "fi",
    PL: "pl",
    CZ: "cs",
    HU: "hu",
    GR: "el",
    TR: "tr",
    RU: "ru",
    US: "en",
    GB: "en",
    CA: "en",
    AU: "en",
    NZ: "en",
    SG: "en",
    IE: "en",
    PH: "en",
};

export function localLanguageForRegion(regionCode?: string): string | undefined {
    const code = regionCode?.trim().toUpperCase();
    if (!code) return undefined;
    return REGION_LOCAL_LANGUAGE[code];
}

export function inferLocalLanguageFromCoords(lat?: number, lng?: number): string | undefined {
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return undefined;
    }
    if ((lat >= 30.0 && lat <= 46.0 && lng >= 130.0 && lng <= 154.0) || (lat >= 24.0 && lat < 33.0 && lng >= 122.5 && lng <= 132.0)) {
        return "ja";
    }
    if (lat >= 21.8 && lat <= 25.4 && lng >= 119.3 && lng <= 122.1) {
        return "zh-TW";
    }
    if (lat >= 33.1 && lat <= 38.7 && lng >= 124.5 && lng < 129.8) {
        return "ko";
    }
    return undefined;
}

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
