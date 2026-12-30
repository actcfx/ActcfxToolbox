import { describe, expect, it } from "vitest";
import { searchCurrencies } from "../src/lib/currency";

const codes = (text: string, used: string[] = []) => searchCurrencies(text, used).map((o) => o.value);

describe("幣別的選單", () => {
    it("沒有文字時，旅程用到的在最前面，不重複", () => {
        const list = codes("", ["VND", "JPY"]);
        expect(list.slice(0, 2)).toEqual(["VND", "JPY"]);
        expect(new Set(list).size).toBe(list.length);
        expect(list).toContain("TWD");
    });

    it("用代碼、中文名稱和符號都找得到，不分大小寫", () => {
        for (const text of ["j", "J", "jpy", " JPY ", "日", "日圓", "¥", "￥"]) expect(codes(text, ["TWD"])[0], text).toBe("JPY");
        for (const text of ["新台幣", "新臺幣", "台幣", "twd"]) expect(codes(text)[0], text).toBe("TWD");
        expect(codes("€")[0]).toBe("EUR");
        expect(codes("₩")[0]).toBe("KRW");
        expect(searchCurrencies("jpy")[0]).toEqual({ value: "JPY", label: "JPY", detail: "日圓" });
    });

    it("不在常用清單的幣別也找得到，已經停用的不列出", () => {
        expect(codes("")).not.toContain("PLN");
        expect(codes("pln")[0]).toBe("PLN");
        expect(codes("波蘭")).toContain("PLN");
        expect(codes("vnd")[0]).toBe("VND");
        expect(codes("php")[0]).toBe("PHP");
        expect(searchCurrencies("波蘭").every((o) => !/\d/.test(o.detail))).toBe(true);
    });

    it("沒有符合的幣別時是空的", () => {
        expect(codes("zzz")).toEqual([]);
        expect(codes("沒有這個")).toEqual([]);
    });

    it("瀏覽器沒有 Intl.supportedValuesOf 時只用常用的清單", () => {
        const original = Intl.supportedValuesOf;
        (Intl as { supportedValuesOf?: unknown }).supportedValuesOf = undefined;
        try {
            expect(codes("jpy")).toEqual(["JPY"]);
            expect(codes("pln")).toEqual([]);
        } finally {
            Intl.supportedValuesOf = original;
        }
    });
});
