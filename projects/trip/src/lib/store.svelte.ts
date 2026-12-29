// 一份打開中的行程：Yjs 文件、IndexedDB 離線快取、WebSocket 同步、復原、線上成員。
// 畫面讀 store.data（純物件），修改呼叫 store.run(op, ...)。
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import YProvider from "y-partyserver/provider";
import type { TripDoc } from "./schema";
import { AUTO_ORIGIN, commit, LOCAL_ORIGIN, readDoc, restoreDocSnapshot } from "./ops";
import { writeMigrateLegacyFlights } from "./migrateTransit";
import { createUndoManager } from "./undo";
import { importPlain, isEmpty, logArray, rootMap, toPlain, type LogEntry } from "./ydoc";
import { resolveWho, saveEntry, type TripEntry } from "./trips";

export type SyncStatus = "local" | "connecting" | "connected" | "offline" | "denied";

export interface Peer {
    clientId: number;
    name: string;
    color: string;
    item?: string;
}

export interface SnapshotMeta {
    id: number;
    at: number;
    size: number;
    summary: string;
}

export interface GrantInfo {
    id: string;
    client: string;
    host: string;
    created: number;
    used: number | null;
    role: "edit" | "view";
    perm?: "read" | "write";
}

export type TripRequestErrorKind = "offline" | "forbidden" | "rate_limited" | "not_found" | "server";

export class TripRequestError extends Error {
    readonly kind: TripRequestErrorKind;
    readonly status?: number;

    constructor(kind: TripRequestErrorKind, message: string, status?: number) {
        super(message);
        this.name = "TripRequestError";
        this.kind = kind;
        this.status = status;
    }
}

export function classifyRequestError(err: unknown): { kind: TripRequestErrorKind; status?: number } {
    if (err instanceof TripRequestError) {
        return { kind: err.kind, ...(err.status !== undefined ? { status: err.status } : {}) };
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return { kind: "offline" };
    }
    return { kind: "server" };
}

export function formatSnapshotError(action: "list" | "diff" | "restore", err: unknown): string {
    const { kind, status } = classifyRequestError(err);
    if (action === "list") {
        if (kind === "offline") return "目前離線，連上網路後請重新整理。";
        if (kind === "forbidden") return "目前連結沒有檢視快照的權限，請改用可編輯連結開啟。";
        if (kind === "rate_limited") return "請求過於頻繁，請稍候一分鐘再重新整理。";
        return status !== undefined ? `無法讀取快照清單（錯誤碼 ${status}），請稍後重新整理。` : "無法讀取快照清單，請稍後重新整理。";
    }
    if (action === "diff") {
        if (kind === "offline") return "目前離線，連上網路後再點選快照檢視差異。";
        if (kind === "forbidden") return "目前連結沒有讀取快照的權限，請改用可編輯連結開啟。";
        if (kind === "rate_limited") return "請求過於頻繁，請稍候一分鐘再試。";
        if (kind === "not_found") return "找不到這份快照（可能已被較新快照取代），請重新整理清單。";
        return status !== undefined ? `無法讀取快照差異（錯誤碼 ${status}），請稍後再試。` : "無法讀取快照差異，請稍後再試。";
    }
    if (kind === "offline") return "目前離線，連上網路後再還原快照。";
    if (kind === "forbidden") return "目前連結沒有還原快照的權限，請改用可編輯連結開啟。";
    if (kind === "rate_limited") return "請求過於頻繁，請稍候一分鐘再試。";
    if (kind === "not_found") return "找不到這份快照（可能已被較新快照取代），請重新整理清單後再選擇。";
    return status !== undefined ? `還原快照失敗（錯誤碼 ${status}），請稍後再試。` : "還原快照失敗，請稍後再試。";
}

export function formatGrantError(action: "list" | "revoke", err: unknown): string {
    const { kind, status } = classifyRequestError(err);
    if (action === "list") {
        if (kind === "offline") return "目前離線，連上網路後請點「重試」。";
        if (kind === "forbidden") return "目前連結沒有檢視授權清單的權限，請確認連結是否有效。";
        if (kind === "rate_limited") return "請求過於頻繁，請稍候一分鐘再重試。";
        return status !== undefined ? `無法讀取授權清單（錯誤碼 ${status}），請稍後重試。` : "無法讀取授權清單，請稍後重試。";
    }
    if (kind === "offline") return "目前離線，連上網路後再撤銷授權。";
    if (kind === "forbidden") return "目前連結沒有撤銷這筆授權的權限，請改用可編輯連結開啟。";
    if (kind === "rate_limited") return "請求過於頻繁，請稍候一分鐘再試。";
    if (kind === "not_found") return "找不到這筆授權（可能已在其他裝置撤銷），重新開啟面板即可更新清單。";
    if (status !== undefined) return `撤銷授權失敗（錯誤碼 ${status}），請稍後再試。`;
    return err instanceof Error && err.message ? err.message : "撤銷授權失敗，請稍後再試。";
}

async function fetchChecked(input: string, init?: RequestInit): Promise<Response> {
    let r: Response;
    try {
        r = await fetch(input, init);
    } catch {
        throw new TripRequestError("offline", "無法連線");
    }
    if (!r.ok) {
        if (r.status === 401 || r.status === 403) throw new TripRequestError("forbidden", "沒有權限", r.status);
        if (r.status === 429) throw new TripRequestError("rate_limited", "請求過於頻繁", r.status);
        if (r.status === 404) throw new TripRequestError("not_found", "找不到資源", r.status);
        throw new TripRequestError("server", `讀取失敗（${r.status}）`, r.status);
    }
    return r;
}

const COLORS = ["#e5484d", "#0090ff", "#30a46c", "#f76b15", "#8e4ec6", "#d6409f", "#12a594", "#ffb224"];

// WebSocket 這麼久還沒完成同步，就改用 HTTP 讀一次目前的內容；第一次失敗時再等這麼久重試一次
const STATE_FALLBACK_MS = 3000;
const STATE_RETRY_MS = 10000;
// 取得唯讀 key 最多等這麼久
const VIEW_KEY_TIMEOUT_MS = 10000;
// 雲端的旅程最多等本機快取這麼久
const CACHE_WAIT_MS = 2000;
// 用 HTTP 讀到的內容套進文件時的 origin（不是本機修改，不進復原紀錄）
const HTTP_ORIGIN = "http-state";
// 唯讀通知 WebSocket 收到 "changed" 後的短暫合併延遲
const WATCH_DEBOUNCE_MS = 150;
const WS_OPEN = 1;

/**
 * 用伺服器回傳的精簡快照（encodeCurrentTrip）覆寫唯讀本機文件：
 * 直接取代有變動的第一層欄位並清空 log，避免不同 clientID 的 Yjs 更新合併後殘留已刪除項目或重複資料。
 */
export function applyCurrentTrip(doc: Y.Doc, update: Uint8Array, origin: unknown = HTTP_ORIGIN): void {
    const next = new Y.Doc();
    try {
        Y.applyUpdate(next, update);
        const plain = toPlain(next) as Record<string, unknown>;
        const root = rootMap(doc);
        const log = logArray(doc);
        doc.transact(() => {
            if (log.length > 0) log.delete(0, log.length);
            for (const k of [...root.keys()]) {
                if (!(k in plain) || plain[k] === undefined) root.delete(k);
            }
            for (const [k, v] of Object.entries(plain)) {
                if (v === undefined) continue;
                const cur = root.get(k);
                const curJson = cur instanceof Y.AbstractType ? cur.toJSON() : cur;
                if (JSON.stringify(curJson) !== JSON.stringify(v)) {
                    root.set(k, v);
                }
            }
        }, origin);
    } finally {
        next.destroy();
    }
}

const API = `${((import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/").replace(/\/$/, "")}/api`;

export class TripStore {
    doc = new Y.Doc();
    entry = $state.raw<TripEntry>({ localId: "", title: "", updated: 0 });
    data = $state.raw<TripDoc | undefined>(undefined);
    log = $state.raw<LogEntry[]>([]);
    loaded = $state(false);
    synced = $state(false);
    status = $state<SyncStatus>("local");
    peers = $state.raw<Peer[]>([]);
    canUndo = $state(false);
    canRedo = $state(false);
    me = $state<string | undefined>(undefined);

    #idb?: IndexeddbPersistence;
    #provider?: YProvider;
    #watch?: WebSocket;
    #readonlyConnected = false;
    #fetchingState = false;
    #refetchQueued = false;
    #fetchAbort?: AbortController;
    #debounceTimer?: ReturnType<typeof setTimeout>;
    #retryTimer?: ReturnType<typeof setTimeout>;
    #reconnectTimer?: ReturnType<typeof setTimeout>;
    #undo: Y.UndoManager;
    #failures = 0;
    #listeners: (() => void)[] = [];
    #sharePromise: Promise<string> | null = null;
    #viewKeyPromise: Promise<void> | null = null;
    #snapshotWaiters = new Set<() => void>();
    #lastItem?: string;
    #destroyed = false;

    constructor(entry: TripEntry) {
        this.entry = entry;
        this.me = readMe(entry.localId);
        this.#undo = createUndoManager(this.doc);
        const refreshUndo = () => this.#refreshUndo();
        this.#undo.on("stack-item-added", refreshUndo);
        this.#undo.on("stack-item-popped", refreshUndo);
        this.#undo.on("stack-cleared", refreshUndo);
        // 文件改變時更新畫面（同一個事件迴圈內的多次修改只更新一次）
        let queued = false;
        this.doc.on("update", () => {
            if (queued) return;
            queued = true;
            queueMicrotask(() => {
                queued = false;
                this.refresh();
            });
        });
    }

    get readonly() {
        return this.entry.role === "view";
    }

    get shared() {
        return !!this.entry.key;
    }

    /** 這台裝置的使用者名稱（變更紀錄與即時協作用） */
    get who(): string {
        return resolveWho(this.data?.members, this.me);
    }

    async open() {
        if (this.entry.key) await this.#openCloudCache();
        else if (typeof indexedDB !== "undefined") await this.#createCache().whenSynced;
        if (this.#destroyed) return;
        if (!this.readonly && !isEmpty(this.doc)) writeMigrateLegacyFlights(this.doc, AUTO_ORIGIN);
        this.refresh();
        if (this.entry.key) this.connect();
        else this.synced = true;
        this.loaded = true;
        try {
            await navigator?.storage?.persist?.();
        } catch {
            // Safari 可能不支援或拒絕；資料仍以伺服器為準
        }
    }

    #createCache(): IndexeddbPersistence {
        return (this.#idb = new IndexeddbPersistence(`trip:${this.entry.localId}`, this.doc));
    }

    /** 雲端的旅程以伺服器為準：快取打不開或太慢時不再等待，較晚讀到的內容仍然會合併 */
    async #openCloudCache() {
        let idb: IndexeddbPersistence;
        try {
            if (typeof indexedDB === "undefined") return;
            idb = this.#createCache();
        } catch {
            return;
        }
        const inTime = await new Promise<boolean>((resolve) => {
            const finish = (ok: boolean) => {
                clearTimeout(timer);
                resolve(ok);
            };
            const timer = setTimeout(() => finish(false), CACHE_WAIT_MS);
            this.#listeners.push(() => finish(false));
            void idb.whenSynced.then(() => finish(true));
            idb._db.catch(() => finish(false));
        });
        if (inTime || !this.readonly) return;
        // 唯讀的文件合併舊的快取後，可能變回舊的內容，所以再讀取一次
        const [id, secret] = this.entry.key!.split(".");
        void idb.whenSynced.then(() => this.#scheduleReadonlyFetch(id, secret, true));
    }

    /** 從 Yjs 文件重新讀出畫面用的資料（通常自動執行；剛寫入後要立刻讀時手動呼叫） */
    refresh() {
        if (isEmpty(this.doc)) {
            this.data = undefined;
            if (this.readonly) this.log = [];
            return;
        }
        const d = readDoc(this.doc);
        this.data = d;
        this.log = this.readonly ? [] : logArray(this.doc).toArray();
        if (this.entry.title !== d.trip.title || this.entry.start !== d.trip.start || this.entry.end !== d.trip.end) {
            this.entry = { ...this.entry, title: d.trip.title, start: d.trip.start, end: d.trip.end, updated: Date.now() };
            saveEntry(this.entry);
        }
    }

    connect() {
        const key = this.entry.key;
        if (!key || this.#provider || this.#readonlyConnected) return;
        if (typeof location === "undefined" || typeof WebSocket === "undefined") return;
        const [id, secret] = key.split(".");
        if (this.readonly) {
            this.#connectReadonly(id, secret);
            return;
        }
        this.status = "connecting";
        const provider = new YProvider(location.host, id, this.doc, {
            prefix: `${API}/room/${id}`,
            params: { k: secret },
            protocol: location.protocol === "https:" ? "wss" : "ws",
            maxBackoffTime: 10000,
        });
        this.#provider = provider;
        provider.on("status", ({ status }: { status: string }) => {
            if (status === "connected") {
                this.status = "connected";
                this.#failures = 0;
            } else if (this.status !== "denied") this.status = navigator.onLine ? "connecting" : "offline";
        });
        provider.on("synced", (state: boolean) => {
            if (state) this.synced = true;
        });
        provider.on("custom-message", (msg: string) => {
            if (msg === "snapshot-saved") {
                for (const resolve of [...this.#snapshotWaiters]) resolve();
                this.#snapshotWaiters.clear();
            }
        });
        provider.on("connection-error", () => {
            this.#failures++;
            // 失敗時檢查是不是 key 錯了（例如連結被改過）
            if (this.#failures === 1 || this.#failures === 3) void this.#checkKey();
        });
        provider.awareness.on("change", () => this.#updatePeers());
        this.setPresence(this.#lastItem);

        // 有些瀏覽器不能用 WebSocket（例如 AI 聊天服務內建的瀏覽器），畫面會一直停在「正在同步」：
        // 時間到還沒完成同步，就用 HTTP 讀一次目前的內容。WebSocket 會繼續重試，連上後照常同步。
        const fallback = window.setTimeout(() => void this.#fetchState(id, secret, true), STATE_FALLBACK_MS);
        this.#listeners.push(() => clearTimeout(fallback));

        // iOS 切到背景時連線會斷：回到前景或網路恢復時立刻重連
        const wake = () => {
            if (document.visibilityState === "visible" && provider.wsconnected === false && this.status !== "denied") {
                provider.disconnect();
                provider.connect();
            }
        };
        const offline = () => {
            if (this.status !== "denied") this.status = "offline";
        };
        // 短暫離線時連線可能沒有中斷，這時只要更新狀態
        const online = () => {
            if (this.status === "offline" && provider.wsconnected) this.status = "connected";
            else wake();
        };
        document.addEventListener("visibilitychange", wake);
        window.addEventListener("online", online);
        window.addEventListener("offline", offline);
        this.#listeners.push(
            () => document.removeEventListener("visibilitychange", wake),
            () => window.removeEventListener("online", online),
            () => window.removeEventListener("offline", offline),
        );
    }

    #connectReadonly(id: string, secret: string) {
        this.#readonlyConnected = true;
        this.peers = [];
        this.status = typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "connecting";
        this.#openWatchSocket(id, secret);
        void this.#fetchReadonlyState(id, secret, true);

        const wake = () => {
            if (this.#destroyed || this.status === "denied") return;
            if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
            if (!this.#watch || this.#watch.readyState > WS_OPEN) {
                if (this.#reconnectTimer !== undefined) {
                    clearTimeout(this.#reconnectTimer);
                    this.#reconnectTimer = undefined;
                }
                this.#openWatchSocket(id, secret);
            }
            this.#scheduleReadonlyFetch(id, secret, true);
        };
        const offline = () => {
            if (this.status !== "denied") this.status = "offline";
        };
        const online = () => {
            if (this.status === "offline" && this.#watch?.readyState === WS_OPEN) this.status = "connected";
            wake();
        };
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", wake);
            this.#listeners.push(() => document.removeEventListener("visibilitychange", wake));
        }
        if (typeof window !== "undefined") {
            window.addEventListener("online", online);
            window.addEventListener("offline", offline);
            this.#listeners.push(
                () => window.removeEventListener("online", online),
                () => window.removeEventListener("offline", offline),
            );
        }
    }

    #openWatchSocket(id: string, secret: string) {
        if (this.#destroyed || this.status === "denied") return;
        this.#closeWatchSocket();
        const proto = location.protocol === "https:" ? "wss" : "ws";
        let ws: WebSocket;
        try {
            ws = new WebSocket(`${proto}://${location.host}${API}/room/${id}/watch?k=${encodeURIComponent(secret)}`);
        } catch {
            this.#retryWatchSocket(id, secret);
            return;
        }
        this.#watch = ws;
        ws.addEventListener("open", () => {
            if (this.#destroyed || this.#watch !== ws || this.status === "denied") return;
            this.#failures = 0;
            this.status = "connected";
            // 連上之前的修改不會收到通知，所以每次連上都讀取一次
            this.#scheduleReadonlyFetch(id, secret, true);
        });
        ws.addEventListener("message", (ev: MessageEvent) => {
            if (this.#destroyed || this.#watch !== ws || this.status === "denied") return;
            if (ev.data === "changed") this.#scheduleReadonlyFetch(id, secret, false);
        });
        ws.addEventListener("close", (ev: CloseEvent) => {
            if (this.#destroyed || this.#watch !== ws) return;
            this.#watch = undefined;
            if (this.status === "denied") return;
            if (ev.code === 4401 || ev.code === 4403) {
                this.#deny();
                return;
            }
            this.#retryWatchSocket(id, secret);
        });
    }

    /** 連線中斷或無法建立時，等待一段時間再連線；連續失敗時等待的時間會變長 */
    #retryWatchSocket(id: string, secret: string) {
        this.#failures++;
        this.status = typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "connecting";
        if (this.#failures === 1 || this.#failures === 3) void this.#checkKey();
        if (this.#reconnectTimer !== undefined) clearTimeout(this.#reconnectTimer);
        const delay = Math.min(10000, 1000 * 2 ** Math.min(this.#failures - 1, 4));
        this.#reconnectTimer = setTimeout(() => {
            this.#reconnectTimer = undefined;
            this.#openWatchSocket(id, secret);
        }, delay);
    }

    #closeWatchSocket() {
        const ws = this.#watch;
        this.#watch = undefined;
        if (ws && ws.readyState <= WS_OPEN) {
            try {
                ws.close();
            } catch {
                // 忽略關閉時的錯誤
            }
        }
    }

    #clearReadonlyTimers() {
        if (this.#debounceTimer !== undefined) {
            clearTimeout(this.#debounceTimer);
            this.#debounceTimer = undefined;
        }
        if (this.#retryTimer !== undefined) {
            clearTimeout(this.#retryTimer);
            this.#retryTimer = undefined;
        }
        if (this.#reconnectTimer !== undefined) {
            clearTimeout(this.#reconnectTimer);
            this.#reconnectTimer = undefined;
        }
    }

    #scheduleReadonlyFetch(id: string, secret: string, immediate: boolean) {
        if (this.#destroyed || this.status === "denied") return;
        if (this.#debounceTimer !== undefined) {
            clearTimeout(this.#debounceTimer);
            this.#debounceTimer = undefined;
        }
        if (immediate) {
            void this.#fetchReadonlyState(id, secret, true);
            return;
        }
        this.#debounceTimer = setTimeout(() => {
            this.#debounceTimer = undefined;
            void this.#fetchReadonlyState(id, secret, true);
        }, WATCH_DEBOUNCE_MS);
    }

    async #fetchReadonlyState(id: string, secret: string, retry: boolean) {
        if (this.#destroyed || this.status === "denied") return;
        if (this.#fetchingState) {
            this.#refetchQueued = true;
            return;
        }
        if (this.#retryTimer !== undefined) {
            clearTimeout(this.#retryTimer);
            this.#retryTimer = undefined;
        }
        this.#fetchingState = true;
        const ctrl = new AbortController();
        this.#fetchAbort = ctrl;
        try {
            const r = await fetch(`${API}/room/${id}/state?k=${encodeURIComponent(secret)}`, { cache: "no-store", signal: ctrl.signal });
            if (this.#destroyed || ctrl.signal.aborted) return;
            if (r.status === 403) {
                this.#deny();
                return;
            }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const update = new Uint8Array(await r.arrayBuffer());
            if (this.#destroyed || ctrl.signal.aborted) return;
            applyCurrentTrip(this.doc, update, HTTP_ORIGIN);
            this.synced = true;
            this.refresh();
        } catch {
            if (this.#destroyed || ctrl.signal.aborted) return;
            if (typeof navigator !== "undefined" && !navigator.onLine && this.status !== "denied") {
                this.status = "offline";
            }
            if (!retry) return;
            this.#retryTimer = setTimeout(() => {
                this.#retryTimer = undefined;
                void this.#fetchReadonlyState(id, secret, false);
            }, STATE_RETRY_MS);
        } finally {
            if (this.#fetchAbort === ctrl) this.#fetchAbort = undefined;
            this.#fetchingState = false;
            if (this.#refetchQueued && !this.#destroyed && this.status !== "denied") {
                this.#refetchQueued = false;
                void this.#fetchReadonlyState(id, secret, true);
            }
        }
    }

    #deny() {
        this.status = "denied";
        this.#clearReadonlyTimers();
        this.#fetchAbort?.abort();
        this.#fetchAbort = undefined;
        this.#closeWatchSocket();
        this.#provider?.disconnect();
    }

    async #fetchState(id: string, secret: string, retry: boolean) {
        if (this.synced || this.#destroyed) return;
        try {
            const r = await fetch(`${API}/room/${id}/state?k=${encodeURIComponent(secret)}`, { cache: "no-store" });
            if (this.synced || this.#destroyed) return;
            if (r.status === 403) {
                this.#deny();
                return;
            }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const update = new Uint8Array(await r.arrayBuffer());
            if (this.synced || this.#destroyed) return;
            Y.applyUpdate(this.doc, update, HTTP_ORIGIN);
            this.refresh();
        } catch {
            if (!retry) return;
            const again = window.setTimeout(() => void this.#fetchState(id, secret, false), STATE_RETRY_MS);
            this.#listeners.push(() => clearTimeout(again));
        }
    }

    async #checkKey() {
        try {
            const [id, secret] = this.entry.key!.split(".");
            const r = await fetch(`${API}/room/${id}?k=${encodeURIComponent(secret)}`);
            if (this.#destroyed) return;
            if (r.status === 403) {
                this.#deny();
            }
        } catch {
            if (!this.#destroyed && this.status !== "denied") this.status = "offline";
        }
    }

    setPresence(item?: string) {
        this.#lastItem = item;
        const p = this.#provider;
        if (!p) return;
        const color = COLORS[this.doc.clientID % COLORS.length];
        p.awareness.setLocalStateField("user", { name: this.who, color, item });
    }

    #updatePeers() {
        const p = this.#provider;
        if (!p) return;
        const out: Peer[] = [];
        p.awareness.getStates().forEach((s, clientId) => {
            if (clientId === this.doc.clientID || !s.user) return;
            out.push({ clientId, ...(s.user as Omit<Peer, "clientId">) });
        });
        this.peers = out;
    }

    /** 執行一個修改操作（唯讀時不做任何事） */
    run<A extends unknown[], R>(op: (doc: Y.Doc, who: string, ...args: A) => R, ...args: A): R | undefined {
        if (this.readonly) return undefined;
        const out = op(this.doc, this.who, ...args);
        this.refresh();
        return out;
    }

    /** 以單一 transaction 執行複合操作，確保一次寫入與單步復原 */
    transact(summary: string, fn: () => void, auto = false): void {
        if (!auto && this.readonly) return;
        commit(this.doc, this.who, summary, fn, auto ? AUTO_ORIGIN : LOCAL_ORIGIN);
        this.refresh();
    }

    /** 寫入初始資料（不進入復原紀錄） */
    seed(doc: TripDoc): void {
        importPlain(this.doc, doc, AUTO_ORIGIN);
        this.refresh();
    }

    // 復原時如果每一步都被其他人的修改蓋掉，Yjs 不會發出事件，所以復原和重做之後也要更新
    #refreshUndo() {
        this.canUndo = this.#undo.canUndo();
        this.canRedo = this.#undo.canRedo();
    }

    undo() {
        if (this.readonly) return;
        this.#undo.undo();
        this.#refreshUndo();
        this.refresh();
    }

    redo() {
        if (this.readonly) return;
        this.#undo.redo();
        this.#refreshUndo();
        this.refresh();
    }

    setMe(memberId: string | undefined) {
        this.me = memberId;
        writeMe(this.entry.localId, memberId);
        this.setPresence(this.#lastItem);
    }

    setNickname(name: string) {
        const clean = name.trim();
        this.setMe(clean ? `name:${clean}` : undefined);
    }

    /** 確保目前行程已有雲端房間（可共用與呼叫伺服器地圖 API）；多處同時呼叫會共用同一個請求 */
    async ensureRoom(): Promise<string> {
        if (this.readonly) throw new Error("唯讀權限無法執行此操作");
        if (this.entry.key) return this.entry.key;
        if (!this.#sharePromise) {
            this.#sharePromise = this.share()
                .then(() => {
                    if (!this.entry.key) throw new Error("建立雲端房間失敗");
                    return this.entry.key;
                })
                .finally(() => {
                    this.#sharePromise = null;
                });
        }
        return this.#sharePromise;
    }

    /** 開始共用：在伺服器建立行程，取得可編輯和唯讀的 key，再把本機資料同步上去 */
    async share(): Promise<void> {
        if (this.readonly) throw new Error("唯讀權限無法建立共用連結");
        if (this.entry.key) return;
        const r = await fetch(`${API}/trips`, { method: "POST" });
        if (!r.ok) throw new Error(`建立失敗（${r.status}）`);
        const { edit, view } = (await r.json()) as { edit: string; view: string };
        this.entry = { ...this.entry, key: edit, viewKey: view, role: "edit", updated: Date.now() };
        saveEntry(this.entry);
        this.synced = false;
        this.connect();
    }

    /**
     * 向伺服器取得唯讀 key，讓拿同一個可編輯連結的裝置都有同一個唯讀連結。
     * 同時呼叫會共用同一個請求，成功後不再送出。伺服器才能計算：http 的網頁沒有 crypto.subtle。
     */
    loadViewKey(): Promise<void> {
        if (this.readonly || !this.entry.key) return Promise.resolve();
        this.#viewKeyPromise ??= this.#fetchViewKey(this.entry.key).catch((e) => {
            this.#viewKeyPromise = null;
            throw e;
        });
        return this.#viewKeyPromise;
    }

    async #fetchViewKey(key: string): Promise<void> {
        const [id, secret] = key.split(".");
        const r = await fetch(`${API}/room/${id}/view-key`, {
            method: "POST",
            headers: { "x-trip-key": secret },
            signal: AbortSignal.timeout(VIEW_KEY_TIMEOUT_MS),
        }).catch(() => {
            throw new Error("無法連線，請稍後再試");
        });
        if (!r.ok) throw new Error(`讀取失敗（${r.status}）`);
        const { view } = (await r.json()) as { view: string };
        if (this.#destroyed || view === this.entry.viewKey) return;
        this.entry = { ...this.entry, viewKey: view };
        saveEntry(this.entry);
    }

    /** 用可編輯連結打開的裝置，還沒有取得 viewKey 時沒有唯讀連結和行事曆網址。行事曆網址會交給別人，所以只放唯讀的 key */
    links() {
        // 用目前這一頁的網址，共用連結才會打開同一個 App
        const base = typeof location !== "undefined" ? `${location.origin}${location.pathname}` : "";
        const calOrigin = typeof location !== "undefined" ? location.origin : "";
        const e = this.entry;
        const viewKey = e.viewKey ?? (e.role === "view" ? e.key : undefined);
        return {
            edit: e.role === "edit" && e.key ? `${base}#/k/${e.key}` : undefined,
            view: viewKey ? `${base}#/k/${viewKey}` : undefined,
            calendar: viewKey ? `${calOrigin}${API}/cal/${viewKey}.ics` : undefined,
            mcp: e.key ? `${calOrigin}${API}/mcp` : undefined,
        };
    }

    async grants(): Promise<GrantInfo[]> {
        if (!this.entry.key) return [];
        const [id, secret] = this.entry.key.split(".");
        const r = await fetchChecked(`${API}/room/${id}/grants`, {
            headers: { "x-trip-key": secret },
            cache: "no-store",
        });
        return (await r.json()) as GrantInfo[];
    }

    async revokeGrant(grantId: string): Promise<boolean> {
        if (!this.entry.key) return false;
        const [id, secret] = this.entry.key.split(".");
        await fetchChecked(`${API}/room/${id}/grants/${encodeURIComponent(grantId)}`, {
            method: "DELETE",
            headers: { "x-trip-key": secret },
            cache: "no-store",
        });
        return true;
    }

    async snapshots(): Promise<SnapshotMeta[]> {
        if (!this.entry.key) return [];
        const [id, secret] = this.entry.key.split(".");
        const r = await fetchChecked(`${API}/room/${id}/snapshots?k=${encodeURIComponent(secret)}`);
        return (await r.json()) as SnapshotMeta[];
    }

    async snapshotDoc(snapshotId: number): Promise<TripDoc | undefined> {
        if (!this.entry.key) return undefined;
        const [id, secret] = this.entry.key.split(".");
        const r = await fetchChecked(`${API}/room/${id}/snapshots/${snapshotId}?k=${encodeURIComponent(secret)}`);
        const d = new Y.Doc();
        Y.applyUpdate(d, new Uint8Array(await r.arrayBuffer()));
        return readDoc(d);
    }

    requestSnapshot() {
        if (this.readonly) return;
        this.#provider?.sendMessage("snapshot");
    }

    /** 立刻請求伺服器保存一份快照並等待確認，供還原前保護目前狀態 */
    saveSnapshotNow(timeoutMs = 3000): Promise<boolean> {
        if (this.readonly || !this.#provider?.wsconnected) return Promise.resolve(false);
        return new Promise((resolve) => {
            let done = false;
            const finish = (ok: boolean) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                this.#snapshotWaiters.delete(onSaved);
                resolve(ok);
            };
            const onSaved = () => finish(true);
            const timer = setTimeout(() => finish(false), timeoutMs);
            this.#snapshotWaiters.add(onSaved);
            try {
                this.#provider!.sendMessage("snapshot");
            } catch {
                finish(false);
            }
        });
    }

    /** 還原至指定快照（還原前會嘗試先保存目前版本，寫入使用 LOCAL_ORIGIN 支援單步復原） */
    async restoreSnapshot(snapshotId: number): Promise<boolean> {
        if (this.readonly) throw new TripRequestError("forbidden", "沒有權限", 403);
        if (!this.entry.key) return false;
        const snap = await this.snapshotDoc(snapshotId);
        if (!snap) return false;
        await this.saveSnapshotNow(1500);
        restoreDocSnapshot(this.doc, this.who, snap, snapshotId);
        this.refresh();
        return true;
    }

    destroy() {
        this.#destroyed = true;
        for (const f of this.#listeners) f();
        this.#clearReadonlyTimers();
        this.#fetchAbort?.abort();
        this.#fetchAbort = undefined;
        this.#closeWatchSocket();
        this.#snapshotWaiters.clear();
        this.#provider?.destroy();
        // 快取打不開時，關閉也會失敗
        this.#idb?.destroy().catch(() => {});
        this.#undo.destroy();
        this.doc.destroy();
    }

    /** 刪除本機資料（不影響伺服器上的共用行程） */
    async clearLocal() {
        await this.#idb?.clearData();
    }
}

export const apiBase = API;

function readMe(localId: string): string | undefined {
    try {
        return localStorage.getItem(`trip-me:${localId}`) ?? undefined;
    } catch {
        return undefined;
    }
}

function writeMe(localId: string, id: string | undefined) {
    try {
        if (id) localStorage.setItem(`trip-me:${localId}`, id);
        else localStorage.removeItem(`trip-me:${localId}`);
    } catch {
        // 私密瀏覽模式可能不能寫入
    }
}
