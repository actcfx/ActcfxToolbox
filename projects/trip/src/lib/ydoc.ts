// 純物件（TripDoc）和 Yjs 文件之間的轉換。
// 結構：doc.getMap("trip") 是整份行程；有 id 的清單（places、days、items…）是 Y.Array<Y.Map>，
// 每個欄位分開同步，兩個人同時改同一個地點的不同欄位不會互相蓋掉。
// 其他小物件（window、travel、split、tips…）整個當成一個值，最後寫入的人為準。
import * as Y from "yjs";
import type { TripDoc } from "./schema";

export const ROOT = "trip";
export const LOG = "log";

/** 這些 key 的值是「有 id 的清單」，每個元素是 Y.Map */
const ENTITY_LISTS = new Set(["members", "places", "pool", "stays", "bookings", "days", "items", "subs", "backups", "expenses"]);
/** 這些 key 的值是 Y.Map（欄位分開同步） */
const NESTED_MAPS = new Set(["trip", "settlement"]);

export type YTrip = Y.Map<unknown>;

export function rootMap(doc: Y.Doc): YTrip {
    return doc.getMap(ROOT);
}

export function logArray(doc: Y.Doc): Y.Array<LogEntry> {
    return doc.getArray(LOG);
}

export interface LogEntry {
    at: string;
    who: string;
    summary: string;
}

const entityKey = (o: Record<string, unknown>) => (o.id ?? o.date) as string | undefined;

function toY(key: string, value: unknown): unknown {
    if (Array.isArray(value) && ENTITY_LISTS.has(key)) {
        const arr = new Y.Array<Y.Map<unknown>>();
        arr.insert(0, value.map((v) => mapFrom(v as Record<string, unknown>)));
        return arr;
    }
    if (value && typeof value === "object" && !Array.isArray(value) && NESTED_MAPS.has(key)) {
        return mapFrom(value as Record<string, unknown>);
    }
    return clone(value);
}

export function mapFrom(obj: Record<string, unknown>): Y.Map<unknown> {
    const m = new Y.Map<unknown>();
    for (const [k, v] of Object.entries(obj)) if (v !== undefined) m.set(k, toY(k, v));
    return m;
}

function clone<T>(v: T): T {
    return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

/** Yjs → 純物件（還沒驗證，欄位可能缺） */
export function toPlain(doc: Y.Doc): Partial<TripDoc> {
    return rootMap(doc).toJSON() as Partial<TripDoc>;
}

export function isEmpty(doc: Y.Doc): boolean {
    return rootMap(doc).size === 0;
}

function equal(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/** 把 obj 合併進 Y.Map：相同的欄位不動，只改有變的；obj 沒有的欄位刪掉 */
export function mergeMap(ymap: Y.Map<unknown>, obj: Record<string, unknown>) {
    for (const k of [...ymap.keys()]) if (!(k in obj) || obj[k] === undefined) ymap.delete(k);
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined) continue;
        const cur = ymap.get(k);
        if (ENTITY_LISTS.has(k) && Array.isArray(v)) {
            if (cur instanceof Y.Array) mergeList(cur as Y.Array<Y.Map<unknown>>, v as Record<string, unknown>[]);
            else ymap.set(k, toY(k, v));
        } else if (NESTED_MAPS.has(k) && v && typeof v === "object" && !Array.isArray(v)) {
            if (cur instanceof Y.Map) mergeMap(cur, v as Record<string, unknown>);
            else ymap.set(k, toY(k, v));
        } else if (cur instanceof Y.AbstractType || !equal(cur, v)) {
            ymap.set(k, clone(v));
        }
    }
}

/** 局部更新 Y.Map：null / undefined / 空字串會刪掉該欄位；有設定的子清單或嵌套物件保持 CRDT 合併 */
export function patchYMap(ymap: Y.Map<unknown>, patch: Record<string, unknown>) {
    for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === "") {
            ymap.delete(k);
            continue;
        }
        const cur = ymap.get(k);
        if (ENTITY_LISTS.has(k) && Array.isArray(v)) {
            if (cur instanceof Y.Array) mergeList(cur as Y.Array<Y.Map<unknown>>, v as Record<string, unknown>[]);
            else ymap.set(k, toY(k, v));
        } else if (NESTED_MAPS.has(k) && typeof v === "object" && !Array.isArray(v)) {
            if (cur instanceof Y.Map) mergeMap(cur, v as Record<string, unknown>);
            else ymap.set(k, toY(k, v));
        } else if (cur instanceof Y.AbstractType || !equal(cur, v)) {
            ymap.set(k, clone(v));
        }
    }
}

/** 用 id（days 用 date）合併清單：保留原本的元素，只改有變的部分，順序照 target */
export function mergeList(yarr: Y.Array<Y.Map<unknown>>, target: Record<string, unknown>[]) {
    for (let i = 0; i < target.length; i++) {
        const t = target[i];
        const key = entityKey(t);
        const cur = yarr.length > i ? yarr.get(i) : undefined;
        if (cur instanceof Y.Map && key !== undefined && entityKey(cur.toJSON()) === key) {
            mergeMap(cur, t);
            continue;
        }
        // 在後面找到同一個 id：搬到這個位置（Yjs 沒有搬移，只能刪掉再插入）
        for (let j = i + 1; j < yarr.length; j++) {
            const m = yarr.get(j);
            if (m instanceof Y.Map && key !== undefined && entityKey(m.toJSON()) === key) {
                yarr.delete(j, 1);
                break;
            }
        }
        yarr.insert(i, [mapFrom(t)]);
    }
    if (yarr.length > target.length) yarr.delete(target.length, yarr.length - target.length);
}

/** 用 id 合併整份行程（匯入 YAML、還原快照都用這個），在同一個 transaction 裡完成 */
export function importPlain(doc: Y.Doc, data: TripDoc, origin?: unknown) {
    doc.transact(() => mergeMap(rootMap(doc), data as unknown as Record<string, unknown>), origin);
}

/** 找到清單裡 id 符合的 Y.Map */
export function findIn(list: unknown, id: string, key = "id"): Y.Map<unknown> | undefined {
    if (!(list instanceof Y.Array)) return undefined;
    for (const m of list) if (m instanceof Y.Map && m.get(key) === id) return m;
    return undefined;
}

export function indexIn(list: Y.Array<unknown>, id: string, key = "id"): number {
    let i = 0;
    for (const m of list) {
        if (m instanceof Y.Map && m.get(key) === id) return i;
        i++;
    }
    return -1;
}

export function list(map: Y.Map<unknown>, key: string): Y.Array<Y.Map<unknown>> {
    let a = map.get(key);
    if (!(a instanceof Y.Array)) {
        a = new Y.Array<Y.Map<unknown>>();
        map.set(key, a);
    }
    return a as Y.Array<Y.Map<unknown>>;
}

export function nested(map: Y.Map<unknown>, key: string): Y.Map<unknown> {
    let m = map.get(key);
    if (!(m instanceof Y.Map)) {
        m = new Y.Map<unknown>();
        map.set(key, m);
    }
    return m as Y.Map<unknown>;
}

/** 隨機 id，例如 p_k3x9a2 */
export function newId(prefix: string): string {
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    const s = Array.from(a, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
    return `${prefix}_${s}`;
}
