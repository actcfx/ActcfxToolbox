// 行程狀態的底層：目前打開的行程（session）、拖曳中的狀態，以及讀寫 Yjs 文件的小工具。
// 其他檔案都可以引用這個檔案；這個檔案不引用 state/ 底下的其他檔案。
import type { TripStore } from "../../lib/store.svelte";
import { list, rootMap } from "../../lib/ydoc";
import type { TripDoc } from "../../lib/schema";
import type { Day } from "../types";

// home 是旅程清單（/trip/，沒有打開任何旅程）
export type SessionState = "home" | "loading" | "ready" | "waiting-sync" | "denied" | "invalid-link";

/** 目前的工作階段。放在物件裡，其他檔案才能重新指定這些值（Svelte 不能直接匯出會重新指定的 $state）。 */
class Session {
    store = $state.raw<TripStore | undefined>(undefined);
    ready = $state(false);
    state = $state<SessionState>("loading");
    entriesVersion = $state(0);
    // 伺服器有沒有設定路線和地點的 API（地點在查詢前是 null）
    routesApiAvailable = false;
    placesApiAvailable: boolean | null = null;
}

export const session = new Session();

let uid = 0;
export const nextUid = () => ++uid;
export const nextId = (prefix: string) => `${prefix}-${nextUid()}-${Date.now().toString(36)}`;

export const dragging = $state({
    day: -1,
    preview: null as Day | null,
    id: "",
    lift: null as { day: number; id: string } | null,
});

export function clearRecord(rec: Record<string, unknown>) {
    for (const k of Object.keys(rec)) delete rec[k];
}

export function stripNulls(obj: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== null && v !== undefined) out[k] = v;
    }
    return out;
}

/** 改網址但不觸發 hashchange。push 會留下瀏覽紀錄（可以用上一頁回來），沒有給時取代目前這一筆 */
export function setHashSilently(hash: string, push = false): void {
    if (typeof history === "undefined" || typeof location === "undefined") return;
    if (location.hash === hash) return;
    const url = `${location.pathname}${location.search}${hash}`;
    if (push) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
}

export function docRef(): { store: TripStore; doc: TripDoc } | null {
    const store = session.store;
    if (!store?.data) return null;
    return { store, doc: store.data };
}

export function dayItemsArr(store: TripStore, di: number) {
    const daysArr = list(rootMap(store.doc), "days");
    const dayMap = daysArr.get(di);
    return dayMap ? list(dayMap, "items") : undefined;
}

/** 確保目前行程有雲端房間（共用與階段 4 地圖 API 皆使用此函式） */
export async function ensureRoom(): Promise<string | undefined> {
    const store = session.store;
    if (!store) return undefined;
    const key = await store.ensureRoom();
    session.entriesVersion++;
    setHashSilently(`#/k/${key}`);
    return key;
}
