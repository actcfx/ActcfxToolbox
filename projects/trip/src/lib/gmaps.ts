// Google Maps JavaScript API：地圖、地點搜尋、附近景點。
// 需要瀏覽器用的 key（projects/trip/.env 的 PUBLIC_GOOGLE_MAPS_KEY，限制 HTTP referrer）。
// 只要求 Essentials／Pro 等級的欄位，避免用到較貴的 Enterprise SKU。
/// <reference types="google.maps" />
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import type { Category, Place } from "./schema";

const KEY: string | undefined = import.meta.env.PUBLIC_GOOGLE_MAPS_KEY;
export const hasMapsKey = !!KEY;

let optionsSet = false;
function ensureOptions() {
    if (!KEY) throw new Error("沒有設定 PUBLIC_GOOGLE_MAPS_KEY");
    if (optionsSet) return;
    setOptions({ key: KEY, v: "weekly", language: "zh-TW", region: "TW" });
    optionsSet = true;
}

let ready: Promise<void> | undefined;
export function loadMaps(): Promise<void> {
    if (!KEY) return Promise.reject(new Error("沒有設定 PUBLIC_GOOGLE_MAPS_KEY"));
    ready ??= (async () => {
        ensureOptions();
        await importLibrary("maps");
    })();
    return ready;
}

export interface LoadedMapLibs {
    Map: typeof google.maps.Map;
    Polyline: typeof google.maps.Polyline;
    Marker: typeof google.maps.Marker;
    LatLngBounds: typeof google.maps.LatLngBounds;
    SymbolPath: typeof google.maps.SymbolPath;
    ColorScheme: typeof google.maps.ColorScheme;
}

let mapLibsReady: Promise<LoadedMapLibs> | undefined;
export function loadMapLibraries(): Promise<LoadedMapLibs> {
    if (!KEY) return Promise.reject(new Error("沒有設定 PUBLIC_GOOGLE_MAPS_KEY"));
    mapLibsReady ??= (async () => {
        ensureOptions();
        const [core, maps, marker] = await Promise.all([
            importLibrary("core"),
            importLibrary("maps"),
            importLibrary("marker"),
        ]);
        return {
            Map: maps.Map,
            Polyline: maps.Polyline,
            Marker: marker.Marker,
            LatLngBounds: core.LatLngBounds,
            SymbolPath: core.SymbolPath,
            ColorScheme: core.ColorScheme,
        };
    })().catch((err) => {
        mapLibsReady = undefined;
        throw err;
    });
    return mapLibsReady;
}

const FIELDS = ["id", "displayName", "formattedAddress", "location", "primaryType", "types", "googleMapsURI"];

export interface FoundPlace {
    googlePlaceId: string;
    name: string;
    address?: string;
    lat?: number;
    lng?: number;
    category: Category;
    url?: string;
    type?: string;
}

function category(types: string[] = []): Category {
    const t = types.join(",");
    if (/lodging|hotel/.test(t)) return "hotel";
    if (/restaurant|cafe|bakery|bar|food|meal/.test(t)) return "food";
    if (/store|shop|market|mall/.test(t)) return "shop";
    if (/airport|station|transit|bus_|subway|train/.test(t)) return "transport";
    if (/tourist|museum|park|temple|shrine|church|attraction|zoo|aquarium|landmark|gallery/.test(t)) return "sight";
    return "other";
}

function convert(p: google.maps.places.Place): FoundPlace {
    return {
        googlePlaceId: p.id,
        name: p.displayName ?? "",
        address: p.formattedAddress ?? undefined,
        lat: p.location?.lat(),
        lng: p.location?.lng(),
        category: category(p.types ?? []),
        url: p.googleMapsURI ?? undefined,
        type: p.primaryType ?? undefined,
    };
}

export async function searchText(query: string, near?: { lat: number; lng: number }): Promise<FoundPlace[]> {
    await loadMaps();
    const { Place } = (await importLibrary("places")) as google.maps.PlacesLibrary;
    const { places } = await Place.searchByText({
        textQuery: query,
        fields: FIELDS,
        language: "zh-TW",
        maxResultCount: 8,
        ...(near ? { locationBias: { center: near, radius: 20000 } } : {}),
    });
    return places.map(convert);
}

export type NearbyKind = "sight" | "food" | "shop";
const NEARBY_TYPES: Record<NearbyKind, string[]> = {
    sight: ["tourist_attraction", "museum", "park", "art_gallery"],
    food: ["restaurant", "cafe", "bakery"],
    shop: ["shopping_mall", "store", "market"],
};

export async function searchNearby(center: { lat: number; lng: number }, kind: NearbyKind, radius = 1000): Promise<FoundPlace[]> {
    await loadMaps();
    const { Place, SearchNearbyRankPreference } = (await importLibrary("places")) as google.maps.PlacesLibrary;
    const { places } = await Place.searchNearby({
        fields: FIELDS,
        locationRestriction: { center, radius },
        includedPrimaryTypes: NEARBY_TYPES[kind],
        maxResultCount: 12,
        rankPreference: SearchNearbyRankPreference.POPULARITY,
        language: "zh-TW",
    });
    return places.map(convert);
}

export function toTripPlace(f: FoundPlace): Omit<Place, "id"> {
    return {
        name: f.name,
        googlePlaceId: f.googlePlaceId,
        address: f.address,
        lat: f.lat,
        lng: f.lng,
        category: f.category,
        ...(f.category === "transport" && /airport/.test(f.type ?? "") ? { leadTime: 150 } : {}),
    };
}
