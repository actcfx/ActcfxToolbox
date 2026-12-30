import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import ItemDetail from "../src/components/composite/ItemDetail.svelte";
import MapView from "../src/components/composite/MapView.svelte";
import { designSampleDoc, docToDesignView } from "../src/design/docAdapter";
import { buildDayMapData, buildOverviewMapData, layoutMapPins, padBelowButton, projectStopsToBox, stackPins, type MapDataset, type MapStop } from "../src/design/mapData";
import { filterPoolRows, poolFilterOptions } from "../src/design/poolFilter";
import { ItemForm } from "../src/design/itemForm.svelte";
import { itemToDraft } from "../src/design/itemPatch";
import { buildDay, detailOf } from "../src/design/timeline";
import { TripDoc } from "../src/lib/schema";
import { settle } from "../src/lib/split";
import {
    draftToExpense,
    emptyExpenseDraft,
    expenseToDraft,
    mergeFetchedRates,
    shopCandidates,
} from "../src/design/splitForm";
import { addExpense, importDocYaml, LOCAL_ORIGIN, readDoc, replaceExpense } from "../src/lib/ops";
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
                count: 2,
                depart: "",
                start: { time: "09:00", name: "淺草站前飯店" },
                back: { name: "淺草站前飯店", mode: "步行" },
                items: [
                    { id: "noc1", time: "", end: "", name: "未知地點", fixed: false },
                    { id: "sensoji", time: "", end: "", name: "淺草寺", fixed: false },
                ],
            },
        });
        const nonHotels = d.stops.filter((s) => s.kind === "stop");
        expect(nonHotels.map((s) => s.id)).toEqual(["noc1", "sensoji"]);
        expect(d.missingCoords).toBe(1);
    });

    it("buildDayMapData includes same-day check-in hotel in chronological polyline and navUrl and deduplicates consecutive identical places", () => {
        const doc = designSampleDoc();
        const ptOf = (id: string) => {
            const p = doc.places.find((x) => x.id === id)!;
            return { lat: p.lat!, lng: p.lng! };
        };
        const expectedD1 = [
            ptOf("p_nrt"),
            ptOf("p_hotel_asakusa"),
            ptOf("p_sensoji"),
            ptOf("p_skytree"),
            ptOf("p_hotel_asakusa"),
        ];

        const fromSchema = buildDayMapData(doc, 0);
        expect(fromSchema.polylines[0].points).toEqual(expectedD1);
        const navParams = new URL(fromSchema.navUrl!).searchParams;
        expect(navParams.get("origin")).toBe(`${expectedD1[0].lat},${expectedD1[0].lng}`);
        expect(navParams.get("waypoints")).toBe(
            expectedD1.slice(1, -1).map((p) => `${p.lat},${p.lng}`).join("|"),
        );
        expect(navParams.get("destination")).toBe(`${expectedD1[4].lat},${expectedD1[4].lng}`);

        const fromDesign = buildDayMapData(doc, 0, { designDay: docToDesignView(doc).days[0] });
        expect(fromDesign.polylines[0].points).toEqual(expectedD1);
        expect(fromDesign.navUrl).toBe(fromSchema.navUrl);

        // 換飯店當天（D3）：早上飯店 → 入住新飯店 → 晚餐 → 回新飯店
        const d3 = buildDayMapData(doc, 2);
        expect(d3.polylines[0].points).toEqual([
            ptOf("p_hotel_asakusa"),
            ptOf("p_hotel_shinjuku"),
            ptOf("p_ichiran"),
            ptOf("p_hotel_shinjuku"),
        ]);

        // 總覽地圖也沿用同一套時間順序
        const ov = buildOverviewMapData(doc, -1);
        expect(ov.polylines.find((pl) => pl.dayIndex === 0)?.points).toEqual(expectedD1);

        // 連續相同地點（即使 id 不同，只要座標與名稱相同）只保留一個
        const dedupDoc = designSampleDoc();
        const asakusa = dedupDoc.places.find((x) => x.id === "p_hotel_asakusa")!;
        dedupDoc.places.push({ id: "p_hotel_dup", name: asakusa.name, category: "hotel", lat: asakusa.lat, lng: asakusa.lng });
        dedupDoc.days[1].items.unshift({ id: "in_dup", kind: "checkin", place: "p_hotel_dup" });
        const dedup = buildDayMapData(dedupDoc, 1);
        expect(dedup.polylines[0].points[0]).toEqual(ptOf("p_hotel_asakusa"));
        expect(dedup.polylines[0].points[1]).toEqual(ptOf("p_ueno"));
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

    // 手機小地圖的「路線」「導航」按鈕：離地圖上緣 12px，高 32px
    const BUTTON_BOTTOM = 12 + 32;
    // 各種地圖的寬、高、留白和圓點的大小：[一般, 選到的]
    const BOX = {
        desktop: { w: 560, h: 780, pad: 42, sizes: [28, 36] },
        desktopSmall: { w: 420, h: 220, pad: 28, sizes: [24, 32] },
        phoneSmall: { w: 350, h: 160, pad: 28, padTop: padBelowButton(BUTTON_BOTTOM, 32), sizes: [24, 32] },
    };
    type Box = { w: number; h: number; pad: number; padTop?: number; sizes: number[] };
    const layout = (d: MapDataset, b: Box) => layoutMapPins(d.stops, b.w, b.h, { pad: b.pad, padTop: b.padTop, size: (s) => b.sizes[s.selected ? 1 : 0] });
    const pileOf = (d: MapDataset, b: Box, id: string) => layout(d, b).piles.find((p) => p.stops.some((s) => s.id === id))!;
    const ids = (stops: MapStop[]) => stops.map((s) => s.id);
    // 第 1 天：小地圖三個地點疊成一疊；大地圖的晴空塔離得比較遠，自己一個
    const D1_PILE = ["in1", "sensoji", "skytree"];
    const SMALL = [BOX.desktopSmall, BOX.phoneSmall];

    it("位置幾乎相同的地點疊成一疊，最上面的在實際的位置，下面的露出一樣寬的邊緣", () => {
        const doc = designSampleDoc();
        const cases = [undefined, "nrt", ...D1_PILE].flatMap((id) => Object.values(BOX).map((b) => [buildDayMapData(doc, 0, { selectedId: id }), b] as const));
        for (const b of Object.values(BOX)) cases.push([buildOverviewMapData(doc, -1), b]);
        for (const [d, b] of cases) {
            const { raw, piles } = layout(d, b);
            expect(piles.flatMap((p) => p.stops)).toHaveLength(raw.length);
            for (const p of piles) {
                const at = raw.find((r) => r.stop === p.top)!;
                const top = p.layers.at(-1)!;
                expect(top.stop).toBe(p.top);
                expect([p.x + top.size / 2, p.y + top.size / 2]).toEqual([expect.closeTo(at.x), expect.closeTo(at.y)]);
                expect(p.layers).toHaveLength(Math.min(3, p.stops.length));
                // 右下方露出的邊緣：每一層都比上一層多 5√2 px
                const reach = p.layers.map((l) => (l.offset + l.size / 2) * Math.SQRT2 + l.size / 2).reverse();
                reach.slice(1).forEach((r, i) => expect(r - reach[i]).toBeCloseTo(5 * Math.SQRT2));
                // 整疊都在地圖裡
                expect(Math.min(p.x, p.y)).toBeGreaterThanOrEqual(0);
                expect(p.x + p.size).toBeLessThanOrEqual(b.w);
                expect(p.y + p.size).toBeLessThanOrEqual(b.h);
            }
            for (const [i, a] of piles.entries()) for (const c of piles.slice(i + 1)) {
                const [pa, pc] = [a, c].map((p) => raw.find((r) => r.stop === p.stops[0])!);
                expect(Math.hypot(pa.x - pc.x, pa.y - pc.y)).toBeGreaterThanOrEqual(10);
            }
        }
    });

    it("手機小地圖的圓點都在按鈕下面，南北很長的行程和只有一個地點時也一樣", () => {
        const doc = designSampleDoc();
        const [base] = buildDayMapData(doc, 0).stops;
        const at = (id: string, lat: number, lng: number): MapStop => ({ ...base, id, lat, lng });
        // 札幌、仙台、東京；和同一條經線上的三個地點
        const long = [at("a", 43.06, 141.35), at("b", 38.26, 140.88), at("c", 35.68, 139.77)];
        const line = [at("a", 43, 140), at("b", 39, 140), at("c", 35, 140)];
        const routes = [...doc.days.map((_, i) => buildDayMapData(doc, i).stops), long, line, [base]];
        const b = BOX.phoneSmall;
        expect(b.padTop).toBe(64);
        for (const stops of routes) {
            expect(stops.length).toBeGreaterThan(0);
            for (const open of [undefined, ...stops]) {
                const { raw, piles } = layoutMapPins(
                    stops.map((s) => ({ ...s, selected: s === open })),
                    b.w,
                    b.h,
                    { pad: b.pad, padTop: b.padTop, size: (s) => b.sizes[s.selected ? 1 : 0] },
                );
                expect(raw.length).toBeGreaterThan(0);
                expect(Math.min(...piles.map((p) => p.y))).toBeGreaterThanOrEqual(BUTTON_BOTTOM + 4 - 1e-6);
                expect(Math.max(...piles.map((p) => p.y + p.size))).toBeLessThanOrEqual(b.h);
            }
        }
        // 南北很長的行程用滿按鈕下面的高度，三個地點都分得開
        const drawn = layout({ stops: line } as MapDataset, b);
        expect(drawn.piles).toHaveLength(3);
        expect(drawn.raw[2].y - drawn.raw[0].y).toBeCloseTo(b.h - 64 - 28);
    });

    it("上面的留白另外指定時，很矮的地圖仍然有四分之一的高度可以畫，其他三邊不變", () => {
        const { stops } = buildDayMapData(designSampleDoc(), 0);
        const line = [35, 39, 43].map((lat, i): MapStop => ({ ...stops[0], id: String(i), lat, lng: 140 }));
        for (const h of [1, 40, 80, 100, 128, 160, 220]) {
            const ys = projectStopsToBox(line, 350, h, 28, 64).map((p) => p.y);
            expect(Math.min(...ys)).toBeCloseTo(Math.min(64, h / 2));
            expect(Math.max(...ys)).toBeCloseTo(Math.max(h - Math.min(28, h / 4), Math.min(64, h / 2) + 1));
            const [one] = projectStopsToBox([stops[0]], 350, h, 28, 64);
            expect(one.x).toBe(175);
            expect(one.y).toBeCloseTo((Math.min(...ys) + Math.max(...ys)) / 2);
        }
        const xs = (padTop?: number) => projectStopsToBox(stops, 350, 160, 28, padTop).map((p) => p.x);
        xs(64).forEach((x, i) => expect(x).toBeCloseTo(xs()[i]));
    });

    it("疊放的順序：選到的在最上面，再來是主題色的、沒有變灰的，最後依行程順序", () => {
        const doc = designSampleDoc();
        for (const b of SMALL) {
            const order = (d: MapDataset) => ids(pileOf(d, b, "sensoji").layers.map((l) => l.stop).reverse());
            expect(order(buildDayMapData(doc, 0))).toEqual(D1_PILE);
            expect(order(buildDayMapData(doc, 0, { selectedId: "skytree" }))).toEqual(["skytree", "in1", "sensoji"]);
            const day = buildDayMapData(doc, 0, { selectedId: "nrt" });
            const change = (id: string, patch: Partial<MapStop>) => ({ ...day, stops: day.stops.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
            expect(order(change("skytree", { dimmed: false }))).toEqual(["skytree", "in1", "sensoji"]);
            expect(order(change("sensoji", { hot: true }))).toEqual(["sensoji", "in1", "skytree"]);
            const pins = layout(day, b).piles.flatMap((p) => p.layers);
            expect(pins.reduce((a, l) => (l.z > a.z ? l : a)).stop.id).toBe("nrt");
        }
    });

    it("一直點同一疊會依行程順序輪流打開每一個地點，順序和分疊不受選到的地點影響", () => {
        const doc = designSampleDoc();
        for (const b of SMALL) {
            let open: string | undefined;
            const seen: string[] = [];
            const keys = new Set<string>();
            for (let i = 0; i < 4; i++) {
                const pile = pileOf(buildDayMapData(doc, 0, { selectedId: open }), b, "sensoji");
                expect(ids(pile.stops)).toEqual(D1_PILE);
                keys.add(pile.key);
                open = pile.next.id;
                seen.push(open);
            }
            expect(seen).toEqual([...D1_PILE, "in1"]);
            expect(keys.size).toBe(1);
        }
        // 全部天數：每一疊的每一個地點都輪得到
        const all = (s?: MapStop) => layout(buildOverviewMapData(doc, -1, { selectedDay: s?.dayIndex, selectedId: s?.id }), BOX.desktop).piles;
        const place = (s: MapStop) => `${s.dayIndex}:${s.name}`;
        for (const [i, pile] of all().entries()) {
            let open: MapStop | undefined;
            const seen = pile.stops.map(() => place((open = all(open)[i].next)));
            expect(seen).toEqual(pile.stops.map(place));
        }
    });

    it("一疊的下層不會蓋住旁邊的地點", () => {
        // 三個同位置的地點，第二層的下面剛好是另一個地點
        const [a, b] = buildDayMapData(designSampleDoc(), 0).stops;
        const at = (id: string, x: number, y: number): MapStop => ({ ...(id === "far" ? b : a), id, lat: -y, lng: x });
        const stops = [at("a", 0, 0), at("b", 0, 0), at("c", 0, 0), at("side", 10, 10), at("far", 300, 300)];
        const { piles } = layoutMapPins(stops, 384, 384, { pad: 42, size: () => 28 });
        expect(piles.map((p) => ids(p.stops))).toEqual([["a", "b", "c"], ["side"], ["far"]]);
        const side = piles[1].layers[0].z;
        expect(piles[0].layers.map((l) => l.z > side)).toEqual([false, false, true]);
    });

    it("已經換算成像素的地點用同樣的規則分疊；放大後離得夠遠的地點會分開，點過的順序不變", () => {
        const [base] = buildDayMapData(designSampleDoc(), 0).stops;
        // a 和 b 在同一個位置，c 離 6px，d 離得很遠
        const spots = { a: [0, 0], b: [0, 0], c: [6, 0], d: [90, 40] } as const;
        const at = (scale: number, open?: string) =>
            stackPins(
                Object.entries(spots).map(([id, [x, y]]) => ({ stop: { ...base, id, selected: id === open, opened: id === open }, x: x * scale, y: y * scale })),
                (s) => (s.selected ? 36 : 28),
            );
        const groups = (scale: number, open?: string) => at(scale, open).map((p) => ids(p.stops).join("")).join(" ");
        expect(groups(1)).toBe("abc d");
        expect(groups(2)).toBe("ab c d");
        // 完全相同的位置放大多少都分不開
        expect(groups(1000)).toBe("ab c d");
        for (const open of Object.keys(spots)) expect(groups(2, open)).toBe(groups(2));

        const turn = (scale: number, times: number) => {
            const seen: string[] = [];
            for (let i = 0; i < times; i++) seen.push(at(scale, seen.at(-1))[0].next.id);
            return seen.join("");
        };
        expect(turn(1, 5)).toBe("abcab");
        expect(turn(2, 3)).toBe("aba");

        // 選到的在全部的圓點上面，位置是圓點的中心
        const piles = at(2, "b");
        const top = piles.flatMap((p) => p.layers).reduce((m, l) => (l.z > m.z ? l : m));
        expect(top.stop.id).toBe("b");
        expect([piles[0].x, piles[0].y]).toEqual([-18, -18]);
        expect(stackPins([], () => 28)).toEqual([]);
    });

    it("看交通時目的地只是標出來，點那一疊會先打開目的地", () => {
        const doc = designSampleDoc();
        const travel = { mapsUrl: "https://www.google.com/maps/dir/" } as NonNullable<NonNullable<Parameters<typeof buildDayMapData>[2]>["travel"]>;
        const pile = pileOf(buildDayMapData(doc, 0, { selectedId: "sensoji", travel }), BOX.desktopSmall, "sensoji");
        expect([pile.top.id, pile.next.id]).toEqual(["sensoji", "sensoji"]);
    });

    it("一疊是一個按鈕，讀得到被蓋住的地點，畫面上只有最上面的數字", () => {
        const draw = (selectedId?: string) => {
            const { body } = render(MapView, { props: { compact: true, dataset: buildDayMapData(designSampleDoc(), 0, { selectedId }) } });
            return [...body.matchAll(/<button[^>]*class="pinbtn[^>]*>.*?<\/button>/gs)].map(([html]) => ({
                label: /aria-label="([^"]*)"/.exec(html)![1],
                current: html.includes('aria-current="true"'),
                pins: html.match(/class="pin /g)!.length,
                text: html.replace(/<!--.*?-->|<[^>]+>/gs, "").trim(),
            }));
        };
        expect(draw()).toEqual([
            { label: "淺草站前飯店，和淺草寺、東京晴空塔重疊", current: false, pins: 3, text: "0" },
            { label: "成田機場第 2 航廈", current: false, pins: 1, text: "1" },
        ]);
        expect(draw("skytree")[0]).toEqual({ label: "東京晴空塔，和淺草站前飯店、淺草寺重疊", current: true, pins: 3, text: "3" });
    });
});

describe("splitForm", () => {
    it("換算後的自訂匯率顯示 6 位有效數字，沒有修改時存回原本的數字", () => {
        const members = [{ id: "a", name: "甲" }];
        const rate = 32.5 / 0.21;
        const draft = expenseToDraft({ id: "e", title: "漫遊", amount: 30, currency: "USD", paidBy: { a: 30 }, split: { mode: "all", members: ["a"] }, rate }, members);
        expect(draft.rate).toBe("154.762");
        expect(draftToExpense(draft, members)).toMatchObject({ ok: true, expense: { rate } });
        expect(draftToExpense({ ...draft, rate: "155" }, members)).toMatchObject({ ok: true, expense: { rate: 155 } });
        expect(draftToExpense({ ...draft, rate: "" }, members)).not.toHaveProperty("expense.rate");
    });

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
            { ...empty, title: "伴手禮", mode: "aa", own: { m1: "800", m2: "1200" }, amounts: { m1: "1" } },
            doc.members,
        );
        expect(aaRes.ok).toBe(true);
        if (!aaRes.ok) return;
        expect(aaRes.expense.amount).toBeUndefined();
        expect(aaRes.expense.paidBy).toBeUndefined();
        expect(aaRes.expense.split).toEqual({ mode: "aa", amounts: { m1: 800, m2: 1200 } });
        // 再打開時金額在 own，存回去的內容相同
        const aaBack = expenseToDraft({ id: "e_aa", ...aaRes.expense }, doc.members);
        expect(aaBack).toMatchObject({ mode: "aa", own: { m1: "800", m2: "1200" }, amounts: {} });
        expect(draftToExpense(aaBack, doc.members)).toEqual({ ok: true, expense: { id: "e_aa", ...aaRes.expense } });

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
        expect(draftToExpense(base, doc.members)).toEqual({ ok: false, error: "請輸入名稱或店名" });
        expect(draftToExpense({ ...base, title: "測試", amount: "100", time: "30:00" }, doc.members)).toEqual({ ok: false, error: "時間須為 00:00–29:59" });
        expect(draftToExpense({ ...base, title: "測試", amount: "0" }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", amount: "100", mode: "some", members: [] }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", mode: "aa", own: {}, amounts: { m1: "5" } }, doc.members)).toEqual({ ok: false, error: "請至少填寫一位成員的金額" });
        expect(draftToExpense({ ...base, title: "測試", amount: "100", currency: "jp" }, doc.members).ok).toBe(false);
        expect(draftToExpense({ ...base, title: "測試", amount: "100", rate: "-1" }, doc.members).ok).toBe(false);
    });

    it("handles legacy, time-only, shop-only, and cleared time/shop drafts", () => {
        const doc = designSampleDoc();
        const base = emptyExpenseDraft(doc);

        // 舊資料沒有時間與店名，往返後不額外寫入
        const legacy = { id: "e_old", title: "伴手禮", amount: 500, currency: "JPY", paidBy: { m1: 500 }, split: { mode: "all" as const, members: ["m1", "m2"] } };
        const legacyBack = draftToExpense(expenseToDraft(legacy, doc.members), doc.members);
        expect(legacyBack.ok).toBe(true);
        if (legacyBack.ok) {
            expect(legacyBack.expense).not.toHaveProperty("time");
            expect(legacyBack.expense).not.toHaveProperty("shop");
        }

        // 只填時間（含 30 小時制純數字輸入）
        const timeOnly = draftToExpense({ ...base, title: "宵夜", amount: "1000", time: "2530" }, doc.members);
        expect(timeOnly.ok).toBe(true);
        if (timeOnly.ok) {
            expect(timeOnly.expense.time).toBe("25:30");
            expect(timeOnly.expense).not.toHaveProperty("shop");
        }

        // 只填店名：名稱留空時以店名當作名稱，再打開編輯時名稱欄位維持空白
        const shopOnly = draftToExpense({ ...base, title: "", amount: "2000", shop: "淺草今半" }, doc.members);
        expect(shopOnly.ok).toBe(true);
        if (!shopOnly.ok) return;
        expect(shopOnly.expense.title).toBe("淺草今半");
        expect(shopOnly.expense.shop).toBe("淺草今半");
        const reopened = expenseToDraft({ id: "e_shop", ...shopOnly.expense }, doc.members);
        expect(reopened.title).toBe("");
        expect(reopened.shop).toBe("淺草今半");
        const renamed = draftToExpense({ ...reopened, shop: "淺草今半 本店" }, doc.members);
        expect(renamed.ok && renamed.expense.title).toBe("淺草今半 本店");

        // 清除時間和店名
        const cleared = draftToExpense({ ...reopened, title: "聚餐", time: "", shop: "" }, doc.members);
        expect(cleared.ok).toBe(true);
        if (cleared.ok) {
            expect(cleared.expense).not.toHaveProperty("time");
            expect(cleared.expense).not.toHaveProperty("shop");
        }
    });

    it("shopCandidates puts selected day places first, deduplicates by name, and filters by keyword", () => {
        const doc = {
            places: [
                { id: "p1", name: "上野公園", address: "Tokyo Taito" },
                { id: "p2", name: "淺草今半", address: "Asakusa" },
                { id: "p3", name: "上野公園", address: "重複地點" },
            ],
            days: [
                { date: "2027-03-01", items: [{ id: "i1", place: "p2" }] },
            ],
        };
        expect(shopCandidates(doc, "2027-03-01", "").map((c) => c.name)).toEqual(["淺草今半", "上野公園"]);
        expect(shopCandidates(doc, "", "asakusa").map((c) => c.name)).toEqual(["淺草今半"]);
        expect(shopCandidates(doc, "", "上野").map((c) => c.name)).toEqual(["上野公園"]);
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

    it("addExpense and replaceExpense sync time/shop and support undo/redo", () => {
        const ydoc = new Y.Doc();
        const peer = new Y.Doc();
        const um = new Y.UndoManager(rootMap(ydoc), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 0 });
        importPlain(ydoc, designSampleDoc());
        Y.applyUpdate(peer, Y.encodeStateAsUpdate(ydoc));
        ydoc.on("update", (u) => Y.applyUpdate(peer, u));

        const id = addExpense(ydoc, "測試者", {
            title: "宵夜拉麵",
            amount: 1200,
            currency: "JPY",
            paidBy: { m1: 1200 },
            split: { mode: "all", members: ["m1", "m2"] },
            day: "2027-03-01",
            time: "25:30",
            shop: "一蘭拉麵",
        });
        expect(readDoc(peer).expenses.find((e) => e.id === id)).toMatchObject({ time: "25:30", shop: "一蘭拉麵" });

        replaceExpense(ydoc, "測試者", {
            id,
            title: "宵夜拉麵",
            amount: 1200,
            currency: "JPY",
            paidBy: { m1: 1200 },
            split: { mode: "all", members: ["m1", "m2"] },
            day: "2027-03-01",
            time: "26:00",
        });
        const updated = readDoc(peer).expenses.find((e) => e.id === id)!;
        expect(updated.time).toBe("26:00");
        expect(updated.shop).toBeUndefined();

        um.undo();
        expect(readDoc(peer).expenses.find((e) => e.id === id)).toMatchObject({ time: "25:30", shop: "一蘭拉麵" });
        um.undo();
        expect(readDoc(peer).expenses.find((e) => e.id === id)).toBeUndefined();
        um.redo();
        expect(readDoc(peer).expenses.find((e) => e.id === id)).toMatchObject({ time: "25:30", shop: "一蘭拉麵" });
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

describe("ItemDetail", () => {
    it("hides edit/delete row actions while viewing and exposes them in edit mode", () => {
        const view = docToDesignView(designSampleDoc());
        const sel = detailOf(view.days[0], [], "sensoji")!;
        const viewing = render(ItemDetail, {
            props: { sel },
        });
        expect(viewing.body).toContain("資訊");
        expect(viewing.body).toContain("注意事項");
        for (const label of ["新增資訊", "編輯資訊", "刪除資訊", "新增注意事項", "編輯注意事項", "刪除注意事項", "編輯子行程", "刪除子行程", "編輯備案", "刪除備案"]) {
            expect(viewing.body).not.toContain(`aria-label="${label}"`);
        }

        const form = new ItemForm(itemToDraft(view.days[0].items.find((x) => x.id === "sensoji")!, 0, "14:23"));
        const editing = render(ItemDetail, {
            props: { sel, form },
        });
        for (const label of ["刪除資訊", "刪除注意事項", "編輯子行程", "編輯備案"]) {
            expect(editing.body).toContain(`aria-label="${label}"`);
        }
        // 子行程和備案的刪除在打開之後的欄位裡（tests/design/detail-parts.cjs）
        for (const label of ["刪除子行程", "刪除備案"]) expect(editing.body).not.toContain(`aria-label="${label}"`);
    });
});
