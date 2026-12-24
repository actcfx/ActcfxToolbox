import { describe, expect, it } from "vitest";
import { details, placeInfo, pool } from "../src/design/sample";
import { poolRow, poolRows } from "../src/design/timeline";
import {
    filterPoolRows,
    mapFilteredPoolIndex,
    NONE_VALUE,
    poolFilterOptions,
    type PoolFilter,
} from "../src/design/poolFilter";

const pick = (f: Partial<PoolFilter>): PoolFilter => ({ cat: [], pri: [], ...f });

describe("poolFilter", () => {
    const sampleRows = poolRows(pool);

    it("has separate options for categories and priorities, each ending with 無", () => {
        expect(poolFilterOptions.cat.map((o) => o.label)).toEqual(["景點", "美食", "購物", "其他", "無"]);
        expect(poolFilterOptions.pri.map((o) => o.label)).toEqual(["必去", "想去", "無"]);
        expect([...poolFilterOptions.cat, ...poolFilterOptions.pri].every((o) => !!o.bg)).toBe(true);
    });

    it("matches any tag within a group and requires both groups", () => {
        const rows = [...sampleRows, poolRow("淺草伴手禮店", ["淺草伴手禮店", "其他", "", 20, 0])];
        const ids = (f: Partial<PoolFilter>) => filterPoolRows(rows, pick(f)).map((r) => r.id);

        expect(ids({ cat: ["其他"] })).toEqual(["淺草伴手禮店"]);
        expect(ids({ cat: [NONE_VALUE] })).toEqual(["成田機場第 2 航廈"]);
        expect(ids({ cat: ["美食", "購物"] })).toEqual(["合羽橋道具街", "一蘭拉麵 新宿"]);
        expect(ids({ pri: ["必去", "想去"] })).toEqual(["淺草寺", "東京晴空塔"]);
        expect(ids({ cat: ["景點"], pri: ["必去"] })).toEqual(["淺草寺"]);
        expect(ids({ cat: ["景點"], pri: [NONE_VALUE] })).toEqual(["上野公園", "墨田水族館"]);
        expect(ids({ cat: ["美食"], pri: ["必去"] })).toEqual([]);
        expect(ids({}).length).toBe(rows.length);
    });

    // 用地點名稱找詳情，和正式畫面的 placeDetails() 一樣
    const placeDetails = { ...placeInfo, 東京晴空塔: details.skytree };

    it("filters by name, detail address/tips, and combined search + tags", () => {
        expect(filterPoolRows(sampleRows, pick({}), "晴空", placeDetails).map((r) => r.id)).toEqual(["東京晴空塔"]);
        // Matches placeInfo address for 成田機場第 2 航廈 ("千葉縣成田市古込 1-1")
        expect(filterPoolRows(sampleRows, pick({}), "千葉縣", placeDetails).map((r) => r.id)).toEqual(["成田機場第 2 航廈"]);
        // Matches details tips for 東京晴空塔 ("網路預購可以走比較短的隊伍")
        expect(filterPoolRows(sampleRows, pick({}), "網路預購", placeDetails).map((r) => r.id)).toEqual(["東京晴空塔"]);
        // Combined search + tag
        expect(filterPoolRows(sampleRows, pick({ cat: ["美食"] }), "拉麵").map((r) => r.id)).toEqual([
            "一蘭拉麵 新宿",
        ]);
        expect(filterPoolRows(sampleRows, pick({ cat: ["購物"] }), "拉麵")).toEqual([]);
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
