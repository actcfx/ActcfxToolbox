// 一份打開中的行程：Yjs 文件、IndexedDB 離線快取、WebSocket 同步、復原、線上成員。
// 畫面讀 store.data（純物件），修改呼叫 store.run(op, ...)。
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import YProvider from "y-partyserver/provider";
import type { TripDoc } from "./schema";
import { LOCAL_ORIGIN, readDoc } from "./ops";
import { isEmpty, logArray, rootMap, type LogEntry } from "./ydoc";
import { saveEntry, type TripEntry } from "./trips";

export type SyncStatus = "local" | "connecting" | "connected" | "offline" | "denied";

export interface Peer {
    clientId: number;
    name: string;
    color: string;
    item?: string;
}

const COLORS = ["#e5484d", "#0090ff", "#30a46c", "#f76b15", "#8e4ec6", "#d6409f", "#12a594", "#ffb224"];

const API = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/api`;

export class TripStore {
    doc = new Y.Doc();
    entry = $state.raw<TripEntry>({ localId: "", title: "", updated: 0 });
    data = $state.raw<TripDoc | undefined>(undefined);
    log = $state.raw<LogEntry[]>([]);
    loaded = $state(false);
    status = $state<SyncStatus>("local");
    peers = $state.raw<Peer[]>([]);
    canUndo = $state(false);
    canRedo = $state(false);
    me = $state<string | undefined>(undefined);

    #idb?: IndexeddbPersistence;
    #provider?: YProvider;
    #undo: Y.UndoManager;
    #failures = 0;
    #listeners: (() => void)[] = [];

    constructor(entry: TripEntry) {
        this.entry = entry;
        this.me = readMe(entry.localId);
        this.#undo = new Y.UndoManager(rootMap(this.doc), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 800 });
        const refreshUndo = () => {
            this.canUndo = this.#undo.canUndo();
            this.canRedo = this.#undo.canRedo();
        };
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

    /** 這台裝置的使用者名稱（變更紀錄用） */
    get who(): string {
        const m = this.data?.members.find((x) => x.id === this.me);
        return m?.name ?? "訪客";
    }

    async open() {
        this.#idb = new IndexeddbPersistence(`trip:${this.entry.localId}`, this.doc);
        await this.#idb.whenSynced;
        this.refresh();
        if (this.entry.key) this.connect();
        this.loaded = true;
        try {
            await navigator.storage?.persist?.();
        } catch {
            // Safari 可能不支援或拒絕；資料仍以伺服器為準
        }
    }

    /** 從 Yjs 文件重新讀出畫面用的資料（通常自動執行；剛寫入後要立刻讀時手動呼叫） */
    refresh() {
        if (isEmpty(this.doc)) {
            this.data = undefined;
            return;
        }
        const d = readDoc(this.doc);
        this.data = d;
        this.log = logArray(this.doc).toArray();
        if (this.entry.title !== d.trip.title || this.entry.start !== d.trip.start || this.entry.end !== d.trip.end) {
            this.entry = { ...this.entry, title: d.trip.title, start: d.trip.start, end: d.trip.end, updated: Date.now() };
            saveEntry(this.entry);
        }
    }

    connect() {
        const key = this.entry.key;
        if (!key || this.#provider) return;
        const [id, secret] = key.split(".");
        this.status = "connecting";
        const provider = new YProvider(location.host, id, this.doc, {
            prefix: `${API}/room/${id}`,
            params: { k: secret },
            protocol: location.protocol === "https:" ? "wss" : "ws",
            maxBackoffTimeout: 10000,
        });
        this.#provider = provider;
        provider.on("status", ({ status }: { status: string }) => {
            if (status === "connected") {
                this.status = "connected";
                this.#failures = 0;
            } else if (this.status !== "denied") this.status = navigator.onLine ? "connecting" : "offline";
        });
        provider.on("connection-error", () => {
            this.#failures++;
            // 連續失敗時檢查是不是 key 錯了（例如連結被改過）
            if (this.#failures === 3) void this.#checkKey();
        });
        provider.awareness.on("change", () => this.#updatePeers());
        this.setPresence();

        // iOS 切到背景時連線會斷：回到前景或網路恢復時立刻重連
        const wake = () => {
            if (document.visibilityState === "visible" && provider.wsconnected === false && this.status !== "denied") {
                provider.disconnect();
                provider.connect();
            }
        };
        const offline = () => (this.status = "offline");
        document.addEventListener("visibilitychange", wake);
        window.addEventListener("online", wake);
        window.addEventListener("offline", offline);
        this.#listeners.push(
            () => document.removeEventListener("visibilitychange", wake),
            () => window.removeEventListener("online", wake),
            () => window.removeEventListener("offline", offline),
        );
    }

    async #checkKey() {
        try {
            const [id, secret] = this.entry.key!.split(".");
            const r = await fetch(`${API}/room/${id}?k=${encodeURIComponent(secret)}`);
            if (r.status === 403) {
                this.status = "denied";
                this.#provider?.disconnect();
            }
        } catch {
            this.status = "offline";
        }
    }

    setPresence(item?: string) {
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
        return op(this.doc, this.who, ...args);
    }

    undo() {
        this.#undo.undo();
    }

    redo() {
        this.#undo.redo();
    }

    setMe(memberId: string | undefined) {
        this.me = memberId;
        writeMe(this.entry.localId, memberId);
        this.setPresence();
    }

    /** 開始共用：在伺服器建立行程，取得可編輯和唯讀的 key，再把本機資料同步上去 */
    async share(): Promise<void> {
        if (this.entry.key) return;
        const r = await fetch(`${API}/trips`, { method: "POST" });
        if (!r.ok) throw new Error(`建立失敗（${r.status}）`);
        const { edit, view } = (await r.json()) as { edit: string; view: string };
        this.entry = { ...this.entry, key: edit, viewKey: view, role: "edit" };
        saveEntry(this.entry);
        this.connect();
    }

    /** 唯讀連結看到的使用者不會有 viewKey；可編輯的人可以看到兩個連結 */
    links() {
        // 用目前這一頁的網址（舊版 App 在 /trip/old/），共用連結才會打開同一個 App
        const base = `${location.origin}${location.pathname}`;
        const e = this.entry;
        return {
            edit: e.role === "edit" && e.key ? `${base}#/k/${e.key}` : undefined,
            view: e.viewKey ? `${base}#/k/${e.viewKey}` : e.role === "view" && e.key ? `${base}#/k/${e.key}` : undefined,
            calendar: e.viewKey || e.key ? `${location.origin}${API}/cal/${e.viewKey ?? e.key}.ics` : undefined,
        };
    }

    async snapshots(): Promise<{ id: number; at: number; size: number; summary: string }[]> {
        if (!this.entry.key) return [];
        const [id, secret] = this.entry.key.split(".");
        const r = await fetch(`${API}/room/${id}/snapshots?k=${encodeURIComponent(secret)}`);
        return r.ok ? r.json() : [];
    }

    async snapshotDoc(snapshotId: number): Promise<TripDoc | undefined> {
        const [id, secret] = this.entry.key!.split(".");
        const r = await fetch(`${API}/room/${id}/snapshots/${snapshotId}?k=${encodeURIComponent(secret)}`);
        if (!r.ok) return undefined;
        const d = new Y.Doc();
        Y.applyUpdate(d, new Uint8Array(await r.arrayBuffer()));
        return readDoc(d);
    }

    requestSnapshot() {
        this.#provider?.sendMessage("snapshot");
    }

    destroy() {
        for (const f of this.#listeners) f();
        this.#provider?.destroy();
        this.#idb?.destroy();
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
