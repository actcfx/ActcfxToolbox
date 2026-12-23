// 開啟、切換、建立和刪除行程，以及共用、快照、復原和 YAML 匯入。
import { getMapsConfig } from "../../lib/mapsApi";
import { createTrip, importDocYaml } from "../../lib/ops";
import { type Peer, type SnapshotMeta, type SyncStatus, TripStore } from "../../lib/store.svelte";
import {
    entryFromKey,
    findEntry,
    loadEntries,
    newLocalId,
    parseHashRoute,
    removeEntry,
    saveEntry,
    type TripEntry,
} from "../../lib/trips";
import { diffDocs, type DiffLine } from "../../lib/yaml";
import { isEmpty, type LogEntry } from "../../lib/ydoc";
import type { TripDoc } from "../../lib/schema";
import { shared } from "../shared.svelte";
import { designSampleDoc } from "../docAdapter";
import { clearRecord, dragging, ensureRoom, session, type SessionState, setHashSilently } from "./base.svelte";
import {
    inflight,
    mergeTravelCacheFromDoc,
    syncAllDays,
    travelCache,
    travelDetailCache,
    travelPending,
} from "./travelSync.svelte";

let initPromise: Promise<TripStore | undefined> | null = null;
let openSeq = 0;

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
            filter: { cat: [], pri: [] },
            poolQuery: "",
            travelAll: false,
            late: {},
        });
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
    session.entriesVersion++;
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
    session.state = "loading";
    if (session.store) {
        session.store.destroy();
        session.store = undefined;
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

    session.store = store;
    session.ready = true;
    session.entriesVersion++;
    session.state = store.data ? "ready" : "waiting-sync";

    if (opts?.updateHash) {
        setHashSilently(entry.key ? `#/k/${entry.key}` : `#/t/${entry.localId}`);
    }
    return store;
}

async function routeFromHash(isInitial: boolean): Promise<TripStore | undefined> {
    const hash = typeof location !== "undefined" ? location.hash : "";
    const route = parseHashRoute(hash);
    if (route.kind === "key") {
        const cur = session.store?.entry;
        if (!isInitial && cur && (cur.key === route.key || cur.viewKey === route.key)) {
            return session.store;
        }
        const entry = await entryFromKey(route.key);
        session.entriesVersion++;
        if (!entry) {
            openSeq++;
            if (session.store) {
                session.store.destroy();
                session.store = undefined;
            }
            resetSessionTransient(true);
            session.state = "invalid-link";
            session.ready = true;
            return undefined;
        }
        return openEntry(entry, { seedSampleIfEmpty: false, updateHash: false, resetShared: !isInitial });
    }

    if (route.kind === "local") {
        const cur = session.store?.entry;
        if (!isInitial && cur?.localId === route.localId) return session.store;
        const found = findEntry(route.localId);
        if (found) {
            saveEntry({ ...found, updated: Date.now() });
            return openEntry(found, { seedSampleIfEmpty: false, updateHash: false, resetShared: !isInitial });
        }
        const fallback = loadEntries()[0] ?? makeDefaultSampleEntry();
        return openEntry(fallback, { seedSampleIfEmpty: !fallback.key, updateHash: true, resetShared: !isInitial });
    }

    if (!isInitial && session.store) return session.store;
    let entry = loadEntries()[0];
    if (!entry) entry = makeDefaultSampleEntry();
    return openEntry(entry, { seedSampleIfEmpty: true, updateHash: false, resetShared: false });
}

/** 開啟或還原這台裝置目前的行程；多次呼叫只執行一次初始化。 */
export function initSession(): Promise<TripStore | undefined> {
    if (initPromise) return initPromise;
    void getMapsConfig().then((c) => {
        session.routesApiAvailable = c.routes;
        session.placesApiAvailable = c.places;
    });
    initPromise = routeFromHash(true);
    return initPromise;
}

export async function handleHashChange(): Promise<void> {
    await routeFromHash(false);
}

export const sessionReady = () => session.ready;
export const getStore = () => session.store;

export const effectiveSessionState = (): SessionState => {
    if (session.state === "invalid-link") return "invalid-link";
    if (session.store?.status === "denied") return "denied";
    if (session.store?.data) return "ready";
    return session.state;
};

export const isStoreSynced = () => !!session.store?.synced;
export const syncStatus = (): SyncStatus => session.store?.status ?? "local";
export const syncPeers = (): Peer[] => session.store?.peers ?? [];
export const isReadOnly = () => !!session.store?.readonly;
export const isShared = () => !!session.store?.shared;
export const activeEntry = (): TripEntry | undefined => session.store?.entry;

export const tripEntries = (): TripEntry[] => {
    void session.entriesVersion;
    return loadEntries();
};

export const shareLinks = () => session.store?.links() ?? {};
export const meValue = () => session.store?.me;
export const whoName = () => session.store?.who ?? "訪客";
export const changeLog = (): LogEntry[] => session.store?.log ?? [];

export function setMe(id: string | undefined): void {
    session.store?.setMe(id);
}

export function setNickname(name: string): void {
    session.store?.setNickname(name);
}

export function setActiveItemPresence(itemId?: string): void {
    session.store?.setPresence(itemId);
}

export async function startShare(): Promise<void> {
    await ensureRoom();
}

export async function switchTrip(localId: string): Promise<void> {
    const target = findEntry(localId);
    if (!target) return;
    if (session.store?.entry.localId === localId) {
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
    session.entriesVersion++;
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
    const isCurrent = session.store?.entry.localId === localId;
    removeEntry(localId);
    session.entriesVersion++;
    if (isCurrent && session.store) {
        const prev = session.store;
        session.store = undefined;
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

export async function loadSnapshots(): Promise<SnapshotMeta[]> {
    return session.store?.snapshots() ?? [];
}

export async function saveSnapshotNow(): Promise<boolean> {
    return (await session.store?.saveSnapshotNow()) ?? false;
}

export async function previewSnapshotDiff(snapshotId: number): Promise<{ doc: TripDoc; diff: DiffLine[] } | null> {
    const store = session.store;
    if (!store?.data) return null;
    const snap = await store.snapshotDoc(snapshotId);
    if (!snap) return null;
    return { doc: snap, diff: diffDocs(store.data, snap) };
}

export async function restoreSnapshot(snapshotId: number): Promise<boolean> {
    const store = session.store;
    if (!store) return false;
    const ok = await store.restoreSnapshot(snapshotId);
    if (ok && store.data) {
        clearRecord(travelCache);
        travelDetailCache.clear();
        mergeTravelCacheFromDoc(store.data);
    }
    return ok;
}

export const canUndo = () => !!session.store?.canUndo && !session.store?.readonly;
export const canRedo = () => !!session.store?.canRedo && !session.store?.readonly;

export function undo(): void {
    if (!session.store || session.store.readonly) return;
    session.store.undo();
    syncAllDays();
}

export function redo(): void {
    if (!session.store || session.store.readonly) return;
    session.store.redo();
    syncAllDays();
}

export async function importTripYaml(next: TripDoc): Promise<boolean> {
    const store = session.store;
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
