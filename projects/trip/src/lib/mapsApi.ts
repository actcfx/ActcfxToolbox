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

export interface RouteApiResult {
    minutes: number;
    distance?: number;
    depart?: string;
    arrive?: string;
    steps?: TravelStep[];
}

export interface MapsConfig {
    routes: boolean;
    places: boolean;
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
                if (!r.ok) return { routes: false, places: false };
                const data = (await r.json()) as { routes?: boolean; places?: boolean };
                return { routes: !!data.routes, places: !!data.places };
            })
            .catch(() => ({ routes: false, places: false }));
    }
    return configPromise;
}

export async function fetchRouteApi(
    tripKey: string,
    body: {
        origin: { lat?: number; lng?: number; placeId?: string };
        destination: { lat?: number; lng?: number; placeId?: string };
        mode: Exclude<TravelMode, "flight" | "other">;
        departure?: number;
        timezone?: string;
    },
): Promise<RouteApiResult | null> {
    if (!tripKey) return null;
    try {
        const r = await fetch(`${API}/route`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-trip-key": tripKey },
            body: JSON.stringify(body),
        });
        if (!r.ok) return null;
        return (await r.json()) as RouteApiResult;
    } catch {
        return null;
    }
}

export async function searchPlacesApi(
    tripKey: string,
    query: string,
    opts?: { lat?: number; lng?: number; language?: string },
): Promise<PlaceCandidate[]> {
    if (!tripKey || !query.trim()) return [];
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
        if (!r.ok) return [];
        const data = (await r.json()) as { places?: PlaceCandidate[] };
        return Array.isArray(data.places) ? data.places : [];
    } catch {
        return [];
    }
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
