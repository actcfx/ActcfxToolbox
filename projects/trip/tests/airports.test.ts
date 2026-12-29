import { describe, expect, it } from "vitest";
import {
    AIRPORTS,
    airportByCode,
    formatAirportName,
    formatTerminal,
    isValidIataInput,
    normalizeFlightNumber,
    normalizeIata,
    searchAirports,
} from "../src/lib/airports";
import {
    cleanTransit,
    shortMonthDay,
    TRANSIT_META,
    TRANSIT_MODE_ORDER,
    transitAirportCoords,
    transitCarText,
    transitCodeText,
    transitDisplayName,
    transitDurationMin,
    transitRouteParts,
    transitRouteText,
    transitSeatText,
    transitStopName,
    transitSummaryMeta,
} from "../src/lib/transit";
import { Item, jsonSchema, Transit } from "../src/lib/schema";
import { itemLabel } from "../src/lib/schedule";
import { toIcs } from "../src/lib/ics";
import { designSampleDoc } from "../src/design/docAdapter";
import { buildDayMapData } from "../src/design/mapData";

describe("airports dictionary and helpers", () => {
    it("contains ~130 unique airports with valid coordinates and IANA time zones", () => {
        expect(AIRPORTS.length).toBeGreaterThanOrEqual(120);
        const codes = new Set(AIRPORTS.map((a) => a.code));
        expect(codes.size).toBe(AIRPORTS.length);
        for (const a of AIRPORTS) {
            expect(a.code).toMatch(/^[A-Z]{3}$/);
            expect(Number.isFinite(a.lat)).toBe(true);
            expect(Number.isFinite(a.lng)).toBe(true);
            expect(a.tz).toBeTruthy();
            expect(() => new Intl.DateTimeFormat("en-US", { timeZone: a.tz }), `${a.code} tz=${a.tz}`).not.toThrow();
        }
        expect(airportByCode("tsa")?.name).toBe("松山機場");
        expect(airportByCode("MYJ")?.name).toBe("松山機場（愛媛）");
    });

    it("normalizes IATA codes, flight numbers, and terminal labels", () => {
        expect(normalizeIata(" tpe ")).toBe("TPE");
        expect(normalizeIata()).toBe("");
        expect(isValidIataInput("")).toBe(true);
        expect(isValidIataInput("tpe")).toBe(true);
        expect(isValidIataInput("NRT")).toBe(true);
        expect(isValidIataInput("12")).toBe(false);
        expect(isValidIataInput("TP1")).toBe(false);
        expect(isValidIataInput("羽田")).toBe(false);

        expect(normalizeFlightNumber(" jx 800 ")).toBe("JX800");
        expect(normalizeFlightNumber("br198")).toBe("BR198");

        expect(formatTerminal("T2")).toBe("第 2 航廈");
        expect(formatTerminal("t3")).toBe("第 3 航廈");
        expect(formatTerminal("2")).toBe("第 2 航廈");
        expect(formatTerminal("第 2 航廈")).toBe("第 2 航廈");
        expect(formatTerminal("第2航廈")).toBe("第 2 航廈");
        expect(formatTerminal("T2A")).toBe("第 2A 航廈");
        expect(formatTerminal("國際航廈")).toBe("國際航廈");
        expect(formatTerminal("")).toBe("");
    });

    it("ranks airport search by exact code, prefix, zh name/city, and English alias", () => {
        expect(searchAirports("nrt")[0]?.code).toBe("NRT");
        expect(searchAirports("h")[0]?.code.startsWith("H")).toBe(true);
        expect(searchAirports("羽田")[0]?.code).toBe("HND");
        expect(searchAirports("東京").map((a) => a.code)).toEqual(expect.arrayContaining(["NRT", "HND"]));
        expect(searchAirports("haneda")[0]?.code).toBe("HND");
        expect(searchAirports("松山").map((a) => a.code)).toEqual(expect.arrayContaining(["TSA", "MYJ"]));
        expect(searchAirports("   ")).toEqual([]);
    });
});

describe("transit helpers, metadata, schema, and cross-tz duration", () => {
    it("defines metadata for all 5 transit modes", () => {
        expect(TRANSIT_MODE_ORDER).toEqual(["flight", "shinkansen", "train", "ferry", "other"]);
        expect(TRANSIT_META.flight).toMatchObject({ label: "班機", hasRailFields: false, hasClear: true, usesIata: true });
        expect(TRANSIT_META.shinkansen).toMatchObject({ label: "新幹線", hasRailFields: true, hasClear: false, usesIata: false });
        expect(TRANSIT_META.train).toMatchObject({ label: "電車", hasRailFields: true, hasClear: false, usesIata: false });
        expect(TRANSIT_META.ferry).toMatchObject({ label: "船", hasRailFields: false, hasClear: true, usesIata: false });
        expect(TRANSIT_META.other).toMatchObject({ label: "其他", hasRailFields: false, hasClear: false, usesIata: false });
    });

    it("formats stop names, codes, cars, seats, display names, and route parts", () => {
        expect(formatAirportName("NRT", "T2")).toBe("成田機場第 2 航廈");
        expect(formatAirportName("XYZ", "T1")).toBe("XYZ 第 1 航廈");
        expect(transitStopName("shinkansen", "東京站", "14 號月台")).toBe("東京站 14 號月台");
        expect(transitStopName("ferry", "橫濱港", "大棧橋")).toBe("橫濱港 大棧橋");

        const flight = {
            mode: "flight" as const,
            show: "both" as const,
            number: "jx 800",
            seat: "12A",
            from: "tpe",
            fromTerminal: "T1",
            to: "nrt",
            toTerminal: "T2",
        };
        expect(transitCodeText(flight)).toBe("JX800");
        expect(transitSeatText(flight)).toBe("座位 12A");
        expect(transitDisplayName(flight, undefined, "arrive")).toBe("成田機場第 2 航廈");
        expect(transitDisplayName(flight, undefined, "depart")).toBe("桃園機場第 1 航廈");
        expect(transitDisplayName(flight)).toBe("桃園機場第 1 航廈 → 成田機場第 2 航廈");
        expect(transitRouteText(flight)).toBe("TPE → NRT");
        expect(transitRouteParts(flight)).toEqual({
            fromLabel: "桃園機場第 1 航廈 (TPE)",
            toLabel: "成田機場第 2 航廈 (NRT)",
        });
        expect(transitSummaryMeta(flight)).toEqual(["JX800", "TPE → NRT", "座位 12A"]);

        const rail = {
            mode: "shinkansen" as const,
            show: "both" as const,
            line: "東海道新幹線",
            trainType: "のぞみ",
            number: "25",
            car: "7",
            seat: "12E",
            from: "東京站",
            fromTerminal: "14 號月台",
            to: "京都站",
            toTerminal: "11 號月台",
        };
        expect(transitCarText("7")).toBe("7 號車");
        expect(transitCarText("G車")).toBe("G車");
        expect(transitCodeText(rail)).toBe("東海道新幹線 のぞみ 25");
        expect(transitSeatText(rail)).toBe("7 號車 12E");
        expect(transitDisplayName(rail)).toBe("東京站 14 號月台 → 京都站 11 號月台");
        expect(transitRouteText(rail)).toBe("東京站 → 京都站");
        expect(transitSummaryMeta(rail)).toEqual(["東海道新幹線 のぞみ 25", "東京站 → 京都站", "7 號車 12E"]);
        expect(shortMonthDay("2027-03-05")).toBe("3/5");
    });

    it("computes cross-timezone, cross-day, 30h lateTime, and negative durations", () => {
        expect(
            transitDurationMin(
                {
                    mode: "flight",
                    show: "both",
                    from: "TPE",
                    to: "NRT",
                    departDate: "2027-03-01",
                    departTime: "23:30",
                    arriveDate: "2027-03-02",
                    arriveTime: "03:45",
                },
                "2027-03-01",
                "Asia/Tokyo",
            ),
        ).toBe(195);

        expect(
            transitDurationMin(
                {
                    mode: "shinkansen",
                    show: "both",
                    from: "東京站",
                    to: "京都站",
                    departDate: "2027-03-02",
                    departTime: "09:00",
                    arriveDate: "2027-03-02",
                    arriveTime: "11:15",
                },
                "2027-03-02",
                "Asia/Tokyo",
            ),
        ).toBe(135);

        // 30h lateTime
        expect(
            transitDurationMin(
                {
                    mode: "other",
                    show: "both",
                    departDate: "2027-03-02",
                    departTime: "23:30",
                    arriveDate: "2027-03-02",
                    arriveTime: "25:00",
                },
                "2027-03-02",
                "Asia/Tokyo",
            ),
        ).toBe(90);

        // arrival before departure returns negative minutes
        expect(
            transitDurationMin(
                {
                    mode: "train",
                    show: "both",
                    departDate: "2027-03-02",
                    departTime: "12:00",
                    arriveDate: "2027-03-02",
                    arriveTime: "10:00",
                },
                "2027-03-02",
                "Asia/Tokyo",
            ),
        ).toBe(-120);
    });

    it("cleans transit per mode, returns airport coords, validates Transit schema, and generates JSON Schema", () => {
        expect(
            cleanTransit({
                mode: "flight",
                show: "arrive",
                line: "不該保留",
                trainType: "不該保留",
                car: "7",
                number: " jx 800 ",
                seat: " 12A ",
                from: "tpe",
                fromTerminal: " T1 ",
                to: "nrt",
                toTerminal: " T2 ",
            }),
        ).toEqual({
            mode: "flight",
            show: "arrive",
            number: "JX800",
            seat: "12A",
            from: "TPE",
            fromTerminal: "T1",
            to: "NRT",
            toTerminal: "T2",
        });

        expect(cleanTransit({ mode: "flight", show: "arrive", from: "12", to: "n" })).toEqual({
            mode: "flight",
            show: "arrive",
        });

        expect(
            cleanTransit({
                mode: "shinkansen",
                show: "both",
                line: " 東海道新幹線 ",
                trainType: " のぞみ ",
                number: " 25 ",
                car: " 7 ",
                seat: " 12E ",
                from: "東京站",
                to: "京都站",
            }),
        ).toMatchObject({
            mode: "shinkansen",
            show: "both",
            line: "東海道新幹線",
            trainType: "のぞみ",
            number: "25",
            car: "7",
            seat: "12E",
            from: "東京站",
            to: "京都站",
        });

        expect(transitAirportCoords({ mode: "flight", show: "arrive", from: "TPE", to: "HND", toTerminal: "T3" })).toMatchObject({
            name: "羽田機場第 3 航廈",
            lat: 35.5494,
            lng: 139.7798,
        });
        expect(transitAirportCoords({ mode: "shinkansen", show: "arrive", to: "京都站" })).toBeUndefined();

        expect(Transit.safeParse({ mode: "flight", show: "both", from: "TPE", to: "NRT" }).success).toBe(true);
        expect(Transit.safeParse({ mode: "flight", show: "arrive", from: "tpe" }).success).toBe(false);
        expect(Transit.safeParse({ mode: "train", show: "both", from: "新宿站", to: "箱根湯本站" }).success).toBe(true);
        expect(Item.safeParse({ id: "tr1", transit: { mode: "ferry", show: "depart", from: "橫濱港", seat: "A1" } }).success).toBe(true);

        // Ensure Zod v4 toJSONSchema works with Transit.superRefine
        const schema = jsonSchema() as Record<string, unknown>;
        expect(schema).toBeTruthy();
        const serialized = JSON.stringify(schema);
        expect(serialized).toContain("transit");
        expect(serialized).not.toContain('"flightInfo"');
    });

    it("integrates with schedule itemLabel, ICS export, and mapData fallback coords", () => {
        const doc = designSampleDoc();
        doc.days[0].items.push({
            id: "fl_hnd",
            transit: { mode: "flight", show: "arrive", number: "JL098", from: "TSA", fromTerminal: "T1", to: "HND", toTerminal: "T3" },
            start: "13:30",
            duration: 0,
            leadTime: 0,
        });
        expect(itemLabel(doc.days[0].items.at(-1)!)).toBe("羽田機場第 3 航廈");

        const ics = toIcs(doc, { now: Date.UTC(2027, 0, 1) });
        expect(ics).toContain("班機：JX800・TPE → NRT");
        expect(ics).toContain("班機：JL098・TSA → HND");
        expect(ics).toContain("LOCATION:羽田機場第 3 航廈");
        expect(ics).toContain("GEO:35.5494;139.7798");

        const map = buildDayMapData(doc, 0);
        const stop = map.stops.find((s) => s.id === "fl_hnd");
        expect(stop).toMatchObject({ name: "羽田機場第 3 航廈", lat: 35.5494, lng: 139.7798 });
    });
});
