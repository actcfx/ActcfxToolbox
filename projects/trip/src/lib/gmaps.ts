// Google Maps JavaScript API：地圖、地點搜尋、附近景點。
// 需要瀏覽器用的 key（projects/trip/.env 的 PUBLIC_GOOGLE_MAPS_KEY，限制 HTTP referrer）。
// 只要求 Essentials／Pro 等級的欄位，避免用到較貴的 Enterprise SKU。
/// <reference types="google.maps" />
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import type { Category, Place } from "./schema";

declare global {
    interface Window {
        gm_authFailure?: () => void;
    }
}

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
    OverlayView: typeof google.maps.OverlayView;
    LatLngBounds: typeof google.maps.LatLngBounds;
    ColorScheme: typeof google.maps.ColorScheme;
}

let mapLibsReady: Promise<LoadedMapLibs> | undefined;
export function loadMapLibraries(): Promise<LoadedMapLibs> {
    if (!KEY) return Promise.reject(new Error("沒有設定 PUBLIC_GOOGLE_MAPS_KEY"));
    mapLibsReady ??= (async () => {
        ensureOptions();
        const [core, maps] = await Promise.all([importLibrary("core"), importLibrary("maps")]);
        return {
            Map: maps.Map,
            Polyline: maps.Polyline,
            OverlayView: maps.OverlayView,
            LatLngBounds: core.LatLngBounds,
            ColorScheme: core.ColorScheme,
        };
    })().catch((err) => {
        mapLibsReady = undefined;
        throw err;
    });
    return mapLibsReady;
}

export interface SharedMapHost {
    replaceChildren: (...nodes: Node[]) => void;
    isConnected?: boolean;
}

export interface SharedMapHandle {
    libs: LoadedMapLibs;
    map: google.maps.Map;
    el: HTMLDivElement;
    release: () => void;
}

export interface SharedMapAcquireOptions {
    center: { lat: number; lng: number };
    zoom?: number;
    compact?: boolean;
    dark?: boolean;
    isCancelled?: () => boolean;
}

export interface SharedMapManagerDeps {
    loadLibraries?: () => Promise<LoadedMapLibs>;
    createElement?: () => HTMLDivElement;
    triggerResize?: (map: google.maps.Map) => void;
    observeError?: (el: HTMLDivElement, onError: () => void) => () => void;
    installAuthHook?: (onFail: () => void) => void;
}

function defaultTriggerResize(map: google.maps.Map): void {
    globalThis.google?.maps?.event?.trigger?.(map, "resize");
}

function defaultObserveError(el: HTMLDivElement, onError: () => void): () => void {
    if (typeof MutationObserver === "undefined") return () => {};
    const check = () => {
        if (el.querySelector(".gm-err-container")) {
            onError();
        }
    };
    const observer = new MutationObserver(check);
    observer.observe(el, { childList: true, subtree: true });
    check();
    return () => observer.disconnect();
}

function defaultInstallAuthHook(onFail: () => void): void {
    if (typeof window === "undefined") return;
    const prev = window.gm_authFailure;
    window.gm_authFailure = () => {
        onFail();
        prev?.();
    };
}

/**
 * 管理單一共用的 Google Maps 實例，避免切換天數、點擊詳情或開啟小地圖時重複呼叫 new Map() 消耗配額。
 */
export function createSharedMapManager(deps: SharedMapManagerDeps = {}) {
    const loadLibraries = deps.loadLibraries ?? loadMapLibraries;
    const createElement = deps.createElement ?? (() => document.createElement("div"));
    const triggerResize = deps.triggerResize ?? defaultTriggerResize;
    const observeError = deps.observeError ?? defaultObserveError;
    const installAuthHook = deps.installAuthHook ?? defaultInstallAuthHook;

    let hookInstalled = false;
    let authFailed = false;
    const authListeners = new Set<() => void>();
    let sharedEl: HTMLDivElement | null = null;
    let sharedMap: google.maps.Map | null = null;
    let sharedLibs: LoadedMapLibs | null = null;
    let activeOwner: symbol | null = null;
    let acquireSeq = 0;
    let stopErrObserver: (() => void) | null = null;

    const notifyAuthFailure = () => {
        if (authFailed) return;
        authFailed = true;
        stopErrObserver?.();
        stopErrObserver = null;
        if (sharedEl?.parentElement) {
            sharedEl.remove();
        }
        activeOwner = null;
        for (const fn of [...authListeners]) {
            try {
                fn();
            } catch {
                // 避免單一監聽器錯誤阻斷其他元件退回投影地圖
            }
        }
    };

    const isAuthFailed = () => authFailed;

    const onAuthFailure = (fn: () => void): (() => void) => {
        if (authFailed) {
            fn();
            return () => {};
        }
        authListeners.add(fn);
        return () => {
            authListeners.delete(fn);
        };
    };

    const acquire = (host: SharedMapHost, opts: SharedMapAcquireOptions): Promise<SharedMapHandle | null> => {
        if (!hookInstalled) {
            hookInstalled = true;
            installAuthHook(notifyAuthFailure);
        }
        if (authFailed) {
            return Promise.reject(new Error("Google Maps unavailable"));
        }
        if (opts.isCancelled?.() || host.isConnected === false) {
            return Promise.resolve(null);
        }

        const seq = ++acquireSeq;
        const attachAndMakeHandle = (libs: LoadedMapLibs): SharedMapHandle | null => {
            if (authFailed) {
                throw new Error("Google Maps unavailable");
            }
            if (seq !== acquireSeq || opts.isCancelled?.() || host.isConnected === false) {
                return null;
            }
            if (!sharedMap || !sharedEl) {
                const el = createElement();
                if (el.style) {
                    el.style.width = "100%";
                    el.style.height = "100%";
                }
                host.replaceChildren(el);
                const map = new libs.Map(el, {
                    center: opts.center,
                    zoom: opts.zoom ?? 14,
                    disableDefaultUI: !!opts.compact,
                    mapTypeControl: false,
                    streetViewControl: false,
                    fullscreenControl: false,
                    colorScheme: opts.dark ? libs.ColorScheme.DARK : libs.ColorScheme.LIGHT,
                });
                sharedEl = el;
                sharedMap = map;
                sharedLibs = libs;
                stopErrObserver = observeError(el, notifyAuthFailure);
            } else {
                if (sharedEl.parentElement !== (host as unknown as Element)) {
                    host.replaceChildren(sharedEl);
                }
                sharedMap.setOptions({
                    disableDefaultUI: !!opts.compact,
                    mapTypeControl: false,
                    streetViewControl: false,
                    fullscreenControl: false,
                });
                triggerResize(sharedMap);
            }

            const owner = Symbol("map-owner");
            activeOwner = owner;
            const mapRef = sharedMap;
            const elRef = sharedEl;
            const libsRef = sharedLibs!;
            return {
                libs: libsRef,
                map: mapRef,
                el: elRef,
                release: () => {
                    if (activeOwner !== owner) return;
                    activeOwner = null;
                    if (sharedEl && sharedEl.parentElement === (host as unknown as Element)) {
                        sharedEl.remove();
                    }
                },
            };
        };

        if (sharedMap && sharedEl && sharedLibs) {
            try {
                return Promise.resolve(attachAndMakeHandle(sharedLibs));
            } catch (err) {
                return Promise.reject(err);
            }
        }
        return loadLibraries().then(attachAndMakeHandle);
    };

    return { acquire, isAuthFailed, onAuthFailure };
}

const defaultManager = createSharedMapManager();

export function acquireSharedMap(host: SharedMapHost, opts: SharedMapAcquireOptions): Promise<SharedMapHandle | null> {
    return defaultManager.acquire(host, opts);
}

export function isMapsAuthFailed(): boolean {
    return defaultManager.isAuthFailed();
}

export function onMapsAuthFailure(fn: () => void): () => void {
    return defaultManager.onAuthFailure(fn);
}

export interface PinLayer<T> {
    /** 換成另一組地點；地圖還沒準備好時，等到第一次 draw() 才放上去 */
    update: (stops: T[]) => void;
    remove: () => void;
}

/** 地點之間的距離改變超過這個數字（px）才算縮放 */
const SHIFT_TOLERANCE = 1;

/**
 * 把一個網頁元素放在地圖上，讓裡面的圓點跟著地圖移動。
 * onPlace 收到每個地點離元素左上角的距離。平移時只移動元素本身；地點換了，或縮放讓地點之間的距離改變時，才會呼叫 onPlace。
 */
export function createPinLayer<T extends { lat: number; lng: number }>(
    libs: Pick<LoadedMapLibs, "OverlayView">,
    map: google.maps.Map,
    el: HTMLElement,
    onPlace: (pins: { stop: T; x: number; y: number }[]) => void,
): PinLayer<T> {
    let stops: T[] = [];
    let last: { stop: T; x: number; y: number }[] = [];
    let dirty = false;
    let ready = false;
    let removed = false;

    const place = () => {
        const projection = view.getProjection();
        if (!ready || removed || !projection) return;
        const points = stops.flatMap((stop) => {
            const p = projection.fromLatLngToDivPixel({ lat: stop.lat, lng: stop.lng });
            return p ? [{ stop, x: p.x, y: p.y }] : [];
        });
        // 地圖沒有大小時算不出位置，等下一次 draw()
        if (stops.length && !points.length) return;
        const origin = points[0] ?? { x: 0, y: 0 };
        el.style.left = `${origin.x}px`;
        el.style.top = `${origin.y}px`;
        const next = points.map((p) => ({ stop: p.stop, x: p.x - origin.x, y: p.y - origin.y }));
        const same =
            !dirty &&
            next.length === last.length &&
            next.every((p, i) => p.stop === last[i].stop && Math.abs(p.x - last[i].x) <= SHIFT_TOLERANCE && Math.abs(p.y - last[i].y) <= SHIFT_TOLERANCE);
        if (same) return;
        dirty = false;
        last = next;
        onPlace(next);
    };

    class PinOverlay extends libs.OverlayView {
        override onAdd() {
            // 這一層收得到滑鼠和觸控
            if (!removed) this.getPanes()?.overlayMouseTarget.append(el);
        }
        override draw() {
            ready = true;
            place();
        }
        override onRemove() {
            ready = false;
        }
    }

    const view = new PinOverlay();
    // 只擋點擊：從圓點開始拖動或縮放時，地圖仍然會動
    libs.OverlayView.preventMapHitsFrom(el);
    view.setMap(map);

    return {
        update(next) {
            stops = next;
            dirty = true;
            place();
        },
        remove() {
            removed = true;
            view.setMap(null);
            el.remove();
        },
    };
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
