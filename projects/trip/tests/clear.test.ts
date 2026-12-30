import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { CLEAR_SUB_PREFIX, foldClear, MAX_DURATION, writeFold } from "../src/lib/clear";
import { AUTO_ORIGIN, commit, LOCAL_ORIGIN, readDoc, swapBackup, updateItem as opsUpdateItem } from "../src/lib/ops";
import { scheduleDay } from "../src/lib/schedule";
import type { Item, TripDoc } from "../src/lib/schema";
import { createUndoManager } from "../src/lib/undo";
import { diffDocs, parseYaml, toYaml } from "../src/lib/yaml";
import { importPlain, list, rootMap, toPlain } from "../src/lib/ydoc";
import { docToDesignView, endOfViewItem } from "../src/design/docAdapter";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { applyTripMutation, MutateRequest } from "../worker/mutate";

function baseDoc(items: Item[], overrides: Partial<TripDoc> = {}): TripDoc {
    return {
        schemaVersion: 2,
        trip: {
            title: "clear 測試",
            start: "2027-05-01",
            end: "2027-05-01",
            timezone: "Asia/Tokyo",
            currency: "JPY",
            rates: {},
            dayStart: "09:00",
        },
        members: [],
        places: [
            { id: "p_a", name: "景點 A", category: "sight", duration: 60 },
            { id: "p_b", name: "景點 B", category: "food", duration: 45 },
            { id: "p_hotel", name: "測試飯店", category: "hotel" },
            { id: "p_nrt", name: "成田機場", category: "transport" },
        ],
        pool: [{ id: "pool_b", place: "p_b", duration: 30 }],
        stays: [],
        bookings: [],
        days: [{ date: "2027-05-01", startTime: "09:00", items }],
        expenses: [],
        settlement: { currency: "JPY", byCurrency: false, paid: [] },
        ...overrides,
    };
}

function summarizeSchedule(doc: TripDoc) {
    const s = scheduleDay(doc, doc.days[0]);
    return {
        end: s.end,
        slots: s.slots.map((x) => ({
            id: x.item.id,
            depart: x.depart,
            arrive: x.arrive,
            begin: x.begin,
            effectiveEnd: x.end + (x.item.clear?.minutes ?? 0),
            gap: x.gap,
            conflicts: x.conflicts.map((c) => `${c.kind}:${c.message}`),
        })),
    };
}

function summarizeView(doc: TripDoc) {
    const d = docToDesignView(doc, { sim: true }).days[0];
    return {
        depart: d.depart,
        backTime: d.backTime,
        items: d.items.map((it) => ({
            id: it.id,
            time: it.time,
            endCursor: endOfViewItem(it),
            warn: it.warn,
        })),
    };
}

function editorResult(patch: Partial<ItemEditorResult>): ItemEditorResult {
    return {
        dayIndex: 0,
        name: "景點 A",
        start: "",
        booked: false,
        end: "",
        category: "景點",
        priority: "",
        ...patch,
    };
}

function rawItemOf(ydoc: Y.Doc, di: number, id: string): Record<string, unknown> {
    const items = (toPlain(ydoc).days?.[di]?.items ?? []) as Record<string, unknown>[];
    return items.find((x) => x.id === id)!;
}

describe("foldClear and writeFold", () => {
    it("preserves scheduleDay and docToDesignView times across all timing modes", () => {
        const cases: { name: string; items: Item[] }[] = [
            {
                name: "auto/flexible",
                items: [
                    { id: "a", place: "p_a", duration: 60, clear: { name: "逛藥妝", minutes: 15 } },
                    { id: "b", place: "p_b", travel: { mode: "walk", minutes: 10 } },
                ],
            },
            {
                name: "fixed start",
                items: [
                    { id: "a", place: "p_a", start: "10:00", duration: 50, clear: { name: "寄物", minutes: 10 } },
                    { id: "b", place: "p_b", travel: { mode: "walk", minutes: 5 } },
                ],
            },
            {
                name: "fixed end (endPinned)",
                items: [
                    { id: "a", place: "p_a", end: "11:00", endPinned: true, clear: { name: "買伴手禮", minutes: 20 } },
                    { id: "b", place: "p_b", travel: { mode: "walk", minutes: 10 } },
                ],
            },
            {
                name: "booked",
                items: [
                    { id: "a", place: "p_a", start: "12:00", booked: true, hold: 10, duration: 40, clear: { name: "結帳", minutes: 15 } },
                    { id: "b", place: "p_b", travel: { mode: "walk", minutes: 5 } },
                ],
            },
            {
                name: "cross-midnight duration",
                items: [
                    { id: "a", place: "p_a", start: "23:30", duration: 40, clear: { name: "宵夜", minutes: 20 } },
                    { id: "b", place: "p_b" },
                ],
            },
            {
                name: "cross-midnight end",
                items: [
                    { id: "a", place: "p_a", start: "23:30", end: "24:10", endPinned: true, clear: { name: "散步", minutes: 20 } },
                    { id: "b", place: "p_b" },
                ],
            },
            {
                name: "delay",
                items: [
                    { id: "a", place: "p_a", duration: 30, delay: 25, clear: { name: "整理", minutes: 10 } },
                    { id: "b", place: "p_b", travel: { mode: "walk", minutes: 10 } },
                ],
            },
            {
                name: "actualEnd",
                items: [
                    { id: "a", place: "p_a", duration: 60, actualEnd: "10:15", clear: { name: "還音導", minutes: 15 } },
                    { id: "b", place: "p_b", travel: { mode: "walk", minutes: 5 } },
                ],
            },
            {
                name: "zero minutes clear",
                items: [
                    { id: "a", place: "p_a", duration: 60, clear: { name: "無時長", minutes: 0 } },
                    { id: "b", place: "p_b" },
                ],
            },
        ];

        for (const c of cases) {
            const before = baseDoc(c.items);
            const after = foldClear(before);
            expect(summarizeSchedule(after), `${c.name} schedule`).toEqual(summarizeSchedule(before));
            expect(summarizeView(after), `${c.name} view`).toEqual(summarizeView(before));
            expect(after.days[0].items[0].clear, `${c.name} clear removed`).toBeUndefined();
        }

        const midnightDur = foldClear(baseDoc([{ id: "a", place: "p_a", start: "23:30", duration: 40, clear: { name: "宵夜", minutes: 20 } }]));
        expect(midnightDur.days[0].items[0].duration).toBe(60);
        expect(endOfViewItem(docToDesignView(midnightDur, { sim: true }).days[0].items[0])).toBe("24:30");

        const midnightEnd = foldClear(baseDoc([{ id: "a", place: "p_a", start: "23:30", end: "24:10", endPinned: true, clear: { name: "散步", minutes: 20 } }]));
        expect(midnightEnd.days[0].items[0].end).toBe("24:30");
    });

    it("does not fold items that would exceed 29:59 or MAX_DURATION", () => {
        const endOver = baseDoc([{ id: "a", place: "p_a", end: "29:50", endPinned: true, clear: { name: "超過", minutes: 20 } }]);
        expect(foldClear(endOver)).toBe(endOver);
        expect(scheduleDay(foldClear(endOver), endOver.days[0]).end).toBe(30 * 60 + 10);

        const actualOver = baseDoc([{ id: "b", place: "p_a", actualEnd: "29:55", clear: { name: "超過", minutes: 10 } }]);
        expect(foldClear(actualOver)).toBe(actualOver);

        const durOver = baseDoc([{ id: "c", place: "p_a", duration: MAX_DURATION, clear: { name: "超長", minutes: 1 } }]);
        expect(foldClear(durOver)).toBe(durOver);
    });

    it("is idempotent", () => {
        const doc = baseDoc([
            {
                id: "a",
                place: "p_a",
                duration: 60,
                subs: [{ id: "s1", name: "原有點", duration: 20 }],
                clear: { name: "逛藥妝", minutes: 15 },
            },
            { id: "copy", place: "p_a", origin: "a" },
        ]);
        const once = foldClear(doc);
        const twice = foldClear(once);
        expect(twice).toEqual(once);
    });

    it("prevents copies from inheriting folded origin clear on read and after writeFold", () => {
        const orig: Item = {
            id: "orig",
            place: "p_a",
            duration: 50,
            subs: [{ id: "s1", name: "導覽", duration: 20 }],
            clear: { name: "買伴手禮", minutes: 15 },
        };
        const plainCopy: Item = { id: "copy_plain", place: "p_a", origin: "orig" };
        const clearCopy: Item = { id: "copy_clear", place: "p_a", origin: "orig", clear: { name: "拍照", minutes: 10 } };
        const doc = baseDoc([orig, plainCopy, clearCopy]);

        const folded = foldClear(doc);
        const [fOrig, fPlain, fClear] = folded.days[0].items;
        expect(fOrig.duration).toBe(65);
        expect(fOrig.subs).toEqual([
            { id: "s1", name: "導覽", duration: 20 },
            { id: `${CLEAR_SUB_PREFIX}orig`, name: "買伴手禮", duration: 15 },
        ]);
        expect(fPlain.duration).toBe(50);
        expect(fPlain.subs).toEqual([{ id: "s1", name: "導覽", duration: 20 }]);
        expect(fClear.duration).toBe(60);
        expect(fClear.subs).toEqual([
            { id: "s1", name: "導覽", duration: 20 },
            { id: `${CLEAR_SUB_PREFIX}copy_clear`, name: "拍照", duration: 10 },
        ]);

        // 持久化來源後，複製項目不得繼承折疊後多出來的時間與子行程
        const ydoc = new Y.Doc();
        importPlain(ydoc, doc, AUTO_ORIGIN);
        opsUpdateItem(ydoc, "tester", "2027-05-01", "orig", { notes: "更新備註" });

        expect(rawItemOf(ydoc, 0, "orig").clear).toBeUndefined();
        expect(rawItemOf(ydoc, 0, "orig").duration).toBe(65);
        expect(rawItemOf(ydoc, 0, "copy_plain").duration).toBe(50);
        expect(rawItemOf(ydoc, 0, "copy_plain").subs).toEqual([{ id: "s1", name: "導覽", duration: 20 }]);

        const afterRead = readDoc(ydoc);
        expect(afterRead.days[0].items[1].duration).toBe(50);
        expect(afterRead.days[0].items[1].subs).toEqual([{ id: "s1", name: "導覽", duration: 20 }]);
        expect(afterRead.days[0].items[2].duration).toBe(60);
        expect(afterRead.days[0].items[2].subs).toEqual([
            { id: "s1", name: "導覽", duration: 20 },
            { id: `${CLEAR_SUB_PREFIX}copy_clear`, name: "拍照", duration: 10 },
        ]);

        // 來源原本沒有 subs 時，複製項目應寫入空陣列而不是刪掉欄位
        const noSubsDoc = baseDoc([
            { id: "o2", place: "p_a", clear: { name: "逛街", minutes: 10 } },
            { id: "c2", place: "p_a", origin: "o2" },
        ]);
        const y2 = new Y.Doc();
        importPlain(y2, noSubsDoc, AUTO_ORIGIN);
        opsUpdateItem(y2, "tester", "2027-05-01", "o2", { notes: "x" });
        expect(rawItemOf(y2, 0, "c2").subs).toEqual([]);
        expect(readDoc(y2).days[0].items[1].subs).toEqual([]);
    });

    it("deduplicates sub-clear entries after concurrent offline writeFold merges", () => {
        const legacy = baseDoc([{ id: "a", place: "p_a", duration: 60, clear: { name: "逛藥妝", minutes: 10 } }]);
        const y1 = new Y.Doc();
        const y2 = new Y.Doc();
        importPlain(y1, legacy, AUTO_ORIGIN);
        Y.applyUpdate(y2, Y.encodeStateAsUpdate(y1));

        commit(y1, "user1", "edit 1", () => {
            const m = list(list(rootMap(y1), "days").get(0), "items").get(0);
            writeFold(y1, m);
        });
        commit(y2, "user2", "edit 2", () => {
            const m = list(list(rootMap(y2), "days").get(0), "items").get(0);
            writeFold(y2, m);
        });

        Y.applyUpdate(y1, Y.encodeStateAsUpdate(y2));
        Y.applyUpdate(y2, Y.encodeStateAsUpdate(y1));

        const read1 = readDoc(y1).days[0].items[0].subs!;
        const read2 = readDoc(y2).days[0].items[0].subs!;
        expect(read1).toEqual([{ id: `${CLEAR_SUB_PREFIX}a`, name: "逛藥妝", duration: 10 }]);
        expect(read2).toEqual([{ id: `${CLEAR_SUB_PREFIX}a`, name: "逛藥妝", duration: 10 }]);

        // 若再有寫入，writeFold 也會把 Yjs 中重複的 sub-clear-* 清掉
        opsUpdateItem(y1, "user1", "2027-05-01", "a", { notes: "dedup" });
        const rawSubs = rawItemOf(y1, 0, "a").subs as { id: string }[];
        expect(rawSubs.filter((s) => s.id === `${CLEAR_SUB_PREFIX}a`)).toHaveLength(1);
    });

    it("handles old clients re-adding clear with same or different name", () => {
        const sameName = foldClear(
            baseDoc([
                {
                    id: "a",
                    place: "p_a",
                    duration: 70,
                    subs: [{ id: `${CLEAR_SUB_PREFIX}a`, name: "逛藥妝", duration: 10 }],
                    clear: { name: "逛藥妝", minutes: 15 },
                },
            ]),
        );
        expect(sameName.days[0].items[0].duration).toBe(85);
        expect(sameName.days[0].items[0].subs).toEqual([{ id: `${CLEAR_SUB_PREFIX}a`, name: "逛藥妝", duration: 25 }]);

        const diffName = foldClear(
            baseDoc([
                {
                    id: "a",
                    place: "p_a",
                    duration: 70,
                    subs: [{ id: `${CLEAR_SUB_PREFIX}a`, name: "逛藥妝", duration: 10 }],
                    clear: { name: "買甜點", minutes: 20 },
                },
            ]),
        );
        expect(diffName.days[0].items[0].duration).toBe(90);
        expect(diffName.days[0].items[0].subs).toEqual([
            { id: `${CLEAR_SUB_PREFIX}a`, name: "逛藥妝", duration: 10 },
            { id: `${CLEAR_SUB_PREFIX}a-2`, name: "買甜點", duration: 20 },
        ]);
    });

    it("restores exact pre-fold state including materialized copy with one undo for ops helpers", () => {
        const doc = baseDoc([
            {
                id: "orig",
                place: "p_a",
                duration: 60,
                clear: { name: "逛藥妝", minutes: 10 },
                backups: [{ id: "bk1", name: "景點 B", place: "p_b", duration: 45 }],
            },
            { id: "copy", place: "p_a", origin: "orig" },
        ]);

        // ops.updateItem
        const y1 = new Y.Doc();
        const u1 = createUndoManager(y1);
        importPlain(y1, doc, AUTO_ORIGIN);
        const before1 = toPlain(y1);
        opsUpdateItem(y1, "tester", "2027-05-01", "orig", { notes: "改過" });
        expect(rawItemOf(y1, 0, "orig").clear).toBeUndefined();
        expect(rawItemOf(y1, 0, "copy").duration).toBe(60);
        u1.undo();
        expect(toPlain(y1)).toEqual(before1);
        u1.destroy();

        // ops.swapBackup
        const y2 = new Y.Doc();
        const u2 = createUndoManager(y2);
        importPlain(y2, doc, AUTO_ORIGIN);
        const before2 = toPlain(y2);
        swapBackup(y2, "tester", "2027-05-01", "orig", "bk1");
        const swapped = rawItemOf(y2, 0, "orig");
        expect(swapped.clear).toBeUndefined();
        expect((swapped.backups as { duration?: number }[])[0].duration).toBe(70);
        expect(rawItemOf(y2, 0, "copy").duration).toBe(60);
        u2.undo();
        expect(toPlain(y2)).toEqual(before2);
        u2.destroy();
    });

    it("folds legacy clear on YAML import with zero diff", () => {
        const legacy = baseDoc([{ id: "a", place: "p_a", duration: 60, clear: { name: "逛藥妝", minutes: 10 } }]);
        const parsed = parseYaml(toYaml(legacy));
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(parsed.doc.days[0].items[0].clear).toBeUndefined();
        expect(parsed.doc.days[0].items[0].duration).toBe(70);

        const ydoc = new Y.Doc();
        importPlain(ydoc, legacy, AUTO_ORIGIN);
        expect(diffDocs(readDoc(ydoc), parsed.doc)).toEqual([]);
    });

    it("keeps flight and stay clear untouched and folds MCP update_items before applying patch", () => {
        const doc = baseDoc([
            { id: "arr", place: "p_nrt", transit: { mode: "flight", show: "arrive", to: "NRT" }, start: "12:00", clear: { name: "入關", minutes: 60 } },
            { id: "in1", place: "p_hotel", kind: "checkin", stay: "s1", start: "15:00", clear: { name: "放行李", minutes: 15 } },
            { id: "a", place: "p_a", duration: 60, clear: { name: "買伴手禮", minutes: 10 } },
        ]);
        const folded = foldClear(doc);
        expect(folded.days[0].items[0].clear).toEqual({ name: "入關", minutes: 60 });
        expect(folded.days[0].items[1].clear).toEqual({ name: "放行李", minutes: 15 });
        expect(folded.days[0].items[2].clear).toBeUndefined();

        // MCP update_items 刪除 sub-clear-* 時不得重新出現；修改 duration 時不得重複加上 clear
        const y1 = new Y.Doc();
        importPlain(y1, baseDoc([{ id: "a", place: "p_a", duration: 60, clear: { name: "買伴手禮", minutes: 10 } }]), AUTO_ORIGIN);
        applyTripMutation(
            y1,
            "AI",
            MutateRequest.parse({
                command: {
                    kind: "update_items",
                    items: [{ id: "a", patch: { subs: [] } }],
                },
            }),
        );
        expect(readDoc(y1).days[0].items[0].subs).toEqual([]);
        expect(readDoc(y1).days[0].items[0].duration).toBe(70);

        const y2 = new Y.Doc();
        importPlain(y2, baseDoc([{ id: "a", place: "p_a", duration: 60, clear: { name: "買伴手禮", minutes: 10 } }]), AUTO_ORIGIN);
        applyTripMutation(
            y2,
            "AI",
            MutateRequest.parse({
                command: {
                    kind: "update_items",
                    items: [{ id: "a", patch: { duration: 90 } }],
                },
            }),
        );
        expect(readDoc(y2).days[0].items[0].duration).toBe(90);
        expect(rawItemOf(y2, 0, "a").clear).toBeUndefined();
    });
});

describe("state helpers with legacy clear", () => {
    let order: typeof import("../src/design/order.svelte");

    async function openWithDoc(doc: TripDoc): Promise<void> {
        vi.resetModules();
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
        order = await import("../src/design/order.svelte");
        await order.initSession();
        await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
        const store = order.getStore()!;
        importPlain(store.doc, doc, AUTO_ORIGIN);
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
        vi.unstubAllGlobals();
    });

    it("single-step undo restores exact pre-fold state for state/items.updateItem, updatePart, and state/pool.movePoolToPart", async () => {
        const doc = baseDoc([
            { id: "orig", place: "p_a", duration: 60, clear: { name: "逛藥妝", minutes: 10 } },
            { id: "copy", place: "p_a", origin: "orig" },
        ]);

        // state/items.updateItem
        await openWithDoc(doc);
        const s1 = order.getStore()!;
        const before1 = toPlain(s1.doc);
        order.updateItem(0, "orig", editorResult({ name: "景點 A", duration: 75 }));
        expect(rawItemOf(s1.doc, 0, "orig").clear).toBeUndefined();
        expect(rawItemOf(s1.doc, 0, "copy").duration).toBe(60);
        order.undo();
        expect(toPlain(s1.doc)).toEqual(before1);

        // state/items.updatePart
        await openWithDoc(doc);
        const s2 = order.getStore()!;
        const before2 = toPlain(s2.doc);
        order.updatePart(0, "orig", "sub", null, editorResult({ name: "加逛咖啡店", duration: 20 }));
        expect(rawItemOf(s2.doc, 0, "orig").clear).toBeUndefined();
        expect(rawItemOf(s2.doc, 0, "copy").duration).toBe(60);
        order.undo();
        expect(toPlain(s2.doc)).toEqual(before2);

        // state/pool.movePoolToPart
        await openWithDoc(doc);
        const s3 = order.getStore()!;
        const before3 = toPlain(s3.doc);
        expect(order.movePoolToPart(0, "orig", "sub", "pool_b")).toBe(1);
        expect(rawItemOf(s3.doc, 0, "orig").clear).toBeUndefined();
        expect(rawItemOf(s3.doc, 0, "copy").duration).toBe(60);
        order.undo();
        expect(toPlain(s3.doc)).toEqual(before3);
    });

    it("duplicateItem copies clear only for flights, and toPool carries folded duration", async () => {
        const doc = baseDoc([
            { id: "arr", place: "p_nrt", transit: { mode: "flight", show: "arrive", to: "NRT" }, start: "12:00", clear: { name: "入關", minutes: 60 } },
            { id: "over", place: "p_a", end: "29:50", endPinned: true, clear: { name: "超時", minutes: 20 } },
            { id: "reg", place: "p_a", duration: 60, clear: { name: "買伴手禮", minutes: 10 } },
        ]);
        await openWithDoc(doc);
        const store = order.getStore()!;

        const flightCopyId = order.duplicateItem(0, "arr")!;
        expect(readDoc(store.doc).days[0].items.find((x) => x.id === flightCopyId)?.clear).toEqual({ name: "入關", minutes: 60 });

        const overCopyId = order.duplicateItem(0, "over")!;
        expect(rawItemOf(store.doc, 0, overCopyId).clear).toBeUndefined();

        const poolId = order.toPool(0, "reg", 0)!;
        expect(readDoc(store.doc).pool.find((x) => x.id === poolId)?.duration).toBe(70);
    });
});
