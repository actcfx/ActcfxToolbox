// 防止寫死尺寸：共用元件、旅攜歸、題目練習、短網址和首頁的間距、圓角、字級和行高都要用 tokens.css 的變數（規則在 docs/DESIGN.md 第 3、4 節）
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (file: string) => readFileSync(root + file, "utf8");

// 日語動詞整理的新頁面擱置中，先不檢查；tokens.css 是定義數值的地方，也不檢查
const folders = ["packages/shared", "projects/trip/src", "projects/quiz/src", "projects/short-link/src", "src"];
const files = folders
    .flatMap((dir) => (readdirSync(root + dir, { recursive: true }) as string[]).map((f) => `${dir}/${f}`))
    .filter((f) => /\.(svelte|astro|css)$/.test(f) && !f.includes("node_modules") && f !== "packages/shared/tokens.css")
    .sort();

const SIZE = /^((padding|margin|gap|row-gap|column-gap|scroll-margin|scroll-padding)(-[a-z]+)*|border(-[a-z]+)*-radius|font-size|line-height|--row-pad|--sub-pad|--meta-gap)$/;

type Found = { decl: string; line: number };

// 找出寫死 px 的尺寸：<style> 和 .css 的宣告、標籤上的 style:gap="4px"、style="padding: 4px" 和 radius="4px"
function hardCoded(file: string, source = read(file)): Found[] {
    // 註解換成一樣長的空白，行數才不會變
    const text = source.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "));
    const out: (Found & { at: number })[] = [];
    const add = (prop: string, value: string, at: number) => {
        if (SIZE.test(prop) && /\dpx/.test(value)) out.push({ decl: `${prop}: ${value.trim().replace(/\s+/g, " ")}`, line: text.slice(0, at).split("\n").length, at });
    };
    const declarations = (css: string, offset: number) => {
        for (const m of css.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g)) add(m[1], m[2], offset + m.index);
    };
    if (file.endsWith(".css")) declarations(text, 0);
    else {
        for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) declarations(m[1], m.index + m[0].indexOf(">") + 1);
        for (const m of text.matchAll(/\sstyle:([a-z-]+)="([^"]*)"/g)) add(m[1], m[2], m.index);
        for (const m of text.matchAll(/\sstyle="([^"]*)"/g)) declarations(m[1], m.index);
        for (const m of text.matchAll(/\sradius="([^"]*)"/g)) add("border-radius", m[1], m.index);
    }
    return out.sort((a, b) => a.at - b.at);
}

const T = "projects/trip/src/components/composite";
const S = "packages/shared/components";

// 一直放行：線條的圓角、地圖示意路線的形狀、依頂欄高度算出來的距離（docs/DESIGN.md 第 4 節的〈例外〉）
const exceptions: Record<string, string[]> = {
    [`${S}/base/Splitter.svelte`]: ["border-radius: 1px"],
    [`${S}/composite/BottomSheet.svelte`]: ["border-radius: 2px"],
    [`${S}/composite/IndexRail.svelte`]: ["border-radius: 1px", "border-radius: 1px"],
    [`${T}/MapView.svelte`]: ["border-radius: 40px 120px 60px 20px"],
    "src/styles/catalog.css": ["scroll-margin-top: calc(var(--heading-offset, 68px) + 68px)"],
};

// 還沒處理：不在規範裡的數值，改了畫面會變。只能減少，不要再加；改好一處就刪掉一處
const pending: Record<string, string[]> = {};

// 從 list 拿掉一個相同的項目；沒有就回傳 false（同樣的數值出現兩次，清單裡也要寫兩次）
const take = (list: string[], decl: string) => {
    const i = list.indexOf(decl);
    if (i >= 0) list.splice(i, 1);
    return i >= 0;
};

describe("design tokens", () => {
    const left = new Map(files.map((f) => [f, [...(exceptions[f] ?? []), ...(pending[f] ?? [])]]));
    const unexpected = files.flatMap((f) => hardCoded(f).filter((x) => !take(left.get(f)!, x.decl)).map((x) => `${f}:${x.line} ${x.decl}`));

    it("has no hard-coded spacing, radius, font size or line height", () => {
        expect(unexpected, "用 packages/shared/tokens.css 的變數，例如 var(--space-2)").toEqual([]);
    });

    it("lists only sizes that still exist", () => {
        const stale = [...left].flatMap(([f, list]) => list.map((decl) => `${f} ${decl}`));
        const missing = [...Object.keys(exceptions), ...Object.keys(pending)].filter((f) => !files.includes(f));
        expect([...stale, ...missing], "已經改好，從這個檔案的清單刪掉").toEqual([]);
    });

    it("uses only size tokens that are defined in tokens.css", () => {
        const defined = new Set([...read("packages/shared/tokens.css").matchAll(/--([a-z0-9-]+):/g)].map((m) => m[1]));
        const unknown = files.flatMap((f) => [...read(f).matchAll(/var\(--((?:space|radius|text|line|control)-[a-z0-9]+)[,)]/g)].filter((m) => !defined.has(m[1])).map((m) => `${f} --${m[1]}`));
        expect(unknown).toEqual([]);
    });

    it("keeps pills and circles round", () => {
        // tokens.css 讓全部的圓角變成連續圓角；膠囊和圓形要在同一個規則寫 corner-shape: round
        const missing = files.flatMap((f) => [...read(f).matchAll(/\{[^{}]*border-radius: (?:var\(--radius-full\)|50%);[^{}]*\}/g)].filter((m) => !m[0].includes("corner-shape: round;")).map((m) => `${f} ${m[0].trim().slice(0, 80)}`));
        expect(missing).toEqual([]);
    });

    it("finds sizes in styles, in markup and across lines", () => {
        const source = `<GlassSurface radius="20px" /><p style="padding:16px" style:gap="{n}px"></p><i style:gap="4px"></i>
<style>
    /* gap: 6px; */
    .a { margin: 0
        auto 6px; height: 36px }
    @media (max-width: 760px) { .a { gap: var(--space-1); padding: var(--space-1) 2px; } }
</style>`;
        expect(hardCoded("x.svelte", source)).toMatchObject([
            { decl: "border-radius: 20px", line: 1 },
            { decl: "padding: 16px", line: 1 },
            { decl: "gap: 4px", line: 1 },
            { decl: "margin: 0 auto 6px", line: 4 },
            { decl: "padding: var(--space-1) 2px", line: 6 },
        ]);
    });
});
