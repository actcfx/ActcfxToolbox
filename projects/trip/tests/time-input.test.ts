import { describe, expect, it } from "vitest";
import {
    calcDurationMin,
    calcEndTime,
    formatTimeInput,
    formatTimeMin,
    isTimePartiallyInvalid,
    normalizeTime,
    parseTimeMin,
} from "@toolbox/shared/ui/timeInput";

function typeChars(keys: string): string {
    let v = "";
    for (const ch of keys) {
        v = formatTimeInput(v + ch, v);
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
    });

    it("parses and formats minute totals and computes end time or duration", () => {
        expect(parseTimeMin("08:23")).toBe(503);
        expect(parseTimeMin("8:23")).toBe(null);
        expect(parseTimeMin("24:00")).toBe(null);

        expect(formatTimeMin(503)).toBe("08:23");
        expect(formatTimeMin(1470)).toBe("00:30");
        expect(formatTimeMin(-10)).toBe("");

        expect(calcEndTime("14:23", "90")).toBe("15:53");
        expect(calcEndTime("23:30", "60")).toBe("00:30");
        expect(calcEndTime("14:23", "")).toBe("");
        expect(calcEndTime("14:23", "-5")).toBe("");
        expect(calcEndTime("", "90")).toBe("");

        expect(calcDurationMin("14:23", "15:53")).toBe(90);
        expect(calcDurationMin("14:23", "14:23")).toBe(0);
        expect(calcDurationMin("15:00", "14:00")).toBe(null);
        expect(calcDurationMin("14:23", "")).toBe(null);
    });
});
