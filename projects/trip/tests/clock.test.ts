import { beforeEach, describe, expect, it } from "vitest";
import { lateTime, nextDayParts } from "../src/design/clock";
import { clock, clockText, fieldTime, toggleClock } from "../src/design/clock.svelte";
import { docToDesignView } from "../src/design/docAdapter";
import { buildDay, statsOf } from "../src/design/timeline";
import { buildTravelDetail, rollStepTimes, travelToDraft } from "../src/design/travelPatch";
import { TripDoc } from "../src/lib/schema";
import { toIcs } from "../src/lib/ics";
import { sampleTrip } from "../src/lib/sample";
import { parseYaml, toYaml } from "../src/lib/yaml";

describe("時間顯示", () => {
    beforeEach(() => {
        if (clock.hours === 24) toggleClock();
    });

    it("30 小時制到 29:59，之後寫成隔天", () => {
        expect(nextDayParts("23:59", 30)).toEqual({ text: "23:59", day: "" });
        expect(nextDayParts("24:00", 30)).toEqual({ text: "24:00", day: "" });
        expect(nextDayParts("29:59", 30)).toEqual({ text: "29:59", day: "" });
        expect(nextDayParts("31:00", 30)).toEqual({ text: "07:00", day: "隔天" });
        expect(nextDayParts("49:15", 30)).toEqual({ text: "01:15", day: "2 天後" });
        expect(nextDayParts("", 30)).toEqual({ text: "", day: "" });
    });

    it("24 小時制從 24:00 開始寫成隔天", () => {
        expect(nextDayParts("23:59", 24)).toEqual({ text: "23:59", day: "" });
        expect(nextDayParts("24:00", 24)).toEqual({ text: "00:00", day: "隔天" });
        expect(nextDayParts("25:30", 24)).toEqual({ text: "01:30", day: "隔天" });
    });

    it("切換後，整段文字裡的時間一起改", () => {
        expect(clockText("23:00–25:00")).toBe("23:00–25:00");
        expect(clockText("22:00–31:00")).toBe("22:00–07:00 隔天");
        toggleClock();
        expect(clockText("23:00–25:00")).toBe("23:00–01:00 隔天");
        expect(clockText("25:00 出發")).toBe("01:00 隔天 出發");
        expect(fieldTime("25:00")).toBe("25:00");
    });

    it("地圖 API 的時間換成這一天的時間", () => {
        expect(lateTime("00:10", 23 * 60 + 50)).toBe("24:10");
        expect(lateTime("01:05", 25 * 60)).toBe("25:05");
        expect(lateTime("09:10", 9 * 60)).toBe("09:10");
        expect(lateTime("08:55", 9 * 60)).toBe("08:55");
        expect(lateTime(undefined, 540)).toBe(undefined);
    });
});

describe("跨過半夜的行程", () => {
    const late = () => {
        const doc = sampleTrip();
        const day = doc.days[1];
        day.items = [
            { ...day.items[0], id: "a", type: "place", start: "22:00", end: undefined, duration: 180, booked: false } as never,
            { ...day.items[0], id: "b", type: "place", start: "25:30", end: undefined, duration: 60, booked: false } as never,
        ];
        return TripDoc.parse(doc);
    };

    it("儲存 25:30，匯出再匯入後不變", () => {
        const back = parseYaml(toYaml(late()));
        expect(back.ok && back.doc.days[1].items[1].start).toBe("25:30");
    });

    it("行程表和摘要都從開始那一天往上加", () => {
        const view = docToDesignView(late());
        const day = view.days[1];
        const rows = buildDay(day, () => () => {}, { late: {}, toggleLate: () => {} } as never).rows;
        const row = (id: string) => rows.find((r) => r.id === id && r.kind === "plain")!;
        expect([row("a").time, row("a").end]).toEqual(["22:00", "25:00"]);
        expect([row("b").time, row("b").end]).toEqual(["25:30", "26:30"]);
        const home = (hours: 24 | 30) => {
            if (clock.hours !== hours) toggleClock();
            return statsOf(day, {}, clockText).find((s) => s.label === "回飯店")!.text;
        };
        expect(home(30)).toMatch(/^2[6-9]:\d\d$/);
        expect(home(24)).toMatch(/^0[2-5]:\d\d 隔天$/);
    });

    it("行事曆用真正的日期", () => {
        const doc = late();
        // 25:30（日本時間）是隔天 01:30，也就是 UTC 當天的 16:30
        const day = doc.days[1].date.replaceAll("-", "");
        expect(toIcs(doc)).toContain(`DTSTART:${day}T163000Z`);
    });
});

describe("跨過半夜的交通", () => {
    it("一段接著一段換成隔天", () => {
        const steps = rollStepTimes([
            { depart: "23:20", arrive: "23:50" },
            { depart: "00:10", arrive: "00:40", nextTrains: [{ depart: "00:30", arrive: "01:00" }] },
        ]);
        expect(steps[1]).toEqual({ depart: "24:10", arrive: "24:40", nextTrains: [{ depart: "24:30", arrive: "25:00" }] });
        expect(rollStepTimes([{ depart: "09:00", arrive: "09:30" }])[0]).toEqual({ depart: "09:00", arrive: "09:30" });
    });

    it("夜車抵達的時間超過 29:59", () => {
        const draft = travelToDraft("A", "B", { mode: "大眾運輸", minutes: 540, depart: "22:00" }, true, "", { depart: "22:00" });
        expect(clockText(buildTravelDetail(draft).timeSpan)).toBe("22:00–07:00 隔天");
    });
});
