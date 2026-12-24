import { describe, expect, it } from "vitest";
import { convertWallTime, epochToZoned, formatDateRange, formatTime, localDate, parseOpenHours, parseTime, zonedToEpoch } from "../src/lib/time";

describe("time", () => {
    it("parses and formats HH:MM", () => {
        expect(parseTime("09:30")).toBe(570);
        expect(formatTime(570)).toBe("09:30");
        expect(formatTime(1440 + 30)).toBe("00:30+1");
    });

    it("converts Tokyo wall time to epoch regardless of device time zone", () => {
        // 2027-03-01 09:00 in Tokyo = 00:00 UTC
        expect(new Date(zonedToEpoch("2027-03-01", 540, "Asia/Tokyo")).toISOString()).toBe("2027-03-01T00:00:00.000Z");
        expect(epochToZoned(Date.UTC(2027, 2, 1, 0, 0), "Asia/Taipei")).toEqual({ date: "2027-03-01", minutes: 480 });
    });

    it("handles daylight saving time", () => {
        // 2027-03-14 is the DST start in New York; 12:00 EDT = 16:00 UTC
        expect(new Date(zonedToEpoch("2027-03-14", 720, "America/New_York")).toISOString()).toBe("2027-03-14T16:00:00.000Z");
    });

    it("converts a flight arrival from Taipei time to Tokyo time", () => {
        // 14:30 in Taipei = 15:30 in Tokyo
        expect(convertWallTime("2027-03-04", 14 * 60 + 30, "Asia/Taipei", "Asia/Tokyo")).toBe(15 * 60 + 30);
    });

    it("parses opening hours including overnight", () => {
        expect(parseOpenHours("10:00-06:00")).toEqual([[600, 1440 + 360]]);
        expect(parseOpenHours("11:00-14:00, 17:00-22:00")).toEqual([[660, 840], [1020, 1320]]);
    });

    it("uses the device date, not the UTC date, for today", () => {
        const tz = process.env.TZ;
        process.env.TZ = "Asia/Taipei";
        try {
            // 台灣 3/1 07:30，UTC 還是 2/28
            const now = new Date("2027-02-28T23:30:00Z");
            expect(localDate(0, now)).toBe("2027-03-01");
            expect(localDate(3, now)).toBe("2027-03-04");
            expect(localDate(31, now)).toBe("2027-04-01");
        } finally {
            if (tz === undefined) delete process.env.TZ;
            else process.env.TZ = tz;
        }
    });

    it("writes the year on both sides only when the range crosses years", () => {
        expect(formatDateRange("2027-03-01", "2027-03-05")).toBe("2027/03/01 – 03/05");
        expect(formatDateRange("2027-12-30", "2028-01-02")).toBe("2027/12/30 – 2028/01/02");
        expect(formatDateRange("2027-03-01", "2027-03-01")).toBe("2027/03/01");
        expect(formatDateRange("2027-03-01", undefined)).toBe("2027/03/01");
        expect(formatDateRange(undefined, undefined)).toBe("");
    });
});
