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

    it("keeps alerts and events on the same day when an end time has passed", () => {
        const doc = sampleTrip();
        doc.days[1].items = [
            { id: "a", title: "AAA", duration: 60, delay: 90, start: undefined },
            { id: "b", title: "BBB", end: "09:30" },
            { id: "c", title: "CCC", duration: 60, travel: { mode: "walk", minutes: 10 } },
        ];
        const ends = [...toIcs(doc).replace(/\r\n /g, "").matchAll(/DTSTART:(\S+)\r\nDTEND:(\S+)\r\nSUMMARY:(AAA|BBB|CCC)/g)].map((m) => [m[1].slice(0, 8), m[2].slice(0, 8)]);
        expect(ends).toEqual([["20270302", "20270302"], ["20270302", "20270302"], ["20270302", "20270302"]]);
        const mine = computeAlerts(doc, tripTimeline(doc)).filter((a) => ["a", "b", "c"].includes(a.itemId));
        expect(mine.length).toBeGreaterThan(0);
        expect(mine.every((a) => a.at < tokyo("2027-03-02", "23:59"))).toBe(true);
    });

    it("uses the tips of the item, or those of the place when the item has none", () => {
        const custom = sampleTrip();
        custom.days[0].items[3].tips = [{ kind: "reminder", text: "記得帶快速通關 QR" }];
        const customAlerts = computeAlerts(custom, tripTimeline(custom));
        const startAlert = customAlerts.find((a) => a.kind === "start" && a.itemId === "i_skytree");
        expect(startAlert?.body).toBe("【提醒】記得帶快速通關 QR");
        // 沒有自己的注意事項時用地點的；在行程裡刪光了就不再出現
        const sensoji = custom.days[0].items[2];
        const text = custom.places.find((p) => p.id === sensoji.place)!.tips![0].text;
        const shown = () => [
            computeAlerts(custom, tripTimeline(custom)).filter((a) => a.kind === "start" && a.itemId === sensoji.id && a.body.includes(text)).length,
            toIcs(custom).replace(/\r\n /g, "").split(text).length - 1,
        ];
        expect(shown()).toEqual([1, 1]);
        sensoji.tips = [...custom.places.find((p) => p.id === sensoji.place)!.tips!];
        expect(shown()).toEqual([1, 1]);
        sensoji.tips = [];
        expect(shown()).toEqual([0, 0]);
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

    it("moves events by the delay", () => {
        const start = (doc: ReturnType<typeof sampleTrip>, name: string) => {
            const ev = toIcs(doc).replace(/\r\n /g, "").split("BEGIN:VEVENT").find((x) => x.includes(`SUMMARY:${name}`))!;
            return /DTSTART:(\S+)/.exec(ev)![1];
        };
        const doc = sampleTrip();
        const items = doc.days[0].items;
        items[0].transit = { mode: "flight", show: "arrive", number: "JX800", from: "TPE", to: "NRT", toTerminal: "T2", arriveDate: "2027-03-01", arriveTime: "12:00" };
        items[1].start = undefined;
        const name = "成田機場第 2 航廈";
        expect([start(doc, name), start(doc, "入住"), start(doc, "淺草寺")]).toEqual(["20270301T030000Z", "20270301T050000Z", "20270301T052300Z"]);
        items[0].delay = 40;
        expect([start(doc, name), start(doc, "入住"), start(doc, "淺草寺")]).toEqual(["20270301T034000Z", "20270301T054000Z", "20270301T060300Z"]);
        // 時間不固定的行程：從自己開始延後
        items[0].delay = undefined;
        items[2].delay = 20;
        expect([start(doc, "入住"), start(doc, "淺草寺"), start(doc, "東京晴空塔")]).toEqual(["20270301T050000Z", "20270301T054300Z", "20270301T075800Z"]);
    });

    it("writes the departure time of travel in the local time of that day", () => {
        const doc = sampleTrip();
        const out = () => toIcs(doc).replace(/\r\n /g, "");
        expect(out()).toContain("（14:15 出發）");
        expect(out()).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
        doc.days[0].timezone = "Asia/Taipei";
        // 時間照當天的時區寫，台北 14:15 是 06:15 UTC
        expect(out()).toContain("（14:15 出發）");
        expect(out()).toContain("DTSTART:20270301T062300Z");
        // 25:30 是隔天 01:30
        doc.days[0].items = [{ id: "late", title: "深夜電影", start: "25:30", duration: 60, travel: { mode: "walk", minutes: 10 } }];
        expect(out()).toContain("（01:20 出發）");
        expect(out()).toContain("DTSTART:20270301T173000Z");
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

    it("escapes commas, semicolons, and includes item tips and clear duration", () => {
        const doc = sampleTrip();
        doc.places[3].name = "A,B;C";
        doc.days[0].items[2].tips = [{ kind: "info", text: "現場買票即可" }];
        const out = toIcs(doc);
        const unfolded = out.replace(/\r\n /g, "");
        expect(unfolded).toContain("SUMMARY:A\\,B\\;C");
        expect(unfolded).toContain("現場買票即可");
        expect(unfolded).toContain("結束後行程：入關 1 小時");
    });
});
