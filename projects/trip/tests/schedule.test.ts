import { describe, expect, it } from "vitest";
import { earlyOptions, scheduleDay } from "../src/lib/schedule";
import { sampleTrip } from "../src/lib/sample";
import type { TripDoc } from "../src/lib/schema";
import { formatTime } from "../src/lib/time";

const day = (doc: TripDoc, date: string) => doc.days.find((d) => d.date === date)!;

describe("scheduleDay", () => {
    it("computes flexible times from the previous end plus travel", () => {
        const doc = sampleTrip();
        const s = scheduleDay(doc, day(doc, "2027-03-01"));
        const [arrive, checkin, sensoji, skytree] = s.slots;
        expect(formatTime(arrive.begin)).toBe("12:00");
        expect(formatTime(checkin.begin)).toBe("14:00");
        expect(formatTime(sensoji.arrive)).toBe("14:23");
        expect(formatTime(sensoji.end)).toBe("15:53");
        // skytree: 15 min travel, 30 min queue, 120 min visit
        expect(formatTime(skytree.arrive)).toBe("16:08");
        expect(formatTime(skytree.begin)).toBe("16:38");
        expect(formatTime(skytree.end)).toBe("18:38");
    });

    it("applies lead time: a 10:00 flight with 150 min lead and 60 min travel means leaving at 06:30", () => {
        const doc = sampleTrip();
        doc.days[3].items = [{ id: "f", place: "p_nrt", transit: { mode: "flight", show: "depart", from: "NRT" }, start: "10:00", duration: 0, travel: { mode: "transit", minutes: 60 } }];
        const s = scheduleDay(doc, day(doc, "2027-03-04"));
        expect(formatTime(s.slots[0].depart)).toBe("06:30");
        expect(formatTime(s.slots[0].arrive)).toBe("07:30");
        expect(s.slots[0].conflicts).toEqual([]);
    });

    it("moves a delayed departing flight and the time to leave", () => {
        const doc = sampleTrip();
        const f = { id: "f", place: "p_nrt", start: "10:00", duration: 0, travel: { mode: "transit" as const, minutes: 60 } };
        doc.days[3].items = [{ ...f, transit: { mode: "flight", show: "depart", from: "NRT" }, delay: 90 }];
        const [s] = scheduleDay(doc, day(doc, "2027-03-04")).slots;
        expect([s.depart, s.arrive, s.begin].map((x) => formatTime(x))).toEqual(["08:00", "09:00", "11:30"]);
        // 固定時間的一般行程沒有延誤，殘留的數字不影響時間
        doc.days[3].items = [{ ...f, delay: 90 }];
        expect(formatTime(scheduleDay(doc, day(doc, "2027-03-04")).slots[0].begin)).toBe("10:00");
    });

    it("does not move a passed end time to the next day", () => {
        const doc = sampleTrip();
        const times = (items: TripDoc["days"][number]["items"]) => {
            doc.days[3].items = items;
            return scheduleDay(doc, { ...day(doc, "2027-03-04"), startTime: "09:00" }).slots.map((s) => [s.begin, s.end]);
        };
        // 前一項延誤，或前一項比較長：結束時間已經過了，就當成一開始就結束
        expect(times([{ id: "a", title: "A", duration: 60, delay: 90 }, { id: "b", title: "B", end: "11:00" }, { id: "c", title: "C", duration: 60 }])).toEqual([[630, 690], [690, 690], [690, 750]]);
        expect(times([{ id: "a", title: "A", duration: 150 }, { id: "b", title: "B", end: "11:00" }, { id: "c", title: "C", duration: 60 }])).toEqual([[540, 690], [690, 690], [690, 750]]);
        // 自己延誤
        expect(times([{ id: "a", title: "A", end: "09:20", delay: 30 }])).toEqual([[570, 570]]);
        // 還沒過、過半夜（25:30）和固定時間的行程照舊
        expect(times([{ id: "a", title: "A", duration: 60 }, { id: "b", title: "B", end: "25:30" }])).toEqual([[540, 600], [600, 1530]]);
        expect(times([{ id: "a", title: "A", start: "23:00", end: "01:00" }])).toEqual([[1380, 1500]]);
        // 班機降落在隔天
        expect(times([{ id: "a", title: "A", transit: { mode: "flight", show: "depart", departTime: "23:00", arriveTime: "05:00" }, start: "23:00", end: "05:00" }])).toEqual([[1380, 1740]]);
    });

    it("flags a fixed item that cannot be reached in time", () => {
        const doc = sampleTrip();
        const d = day(doc, "2027-03-04");
        // checkout 07:00-07:15, but the flight needs departure at 11:00 - 150 - 90 = 07:00
        const s = scheduleDay(doc, d);
        const flight = s.slots[1];
        expect(flight.conflicts.map((c) => c.kind)).toContain("late");
        expect(formatTime(flight.depart)).toBe("07:00");
        expect(flight.gap).toBe(-15);
    });

    it("converts a cross-timezone arrival into the day's time zone", () => {
        const doc = sampleTrip();
        const flight = scheduleDay(doc, day(doc, "2027-03-04")).slots[1];
        expect(formatTime(flight.end)).toBe("15:30");
    });

    it("flags items outside opening hours and windows", () => {
        const doc = sampleTrip();
        doc.days[1].items = [
            { id: "a", place: "p_sensoji", start: "16:30" },
            { id: "b", place: "p_ueno", window: { latest: "17:00" }, travel: { mode: "walk", minutes: 20 } },
        ];
        const s = scheduleDay(doc, day(doc, "2027-03-02"));
        expect(s.slots[0].conflicts.map((c) => c.kind)).toContain("closed");
        expect(s.slots[1].conflicts.map((c) => c.kind)).toContain("window");
    });

    it("waits for opening time", () => {
        const doc = sampleTrip();
        doc.days[1].items = [{ id: "a", place: "p_skytree" }];
        doc.days[1].startTime = "08:00";
        const s = scheduleDay(doc, day(doc, "2027-03-02"));
        expect(formatTime(s.slots[0].begin)).toBe("10:30"); // opens 10:00, 30 min queue
    });

    it("starts the day from the hotel slept in the night before", () => {
        const doc = sampleTrip();
        expect(scheduleDay(doc, day(doc, "2027-03-02")).startPlace?.id).toBe("p_hotel_asakusa");
        expect(scheduleDay(doc, day(doc, "2027-03-04")).startPlace?.id).toBe("p_hotel_shinjuku");
    });

    it("skipped items take no time", () => {
        const doc = sampleTrip();
        day(doc, "2027-03-01").items[2].skipped = true;
        const s = scheduleDay(doc, day(doc, "2027-03-01"));
        expect(formatTime(s.slots[3].arrive)).toBe("14:30");
    });

    it("adds clear activity duration before advancing cursor to next item", () => {
        const doc = sampleTrip();
        doc.days[1].items = [
            { id: "a", title: "逛街", start: "10:00", duration: 30, clear: { name: "退稅", minutes: 15 } },
            { id: "b", title: "下一站", travel: { mode: "walk", minutes: 10 }, duration: 20 },
        ];
        const s = scheduleDay(doc, day(doc, "2027-03-02"));
        expect(formatTime(s.slots[0].end)).toBe("10:30");
        expect(formatTime(s.slots[1].depart)).toBe("10:45");
        expect(formatTime(s.slots[1].begin)).toBe("10:55");
    });
});

describe("earlyOptions", () => {
    it("lists only the extra stops that fit the time saved", () => {
        const doc = sampleTrip();
        const s = scheduleDay(doc, day(doc, "2027-03-01"));
        // 淺草寺 planned to end 15:53; finishing at 15:13 saves 40 min
        const r = earlyOptions(doc, s, 2, 15 * 60 + 13);
        expect(r.available).toBe(40);
        expect(r.options.map((o) => o.place.id).sort()).toEqual(["p_cafe", "p_kappabashi"]);
        const cafe = r.options.find((o) => o.place.id === "p_cafe")!;
        const kappa = r.options.find((o) => o.place.id === "p_kappabashi")!;
        expect(cafe.fits).toBe(true);
        expect(kappa.fits).toBe(false);
    });

    it("suggests nearby pool places when backups is empty", () => {
        const doc = sampleTrip();
        doc.days[0].items[3].backups = undefined;
        const s = scheduleDay(doc, day(doc, "2027-03-01"));
        const r = earlyOptions(doc, s, 3, 17 * 60);
        expect(r.options.every((o) => o.fromPool)).toBe(true);
        expect(r.options.some((o) => o.place.id === "p_ueno")).toBe(true);
    });
});
