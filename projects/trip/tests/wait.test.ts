import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { computeAlerts } from "../src/lib/alerts";
import { toIcs } from "../src/lib/ics";
import { AUTO_ORIGIN, readDoc } from "../src/lib/ops";
import { scheduleDay } from "../src/lib/schedule";
import type { Item, Place, TripDoc } from "../src/lib/schema";
import { tripTimeline } from "../src/lib/timeline";
import { beforeMinutes, waitOf, waitPatch } from "../src/lib/wait";
import { parseYaml, toYaml } from "../src/lib/yaml";
import { importPlain, indexIn, list, patchYMap, rootMap } from "../src/lib/ydoc";
import { docToDesignView } from "../src/design/docAdapter";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { addMin, buildDay, toMin } from "../src/design/timeline";
import { applyTripMutation } from "../worker/mutate";
import { dayDetail, poolList } from "../worker/view";

type Order = typeof import("../src/design/order.svelte");
let order: Order | undefined;

const makeDoc = (patch: Partial<TripDoc> = {}): TripDoc => ({
    schemaVersion: 2,
    trip: {
        title: "等候測試",
        start: "2027-03-01",
        end: "2027-03-01",
        timezone: "Asia/Tokyo",
        currency: "JPY",
        rates: {},
        dayStart: "09:00",
    },
    members: [],
    places: [],
    pool: [],
    stays: [],
    bookings: [],
    days: [{ date: "2027-03-01", items: [] }],
    expenses: [],
    settlement: { currency: "TWD", byCurrency: false, paid: [] },
    ...patch,
});

const editorResult = (patch: Partial<ItemEditorResult>): ItemEditorResult => ({
    dayIndex: 0,
    name: "測試地點",
    start: "",
    booked: false,
    end: "",
    category: "景點",
    priority: "想去",
    ...patch,
});

const dayStateOff = { late: {}, toggleLate: () => {} };

async function openSample() {
    vi.resetModules();
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("{}", { status: 404 })),
    );
    order = await import("../src/design/order.svelte");
    await order.initSession();
    await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
    return order;
}

function setRawItem(o: Order, di: number, id: string, patch: Record<string, unknown>) {
    const store = o.getStore()!;
    store.transact("測試準備", () => {
        const items = list(list(rootMap(store.doc), "days").get(di), "items");
        patchYMap(items.get(indexIn(items, id)), patch);
    });
}

function setRawPlace(o: Order, placeId: string, patch: Record<string, unknown>) {
    const store = o.getStore()!;
    store.transact("測試準備", () => {
        const places = list(rootMap(store.doc), "places");
        patchYMap(places.get(indexIn(places, placeId)), patch);
    });
}

function setRawPool(o: Order, poolId: string, patch: Record<string, unknown>) {
    const store = o.getStore()!;
    store.transact("測試準備", () => {
        const pool = list(rootMap(store.doc), "pool");
        patchYMap(pool.get(indexIn(pool, poolId)), patch);
    });
}

beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
    });
});

afterEach(() => {
    order?.getStore()?.destroy();
    order = undefined;
    vi.unstubAllGlobals();
});

describe("wait helpers", () => {
    it("waitOf sums first queue (including place.queue) and first leadTime (excluding place.leadTime)", () => {
        expect(waitOf([{ queue: 15, leadTime: 10 }], { queue: 99, leadTime: 150 })).toBe(25);
        expect(waitOf([{ leadTime: 10 }, { queue: 20, leadTime: 30 }], { queue: 40, leadTime: 150 })).toBe(30);
        expect(waitOf([undefined, { queue: 0 }], { queue: 30, leadTime: 150 })).toBe(0);
        expect(waitOf([{}], { queue: 30, leadTime: 150 })).toBe(30);
        expect(waitOf([{}], { leadTime: 150 })).toBe(0);
        expect(waitOf([{ queue: -4.2, leadTime: 10.6 }])).toBe(11);
    });

    it("waitPatch writes rounded non-negative queue and resets leadTime to 0", () => {
        expect(waitPatch(14.6)).toEqual({ queue: 15, leadTime: 0 });
        expect(waitPatch(-5)).toEqual({ queue: 0, leadTime: 0 });
        expect(waitPatch(0)).toEqual({ queue: 0, leadTime: 0 });
    });

    it("beforeMinutes handles stay items, flights, and regular items per D8", () => {
        const airport = { queue: 20, leadTime: 150 };
        expect(beforeMinutes({ kind: "checkin", queue: 10, leadTime: 15 }, undefined, airport)).toBe(0);
        expect(beforeMinutes({ kind: "checkout", queue: 10, leadTime: 15 }, undefined, airport)).toBe(0);
        expect(beforeMinutes({ transit: { mode: "flight", show: "arrive" }, queue: 10, leadTime: 15 }, undefined, airport)).toBe(0);
        expect(beforeMinutes({ transit: { mode: "flight", show: "depart" } }, undefined, airport)).toBe(150);
        expect(beforeMinutes({ transit: { mode: "flight", show: "depart" }, leadTime: 90, queue: 20 }, undefined, airport)).toBe(90);
        expect(beforeMinutes({ transit: { mode: "flight", show: "depart" } }, { leadTime: 120 }, airport)).toBe(120);
        expect(beforeMinutes({}, undefined, airport)).toBe(20);
        expect(beforeMinutes({ queue: 5, leadTime: 10 }, { queue: 30, leadTime: 20 }, airport)).toBe(15);
    });
});

describe("reading, timeline rows, and pool display", () => {
    it("merges queue and leadTime into a single 等候 row and computes fixed-time gap correctly", () => {
        const doc = makeDoc({
            places: [{ id: "p_a", name: "景點甲", queue: 12, duration: 60 }],
            days: [
                {
                    date: "2027-03-01",
                    startTime: "09:00",
                    items: [
                        { id: "first", title: "早午餐", duration: 60 },
                        {
                            id: "orig",
                            place: "p_a",
                            start: "11:00",
                            booked: true,
                            duration: 60,
                            leadTime: 10,
                            travel: { mode: "walk", minutes: 15 },
                        },
                        {
                            id: "copy",
                            origin: "orig",
                            place: "p_a",
                            duration: 30,
                            queue: 8,
                        },
                    ],
                },
            ],
            pool: [{ id: "pool_1", place: "p_a", leadTime: 10 }],
        });
        const view = docToDesignView(doc);
        expect(view.days[0].items[1].queueMin).toBe(22);
        expect(view.days[0].items[1].leadMin).toBeUndefined();
        expect(view.days[0].items[2].queueMin).toBe(18);
        expect(view.pool[0].meta).toContain("等候 22 分");

        const built = buildDay(view.days[0], () => () => {}, dayStateOff);
        const waitRows = built.rows.filter((r) => r.name.startsWith("等候 "));
        expect(waitRows.map((r) => [r.id, r.time, r.name])).toEqual([
            ["orig", "10:38", "等候 22 分"],
            ["copy", "12:00", "等候 18 分"],
        ]);
        const gapRow = built.rows.find((r) => r.name.startsWith("彈性時間 "));
        // 11:00 - 22 (wait) - 15 (travel) = 10:23; first ends at 10:00 -> gap is 23 min
        expect(gapRow?.name).toBe("彈性時間 23 分");
    });
});

describe("schedule, .ics, and alerts", () => {
    it("treats fixed and flexible merged wait identically, keeps airport flight wording, and triggers leave alarm/alert with zero travel", () => {
        const doc = makeDoc({
            places: [{ id: "p_nrt", name: "成田機場", category: "transport", leadTime: 150 }],
            days: [
                {
                    date: "2027-03-01",
                    startTime: "09:00",
                    items: [
                        { id: "prep", title: "出發準備", duration: 60 },
                        { id: "fixed_wait", title: "預約活動", start: "10:30", booked: true, duration: 30, queue: 10, leadTime: 15 },
                        { id: "flex_wait", title: "彈性排隊", duration: 30, queue: 10, leadTime: 15 },
                        { id: "dep", place: "p_nrt", transit: { mode: "flight", show: "depart" }, start: "15:00" },
                    ],
                },
            ],
        });
        const sched = scheduleDay(doc, doc.days[0]);
        expect(sched.slots[1]).toMatchObject({ queue: 25, leadTime: 0, depart: 10 * 60 + 5, begin: 10 * 60 + 30 });
        expect(sched.slots[2]).toMatchObject({ queue: 25, leadTime: 0, depart: 11 * 60, begin: 11 * 60 + 25 });
        expect(sched.slots[3]).toMatchObject({ queue: 0, leadTime: 150, depart: 12 * 60 + 30, begin: 15 * 60 });

        const ics = toIcs(doc, { now: Date.UTC(2027, 2, 1, 0, 0, 0), defaultAlarm: 10 });
        const unfolded = ics.replace(/\r\n /g, "");
        expect(unfolded).toContain("等候 25 分");
        expect(unfolded).not.toContain("排隊約");
        expect(unfolded).toContain("提前 2 小時 30 分 抵達");
        // fixed_wait has travel=0, wait=25 -> triggers leave alarm (-PT30M) instead of defaultAlarm (-PT10M)
        expect(unfolded).toContain("DESCRIPTION:該出發去 預約活動");
        expect(unfolded).toContain("TRIGGER:-PT30M");
        expect(unfolded).not.toContain("DESCRIPTION:預約活動");

        const alerts = computeAlerts(doc, tripTimeline(doc));
        const fixedLeave = alerts.find((a) => a.kind === "leave" && a.itemId === "fixed_wait");
        expect(fixedLeave?.body).toContain("10:30 開始，等候 25 分");
        const flightLeave = alerts.find((a) => a.kind === "leave" && a.itemId === "dep");
        expect(flightLeave?.body).toContain("15:00 開始，要提前 2 小時 30 分 抵達");
    });
});

describe("MCP views, mutations, and YAML round-trip", () => {
    it("exposes merged queue in dayDetail/poolList without leadTime on regular items/pool, clears legacy leadTime on update_items, and preserves legacy YAML round-trip", () => {
        const doc = makeDoc({
            places: [{ id: "p_nrt", name: "成田機場", category: "transport", leadTime: 150, queue: 0 }],
            pool: [{ id: "pool_legacy", name: "舊景點", queue: 15, leadTime: 10 }],
            days: [
                {
                    date: "2027-03-01",
                    startTime: "09:00",
                    items: [
                        { id: "legacy_it", title: "舊行程", queue: 15, leadTime: 10 },
                        { id: "dep", place: "p_nrt", transit: { mode: "flight", show: "depart" }, start: "15:00" },
                    ],
                },
            ],
        });

        const detail = dayDetail(doc, 0);
        expect(detail.items[0]).toMatchObject({ id: "legacy_it", queue: 25, leadTime: undefined });
        expect(detail.items[1]).toMatchObject({ id: "dep", queue: undefined, leadTime: 150 });

        const pool = poolList(doc);
        expect(pool[0]).toMatchObject({ id: "pool_legacy", queue: 25 });
        expect(pool[0]).not.toHaveProperty("leadTime");

        const parsed = parseYaml(toYaml(doc));
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
            expect(parsed.doc.days[0].items[0]).toMatchObject({ queue: 15, leadTime: 10 });
            expect(parsed.doc.pool[0]).toMatchObject({ queue: 15, leadTime: 10 });
        }

        const ydoc = new Y.Doc();
        importPlain(ydoc, doc, AUTO_ORIGIN);
        applyTripMutation(ydoc, "AI", {
            command: {
                kind: "update_items",
                items: [{ id: "legacy_it", patch: { queue: 40 } }],
                pool: [{ id: "pool_legacy", patch: { queue: 35 } }],
            },
        });
        const after = readDoc(ydoc);
        expect(after.days[0].items[0]).toMatchObject({ queue: 40, leadTime: 0 });
        expect(after.pool[0]).toMatchObject({ queue: 35, leadTime: 0 });

        applyTripMutation(ydoc, "AI", {
            force: true,
            command: {
                kind: "update_items",
                items: [{ id: "legacy_it", patch: { queue: null } }],
                pool: [{ id: "pool_legacy", patch: { queue: null } }],
            },
        });
        const cleared = readDoc(ydoc);
        expect(cleared.days[0].items[0]).not.toHaveProperty("queue");
        expect(cleared.days[0].items[0]).not.toHaveProperty("leadTime");
        expect(cleared.pool[0]).not.toHaveProperty("queue");
        expect(cleared.pool[0]).not.toHaveProperty("leadTime");
    });
});

describe("order.svelte.ts saving, undo, copy freeze, and flights", () => {
    it("does not rewrite legacy { queue: 15, leadTime: 10 } when editing other fields (D7), writes waitPatch on wait edit, and undoes in 1 step", async () => {
        const o = await openSample();
        setRawItem(o, 0, "sensoji", { queue: 15, leadTime: 10 });
        const draft = o.draftForItem(0, "sensoji")!;
        expect(draft.queue).toBe("25");
        expect(draft.lead).toBe("");

        // Edit duration only
        o.updateItem(0, "sensoji", editorResult({ name: draft.name, duration: 75, queue: 25, info: draft.info, notes: draft.notes }));
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")).toMatchObject({ duration: 75, queue: 15, leadTime: 10 });

        // Edit wait time
        o.updateItem(0, "sensoji", editorResult({ name: draft.name, duration: 75, queue: 35, info: draft.info, notes: draft.notes }));
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")).toMatchObject({ duration: 75, queue: 35, leadTime: 0 });
        o.undo();
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")).toMatchObject({ duration: 75, queue: 15, leadTime: 10 });

        // Clear / set 0 does not fall back to place.queue
        setRawPlace(o, "p_sensoji", { queue: 40 });
        o.updateItem(0, "sensoji", editorResult({ name: draft.name, duration: 75, queue: undefined, info: draft.info, notes: draft.notes }));
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")).toMatchObject({ queue: 0, leadTime: 0 });
        expect(o.draftForItem(0, "sensoji")!.queue).toBe("");
    });

    it("handles create with undefined (inherits place.queue), 0 (saves 0), and 15 (saves 15)", async () => {
        const o = await openSample();
        const place = { googlePlaceId: "g-wait", name: "排隊店" };
        o.createPoolPlace(editorResult({ name: "排隊店", place, queue: 30 }));

        const inheritId = o.createItem(editorResult({ name: "排隊店", place }));
        const inheritRaw = o.rawTripDoc()!.days[0].items.find((x) => x.id === inheritId)!;
        expect(inheritRaw).not.toHaveProperty("queue");
        expect(inheritRaw).not.toHaveProperty("leadTime");
        expect(o.draftForItem(0, inheritId)!.queue).toBe("30");

        const zeroId = o.createItem(editorResult({ name: "排隊店", place, queue: 0 }));
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === zeroId)).toMatchObject({ queue: 0, leadTime: 0 });
        expect(o.draftForItem(0, zeroId)!.queue).toBe("");

        const fifteenId = o.createItem(editorResult({ name: "排隊店", place, queue: 15 }));
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === fifteenId)).toMatchObject({ queue: 15, leadTime: 0 });
        expect(o.draftForItem(0, fifteenId)!.queue).toBe("15");
    });

    it("handles pool create, movePoolToDay, toPool, clear, and update", async () => {
        const o = await openSample();
        const pid = o.createPoolPlace(editorResult({ name: "新景點", queue: 50 }));
        expect(o.rawTripDoc()!.pool.find((x) => x.id === pid)).toMatchObject({ queue: 50, leadTime: 0 });

        const itemId = o.movePoolToDay(0, pid, 1)!;
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === itemId)).toMatchObject({ queue: 50, leadTime: 0 });

        const backPoolId = o.toPool(0, itemId, 0)!;
        expect(o.rawTripDoc()!.pool.find((x) => x.id === backPoolId)).toMatchObject({ queue: 50, leadTime: 0 });

        o.updatePoolPlace(backPoolId, editorResult({ name: "新景點", queue: 0 }));
        expect(o.rawTripDoc()!.pool.find((x) => x.id === backPoolId)).toMatchObject({ queue: 0, leadTime: 0 });

        // With linked place having queue: 20, clearing writes { queue: 0, leadTime: 0 }
        const linkedId = o.createPoolPlace(editorResult({ name: "有預設", place: { googlePlaceId: "g-lp", name: "有預設" }, queue: 20 }));
        o.updatePoolPlace(linkedId, editorResult({ name: "有預設", queue: undefined }));
        expect(o.rawTripDoc()!.pool.find((x) => x.id === linkedId)).toMatchObject({ queue: 0, leadTime: 0 });
    });

    it("freezes legacy partial copies when origin wait is edited, stores single wait on duplicate, and undoes both in 1 step", async () => {
        const o = await openSample();
        setRawItem(o, 0, "sensoji", { queue: 15, leadTime: 10 });
        const dupId = o.duplicateItem(0, "sensoji")!;
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === dupId)).toMatchObject({ queue: 25, leadTime: 0 });

        // Simulate legacy partial copy that only stored leadTime: 10 (inherits queue: 15 from sensoji -> 25 total)
        setRawItem(o, 0, dupId, { queue: null, leadTime: 10 });
        expect(o.draftForItem(0, dupId)!.queue).toBe("25");

        // Edit origin wait from 25 -> 40
        const draft = o.draftForItem(0, "sensoji")!;
        o.updateItem(0, "sensoji", editorResult({ name: draft.name, duration: 60, queue: 40, info: draft.info, notes: draft.notes }));
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")).toMatchObject({ queue: 40, leadTime: 0 });
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === dupId)).toMatchObject({ queue: 25, leadTime: 0 });

        // One undo restores both origin and legacy copy
        o.undo();
        expect(o.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")).toMatchObject({ queue: 15, leadTime: 10 });
        const copyAfterUndo = o.rawTripDoc()!.days[0].items.find((x) => x.id === dupId)!;
        expect(copyAfterUndo).not.toHaveProperty("queue");
        expect(copyAfterUndo.leadTime).toBe(10);
    });

    it("keeps flight edit and duplicate unchanged (leadTime preserved, queue absent)", async () => {
        const o = await openSample();
        const last = o.shownDays().length - 1;
        const dep = o.draftForItem(last, "flight")!;
        o.updateItem(last, "flight", editorResult({ dayIndex: last, name: dep.name, start: dep.start, transit: { mode: "flight", show: "depart", from: "NRT", fromTerminal: "T2", to: "TPE", toTerminal: "T1", departDate: "2027-03-05", departTime: "11:00", arriveTime: "14:30" }, lead: 180, info: dep.info, notes: dep.notes }));
        const saved = o.rawTripDoc()!.days[last].items.find((x) => x.id === "flight")!;
        expect(saved.leadTime).toBe(180);
        expect(saved).not.toHaveProperty("queue");

        setRawItem(o, last, "flight", { queue: 99 });
        const copyId = o.duplicateItem(last, "flight")!;
        const copy = o.rawTripDoc()!.days[last].items.find((x) => x.id === copyId)!;
        expect(copy.leadTime).toBe(180);
        expect(copy).not.toHaveProperty("queue");
    });

    it("also keeps legacy partial pool entry cleared cleanly on updatePoolPlace", async () => {
        const o = await openSample();
        setRawPool(o, "淺草寺", { leadTime: 10 });
        expect(o.draftForPoolEdit("淺草寺")!.queue).toBe("10");
        o.updatePoolPlace("淺草寺", editorResult({ name: "淺草寺", queue: 20 }));
        expect(o.rawTripDoc()!.pool.find((x) => x.id === "淺草寺")).toMatchObject({ queue: 20, leadTime: 0 });
    });
});

describe("Airport Rule D8", () => {
    it("1. regular item at Narita Airport (place.leadTime: 150) has 0 wait time in UI, schedule, and MCP", () => {
        const doc = makeDoc({
            places: [{ id: "p_nrt", name: "成田機場第 2 航廈", category: "transport", leadTime: 150 }],
            days: [
                {
                    date: "2027-03-01",
                    startTime: "09:00",
                    items: [{ id: "shop", place: "p_nrt", title: "機場免稅店", duration: 60 }],
                },
            ],
        });
        const view = docToDesignView(doc);
        expect(view.days[0].items[0].queueMin).toBeUndefined();
        expect(view.days[0].items[0].leadMin).toBeUndefined();
        const built = buildDay(view.days[0], () => () => {}, dayStateOff);
        expect(built.rows.some((r) => r.kind === "wait")).toBe(false);

        const sched = scheduleDay(doc, doc.days[0]);
        expect(sched.slots[0]).toMatchObject({ queue: 0, leadTime: 0, begin: 9 * 60 });

        const detail = dayDetail(doc, 0);
        expect(detail.items[0].queue).toBeUndefined();
        expect(detail.items[0].leadTime).toBeUndefined();
    });

    it("2. moving a departing flight (leadTime: 150) to pool via UI toPool and MCP item_to_pool drops leadTime/queue", async () => {
        const o = await openSample();
        const last = o.shownDays().length - 1;
        const flightBefore = o.rawTripDoc()!.days[last].items.find((x) => x.id === "flight")!;
        expect(flightBefore.leadTime).toBe(150);

        // MCP item_to_pool
        const ydoc = new Y.Doc();
        importPlain(ydoc, o.rawTripDoc()!, AUTO_ORIGIN);
        const out = applyTripMutation(ydoc, "AI", {
            force: true,
            command: {
                kind: "move_items",
                moves: [{ action: "item_to_pool", id: "flight", fromDay: String(last + 1), poolIndex: 0 }],
            },
        });
        const mcpPoolId = out.created.pool![0];
        const mcpDoc = readDoc(ydoc);
        const mcpEntry = mcpDoc.pool.find((x) => x.id === mcpPoolId)!;
        expect(mcpEntry).not.toHaveProperty("leadTime");
        expect(mcpEntry).not.toHaveProperty("queue");

        // UI toPool -> movePoolToDay
        o.removePlace("成田機場第 2 航廈");
        setRawItem(o, last, "flight", { queue: 20 });
        const poolId = o.toPool(last, "flight", 0)!;
        const poolRaw = o.rawTripDoc()!.pool.find((x) => x.id === poolId)!;
        expect(poolRaw).not.toHaveProperty("leadTime");
        expect(poolRaw).not.toHaveProperty("queue");
        expect(o.draftForPoolEdit(poolId)!.queue).toBe("");

        const backId = o.movePoolToDay(0, poolId, 1)!;
        expect(o.shownDays()[0].items.find((x) => x.id === backId)?.queueMin).toBeUndefined();
        expect(o.shownDays()[0].items.find((x) => x.id === backId)?.leadMin).toBeUndefined();
    });

    it("3. departing flight at Narita Airport still inherits place.leadTime: 150", () => {
        const doc = makeDoc({
            places: [{ id: "p_nrt", name: "成田機場第 2 航廈", category: "transport", leadTime: 150 }],
            days: [
                {
                    date: "2027-03-01",
                    startTime: "09:00",
                    items: [{ id: "dep", place: "p_nrt", transit: { mode: "flight", show: "depart" }, start: "15:00" }],
                },
            ],
        });
        const view = docToDesignView(doc);
        expect(view.days[0].items[0].leadMin).toBe(150);
        const built = buildDay(view.days[0], () => () => {}, dayStateOff);
        expect(built.rows[0].name).toBe("提前 2 小時 30 分到機場");
        expect(built.rows[0].time).toBe("12:30");
    });
});

describe("12,288-combo legacy equivalence", () => {
    it("matches pre-merge two-field formula for start, end, and warn times across 12,288 combinations", () => {
        const optNums4 = [undefined, 0, 10, 20];
        const origNums4 = [undefined, 0, 8, 18];
        const placeQueues = [undefined, 12];
        const placeLeads = [undefined, 0];
        const modes = ["flex", "pinned", "booked"] as const;
        const travels = [0, 15];
        const delays = [0, 25];
        const prevEnd = "10:00";

        let checked = 0;
        for (const iq of optNums4) {
            for (const il of optNums4) {
                for (const oq of origNums4) {
                    for (const ol of origNums4) {
                        for (const pq of placeQueues) {
                            for (const pl of placeLeads) {
                                for (const mode of modes) {
                                    for (const travel of travels) {
                                        for (const delay of delays) {
                                            const originPlace: Place = {
                                                id: "p_origin",
                                                name: "起點",
                                                duration: 60,
                                            };
                                            const place: Place = {
                                                id: "p_spot",
                                                name: "景點",
                                                duration: 60,
                                                ...(pq !== undefined ? { queue: pq } : {}),
                                                ...(pl !== undefined ? { leadTime: pl } : {}),
                                            };
                                            const origin: Item = {
                                                id: "orig",
                                                place: "p_origin",
                                                ...(oq !== undefined ? { queue: oq } : {}),
                                                ...(ol !== undefined ? { leadTime: ol } : {}),
                                            };
                                            const target: Item = {
                                                id: "target",
                                                place: "p_spot",
                                                origin: "orig",
                                                duration: 60,
                                                ...(iq !== undefined ? { queue: iq } : {}),
                                                ...(il !== undefined ? { leadTime: il } : {}),
                                                ...(mode !== "flex" ? { start: "10:30" } : {}),
                                                ...(mode === "booked" ? { booked: true, hold: 10 } : {}),
                                                ...(travel > 0 ? { travel: { mode: "walk", minutes: travel, pinned: true } } : {}),
                                                ...(delay > 0 ? { delay } : {}),
                                            };
                                            const doc = makeDoc({
                                                places: [originPlace, place],
                                                days: [
                                                    {
                                                        date: "2027-03-01",
                                                        startTime: "09:00",
                                                        items: [origin, target],
                                                    },
                                                ],
                                            });
                                            // Override prevEnd accurately from the view's first item end
                                            const view = docToDesignView(doc, { sim: true });
                                            const actualPrevEnd = view.days[0].items[0].end;
                                            const actual = view.days[0].items[1];

                                            const oldQueue = iq ?? oq ?? pq ?? 0;
                                            const oldLead = il !== undefined ? il : (ol ?? pl ?? 0);
                                            const totalWait = oldQueue + oldLead;

                                            let expTime: string;
                                            let expEnd: string;
                                            let expWarn: string | undefined;
                                            if (mode === "flex") {
                                                expTime = addMin(actualPrevEnd, travel + totalWait);
                                                expEnd = addMin(expTime, 60);
                                                expWarn = delay > 0 ? `+${delay}` : undefined;
                                            } else {
                                                expTime = "10:30";
                                                expEnd = "11:30";
                                                const by = toMin(actualPrevEnd) + travel + oldLead + oldQueue - toMin(expTime);
                                                expWarn = by > 0 ? `+${by}` : undefined;
                                            }

                                            // Keep assertion fast while checking exact equality
                                            if (actual.time !== expTime || actual.end !== expEnd || actual.warn !== expWarn) {
                                                expect({ actual: [actual.time, actual.end, actual.warn], iq, il, oq, ol, pq, pl, mode, travel, delay, actualPrevEnd }).toEqual({
                                                    actual: [expTime, expEnd, expWarn],
                                                    iq,
                                                    il,
                                                    oq,
                                                    ol,
                                                    pq,
                                                    pl,
                                                    mode,
                                                    travel,
                                                    delay,
                                                    actualPrevEnd,
                                                });
                                            }
                                            // Suppress unused constant check
                                            void prevEnd;
                                            checked++;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        expect(checked).toBe(12288);
    });
});
