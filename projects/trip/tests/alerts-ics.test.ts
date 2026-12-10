import { describe, expect, it } from "vitest";
import { computeAlerts, dueAlerts } from "../src/lib/alerts";
import { toIcs } from "../src/lib/ics";
import { sampleTrip } from "../src/lib/sample";
import { nowState, tripTimeline } from "../src/lib/timeline";
import { zonedToEpoch } from "../src/lib/time";

const tokyo = (date: string, hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return zonedToEpoch(date, h * 60 + m, "Asia/Tokyo");
};

describe("nowState", () => {
    it("finds the current and next item in the trip time zone", () => {
        const doc = sampleTrip();
        const tl = tripTimeline(doc);
        const s = nowState(doc, tl, tokyo("2027-03-01", "15:00"));
        expect(s.today).toBe("2027-03-01");
        expect(s.inTrip).toBe(true);
        expect(s.current?.item.id).toBe("i_sensoji");
        expect(s.next?.item.id).toBe("i_skytree");
    });

    it("detects travelling between items", () => {
        const doc = sampleTrip();
        const s = nowState(doc, tripTimeline(doc), tokyo("2027-03-01", "16:00"));
        expect(s.current).toBeUndefined();
        expect(s.moving).toBe(true);
        expect(s.next?.item.id).toBe("i_skytree");
    });

    it("is outside the trip before it starts", () => {
        const doc = sampleTrip();
        expect(nowState(doc, tripTimeline(doc), tokyo("2027-02-20", "10:00")).inTrip).toBe(false);
    });
});

describe("alerts", () => {
    const doc = sampleTrip();
    const alerts = computeAlerts(doc, tripTimeline(doc));
    const at = (date: string, t: string) => dueAlerts(alerts, tokyo(date, t), new Set()).map((a) => `${a.kind}:${a.itemId}`);

    it("warns 10 minutes before the current item ends", () => {
        expect(at("2027-03-01", "15:45")).toContain("ending:i_sensoji");
        expect(at("2027-03-01", "15:40")).not.toContain("ending:i_sensoji");
    });

    it("says when to leave for the next stop", () => {
        expect(at("2027-03-01", "15:50")).toContain("leave:i_skytree");
    });

    it("shows tips when an item starts and item reminders before it", () => {
        expect(at("2027-03-01", "14:15")).toContain("reminder:i_sensoji");
        expect(at("2027-03-01", "14:25")).toContain("start:i_sensoji");
    });

    it("reminds 30 minutes before checkout", () => {
        expect(at("2027-03-03", "10:35")).toContain("checkout:i_out1");
    });

    it("warns when a fixed item cannot be reached", () => {
        expect(at("2027-03-04", "07:05")).toContain("late:i_flight");
    });

    it("does not repeat dismissed alerts", () => {
        const now = tokyo("2027-03-01", "15:45");
        const due = dueAlerts(alerts, now, new Set());
        expect(dueAlerts(alerts, now, new Set(due.map((a) => a.id)))).toEqual([]);
    });
});

describe("ics", () => {
    const ics = toIcs(sampleTrip(), { tripId: "t1", now: Date.UTC(2027, 0, 1) });

    it("writes events in UTC", () => {
        // 淺草寺 14:23 Tokyo = 05:23 UTC
        expect(ics).toContain("DTSTART:20270301T052300Z");
        expect(ics).toContain("SUMMARY:淺草寺");
    });

    it("includes check-in/out and alarms", () => {
        expect(ics).toContain("SUMMARY:退房 淺草站前飯店");
        expect(ics).toContain("TRIGGER:-PT30M");
        expect(ics).toContain("BEGIN:VALARM");
    });

    it("uses CRLF and folds long lines to 75 bytes", () => {
        const lines = ics.split("\r\n");
        expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
        expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    });

    it("escapes commas and semicolons", () => {
        const doc = sampleTrip();
        doc.places[3].name = "A,B;C";
        expect(toIcs(doc)).toContain("SUMMARY:A\\,B\\;C");
    });
});
