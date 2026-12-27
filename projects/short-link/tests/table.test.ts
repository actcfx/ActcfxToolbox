// 短網址的資料表、次數限制，以及網址和代碼的檢查。執行：npm test -w @toolbox/short-link
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { cleanCode, codeError } from "../src/lib/code";
import { cleanUrl, isShortUrl } from "../src/lib/url";
import { Limiter, LinkTable, type Sql } from "../worker/table";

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
        expect(codes.every((c) => /^[a-hjkmnp-z2-9]{6}$/.test(c) && !codeError(c))).toBe(true);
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

    it("keeps several custom codes and the random code of one URL apart", () => {
        const t = table();
        const url = "https://a.com/";
        expect([t.addCustom("one", url, 1), t.addCustom("two", url, 2)]).toEqual([true, true]);
        expect(t.find("url", "a")).toBeUndefined();
        const random = t.add("url", url, "a", 3);
        expect(t.find("url", "a")).toBe(random);
        expect(t.urls().map((r) => r.code)).toEqual([random, "two", "one"]);
        expect([t.addCustom("one", url, 4), t.addCustom(random, url, 4), t.urls().length]).toEqual([true, true, 3]);
        expect([t.removeUrl("one"), t.get("one", 5), t.get("two", 5)?.value, t.find("url", "a")]).toEqual([true, undefined, url, random]);
        expect(t.addCustom("one", "https://b.com/", 6)).toBe(true);
    });

    it("never replaces a code that is in use", () => {
        const t = table();
        const q = t.add("quiz", "https://b.com/", "q", 0, 100);
        t.addCustom("one", "https://a.com/", 1);
        expect([t.addCustom("one", "https://b.com/", 2), t.get("one", 2)?.value]).toEqual([false, "https://a.com/"]);
        expect([t.addCustom(q, "https://b.com/", 2), t.get(q, 2)?.kind]).toEqual([false, "quiz"]);
        // 過期的題目刪除之後，代碼才可以使用
        expect(t.addCustom(q, "https://b.com/", 100)).toBe(false);
        t.clean(100);
        expect([t.addCustom(q, "https://b.com/", 101), t.get(q, 101)?.kind]).toEqual([true, "url"]);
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

it("codeError accepts letters, digits and inner hyphens", () => {
    expect(["a", "7", " My-Link ", "a--b", "k7m2xq", "a".repeat(32)].map((c) => codeError(cleanCode(c)))).toEqual(Array(6).fill(""));
    expect(cleanCode(" My-Link ")).toBe("my-link");
    expect(["a b", "a_b", "中文", "ａ", "a/b", "a\nb"].map((c) => codeError(cleanCode(c)))).toEqual(Array(6).fill("只能使用英文、數字和 -"));
    expect(["-a", "a-", "-"].map(codeError)).toEqual(Array(3).fill("開頭和結尾不能是 -"));
    expect(codeError("a".repeat(33))).toBe("最多 32 個字元");
    expect(codeError("")).not.toBe("");
});

it("isShortUrl finds the short links of this site with http and https", () => {
    const own = (url: string) => isShortUrl(cleanUrl(url), "tool.example.net");
    expect(["https://tool.example.net/s/test", "http://tool.example.net/s/test", "tool.example.net/s/test?a=1"].map(own)).toEqual(Array(3).fill(true));
    expect(["https://tool.example.net/trip/", "https://tool.example.net/", "https://example.com/s/test", "https://tool.example.net:8080/s/test"].map(own)).toEqual(Array(4).fill(false));
});
