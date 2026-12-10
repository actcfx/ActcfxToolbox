// 這台裝置開過的行程清單（存在 localStorage）。行程內容本身存在 IndexedDB 和伺服器。
export interface TripEntry {
    /** IndexedDB 名稱用的 id：共用行程用 tripId，只在本機的行程用 local_xxx */
    localId: string;
    title: string;
    start?: string;
    end?: string;
    /** 共用時的 key（<tripId>.<secret>）；role 表示這個 key 是可編輯或唯讀 */
    key?: string;
    viewKey?: string;
    role?: "edit" | "view";
    updated: number;
}

const KEY = "trip-list";

export function loadEntries(): TripEntry[] {
    try {
        const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
}

function store(list: TripEntry[]) {
    try {
        localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
        // 私密瀏覽模式可能不能寫入
    }
}

export function saveEntry(e: TripEntry) {
    const list = loadEntries().filter((x) => x.localId !== e.localId);
    list.unshift(e);
    store(list);
}

export function removeEntry(localId: string) {
    store(loadEntries().filter((x) => x.localId !== localId));
}

export function findEntry(localId: string): TripEntry | undefined {
    return loadEntries().find((x) => x.localId === localId);
}

/** 用連結上的 key 找到或建立清單項目；同一份行程用可編輯 key 開過的話，保留可編輯權限 */
export async function entryFromKey(key: string): Promise<TripEntry | undefined> {
    const [id, secret] = key.split(".");
    if (!id || !secret) return undefined;
    const r = await fetch(`${import.meta.env.BASE_URL}api/room/${id}?k=${encodeURIComponent(secret)}`);
    if (!r.ok) return undefined;
    const { role } = (await r.json()) as { role: "edit" | "view" };
    const old = findEntry(id);
    if (old && old.role === "edit" && role === "view") return old;
    const e: TripEntry = { ...(old ?? { localId: id, title: "共用行程", updated: Date.now() }), key, role };
    if (role === "edit" && old?.viewKey) e.viewKey = old.viewKey;
    saveEntry(e);
    return e;
}

export function newLocalId(): string {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    return "local_" + Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 新建立的行程要寫入的初始內容；TripView 打開空白文件時執行一次 */
export const pendingInit = new Map<string, (doc: import("yjs").Doc) => void>();
