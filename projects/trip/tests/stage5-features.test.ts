import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { designSampleDoc, docToDesignView } from "../src/design/docAdapter";
import { buildDayMapData, buildOverviewMapData, layoutMapPins, projectStopsToBox } from "../src/design/mapData";
import { filterPoolRows, poolFilterOptions } from "../src/design/poolFilter";
import { buildDay } from "../src/design/timeline";
import { TripDoc } from "../src/lib/schema";
import { settle } from "../src/lib/split";
import {
    draftToExpense,
    emptyExpenseDraft,
    expenseToDraft,
    mergeFetchedRates,
} from "../src/design/splitForm";
import { importDocYaml, LOCAL_ORIGIN, readDoc } from "../src/lib/ops";
import { stripYamlFence, toYaml, parseYaml } from "../src/lib/yaml";
import { importPlain, rootMap } from "../src/lib/ydoc";

describe("mapData", () => {
    it("buildDayMapData deduplicates hotels, preserves stop order, and builds selected navUrl", () => {
        const doc = designSampleDoc();
        const full = buildDayMapData(doc, 0);
        expect(full.stops.length).toBeGreaterThanOrEqual(3);
        expect(full.stops.filter((s) => s.kind === "hotel" && s.order === "0").length).toBe(1);
        expect(full.polylines.length).toBe(1);
        expect(full.polylines[0].points.length).toBeGreaterThanOrEqual(2);
        expect(full.navUrl).toContain("https://www.google.com/maps/");

        const selected = buildDayMapData(doc, 0, { selectedId: "sensoji" });
        const sensoji = selected.stops.find((s) => s.id === "sensoji");
        expect(sensoji?.selected).toBe(true);
        expect(selected.stops.some((s) => s.id !== "sensoji" && s.dimmed)).toBe(true);
        expect(selected.navUrl).toBe(sensoji?.navUrl);
    });

    it("buildDayMapData respects designDay drag preview order and counts missingCoords", () => {
        const doc = designSampleDoc();
        doc.places.push({ id: "p_nocoord", name: "未知地點" });
        doc.days[0].items.push({ id: "noc1", place: "p_nocoord" });
        const d = buildDayMapData(doc, 0, {
            designDay: {
                n: "D1",
                label: "3/1（一）",
                count: "",
                times: "",
                start: { time: "09:00", name: "淺草站前飯店" },
                back: { name: "淺草站前飯店", mode: "步行" },
                items: [
                    { id: "noc1", time: "", end: "", name: "未知地點", tag: "", fixed: false, travel: "" },
                    { id: "sensoji", time: "", end: "", name: "淺草寺", tag: "", fixed: false, travel: "" },
                ],
            },
        });
        const nonHotels = d.stops.filter((s) => s.kind === "stop");
        expect(nonHotels.map((s) => s.id)).toEqual(["noc1", "sensoji"]);
        expect(d.missingCoords).toBe(1);
    });

    it("buildOverviewMapData relabels stops by day number and merges polylines", () => {
        const doc = designSampleDoc();
        const ov = buildOverviewMapData(doc, -1);
        expect(ov.navUrl).toBeUndefined();
        expect(ov.polylines.length).toBeGreaterThanOrEqual(2);
        const day1Stop = ov.stops.find((s) => s.dayIndex === 0);
        const day2Stop = ov.stops.find((s) => s.dayIndex === 1);
        expect(day1Stop?.order).toBe("1");
        expect(day2Stop?.order).toBe("2");
    });

    it("projectStopsToBox handles empty, single, identical, and multi-point inputs without NaN", () => {
        const doc = designSampleDoc();
        const day = buildDayMapData(doc, 0);
        expect(projectStopsToBox([], 400, 300)).toEqual([]);
        expect(projectStopsToBox(day.stops, 0, 300)).toEqual([]);

        const single = projectStopsToBox([day.stops[0]], 400, 300);
        expect(single).toHaveLength(1);
        expect(single[0].x).toBe(200);
        expect(single[0].y).toBe(150);

        const same = projectStopsToBox(
            [
                { ...day.stops[0], id: "a", lat: 35.7, lng: 139.8 },
                { ...day.stops[0], id: "b", lat: 35.7, lng: 139.8 },
            ],
            400,
            300,
        );
        expect(same.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
        expect(same[0].x).toBe(200);

        const multi = projectStopsToBox(day.stops, 400, 300, 30);
        expect(multi.length).toBeGreaterThanOrEqual(2);
        for (const p of multi) {
            expect(Number.isFinite(p.x)).toBe(true);
            expect(Number.isFinite(p.y)).toBe(true);
            expect(p.x).toBeGreaterThanOrEqual(30);
            expect(p.x).toBeLessThanOrEqual(370);
            expect(p.y).toBeGreaterThanOrEqual(30);
            expect(p.y).toBeLessThanOrEqual(270);
        }
    });

    it("layoutMapPins separates overlapping D1 Asakusa pins with minimum spacing and no clusters", () => {
        const doc = designSampleDoc();
        const day = buildDayMapData(doc, 0);
        const layout = layoutMapPins(day.stops, 402, 600, { pad: 42, minDist: 38, clusterMinSize: 4 });
        expect(layout.clusters).toHaveLength(0);
        expect(layout.pins).toHaveLength(day.stops.length);
        expect(layout.pins.some((p) => p.nudged)).toBe(true);
        for (const p of layout.pins) {
            expect(p.x).toBeGreaterThanOrEqual(42);
            expect(p.x).toBeLessThanOrEqual(360);
            expect(p.y).toBeGreaterThanOrEqual(42);
            expect(p.y).toBeLessThanOrEqual(558);
        }
        for (let i = 0; i < layout.pins.length; i++) {
            for (let j = i + 1; j < layout.pins.length; j++) {
                const dist = Math.hypot(layout.pins[i].x - layout.pins[j].x, layout.pins[i].y - layout.pins[j].y);
                expect(dist).toBeGreaterThanOrEqual(36);
            }
        }
    });

    it("layoutMapPins clusters dense overview stops and expands on click or selection", () => {
        const doc = designSampleDoc();
        const ov = buildOverviewMapData(doc, -1);
        const collapsed = layoutMapPins(ov.stops, 402, 600, { pad: 42, minDist: 38, clusterMinSize: 4 });
        expect(collapsed.clusters.length).toBeGreaterThanOrEqual(1);
        const target = collapsed.clusters[0];
        expect(target.expanded).toBe(false);

        const expanded = layoutMapPins(ov.stops, 402, 600, {
            pad: 42,
            minDist: 38,
            clusterMinSize: 4,
            expandedClusterKey: target.key,
        });
        expect(expanded.clusters.find((c) => c.key === target.key)?.expanded).toBe(true);
        expect(expanded.pins.length).toBe(collapsed.pins.length + target.stops.length);
        for (let i = 0; i < expanded.pins.length; i++) {
            for (let j = i + 1; j < expanded.pins.length; j++) {
                const dist = Math.hypot(expanded.pins[i].x - expanded.pins[j].x, expanded.pins[i].y - expanded.pins[j].y);
                expect(dist).toBeGreaterThanOrEqual(36);
            }
        }

        const selStop = target.stops[0];
        const ovSelected = buildOverviewMapData(doc, -1, { selectedDay: selStop.dayIndex, selectedId: selStop.id });
        const autoExpanded = layoutMapPins(ovSelected.stops, 402, 600, { pad: 42, minDist: 38, clusterMinSize: 4 });
        expect(autoExpanded.clusters.find((c) => c.key === target.key)?.expanded).toBe(true);
    });
});

describe("splitForm", () => {
    it("round-trips all, some, aa, exact (proportional & equal), and multi-payer expenses", () => {
        const doc = designSampleDoc();
        const empty = emptyExpenseDraft(doc, "m2");
        expect(empty.currency).toBe("JPY");
        expect(empty.payerId).toBe("m2");
        expect(empty.members).toEqual(["m1", "m2", "m3"]);

        const allRes = draftToExpense(
            { ...empty, title: "午餐", amount: "2000", mode: "all", payerId: "m1" },
            doc.members,
        );
        expect(allRes.ok).toBe(true);
        if (!allRes.ok) return;
        expect(allRes.expense.paidBy).toEqual({ m1: 2000 });
        expect(allRes.expense.split).toEqual({ mode: "all", members: ["m1", "m2", "m3"] });

        const someRes = draftToExpense(
            { ...empty, title: "門票", amount: "1500", mode: "some", members: ["m2"], multiPayer: true, paidBy: { m1: "1000", m2: "500" } },
            doc.members,
        );
        expect(someRes.ok).toBe(true);
        if (!someRes.ok) return;
        const someBack = expenseToDraft({ id: "e_some", ...someRes.expense }, doc.members);
        expect(someBack.multiPayer).toBe(true);
        expect(someBack.paidBy).toEqual({ m1: "1000", m2: "500" });

        const aaRes = draftToExpense(
            { ...empty, title: "伴手禮", mode: "aa", amounts: { m1: "800", m2: "1200" } },
            doc.members,
        );
        expect(aaRes.ok).toBe(true);
        if (!aaRes.ok) return;
        expect(aaRes.expense.amount).toBeUndefined();
        expect(aaRes.expense.paidBy).toBeUndefined();
        expect(aaRes.expense.split).toEqual({ mode: "aa", amounts: { m1: 800, m2: 1200 } });

        const exactRes = draftToExpense(
            { ...empty, title: "晚餐", amount: "5000", mode: "exact", amounts: { m1: "2000", m2: "2500" }, rest: "equal" },
            doc.members,
        );
        expect(exactRes.ok).toBe(true);
        if (!exactRes.ok) return;
        expect(exactRes.expense.split).toEqual({ mode: "exact", amounts: { m1: 2000, m2: 2500 }, rest: "equal" });
    });

    it("rejects invalid drafts with readable errors", () => {
        const doc = designSampleDoc();
        const base = emptyExpenseDraft(doc);
        expect(draftToExpense(base, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", amount: "0" }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", amount: "100", mode: "some", members: [] }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", mode: "aa", amounts: {} }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", amount: "100", currency: "jp" }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", amount: "100", rate: "-1" }, doc.members).ok).toBe(false);
    });

    it("mergeFetchedRates filters to common + relevant currencies and excludes base", () => {
        const merged = mergeFetchedRates(
            { JPY: 0.21, BRL: 5.5 },
            { JPY: 0.2156789, TWD: 1, USD: 32.123456, ZZZ: 99 },
            "TWD",
            ["MXN"],
        );
        expect(merged.TWD).toBeUndefined();
        expect(merged.ZZZ).toBeUndefined();
        expect(merged.JPY).toBe(0.215679);
        expect(merged.USD).toBe(32.1235);
        expect(merged.BRL).toBe(5.5);
    });
});

describe("yaml fence & importDocYaml", () => {
    it("stripYamlFence unwraps markdown fenced yaml blocks", () => {
        const raw = "schemaVersion: 2\n";
        expect(stripYamlFence(raw)).toBe("schemaVersion: 2");
        expect(stripYamlFence("```yaml\nschemaVersion: 2\n```")).toBe("schemaVersion: 2");
        expect(stripYamlFence("```\nschemaVersion: 2\n```")).toBe("schemaVersion: 2");
    });

    it("importDocYaml merges in one undoable step", () => {
        const ydoc = new Y.Doc();
        const um = new Y.UndoManager(rootMap(ydoc), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 0 });
        const initial = designSampleDoc();
        importPlain(ydoc, initial);

        const modified = structuredClone(initial);
        modified.trip.title = "匯入後東京五日遊";
        const parsed = parseYaml(stripYamlFence(`\`\`\`yaml\n${toYaml(modified)}\n\`\`\``));
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;

        importDocYaml(ydoc, "測試者", parsed.doc);
        expect(readDoc(ydoc).trip.title).toBe("匯入後東京五日遊");
        expect(um.canUndo()).toBe(true);

        um.undo();
        expect(readDoc(ydoc).trip.title).toBe("東京五日遊");

        um.redo();
        expect(readDoc(ydoc).trip.title).toBe("匯入後東京五日遊");
        um.destroy();
    });
});

describe("designSampleDoc full scenario coverage", () => {
    it("covers all categories, priorities, tips, pool tags, schedule states, transit steps, map cases, and expense modes", () => {
        const doc = designSampleDoc();
        expect(TripDoc.safeParse(doc).success).toBe(true);

        const view = docToDesignView(doc);
        expect(view.pendingEdges).toEqual([]);

        const categories = new Set(doc.places.map((p) => p.category).filter(Boolean));
        expect([...categories].sort()).toEqual(["food", "hotel", "other", "shop", "sight", "transport"]);
        expect(doc.places.some((p) => !p.category && !p.priority)).toBe(true);

        const priorities = new Set(doc.places.map((p) => p.priority).filter(Boolean));
        expect([...priorities].sort()).toEqual(["maybe", "must", "want"]);

        const tipKinds = new Set(doc.places.flatMap((p) => (p.tips ?? []).map((t) => t.kind)));
        expect([...tipKinds].sort()).toEqual(["food", "info", "pitfall", "reminder"]);

        // 每一個篩選選項都至少有一個地點
        for (const o of poolFilterOptions.cat) expect(filterPoolRows(view.pool, { cat: [o.value], pri: [] }).length, o.label).toBeGreaterThan(0);
        for (const o of poolFilterOptions.pri) expect(filterPoolRows(view.pool, { cat: [], pri: [o.value] }).length, o.label).toBeGreaterThan(0);

        expect(buildDayMapData(doc, 3).missingCoords).toBe(2);
        expect(doc.days[3].items.some((it) => !it.place && !!it.title)).toBe(true);
        expect(doc.days[3].items.some((it) => it.endPinned && !!it.end)).toBe(true);
        expect(doc.days[3].items.some((it) => it.booked && it.hold === 15)).toBe(true);

        const d2Rows = buildDay(view.days[1], () => () => {}, { late: {}, toggleLate: () => {} }).rows;
        expect(d2Rows.some((r) => r.id === "lunch" && r.missed === true)).toBe(true);

        const d4Rows = buildDay(view.days[3], () => () => {}, { late: {}, toggleLate: () => {} }).rows;
        expect(d4Rows.some((r) => r.id === "shibuya_sky" && r.tight === true)).toBe(true);

        const stepModes = new Set(
            doc.days.flatMap((d) =>
                d.items.flatMap((it) => (it.travel?.steps ?? []).map((s) => s.mode)),
            ),
        );
        for (const m of ["walk", "train", "subway", "shinkansen", "rail", "bus", "taxi"] as const) {
            expect(stepModes.has(m)).toBe(true);
        }
        const linkKinds = new Set(
            doc.days.flatMap((d) =>
                d.items.flatMap((it) => (it.travel?.steps ?? []).map((s) => s.link?.kind).filter(Boolean)),
            ),
        );
        expect([...linkKinds].sort()).toEqual(["direct", "transfer"]);
        expect(doc.days[3].items.some((it) => it.travel?.steps?.some((s) => (s.nextTrains?.length ?? 0) > 0))).toBe(true);
        expect(doc.days[3].items.some((it) => it.travel?.mode === "drive")).toBe(true);

        const splitModes = new Set(doc.expenses.map((e) => e.split.mode));
        expect([...splitModes].sort()).toEqual(["aa", "all", "exact", "some"]);
        expect(doc.expenses.some((e) => Object.keys(e.paidBy ?? {}).length > 1)).toBe(true);
        expect(doc.expenses.some((e) => e.settledAmount !== undefined)).toBe(true);
        expect(doc.expenses.some((e) => e.rate !== undefined)).toBe(true);
        const currencies = new Set(doc.expenses.map((e) => e.currency));
        expect([...currencies].sort()).toEqual(["JPY", "TWD", "USD"]);
        expect(doc.settlement.paid.length).toBe(1);

        const report = settle(doc);
        expect(report.warnings).toEqual([]);
        expect(report.total).toBe(13098);
    });
});
