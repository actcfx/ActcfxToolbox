import { describe, expect, it } from "vitest";
import { displayDate, formatDateInput, parseDateInput, weekdayOf } from "@toolbox/shared/ui/dateInput";

// 像在輸入框裡一個字一個字打
function typeChars(keys: string): string {
    let v = "";
    for (const ch of keys) v = formatDateInput(v + ch);
    return v;
}

describe("dateInput", () => {
    it("adds slashes while typing digits", () => {
        expect(typeChars("20261221")).toBe("2026/12/21");
        expect(typeChars("1221")).toBe("1221");
        expect(typeChars("2026/3/1")).toBe("2026/3/1");
        expect(typeChars("2026312")).toBe("2026/3/12");
        expect(typeChars("20261221999")).toBe("2026/12/21");
    });

    it("parses full and short dates", () => {
        for (const t of ["20261221", "2026/12/21", "2026-12-21", "２０２６／１２／２１", "2026年12月21日"]) expect(parseDateInput(t, 2020)).toBe("2026-12-21");
        for (const t of ["1221", "12/21"]) expect(parseDateInput(t, 2027)).toBe("2027-12-21");
        expect(parseDateInput("301", 2027)).toBe("2027-03-01");
        expect(parseDateInput("2027/3/1", 2020)).toBe("2027-03-01");
    });

    it("rejects dates that do not exist or are not finished", () => {
        for (const t of ["", "2026", "2026/12", "2/30", "2026/13/01", "20260230", "abc", "1/2/3"]) expect(parseDateInput(t, 2026)).toBeNull();
        expect(parseDateInput("2/29", 2028)).toBe("2028-02-29");
        expect(parseDateInput("2/29", 2027)).toBeNull();
    });

    it("shows the date and the weekday", () => {
        expect(displayDate("2026-12-21")).toBe("2026/12/21");
        expect(weekdayOf("2026-12-21")).toBe("週一");
        expect(weekdayOf("2027-03-01")).toBe("週一");
        expect(weekdayOf("")).toBe("");
    });
});
