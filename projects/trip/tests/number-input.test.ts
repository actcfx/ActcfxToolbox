import { describe, expect, it } from "vitest";
import { blankResult, cleanNumber, minutesOk, numberError } from "@toolbox/shared/ui/numberInput";

describe("數字欄位", () => {
    it.each([
        ["", ""], ["  ", ""], ["0", ""], ["90", ""], ["1230", ""],
        ["a", "請輸入數字"], ["9a", "請輸入數字"], ["1e3", "請輸入數字"], ["-", "請輸入數字"], ["+5", "請輸入數字"], ["1,000", "請輸入數字"], ["ㄅ", "請輸入數字"], ["Infinity", "請輸入數字"],
        ["-5", "不可小於 0"], ["-0.5", "不可小於 0"], ["1.5", "請輸入整數"],
    ])("分鐘 %j → %j", (raw, error) => {
        expect(numberError(raw, { min: 0 })).toBe(error);
        expect(minutesOk(raw)).toBe(error === "");
    });
    it("金額和匯率可以有小數；正在輸入時，只打了小數點還不算錯", () => {
        const rule = { min: 0, decimal: true };
        expect(["12.5", ".5", "1.", "0.2153"].map((x) => numberError(x, rule))).toEqual(["", "", "", ""]);
        expect([numberError(".", { ...rule, typing: true }), numberError(".", rule), numberError("-1", rule)]).toEqual(["", "請輸入數字", "不可小於 0"]);
    });
    it("沒有最小值時可以輸入負數", () => expect(numberError("-5")).toBe(""));
    it("全形換成半形，去掉中文；沒有剩下數字時原樣保留", () => {
        expect(["９０", "90 分", " 90 ", "ㄅ5", "－5", "ㄅ", "a"].map(cleanNumber)).toEqual(["90", "90", "90", "5", "-5", "ㄅ", "a"]);
    });
    it("離開空白的欄位：只有使用者自己刪掉正確的內容才會清除", () => {
        expect(blankResult("90", { keep: true, wrong: false })).toBe("");
        expect(blankResult("90", { keep: true, wrong: true })).toBe("90");
        expect(blankResult("90", { keep: false, wrong: false })).toBe("90");
        expect(blankResult("90", { keep: false, wrong: true })).toBe("90");
    });
});
