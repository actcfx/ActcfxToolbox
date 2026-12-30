// 所有修改行程的操作。每個操作在一個 Yjs transaction 裡完成，並寫一筆變更紀錄（誰、何時、做了什麼）。
// 畫面只讀 readDoc() 的結果，修改一律呼叫這裡的函式，所以同步、復原、變更紀錄都一致。
import * as Y from "yjs";
import {
    SCHEMA_VERSION,
    PayMethod,
    TripDoc,
    type Booking,
    type Day,
    type DayReturn,
    type Expense,
    type Item,
    type Member,
    type Place,
    type PoolEntry,
    type Stay,
    type Transfer,
    type Travel,
    type TripInfo,
} from "./schema";
import { findIn, indexIn, list, logArray, mapFrom, mergeMap, nested, newId, patchYMap, rootMap, toPlain, type LogEntry } from "./ydoc";
import { dateRange, localDate, parseTime } from "./time";
import { stayItemPlan } from "./stays";
import { placeMap, scheduleDay } from "./schedule";
import { foldClear, writeFold } from "./clear";
import { migrateLegacyFlights } from "./migrateTransit";
import { categoryOf } from "./tagOf";
import { fromMinor, toMinor } from "./split";
import { keepPayments } from "./payment";

/** 本機操作的 origin；UndoManager 只追蹤這個 origin */
export const LOCAL_ORIGIN = { local: true };
/** 自動計算（交通時間、入住退房項目）的 origin：不進復原紀錄 */
export const AUTO_ORIGIN = { auto: true };
export const MAX_LOG = 500;

type Patch<T> = { [K in keyof T]?: T[K] | null };

/** 讀出目前的行程（補上預設值）。資料有錯時盡量讀出能用的部分。 */
export function readDoc(doc: Y.Doc): TripDoc {
    const raw = migrateLegacyFlights(toPlain(doc)) as Record<string, unknown>;
    dropUnknownMethods(raw);
    const r = TripDoc.safeParse(raw);
    if (r.success) return foldClear(r.data);
    const today = localDate();
    const trip = { title: "未命名旅程", start: today, end: today, timezone: "Asia/Taipei", currency: "TWD", rates: {}, dayStart: "09:00", ...(raw.trip as object) } as TripInfo;
    const arr = <T>(k: string) => (Array.isArray(raw[k]) ? (raw[k] as T[]) : []);
    return foldClear({
        schemaVersion: SCHEMA_VERSION,
        trip,
        members: arr<Member>("members"),
        places: arr<Place>("places"),
        pool: arr<PoolEntry>("pool"),
        stays: arr<Stay>("stays"),
        bookings: arr<Booking>("bookings"),
        days: arr<Day>("days").map((d) => ({ ...d, items: Array.isArray(d.items) ? d.items : [] })),
        expenses: arr<Expense>("expenses"),
        settlement: { currency: trip.currency, byCurrency: false, paid: [], ...(raw.settlement as object) },
    });
}

/** 比較新的版本可能有其他的還錢方式：當成沒有填寫，整份行程才讀得到。文件裡的內容不變 */
function dropUnknownMethods(raw: Record<string, unknown>) {
    const s = raw.settlement as { paid?: unknown } | undefined;
    if (!Array.isArray(s?.paid)) return;
    const known = (t: Transfer | null) => t?.method === undefined || PayMethod.safeParse(t.method).success;
    if (!s.paid.every(known)) raw.settlement = { ...s, paid: s.paid.map((t: Transfer) => (known(t) ? t : { ...t, method: undefined })) };
}

let batchDepth = 0;

function pushLog(doc: Y.Doc, who: string, summary: string) {
    const log = logArray(doc);
    log.push([{ at: new Date().toISOString(), who, summary } satisfies LogEntry]);
    if (log.length > MAX_LOG) log.delete(0, log.length - MAX_LOG);
}

export function commit(doc: Y.Doc, who: string, summary: string, fn: () => void, origin: object = LOCAL_ORIGIN) {
    doc.transact(() => {
        fn();
        if (summary && batchDepth === 0) pushLog(doc, who, summary);
    }, origin);
}

/** 把多個操作放進同一個 Yjs transaction，只寫一筆合併後的變更紀錄 */
export function batchCommit(doc: Y.Doc, who: string, summary: string, fn: () => void, origin: object = LOCAL_ORIGIN) {
    doc.transact(() => {
        batchDepth++;
        try {
            fn();
        } finally {
            batchDepth--;
        }
        if (summary && batchDepth === 0) pushLog(doc, who, summary);
    }, origin);
}

function clean<T>(v: T): T {
    return JSON.parse(JSON.stringify(v));
}

const patchMap = patchYMap;

const root = (doc: Y.Doc) => rootMap(doc);
const days = (doc: Y.Doc) => list(root(doc), "days");
function dayMap(doc: Y.Doc, date: string) {
    return findIn(days(doc), date, "date");
}
function itemsOf(day: Y.Map<unknown>) {
    return list(day, "items");
}

// ── 行程 ──

export interface NewTrip {
    title: string;
    start: string;
    end: string;
    timezone: string;
    currency: string;
    settlementCurrency: string;
    members: string[];
}

export function createTrip(doc: Y.Doc, who: string, t: NewTrip) {
    commit(doc, who, `建立行程「${t.title}」`, () => {
        const r = root(doc);
        r.set("schemaVersion", SCHEMA_VERSION);
        r.set("trip", mapFrom({ title: t.title, start: t.start, end: t.end, timezone: t.timezone, currency: t.currency, rates: {}, dayStart: "09:00" }));
        const members = t.members.filter(Boolean).map((name, i) => ({ id: `m${i + 1}`, name }));
        list(r, "members").insert(0, members.map((m) => mapFrom(m)));
        list(r, "places");
        list(r, "pool");
        list(r, "stays");
        list(r, "bookings");
        list(r, "expenses");
        r.set("settlement", mapFrom({ currency: t.settlementCurrency, byCurrency: false, paid: [] }));
        list(r, "days").insert(0, dateRange(t.start, t.end).map((date) => mapFrom({ date, items: [] })));
    });
}

export function updateTrip(doc: Y.Doc, who: string, patch: Patch<TripInfo>, summary = "修改行程設定") {
    commit(doc, who, summary, () => {
        patchMap(nested(root(doc), "trip"), patch);
        ensureDaysInTx(doc);
    });
}

/** 行程日期範圍內每天都要有一個 day；範圍外的 day 保留（畫面上會提醒） */
function ensureDaysInTx(doc: Y.Doc) {
    const t = nested(root(doc), "trip");
    const start = t.get("start") as string;
    const end = t.get("end") as string;
    if (!start || !end) return;
    const arr = days(doc);
    for (const date of dateRange(start, end)) {
        if (findIn(arr, date, "date")) continue;
        let pos = 0;
        for (const d of arr) {
            if ((d.get("date") as string) < date) pos++;
        }
        arr.insert(pos, [mapFrom({ date, items: [] })]);
    }
}

export function ensureDays(doc: Y.Doc, who: string) {
    commit(doc, who, "", () => ensureDaysInTx(doc), AUTO_ORIGIN);
}

export function restoreDocSnapshot(doc: Y.Doc, who: string, snap: TripDoc, snapshotId: number) {
    commit(doc, who, `還原至快照 #${snapshotId}`, () => {
        mergeMap(rootMap(doc), snap as unknown as Record<string, unknown>);
    });
}

export function importDocYaml(doc: Y.Doc, who: string, next: TripDoc) {
    commit(doc, who, "匯入 YAML 行程", () => {
        mergeMap(rootMap(doc), keepPayments(next, readDoc(doc)) as unknown as Record<string, unknown>);
    });
}

export function updateDay(doc: Y.Doc, who: string, date: string, patch: Patch<Omit<Day, "items" | "date">>) {
    commit(doc, who, `修改 ${date} 的設定`, () => {
        const d = dayMap(doc, date);
        if (d) patchMap(d, patch);
    });
}

export function removeDay(doc: Y.Doc, who: string, date: string) {
    commit(doc, who, `刪除 ${date}`, () => {
        const arr = days(doc);
        const i = indexIn(arr, date, "date");
        if (i >= 0) arr.delete(i, 1);
    });
}

// ── 成員 ──

export function addMember(doc: Y.Doc, who: string, name: string): string {
    const id = newId("m");
    commit(doc, who, `新增成員 ${name}`, () => list(root(doc), "members").push([mapFrom({ id, name })]));
    return id;
}

export function updateMember(doc: Y.Doc, who: string, id: string, patch: Patch<Member>) {
    // 收款方式的內容不寫進變更紀錄
    commit(doc, who, "payment" in patch || "paymentEnc" in patch ? "修改收款方式" : `修改成員 ${patch.name ?? id}`, () => {
        const m = findIn(list(root(doc), "members"), id);
        if (m) patchMap(m, patch);
    });
}

export function removeMember(doc: Y.Doc, who: string, id: string) {
    commit(doc, who, `移除成員 ${id}`, () => {
        const arr = list(root(doc), "members");
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
    });
}

// ── 景點池 ──

export function addPlace(doc: Y.Doc, who: string, place: Omit<Place, "id"> & { id?: string }): string {
    const id = place.id ?? newId("p");
    commit(doc, who, `把「${place.name}」加入景點池`, () => list(root(doc), "places").push([mapFrom({ ...clean(place), id })]));
    return id;
}

export function updatePlace(doc: Y.Doc, who: string, id: string, patch: Patch<Place>, summary?: string) {
    commit(doc, who, summary ?? `修改「${patch.name ?? placeName(doc, id)}」`, () => {
        const m = findIn(list(root(doc), "places"), id);
        if (m) patchMap(m, patch);
    });
}

function placeName(doc: Y.Doc, id: string) {
    return (findIn(list(root(doc), "places"), id)?.get("name") as string) ?? id;
}

/** 刪除地點；從景點池移除參照它的大卡，用到它的行程和備案保留名稱並解除地點關聯 */
export function removePlace(doc: Y.Doc, who: string, id: string) {
    const name = placeName(doc, id);
    commit(doc, who, `從地點清單刪除「${name}」`, () => {
        const arr = list(root(doc), "places");
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
        const poolArr = list(root(doc), "pool");
        for (let k = poolArr.length - 1; k >= 0; k--) {
            if (poolArr.get(k).get("place") === id) poolArr.delete(k, 1);
        }
        for (const d of days(doc)) {
            if (d.get("startPlace") === id) d.delete("startPlace");
            const back = d.get("back") as DayReturn | undefined;
            if (back?.place === id) {
                const { place: _removed, ...rest } = back;
                d.set("back", { ...rest, name: rest.name ?? name });
            }
            for (const it of itemsOf(d)) {
                if (it.get("place") === id) {
                    it.delete("place");
                    if (!it.get("title")) it.set("title", name);
                }
                const tr = it.get("transit");
                if (tr instanceof Y.Map) {
                    if (tr.get("fromPlace") === id) tr.delete("fromPlace");
                    if (tr.get("toPlace") === id) tr.delete("toPlace");
                } else if (tr && typeof tr === "object") {
                    const obj = tr as Record<string, unknown>;
                    if (obj.fromPlace === id || obj.toPlace === id) {
                        const next = { ...obj };
                        if (next.fromPlace === id) delete next.fromPlace;
                        if (next.toPlace === id) delete next.toPlace;
                        it.set("transit", next);
                    }
                }
                for (const parts of [it.get("subs"), it.get("backups")]) {
                    if (!(parts instanceof Y.Array)) continue;
                    for (const part of parts) {
                        if (part instanceof Y.Map && part.get("place") === id) part.delete("place");
                    }
                }
            }
        }
    });
}

// ── 景點池卡片順序與操作 ──

function poolLabel(doc: Y.Doc, entry?: Y.Map<unknown>, id?: string): string {
    if (!entry) return id ?? "景點";
    const name = entry.get("name") as string | undefined;
    if (name) return name;
    const place = entry.get("place") as string | undefined;
    return place ? placeName(doc, place) : (id ?? "景點");
}

function reorderYList(arr: Y.Array<Y.Map<unknown>>, ids: string[]) {
    const curIds = arr.toArray().map((m) => m.get("id") as string);
    const curSet = new Set(curIds);
    const seen = new Set(ids);
    const next = [...ids.filter((x) => curSet.has(x)), ...curIds.filter((x) => !seen.has(x))];
    if (next.join() === curIds.join()) return;
    // 只搬移位置改變的元素，其他元素保持不動（減少同步衝突）
    for (let i = 0; i < next.length; i++) {
        const at = arr.get(i);
        if (at && at.get("id") === next[i]) continue;
        const j = indexIn(arr, next[i]);
        const data = (arr.get(j) as Y.Map<unknown>).toJSON();
        arr.delete(j, 1);
        arr.insert(i, [mapFrom(data)]);
    }
}

export function addPoolEntry(
    doc: Y.Doc,
    who: string,
    entry: Omit<PoolEntry, "id"> & { id?: string },
    index?: number,
    summary?: string,
): string {
    const id = entry.id ?? newId("pool");
    const label = entry.name ?? (entry.place ? placeName(doc, entry.place) : "地點");
    commit(doc, who, summary ?? `把「${label}」加入景點池`, () => {
        const arr = list(root(doc), "pool");
        const m = mapFrom({ ...clean(entry), id });
        if (index === undefined || index >= arr.length) arr.push([m]);
        else arr.insert(Math.max(0, index), [m]);
    });
    return id;
}

export function updatePoolEntry(doc: Y.Doc, who: string, id: string, patch: Patch<PoolEntry>, summary?: string) {
    commit(doc, who, summary ?? `更新景點池「${patch.name ?? poolLabel(doc, findIn(list(root(doc), "pool"), id), id)}」`, () => {
        const m = findIn(list(root(doc), "pool"), id);
        if (m) patchMap(m, patch);
    });
}

export function removePoolEntry(doc: Y.Doc, who: string, id: string) {
    const arr = list(root(doc), "pool");
    const label = poolLabel(doc, findIn(arr, id), id);
    commit(doc, who, `從景點池移除「${label}」`, () => {
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
    });
}

export function reorderPool(doc: Y.Doc, who: string, ids: string[]) {
    commit(doc, who, "調整景點池順序", () => {
        reorderYList(list(root(doc), "pool"), ids);
    });
}

export function duplicatePoolEntry(doc: Y.Doc, who: string, id: string): string | undefined {
    const arr = list(root(doc), "pool");
    const i = indexIn(arr, id);
    if (i < 0) return undefined;
    const copyId = newId("pool");
    const src = (arr.get(i) as Y.Map<unknown>).toJSON() as PoolEntry;
    const label = poolLabel(doc, arr.get(i), id);
    commit(doc, who, `複製景點池「${label}」`, () => {
        arr.insert(i + 1, [mapFrom({ ...clean(src), id: copyId })]);
    });
    return copyId;
}

// ── 行程項目 ──

export function addItem(doc: Y.Doc, who: string, date: string, item: Omit<Item, "id"> & { id?: string }, index?: number, summary?: string): string {
    const id = item.id ?? newId("i");
    const label = item.title ?? (item.place ? placeName(doc, item.place) : "項目");
    commit(doc, who, summary ?? `在 ${date} 加入「${label}」`, () => {
        const d = dayMap(doc, date);
        if (!d) return;
        const arr = itemsOf(d);
        const m = mapFrom({ ...clean(item), id });
        if (index === undefined || index >= arr.length) arr.push([m]);
        else arr.insert(Math.max(0, index), [m]);
    });
    return id;
}

export function updateItem(doc: Y.Doc, who: string, date: string, id: string, patch: Patch<Item>, summary?: string) {
    commit(doc, who, summary ?? `修改 ${date} 的「${itemName(doc, date, id)}」`, () => {
        const d = dayMap(doc, date);
        const m = d && findIn(itemsOf(d), id);
        if (m) {
            writeFold(doc, m);
            patchMap(m, patch);
        }
    });
}

function itemName(doc: Y.Doc, date: string, id: string): string {
    const d = dayMap(doc, date);
    const m = d && findIn(itemsOf(d), id);
    if (!m) return id;
    const kind = m.get("kind");
    const place = m.get("place") as string | undefined;
    const base = (m.get("title") as string) || (place ? placeName(doc, place) : id);
    return kind === "checkin" ? `入住 ${base}` : kind === "checkout" ? `退房 ${base}` : base;
}

export function removeItem(doc: Y.Doc, who: string, date: string, id: string) {
    commit(doc, who, `從 ${date} 移除「${itemName(doc, date, id)}」`, () => {
        const d = dayMap(doc, date);
        if (!d) return;
        const arr = itemsOf(d);
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
    });
}

/** 把項目移到某天的某個位置（同一天或不同天） */
export function moveItem(doc: Y.Doc, who: string, fromDate: string, id: string, toDate: string, toIndex: number) {
    const name = itemName(doc, fromDate, id);
    const summary = fromDate === toDate ? `調整 ${fromDate} 的順序（${name}）` : `把「${name}」從 ${fromDate} 移到 ${toDate}`;
    commit(doc, who, summary, () => {
        const from = dayMap(doc, fromDate);
        const to = dayMap(doc, toDate);
        if (!from || !to) return;
        const src = itemsOf(from);
        const i = indexIn(src, id);
        if (i < 0) return;
        const data = (src.get(i) as Y.Map<unknown>).toJSON();
        src.delete(i, 1);
        const dst = itemsOf(to);
        dst.insert(Math.min(Math.max(0, toIndex), dst.length), [mapFrom(data)]);
    });
}

/** 依 ids 的順序重排一天（拖曳排序用）；ids 裡沒有的項目放到最後 */
export function reorderDay(doc: Y.Doc, who: string, date: string, ids: string[]) {
    commit(doc, who, `調整 ${date} 的順序`, () => {
        const d = dayMap(doc, date);
        if (!d) return;
        reorderYList(itemsOf(d), ids);
    });
}

/** 主行程和其中一個備案互換 */
export function swapBackup(doc: Y.Doc, who: string, date: string, id: string, backupId: string) {
    const d = dayMap(doc, date);
    const m = d && findIn(itemsOf(d), id);
    if (!m) return;
    const backups = m.get("backups");
    if (!(backups instanceof Y.Array)) return;
    const bi = indexIn(backups, backupId);
    if (bi < 0) return;
    const bm = backups.get(bi) as Y.Map<unknown>;
    const nextPlace = bm.get("place") as string | undefined;
    const nextName = bm.get("name") as string;
    const nextCat = bm.get("category") as string | undefined;
    const nextDur = bm.get("duration") as number | undefined;
    const nextNote = bm.get("note") as string | undefined;

    const curPlace = m.get("place") as string | undefined;
    const curTitle = m.get("title") as string | undefined;
    const curLabel = itemName(doc, date, id);

    commit(doc, who, `${date}：把「${curLabel}」換成備案「${nextName}」`, () => {
        writeFold(doc, m);
        const curCat = m.get("category") as NonNullable<Place["category"]> | undefined;
        const curNoCat = m.get("noCategory") as boolean | undefined;
        const curDur = m.get("duration") as number | undefined;
        const placeRec = curPlace ? findIn(list(root(doc), "places"), curPlace) : undefined;
        const prevCat = categoryOf(
            { category: curCat, noCategory: curNoCat },
            placeRec ? { category: placeRec.get("category") as NonNullable<Place["category"]> | undefined } : undefined,
        );
        const prevDur = curDur ?? (placeRec?.get("duration") as number | undefined);
        const prevBackup: Record<string, unknown> = {
            id: newId("bk"),
            name: curTitle || (curPlace ? placeName(doc, curPlace) : curLabel),
            ...(curPlace ? { place: curPlace } : {}),
            ...(prevCat ? { category: prevCat } : {}),
            ...(prevDur !== undefined ? { duration: prevDur } : {}),
        };
        backups.delete(bi, 1);
        backups.insert(0, [mapFrom(prevBackup)]);

        if (nextPlace) {
            m.set("place", nextPlace);
            if (nextName !== placeName(doc, nextPlace)) m.set("title", nextName);
            else m.delete("title");
        } else {
            m.delete("place");
            m.set("title", nextName);
        }
        if (nextCat) {
            m.set("category", nextCat);
            m.delete("noCategory");
        } else {
            m.delete("category");
            const nextPlaceRec = nextPlace ? findIn(list(root(doc), "places"), nextPlace) : undefined;
            if (nextPlaceRec?.get("category")) m.set("noCategory", true);
            else m.delete("noCategory");
        }
        if (nextDur !== undefined) m.set("duration", nextDur);
        else m.delete("duration");
        if (nextNote && !m.get("notes")) m.set("notes", nextNote);

        const travel = m.get("travel") as Travel | undefined;
        if (travel && !travel.pinned) m.set("travel", { mode: travel.mode });
    });
}

export function setTravel(doc: Y.Doc, who: string, date: string, id: string, travel: Travel | null, summary = "") {
    commit(doc, who, summary, () => {
        const d = dayMap(doc, date);
        const m = d && findIn(itemsOf(d), id);
        if (!m) return;
        if (travel) m.set("travel", clean(travel));
        else m.delete("travel");
    }, summary ? LOCAL_ORIGIN : AUTO_ORIGIN);
}

export function setDayBackTravel(doc: Y.Doc, who: string, date: string, back: DayReturn | null, summary = "") {
    commit(doc, who, summary, () => {
        const d = dayMap(doc, date);
        if (!d) return;
        if (back) d.set("back", clean(back));
        else d.delete("back");
    }, summary ? LOCAL_ORIGIN : AUTO_ORIGIN);
}

// ── 飯店 ──

export function addStay(doc: Y.Doc, who: string, stay: Omit<Stay, "id">): string {
    const id = newId("s");
    commit(doc, who, `新增住宿「${placeName(doc, stay.place)}」（${stay.checkIn.date} ～ ${stay.checkOut.date}）`, () => {
        list(root(doc), "stays").push([mapFrom({ ...clean(stay), id })]);
        syncStayItemsInTx(doc);
    });
    return id;
}

export function updateStay(doc: Y.Doc, who: string, id: string, patch: Patch<Stay>) {
    commit(doc, who, `修改住宿「${placeName(doc, (patch.place ?? findIn(list(root(doc), "stays"), id)?.get("place")) as string)}」`, () => {
        const m = findIn(list(root(doc), "stays"), id);
        if (m) patchMap(m, patch);
        syncStayItemsInTx(doc);
    });
}

export function removeStay(doc: Y.Doc, who: string, id: string) {
    commit(doc, who, "刪除住宿", () => {
        const arr = list(root(doc), "stays");
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
        syncStayItemsInTx(doc);
    });
}

/** 讓每天的入住、退房項目和 stays 一致：多的刪掉、時間或地點變了就更新、缺的依時間插入 */
function syncStayItemsInTx(doc: Y.Doc) {
    ensureDaysInTx(doc);
    const plain = readDoc(doc);
    const plan = stayItemPlan(plain);
    const want = new Map(plan.map((p) => [`${p.stay}:${p.kind}`, p]));
    const seen = new Set<string>();
    for (const d of days(doc)) {
        const date = d.get("date") as string;
        const arr = itemsOf(d);
        for (let i = arr.length - 1; i >= 0; i--) {
            const it = arr.get(i);
            const kind = it.get("kind") as string | undefined;
            const stay = it.get("stay") as string | undefined;
            if (!kind || !stay) continue;
            const key = `${stay}:${kind}`;
            const p = want.get(key);
            if (!p || p.date !== date || seen.has(key)) {
                arr.delete(i, 1);
                continue;
            }
            seen.add(key);
            if (it.get("place") !== p.place) it.set("place", p.place);
            if (it.get("start") !== p.start) it.set("start", p.start);
        }
    }
    const places = placeMap(plain);
    for (const p of plan) {
        const key = `${p.stay}:${p.kind}`;
        if (seen.has(key)) continue;
        const d = dayMap(doc, p.date);
        if (!d) continue;
        const cur = readDoc(doc);
        const day = cur.days.find((x) => x.date === p.date) as Day;
        // 依原定的時間排位置，不受延誤影響
        const sched = scheduleDay(cur, { ...day, items: day.items.map((x) => ({ ...x, delay: undefined })) }, places);
        const t = parseTime(p.start) ?? 0;
        // 退房：插在第一個開始時間晚於退房時間的項目前面；入住：同樣依時間，同時間時排在後面
        let pos = sched.slots.findIndex((s) => !s.skipped && (p.kind === "checkout" ? s.begin >= t : s.begin > t));
        if (pos < 0) pos = day.items.length;
        itemsOf(d).insert(pos, [mapFrom({ id: newId("i"), kind: p.kind, stay: p.stay, place: p.place, start: p.start })]);
    }
}

export function syncStayItems(doc: Y.Doc, who: string) {
    commit(doc, who, "", () => syncStayItemsInTx(doc), AUTO_ORIGIN);
}

// ── 訂單 ──

export function addBooking(doc: Y.Doc, who: string, b: Omit<Booking, "id">): string {
    const id = newId("b");
    commit(doc, who, `新增訂單 ${b.provider ?? ""} ${b.orderNo ?? ""}`.trim(), () => list(root(doc), "bookings").push([mapFrom({ ...clean(b), id })]));
    return id;
}

export function updateBooking(doc: Y.Doc, who: string, id: string, patch: Patch<Booking>) {
    commit(doc, who, "修改訂單", () => {
        const m = findIn(list(root(doc), "bookings"), id);
        if (m) patchMap(m, patch);
    });
}

export function removeBooking(doc: Y.Doc, who: string, id: string) {
    commit(doc, who, "刪除訂單", () => {
        const arr = list(root(doc), "bookings");
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
        for (const s of list(root(doc), "stays")) if (s.get("booking") === id) s.delete("booking");
    });
}

// ── 分帳 ──

export function addExpense(doc: Y.Doc, who: string, e: Omit<Expense, "id">): string {
    const id = newId("e");
    commit(doc, who, `新增帳目「${e.title}」`, () => list(root(doc), "expenses").push([mapFrom({ ...clean(e), id })]));
    return id;
}

/** 整筆取代（分帳表單送出時用） */
export function replaceExpense(doc: Y.Doc, who: string, e: Expense) {
    commit(doc, who, `修改帳目「${e.title}」`, () => {
        const m = findIn(list(root(doc), "expenses"), e.id);
        if (!m) return;
        for (const k of [...m.keys()]) if (!(k in e) || (e as Record<string, unknown>)[k] === undefined) m.delete(k);
        patchMap(m, e as unknown as Record<string, unknown>);
    });
}

export function removeExpense(doc: Y.Doc, who: string, id: string) {
    const arr = list(root(doc), "expenses");
    const title = (findIn(arr, id)?.get("title") as string) ?? id;
    commit(doc, who, `刪除帳目「${title}」`, () => {
        const i = indexIn(arr, id);
        if (i >= 0) arr.delete(i, 1);
    });
}

export type UpdateSettlementResult = { ok: true } | { ok: false; reason: "missing_rate" };

export function updateSettlement(doc: Y.Doc, who: string, patch: { currency?: string; byCurrency?: boolean }): UpdateSettlementResult {
    const rawSettlement = root(doc).get("settlement");
    const sRead = rawSettlement instanceof Y.Map ? rawSettlement : undefined;
    const rawTrip = root(doc).get("trip");
    const tRead = rawTrip instanceof Y.Map ? rawTrip : undefined;
    const oldCurrency = (sRead?.get("currency") as string | undefined) || (tRead?.get("currency") as string | undefined);
    const newCurrency = patch.currency;

    if (!newCurrency || newCurrency === oldCurrency) {
        commit(doc, who, "修改結算設定", () => patchMap(nested(root(doc), "settlement"), patch));
        return { ok: true };
    }

    const rawRates = tRead?.get("rates");
    const rawRatesObj =
        rawRates instanceof Y.Map
            ? (rawRates.toJSON() as Record<string, unknown>)
            : rawRates && typeof rawRates === "object"
              ? (rawRates as Record<string, unknown>)
              : {};
    const oldRates: Record<string, number> = {};
    for (const [code, val] of Object.entries(rawRatesObj)) {
        if (typeof val === "number" && Number.isFinite(val) && val > 0) oldRates[code] = val;
    }

    const r = oldRates[newCurrency];
    if (r === undefined) {
        const hasRates = Object.keys(oldRates).length > 0;
        const rawExpenses = root(doc).get("expenses");
        const hasExpenseOverride =
            rawExpenses instanceof Y.Array &&
            rawExpenses.toArray().some((m) => m instanceof Y.Map && (m.get("rate") !== undefined || m.get("settledAmount") !== undefined));
        if (hasRates || hasExpenseOverride) return { ok: false, reason: "missing_rate" };
        commit(doc, who, "修改結算設定", () => patchMap(nested(root(doc), "settlement"), patch));
        return { ok: true };
    }

    commit(doc, who, "修改結算設定", () => {
        const s = nested(root(doc), "settlement");
        const t = nested(root(doc), "trip");
        patchMap(s, patch);
        // 保留未四捨五入的匯率，避免來回切換結算幣別時累積誤差
        const nextRates: Record<string, number> = {};
        for (const [code, val] of Object.entries(oldRates)) {
            if (code !== oldCurrency && code !== newCurrency) nextRates[code] = val / r;
        }
        if (oldCurrency) nextRates[oldCurrency] = 1 / r;
        t.set("rates", nextRates);
        for (const m of list(root(doc), "expenses")) {
            if (!(m instanceof Y.Map)) continue;
            if (m.get("currency") === newCurrency) {
                m.delete("rate");
                m.delete("settledAmount");
                continue;
            }
            const rate = m.get("rate");
            if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
                m.set("rate", rate / r);
            }
            const settledAmount = m.get("settledAmount");
            if (typeof settledAmount === "number" && Number.isFinite(settledAmount)) {
                const converted = fromMinor(toMinor(settledAmount / r, newCurrency), newCurrency);
                m.set("settledAmount", Object.is(converted, -0) ? 0 : converted);
            }
        }
    });
    return { ok: true };
}

export function addTransfer(doc: Y.Doc, who: string, t: Omit<Transfer, "id">, summary: string) {
    commit(doc, who, summary, () => {
        const s = nested(root(doc), "settlement");
        const paid = ((s.get("paid") as Transfer[]) ?? []).slice();
        paid.push({ ...clean(t), id: newId("t") });
        s.set("paid", paid);
    });
}

/** 還錢方式：null 是清除。key 是紀錄的 id；舊的紀錄沒有 id，用 #順序（splitView 的 recordKey） */
export function setTransferMethod(doc: Y.Doc, who: string, key: string, method: PayMethod | null, summary = "修改還錢方式") {
    const now = (rootMap(doc).toJSON().settlement?.paid ?? []) as Transfer[];
    const at = now.findIndex((t, i) => (t.id ?? `#${i}`) === key);
    if (at < 0 || (now[at].method ?? null) === method) return;
    commit(doc, who, summary, () => {
        const { method: _old, ...rest } = now[at];
        nested(root(doc), "settlement").set("paid", now.map((t, i) => (i !== at ? t : method ? { ...rest, method } : rest)));
    });
}

export function removeTransfer(doc: Y.Doc, who: string, id: string) {
    commit(doc, who, "取消一筆還錢紀錄", () => {
        const s = nested(root(doc), "settlement");
        const paid = ((s.get("paid") as Transfer[]) ?? []).filter((t) => t.id !== id);
        s.set("paid", paid);
    });
}
