import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("partyserver", () => ({
    getServerByName: vi.fn(async () => ({
        fetch: vi.fn(async () => Response.json({ role: "edit" })),
    })),
}));
vi.mock("../worker/room", () => ({
    TripRoom: class {},
    sha256: vi.fn(async () => "hash"),
}));

import { handleTrip } from "../worker/index";
import {
    expandGoogleMapsUrl,
    formatJstLocalTime,
    formatOpeningHours,
    inferLocalLanguageFromCoords,
    isInJapan,
    localLanguageForRegion,
    mapPrimaryTypeToCategory,
    normalizeGooglePlace,
    parseGoogleMapsUrl,
    parseNavitimeRoute,
    parseRoutesSteps,
    PLACE_DETAIL_FIELD_MASK,
    PLACE_LOCAL_NAME_FIELD_MASK,
    PLACE_TEXT_DETAIL_FIELD_MASK,
    PLACES_SEARCH_FIELD_MASK,
    TRANSIT_ROUTE_FIELD_MASK,
    validateGoogleMapsUrl,
} from "../worker/maps";
import {
    buildGoogleMapsDirectionsUrl,
    fetchRouteApiWithStatus,
    getMapsConfig,
    isGoogleMapsUrl,
    resetMapsConfigCache,
    searchPlacesWithStatus,
} from "../src/lib/mapsApi";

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
        expect(await getMapsConfig()).toEqual({ routes: false, places: false, offline: true });

        // 恢復網路後會再查詢一次
        vi.stubGlobal("fetch", vi.fn(async () => Response.json({ routes: true, places: true })));
        expect(await getMapsConfig()).toEqual({ routes: true, places: true });
    });

    it("accepts address-only waypoints in /trip/api/route and rejects empty or 1-char addresses", async () => {
        const fakeCache = {
            match: vi.fn(async () => undefined),
            put: vi.fn(async () => undefined),
        };
        vi.stubGlobal("caches", { default: fakeCache });

        const sentBodies: unknown[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (_url: string, init?: RequestInit) => {
                if (init?.body) sentBodies.push(JSON.parse(String(init.body)));
                return Response.json({
                    routes: [{ duration: "1320s", distanceMeters: 5200 }],
                });
            }),
        );

        const env = { GOOGLE_MAPS_SERVER_KEY: "test-server-key", TripRoom: {} } as unknown as Env;
        const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
        const makeReq = (body: unknown) =>
            new Request("https://example.com/trip/api/route", {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-trip-key": "abcdefghij12.editsecret1234567890",
                },
                body: JSON.stringify(body),
            });

        const okRes = await handleTrip(
            makeReq({
                origin: { lat: 35.7148, lng: 139.7967 },
                destination: { address: "  東京都澀谷區猿樂町 17-5  " },
                mode: "drive",
            }),
            env,
            ctx,
        );
        expect(okRes.status).toBe(200);
        expect(await okRes.json()).toEqual({ minutes: 22, distance: 5200, source: "google" });
        expect(sentBodies[0]).toMatchObject({
            origin: { location: { latLng: { latitude: 35.7148, longitude: 139.7967 } } },
            destination: { address: "東京都澀谷區猿樂町 17-5" },
            travelMode: "DRIVE",
        });

        const badEmpty = await handleTrip(
            makeReq({
                origin: { address: "   " },
                destination: { lat: 35.7, lng: 139.7 },
                mode: "walk",
            }),
            env,
            ctx,
        );
        expect(badEmpty.status).toBe(400);

        const badShort = await handleTrip(
            makeReq({
                origin: { address: "A" },
                destination: { lat: 35.7, lng: 139.7 },
                mode: "walk",
            }),
            env,
            ctx,
        );
        expect(badShort.status).toBe(400);
    });
});

describe("worker/maps NAVITIME Japan transit fallback & directions helpers", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        resetMapsConfigCache();
    });

    it("detects Japan bounding box and formats JST local timestamps", () => {
        expect(isInJapan(35.6812, 139.7671)).toBe(true);
        expect(isInJapan(26.2124, 127.6809)).toBe(true);
        expect(isInJapan(25.0478, 121.517)).toBe(false);
        expect(isInJapan(Number.NaN, 139.76)).toBe(false);

        // 2027-03-01 00:05:30 UTC = 2027-03-01 09:05:30 JST
        expect(formatJstLocalTime(Date.parse("2027-03-01T00:05:30Z"))).toBe("2027-03-01T09:05:30");
    });

    it("parses multi-leg NAVITIME route_transit without timetable depart/arrive", () => {
        const parsed = parseNavitimeRoute({
            items: [
                {
                    summary: {
                        move: { time: 40, distance: 18500 },
                    },
                    sections: [
                        { type: "point", name: "start" },
                        { type: "move", move: "walk", time: 4 },
                        { type: "point", name: "東京" },
                        {
                            type: "move",
                            move: "superexpress_train",
                            line_name: "東海道新幹線",
                            from_time: "2027-03-01T09:04:00+09:00",
                            to_time: "2027-03-01T09:11:00+09:00",
                            time: 7,
                            transport: {
                                destination: { name: "新大阪" },
                                fare: { unit_0: 870 },
                            },
                        },
                        { type: "point", name: "品川" },
                        { type: "move", move: "walk", time: 3 },
                        { type: "point", name: "品川" },
                        {
                            type: "move",
                            move: "rapid_train",
                            line_name: "ＪＲ山手線",
                            from_time: "2027-03-01T09:14:00+09:00",
                            to_time: "2027-03-01T09:20:00+09:00",
                            time: 6,
                        },
                        { type: "point", name: "渋谷" },
                        {
                            type: "move",
                            move: "subway",
                            line_name: "東京メトロ銀座線",
                            from_time: "2027-03-01T09:20:00+09:00",
                            to_time: "2027-03-01T09:25:00+09:00",
                            time: 5,
                            transport: {
                                fare: { ticket: 180 },
                            },
                        },
                        { type: "point", name: "表参道" },
                        { type: "move", move: "walk", time: 2 },
                        { type: "point", name: "goal" },
                    ],
                },
            ],
        });

        expect(parsed).toEqual({
            minutes: 27,
            distance: 18500,
            source: "navitime",
            steps: [
                { mode: "walk", minutes: 4 },
                {
                    mode: "shinkansen",
                    minutes: 7,
                    line: "東海道新幹線",
                    from: "東京",
                    to: "品川",
                    note: "往 新大阪・約 JPY ¥870.00",
                },
                {
                    mode: "train",
                    minutes: 6,
                    line: "ＪＲ山手線",
                    trainType: "快速",
                    from: "品川",
                    to: "渋谷",
                    link: { kind: "transfer", station: "品川", minutes: 3 },
                },
                {
                    mode: "subway",
                    minutes: 5,
                    line: "東京メトロ銀座線",
                    from: "渋谷",
                    to: "表参道",
                    note: "約 JPY ¥180.00",
                    link: { kind: "direct", station: "渋谷" },
                },
                { mode: "walk", minutes: 2 },
            ],
        });
        expect(parsed?.depart).toBeUndefined();
        expect(parsed?.arrive).toBeUndefined();
        expect(parsed?.steps?.every((s) => s.depart === undefined && s.arrive === undefined)).toBe(true);
    });

    it("falls back to NAVITIME for Japan transit, resolves placeId coords, skips outside Japan, and reports jpTransit", async () => {
        const fakeCache = {
            match: vi.fn(async () => undefined),
            put: vi.fn(async () => undefined),
        };
        vi.stubGlobal("caches", { default: fakeCache });

        const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
        const envBoth = {
            GOOGLE_MAPS_SERVER_KEY: "test-gkey",
            NAVITIME_RAPIDAPI_KEY: "test-navkey",
            TripRoom: {},
        } as unknown as Env;
        const envGoogleOnly = {
            GOOGLE_MAPS_SERVER_KEY: "test-gkey",
            TripRoom: {},
        } as unknown as Env;

        const cfgRes = await handleTrip(new Request("https://example.com/trip/api/config"), envBoth, ctx);
        expect(await cfgRes.json()).toEqual({ routes: true, places: true, jpTransit: true });

        const navHeaders: Record<string, string>[] = [];
        const fetchedUrls: string[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL, init?: RequestInit) => {
                const url = String(input);
                fetchedUrls.push(url);
                if (url.includes("routes.googleapis.com")) {
                    return Response.json({});
                }
                if (url.includes("places.googleapis.com/v1/places/ChIJorigin")) {
                    return Response.json({ location: { latitude: 35.7148, longitude: 139.7967 } });
                }
                if (url.includes("places.googleapis.com/v1/places/ChIJdest")) {
                    return Response.json({ location: { latitude: 35.7101, longitude: 139.8107 } });
                }
                if (url.includes("navitime-route-totalnavi.p.rapidapi.com")) {
                    navHeaders.push((init?.headers ?? {}) as Record<string, string>);
                    return Response.json({
                        items: [
                            {
                                summary: { move: { time: 14, distance: 1900 } },
                                sections: [
                                    { type: "point", name: "浅草" },
                                    {
                                        type: "move",
                                        move: "subway",
                                        line_name: "都営浅草線",
                                        time: 5,
                                    },
                                    { type: "point", name: "押上" },
                                ],
                            },
                        ],
                    });
                }
                return Response.json({}, { status: 404 });
            }),
        );

        const makeReq = (body: unknown) =>
            new Request("https://example.com/trip/api/route", {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-trip-key": "abcdefghij12.editsecret1234567890",
                },
                body: JSON.stringify(body),
            });

        // 1. 日本 placeId-only 請求：Google 回空 → 轉查 Places 取座標 → 呼叫 NAVITIME
        const jpRes = await handleTrip(
            makeReq({
                origin: { placeId: "ChIJorigin" },
                destination: { placeId: "ChIJdest" },
                mode: "transit",
                departure: Date.parse("2027-03-01T00:00:00Z"),
            }),
            envBoth,
            ctx,
        );
        expect(jpRes.status).toBe(200);
        expect(await jpRes.json()).toEqual({
            minutes: 5,
            distance: 1900,
            source: "navitime",
            steps: [{ mode: "subway", minutes: 5, line: "都営浅草線", from: "浅草", to: "押上" }],
        });
        expect(navHeaders[0]).toMatchObject({
            "X-RapidAPI-Key": "test-navkey",
            "X-RapidAPI-Host": "navitime-route-totalnavi.p.rapidapi.com",
        });

        // 2. 沒有 NAVITIME_RAPIDAPI_KEY 時：日本大眾運輸回 404 code jp_transit_unconfigured，其他回 code no_route
        const noKeyRes = await handleTrip(
            makeReq({
                origin: { lat: 35.7148, lng: 139.7967 },
                destination: { lat: 35.7101, lng: 139.8107 },
                mode: "transit",
            }),
            envGoogleOnly,
            ctx,
        );
        expect(noKeyRes.status).toBe(404);
        expect(await noKeyRes.json()).toEqual({ error: "no route", code: "jp_transit_unconfigured" });

        const noRouteOther = await handleTrip(
            makeReq({
                origin: { lat: 25.0478, lng: 121.517 },
                destination: { lat: 25.0339, lng: 121.5645 },
                mode: "transit",
            }),
            envGoogleOnly,
            ctx,
        );
        expect(noRouteOther.status).toBe(404);
        expect(await noRouteOther.json()).toEqual({ error: "no route", code: "no_route" });

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "no route", code: "jp_transit_unconfigured" }, { status: 404 })),
        );
        expect(
            await fetchRouteApiWithStatus("abcdefghij12.editsecret1234567890", {
                origin: { lat: 35.7148, lng: 139.7967 },
                destination: { lat: 35.7101, lng: 139.8107 },
                mode: "transit",
            }),
        ).toEqual({
            ok: false,
            status: 404,
            code: "jp_transit_unconfigured",
            error: "no route",
        });

        // 3. 非日本路線（台灣）Google 有結果 → 直接回 source: "google"，不呼叫 NAVITIME
        const navCallsBeforeTw = navHeaders.length;
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL) => {
                const url = String(input);
                if (url.includes("routes.googleapis.com")) {
                    return Response.json({ routes: [{ duration: "900s", distanceMeters: 3000 }] });
                }
                throw new Error("should not call " + url);
            }),
        );
        const twRes = await handleTrip(
            makeReq({
                origin: { lat: 25.0478, lng: 121.517 },
                destination: { lat: 25.0339, lng: 121.5645 },
                mode: "transit",
            }),
            envBoth,
            ctx,
        );
        expect(twRes.status).toBe(200);
        expect(await twRes.json()).toEqual({ minutes: 15, distance: 3000, source: "google" });
        expect(navHeaders.length).toBe(navCallsBeforeTw);
    });

    it("builds Google Maps directions URLs and returns place search status", async () => {
        expect(
            buildGoogleMapsDirectionsUrl(
                { name: "淺草寺", placeId: "ChIJorigin" },
                { lat: 35.7101, lng: 139.8107 },
                "大眾運輸",
            ),
        ).toBe(
            "https://www.google.com/maps/dir/?api=1&origin=%E6%B7%BA%E8%8D%89%E5%AF%BA&origin_place_id=ChIJorigin&destination=35.7101%2C139.8107&travelmode=transit",
        );
        expect(buildGoogleMapsDirectionsUrl({ name: "A" }, { name: "B" }, "飛機")).toBe("");
        expect(buildGoogleMapsDirectionsUrl({ name: "A" }, undefined, "步行")).toBe("");

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ places: [{ googlePlaceId: "p1", name: "淺草寺" }] })),
        );
        expect(await searchPlacesWithStatus("k.secret", "淺草")).toEqual({
            status: "ok",
            places: [{ googlePlaceId: "p1", name: "淺草寺" }],
        });

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ places: [] })),
        );
        expect(await searchPlacesWithStatus("k.secret", "找不到")).toEqual({
            status: "ok",
            places: [],
        });

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "boom" }, { status: 502 })),
        );
        expect(await searchPlacesWithStatus("k.secret", "錯誤")).toEqual({
            status: "error",
            places: [],
            message: "搜尋失敗，請稍後再試或直接手動輸入",
        });
    });
});

describe("worker/maps local native place name & address resolution", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        resetMapsConfigCache();
    });

    it("maps region codes and coordinates to local languages", () => {
        expect(localLanguageForRegion("JP")).toBe("ja");
        expect(localLanguageForRegion("fr")).toBe("fr");
        expect(localLanguageForRegion("KR")).toBe("ko");
        expect(localLanguageForRegion("US")).toBe("en");
        expect(localLanguageForRegion("TW")).toBe("zh-TW");
        expect(localLanguageForRegion("ZZ")).toBeUndefined();
        expect(localLanguageForRegion("")).toBeUndefined();

        expect(inferLocalLanguageFromCoords(35.7148, 139.7967)).toBe("ja"); // 東京
        expect(inferLocalLanguageFromCoords(33.5902, 130.4017)).toBe("ja"); // 福岡
        expect(inferLocalLanguageFromCoords(26.2124, 127.6809)).toBe("ja"); // 那霸
        expect(inferLocalLanguageFromCoords(25.0478, 121.517)).toBe("zh-TW"); // 台北
        expect(inferLocalLanguageFromCoords(37.5665, 126.978)).toBe("ko"); // 首爾
        expect(inferLocalLanguageFromCoords(35.1796, 129.0756)).toBe("ko"); // 釜山
        expect(inferLocalLanguageFromCoords(48.8566, 2.3522)).toBeUndefined(); // 巴黎
        expect(inferLocalLanguageFromCoords(51.5074, -0.1278)).toBeUndefined(); // 倫敦

        expect(PLACES_SEARCH_FIELD_MASK).toContain("places.postalAddress");
        expect(PLACE_TEXT_DETAIL_FIELD_MASK).toContain("places.postalAddress");
        expect(PLACE_DETAIL_FIELD_MASK).toContain("postalAddress");
        expect(PLACE_LOCAL_NAME_FIELD_MASK).toBe("displayName,formattedAddress");
    });

    it("uses ja directly for Tokyo search bias and re-queries search when no bias detects JP", async () => {
        const fakeCache = { match: vi.fn(async () => undefined), put: vi.fn(async () => undefined) };
        vi.stubGlobal("caches", { default: fakeCache });
        const env = { GOOGLE_MAPS_SERVER_KEY: "test-gkey", TripRoom: {} } as unknown as Env;
        const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
        const makeSearchReq = (body: unknown) =>
            new Request("https://example.com/trip/api/place/search", {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-trip-key": "abcdefghij12.editsecret1234567890",
                },
                body: JSON.stringify(body),
            });

        // 1. 有東京 locationBias → 第一次即以 ja 搜尋，僅呼叫 1 次
        const sentLangs1: string[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (_url: string | URL, init?: RequestInit) => {
                const payload = JSON.parse(String(init?.body)) as { languageCode: string };
                sentLangs1.push(payload.languageCode);
                return Response.json({
                    places: [
                        {
                            id: "ChIJsenso",
                            displayName: { text: "浅草寺", languageCode: "ja" },
                            formattedAddress: "東京都台東区浅草2-3-1",
                            postalAddress: { regionCode: "JP" },
                            location: { latitude: 35.7148, longitude: 139.7967 },
                        },
                    ],
                });
            }),
        );
        const r1 = await handleTrip(makeSearchReq({ query: "浅草寺", lat: 35.71, lng: 139.79 }), env, ctx);
        expect(r1.status).toBe(200);
        expect(sentLangs1).toEqual(["ja"]);
        expect(await r1.json()).toEqual({
            places: [
                {
                    googlePlaceId: "ChIJsenso",
                    name: "浅草寺",
                    address: "東京都台東区浅草2-3-1",
                    lat: 35.7148,
                    lng: 139.7967,
                },
            ],
        });

        // 2. 無 locationBias → 先以 zh-TW 查詢，偵測 regionCode: JP 後自動以 ja 重查
        const sentLangs2: string[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (_url: string | URL, init?: RequestInit) => {
                const payload = JSON.parse(String(init?.body)) as { languageCode: string };
                sentLangs2.push(payload.languageCode);
                if (payload.languageCode === "zh-TW") {
                    return Response.json({
                        places: [
                            {
                                id: "ChIJramen",
                                displayName: { text: "Ichiran Shibuya", languageCode: "en" },
                                formattedAddress: "1-22-7 Jinnan, Shibuya City, Tokyo",
                                postalAddress: { regionCode: "JP" },
                                location: { latitude: 35.6612, longitude: 139.7011 },
                            },
                        ],
                    });
                }
                return Response.json({
                    places: [
                        {
                            id: "ChIJramen",
                            displayName: { text: "一蘭 渋谷店", languageCode: "ja" },
                            formattedAddress: "東京都渋谷区神南1-22-7",
                            postalAddress: { regionCode: "JP" },
                            location: { latitude: 35.6612, longitude: 139.7011 },
                        },
                    ],
                });
            }),
        );
        const r2 = await handleTrip(makeSearchReq({ query: "一蘭" }), env, ctx);
        expect(r2.status).toBe(200);
        expect(sentLangs2).toEqual(["zh-TW", "ja"]);
        expect(await r2.json()).toEqual({
            places: [
                {
                    googlePlaceId: "ChIJramen",
                    name: "一蘭 渋谷店",
                    address: "東京都渋谷区神南1-22-7",
                    lat: 35.6612,
                    lng: 139.7011,
                },
            ],
        });
    });

    it("resolves JP places with local name/address and zh-TW opening hours, handles TW, explicit language, and 502 fallback", async () => {
        const fakeCache = { match: vi.fn(async () => undefined), put: vi.fn(async () => undefined) };
        vi.stubGlobal("caches", { default: fakeCache });
        const env = { GOOGLE_MAPS_SERVER_KEY: "test-gkey", TripRoom: {} } as unknown as Env;
        const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
        const makeResolveReq = (body: unknown) =>
            new Request("https://example.com/trip/api/place/resolve", {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-trip-key": "abcdefghij12.editsecret1234567890",
                },
                body: JSON.stringify(body),
            });

        // 1. 日本地點：zh-TW 抓營業時間 → 補抓 ja 的 displayName,formattedAddress
        const jpCalls: { url: string; mask: string }[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL, init?: RequestInit) => {
                const url = String(input);
                const mask = new Headers(init?.headers).get("X-Goog-FieldMask") ?? "";
                jpCalls.push({ url, mask });
                if (url.includes("languageCode=zh-TW")) {
                    return Response.json({
                        id: "ChIJjpplace",
                        displayName: { text: "Some Cafe", languageCode: "en" },
                        formattedAddress: "Tokyo, Japan",
                        postalAddress: { regionCode: "JP" },
                        location: { latitude: 35.66, longitude: 139.7 },
                        primaryType: "cafe",
                        regularOpeningHours: { weekdayDescriptions: ["星期一: 09:00 – 18:00", "星期二: 09:00 – 18:00"] },
                    });
                }
                return Response.json({
                    displayName: { text: "あるカフェ", languageCode: "ja" },
                    formattedAddress: "東京都渋谷区神南1-1-1",
                });
            }),
        );
        const jpRes = await handleTrip(makeResolveReq({ placeId: "ChIJjpplace" }), env, ctx);
        expect(jpRes.status).toBe(200);
        expect(jpCalls).toHaveLength(2);
        expect(jpCalls[1].url).toContain("languageCode=ja");
        expect(jpCalls[1].mask).toBe("displayName,formattedAddress");
        expect(await jpRes.json()).toEqual({
            place: {
                googlePlaceId: "ChIJjpplace",
                name: "あるカフェ",
                address: "東京都渋谷区神南1-1-1",
                lat: 35.66,
                lng: 139.7,
                category: "food",
                openHours: "09:00 – 18:00",
            },
        });

        // 2. 台灣地點：regionCode TW → 僅呼叫 1 次
        let twCount = 0;
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                twCount++;
                return Response.json({
                    id: "ChIJtw101",
                    displayName: { text: "台北101", languageCode: "zh-TW" },
                    formattedAddress: "台北市信義區信義路五段7號",
                    postalAddress: { regionCode: "TW" },
                    location: { latitude: 25.0339, longitude: 121.5645 },
                });
            }),
        );
        const twRes = await handleTrip(makeResolveReq({ placeId: "ChIJtw101" }), env, ctx);
        expect(twRes.status).toBe(200);
        expect(twCount).toBe(1);

        // 3. 明確指定 language: "en" → 僅呼叫 1 次並尊重 en
        const enUrls: string[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL) => {
                enUrls.push(String(input));
                return Response.json({
                    id: "ChIJjpplace2",
                    displayName: { text: "Senso-ji", languageCode: "en" },
                    formattedAddress: "Asakusa, Tokyo",
                    postalAddress: { regionCode: "JP" },
                });
            }),
        );
        const enRes = await handleTrip(makeResolveReq({ placeId: "ChIJjpplace2", language: "en" }), env, ctx);
        expect(enRes.status).toBe(200);
        expect(enUrls).toHaveLength(1);
        expect(enUrls[0]).toContain("languageCode=en");

        // 4. 第二次當地語言請求回傳 502 → 平順退回第一次資料
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL) => {
                const url = String(input);
                if (url.includes("languageCode=zh-TW")) {
                    return Response.json({
                        id: "ChIJjpfail",
                        displayName: { text: "Fallback Cafe", languageCode: "en" },
                        formattedAddress: "Tokyo",
                        postalAddress: { regionCode: "JP" },
                        regularOpeningHours: { weekdayDescriptions: ["星期一: 10:00 – 20:00", "星期二: 10:00 – 20:00"] },
                    });
                }
                return Response.json({ error: "boom" }, { status: 502 });
            }),
        );
        const failRes = await handleTrip(makeResolveReq({ placeId: "ChIJjpfail" }), env, ctx);
        expect(failRes.status).toBe(200);
        expect(await failRes.json()).toEqual({
            place: {
                googlePlaceId: "ChIJjpfail",
                name: "Fallback Cafe",
                address: "Tokyo",
                openHours: "10:00 – 20:00",
            },
        });
    });
});
