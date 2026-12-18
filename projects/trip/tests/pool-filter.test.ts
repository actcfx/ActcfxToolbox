import { describe, expect, it } from "vitest";
import { pool } from "../src/design/sample";
import { poolRow, poolRows } from "../src/design/timeline";
import {
    buildPoolFilterOptions,
    filterPoolRows,
    mapFilteredPoolIndex,
    UNTAGGED_VALUE,
} from "../src/design/poolFilter";

describe("poolFilter", () => {
    const sampleRows = poolRows(pool);

    it("builds options for all categories, priorities, and untagged items with accurate counts", () => {
        const opts = buildPoolFilterOptions(sampleRows);
        expect(opts.map((o) => [o.value, o.label, o.count])).toEqual([
            ["景點", "景點", 4],
            ["美食", "美食", 1],
            ["購物", "購物", 1],
            ["其他", "其他", 0],
            ["必去", "必去", 1],
            ["想去", "想去", 1],
            [UNTAGGED_VALUE, "無標籤", 1],
        ]);
        expect(opts.every((o) => typeof o.bg === "string" && o.bg.length > 0)).toBe(true);
    });

    it("updates option counts dynamically according to the active search query", () => {
        const opts = buildPoolFilterOptions(sampleRows, "晴空");
        expect(opts.map((o) => [o.label, o.count])).toEqual([
            ["景點", 1],
            ["美食", 0],
            ["購物", 0],
            ["其他", 0],
            ["必去", 0],
            ["想去", 1],
            ["無標籤", 0],
        ]);
    });

    it("filters by categories including 其他, priorities 必去/想去, 無標籤, and multi-select union", () => {
        const withOther = [
            ...sampleRows,
            poolRow("淺草伴手禮店", ["淺草伴手禮店", "其他", "", "20 分", ""]),
        ];

        expect(filterPoolRows(withOther, ["其他"]).map((r) => r.id)).toEqual(["淺草伴手禮店"]);
        expect(filterPoolRows(withOther, ["必去"]).map((r) => r.id)).toEqual(["淺草寺"]);
        expect(filterPoolRows(withOther, ["想去"]).map((r) => r.id)).toEqual(["東京晴空塔"]);
        expect(filterPoolRows(withOther, [UNTAGGED_VALUE]).map((r) => r.id)).toEqual([
            "成田機場第 2 航廈",
        ]);

        // Union across priority and category without duplicating rows that match both
        expect(filterPoolRows(withOther, ["必去", "想去"]).map((r) => r.id)).toEqual([
            "淺草寺",
            "東京晴空塔",
        ]);
        expect(filterPoolRows(withOther, ["景點", "必去"]).map((r) => r.id)).toEqual([
            "淺草寺",
            "東京晴空塔",
            "上野公園",
            "墨田水族館",
        ]);
        expect(filterPoolRows(withOther, []).length).toBe(withOther.length);
    });

    it("filters by name, detail address/tips, and combined search + tags", () => {
        expect(filterPoolRows(sampleRows, [], "晴空").map((r) => r.id)).toEqual(["東京晴空塔"]);
        // Matches placeInfo address for 成田機場第 2 航廈 ("千葉縣成田市古込 1-1")
        expect(filterPoolRows(sampleRows, [], "成田").map((r) => r.id)).toEqual(["成田機場第 2 航廈"]);
        // Matches details tips for 東京晴空塔 ("網路預購可以走比較短的隊伍")
        expect(filterPoolRows(sampleRows, [], "網路預購").map((r) => r.id)).toEqual(["東京晴空塔"]);
        // Combined search + tag
        expect(filterPoolRows(sampleRows, ["美食"], "拉麵").map((r) => r.id)).toEqual([
            "一蘭拉麵 新宿",
        ]);
        expect(filterPoolRows(sampleRows, ["購物"], "拉麵")).toEqual([]);
    });

    it("maps filtered drop indices back to the full pool order", () => {
        const all = [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }, { id: "E" }];
        const vis = [{ id: "B" }, { id: "D" }];

        // Reordering D before B in [B, D] -> B is at index 1 in all without D
        expect(mapFilteredPoolIndex(all, vis, "D", 0)).toBe(1);
        // Reordering B after D in [B, D] -> D is at index 2 in all without B, so after D is 3
        expect(mapFilteredPoolIndex(all, vis, "B", 1)).toBe(3);
        // Dropping an external item before B or at the end of filtered list
        expect(mapFilteredPoolIndex(all, vis, "external", 0)).toBe(1);
        expect(mapFilteredPoolIndex(all, vis, "external", 2)).toBe(4);
        // Dropping into an empty filtered view appends to pool
        expect(mapFilteredPoolIndex(all, [], "external", 0)).toBe(5);
    });
});
