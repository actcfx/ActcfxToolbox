import { describe, expect, it } from "vitest";
import {
    calcDurationMin,
    calcEndTime,
    formatTimeInput,
    formatTimeMin,
    isTimePartiallyInvalid,
    normalizeTime,
    parseTimeMin,
    rollPastMidnight,
} from "@toolbox/shared/ui/timeInput";

function typeChars(keys: string, maxHour?: number): string {
    let v = "";
    for (const ch of keys) {
        v = formatTimeInput(v + ch, v, maxHour);
    }
    return v;
}

describe("timeInput", () => {
    it("formats step-by-step numeric typing with automatic colon insertion", () => {
        expect(typeChars("823")).toBe("08:23");
        expect(typeChars("0823")).toBe("08:23");
        expect(typeChars("1423")).toBe("14:23");
        expect(typeChars("250")).toBe("02:50");
        expect(typeChars("1905")).toBe("19:05");
    });

    it("formats pasted compact digits and full-width characters", () => {
        expect(formatTimeInput("823", "")).toBe("08:23");
        expect(formatTimeInput("905", "")).toBe("09:05");
        expect(formatTimeInput("0823", "")).toBe("08:23");
        expect(formatTimeInput("1423", "")).toBe("14:23");
        expect(formatTimeInput("８２３", "")).toBe("08:23");
        expect(formatTimeInput("８：２３", "")).toBe("8:23");
    });

    it("deletes cleanly backward without trapping on the colon", () => {
        expect(formatTimeInput("08:2", "08:23")).toBe("08:2");
        expect(formatTimeInput("08:", "08:2")).toBe("08");
        expect(formatTimeInput("0", "08")).toBe("0");
        expect(formatTimeInput("", "0")).toBe("");
    });

    it("allows editing digits before the colon", () => {
        expect(formatTimeInput("1:23", "14:23")).toBe("1:23");
        expect(formatTimeInput("15:23", "1:23")).toBe("15:23");
    });

    it("normalizes values on blur or Enter and flags invalid times", () => {
        expect(normalizeTime("8")).toEqual({ value: "08:00", valid: true });
        expect(normalizeTime("14")).toEqual({ value: "14:00", valid: true });
        expect(normalizeTime("14:3")).toEqual({ value: "14:03", valid: true });
        expect(normalizeTime("16:3")).toEqual({ value: "16:03", valid: true });
        expect(normalizeTime("16:9")).toEqual({ value: "16:09", valid: true });
        expect(normalizeTime("8:23")).toEqual({ value: "08:23", valid: true });
        expect(normalizeTime("123")).toEqual({ value: "12:03", valid: true });
        expect(normalizeTime("163")).toEqual({ value: "16:03", valid: true });
        expect(normalizeTime("82")).toEqual({ value: "08:02", valid: true });
        expect(normalizeTime("823")).toEqual({ value: "08:23", valid: true });
        expect(normalizeTime("８：２３")).toEqual({ value: "08:23", valid: true });
        expect(normalizeTime("")).toEqual({ value: "", valid: true });
        expect(normalizeTime("14:75")).toEqual({ value: "14:75", valid: false });
        expect(normalizeTime("16:90")).toEqual({ value: "16:90", valid: false });
        expect(normalizeTime("890")).toEqual({ value: "890", valid: false });
        expect(normalizeTime("25:00")).toEqual({ value: "25:00", valid: false });
    });

    it("detects out-of-range partial input while typing", () => {
        expect(isTimePartiallyInvalid("08:9")).toBe(false);
        expect(isTimePartiallyInvalid("14:6")).toBe(false);
        expect(isTimePartiallyInvalid("16:90")).toBe(true);
        expect(isTimePartiallyInvalid("08:90")).toBe(true);
        expect(isTimePartiallyInvalid("25:00")).toBe(true);
        expect(isTimePartiallyInvalid("08:2")).toBe(false);
        expect(isTimePartiallyInvalid("14:23")).toBe(false);
        expect(isTimePartiallyInvalid("")).toBe(false);
        expect(isTimePartiallyInvalid("abc")).toBe(true);
        expect(isTimePartiallyInvalid("ㄅ")).toBe(true);
    });

    it("parses and formats minute totals and computes end time or duration", () => {
        expect(parseTimeMin("08:23")).toBe(503);
        expect(parseTimeMin("8:23")).toBe(null);
        expect(parseTimeMin("24:00")).toBe(1440);
        expect(parseTimeMin("25:60")).toBe(null);

        expect(formatTimeMin(503)).toBe("08:23");
        expect(formatTimeMin(1470)).toBe("24:30");
        expect(formatTimeMin(-10)).toBe("");

        expect(calcEndTime("14:23", "90")).toBe("15:53");
        expect(calcEndTime("23:30", "60")).toBe("24:30");
        expect(calcEndTime("14:23", "")).toBe("");
        expect(calcEndTime("14:23", "-5")).toBe("");
        expect(calcEndTime("", "90")).toBe("");

        expect(calcDurationMin("14:23", "15:53")).toBe(90);
        expect(calcDurationMin("14:23", "14:23")).toBe(0);
        expect(calcDurationMin("15:00", "14:00")).toBe(null);
        expect(calcDurationMin("14:23", "")).toBe(null);
        expect(calcDurationMin("23:00", "25:30")).toBe(150);
    });

    it("accepts hours up to 29 when the field uses the 30-hour clock", () => {
        expect(typeChars("2530", 29)).toBe("25:30");
        expect(typeChars("2400", 29)).toBe("24:00");
        expect(typeChars("2959", 29)).toBe("29:59");
        expect(typeChars("253", 29)).toBe("02:53");
        expect(typeChars("250", 29)).toBe("02:50");
        expect(typeChars("300", 29)).toBe("03:00");
        expect(typeChars("2330", 29)).toBe("23:30");
        expect(typeChars("823", 29)).toBe("08:23");
        expect(formatTimeInput("25:3", "25:30", 29)).toBe("25:3");
        expect(formatTimeInput("25", "25:", 29)).toBe("25");
        expect(typeChars("2530")).toBe("02:53");

        expect(normalizeTime("2530", 29)).toEqual({ value: "25:30", valid: true });
        expect(normalizeTime("25", 29)).toEqual({ value: "25:00", valid: true });
        expect(normalizeTime("253", 29)).toEqual({ value: "02:53", valid: true });
        expect(normalizeTime("29:59", 29)).toEqual({ value: "29:59", valid: true });
        expect(normalizeTime("30:00", 29)).toEqual({ value: "30:00", valid: false });
        expect(isTimePartiallyInvalid("25:00", 29)).toBe(false);
        expect(isTimePartiallyInvalid("30:00", 29)).toBe(true);
    });

    it("moves an end time after midnight to the next day", () => {
        expect(rollPastMidnight("22:00", "01:00")).toBe("25:00");
        expect(rollPastMidnight("22:00", "00:00")).toBe("24:00");
        expect(rollPastMidnight("22:00", "05:59")).toBe("29:59");
        expect(rollPastMidnight("22:00", "06:00")).toBe("06:00");
        expect(rollPastMidnight("22:00", "23:00")).toBe("23:00");
        expect(rollPastMidnight("00:30", "01:00")).toBe("01:00");
        expect(rollPastMidnight("25:00", "02:00")).toBe("26:00");
        expect(rollPastMidnight("", "01:00")).toBe("01:00");
        expect(rollPastMidnight("22:00", "")).toBe("");
    });
});
