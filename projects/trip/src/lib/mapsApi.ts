// 前端呼叫 Google Routes 與 Places Worker 代理的用戶端工具。
import type { Category, TravelMode, TravelStep } from "./schema";
import { validateGoogleMapsUrl } from "../../worker/maps";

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

export interface RouteApiResult {
    minutes: number;
    distance?: number;
    depart?: string;
    arrive?: string;
    steps?: TravelStep[];
    source?: RouteSource;
}

export type RouteApiResponse =
    | { ok: true; route: RouteApiResult }
    | { ok: false; status: number; code?: string; error?: string };

export interface MapsConfig {
    routes: boolean;
    places: boolean;
    jpTransit?: boolean;
    offline?: boolean;
}

export interface PlaceSearchResponse {
    status: "ok" | "disabled" | "error";
    places: PlaceCandidate[];
    message?: string;
}

export interface DirectionsPoint {
    name?: string;
    address?: string;
    lat?: number;
    lng?: number;
    placeId?: string;
}

const API = `${((import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/").replace(/\/$/, "")}/api`;

let configPromise: Promise<MapsConfig> | null = null;

export function resetMapsConfigCache(): void {
    configPromise = null;
}

export function isGoogleMapsUrl(raw: string): boolean {
    return validateGoogleMapsUrl(raw) !== null;
}

export function getMapsConfig(): Promise<MapsConfig> {
    if (!configPromise) {
        configPromise = fetch(`${API}/config`)
            .then(async (r) => {
                if (r.status >= 500) {
                    // 伺服器錯誤視同暫時無法連線，不快取以便下次重試
                    configPromise = null;
                    return { routes: false, places: false, offline: true };
                }
                if (!r.ok) return { routes: false, places: false };
                const data = (await r.json()) as { routes?: boolean; places?: boolean; jpTransit?: boolean };
                return {
                    routes: !!data.routes,
                    places: !!data.places,
                    ...(data.jpTransit ? { jpTransit: true } : {}),
                };
            })
            .catch(() => {
                // 沒有網路時標記為離線且不快取，下一次再查詢
                configPromise = null;
                return { routes: false, places: false, offline: true };
            });
    }
    return configPromise;
}

export async function fetchRouteApiWithStatus(
    tripKey: string,
    body: {
        origin: { lat?: number; lng?: number; placeId?: string; address?: string };
        destination: { lat?: number; lng?: number; placeId?: string; address?: string };
        mode: Exclude<TravelMode, "flight" | "other">;
        departure?: number;
        timezone?: string;
    },
): Promise<RouteApiResponse> {
    if (!tripKey) return { ok: false, status: 0, error: "missing key" };
    try {
        const r = await fetch(`${API}/route`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-trip-key": tripKey },
            body: JSON.stringify(body),
        });
        if (!r.ok) {
            const data = (await r.json().catch(() => null)) as { code?: string; error?: string } | null;
            return {
                ok: false,
                status: r.status,
                ...(data?.code ? { code: data.code } : {}),
                ...(data?.error ? { error: data.error } : {}),
            };
        }
        return { ok: true, route: (await r.json()) as RouteApiResult };
    } catch {
        return { ok: false, status: 0, error: "network" };
    }
}

export async function fetchRouteApi(
    tripKey: string,
    body: {
        origin: { lat?: number; lng?: number; placeId?: string; address?: string };
        destination: { lat?: number; lng?: number; placeId?: string; address?: string };
        mode: Exclude<TravelMode, "flight" | "other">;
        departure?: number;
        timezone?: string;
    },
): Promise<RouteApiResult | null> {
    const res = await fetchRouteApiWithStatus(tripKey, body);
    return res.ok ? res.route : null;
}

export async function searchPlacesWithStatus(
    tripKey: string,
    query: string,
    opts?: { lat?: number; lng?: number; language?: string },
): Promise<PlaceSearchResponse> {
    if (!tripKey || !query.trim()) return { status: "disabled", places: [] };
    try {
        const r = await fetch(`${API}/place/search`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-trip-key": tripKey },
            body: JSON.stringify({
                query: query.trim(),
                ...(opts?.lat !== undefined && opts?.lng !== undefined ? { lat: opts.lat, lng: opts.lng } : {}),
                ...(opts?.language ? { language: opts.language } : {}),
            }),
        });
        if (!r.ok) {
            const message =
                r.status === 429
                    ? "搜尋請求過於頻繁或已達配額上限，請稍後再試或直接手動輸入"
                    : "搜尋失敗，請稍後再試或直接手動輸入";
            return { status: "error", places: [], message };
        }
        const data = (await r.json()) as { places?: PlaceCandidate[] };
        return { status: "ok", places: Array.isArray(data.places) ? data.places : [] };
    } catch {
        return { status: "error", places: [], message: "搜尋失敗，請稍後再試或直接手動輸入" };
    }
}

export async function searchPlacesApi(
    tripKey: string,
    query: string,
    opts?: { lat?: number; lng?: number; language?: string },
): Promise<PlaceCandidate[]> {
    const res = await searchPlacesWithStatus(tripKey, query, opts);
    return res.places;
}

function formatDirectionsParam(
    point: DirectionsPoint | undefined,
    labelKey: "origin" | "destination",
    placeIdKey: "origin_place_id" | "destination_place_id",
): [string, string][] {
    if (!point) return [];
    const name = point.name?.trim();
    const address = point.address?.trim();
    const placeId = point.placeId?.trim();
    const hasCoords =
        typeof point.lat === "number" &&
        Number.isFinite(point.lat) &&
        typeof point.lng === "number" &&
        Number.isFinite(point.lng);
    if (placeId && (name || address)) {
        return [
            [labelKey, (name || address)!],
            [placeIdKey, placeId],
        ];
    }
    if (hasCoords) {
        return [[labelKey, `${point.lat},${point.lng}`]];
    }
    if (address || name) {
        return [[labelKey, (address || name)!]];
    }
    return [];
}

export function buildGoogleMapsDirectionsUrl(
    origin?: DirectionsPoint,
    destination?: DirectionsPoint,
    mode?: string,
): string {
    if (mode === "飛機" || mode === "flight") return "";
    const originPairs = formatDirectionsParam(origin, "origin", "origin_place_id");
    const destPairs = formatDirectionsParam(destination, "destination", "destination_place_id");
    if (!originPairs.length || !destPairs.length) return "";
    const params = new URLSearchParams([["api", "1"], ...originPairs, ...destPairs]);
    const gmode =
        mode === "步行" || mode === "walk"
            ? "walking"
            : mode === "開車" || mode === "drive"
              ? "driving"
              : mode === "bicycle"
                ? "bicycling"
                : mode === "大眾運輸" || mode === "transit"
                  ? "transit"
                  : "";
    if (gmode) params.set("travelmode", gmode);
    return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export async function resolvePlaceApi(
    tripKey: string,
    input: { url?: string; placeId?: string; language?: string },
): Promise<PlaceCandidate | null> {
    if (!tripKey || (!input.url?.trim() && !input.placeId?.trim())) return null;
    try {
        const r = await fetch(`${API}/place/resolve`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-trip-key": tripKey },
            body: JSON.stringify(input),
        });
        if (!r.ok) return null;
        const data = (await r.json()) as { place?: PlaceCandidate };
        return data.place ?? null;
    } catch {
        return null;
    }
}
