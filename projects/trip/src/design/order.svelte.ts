// 新版介面的狀態與操作層：所有改動統一透過 TripStore 寫入 Yjs（本機 IndexedDB + 單步復原重做）。
import { untrack } from "svelte";
import { parseTimeMin } from "@toolbox/shared/ui/timeInput";
import { parseTime, zonedToEpoch } from "../lib/time";
import { fetchRouteApi, getMapsConfig, resolvePlaceApi, searchPlacesApi, type PlaceCandidate } from "../lib/mapsApi";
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
import { estimateTravel, fetchTravel } from "./travel";
import { emptyDraft, hotelToDraft, itemToDraft, type ItemEditorDraft, type ItemEditorResult, type ResolvedPlaceData } from "./itemPatch";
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
    designSampleDoc,
    docToDesignView,
    formatSchemaTravel,
    hotelResultToPlacePatch,
    itemResultToDocPatch,
    itemToPoolEntryData,
    parseTravelString,
    seedTravelCacheFromDoc,
    travelResultToDocTravel,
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

// 交通時間非同步查詢快取與等待中狀態（供串接地圖服務時顯示「計算中」與完整轉乘段落）
const travelCache = $state<Record<string, string>>({});
const travelDetailCache = new Map<string, SchemaTravel>();
const travelPending = $state<Record<string, boolean>>({});
const inflight = new Set<string>();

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
            if (t && !t.pinned && t.key && t.minutes !== undefined && t.minutes > 0 && !travelDetailCache.has(t.key)) {
                travelDetailCache.set(t.key, t);
            }
        }
        const bt = d.back?.travel;
        if (bt && !bt.pinned && bt.key && bt.minutes !== undefined && bt.minutes > 0 && !travelDetailCache.has(bt.key)) {
            travelDetailCache.set(bt.key, bt);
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

async function resolveEdgeTravel(store: TripStore, doc: TripDoc, edge: PendingEdge): Promise<SchemaTravel | null> {
    const cfg = await getMapsConfig();
    if (cfg.routes && !store.readonly) {
        const places = new Map(doc.places.map((p) => [p.id, p]));
        const fromPlace = (edge.fromPlaceId ? places.get(edge.fromPlaceId) : undefined) ?? doc.places.find((p) => p.name === edge.from);
        const toPlace = (edge.toPlaceId ? places.get(edge.toPlaceId) : undefined) ?? doc.places.find((p) => p.name === edge.to);
        const pointOf = (p?: SchemaPlace) =>
            p && (p.googlePlaceId || (p.lat !== undefined && p.lng !== undefined))
                ? p.googlePlaceId
                    ? { placeId: p.googlePlaceId }
                    : { lat: p.lat, lng: p.lng }
                : null;
        const origin = pointOf(fromPlace);
        const destination = pointOf(toPlace);
        const mode =
            edge.mode === "walk" || edge.mode === "transit" || edge.mode === "drive" || edge.mode === "bicycle"
                ? edge.mode
                : "transit";
        if (origin && destination) {
            try {
                const tripKey = await ensureRoom();
                const dayDate = doc.days[edge.di]?.date;
                const depMin = parseTime(edge.departTime);
                const tz = doc.days[edge.di]?.timezone || doc.trip.timezone || "Asia/Tokyo";
                const departure =
                    mode === "transit" && dayDate && depMin !== undefined
                        ? zonedToEpoch(dayDate, depMin, tz)
                        : undefined;
                if (tripKey) {
                    const res = await fetchRouteApi(tripKey, {
                        origin,
                        destination,
                        mode,
                        ...(departure ? { departure } : {}),
                        timezone: tz,
                    });
                    if (res && res.minutes > 0) {
                        return {
                            mode,
                            minutes: res.minutes,
                            ...(res.distance !== undefined ? { distance: res.distance } : {}),
                            ...(res.depart ? { depart: res.depart } : {}),
                            ...(res.arrive ? { arrive: res.arrive } : {}),
                            ...(res.steps?.length ? { steps: res.steps } : {}),
                            key: edge.key,
                        };
                    }
                }
            } catch {
                // 自動建房或 Routes API 失敗時回退估計時間
            }
        }
    }
    const est = await fetchTravel(edge.from, edge.to);
    if (!est) return null;
    const parsed = parseTravelString(est);
    return {
        mode: parsed.mode,
        minutes: parsed.minutes,
        key: edge.key,
    };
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
        inflight.add(e.key);
        travelPending[e.key] = true;
        resolveEdgeTravel(store, doc, e)
            .then((travelObj) => {
                delete travelPending[e.key];
                inflight.delete(e.key);
                if (!travelObj) return;
                const text = formatSchemaTravel(travelObj).text;
                if (text) travelCache[e.key] = text;
                travelDetailCache.set(e.key, travelObj);
                applyFetchedEdge(e.key, travelObj);
            })
            .catch(() => {
                delete travelPending[e.key];
                inflight.delete(e.key);
            });
    }
}

export async function searchPlaces(query: string): Promise<PlaceCandidate[]> {
    const store = activeStore;
    if (!store?.data || store.readonly) return [];
    const cfg = await getMapsConfig();
    if (!cfg.places) return [];
    try {
        const key = await ensureRoom();
        if (!key) return [];
        const withCoord = store.data.places.find((p) => p.lat !== undefined && p.lng !== undefined);
        return await searchPlacesApi(
            key,
            query,
            withCoord ? { lat: withCoord.lat, lng: withCoord.lng } : undefined,
        );
    } catch {
        return [];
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

function upsertResolvedPlace(
    store: TripStore,
    resolved: ResolvedPlaceData,
    extra?: { info?: SchemaInfoEntry[]; tips?: SchemaTip[] },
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
        ...(resolved.category ? { category: resolved.category } : {}),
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
    const rawItem = doc.days[di]?.items.find((x) => x.id === id) ?? null;
    if (!rawItem) return id;

    const place = rawItem.place ? doc.places.find((p) => p.id === rawItem.place) : undefined;
    const resolvedPlaceName = rawItem.title || place?.name || "";
    const effStart = res.dayIndex !== di ? autoStartOf(res.dayIndex) : autoStartOf(di, id);
    const patch = itemResultToDocPatch(rawItem, resolvedPlaceName, res, effStart);
    const isDep = rawItem.flight === "depart" || res.flight === "depart";

    store.transact(`修改「${res.name.trim() || resolvedPlaceName || id}」`, () => {
        if (res.place) {
            const pid = upsertResolvedPlace(store, res.place);
            patch.place = pid;
            patch.title = res.name.trim() === res.place.name ? null : res.name.trim();
            if (rawItem.place !== pid && !rawItem.travel?.pinned) {
                patch.travel = null;
            }
        }
        const srcArr = dayItemsArr(store, di);
        if (!srcArr) return;
        const idx = indexIn(srcArr, id);
        if (idx < 0) return;
        const m = srcArr.get(idx);
        patchYMap(m, patch);
        if (res.dayIndex !== di) {
            const dstArr = dayItemsArr(store, res.dayIndex);
            if (!dstArr) return;
            const data = m.toJSON();
            srcArr.delete(idx, 1);
            const at = insertIndexBeforeDepart(res.dayIndex, isDep);
            dstArr.insert(Math.max(0, Math.min(at, dstArr.length)), [mapFrom(data)]);
        }
    });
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
    const at = insertIndexBeforeDepart(di, res.flight === "depart");

    store.transact(`新增行程「${res.name.trim()}」`, () => {
        if (res.place) {
            const pid = upsertResolvedPlace(store, res.place);
            patch.place = pid;
            if (res.name.trim() === res.place.name) delete patch.title;
        }
        const itemsArr = dayItemsArr(store, di);
        if (!itemsArr) return;
        const pos = Math.max(0, Math.min(at, itemsArr.length));
        itemsArr.insert(pos, [mapFrom({ ...patch, id })]);
    });
    syncTravels(di);
    return id;
}

function upsertHotelPlace(store: TripStore, targetName: string, curPlaceId: string | undefined, placePatch: { info: unknown[]; tips: unknown[] }): string {
    const placesArr = list(rootMap(store.doc), "places");
    const doc = readDoc(store.doc);
    let placeId: string | undefined;
    const byName = doc.places.find((p) => p.name === targetName);
    if (byName) {
        placeId = byName.id;
    } else if (curPlaceId && doc.places.find((p) => p.id === curPlaceId)?.name === targetName) {
        placeId = curPlaceId;
    }
    if (placeId) {
        const idx = indexIn(placesArr, placeId);
        if (idx >= 0) patchYMap(placesArr.get(idx), placePatch);
        return placeId;
    }
    const newPid = nextId("p_hotel");
    placesArr.push([mapFrom({ id: newPid, name: targetName, category: "hotel", ...placePatch })]);
    return newPid;
}

export function updateHotel(di: number, kind: "hotel-am" | "hotel-pm", res: ItemEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;
    const cleanName = res.name.trim();
    const placePatch = hotelResultToPlacePatch(res);

    if (kind === "hotel-am" && vd.start) {
        const targetName = cleanName || vd.start.name;
        const nextTime = res.start && parseTimeMin(res.start) !== null ? res.start : vd.start.time;
        store.transact(`修改出發飯店「${targetName}」`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const pid = res.place
                ? upsertResolvedPlace(store, res.place, placePatch)
                : upsertHotelPlace(store, targetName, doc.days[di]?.startPlace, placePatch);
            dayMap.set("startTime", nextTime);
            dayMap.set("startPlace", pid);
            const placeName = res.place?.name || readDoc(store.doc).places.find((p) => p.id === pid)?.name;
            if (targetName !== placeName) dayMap.set("startName", targetName);
            else dayMap.delete("startName");
        });
        syncTravels(di);
    } else if (kind === "hotel-pm" && vd.back) {
        const targetName = cleanName || vd.back.name;
        store.transact(`修改回程飯店「${targetName}」`, () => {
            const dayMap = list(rootMap(store.doc), "days").get(di);
            if (!dayMap) return;
            const curBack = (doc.days[di]?.back ?? {}) as Record<string, unknown>;
            const pid = res.place
                ? upsertResolvedPlace(store, res.place, placePatch)
                : upsertHotelPlace(store, targetName, curBack.place as string | undefined, placePatch);
            dayMap.set("back", { ...curBack, place: pid, name: targetName });
        });
        syncTravels(di);
    }
}

export function draftForTravel(di: number, id: string): TravelEditorDraft | null {
    const ref = docRef();
    if (!ref) return null;
    const { doc } = ref;
    const viewDays = docToDesignView(doc, { travelCache, travelPending }).days;
    const d = viewDays[di];
    if (!d) return null;

    if (id === "hotel-pm") {
        if (!d.back || !d.items.length) return null;
        const last = d.items[d.items.length - 1];
        const from = last.place || last.name.replace(/^(入住|退房) /, "");
        const to = d.back.name;
        const backTime = ((d.times.split("・")[1] || "").match(/^(\d{1,2}:\d{2}) 回飯店$/) || [])[1] || "";
        const lastEnd = endOfViewItem(last);
        const diff = d.back.min !== undefined ? d.back.min : backTime && lastEnd ? Math.max(0, calcEndDiff(lastEnd, backTime)) : 0;
        const curTravel = diff > 0 ? d.back.mode + " " + durText(diff) : "";
        const edge = from && to && from !== to ? `${from}→${to}` : "";
        const autoText = edge ? travelCache[edge] || estimateTravel(from, to) : "";
        const pinned = !!d.back.travelPinned;
        const fallbackMode = (TRAVEL_MODES.includes(d.back.mode as TravelMode) ? d.back.mode : "大眾運輸") as TravelMode;
        return travelToDraft(from, to, curTravel, pinned, autoText, d.back.travelMeta, fallbackMode);
    }

    const idx = d.items.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    const it = d.items[idx];
    const prev = idx > 0 ? d.items[idx - 1] : null;
    const from = prev ? prev.place || prev.name.replace(/^(入住|退房) /, "") : d.start?.name || "";
    const to = it.place || it.name.replace(/^(入住|退房) /, "");
    const edge = from && to && from !== to ? `${from}→${to}` : "";
    const autoText = edge ? travelCache[edge] || estimateTravel(from, to) : "";
    return travelToDraft(from, to, it.travel, !!it.travelPinned, autoText, it.travelMeta);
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

export function updateTravel(di: number, id: string, res: TravelEditorResult): void {
    const ref = docRef();
    if (!ref) return;
    const { store, doc } = ref;
    const vd = shownDays()[di];
    if (!vd) return;

    if (id === "hotel-pm" && vd.back) {
        const last = vd.items[vd.items.length - 1];
        const from = last ? last.place || last.name.replace(/^(入住|退房) /, "") : "";
        const edge = from && vd.back.name && from !== vd.back.name ? `${from}→${vd.back.name}` : "";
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
    const edge = from && to && from !== to ? `${from}→${to}` : "";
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
