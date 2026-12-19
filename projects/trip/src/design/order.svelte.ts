// 新版介面的狀態與操作層：所有改動統一透過 TripStore 寫入 Yjs（本機 IndexedDB + 單步復原重做）。
import { untrack } from "svelte";
import { parseTimeMin } from "@toolbox/shared/ui/timeInput";
import { parseTime, zonedToEpoch } from "../lib/time";
import {
    fetchRouteApiWithStatus,
    getMapsConfig,
    resolvePlaceApi,
    searchPlacesWithStatus,
    type DirectionsPoint,
    type PlaceCandidate,
    type PlaceSearchResponse,
} from "../lib/mapsApi";
import {
    addExpense,
    addMember,
    addTransfer,
    createTrip,
    importDocYaml,
    readDoc,
    removeExpense,
    removeMember,
    removeTransfer,
    replaceExpense,
    updateSettlement,
    updateTrip,
} from "../lib/ops";
import { memberName } from "../lib/split";
import { apiBase, TripStore, type Peer, type SnapshotMeta, type SyncStatus } from "../lib/store.svelte";
import { entryFromKey, findEntry, loadEntries, newLocalId, parseHashRoute, removeEntry, saveEntry, tripIdOf, type TripEntry } from "../lib/trips";
import { diffDocs, type DiffLine } from "../lib/yaml";
import { indexIn, isEmpty, list, mapFrom, patchYMap, rootMap, type LogEntry } from "../lib/ydoc";
import type {
    Expense as SchemaExpense,
    InfoEntry as SchemaInfoEntry,
    Item as SchemaItem,
    Place as SchemaPlace,
    PoolEntry as SchemaPoolEntry,
    Tip as SchemaTip,
    Transfer as SchemaTransfer,
    Travel as SchemaTravel,
    TripDoc,
} from "../lib/schema";
import { mergeFetchedRates } from "./splitForm";
import { shared } from "./shared.svelte";
import type { Day, Detail } from "./sample";
import { durText, poolRows, travelMin, type Row } from "./timeline";
import { modeTravelKey, travelKey } from "./travel";
import {
    emptyDraft,
    flightEmptyDraft,
    hotelToDraft,
    itemToDraft,
    poolEmptyDraft,
    poolEntryToDraft,
    type ItemEditorDraft,
    type ItemEditorResult,
    type NoteDraft,
    type ResolvedPlaceData,
} from "./itemPatch";
import {
    stayEmptyDraft,
    stayToDraft,
    type StayEditorDraft,
    type StayEditorResult,
} from "./stayPatch";
import {
    applyCreateStayInDoc,
    applyDeleteStayInDoc,
    applyUpdateStayInDoc,
    type StayMutationResult,
} from "./stayOps";
import {
    buildTravelDetail,
    travelToDraft,
    TRAVEL_MODES,
    type TravelDetailData,
    type TravelEditorDraft,
    type TravelEditorResult,
    type TravelMode,
} from "./travelPatch";
import {
    CAT_TO_ZH,
    designSampleDoc,
    docToDesignView,
    editorPartsToSchema,
    formatSchemaTravel,
    hotelResultToPlacePatch,
    itemResultToDocPatch,
    itemToPoolEntryData,
    parseTravelString,
    poolResultToSchema,
    PRI_TO_ZH,
    seedTravelCacheFromDoc,
    TRAVEL_MODE_TO_ZH,
    travelResultToDocTravel,
    ZH_TO_CAT,
    ZH_TO_PRI,
    ZH_TO_TRAVEL_MODE,
    type PendingEdge,
} from "./docAdapter";

let uid = 0;
const nextId = (prefix: string) => `${prefix}-${++uid}-${Date.now().toString(36)}`;

export type SessionState = "loading" | "ready" | "waiting-sync" | "denied" | "invalid-link";

let activeStore = $state.raw<TripStore | undefined>(undefined);
let ready = $state(false);
let sessionState = $state<SessionState>("loading");
let entriesVersion = $state(0);
let initPromise: Promise<TripStore | undefined> | null = null;
let openSeq = 0;
let routesApiAvailable = false;
let placesApiAvailable: boolean | null = null;

export const isPlacesAvailable = (): boolean => placesApiAvailable === true;

// 交通時間非同步查詢快取與等待中狀態（供串接地圖服務時顯示「計算中」與完整轉乘段落）
const travelCache = $state<Record<string, string>>({});
const travelDetailCache = new Map<string, SchemaTravel>();
const travelPending = $state<Record<string, boolean>>({});
const inflight = new Set<string>();
const edgeSeq = new Map<string, number>();

const designView = $derived.by(() => {
    const data = activeStore?.data;
    if (!data) return null;
    return docToDesignView(data, { travelCache, travelPending });
});

function clearRecord(rec: Record<string, unknown>) {
    for (const k of Object.keys(rec)) delete rec[k];
}

function resetSessionTransient(resetShared = true): void {
    clearRecord(travelCache);
    travelDetailCache.clear();
    clearRecord(travelPending);
    inflight.clear();
    Object.assign(dragging, { day: -1, preview: null, id: "", lift: null });
    if (resetShared) {
        Object.assign(shared, {
            tab: "trip",
            view: "day" as const,
            day: 0,
            item: "",
            filter: [],
            poolQuery: "",
            travelAll: false,
            late: {},
        });
    }
}

function setHashSilently(hash: string): void {
    if (typeof history === "undefined" || typeof location === "undefined") return;
    if (location.hash === hash) return;
    history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
}

function mergeTravelCacheFromDoc(doc: TripDoc): void {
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

function makeDefaultSampleEntry(): TripEntry {
    const entry: TripEntry = {
        localId: newLocalId(),
        title: "東京五日遊",
        start: "2027-03-01",
        end: "2027-03-05",
        updated: Date.now(),
    };
    saveEntry(entry);
    entriesVersion++;
    return entry;
}

async function openEntry(
    entry: TripEntry,
    opts?: {
        seedSampleIfEmpty?: boolean;
        updateHash?: boolean;
        resetShared?: boolean;
        initDoc?: (store: TripStore) => void;
    },
): Promise<TripStore | undefined> {
    const seq = ++openSeq;
    sessionState = "loading";
    if (activeStore) {
        activeStore.destroy();
        activeStore = undefined;
    }
    resetSessionTransient(opts?.resetShared ?? true);

    const store = new TripStore(entry);
    await store.open();
    if (seq !== openSeq) {
        store.destroy();
        return undefined;
    }

    // 重要保護：只有純本機（未設定 key）且 IndexedDB 為空時才寫入初始內容；共用行程絕不主動寫入預設範例覆蓋雲端資料
    if (!entry.key && isEmpty(store.doc)) {
        if (opts?.initDoc) opts.initDoc(store);
        else if (opts?.seedSampleIfEmpty) store.seed(designSampleDoc());
    }
    if (store.data) mergeTravelCacheFromDoc(store.data);

    activeStore = store;
    ready = true;
    entriesVersion++;
    sessionState = store.data ? "ready" : "waiting-sync";

    if (opts?.updateHash) {
        setHashSilently(entry.key ? `#/k/${entry.key}` : `#/t/${entry.localId}`);
    }
    return store;
}

async function routeFromHash(isInitial: boolean): Promise<TripStore | undefined> {
    const hash = typeof location !== "undefined" ? location.hash : "";
    const route = parseHashRoute(hash);
    if (route.kind === "key") {
        const cur = activeStore?.entry;
        if (!isInitial && cur && (cur.key === route.key || cur.viewKey === route.key)) {
            return activeStore;
        }
        const entry = await entryFromKey(route.key);
        entriesVersion++;
        if (!entry) {
            openSeq++;
            if (activeStore) {
                activeStore.destroy();
                activeStore = undefined;
            }
            resetSessionTransient(true);
            sessionState = "invalid-link";
            ready = true;
            return undefined;
        }
        return openEntry(entry, { seedSampleIfEmpty: false, updateHash: false, resetShared: !isInitial });
    }

    if (route.kind === "local") {
        const cur = activeStore?.entry;
        if (!isInitial && cur?.localId === route.localId) return activeStore;
        const found = findEntry(route.localId);
        if (found) {
            saveEntry({ ...found, updated: Date.now() });
            return openEntry(found, { seedSampleIfEmpty: false, updateHash: false, resetShared: !isInitial });
        }
        const fallback = loadEntries()[0] ?? makeDefaultSampleEntry();
        return openEntry(fallback, { seedSampleIfEmpty: !fallback.key, updateHash: true, resetShared: !isInitial });
    }

    if (!isInitial && activeStore) return activeStore;
    let entry = loadEntries()[0];
    if (!entry) entry = makeDefaultSampleEntry();
    return openEntry(entry, { seedSampleIfEmpty: true, updateHash: false, resetShared: false });
}

/** 開啟或還原這台裝置目前的行程；多次呼叫只執行一次初始化。 */
export function initSession(): Promise<TripStore | undefined> {
    if (initPromise) return initPromise;
    void getMapsConfig().then((c) => {
        routesApiAvailable = c.routes;
        placesApiAvailable = c.places;
    });
    initPromise = routeFromHash(true);
    return initPromise;
}

export async function handleHashChange(): Promise<void> {
    await routeFromHash(false);
}

export const sessionReady = () => ready;
export const getStore = () => activeStore;
export const effectiveSessionState = (): SessionState => {
    if (sessionState === "invalid-link") return "invalid-link";
    if (activeStore?.status === "denied") return "denied";
    if (activeStore?.data) return "ready";
    return sessionState;
};
export const isStoreSynced = () => !!activeStore?.synced;
export const syncStatus = (): SyncStatus => activeStore?.status ?? "local";
export const syncPeers = (): Peer[] => activeStore?.peers ?? [];
export const isReadOnly = () => !!activeStore?.readonly;
export const isShared = () => !!activeStore?.shared;
export const activeEntry = (): TripEntry | undefined => activeStore?.entry;
export const tripEntries = (): TripEntry[] => {
    void entriesVersion;
    return loadEntries();
};
export const shareLinks = () => activeStore?.links() ?? {};
export const meValue = () => activeStore?.me;
export const whoName = () => activeStore?.who ?? "訪客";
export const changeLog = (): LogEntry[] => activeStore?.log ?? [];

export function setMe(id: string | undefined): void {
    activeStore?.setMe(id);
}

export function setNickname(name: string): void {
    activeStore?.setNickname(name);
}

export function setActiveItemPresence(itemId?: string): void {
    activeStore?.setPresence(itemId);
}

/** 確保目前行程有雲端房間（共用與階段 4 地圖 API 皆使用此函式） */
export async function ensureRoom(): Promise<string | undefined> {
    const store = activeStore;
    if (!store) return undefined;
    const key = await store.ensureRoom();
    entriesVersion++;
    setHashSilently(`#/k/${key}`);
    return key;
}

export async function startShare(): Promise<void> {
    await ensureRoom();
}

export async function switchTrip(localId: string): Promise<void> {
    const target = findEntry(localId);
    if (!target) return;
    if (activeStore?.entry.localId === localId) {
        setHashSilently(target.key ? `#/k/${target.key}` : `#/t/${target.localId}`);
        return;
    }
    const updated: TripEntry = { ...target, updated: Date.now() };
    saveEntry(updated);
    await openEntry(updated, { seedSampleIfEmpty: !updated.key, updateHash: true, resetShared: true });
}

export async function createLocalTrip(opts: {
    title: string;
    start: string;
    end: string;
    currency?: string;
    timezone?: string;
    members?: string[];
    template?: "blank" | "sample";
}): Promise<TripEntry | undefined> {
    const isSample = opts.template === "sample";
    const title = isSample ? "東京五日遊" : opts.title.trim() || "未命名行程";
    const start = isSample ? "2027-03-01" : opts.start;
    const end = isSample ? "2027-03-05" : opts.end;
    const entry: TripEntry = {
        localId: newLocalId(),
        title,
        start,
        end,
        updated: Date.now(),
    };
    saveEntry(entry);
    entriesVersion++;
    const initDoc = isSample
        ? undefined
        : (store: TripStore) => {
            createTrip(store.doc, store.who, {
                title,
                start,
                end,
                timezone: opts.timezone ?? "Asia/Tokyo",
                currency: opts.currency ?? "JPY",
                settlementCurrency: "TWD",
                members: opts.members ?? [],
            });
            store.refresh();
        };
    await openEntry(entry, {
        seedSampleIfEmpty: isSample,
        updateHash: true,
        resetShared: true,
        initDoc,
    });
    return entry;
}

export async function deleteLocalTrip(localId: string): Promise<void> {
    const isCurrent = activeStore?.entry.localId === localId;
    removeEntry(localId);
    entriesVersion++;
    if (isCurrent && activeStore) {
        const prev = activeStore;
        activeStore = undefined;
        try {
            await prev.clearLocal();
        } catch {
            // 清除失敗時仍繼續切換
        }
        prev.destroy();
        const next = loadEntries()[0] ?? makeDefaultSampleEntry();
        await openEntry(next, { seedSampleIfEmpty: !next.key, updateHash: true, resetShared: true });
        return;
    }
    try {
        if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(`trip:${localId}`);
    } catch {
        // 忽略清除本機資料庫錯誤
    }
}

export async function openFirstLocalOrSample(): Promise<void> {
    const next = loadEntries()[0] ?? makeDefaultSampleEntry();
    await openEntry(next, { seedSampleIfEmpty: !next.key, updateHash: true, resetShared: true });
}

export function syncTravelCacheFromActiveDoc(): void {
    const doc = activeStore?.data;
    if (doc) mergeTravelCacheFromDoc(doc);
}

export async function loadSnapshots(): Promise<SnapshotMeta[]> {
    return activeStore?.snapshots() ?? [];
}

export async function saveSnapshotNow(): Promise<boolean> {
    return (await activeStore?.saveSnapshotNow()) ?? false;
}

export async function previewSnapshotDiff(snapshotId: number): Promise<{ doc: TripDoc; diff: DiffLine[] } | null> {
    const store = activeStore;
    if (!store?.data) return null;
    const snap = await store.snapshotDoc(snapshotId);
    if (!snap) return null;
    return { doc: snap, diff: diffDocs(store.data, snap) };
}

export async function restoreSnapshot(snapshotId: number): Promise<boolean> {
    const store = activeStore;
    if (!store) return false;
    const ok = await store.restoreSnapshot(snapshotId);
    if (ok && store.data) {
        clearRecord(travelCache);
        travelDetailCache.clear();
        mergeTravelCacheFromDoc(store.data);
    }
    return ok;
}

export const canUndo = () => !!activeStore?.canUndo && !activeStore?.readonly;
export const canRedo = () => !!activeStore?.canRedo && !activeStore?.readonly;

export function undo(): void {
    if (!activeStore || activeStore.readonly) return;
    activeStore.undo();
    syncAllDays();
}

export function redo(): void {
    if (!activeStore || activeStore.readonly) return;
    activeStore.redo();
    syncAllDays();
}

export const tripInfo = () => designView?.trip ?? { title: "東京五日遊", range: "" };
export const tripMembers = () => designView?.members ?? [];
export const placeDetails = (): Record<string, Detail> => designView?.placeDetails ?? {};
export const shownDays = (): Day[] => designView?.days ?? [];
export const shownPlaces = (): Row[] => designView?.pool ?? [];

// ── 階段 5：原始資料讀取、分帳、匯率與 YAML 匯入 ──

export const rawTripDoc = (): TripDoc | undefined => activeStore?.data;
export const rawMembers = () => activeStore?.data?.members ?? [];
export const tripExpenses = () => activeStore?.data?.expenses ?? [];
export const tripSettlement = () => activeStore?.data?.settlement ?? { currency: "TWD", byCurrency: false, paid: [] };
export const tripMeta = () => activeStore?.data?.trip;

export function addTripMember(name: string): string | undefined {
    const store = activeStore;
    const clean = name.trim();
    if (!store?.data || store.readonly || !clean) return undefined;
    return store.run(addMember, clean);
}

export function removeTripMember(id: string): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    store.run(removeMember, id);
}

export function saveExpense(exp: Omit<SchemaExpense, "id"> & { id?: string }): string | undefined {
    const store = activeStore;
    if (!store?.data || store.readonly) return undefined;
    if (exp.id && store.data.expenses.some((x) => x.id === exp.id)) {
        store.run(replaceExpense, exp as SchemaExpense);
        return exp.id;
    }
    const { id: _ignored, ...rest } = exp;
    return store.run(addExpense, rest);
}

export function deleteExpense(id: string): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    store.run(removeExpense, id);
}

export function setSettlementOptions(patch: { currency?: string; byCurrency?: boolean }): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    store.run(updateSettlement, patch);
}

export function recordTransfer(t: Omit<SchemaTransfer, "id">): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    const fromName = memberName(store.data.members, t.from);
    const toName = memberName(store.data.members, t.to);
    const summary = `標記已還：${fromName} → ${toName} ${t.amount} ${t.currency}`;
    store.run(addTransfer, t, summary);
}

export function deleteTransfer(id: string): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    store.run(removeTransfer, id);
}

export function updateTripRate(currency: string, rate: number | null): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    const code = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) return;
    const nextRates: Record<string, number> = { ...store.data.trip.rates };
    if (rate === null || !Number.isFinite(rate) || rate <= 0) {
        delete nextRates[code];
    } else {
        nextRates[code] = rate;
    }
    store.run(updateTrip, { rates: nextRates }, `更新 ${code} 匯率`);
}

export async function refreshExchangeRates(): Promise<{ ok: boolean; updated?: string; error?: string }> {
    const store = activeStore;
    if (!store?.data || store.readonly) return { ok: false, error: "唯讀模式無法更新匯率" };
    const doc = store.data;
    const base = doc.settlement.currency || "TWD";
    try {
        const r = await fetch(`${apiBase}/rates?base=${encodeURIComponent(base)}`);
        if (!r.ok) return { ok: false, error: "無法取得最新匯率，請手動輸入或稍後再試" };
        const data = (await r.json()) as { rates?: Record<string, number>; updated?: string };
        if (!data?.rates || typeof data.rates !== "object") {
            return { ok: false, error: "匯率資料格式不正確，請稍後再試" };
        }
        const relevant = [
            doc.trip.currency,
            ...doc.expenses.map((e) => e.currency),
            ...doc.settlement.paid.map((t) => t.currency),
        ];
        const merged = mergeFetchedRates(doc.trip.rates, data.rates, base, relevant);
        const updated = data.updated ?? new Date().toISOString();
        store.run(updateTrip, { rates: merged, ratesUpdated: updated }, "更新匯率");
        return { ok: true, updated };
    } catch {
        return { ok: false, error: "無法取得最新匯率，請手動輸入或稍後再試" };
    }
}

export async function importTripYaml(next: TripDoc): Promise<boolean> {
    const store = activeStore;
    if (!store || store.readonly) return false;
    if (store.shared) {
        await store.saveSnapshotNow(1500);
    }
    importDocYaml(store.doc, store.who, next);
    store.refresh();
    clearRecord(travelCache);
    travelDetailCache.clear();
    clearRecord(travelPending);
    if (store.data) mergeTravelCacheFromDoc(store.data);
    syncAllDays();
    return true;
}

// ── 與 Yjs 互動的工具 ──

function stripNulls(obj: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== null && v !== undefined) out[k] = v;
    }
    return out;
}

function docRef(): { store: TripStore; doc: TripDoc } | null {
    const store = activeStore;
    if (!store?.data) return null;
    return { store, doc: store.data };
}

function dayItemsArr(store: TripStore, di: number) {
    const daysArr = list(rootMap(store.doc), "days");
    const dayMap = daysArr.get(di);
    return dayMap ? list(dayMap, "items") : undefined;
}

function buildCachedTravelObj(edgeKey: string): SchemaTravel {
    const rich = travelDetailCache.get(edgeKey);
    if (rich) return { ...rich, key: edgeKey };
    const parsed = parseTravelString(travelCache[edgeKey]);
    if (travelCache[edgeKey]?.includes("？")) {
        return {
            mode: parsed.mode,
            source: "unavailable",
            key: edgeKey,
        };
    }
    return {
        mode: parsed.mode,
        minutes: parsed.minutes,
        key: edgeKey,
    };
}

function applyFetchedEdge(edgeKey: string, travelObj: SchemaTravel): void {
    const store = activeStore;
    if (!store?.data || store.readonly) return;
    const view = untrack(() => docToDesignView(store.data!, { travelCache, travelPending: {} }));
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
    routesApiAvailable = cfg.routes;
    placesApiAvailable = cfg.places;
    const mode =
        edge.mode === "walk" || edge.mode === "transit" || edge.mode === "drive" || edge.mode === "bicycle"
            ? edge.mode
            : "transit";
    const modeLabel = TRAVEL_MODE_TO_ZH[mode] ?? "大眾運輸";
    if (store.readonly) {
        return { mode, source: "unavailable", reason: "唯讀模式無法查詢路線", key: edge.key };
    }
    if (!cfg.routes) {
        return { mode, source: "unavailable", reason: "尚未設定路線查詢 API，無法自動計算", key: edge.key };
    }

    const places = new Map(doc.places.map((p) => [p.id, p]));
    const fromPlace = (edge.fromPlaceId ? places.get(edge.fromPlaceId) : undefined) ?? doc.places.find((p) => p.name === edge.from);
    const toPlace = (edge.toPlaceId ? places.get(edge.toPlaceId) : undefined) ?? doc.places.find((p) => p.name === edge.to);
    const fromItem = edge.fromItemId ? doc.days[edge.di]?.items.find((x) => x.id === edge.fromItemId) : undefined;
    const toItem = edge.toItemId ? doc.days[edge.di]?.items.find((x) => x.id === edge.toItemId) : undefined;
    const pointOf = (p?: SchemaPlace, it?: SchemaItem) => {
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
        }
        if (addr.length >= 2) out.address = addr;
        return out.placeId || (out.lat !== undefined && out.lng !== undefined) || out.address ? out : null;
    };
    const origin = pointOf(fromPlace, fromItem);
    const destination = pointOf(toPlace, toItem);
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
            return {
                mode,
                minutes: res.route.minutes,
                ...(res.route.distance !== undefined ? { distance: res.route.distance } : {}),
                ...(res.route.depart ? { depart: res.route.depart } : {}),
                ...(res.route.arrive ? { arrive: res.route.arrive } : {}),
                ...(res.route.steps?.length ? { steps: res.route.steps } : {}),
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

function syncTravels(di: number): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const view = untrack(() => docToDesignView(doc, { travelCache, travelPending }));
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
                const text = formatSchemaTravel(travelObj).text;
                if (text) travelCache[e.key] = text;
                travelDetailCache.set(e.key, travelObj);
                applyFetchedEdge(e.key, travelObj);
            })
            .catch(() => {
                if (edgeSeq.get(e.key) !== seq) return;
                delete travelPending[e.key];
                inflight.delete(e.key);
            });
    }
}

export async function searchPlaces(query: string): Promise<PlaceSearchResponse> {
    const store = activeStore;
    if (!store?.data || store.readonly) return { status: "disabled", places: [] };
    const cfg = await getMapsConfig();
    routesApiAvailable = cfg.routes;
    placesApiAvailable = cfg.places;
    if (!cfg.places) return { status: "disabled", places: [] };
    try {
        const key = await ensureRoom();
        if (!key) return { status: "error", places: [], message: "搜尋失敗，請稍後再試或直接手動輸入" };
        const withCoord = store.data.places.find((p) => p.lat !== undefined && p.lng !== undefined);
        return await searchPlacesWithStatus(
            key,
            query,
            withCoord ? { lat: withCoord.lat, lng: withCoord.lng } : undefined,
        );
    } catch {
        return { status: "error", places: [], message: "搜尋失敗，請稍後再試或直接手動輸入" };
    }
}

export async function resolvePlace(input: { url?: string; placeId?: string }): Promise<PlaceCandidate | null> {
    const store = activeStore;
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

function syncAllDays(): void {
    const doc = activeStore?.data;
    if (!doc) return;
    for (let i = 0; i < doc.days.length; i++) syncTravels(i);
}

// ── 拖曳、加入、移除、複製操作（每次操作都是單一 LOCAL_ORIGIN transaction）──

function buildPoolToDayItem(entry: SchemaPoolEntry, newId: string): Record<string, unknown> {
    const item: Record<string, unknown> = { id: newId };
    if (entry.place) item.place = entry.place;
    else item.title = entry.name || "景點";
    if (entry.category) item.category = entry.category;
    if (entry.priority) item.priority = entry.priority;
    if (entry.duration !== undefined) item.duration = entry.duration;
    if (entry.queue !== undefined) item.queue = entry.queue;
    if (entry.leadTime !== undefined) item.leadTime = entry.leadTime;
    if (entry.info?.length) item.info = entry.info;
    if (entry.tips?.length) item.tips = entry.tips;
    return item;
}

/** 原子操作：從景點池移除並排入指定天數的指定位置，確保單次復原即同時回復兩側。 */
export function movePoolToDay(di: number, poolId: string, to: number, newItemId = nextId("add")): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const poolIdx = doc.pool.findIndex((x) => x.id === poolId);
    const entry = poolIdx >= 0 ? doc.pool[poolIdx] : undefined;
    if (!entry) return undefined;
    const placeName = entry.name ?? (entry.place ? doc.places.find((p) => p.id === entry.place)?.name : undefined) ?? poolId;
    const newItem = buildPoolToDayItem(entry, newItemId);

    store.transact(`將「${placeName}」排入第 ${di + 1} 天`, () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const curIdx = indexIn(poolArr, entry.id);
        if (curIdx >= 0) poolArr.delete(curIdx, 1);
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) {
            const pos = Math.max(0, Math.min(to, itemsArr.length));
            itemsArr.insert(pos, [mapFrom(newItem)]);
        }
    });
    syncTravels(di);
    return newItemId;
}

export function addPlace(di: number, placeId: string, to: number, newItemId = nextId("add")): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const entry = doc.pool.find((x) => x.id === placeId) ?? doc.pool.find((x) => x.name === placeId);
    if (!entry) return undefined;
    const placeName = entry.name ?? (entry.place ? doc.places.find((p) => p.id === entry.place)?.name : undefined) ?? placeId;
    const newItem = buildPoolToDayItem(entry, newItemId);
    store.transact(`加入「${placeName}」至第 ${di + 1} 天`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) {
            const pos = Math.max(0, Math.min(to, itemsArr.length));
            itemsArr.insert(pos, [mapFrom(newItem)]);
        }
    });
    syncTravels(di);
    return newItemId;
}

export function removePlace(id: string): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    if (!doc.pool.some((x) => x.id === id)) return;
    store.transact(`從景點池刪除「${id}」`, () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const idx = indexIn(poolArr, id);
        if (idx >= 0) poolArr.delete(idx, 1);
    });
}

export function movePlace(id: string, to: number): void {
    const ref = docRef();
    if (!ref) return;
    const { store } = ref;
    store.transact("調整景點池順序", () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const curIdx = indexIn(poolArr, id);
        if (curIdx < 0) return;
        const data = poolArr.get(curIdx).toJSON();
        poolArr.delete(curIdx, 1);
        const pos = Math.max(0, Math.min(to, poolArr.length));
        poolArr.insert(pos, [mapFrom(data)]);
    });
}

export function duplicatePlace(id: string): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const idx = doc.pool.findIndex((x) => x.id === id);
    if (idx < 0) return undefined;
    const copyId = "pool-" + ++uid;
    store.transact(`複製景點「${id}」`, () => {
        const poolArr = list(rootMap(store.doc), "pool");
        const at = indexIn(poolArr, id);
        if (at < 0) return;
        const data = { ...(poolArr.get(at).toJSON() as Record<string, unknown>), id: copyId };
        poolArr.insert(at + 1, [mapFrom(data)]);
    });
    return copyId;
}

export const moveItem =
    (di: number) =>
    (id: string, to: number): string => {
        const ref = docRef();
        if (!ref) return id;
        const { store } = ref;
        store.transact(`調整第 ${di + 1} 天順序`, () => {
            const itemsArr = dayItemsArr(store, di);
            if (!itemsArr) return;
            const curIdx = indexIn(itemsArr, id);
            if (curIdx < 0) return;
            const data = itemsArr.get(curIdx).toJSON();
            itemsArr.delete(curIdx, 1);
            const pos = Math.max(0, Math.min(to, itemsArr.length));
            itemsArr.insert(pos, [mapFrom(data)]);
        });
        syncTravels(di);
        return id;
    };

export function moveToDay(from: number, id: string, to: number, at: number): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    if (!doc.days[from]?.items.some((x) => x.id === id) || !doc.days[to]) return undefined;
    store.transact(`將行程移至第 ${to + 1} 天`, () => {
        const srcArr = dayItemsArr(store, from);
        const dstArr = dayItemsArr(store, to);
        if (!srcArr || !dstArr) return;
        const idx = indexIn(srcArr, id);
        if (idx < 0) return;
        const data = srcArr.get(idx).toJSON();
        srcArr.delete(idx, 1);
        const pos = Math.max(0, Math.min(at, dstArr.length));
        dstArr.insert(pos, [mapFrom(data)]);
    });
    syncTravels(from);
    syncTravels(to);
    return id;
}

export const removeItem =
    (n: string) =>
    (id: string): void => {
        const ref = docRef();
        if (!ref) return;
        const di = Number(n.replace(/^D/, "")) - 1;
        if (!Number.isInteger(di) || di < 0 || !ref.doc.days[di]) return;
        const { store } = ref;
        store.transact(`從 ${n} 刪除行程`, () => {
            const itemsArr = dayItemsArr(store, di);
            if (!itemsArr) return;
            const idx = indexIn(itemsArr, id);
            if (idx >= 0) itemsArr.delete(idx, 1);
        });
        syncTravels(di);
    };

export function toPool(di: number, id: string, at: number): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const rawItem = doc.days[di]?.items.find((x) => x.id === id);
    if (!rawItem) return undefined;

    const placeById = new Map(doc.places.map((p) => [p.id, p]));
    const resolvedName = (rawItem.title || (rawItem.place ? placeById.get(rawItem.place)?.name : "") || id).replace(/^(入住|退房) /, "");
    const existingIds = new Set(doc.pool.map((x) => x.id));
    const existingIdx = doc.pool.findIndex((e) => {
        const n = e.name ?? (e.place ? placeById.get(e.place)?.name : "");
        return n === resolvedName;
    });

    const targetPoolId =
        existingIdx >= 0
            ? doc.pool[existingIdx].id
            : !existingIds.has(resolvedName)
              ? resolvedName
              : nextId("pool");

    store.transact(`將「${resolvedName}」放回景點池`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) {
            const idx = indexIn(itemsArr, id);
            if (idx >= 0) itemsArr.delete(idx, 1);
        }
        const poolArr = list(rootMap(store.doc), "pool");
        if (existingIdx >= 0) {
            const curIdx = indexIn(poolArr, targetPoolId);
            if (curIdx >= 0) {
                const data = poolArr.get(curIdx).toJSON();
                poolArr.delete(curIdx, 1);
                const adjAt = curIdx < at ? at - 1 : at;
                const pos = Math.max(0, Math.min(adjAt, poolArr.length));
                poolArr.insert(pos, [mapFrom(data)]);
            }
        } else {
            const entryData = itemToPoolEntryData(rawItem, placeById);
            const pos = Math.max(0, Math.min(at, poolArr.length));
            poolArr.insert(pos, [mapFrom({ ...entryData, id: targetPoolId })]);
        }
    });
    syncTravels(di);
    return targetPoolId;
}

export function duplicateItem(di: number, id: string): string | undefined {
    const ref = docRef();
    if (!ref) return undefined;
    const { store, doc } = ref;
    const rawItems = doc.days[di]?.items ?? [];
    const at = rawItems.findIndex((x) => x.id === id);
    if (at < 0) return undefined;
    const src = rawItems[at];
    const copyId = nextId("copy");
    const origin = src.origin || src.id;
    const copyData: Record<string, unknown> = { id: copyId, origin };
    if (src.place) copyData.place = src.place;
    if (src.title) copyData.title = src.title;
    if (src.category) copyData.category = src.category;
    if (src.priority) copyData.priority = src.priority;
    if (src.duration !== undefined) copyData.duration = src.duration;
    if (src.queue !== undefined) copyData.queue = src.queue;
    if (src.leadTime !== undefined) copyData.leadTime = src.leadTime;
    if (src.clear) copyData.clear = src.clear;
    if (src.hold !== undefined) copyData.hold = src.hold;
    if (src.flight) copyData.flight = src.flight;
    if (src.subs?.length) copyData.subs = src.subs;
    if (src.backups?.length) copyData.backups = src.backups;
    if (src.info?.length) copyData.info = src.info;
    if (src.tips?.length) copyData.tips = src.tips;
    if (src.notes) copyData.notes = src.notes;

    store.transact(`複製第 ${di + 1} 天的行程`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (itemsArr) itemsArr.insert(at + 1, [mapFrom(copyData)]);
    });
    syncTravels(di);
    return copyId;
}

// ── 拖曳即時模擬預覽（僅在記憶體計算，完全不寫入 Yjs 與 IndexedDB）──

export const dragging = $state({
    day: -1,
    preview: null as Day | null,
    id: "",
    lift: null as { day: number; id: string } | null,
});

function cloneDocForSim(doc: TripDoc, dayIndices: number[]): TripDoc {
    const wanted = new Set(dayIndices);
    return {
        ...doc,
        days: doc.days.map((d, i) =>
            wanted.has(i)
                ? { ...d, items: d.items.map((x) => ({ ...x })), ...(d.back ? { back: { ...d.back } } : {}) }
                : d,
        ),
    };
}

export function withoutItem(di: number, id: string): Day {
    const ref = docRef();
    if (!ref) return { n: `D${di + 1}`, label: "", count: "0 個行程", times: "", items: [] };
    const simDoc = cloneDocForSim(ref.doc, [di]);
    simDoc.days[di].items = simDoc.days[di].items.filter((x) => x.id !== id);
    return docToDesignView(simDoc, { travelCache, sim: true }).days[di];
}

export function previewDrop(src: number | "pool", id: string, dst: number | "pool", to: number, updateMap = true): string {
    if (dst === "pool") {
        if (updateMap) Object.assign(dragging, { day: -1, preview: null, id: "" });
        return src === "pool" ? "" : "放回景點池";
    }
    const ref = docRef();
    if (!ref) return "";
    const { doc } = ref;
    const beforeView = docToDesignView(doc, { travelCache, sim: true }).days[dst];
    const before = beforeView?.items ?? [];

    const touched = src === "pool" ? [dst] : [src, dst];
    const simDoc = cloneDocForSim(doc, touched);
    let newItemId = id;

    if (src === "pool") {
        const entry = doc.pool.find((x) => x.id === id);
        if (entry) {
            newItemId = "add-preview";
            const built = buildPoolToDayItem(entry, newItemId) as unknown as SchemaItem;
            const arr = simDoc.days[dst].items;
            arr.splice(Math.max(0, Math.min(to, arr.length)), 0, built);
        }
    } else if (src === dst) {
        const arr = simDoc.days[dst].items;
        const idx = arr.findIndex((x) => x.id === id);
        if (idx >= 0) {
            const [item] = arr.splice(idx, 1);
            arr.splice(Math.max(0, Math.min(to, arr.length)), 0, item);
        }
    } else {
        const srcArr = simDoc.days[src].items;
        const idx = srcArr.findIndex((x) => x.id === id);
        if (idx >= 0) {
            const [item] = srcArr.splice(idx, 1);
            const dstArr = simDoc.days[dst].items;
            dstArr.splice(Math.max(0, Math.min(to, dstArr.length)), 0, item);
        }
    }

    const simDay = docToDesignView(simDoc, { travelCache, sim: true }).days[dst];
    if (updateMap) Object.assign(dragging, { day: dst, preview: simDay, id: newItemId });
    const after = simDay.items;
    const me = after.find((x) => x.id === newItemId);
    if (!me) return "";
    const placeOf = (x: { place?: string; name: string }) => x.place || x.name.replace(/^(入住|退房) /, "");
    const parts: string[] = [];
    if (src !== dst && before.some((x) => placeOf(x) === placeOf(me))) parts.push("這一天已有 " + placeOf(me));
    const late = after
        .filter((x) => x.warn && x.id !== newItemId && !before.some((b) => b.id === x.id && b.warn === x.warn))
        .map((x) => x.name + " 晚 " + x.warn!.slice(1) + " 分");
    if (late.length) parts.push(late.join("、"));
    if (me.warn) parts.push("晚 " + me.warn.slice(1) + " 分");
    return parts.join("\n");
}

export function keepItem(fn: () => string | void, id: string, inPool = false): string {
    const store = activeStore;
    if (!store) return id;
    const got = fn() || id;
    const ok = inPool ? shownPlaces().some((c) => c.id === got) : shownDays().some((d) => d.items.some((x) => x.id === got));
    if (ok) return got;
    store.undo();
    return id;
}

export function poolRowOf(di: number, id: string): Row | null {
    const it = shownDays()[di]?.items.find((x) => x.id === id);
    if (!it) return null;
    const det = it.detail;
    const [cat = "", pri = ""] = (det?.cat ?? it.cat ?? "").split("・");
    const stay = (it.tag.match(/停留 ([^・]+)/) || [])[1] || "";
    const queue = (it.tag.match(/排隊 ([^・]+)/) || [])[1] || "";
    return poolRows([[it.name, cat, pri, stay, queue]])[0];
}

export function endDragPreview(): void {
    Object.assign(dragging, { day: -1, preview: null, id: "", lift: null });
}

// ── 交通提示與詳情／編輯 ──

export function travelHint(key: string, recalc: boolean): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const [dayN, id] = key.split(":");
    const di = Number(dayN.replace(/^D/, "")) - 1;
    if (!Number.isInteger(di) || di < 0 || !doc.days[di] || !id) return;

    if (recalc) {
        resetTravel(di, id);
        return;
    }

    store.transact("保留手動設定的交通時間", () => {
        const dayMap = list(rootMap(store.doc), "days").get(di);
        if (!dayMap) return;
        if (id === "hotel-pm") {
            const back = doc.days[di].back;
            if (back?.travel) dayMap.set("back", { ...back, travel: { ...back.travel, kept: key } });
            return;
        }
        const itemsArr = list(dayMap, "items");
        const idx = indexIn(itemsArr, id);
        if (idx >= 0) {
            const curTravel = itemsArr.get(idx).get("travel") as SchemaTravel | undefined;
            if (curTravel) itemsArr.get(idx).set("travel", { ...curTravel, kept: key });
        }
    });
}

function insertIndexBeforeDepart(di: number, isDepart = false): number {
    const items = shownDays()[di]?.items ?? [];
    if (isDepart) return items.length;
    const dep = items.findIndex((x) => x.flight === "depart");
    return dep === -1 ? items.length : dep;
}

function insertIndexForCreate(di: number, flight?: "arrive" | "depart"): number {
    const items = shownDays()[di]?.items ?? [];
    if (flight === "arrive") {
        let i = 0;
        while (i < items.length && items[i].flight === "arrive") i++;
        return i;
    }
    if (flight === "depart") return items.length;
    return insertIndexBeforeDepart(di, false);
}

const durMin = (t?: string) => (t ? travelMin(t) : 0);
const endOfViewItem = (it: { end?: string; time?: string; clear?: string }) => {
    const end = it.end || it.time || "";
    return it.clear && end ? addTimeMin(end, durMin(it.clear)) : end;
};
function addTimeMin(t: string, m: number): string {
    const [h, min] = t.split(":").map(Number);
    const total = h * 60 + min + m;
    return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
}
const queueOfTag = (tag: string) => Number((tag.match(/排隊 (\d+) 分/) || [])[1] || 0);

export function autoStartOf(di: number, id?: string): string {
    const d = shownDays()[di];
    if (!d) return "09:00";
    const checkout = !!d.start && (!d.back || d.back.name !== d.start.name);
    if (!id) {
        const at = insertIndexBeforeDepart(di);
        const prev = at > 0 ? d.items[at - 1] : null;
        const prevEnd = prev ? endOfViewItem(prev) : d.start ? addTimeMin(d.start.time, checkout ? 15 : 0) : "";
        return prevEnd || "09:00";
    }
    const idx = d.items.findIndex((x) => x.id === id);
    if (idx === -1) return "";
    const it = d.items[idx];
    const prev = idx > 0 ? d.items[idx - 1] : null;
    const prevEnd = prev ? endOfViewItem(prev) : d.start ? addTimeMin(d.start.time, checkout ? 15 : 0) : "";
    if (!prevEnd) return idx === 0 && !d.start ? "09:00" : it.time || "09:00";
    const tr = travelMin((it.travel || "").split("・")[0]);
    const lead = durMin(it.lead) + queueOfTag(it.tag);
    return addTimeMin(prevEnd, tr + lead);
}

export function draftForItem(di: number, id: string): ItemEditorDraft | null {
    const d = shownDays()[di];
    if (!d) return null;
    const pDets = placeDetails();
    if (id === "hotel-am" && d.start) {
        const checkout = di === shownDays().length - 1 || !d.back || d.back.name !== d.start.name;
        return hotelToDraft("hotel-am", di, d.start.name, d.start.time, checkout, pDets[d.start.name]);
    }
    if (id === "hotel-pm" && d.back) {
        const backTime = ((d.times.split("・")[1] || "").match(/^(\d{1,2}:\d{2}) 回飯店$/) || [])[1] || "";
        return hotelToDraft("hotel-pm", di, d.back.name, backTime, false, pDets[d.back.name]);
    }
    const it = d.items.find((x) => x.id === id);
    if (!it) return null;
    return itemToDraft(it, di, autoStartOf(di, id), it.detail || pDets[it.name]);
}

export function draftForCreate(di: number): ItemEditorDraft {
    return emptyDraft(di, autoStartOf(di));
}

export function draftForFlightCreate(di: number): ItemEditorDraft {
    return flightEmptyDraft(di);
}

export function draftForStayCreate(di: number): StayEditorDraft {
    const days = activeStore?.data?.days ?? [];
    return stayEmptyDraft(days, di);
}

export function draftForStayEdit(stayId: string): StayEditorDraft | null {
    const doc = activeStore?.data;
    if (!doc) return null;
    const stay = doc.stays.find((s) => s.id === stayId);
    if (!stay) return null;
    const place = doc.places.find((p) => p.id === stay.place);
    return stayToDraft(stay, place);
}

export function draftForPoolCreate(): ItemEditorDraft {
    return poolEmptyDraft();
}

export function draftForPoolEdit(poolId: string): ItemEditorDraft | null {
    const ref = docRef();
    if (!ref) return null;
    const { doc } = ref;
    const entry = doc.pool.find((x) => x.id === poolId);
    if (!entry) return null;
    const place = entry.place ? doc.places.find((p) => p.id === entry.place) : undefined;
    const name = entry.name ?? place?.name ?? "";
    const cat = entry.category ?? place?.category;
    const pri = entry.priority ?? place?.priority;
    const rawInfo = entry.info?.length ? entry.info : place?.info ?? [];
    const rawTips = entry.tips?.length ? entry.tips : place?.tips ?? [];
    const notes: NoteDraft[] = rawTips.map((t) => ({
        kind: t.kind === "reminder" ? "remind" : t.kind,
        text: t.text,
    }));
    return poolEntryToDraft({
        name,
        duration: entry.duration ?? place?.duration,
        queue: entry.queue ?? place?.queue,
        leadTime: entry.leadTime ?? place?.leadTime,
        category: cat ? CAT_TO_ZH[cat] : "",
        priority: pri ? PRI_TO_ZH[pri] : "",
        info: rawInfo.map((f) => ({ k: f.k, v: f.v })),
        notes,
    });
}

export function createPoolPlace(res: ItemEditorResult): string {
    const ref = docRef();
    const id = "pool-" + ++uid;
    if (!ref) return id;
    const { store } = ref;
    const cleanName = res.name.trim();
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    const category = ZH_TO_CAT[res.category.trim()];
    const priority = ZH_TO_PRI[res.priority.trim()];

    store.transact(`新增景點「${cleanName || "新地點"}」`, () => {
        let pid: string | undefined;
        if (res.place) {
            pid = upsertResolvedPlace(store, res.place, {
                ...(parts.info?.length ? { info: parts.info } : {}),
                ...(parts.tips?.length ? { tips: parts.tips } : {}),
                ...(category ? { category } : {}),
                ...(priority ? { priority } : {}),
                ...(res.duration !== undefined && res.duration > 0 ? { duration: Math.round(res.duration) } : {}),
                ...(res.queue !== undefined && res.queue > 0 ? { queue: Math.round(res.queue) } : {}),
                ...(res.lead !== undefined && res.lead > 0 ? { leadTime: Math.round(res.lead) } : {}),
            });
        }
        const entry = poolResultToSchema(res, pid);
        const poolArr = list(rootMap(store.doc), "pool");
        poolArr.insert(0, [mapFrom({ ...entry, id })]);
    });
    return id;
}

function infoAddressOf(info?: { k: string; v: string }[]): string {
    return info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ?? "";
}

function effectiveAddressOf(info?: { k: string; v: string }[], place?: SchemaPlace): string {
    return infoAddressOf(info) || place?.address?.trim() || infoAddressOf(place?.info) || "";
}

function placeNameOfRawItem(it: SchemaItem | undefined, places: Map<string, SchemaPlace>): string {
    if (!it) return "";
    if (it.place && places.has(it.place)) return places.get(it.place)!.name;
    return (it.title || "").replace(/^(入住|退房) /, "") || it.id;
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

function resetUnpinnedItemTravel(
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

function resetUnpinnedBackTravel(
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

export function updatePoolPlace(poolId: string, res: ItemEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const existing = doc.pool.find((x) => x.id === poolId);
    if (!existing) return;
    const cleanName = res.name.trim();
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    const linkedPlace = existing.place ? doc.places.find((p) => p.id === existing.place) : undefined;
    const oldAddr = effectiveAddressOf(existing.info, linkedPlace);
    const newAddr = infoAddressOf(parts.info) || res.place?.address?.trim() || "";
    const addrChanged = newAddr !== oldAddr || !!res.place;
    const touchedDays = new Set<number>();
    const pairsToClear: [string, string][] = [];

    store.transact(`修改景點「${cleanName || linkedPlace?.name || poolId}」`, () => {
        let pid: string | undefined;
        if (res.place) {
            pid = upsertResolvedPlace(store, res.place, {
                info: parts.info ?? [],
                tips: parts.tips ?? [],
            });
        } else if (existing.place && (!linkedPlace || cleanName === linkedPlace.name)) {
            pid = existing.place;
            if (addrChanged && newAddr) {
                const placesArr = list(rootMap(store.doc), "places");
                const pIdx = indexIn(placesArr, pid);
                if (pIdx >= 0) patchYMap(placesArr.get(pIdx), { address: newAddr });
            }
        }
        const built = poolResultToSchema(res, pid);
        const patch: Record<string, unknown> = {
            place: pid ?? null,
            name: built.name ?? null,
            category: built.category ?? null,
            priority: built.priority ?? null,
            duration: built.duration ?? null,
            queue: built.queue ?? null,
            leadTime: built.leadTime ?? null,
            info: built.info ?? null,
            tips: built.tips ?? null,
        };
        const poolArr = list(rootMap(store.doc), "pool");
        const idx = indexIn(poolArr, poolId);
        if (idx >= 0) patchYMap(poolArr.get(idx), patch);

        if (pid && addrChanged) {
            const latestDoc = readDoc(store.doc);
            const placesById = new Map(latestDoc.places.map((p) => [p.id, p]));
            const daysArr = list(rootMap(store.doc), "days");
            for (let di = 0; di < latestDoc.days.length; di++) {
                const d = latestDoc.days[di];
                const dayMap = daysArr.get(di);
                if (!dayMap) continue;
                const itemsArr = list(dayMap, "items");
                const startName = (d.startPlace ? placesById.get(d.startPlace)?.name : undefined) ?? d.startName ?? "";
                const backName = (d.back?.place ? placesById.get(d.back.place)?.name : undefined) ?? d.back?.name ?? "";

                if (d.startPlace === pid && d.items.length > 0) {
                    const firstName = placeNameOfRawItem(d.items[0], placesById);
                    pairsToClear.push([startName, firstName]);
                    resetUnpinnedItemTravel(itemsArr.get(0));
                    touchedDays.add(di);
                }
                if (d.back?.place === pid && d.items.length > 0) {
                    const lastName = placeNameOfRawItem(d.items[d.items.length - 1], placesById);
                    pairsToClear.push([lastName, backName]);
                    resetUnpinnedBackTravel(dayMap);
                    touchedDays.add(di);
                }
                for (let i = 0; i < d.items.length; i++) {
                    if (d.items[i].place !== pid) continue;
                    const curName = placeNameOfRawItem(d.items[i], placesById);
                    const prevName = i > 0 ? placeNameOfRawItem(d.items[i - 1], placesById) : startName;
                    const nextName = i + 1 < d.items.length ? placeNameOfRawItem(d.items[i + 1], placesById) : backName;
                    if (prevName && curName) pairsToClear.push([prevName, curName]);
                    if (curName && nextName) pairsToClear.push([curName, nextName]);
                    resetUnpinnedItemTravel(itemsArr.get(i));
                    if (i + 1 < d.items.length) resetUnpinnedItemTravel(itemsArr.get(i + 1));
                    else if (d.back) resetUnpinnedBackTravel(dayMap);
                    touchedDays.add(di);
                }
            }
        }
    });
    for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
    for (const di of touchedDays) syncTravels(di);
}

function upsertResolvedPlace(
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

export function updateItem(di: number, id: string, res: ItemEditorResult): string {
    const ref = docRef();
    if (!ref) return id;
    const { store, doc } = ref;
    const srcDay = doc.days[di];
    const oldIdx = srcDay?.items.findIndex((x) => x.id === id) ?? -1;
    const rawItem = oldIdx >= 0 ? srcDay.items[oldIdx] : null;
    if (!rawItem || !srcDay) return id;

    const placesById = new Map(doc.places.map((p) => [p.id, p]));
    const place = rawItem.place ? placesById.get(rawItem.place) : undefined;
    const resolvedPlaceName = rawItem.title || place?.name || "";
    const oldCurName = placeNameOfRawItem(rawItem, placesById);
    const oldStartName = (srcDay.startPlace ? placesById.get(srcDay.startPlace)?.name : undefined) ?? srcDay.startName ?? "";
    const oldBackName = (srcDay.back?.place ? placesById.get(srcDay.back.place)?.name : undefined) ?? srcDay.back?.name ?? "";
    const oldPrevName = oldIdx > 0 ? placeNameOfRawItem(srcDay.items[oldIdx - 1], placesById) : oldStartName;
    const oldNextName = oldIdx + 1 < srcDay.items.length ? placeNameOfRawItem(srcDay.items[oldIdx + 1], placesById) : oldBackName;
    const oldAddr = effectiveAddressOf(rawItem.info, place);
    const newAddr = infoAddressOf(res.info) || res.place?.address?.trim() || "";
    const effStart = res.dayIndex !== di ? autoStartOf(res.dayIndex) : autoStartOf(di, id);
    const patch = itemResultToDocPatch(rawItem, resolvedPlaceName, res, effStart);
    const isDep = rawItem.flight === "depart" || res.flight === "depart";
    const locationChanged = !!res.place || res.name.trim() !== resolvedPlaceName || newAddr !== oldAddr || res.dayIndex !== di;
    const timeChanged =
        (patch.start ?? undefined) !== rawItem.start ||
        (patch.end ?? undefined) !== rawItem.end ||
        (patch.duration ?? undefined) !== rawItem.duration ||
        (patch.queue ?? undefined) !== rawItem.queue ||
        (patch.leadTime ?? undefined) !== rawItem.leadTime ||
        JSON.stringify(patch.clear ?? undefined) !== JSON.stringify(rawItem.clear ?? undefined);
    const pairsToClear: [string, string][] = [];
    const curNameAfter = res.place?.name || res.name.trim() || oldCurName;

    store.transact(`修改「${res.name.trim() || resolvedPlaceName || id}」`, () => {
        if (res.place) {
            const pid = upsertResolvedPlace(store, res.place);
            patch.place = pid;
            patch.title = res.name.trim() === res.place.name ? null : res.name.trim();
            if (rawItem.place !== pid && !rawItem.travel?.pinned) {
                patch.travel = null;
            }
        } else if (rawItem.place && newAddr && newAddr !== oldAddr) {
            if (!place?.address?.trim() || place.address.trim() === oldAddr) {
                const placesArr = list(rootMap(store.doc), "places");
                const pIdx = indexIn(placesArr, rawItem.place);
                if (pIdx >= 0) patchYMap(placesArr.get(pIdx), { address: newAddr });
            }
        }
        const daysArr = list(rootMap(store.doc), "days");
        const srcDayMap = daysArr.get(di);
        const srcArr = srcDayMap ? list(srcDayMap, "items") : undefined;
        if (!srcDayMap || !srcArr) return;
        const idx = indexIn(srcArr, id);
        if (idx < 0) return;
        const m = srcArr.get(idx);
        patchYMap(m, patch);

        if (res.dayIndex !== di) {
            const dstDayMap = daysArr.get(res.dayIndex);
            const dstArr = dstDayMap ? list(dstDayMap, "items") : undefined;
            if (!dstDayMap || !dstArr) return;
            const data = m.toJSON();
            srcArr.delete(idx, 1);
            if (idx < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx));
            else resetUnpinnedBackTravel(srcDayMap);

            const at = insertIndexBeforeDepart(res.dayIndex, isDep);
            const newPos = Math.max(0, Math.min(at, dstArr.length));
            dstArr.insert(newPos, [mapFrom(data)]);
            resetUnpinnedItemTravel(dstArr.get(newPos));
            if (newPos + 1 < dstArr.length) resetUnpinnedItemTravel(dstArr.get(newPos + 1));
            else resetUnpinnedBackTravel(dstDayMap);

            const afterDoc = readDoc(store.doc);
            const afterPlaces = new Map(afterDoc.places.map((p) => [p.id, p]));
            const dstDay = afterDoc.days[res.dayIndex];
            const dstStart = (dstDay?.startPlace ? afterPlaces.get(dstDay.startPlace)?.name : undefined) ?? dstDay?.startName ?? "";
            const dstBack = (dstDay?.back?.place ? afterPlaces.get(dstDay.back.place)?.name : undefined) ?? dstDay?.back?.name ?? "";
            const newPrev = newPos > 0 ? placeNameOfRawItem(dstDay?.items[newPos - 1], afterPlaces) : dstStart;
            const newNext = dstDay && newPos + 1 < dstDay.items.length ? placeNameOfRawItem(dstDay.items[newPos + 1], afterPlaces) : dstBack;
            pairsToClear.push([oldPrevName, oldCurName], [oldCurName, oldNextName], [oldPrevName, oldNextName], [newPrev, curNameAfter], [curNameAfter, newNext]);
        } else if (locationChanged) {
            resetUnpinnedItemTravel(srcArr.get(idx));
            if (idx + 1 < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx + 1));
            else resetUnpinnedBackTravel(srcDayMap);
            pairsToClear.push([oldPrevName, oldCurName], [oldCurName, oldNextName], [oldPrevName, curNameAfter], [curNameAfter, oldNextName]);
        } else if (routesApiAvailable && timeChanged) {
            resetUnpinnedItemTravel(srcArr.get(idx), { onlyUnavailable: true });
            if (idx + 1 < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx + 1), { onlyTransitOrUnavailable: true });
            else resetUnpinnedBackTravel(srcDayMap, { onlyTransitOrUnavailable: true });
            pairsToClear.push([oldPrevName, oldCurName], [oldCurName, oldNextName]);
        } else {
            resetUnpinnedItemTravel(srcArr.get(idx), { onlyUnavailable: true });
            if (idx + 1 < srcArr.length) resetUnpinnedItemTravel(srcArr.get(idx + 1), { onlyUnavailable: true });
            else resetUnpinnedBackTravel(srcDayMap, { onlyUnavailable: true });
        }
    });
    for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
    syncTravels(di);
    if (res.dayIndex !== di) syncTravels(res.dayIndex);
    return id;
}

export function createItem(res: ItemEditorResult): string {
    const ref = docRef();
    const di = res.dayIndex;
    const id = nextId("new");
    if (!ref) return id;
    const { store } = ref;
    const effStart = autoStartOf(di);
    const patch = stripNulls(itemResultToDocPatch(null, "", res, effStart));
    const at = insertIndexForCreate(di, res.flight);
    const pairsToClear: [string, string][] = [];
    const txLabel = res.flight ? `新增班機「${res.name.trim()}」` : `新增行程「${res.name.trim()}」`;

    store.transact(txLabel, () => {
        if (res.place) {
            const pid = upsertResolvedPlace(store, res.place, res.flight ? { category: "transport" } : undefined);
            patch.place = pid;
            if (res.name.trim() === res.place.name) delete patch.title;
        }
        const dayMap = list(rootMap(store.doc), "days").get(di);
        const itemsArr = dayMap ? list(dayMap, "items") : undefined;
        if (!dayMap || !itemsArr) return;
        const pos = Math.max(0, Math.min(at, itemsArr.length));
        itemsArr.insert(pos, [mapFrom({ ...patch, id })]);
        if (pos + 1 < itemsArr.length) resetUnpinnedItemTravel(itemsArr.get(pos + 1));
        else resetUnpinnedBackTravel(dayMap);

        const afterDoc = readDoc(store.doc);
        const afterPlaces = new Map(afterDoc.places.map((p) => [p.id, p]));
        const curDay = afterDoc.days[di];
        const startName = (curDay?.startPlace ? afterPlaces.get(curDay.startPlace)?.name : undefined) ?? curDay?.startName ?? "";
        const backName = (curDay?.back?.place ? afterPlaces.get(curDay.back.place)?.name : undefined) ?? curDay?.back?.name ?? "";
        const prevName = pos > 0 ? placeNameOfRawItem(curDay?.items[pos - 1], afterPlaces) : startName;
        const newName = placeNameOfRawItem(curDay?.items[pos], afterPlaces);
        const nextName = curDay && pos + 1 < curDay.items.length ? placeNameOfRawItem(curDay.items[pos + 1], afterPlaces) : backName;
        pairsToClear.push([prevName, newName], [newName, nextName]);
    });
    for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
    syncTravels(di);
    return id;
}

function finalizeStayMutation(res: StayMutationResult | null): void {
    if (!res) return;
    for (const name of res.hotelNamesToClear) clearEdgesForPlace(name);
    for (const [from, to] of res.pairsToClear) clearEdgeCache(from, to);
    for (const di of res.touchedDays) syncTravels(di);
}

export function createStay(res: StayEditorResult): string {
    const ref = docRef();
    if (!ref) return "";
    const { store } = ref;
    let out: StayMutationResult | null = null;
    store.transact(`新增飯店「${res.name.trim()}」`, () => {
        out = applyCreateStayInDoc(store.doc, res, nextId);
    });
    finalizeStayMutation(out);
    return (out as StayMutationResult | null)?.stayId ?? "";
}

export function updateStay(stayId: string, res: StayEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store } = ref;
    let out: StayMutationResult | null = null;
    store.transact(`修改飯店「${res.name.trim()}」`, () => {
        out = applyUpdateStayInDoc(store.doc, stayId, res, nextId);
    });
    finalizeStayMutation(out);
}

export function deleteStay(stayId: string): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const stay = doc.stays.find((s) => s.id === stayId);
    if (!stay) return;
    const placeName = doc.places.find((p) => p.id === stay.place)?.name || "飯店";
    let out: StayMutationResult | null = null;
    store.transact(`刪除飯店「${placeName}」`, () => {
        out = applyDeleteStayInDoc(store.doc, stayId);
    });
    finalizeStayMutation(out);
}

function upsertHotelPlace(
    store: TripStore,
    targetName: string,
    curPlaceId: string | undefined,
    placePatch: { info: unknown[]; tips: unknown[] },
    nextAddr?: string,
): string {
    const placesArr = list(rootMap(store.doc), "places");
    const doc = readDoc(store.doc);
    let placeId: string | undefined;
    const byName = doc.places.find((p) => p.name === targetName);
    if (byName) {
        placeId = byName.id;
    } else if (curPlaceId && doc.places.find((p) => p.id === curPlaceId)?.name === targetName) {
        placeId = curPlaceId;
    }
    const addrPatch = nextAddr !== undefined ? { address: nextAddr || null } : {};
    if (placeId) {
        const idx = indexIn(placesArr, placeId);
        if (idx >= 0) patchYMap(placesArr.get(idx), { ...placePatch, ...addrPatch });
        return placeId;
    }
    const newPid = nextId("p_hotel");
    placesArr.push([mapFrom({ id: newPid, name: targetName, category: "hotel", ...placePatch, ...(nextAddr ? { address: nextAddr } : {}) })]);
    return newPid;
}

export function updateHotel(di: number, kind: "hotel-am" | "hotel-pm", res: ItemEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const schemaDay = doc.days[di];
    const placesById = new Map(doc.places.map((p) => [p.id, p]));
    const cleanName = res.name.trim();
    const placePatch = hotelResultToPlacePatch(res);
    const newAddr = infoAddressOf(res.info) || res.place?.address?.trim() || "";
    const pairsToClear: [string, string][] = [];

    if (kind === "hotel-am" && vd.start) {
        const targetName = cleanName || vd.start.name;
        const oldHotelName = vd.start.name;
        const oldPlace = schemaDay?.startPlace ? placesById.get(schemaDay.startPlace) : doc.places.find((p) => p.name === oldHotelName);
        const oldAddr = effectiveAddressOf(oldPlace?.info, oldPlace);
        const nextTime = res.start && parseTimeMin(res.start) !== null ? res.start : vd.start.time;
        const locationChanged = !!res.place || targetName !== oldHotelName || newAddr !== oldAddr;
        const timeChanged = nextTime !== vd.start.time;
        const firstName = schemaDay?.items.length ? placeNameOfRawItem(schemaDay.items[0], placesById) : "";
        store.transact(`修改出發飯店「${targetName}」`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const pid = res.place
                ? upsertResolvedPlace(store, res.place, placePatch)
                : upsertHotelPlace(store, targetName, schemaDay?.startPlace, placePatch, newAddr !== oldAddr ? newAddr : undefined);
            dayMap.set("startTime", nextTime);
            dayMap.set("startPlace", pid);
            const placeName = res.place?.name || readDoc(store.doc).places.find((p) => p.id === pid)?.name;
            if (targetName !== placeName) dayMap.set("startName", targetName);
            else dayMap.delete("startName");
            if (firstName && (locationChanged || (routesApiAvailable && timeChanged))) {
                const itemsArr = list(dayMap, "items");
                resetUnpinnedItemTravel(itemsArr.get(0), locationChanged ? undefined : { onlyTransitOrUnavailable: true });
                pairsToClear.push([oldHotelName, firstName], [targetName, firstName]);
            }
        });
        for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
        syncTravels(di);
    } else if (kind === "hotel-pm" && vd.back) {
        const targetName = cleanName || vd.back.name;
        const oldHotelName = vd.back.name;
        const oldPlace = schemaDay?.back?.place ? placesById.get(schemaDay.back.place) : doc.places.find((p) => p.name === oldHotelName);
        const oldAddr = effectiveAddressOf(oldPlace?.info, oldPlace);
        const locationChanged = !!res.place || targetName !== oldHotelName || newAddr !== oldAddr;
        const lastName = schemaDay?.items.length ? placeNameOfRawItem(schemaDay.items[schemaDay.items.length - 1], placesById) : "";
        store.transact(`修改回程飯店「${targetName}」`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (schemaDay?.back ?? {}) as Record<string, unknown>;
            const pid = res.place
                ? upsertResolvedPlace(store, res.place, placePatch)
                : upsertHotelPlace(store, targetName, curBack.place as string | undefined, placePatch, newAddr !== oldAddr ? newAddr : undefined);
            dayMap.set("back", { ...curBack, place: pid, name: targetName });
            if (lastName && locationChanged) {
                resetUnpinnedBackTravel(dayMap);
                pairsToClear.push([lastName, oldHotelName], [lastName, targetName]);
            }
        });
        for (const [from, to] of pairsToClear) clearEdgeCache(from, to);
        syncTravels(di);
    }
}

function directionsPointOf(
    place: SchemaPlace | undefined,
    item: SchemaItem | undefined,
    fallbackName: string,
): DirectionsPoint | undefined {
    const name = place?.name?.trim() || fallbackName.trim() || undefined;
    const address =
        place?.address?.trim() ||
        place?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ||
        item?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() ||
        undefined;
    const placeId = place?.googlePlaceId?.trim() || undefined;
    const hasCoords =
        place &&
        typeof place.lat === "number" &&
        Number.isFinite(place.lat) &&
        typeof place.lng === "number" &&
        Number.isFinite(place.lng);
    if (!name && !address && !placeId && !hasCoords) return undefined;
    return {
        ...(name ? { name } : {}),
        ...(address ? { address } : {}),
        ...(hasCoords ? { lat: place!.lat, lng: place!.lng } : {}),
        ...(placeId ? { placeId } : {}),
    };
}

export function draftForTravel(di: number, id: string): TravelEditorDraft | null {
    const ref = docRef();
    if (!ref) return null;
    const { doc } = ref;
    const viewDays = docToDesignView(doc, { travelCache, travelPending }).days;
    const d = viewDays[di];
    if (!d) return null;
    const schemaDay = doc.days[di];
    const placesById = new Map(doc.places.map((p) => [p.id, p]));

    if (id === "hotel-pm") {
        if (!d.back || !d.items.length) return null;
        const last = d.items[d.items.length - 1];
        const from = last.place || last.name.replace(/^(入住|退房) /, "");
        const to = d.back.name;
        const lastRaw = schemaDay?.items.find((x) => x.id === last.id);
        const originPlace =
            (lastRaw?.place ? placesById.get(lastRaw.place) : undefined) ??
            doc.places.find((p) => p.name === from);
        const destPlace =
            (schemaDay?.back?.place ? placesById.get(schemaDay.back.place) : undefined) ??
            doc.places.find((p) => p.name === to);
        const originPoint = directionsPointOf(originPlace, lastRaw, from);
        const destPoint = directionsPointOf(destPlace, undefined, to);
        const backTime = ((d.times.split("・")[1] || "").match(/^(\d{1,2}:\d{2}) 回飯店$/) || [])[1] || "";
        const lastEnd = endOfViewItem(last);
        const diff = d.back.min !== undefined ? d.back.min : backTime && lastEnd ? Math.max(0, calcEndDiff(lastEnd, backTime)) : 0;
        const curTravel = diff > 0 ? d.back.mode + " " + durText(diff) : "";
        const edge = from && to && from !== to ? `${from}→${to}` : "";
        const autoText = edge ? travelCache[edge] || "" : "";
        const pinned = !!d.back.travelPinned;
        const fallbackMode = (TRAVEL_MODES.includes(d.back.mode as TravelMode) ? d.back.mode : "大眾運輸") as TravelMode;
        const draft = travelToDraft(from, to, curTravel, pinned, autoText, d.back.travelMeta, fallbackMode);
        return {
            ...draft,
            ...(originPoint ? { originPoint } : {}),
            ...(destPoint ? { destPoint } : {}),
        };
    }

    const idx = d.items.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    const it = d.items[idx];
    const prev = idx > 0 ? d.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : d.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    const rawPrev = prev ? schemaDay?.items.find((x) => x.id === prev.id) : undefined;
    const rawIt = schemaDay?.items.find((x) => x.id === it.id);
    const originPlace =
        (rawPrev?.place ? placesById.get(rawPrev.place) : undefined) ??
        (!prev && schemaDay?.startPlace ? placesById.get(schemaDay.startPlace) : undefined) ??
        doc.places.find((p) => p.name === from);
    const destPlace =
        (rawIt?.place ? placesById.get(rawIt.place) : undefined) ??
        doc.places.find((p) => p.name === to);
    const originPoint = directionsPointOf(originPlace, rawPrev, from);
    const destPoint = directionsPointOf(destPlace, rawIt, to);
    const edge = from && to && from !== to ? `${from}→${to}` : "";
    const autoText = edge ? travelCache[edge] || "" : "";
    const draft = travelToDraft(from, to, it.travel, !!it.travelPinned, autoText, it.travelMeta);
    return {
        ...draft,
        ...(originPoint ? { originPoint } : {}),
        ...(destPoint ? { destPoint } : {}),
    };
}

function calcEndDiff(start: string, end: string): number {
    const [h1, m1] = start.split(":").map(Number);
    const [h2, m2] = end.split(":").map(Number);
    return h2 * 60 + m2 - (h1 * 60 + m1);
}

export function detailForTravel(di: number, id: string): TravelDetailData | null {
    const draft = draftForTravel(di, id);
    if (!draft) return null;
    const d = shownDays()[di];
    const legs = id === "hotel-pm" ? d?.back?.legs : d?.items.find((x) => x.id === id)?.legs;
    return buildTravelDetail(draft, legs);
}

function edgeEndpointsOf(vd: Day, id: string): { from: string; to: string } {
    if (id === "hotel-pm") {
        if (!vd.back || !vd.items.length) return { from: "", to: "" };
        const last = vd.items[vd.items.length - 1];
        const from = last.place || last.name.replace(/^(入住|退房) /, "");
        return { from, to: vd.back.name };
    }
    const idx = vd.items.findIndex((x) => x.id === id);
    if (idx === -1) return { from: "", to: "" };
    const it = vd.items[idx];
    const prev = idx > 0 ? vd.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : vd.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    return { from, to };
}

function clearEdgeCache(from: string, to: string, modes?: ("transit" | "walk" | "drive")[]): void {
    if (!from || !to || from === to) return;
    const base = travelKey(from, to);
    const keys = new Set<string>([base]);
    for (const m of modes ?? ["transit", "walk", "drive"]) {
        keys.add(modeTravelKey(from, to, m));
    }
    for (const k of keys) {
        delete travelCache[k];
        travelDetailCache.delete(k);
        delete travelPending[k];
        inflight.delete(k);
        edgeSeq.set(k, (edgeSeq.get(k) ?? 0) + 1);
    }
}

function clearEdgesForPlace(name: string): void {
    if (!name) return;
    const keys = new Set<string>([
        ...Object.keys(travelCache),
        ...travelDetailCache.keys(),
        ...Object.keys(travelPending),
        ...inflight,
    ]);
    for (const k of keys) {
        const base = k.split("|")[0];
        const parts = base.split("→");
        if (parts[0] === name || parts[1] === name) {
            delete travelCache[k];
            travelDetailCache.delete(k);
            delete travelPending[k];
            inflight.delete(k);
            edgeSeq.set(k, (edgeSeq.get(k) ?? 0) + 1);
        }
    }
}

export function autoCalcTravel(di: number, id: string, mode: "transit" | "walk" | "drive"): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const { from, to } = edgeEndpointsOf(vd, id);
    clearEdgeCache(from, to, [mode]);
    const label = mode === "walk" ? "步行" : mode === "drive" ? "開車" : "大眾運輸";

    if (id === "hotel-pm" && vd.back) {
        store.transact(`依「${label}」自動計算第 ${di + 1} 天回飯店交通`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (doc.days[di]?.back ?? { name: vd.back!.name }) as Record<string, unknown>;
            dayMap.set("back", { ...curBack, name: curBack.name || vd.back!.name, travel: { mode } });
        });
        syncTravels(di);
        return;
    }

    store.transact(`依「${label}」自動計算前往「${vd.items.find((x) => x.id === id)?.name ?? id}」的交通`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = indexIn(itemsArr, id);
        if (pos >= 0) itemsArr.get(pos).set("travel", { mode });
    });
    syncTravels(di);
}

export function updateTravel(di: number, id: string, res: TravelEditorResult): void {
    if (res.auto && res.mode !== "飛機") {
        const autoMode = ZH_TO_TRAVEL_MODE[res.mode] as "transit" | "walk" | "drive";
        autoCalcTravel(di, id, autoMode);
        return;
    }
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const schemaMode = ZH_TO_TRAVEL_MODE[res.mode] ?? "transit";

    if (id === "hotel-pm" && vd.back) {
        const last = vd.items[vd.items.length - 1];
        const from = last ? last.place || last.name.replace(/^(入住|退房) /, "") : "";
        const edge = from && vd.back.name && from !== vd.back.name ? modeTravelKey(from, vd.back.name, schemaMode) : "";
        const nextTravel = travelResultToDocTravel(res, edge);
        store.transact(`修改第 ${di + 1} 天回飯店交通`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (doc.days[di]?.back ?? { name: vd.back!.name }) as Record<string, unknown>;
            dayMap.set("back", { ...curBack, name: vd.back!.name, travel: nextTravel });
        });
        return;
    }

    const idx = vd.items.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const it = vd.items[idx];
    const prev = idx > 0 ? vd.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : vd.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    const edge = from && to && from !== to ? modeTravelKey(from, to, schemaMode) : "";
    const nextTravel = travelResultToDocTravel(res, edge);

    store.transact(`修改前往「${it.name}」的交通`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = indexIn(itemsArr, id);
        if (pos >= 0) itemsArr.get(pos).set("travel", nextTravel);
    });
}

export function resetTravel(di: number, id: string): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    if (routesApiAvailable) {
        const { from, to } = edgeEndpointsOf(vd, id);
        clearEdgeCache(from, to);
    }

    if (id === "hotel-pm" && vd.back) {
        store.transact(`恢復第 ${di + 1} 天回飯店交通自動計算`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = doc.days[di]?.back;
            const { travel: _t, ...restBack } = (curBack ?? { name: vd.back!.name }) as Record<string, unknown>;
            dayMap.set("back", { ...restBack, name: curBack?.name || vd.back!.name });
        });
        syncTravels(di);
        return;
    }

    store.transact(`恢復「${vd.items.find((x) => x.id === id)?.name ?? id}」交通自動計算`, () => {
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = indexIn(itemsArr, id);
        if (pos >= 0) itemsArr.get(pos).delete("travel");
    });
    syncTravels(di);
}
