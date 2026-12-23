// 程式碼上色：每一種文字的分類，以及接起來和原文相同
import { describe, expect, it } from "vitest";
import { highlightYaml } from "@toolbox/shared/ui/highlight";
import { sampleTrip } from "../src/lib/sample";
import { toYaml } from "../src/lib/yaml";

const marked = (source: string) =>
    highlightYaml(source)
        .filter((t) => t.kind)
        .map((t) => `${t.kind}:${t.text.trimEnd()}`);
const joined = (source: string) =>
    highlightYaml(source)
        .map((t) => t.text)
        .join("");

describe("highlightYaml", () => {
    it("marks keys, strings, values and comments", () => {
        expect(marked("# 說明\ntrip:\n  name: 東京五日遊\n  days: 5\n  start: \"2027-03-01\" # 出發\n  - place: 'a''b'\n  ok: true")).toEqual([
            "comment:# 說明",
            "key:trip",
            "key:name",
            "key:days",
            "value:5",
            "key:start",
            'string:"2027-03-01"',
            "comment:# 出發",
            "key:place",
            "string:'a''b'",
            "key:ok",
            "value:true",
        ]);
    });

    it("does not treat times, URLs or # inside text as syntax", () => {
        expect(marked("- 12:30\n- https://example.com/#a\nnote: 第 3 天 a#b")).toEqual(["value:12:30", "key:note"]);
    });

    it("marks block text by indentation", () => {
        expect(marked("- note: |\n    第一行: x\n\n    # 第二行\n  next: 1\n- >-\n  abc\n- d: 2")).toEqual([
            "key:note",
            "string:    第一行: x",
            "string:    # 第二行",
            "key:next",
            "value:1",
            "string:  abc",
            "key:d",
            "value:2",
        ]);
    });

    it("marks flow lists and maps", () => {
        expect(marked("tags: [美食, 3, \"a, b\"]\npos: { lat: 35.6, lng: -139.7 }")).toEqual(["key:tags", "value:3", 'string:"a, b"', "key:pos", "key:lat", "value:35.6", "key:lng", "value:-139.7"]);
    });

    it("keeps every character", () => {
        const samples = ["", "\n", "a", "```yaml\na: 1\n```", "a: [b", "a: 'b", ": x", "- - a: |", "a:\t1  ", "{}", "]", "a: b # ", "\"a\": 1", "a: |2 # n\n   x\n", "&x *y !z", "a: ,", "[a#b, # c"];
        for (const s of [...samples, toYaml(sampleTrip())]) expect(joined(s)).toBe(s);
    });

    it("stays fast on very long lines", () => {
        const start = performance.now();
        for (const s of ["a" + " ".repeat(200_000) + "b", "a:".repeat(100_000), '"'.repeat(200_000), "a: " + "x ".repeat(100_000), "[".repeat(100_000)]) expect(joined(s)).toBe(s);
        expect(performance.now() - start).toBeLessThan(2000);
    });
});
