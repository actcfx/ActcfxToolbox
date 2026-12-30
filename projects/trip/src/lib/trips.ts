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
    /** 已經有 key，但是這台裝置的內容還沒有換成加密的收款方式：下次打開時先換好才連線 */
    unsealed?: boolean;
    updated: number;
}

const KEY = "trip-list";
// 這台裝置已經有旅程內容時，確認 key 的權限最多等這麼久
const ROLE_WAIT_MS = 4000;

function apiBase(): string {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
    return `${base.replace(/\/$/, "")}/api`;
}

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

export function tripIdOf(e: Pick<TripEntry, "key" | "viewKey">): string | undefined {
    const raw = e.key || e.viewKey;
    if (!raw) return undefined;
    const i = raw.indexOf(".");
    return i > 0 ? raw.slice(0, i) : undefined;
}

export function findEntryByTripId(tripId: string): TripEntry | undefined {
    if (!tripId) return undefined;
    const entries = loadEntries();
    return entries.find((x) => x.localId === tripId) ?? entries.find((x) => tripIdOf(x) === tripId);
}

export type HashRoute =
    | { kind: "key"; key: string }
    | { kind: "local"; localId: string }
    | { kind: "none" };

export function parseHashRoute(hash: string): HashRoute {
    const trimmed = hash.trim();
    const mKey = /^#\/k\/([^/?#]+)/.exec(trimmed);
    if (mKey?.[1]) {
        try {
            return { kind: "key", key: decodeURIComponent(mKey[1]) };
        } catch {
            return { kind: "key", key: mKey[1] };
        }
    }
    const mLocal = /^#\/t\/([^/?#]+)/.exec(trimmed);
    if (mLocal?.[1]) {
        try {
            return { kind: "local", localId: decodeURIComponent(mLocal[1]) };
        } catch {
            return { kind: "local", localId: mLocal[1] };
        }
    }
    return { kind: "none" };
}

/** 依 memberId 或暱稱（name:xxx）解析目前使用者顯示名稱 */
export function resolveWho(members: { id: string; name: string }[] | undefined, me: string | undefined): string {
    if (!me) return "訪客";
    const found = members?.find((x) => x.id === me);
    if (found?.name) return found.name;
    if (me.startsWith("name:")) {
        const nick = me.slice(5).trim();
        return nick || "訪客";
    }
    return "訪客";
}

/** 用連結上的 key 找到或建立清單項目；同一份行程用可編輯 key 開過的話，保留可編輯權限 */
export async function entryFromKey(key: string): Promise<TripEntry | undefined> {
    const parts = key.split(".");
    const [id, secret] = parts;
    if (parts.length !== 2 || !id || !secret) return undefined;
    const old = findEntryByTripId(id);
    const saved = old && (old.key === key || old.viewKey === key || old.role === "edit") ? old : undefined;
    let role: "edit" | "view";
    try {
        // 這台裝置已經有這份旅程時，網路太慢或伺服器錯誤都先打開存下來的內容
        const r = await fetch(`${apiBase()}/room/${id}?k=${encodeURIComponent(secret)}`, saved ? { signal: AbortSignal.timeout(ROLE_WAIT_MS) } : undefined);
        if (saved && r.status >= 500) return saved;
        if (!r.ok) return undefined;
        role = ((await r.json()) as { role: "edit" | "view" }).role;
    } catch {
        // 離線重載已開過的共用行程時，保留既有本機項目讓畫面讀取 IndexedDB 快取
        return saved;
    }
    if (old && old.role === "edit" && role === "view") {
        const kept: TripEntry = { ...old, viewKey: old.viewKey ?? key, updated: Date.now() };
        saveEntry(kept);
        return kept;
    }
    const e: TripEntry = {
        ...(old ?? { localId: id, title: "共用行程", updated: Date.now() }),
        key,
        role,
        updated: Date.now(),
    };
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
