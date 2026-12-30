import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { underWhite } from "../../../packages/shared/ui/contrast";
import { DEFAULT_MEMBER_COLORS } from "../src/lib/members";

const tokens = readFileSync(resolve(import.meta.dirname, "../../../packages/shared/tokens.css"), "utf8");

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function contrast(hex: string) {
    const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}
function hue(hex: string) {
    const [r, g, b] = rgb(hex);
    return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
}

describe("放白字的底色", () => {
    it.each([...DEFAULT_MEMBER_COLORS, "#e58f4e", "#0090ff", "#F7CB0D", "#ffffff", "#8e4ec6"])("%s 的對比有 4.5，色相不變", (color) => {
        const shown = underWhite(color);
        expect(contrast(shown)).toBeGreaterThanOrEqual(4.5);
        // 只調深到剛好足夠
        if (contrast(color) < 4.5) expect(contrast(shown)).toBeLessThan(4.7);
        const turn = Math.abs(hue(shown) - hue(color));
        if (color !== "#ffffff") expect(Math.min(turn, 360 - turn)).toBeLessThan(1.5);
    });
    // DebtCard.svelte 的進度條：淺色在 --sep 上，深色在 --panel（電腦）和 --bg（手機）上
    it.each(DEFAULT_MEMBER_COLORS)("%s 的進度條和後面的底色對比有 3", (color) => {
        const [sep] = /--sep: .*?(#[\da-f]{6})/.exec(tokens)!.slice(1);
        // 手機的 --bg 在 .phone 裡，是最後一個
        const dark = ["panel", "bg"].map((name, i) => [...tokens.matchAll(new RegExp(`--${name}: .*?--if-dark, (#[\\da-f]{6})`, "g"))].at(i ? -1 : 0)![1]);
        const bar = contrast(underWhite(color));
        // contrast 是和白色比，兩個相除就是彼此的對比
        for (const track of [sep, ...dark]) expect(Math.max(bar / contrast(track), contrast(track) / bar)).toBeGreaterThanOrEqual(2.995);
    });
    it("已經足夠的顏色不變", () => {
        for (const color of ["#000000", "#8e4ec6", "#4C6293"]) expect(underWhite(color)).toBe(color);
    });
    it("三位數的寫法", () => {
        expect(underWhite("#000")).toBe("#000");
        expect(contrast(underWhite("#fff"))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(["", "red", "#12", "#1234", "#ggg", "rgb(255, 0, 0)", "var(--accent)", "#ffffff80"])("看不懂的寫法「%s」維持原樣", (color) => expect(underWhite(color)).toBe(color));
});
