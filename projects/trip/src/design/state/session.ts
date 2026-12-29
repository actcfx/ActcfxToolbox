// 開啟、切換、建立和刪除行程，以及共用、快照、復原和 YAML 匯入。
import { getMapsConfig } from "../../lib/mapsApi";
import { createTrip, importDocYaml } from "../../lib/ops";
import { leaveEditing } from "../leaveEdit";
import { type GrantInfo, type Peer, type SnapshotMeta, type SyncStatus, TripStore } from "../../lib/store.svelte";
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
import { localDate } from "../../lib/time";
import { diffDocs, type DiffLine } from "../../lib/yaml";
import { isEmpty, type LogEntry } from "../../lib/ydoc";
import type { TripDoc } from "../../lib/schema";
import { shared } from "../shared.svelte";
import { designSampleDoc } from "../docAdapter";
import { clearRecord, dragging, ensureRoom, session, type SessionState, setHashSilently } from "./base.svelte";
import {
    clearTravelCaches,
    inflight,
    mergeTravelCacheFromDoc,
    syncAllDays,
    travelPending,
} from "./travelSync.svelte";

let initPromise: Promise<TripStore | undefined> | null = null;
let openSeq = 0;

function resetSessionTransient(resetShared = true): void {
    clearTravelCaches();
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

function writeBlankTrip(store: TripStore, t: { title: string; start: string; end: string; currency?: string; timezone?: string; members?: string[] }): void {
    createTrip(store.doc, store.who, {
        title: t.title,
        start: t.start,
        end: t.end,
        timezone: t.timezone ?? "Asia/Tokyo",
        currency: t.currency ?? "JPY",
        settlementCurrency: "TWD",
        members: t.members ?? [],
    });
    store.refresh();
}

async function openEntry(
    entry: TripEntry,
    opts?: {
        // 從首頁打開旅程時改網址，並留下瀏覽紀錄（上一頁會回到首頁）
        updateHash?: boolean;
        resetShared?: boolean;
        initDoc?: (store: TripStore) => void;
    },
): Promise<TripStore | undefined> {
    const seq = ++openSeq;
    // 從首頁打開時，讀取完成前先留在首頁，畫面才不會閃一下空白
    if (session.state !== "home") session.state = "loading";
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

    // 重要保護：只有純本機（未設定 key）且 IndexedDB 為空時才寫入初始內容；共用旅程絕不主動寫入內容覆蓋雲端資料。
    // 清單裡有這份旅程、但資料已經不在時，依照清單的名稱和日期建立空白旅程
    if (!entry.key && isEmpty(store.doc)) {
        if (opts?.initDoc) opts.initDoc(store);
        else writeBlankTrip(store, { title: entry.title || "未命名旅程", start: entry.start || localDate(0), end: entry.end || entry.start || localDate(0) });
    }
    if (store.data) mergeTravelCacheFromDoc(store.data);

    session.store = store;
    session.ready = true;
    session.entriesVersion++;
    session.state = store.data ? "ready" : "waiting-sync";

    if (opts?.updateHash) {
        setHashSilently(entry.key ? `#/k/${entry.key}` : `#/t/${entry.localId}`, true);
    }
    return store;
}

function closeTrip(state: SessionState): void {
    openSeq++;
    session.store?.destroy();
    session.store = undefined;
    resetSessionTransient(true);
    session.state = state;
    session.ready = true;
}

/** 回到首頁（旅程清單）。push：留下瀏覽紀錄，可以用上一頁回到剛才的旅程 */
export function goHome(push = true): void {
    if (!leaveEditing()) return;
    setHashSilently("", push);
    closeTrip("home");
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
            closeTrip("invalid-link");
            return undefined;
        }
        return openEntry(entry, { updateHash: false, resetShared: !isInitial });
    }

    if (route.kind === "local") {
        const cur = session.store?.entry;
        if (!isInitial && cur?.localId === route.localId) return session.store;
        const found = findEntry(route.localId);
        if (found) {
            saveEntry({ ...found, updated: Date.now() });
            return openEntry(found, { updateHash: false, resetShared: !isInitial });
        }
        // 這台裝置沒有這份旅程（例如已經移除）
        goHome(false);
        return undefined;
    }

    // 不是旅程的網址（例如頁面裡的 #top）：已經打開旅程時不處理
    if (!isInitial && location.hash && session.store) return session.store;
    closeTrip("home");
    return undefined;
}

/** 依網址打開旅程或首頁；多次呼叫只執行一次初始化。 */
export function initSession(): Promise<TripStore | undefined> {
    if (initPromise) return initPromise;
    const loadConfig = () =>
        void getMapsConfig().then((c) => {
            session.routesApiAvailable = c.routes;
            session.placesApiAvailable = c.places;
        });
    loadConfig();
    // 離線時打開的旅程，恢復網路後不用重新整理就能搜尋地點和計算交通時間
    if (typeof window !== "undefined") window.addEventListener("online", loadConfig);
    initPromise = routeFromHash(true);
    return initPromise;
}

export async function handleHashChange(): Promise<void> {
    // 瀏覽器的上一頁：正在編輯的內容有錯時，留在這份旅程
    const entry = session.store?.entry;
    if (entry && !leaveEditing()) return setHashSilently(entry.key ? `#/k/${entry.key}` : `#/t/${entry.localId}`, true);
    await routeFromHash(false);
}

export const sessionReady = () => session.ready;
export const getStore = () => session.store;

export const effectiveSessionState = (): SessionState => {
    if (session.state === "invalid-link") return "invalid-link";
    if (session.state === "home") return "home";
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

export async function loadViewKey(): Promise<void> {
    await session.store?.loadViewKey();
}

export async function switchTrip(localId: string): Promise<void> {
    const target = findEntry(localId);
    if (!target) return;
    const updated: TripEntry = { ...target, updated: Date.now() };
    saveEntry(updated);
    await openEntry(updated, { updateHash: true, resetShared: true });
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
    const title = isSample ? "東京五日遊" : opts.title.trim() || "未命名旅程";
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
    await openEntry(entry, {
        updateHash: true,
        resetShared: true,
        initDoc: (store) => {
            if (isSample) store.seed(designSampleDoc());
            else writeBlankTrip(store, { ...opts, title, start, end });
        },
    });
    return entry;
}

export async function deleteLocalTrip(localId: string): Promise<void> {
    removeEntry(localId);
    session.entriesVersion++;
    try {
        if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(`trip:${localId}`);
    } catch {
        // 忽略清除本機資料庫錯誤
    }
}

export async function loadGrants(): Promise<GrantInfo[]> {
    return session.store?.grants() ?? [];
}

export async function revokeGrant(grantId: string): Promise<boolean> {
    return (await session.store?.revokeGrant(grantId)) ?? false;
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
        clearTravelCaches();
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
    clearTravelCaches();
    clearRecord(travelPending);
    if (store.data) mergeTravelCacheFromDoc(store.data);
    syncAllDays();
    return true;
}
