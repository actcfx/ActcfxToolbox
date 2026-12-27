import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { readDoc } from "../src/lib/ops";
import { convertWallTime, epochToZoned, formatDateRange, formatTime, formatTimestampDate, localDate, parseOpenHours, parseTime, zonedToEpoch } from "../src/lib/time";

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

    it("formats ISO, RFC 2822, plain date, and epoch timestamps as YYYY/MM/DD in the device time zone", () => {
        const tz = process.env.TZ;
        process.env.TZ = "Asia/Taipei";
        try {
            expect(formatTimestampDate("2027-02-20T00:00:00Z")).toBe("2027/02/20");
            // 台灣 3/1 07:30，UTC 還是 2/28
            expect(formatTimestampDate("2027-02-28T23:30:00Z")).toBe("2027/03/01");
            // 舊行程可能存到 ExchangeRate-API 的 RFC 2822 字串
            expect(formatTimestampDate("Sun, 27 Dec 2026 00:00:01 +0000")).toBe("2026/12/27");
            expect(formatTimestampDate("2027-03-01")).toBe("2027/03/01");
            expect(formatTimestampDate(Date.UTC(2027, 1, 28, 23, 30))).toBe("2027/03/01");
            expect(formatTimestampDate("not-a-date")).toBe("");
            expect(formatTimestampDate("")).toBe("");
            expect(formatTimestampDate(undefined)).toBe("");
        } finally {
            if (tz === undefined) delete process.env.TZ;
            else process.env.TZ = tz;
        }
    });

    it("uses the device local date for readDoc fallback start and end dates", () => {
        const tz = process.env.TZ;
        process.env.TZ = "Asia/Taipei";
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2027-02-28T23:30:00Z"));
        try {
            const doc = readDoc(new Y.Doc());
            expect(doc.trip.start).toBe("2027-03-01");
            expect(doc.trip.end).toBe("2027-03-01");
        } finally {
            vi.useRealTimers();
            if (tz === undefined) delete process.env.TZ;
            else process.env.TZ = tz;
        }
    });
});
