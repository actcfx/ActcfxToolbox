import { afterEach, describe, expect, it, vi } from "vitest";
import {
    expandGoogleMapsUrl,
    formatOpeningHours,
    mapPrimaryTypeToCategory,
    normalizeGooglePlace,
    parseGoogleMapsUrl,
    parseRoutesSteps,
    TRANSIT_ROUTE_FIELD_MASK,
    PLACES_SEARCH_FIELD_MASK,
    validateGoogleMapsUrl,
} from "../worker/maps";
import { getMapsConfig, isGoogleMapsUrl, resetMapsConfigCache } from "../src/lib/mapsApi";

describe("worker/maps Google Routes parsing", () => {
    it("requests transit steps in FieldMask and parses walk + shinkansen + subway + direct/transfer links", () => {
        expect(TRANSIT_ROUTE_FIELD_MASK).toContain("routes.legs.steps.transitDetails.stopDetails");
        expect(TRANSIT_ROUTE_FIELD_MASK).toContain("routes.legs.steps.transitDetails.transitLine.vehicle.type");

        // 2027-03-01 09:05 JST = 00:05 UTC
        const parsed = parseRoutesSteps(
            [
                { travelMode: "WALK", staticDuration: "240s" },
                {
                    travelMode: "TRANSIT",
                    staticDuration: "900s",
                    transitDetails: {
                        stopDetails: {
                            departureStop: { name: "東京" },
                            arrivalStop: { name: "上野" },
                            departureTime: "2027-03-01T00:05:00Z",
                            arrivalTime: "2027-03-01T00:20:00Z",
                        },
                        transitLine: { name: "東北新幹線", vehicle: { type: "HIGH_SPEED_TRAIN" } },
                        headsign: "盛岡",
                        stopCount: 1,
                    },
                },
                // 4 分鐘站內步行轉乘應收折進下一段大眾運輸的 link
                { travelMode: "WALK", staticDuration: "240s" },
                {
                    travelMode: "TRANSIT",
                    staticDuration: "300s",
                    transitDetails: {
                        stopDetails: {
                            departureStop: { name: "上野" },
                            arrivalStop: { name: "淺草" },
                            departureTime: "2027-03-01T00:25:00Z",
                            arrivalTime: "2027-03-01T00:30:00Z",
                        },
                        transitLine: { name: "東京メトロ銀座線", vehicle: { type: "SUBWAY" } },
                        headsign: "淺草",
                        stopCount: 3,
                    },
                },
                // 緊接直通運轉：同分鐘同站點且為 subway/train
                {
                    travelMode: "TRANSIT",
                    staticDuration: "420s",
                    transitDetails: {
                        stopDetails: {
                            departureStop: { name: "淺草" },
                            arrivalStop: { name: "押上" },
                            departureTime: "2027-03-01T00:30:00Z",
                            arrivalTime: "2027-03-01T00:37:00Z",
                        },
                        transitLine: { nameShort: "都營淺草線", vehicle: { type: "COMMUTER_TRAIN" } },
                    },
                },
                { travelMode: "WALK", staticDuration: "180s" },
            ],
            "Asia/Tokyo",
        );

        expect(parsed.depart).toBe("09:01");
        expect(parsed.arrive).toBe("09:40");
        expect(parsed.steps).toEqual([
            { mode: "walk", minutes: 4 },
            {
                mode: "shinkansen",
                minutes: 15,
                depart: "09:05",
                arrive: "09:20",
                line: "東北新幹線",
                from: "東京",
                to: "上野",
                note: "往 盛岡・1 站",
            },
            {
                mode: "subway",
                minutes: 5,
                depart: "09:25",
                arrive: "09:30",
                line: "東京メトロ銀座線",
                from: "上野",
                to: "淺草",
                note: "往 淺草・3 站",
                link: { kind: "transfer", station: "上野", minutes: 4 },
            },
            {
                mode: "train",
                minutes: 7,
                depart: "09:30",
                arrive: "09:37",
                line: "都營淺草線",
                from: "淺草",
                to: "押上",
                link: { kind: "direct", station: "淺草" },
            },
            { mode: "walk", minutes: 3 },
        ]);
    });
});

describe("worker/maps SSRF protection & URL parsing", () => {
    it("allows only HTTPS Google Maps domains without credentials or custom ports", () => {
        expect(validateGoogleMapsUrl("https://maps.app.goo.gl/abc123")).not.toBeNull();
        expect(validateGoogleMapsUrl("https://goo.gl/maps/abc123")).not.toBeNull();
        expect(validateGoogleMapsUrl("https://www.google.com/maps/place/Sensoji/@35.7148,139.7967,17z")).not.toBeNull();
        expect(validateGoogleMapsUrl("https://maps.google.co.jp/?q=35.68,139.76")).not.toBeNull();

        expect(validateGoogleMapsUrl("http://www.google.com/maps")).toBeNull();
        expect(validateGoogleMapsUrl("https://127.0.0.1/maps")).toBeNull();
        expect(validateGoogleMapsUrl("https://169.254.169.254/latest/meta-data/")).toBeNull();
        expect(validateGoogleMapsUrl("https://user:pass@www.google.com/maps")).toBeNull();
        expect(validateGoogleMapsUrl("https://www.google.com:8443/maps")).toBeNull();
        expect(validateGoogleMapsUrl("https://www.google.com/search?q=tokyo")).toBeNull();
        expect(validateGoogleMapsUrl("https://evil.example/maps")).toBeNull();
    });

    it("expands short Google Maps URLs safely and rejects external SSRF redirects", async () => {
        const safeFetch = vi.fn(async () =>
            new Response(null, {
                status: 302,
                headers: { location: "https://www.google.com/maps/place/%E6%98%8E%E6%B2%BB%E7%A5%9E%E5%AE%AE/@35.6764,139.6993,17z" },
            }),
        );
        const expanded = await expandGoogleMapsUrl("https://maps.app.goo.gl/test123", safeFetch as unknown as typeof fetch);
        expect(expanded?.hostname).toBe("www.google.com");

        const evilRedirectFetch = vi.fn(async () =>
            new Response(null, {
                status: 302,
                headers: { location: "http://169.254.169.254/latest/meta-data/" },
            }),
        );
        const blocked = await expandGoogleMapsUrl("https://maps.app.goo.gl/ssrfTest", evilRedirectFetch as unknown as typeof fetch);
        expect(blocked).toBeNull();
    });

    it("extracts placeId, pin coordinates, and query names from parsed URLs", () => {
        const u1 = new URL(
            "https://www.google.com/maps/place/%E6%B7%BA%E8%8D%89%E5%AF%BA/@35.714,139.796,17z/data=!3m1!4b1!4m6!3m5!1sChIJ8T1VN_COGGARnM3T-s5f8fQ!8m2!3d35.7147651!4d139.7966553",
        );
        expect(parseGoogleMapsUrl(u1)).toEqual({
            placeId: "ChIJ8T1VN_COGGARnM3T-s5f8fQ",
            query: "淺草寺",
            lat: 35.7147651,
            lng: 139.7966553,
        });

        const u2 = new URL("https://maps.google.com/?q=35.6895,139.6917&query_place_id=ChIJ51cu8IcbXWARiRtXIothAS4");
        expect(parseGoogleMapsUrl(u2)).toEqual({
            placeId: "ChIJ51cu8IcbXWARiRtXIothAS4",
            lat: 35.6895,
            lng: 139.6917,
        });
    });
});

describe("worker/maps Places normalization & client helper", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        resetMapsConfigCache();
    });

    it("keeps Text Search FieldMask within Pro Tier without Enterprise opening hours", () => {
        expect(PLACES_SEARCH_FIELD_MASK).not.toContain("OpeningHours");
        expect(PLACES_SEARCH_FIELD_MASK).toContain("places.primaryType");
    });

    it("normalizes Google Place candidates, categories, and uniform opening hours", () => {
        expect(mapPrimaryTypeToCategory("ramen_restaurant")).toBe("food");
        expect(mapPrimaryTypeToCategory("japanese_inn")).toBe("hotel");
        expect(mapPrimaryTypeToCategory("department_store")).toBe("shop");
        expect(mapPrimaryTypeToCategory("train_station")).toBe("transport");
        expect(mapPrimaryTypeToCategory("shinto_shrine")).toBe("sight");

        expect(
            formatOpeningHours([
                "星期一: 06:00 – 17:00",
                "星期二: 06:00 – 17:00",
                "星期三: 06:00 – 17:00",
            ]),
        ).toBe("06:00 – 17:00");

        expect(
            normalizeGooglePlace({
                id: "ChIJmeiji",
                displayName: { text: "明治神宮" },
                formattedAddress: "東京都澀谷區代代木神園町 1-1",
                location: { latitude: 35.6764, longitude: 139.6993 },
                primaryType: "shinto_shrine",
                googleMapsUri: "https://maps.google.com/?cid=123",
                regularOpeningHours: {
                    weekdayDescriptions: ["星期一: 06:00 – 16:30", "星期二: 06:00 – 16:30"],
                },
            }),
        ).toEqual({
            googlePlaceId: "ChIJmeiji",
            name: "明治神宮",
            address: "東京都澀谷區代代木神園町 1-1",
            lat: 35.6764,
            lng: 139.6993,
            category: "sight",
            openHours: "06:00 – 16:30",
            url: "https://maps.google.com/?cid=123",
        });
    });

    it("checks Google Maps URLs and handles offline /config gracefully", async () => {
        expect(isGoogleMapsUrl("https://maps.app.goo.gl/abc")).toBe(true);
        expect(isGoogleMapsUrl("淺草寺")).toBe(false);

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new Error("offline");
            }),
        );
        expect(await getMapsConfig()).toEqual({ routes: false, places: false });
    });
});
