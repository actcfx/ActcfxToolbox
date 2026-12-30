import { describe, expect, it } from "vitest";
import { initial } from "../../../packages/shared/ui/initial";

describe("頭像的字", () => {
    it.each([
        ["華", "華"],
        ["王小明", "王"],
        ["alice", "A"],
        ["  bob", "B"],
        ["いちろう", "い"],
        ["👨‍👩‍👧‍👦 全家", "👨‍👩‍👧‍👦"],
        ["🇯🇵", "🇯🇵"],
        ["𠮷田", "𠮷"],
        ["ßeta", "ß"],
        ["", ""],
        ["   ", ""],
    ])("%s 顯示 %s", (name, shown) => expect(initial(name)).toBe(shown));
});
