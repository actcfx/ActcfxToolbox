import { describe, expect, it } from "vitest";
import { convertWallTime, epochToZoned, formatTime, parseOpenHours, parseTime, zonedToEpoch } from "../src/lib/time";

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
});
