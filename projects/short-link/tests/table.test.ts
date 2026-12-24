// 短網址的資料表、次數限制和網址檢查。執行：npm test -w @toolbox/short-link
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { cleanUrl } from "../src/lib/url";
import { CODE_RE, Limiter, LinkTable, type Sql } from "../worker/table";

function table() {
    const db = new DatabaseSync(":memory:");
    const sql: Sql = { exec: (query, ...values) => { const rows = db.prepare(query).all(...values) as Record<string, unknown>[]; return { toArray: () => rows }; } };
    return new LinkTable(sql);
}

describe("LinkTable", () => {
    it("uses short codes without letters that look alike", () => {
        const t = table();
        const codes = Array.from({ length: 500 }, (_, i) => t.add("url", `https://a.com/${i}`, String(i), i));
        expect(new Set(codes).size).toBe(500);
        expect(codes.every((c) => CODE_RE.test(c) && !/[ilo01]/.test(c))).toBe(true);
    });

    it("keeps links until they are deleted, newest first", () => {
        const t = table();
        const a = t.add("url", "https://a.com/", "a", 1);
        const b = t.add("url", "https://b.com/", "b", 1);
        expect(t.urls().map((r) => r.code)).toEqual([b, a]);
        expect(t.get(a, Number.MAX_SAFE_INTEGER)).toMatchObject({ kind: "url", value: "https://a.com/" });
        expect([t.removeUrl(a), t.removeUrl(a)]).toEqual([true, false]);
        expect(t.get(a, 1)).toBeUndefined();
        expect(t.find("url", "a")).toBeUndefined();
    });

    it("hides quizzes when they expire, then deletes them", () => {
        const t = table();
        const q = t.add("quiz", "## a", "q", 0, 100);
        const url = t.add("url", "https://a.com/", "q", 0);
        expect([t.get(q, 99)?.value, t.get(q, 100)]).toEqual(["## a", undefined]);
        t.renew(q, 200);
        expect(t.get(q, 100)?.value).toBe("## a");
        expect([t.clean(199), t.clean(200)]).toEqual([true, false]);
        expect(t.find("quiz", "q")).toBeUndefined();
        expect(t.find("url", "q")).toBe(url);
    });

    it("does not list or delete quizzes as links", () => {
        const t = table();
        const q = t.add("quiz", "## a", "q", 5, 100);
        expect([t.urls(), t.removeUrl(q), t.quizzesSince(4), t.quizzesSince(5)]).toEqual([[], false, 1, 0]);
    });
});

it("Limiter counts each source on its own and starts again after the window", () => {
    const l = new Limiter(2, 100);
    l.hit("a", 0);
    expect(l.full("a", 0)).toBe(false);
    l.hit("a", 50);
    expect([l.full("a", 99), l.full("b", 99), l.full("a", 100)]).toEqual([true, false, false]);
    l.hit("a", 100);
    expect(l.full("a", 100)).toBe(false);
});

it("cleanUrl accepts only web addresses", () => {
    expect(["example.com/a?b=1#c", " HTTP://Example.com ", "example.com:8080/x", "https://zh.wikipedia.org/wiki/群"].map(cleanUrl)).toEqual(["https://example.com/a?b=1#c", "http://example.com/", "https://example.com:8080/x", "https://zh.wikipedia.org/wiki/%E7%BE%A4"]);
    expect(["", "hello", "javascript:alert(1)", "data:text/html,x.y", "ftp://a.com", "mailto:a@b.com", "https://", "a b.com"].map(cleanUrl)).toEqual(Array(8).fill(""));
});
