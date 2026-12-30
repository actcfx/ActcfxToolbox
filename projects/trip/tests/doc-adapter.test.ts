import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { TripDoc } from "../src/lib/schema";
import { AUTO_ORIGIN, commit, LOCAL_ORIGIN, readDoc } from "../src/lib/ops";
import { importPlain, indexIn, list, mapFrom, patchYMap, rootMap } from "../src/lib/ydoc";
import {
    designSampleDoc,
    docToDesignView,
    endOfViewItem,
    itemResultToDocPatch,
    poolResultToSchema,
    seedTravelCacheFromDoc,
    travelResultToDocTravel,
} from "../src/design/docAdapter";
import { modeTravelKey, travelKey } from "../src/design/travel";
import { buildDay, statsOf } from "../src/design/timeline";
import { itemToDraft, type ItemEditorResult } from "../src/design/itemPatch";
import type { TravelEditorResult } from "../src/design/travelPatch";

describe("docAdapter", () => {
    it("produces a valid schemaVersion 2 sample document matching initial view", () => {
        const doc = designSampleDoc();
        const parsed = TripDoc.safeParse(doc);
        expect(parsed.success).toBe(true);
        expect(doc.schemaVersion).toBe(2);

        const view = docToDesignView(doc);
        expect(view.trip).toEqual({ title: "東京五日遊", range: "3/1–3/5" });
        expect(view.members.map((m) => m.name)).toEqual(["華", "美", "明"]);
        expect(view.days.map((d) => `${d.n} ${d.label}`)).toEqual([
            "D1 3/1（一）",
            "D2 3/2（二）",
            "D3 3/3（三）",
            "D4 3/4（四）",
            "D5 3/5（五）",
        ]);

        const [d1, d2, d3, d4, d5] = view.days;
        expect([d1.count, d1.depart, d1.backTime]).toEqual([3, "12:00", "18:53"]);
        expect(d1.items.map((x) => x.id)).toEqual(["nrt", "in1", "sensoji", "skytree"]);
        expect(d1.items[1].travel).toEqual({ mode: "大眾運輸", minutes: 60, depart: "13:00" });
        expect(d1.items[1].stayMin).toBeUndefined();
        expect(d1.items[1].travelMeta?.steps?.length).toBe(3);
        expect(d1.items[2].detail?.subs.length).toBe(7);
        expect(d1.items[2].detail?.backups?.[0][0]).toBe("合羽橋道具街");
        expect(d1.items[3].detail?.subs.length).toBe(3);

        expect([d2.count, d2.depart, d2.backTime]).toEqual([3, "09:00", "13:10"]);
        expect(d2.items.map((x) => x.id)).toEqual(["ueno", "ameyoko", "lunch"]);
        expect(d2.items[0].warn).toBe("+30");
        expect(d2.items[2].fixed).toBe(true);
        expect(d2.items[2].queueMin).toBe(10);
        expect(d2.items[2].leadMin).toBeUndefined();

        expect([d3.count, d3.depart, d3.backTime]).toEqual([1, "11:15", "16:35"]);
        expect(d3.items[0].pinned).toBe(true);
        expect(d3.items[0].time).toBe("15:00");
        expect(d3.items[1].travelPinned).toBe(true);

        expect([d4.count, d4.depart, d4.backTime]).toEqual([6, "08:30", "18:48"]);
        expect(d4.items.map((x) => x.id)).toEqual([
            "kamakura",
            "enoshima",
            "yokohama",
            "popup_shop",
            "shibuya_sky",
            "free_note",
        ]);
        expect(d4.items[0].travelMeta?.steps?.length).toBe(3);
        expect(d4.items[0].travelMeta?.steps?.[1].mode).toBe("新幹線");
        expect(d4.items[0].travelMeta?.steps?.[1].nextTrains?.length).toBe(1);
        expect(d4.items[0].travelMeta?.steps?.[1].link?.kind).toBe("transfer");
        expect(d4.items[2].endPinned).toBe(true);
        expect(d4.items[2].travelPinned).toBe(true);
        expect(d4.items[2].travel?.mode).toBe("開車");
        expect(d4.items[3].travelMeta?.steps?.[0].mode).toBe("計程車");
        expect(d4.items[3].travelMeta?.steps?.[2].link?.kind).toBe("direct");
        expect(d4.items[3].warn).toBe("+10");
        expect(d4.items[4].fixed).toBe(true);
        expect(d4.items[4].hold).toBe(15);

        expect([d5.count, d5.depart, d5.backTime]).toEqual([1, "07:15", undefined]);
        expect(d5.items[0].warn).toBe("+15");

        expect(view.pool.map((r) => r.id)).toEqual([
            "淺草寺",
            "東京晴空塔",
            "合羽橋道具街",
            "一蘭拉麵 新宿",
            "成田機場第 2 航廈",
            "上野公園",
            "墨田水族館",
            "築地場外市場",
            "東京車站一番街寄物",
            "自由散步採買",
        ]);
        expect(view.pendingEdges).toEqual([]);
    });

    it("seeds travel cache only from non-pinned travel entries", () => {
        const cache = seedTravelCacheFromDoc(designSampleDoc());
        expect(cache[travelKey("淺草站前飯店", "淺草寺")]).toEqual({ mode: "步行", minutes: 8 });
        expect(cache[travelKey("淺草站前飯店", "新宿東口飯店")]).toEqual({ mode: "大眾運輸", minutes: 30 });
        expect(cache[travelKey("新宿東口飯店", "一蘭拉麵 新宿")]).toBeUndefined();
    });

    it("keeps durations correct when a name contains a duration", () => {
        const doc = designSampleDoc();
        const flight = doc.days[0].items[0];
        flight.clear = { name: "30 分鐘通關", minutes: 60 };
        const after = docToDesignView(doc).days[0].items[0];
        expect(after.clear).toEqual({ name: "30 分鐘通關", minutes: 60 });
        expect(endOfViewItem(after)).toBe("13:00");
        expect(itemToDraft(after, 0, "", after.detail)).toMatchObject({ clearName: "30 分鐘通關", clearMin: "60" });
    });

    it("converts item and travel editor results back through docToDesignView", () => {
        const doc = designSampleDoc();
        const itemRes: ItemEditorResult = {
            dayIndex: 1,
            name: "上野公園",
            start: "08:23",
            booked: false,
            end: "",
            duration: 30,
            category: "景點",
            priority: "必去",
            info: [{ k: "門票", v: "免費" }],
            notes: [{ kind: "remind", text: "早上去人比較少" }],
        };
        const ydoc = new Y.Doc();
        importPlain(ydoc, doc, AUTO_ORIGIN);
        commit(ydoc, "測試", "編輯上野公園", () => {
            const itemsArr = list(list(rootMap(ydoc), "days").get(1), "items");
            const idx = indexIn(itemsArr, "ueno");
            patchYMap(itemsArr.get(idx), itemResultToDocPatch(doc.days[1].items[0], "上野公園", itemRes, "09:20"));
            const sensojiArr = list(list(rootMap(ydoc), "days").get(0), "items");
            const sIdx = indexIn(sensojiArr, "sensoji");
            const trRes: TravelEditorResult = {
                mode: "大眾運輸",
                minutes: 25,
                depart: "",
                arrive: "",
                steps: [
                    { mode: "新幹線", line: "東海道新幹線", minutes: 15, from: "東京", to: "新大阪" },
                    { mode: "地鐵", line: "御堂筋線", minutes: 5, link: { kind: "transfer", station: "新大阪", minutes: 5 } },
                ],
            };
            sensojiArr.get(sIdx).set("travel", travelResultToDocTravel(trRes, travelKey("淺草站前飯店", "淺草寺")));
        });

        const view = docToDesignView(readDoc(ydoc));
        const ueno = view.days[1].items[0];
        expect(ueno.time).toBe("08:23");
        expect(ueno.end).toBe("08:53");
        expect(ueno.pinned).toBe(true);
        expect(ueno.detail?.info).toEqual([["門票", "免費"]]);
        expect(view.days[1].items[1].time).toBe("09:05");

        const sensoji = view.days[0].items[2];
        expect(sensoji.travelPinned).toBe(true);
        expect(sensoji.travel).toEqual({ mode: "大眾運輸", minutes: 25 });
        expect(sensoji.travelMeta?.steps?.[1].link).toEqual({ kind: "transfer", station: "新大阪", minutes: 5 });
    });

    it("tracks local edits cleanly in Y.UndoManager while ignoring AUTO_ORIGIN writes", () => {
        const ydoc = new Y.Doc();
        const undo = new Y.UndoManager(rootMap(ydoc), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 0 });
        importPlain(ydoc, designSampleDoc(), AUTO_ORIGIN);
        expect(undo.canUndo()).toBe(false);

        commit(ydoc, "測試", "從景點池移入", () => {
            const poolArr = list(rootMap(ydoc), "pool");
            const idx = indexIn(poolArr, "合羽橋道具街");
            poolArr.delete(idx, 1);
            const itemsArr = list(list(rootMap(ydoc), "days").get(0), "items");
            itemsArr.insert(2, [mapFrom({ id: "add-1", place: "p_kappabashi" })]);
        });
        expect(undo.canUndo()).toBe(true);
        expect(readDoc(ydoc).pool.length).toBe(9);

        // 背景自動更新交通時間不應進入復原堆疊
        commit(
            ydoc,
            "測試",
            "",
            () => {
                const itemsArr = list(list(rootMap(ydoc), "days").get(0), "items");
                itemsArr.get(2).set("travel", { mode: "walk", minutes: 12, key: travelKey("淺草站前飯店", "合羽橋道具街") });
            },
            AUTO_ORIGIN,
        );

        undo.undo();
        expect(readDoc(ydoc).pool.length).toBe(10);
        expect(readDoc(ydoc).days[0].items.length).toBe(4);
        expect(undo.canRedo()).toBe(true);

        undo.redo();
        expect(readDoc(ydoc).pool.length).toBe(9);
        expect(readDoc(ydoc).days[0].items.length).toBe(5);
        undo.destroy();
    });

    it("supports mode-aware travel keys, unavailable travel display without fake estimates, PendingEdge item ids, and poolResultToSchema", () => {
        expect(modeTravelKey("A", "B", "transit")).toBe("A→B");
        expect(modeTravelKey("A", "B", "walk")).toBe("A→B|walk");
        expect(modeTravelKey("A", "B", "drive")).toBe("A→B|drive");

        const doc = designSampleDoc();
        doc.days[0].items.push({
            id: "addr_stop",
            title: "代官山咖啡館",
            info: [{ k: "地址", v: "東京都澀谷區猿樂町 17-5" }],
            travel: { mode: "walk" },
        });
        doc.days[0].items.push({
            id: "missing_addr",
            title: "無地址測試點",
            travel: {
                mode: "transit",
                source: "unavailable",
                reason: "終點缺少地址",
                key: travelKey("代官山咖啡館", "無地址測試點"),
            },
        });
        const view = docToDesignView(doc);
        const edge = view.pendingEdges.find((e) => e.id === "addr_stop");
        expect(edge).toMatchObject({
            di: 0,
            fromItemId: "skytree",
            toItemId: "addr_stop",
            mode: "walk",
            key: modeTravelKey("東京晴空塔", "代官山咖啡館", "walk"),
        });
        const addrStopView = view.days[0].items.find((x) => x.id === "addr_stop");
        expect(addrStopView?.travel).toEqual({ mode: "步行", minutes: 0 });
        const missingView = view.days[0].items.find((x) => x.id === "missing_addr");
        expect(missingView?.travel).toEqual({ mode: "大眾運輸", minutes: 0 });
        expect(missingView?.travelMeta).toEqual({ source: "unavailable", reason: "終點缺少地址" });
        expect(view.pendingEdges.find((e) => e.id === "missing_addr")).toBeUndefined();

        expect(
            poolResultToSchema(
                {
                    dayIndex: 0,
                    name: "新宿御苑",
                    start: "",
                    booked: false,
                    end: "",
                    duration: 90,
                    queue: 15,
                    lead: 10,
                    category: "景點",
                    priority: "必去",
                    info: [{ k: "地址", v: "東京都新宿區內藤町 11" }],
                    notes: [{ kind: "remind", text: "早上去" }],
                    place: {
                        googlePlaceId: "ChIJgyoen456",
                        name: "新宿御苑",
                        address: "東京都新宿區內藤町 11",
                        lat: 35.6852,
                        lng: 139.7101,
                    },
                },
                "p_g1",
            ),
        ).toEqual({
            place: "p_g1",
            category: "sight",
            priority: "must",
            duration: 90,
            queue: 15,
            leadTime: 0,
            info: [{ k: "地址", v: "東京都新宿區內藤町 11" }],
            tips: [{ kind: "reminder", text: "早上去" }],
        });

        expect(
            poolResultToSchema({
                dayIndex: 0,
                name: "自訂筆記地點",
                start: "",
                booked: false,
                end: "",
                duration: 45,
                category: "美食",
                priority: "",
                info: [],
                notes: [],
            }),
        ).toEqual({
            name: "自訂筆記地點",
            category: "food",
            duration: 45,
        });
    });

    it("clamps endPinned end time to startT when previous item finishes late and keeps overrun warn non-clickable", () => {
        const doc = designSampleDoc();
        const d4 = doc.days[3];
        // 江之島延後 120 分鐘（13:22 → 15:22），橫濱紅磚倉庫（交通 35 分）開始變成 15:57，超過鎖定的結束時間 15:20（超過 37 分）
        d4.items[1].duration = 210;
        const view = docToDesignView(doc);
        const yokohama = view.days[3].items.find((x) => x.id === "yokohama")!;
        const popup = view.days[3].items.find((x) => x.id === "popup_shop")!;

        expect(yokohama.time).toBe("15:57");
        expect(yokohama.end).toBe("15:57");
        expect(yokohama.stayMin).toBeUndefined();
        expect(yokohama.warn).toBe("+37");
        // 原宿交通 43 分 → 16:40，不得因為 15:20 往回跳
        expect(popup.time).toBe("16:40");

        const late = { "D4:yokohama": true };
        const built = buildDay(view.days[3], () => () => {}, { late, toggleLate: () => {} });
        const yRow = built.rows.find((r) => r.id === "yokohama" && r.kind === "plain")!;
        const pRow = built.rows.find((r) => r.id === "popup_shop" && r.kind === "plain")!;
        expect(yRow.warn).toBe("+37");
        expect(yRow.onWarn).toBeUndefined();
        expect(yRow.lateKey).toBeUndefined();
        expect(yRow.delayed).toBeUndefined();
        // 不重複把 +37 往後加到原宿，也不影響回飯店摘要時間
        expect(pRow.warn).toBe("+10");
        expect(pRow.delayed).toBeUndefined();
        const backStat = statsOf(view.days[3], late).find((s) => s.label.startsWith("回飯店"));
        expect(backStat?.old).toBeUndefined();
    });
});
