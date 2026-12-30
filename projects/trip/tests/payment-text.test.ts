// 收款方式的兩個欄位（銀行代號、帳戶）和存的一整串文字
import { describe, expect, it } from "vitest";
import { cleanPayment, joinPayment, paymentProblem, splitPayment } from "../src/design/paymentText";
import { PAYMENT_MAX } from "../src/lib/schema";

describe("收款方式的文字", () => {
    it("切開再合起來和原本相同，代號和帳戶都可以用 0 開頭", () => {
        for (const text of ["000-000000000000", "013-0012", "812-1"]) expect(joinPayment(splitPayment(text))).toBe(text);
        expect(splitPayment("013-0012")).toEqual({ bank: "013", account: "0012" });
    });

    it("不是「代號-帳戶」的內容整段放在帳戶，不會不見", () => {
        for (const text of ["", "LINE Pay", "銀行代碼 000\n帳號 0000-0000-0000", "0000-1234", "013-", "013-12-34", "123456"]) expect(splitPayment(text)).toEqual({ bank: "", account: text });
    });

    it("全形數字、空格和連字號整理後才存", () => {
        expect(cleanPayment({ bank: " ０１３ ", account: "1234－5678 9012" })).toEqual({ bank: "013", account: "123456789012" });
        expect(joinPayment({ bank: "０１３", account: "1234-5678-9012" })).toBe("013-123456789012");
    });

    it("都空的是刪除；只填一個欄位或內容不對時不能存，並說明是哪個欄位", () => {
        expect(joinPayment({ bank: "", account: " " })).toBe("");
        for (const [bank, account, field] of [
            ["013", "", "account"],
            ["", "1234", "bank"],
            ["13", "1234", "bank"],
            ["0133", "1234", "bank"],
            ["abc", "1234", "bank"],
            ["013", "12a4", "account"],
            ["013", "1".repeat(PAYMENT_MAX), "account"],
        ] as const) {
            expect(joinPayment({ bank, account }), `${bank} ${account}`).toBeUndefined();
            expect(paymentProblem({ bank, account })?.field, `${bank} ${account}`).toBe(field);
        }
        expect(joinPayment({ bank: "013", account: "1".repeat(PAYMENT_MAX - 4) })).toHaveLength(PAYMENT_MAX);
    });
});
