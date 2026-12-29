import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { movePosition } from "../src/lib/movePosition";
import { addItem, addPlace, createTrip, moveItem, readDoc } from "../src/lib/ops";
import type { BackupItem, Item, Place, PoolEntry, SubItem, TripDoc } from "../src/lib/schema";

const DATE = "2027-03-01";
const NEXT_DATE = "2027-03-02";

function makeDoc(places: Place[] = [], items: Item[] = [], extra: Partial<TripDoc> = {}): TripDoc {
    return {
        schemaVersion: 2,
        trip: {
            title: "移動位置測試",
            start: DATE,
            end: NEXT_DATE,
            timezone: "Asia/Tokyo",
            currency: "JPY",
            rates: {},
            dayStart: "09:00",
        },
        members: [],
        places,
        pool: [],
        stays: [],
        bookings: [],
        days: [
            { date: DATE, items },
            { date: NEXT_DATE, items: [] },
        ],
        expenses: [],
        settlement: { currency: "JPY", byCurrency: false, paid: [] },
        ...extra,
    };
}

const TOKYO_PLACES: Place[] = [
    { id: "p_tokyo", name: "東京車站", lat: 35.6812, lng: 139.7671 },
    { id: "p_ueno", name: "上野", lat: 35.7141, lng: 139.7774 },
    { id: "p_asakusa", name: "淺草", lat: 35.7148, lng: 139.7967 },
    { id: "p_harajuku", name: "原宿", lat: 35.6702, lng: 139.7027 },
    { id: "p_shibuya", name: "澀谷", lat: 35.658, lng: 139.7016 },
    { id: "p_odaiba", name: "台場", lat: 35.6272, lng: 139.7753 },
    { id: "p_hotel_west", name: "西側飯店", lat: 35.68, lng: 139.0 },
    { id: "p_hotel_east", name: "東側飯店", lat: 35.68, lng: 140.0 },
    { id: "p_none", name: "無座標地點" },
    // 對稱座標，方便測試等距離平手時選較早索引。
    { id: "p_eq_a", name: "A", lat: 35.0, lng: 139.0 },
    { id: "p_eq_b", name: "B", lat: 35.0, lng: 139.2 },
    { id: "p_eq_c", name: "C", lat: 35.0, lng: 139.4 },
    { id: "p_eq_m1", name: "M1", lat: 35.0, lng: 139.1 },
    { id: "p_eq_m2", name: "M2", lat: 35.0, lng: 139.3 },
    { id: "p_eq_mid", name: "MID", lat: 35.0, lng: 139.2 },
    // 直線上的點，用來驗證早晨／晚上錨點與 transit show: "both"。
    { id: "p_x0", name: "X0", lat: 35.0, lng: 139.0 },
    { id: "p_x1", name: "X1", lat: 35.0, lng: 139.1 },
    { id: "p_x2", name: "X2", lat: 35.0, lng: 139.2 },
    { id: "p_x3", name: "X3", lat: 35.0, lng: 139.3 },
    { id: "p_x4", name: "X4", lat: 35.0, lng: 139.4 },
];

describe("movePosition", () => {
    it("returns 0 for an empty day, unknown date, or a day containing only the moving item", () => {
        const empty = makeDoc(TOKYO_PLACES, []);
        expect(movePosition(empty, { id: "new1", place: "p_ueno" }, DATE)).toBe(0);
        expect(movePosition(empty, { id: "new1", place: "p_ueno" }, "2027-12-31")).toBe(0);

        const onlySelf = makeDoc(TOKYO_PLACES, [{ id: "self", place: "p_ueno" }]);
        expect(movePosition(onlySelf, { id: "self", place: "p_ueno" }, DATE)).toBe(0);
    });

    describe("fixed-time and booked items", () => {
        it("inserts fixed-time items in chronological order across fixed, flexible, and stay items", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "co", kind: "checkout", stay: "s1", place: "p_hotel_west", start: "10:00" },
                { id: "flex1", place: "p_asakusa", duration: 60 },
                { id: "ci", kind: "checkin", stay: "s2", place: "p_hotel_east", start: "15:00" },
                { id: "fixed2", place: "p_shibuya", start: "18:00" },
            ]);
            // checkout 10:00-10:15, flex1 10:15-11:15, checkin 15:00-15:15, fixed2 18:00-19:00
            expect(movePosition(doc, { id: "m1", place: "p_ueno", start: "09:00" }, DATE)).toBe(0);
            expect(movePosition(doc, { id: "m2", place: "p_ueno", start: "10:10" }, DATE)).toBe(1);
            expect(movePosition(doc, { id: "m3", place: "p_ueno", start: "12:00" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m4", place: "p_ueno", start: "16:30" }, DATE)).toBe(3);
            expect(movePosition(doc, { id: "m5", place: "p_ueno", start: "20:00" }, DATE)).toBe(4);
        });

        it("sorts SubItem using its time field", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "10:00" },
                { id: "b", place: "p_asakusa", start: "14:00" },
                { id: "c", place: "p_shibuya", start: "17:00" },
            ]);
            const sub: SubItem = { id: "sub1", name: "午餐", place: "p_ueno", time: "12:30" };
            expect(movePosition(doc, sub, DATE)).toBe(1);
        });

        it("sorts transit items using departTime for depart/both and arriveTime for arrive", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "10:00" },
                { id: "b", place: "p_asakusa", start: "13:00" },
                { id: "c", place: "p_shibuya", start: "16:00" },
            ]);
            expect(
                movePosition(
                    doc,
                    { id: "t1", transit: { mode: "train", show: "depart", departTime: "11:30", arriveTime: "17:00" } },
                    DATE,
                ),
            ).toBe(1);
            expect(
                movePosition(
                    doc,
                    { id: "t2", transit: { mode: "train", show: "both", departTime: "14:00", arriveTime: "18:00" } },
                    DATE,
                ),
            ).toBe(2);
            expect(
                movePosition(
                    doc,
                    { id: "t3", transit: { mode: "train", show: "arrive", departTime: "08:00", arriveTime: "12:00" } },
                    DATE,
                ),
            ).toBe(1);
        });

        it("places overlapping and equal-begin items after the existing item", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "11:00", duration: 120 },
                { id: "b", place: "p_asakusa", start: "12:00", duration: 60 },
                { id: "c", place: "p_shibuya", start: "14:00", duration: 60 },
            ]);
            // 與 11:00–13:00 重疊，且和 12:00 同開始時間 → 排在 b 之後、c 之前。
            expect(movePosition(doc, { id: "m1", place: "p_ueno", start: "12:00" }, DATE)).toBe(2);

            const overlapOnly = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "11:00", duration: 120 },
                { id: "b", place: "p_asakusa", start: "14:00", duration: 60 },
            ]);
            expect(movePosition(overlapOnly, { id: "m2", place: "p_ueno", start: "12:00" }, DATE)).toBe(1);
        });

        it("skips skipped items when finding the first slot beginning after targetMin", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "10:00" },
                { id: "skip", place: "p_none", start: "13:00", skipped: true },
                { id: "b", place: "p_asakusa", start: "15:00" },
            ]);
            expect(movePosition(doc, { id: "m", place: "p_ueno", start: "12:00" }, DATE)).toBe(2);
        });

        it("falls back to flexible detour rules when booked is true without a clock time", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_eq_a" },
                { id: "b", place: "p_eq_b" },
                { id: "c", place: "p_eq_c" },
            ]);
            expect(movePosition(doc, { id: "bk", place: "p_eq_m2", booked: true }, DATE)).toBe(2);
        });

        it("ignores transient delay on existing items when scheduling", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "10:00", duration: 60, delay: 180 },
                { id: "b", place: "p_asakusa", duration: 60, delay: 120 },
                { id: "c", place: "p_shibuya", start: "15:00", transit: { mode: "train", show: "depart", departTime: "15:00" }, delay: 120 },
            ]);
            // 不含延誤時：a 10:00、b 11:00、c 15:00；因此 12:00 應排在 b 之後（index 2），15:30 應排在 c 之後（index 3）。
            expect(movePosition(doc, { id: "m1", place: "p_ueno", start: "12:00" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m2", place: "p_ueno", start: "15:30" }, DATE)).toBe(3);
        });
    });

    describe("flexible item detour", () => {
        it("chooses the minimum detour slot along a route", () => {
            const odaibaRoute = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo" },
                { id: "b", place: "p_asakusa" },
                { id: "c", place: "p_odaiba" },
            ]);
            expect(movePosition(odaibaRoute, { id: "m1", place: "p_ueno" }, DATE)).toBe(1);

            const shibuyaRoute = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo" },
                { id: "b", place: "p_asakusa" },
                { id: "c", place: "p_shibuya" },
            ]);
            expect(movePosition(shibuyaRoute, { id: "m2", place: "p_harajuku" }, DATE)).toBe(2);
        });

        it("uses morningStay and day.startPlace as morning start anchor", () => {
            const staysDoc = makeDoc(
                TOKYO_PLACES,
                [
                    { id: "a", place: "p_x2" },
                    { id: "b", place: "p_x4" },
                ],
                {
                    stays: [
                        {
                            id: "s_prev",
                            place: "p_x0",
                            checkIn: { date: DATE, time: "15:00" },
                            checkOut: { date: "2027-03-03", time: "11:00" },
                        },
                    ],
                },
            );
            // 2027-03-02 早晨從 s_prev（p_x0）出發，往 p_x2 → p_x4；插入 p_x1 應放在最前面（index 0）。
            staysDoc.days[1].items = [
                { id: "a", place: "p_x2" },
                { id: "b", place: "p_x4" },
            ];
            expect(movePosition(staysDoc, { id: "m", place: "p_x1" }, NEXT_DATE)).toBe(0);

            // day.startPlace 覆寫 morningStay 為 p_x4；往 p_x2 → p_x0 時，p_x3 應放在最前面（index 0）。
            staysDoc.days[1].startPlace = "p_x4";
            staysDoc.days[1].items = [
                { id: "a", place: "p_x2" },
                { id: "b", place: "p_x0" },
            ];
            expect(movePosition(staysDoc, { id: "m", place: "p_x3" }, NEXT_DATE)).toBe(0);
        });

        it("uses nightStay, day.back.place, and day.back.stay as evening end anchor", () => {
            const items: Item[] = [
                { id: "a", place: "p_x0" },
                { id: "b", place: "p_x2" },
            ];
            const withNightStay = makeDoc(TOKYO_PLACES, items, {
                stays: [
                    {
                        id: "s_night",
                        place: "p_x4",
                        checkIn: { date: DATE, time: "15:00" },
                        checkOut: { date: NEXT_DATE, time: "11:00" },
                    },
                ],
            });
            // 晚上回 p_x4，p_x3 剛好在 p_x2 → p_x4 之間，應插在最後（index 2）。
            expect(movePosition(withNightStay, { id: "m", place: "p_x3" }, DATE)).toBe(2);

            // day.back.place 指向 p_x0：p_x1 在 p_x2 → p_x0 之間，繞路為 0，應放 index 1 或 2（平手選較早的 index 1）。
            const withBackPlace = makeDoc(TOKYO_PLACES, items);
            withBackPlace.days[0].back = { place: "p_x0" };
            expect(movePosition(withBackPlace, { id: "m", place: "p_x1" }, DATE)).toBe(1);

            // day.back.stay 指向 s_other（p_x4），覆寫原本的 nightStay。
            const withBackStay = makeDoc(TOKYO_PLACES, items, {
                stays: [
                    {
                        id: "s_night",
                        place: "p_x0",
                        checkIn: { date: DATE, time: "15:00" },
                        checkOut: { date: NEXT_DATE, time: "11:00" },
                    },
                    {
                        id: "s_other",
                        place: "p_x4",
                        checkIn: { date: NEXT_DATE, time: "15:00" },
                        checkOut: { date: "2027-03-03", time: "11:00" },
                    },
                ],
            });
            withBackStay.days[0].back = { stay: "s_other" };
            expect(movePosition(withBackStay, { id: "m", place: "p_x3" }, DATE)).toBe(2);
        });

        it("breaks equal detour ties by picking the earlier index", () => {
            // p_eq_a(139.0) → p_eq_b(139.2) → p_eq_c(139.4)，再插入 p_eq_mid(139.2)：index 1 與 2 繞路皆為 0。
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_eq_a" },
                { id: "b", place: "p_eq_b" },
                { id: "c", place: "p_eq_c" },
            ]);
            expect(movePosition(doc, { id: "m", place: "p_eq_mid" }, DATE)).toBe(1);

            // 單一座標項目無住宿錨點：index 0 與 index 1 距離相同，選 index 0。
            const single = makeDoc(TOKYO_PLACES, [{ id: "a", place: "p_eq_a" }]);
            expect(movePosition(single, { id: "m", place: "p_eq_b" }, DATE)).toBe(0);
        });

        it("bridges across no-coord and skipped items, and returns maxIdx when no reference coordinates exist", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_x0" },
                { id: "n1", place: "p_none" },
                { id: "sk", place: "p_x4", skipped: true },
                { id: "b", place: "p_x2" },
            ]);
            // p_x1 應位於 p_x0 與 p_x2 之間；跨過 n1 與 skipped 的 sk 後，index 1、2、3 皆為 0 繞路，平手選最早的 index 1。
            expect(movePosition(doc, { id: "m", place: "p_x1" }, DATE)).toBe(1);

            const noCoords = makeDoc(TOKYO_PLACES, [
                { id: "n1", place: "p_none" },
                { id: "n2", title: "純文字" },
            ]);
            expect(movePosition(noCoords, { id: "m", place: "p_x1" }, DATE)).toBe(2);

            const noCoordsWithDepart = makeDoc(TOKYO_PLACES, [
                { id: "n1", place: "p_none" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "ZZZ" } },
            ]);
            expect(movePosition(noCoordsWithDepart, { id: "m", place: "p_x1" }, DATE)).toBe(1);
        });

        it("uses checkin and checkout items as coordinate anchors without altering existing order", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "co", kind: "checkout", stay: "s1", place: "p_x0", start: "10:00" },
                { id: "a", place: "p_x2" },
                { id: "ci", kind: "checkin", stay: "s2", place: "p_x4", start: "15:00" },
            ]);
            expect(movePosition(doc, { id: "m1", place: "p_x1" }, DATE)).toBe(1);
            expect(movePosition(doc, { id: "m2", place: "p_x3" }, DATE)).toBe(2);
            expect(doc.days[0].items.map((x) => x.id)).toEqual(["co", "a", "ci"]);
        });

        it('uses entry and exit coordinates properly for transit items with show: "both"', () => {
            // 移動中的項目為 show: "both"（p_x1 → p_x3），插在 [p_x0, p_x4] 之間繞路為 0。
            const doc1 = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_x0" },
                { id: "b", place: "p_x4" },
                { id: "c", place: "p_x4" },
            ]);
            expect(
                movePosition(
                    doc1,
                    { id: "tr", transit: { mode: "shinkansen", show: "both", fromPlace: "p_x1", toPlace: "p_x3" } },
                    DATE,
                ),
            ).toBe(1);

            // 既有項目為 show: "both"（p_x0 → p_x4）；移動 p_x3 應插在該段之後（接 exit p_x4），而不是之前（接 entry p_x0）。
            const doc2 = makeDoc(TOKYO_PLACES, [
                { id: "tr", transit: { mode: "shinkansen", show: "both", fromPlace: "p_x0", toPlace: "p_x4" } },
            ]);
            expect(movePosition(doc2, { id: "m_after", place: "p_x3" }, DATE)).toBe(1);
            expect(movePosition(doc2, { id: "m_before", place: "p_x1" }, DATE)).toBe(0);
        });
    });

    describe("moving items without coordinates", () => {
        it("places at end of day when there is no departure flight", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo" },
                { id: "b", place: "p_asakusa" },
            ]);
            expect(movePosition(doc, { id: "m", place: "p_none" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m2" }, DATE)).toBe(2);
        });

        it("places before departure flight when a departure flight exists", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT" }, start: "18:00" },
                { id: "after", place: "p_none" },
            ]);
            expect(movePosition(doc, { id: "m", place: "p_none" }, DATE)).toBe(1);
        });
    });

    describe("flight hard boundaries", () => {
        it("blocks inserting before an arrival flight for flexible, no-coord, and earlier fixed-time items", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "NRT", arriveTime: "12:00" }, start: "12:00" },
                { id: "a", place: "p_tokyo", start: "15:00" },
            ]);
            expect(movePosition(doc, { id: "m_flex", place: "p_asakusa" }, DATE)).toBe(1);
            // 無座標項目排在當天末尾（index 2），仍在抵達班機（index 0）之後。
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m_early", place: "p_ueno", start: "09:00" }, DATE)).toBe(1);

            const afterOther = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "10:00" },
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "NRT", arriveTime: "12:00" }, start: "12:00" },
            ]);
            expect(movePosition(afterOther, { id: "m_flex", place: "p_shibuya" }, DATE)).toBe(2);
            expect(movePosition(afterOther, { id: "m_none", place: "p_none" }, DATE)).toBe(2);
            expect(movePosition(afterOther, { id: "m_early", place: "p_ueno", start: "08:00" }, DATE)).toBe(2);
        });

        it("blocks inserting after a departure flight for flexible, no-coord, and later fixed-time items", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_tokyo", start: "10:00" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT", departTime: "16:00" }, start: "16:00" },
                { id: "after", place: "p_asakusa", start: "20:00" },
            ]);
            expect(movePosition(doc, { id: "m_flex", place: "p_hotel_east" }, DATE)).toBe(1);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DATE)).toBe(1);
            expect(movePosition(doc, { id: "m_late", place: "p_ueno", start: "22:00" }, DATE)).toBe(1);
        });

        it("bounds strictly between same-day arrival and departure flights", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "HND" }, start: "09:00" },
                { id: "a", place: "p_tokyo", start: "12:00" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT" }, start: "18:00" },
            ]);
            expect(movePosition(doc, { id: "m_early", place: "p_ueno", start: "06:00" }, DATE)).toBe(1);
            expect(movePosition(doc, { id: "m_mid", place: "p_ueno", start: "15:00" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m_late", place: "p_ueno", start: "23:00" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DATE)).toBe(2);

            // 抵達與起飛相鄰：唯一合法索引為兩班機之間。
            const tight = makeDoc(TOKYO_PLACES, [
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "HND" }, start: "09:00" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT" }, start: "18:00" },
            ]);
            expect(movePosition(tight, { id: "m", place: "p_ueno", start: "05:00" }, DATE)).toBe(1);
        });

        it("handles split outbound [depart, arrive, ...] on the same day without inverting bounds", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "dep", transit: { mode: "flight", show: "depart", from: "TPE" }, start: "08:00" },
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "NRT" }, start: "12:00" },
                { id: "a", place: "p_tokyo", start: "15:00" },
            ]);
            expect(movePosition(doc, { id: "m_early", place: "p_ueno", start: "07:00" }, DATE)).toBe(2);
            expect(movePosition(doc, { id: "m_late", place: "p_ueno", start: "18:00" }, DATE)).toBe(3);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DATE)).toBe(3);
        });

        it("ignores skipped flights as boundaries", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "NRT" }, start: "12:00", skipped: true },
                { id: "a", place: "p_tokyo", start: "14:00" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT" }, start: "16:00", skipped: true },
            ]);
            expect(movePosition(doc, { id: "m_early", place: "p_ueno", start: "09:00" }, DATE)).toBe(1);
            expect(movePosition(doc, { id: "m_late", place: "p_ueno", start: "20:00" }, DATE)).toBe(3);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DATE)).toBe(3);
        });
    });

    describe("union item types and self exclusion", () => {
        it("supports Item, PoolEntry, SubItem, BackupItem, and excludes itself when already on targetDate", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "a", place: "p_eq_a" },
                { id: "b", place: "p_eq_b" },
                { id: "self", place: "p_eq_m2" },
                { id: "c", place: "p_eq_c" },
            ]);
            const item: Item = { id: "self", place: "p_eq_m2" };
            const pool: PoolEntry = { id: "pool1", place: "p_eq_m1" };
            const sub: SubItem = { id: "sub1", name: "小點", place: "p_eq_m2" };
            const backup: BackupItem = { id: "bk1", name: "備案", place: "p_eq_m1" };

            expect(movePosition(doc, item, DATE)).toBe(2);
            expect(movePosition(doc, pool, DATE)).toBe(1);
            expect(movePosition(doc, sub, DATE)).toBe(2);
            expect(movePosition(doc, backup, DATE)).toBe(1);
        });
    });

    describe("immutability", () => {
        it("does not mutate doc, days, or item", () => {
            const doc = makeDoc(TOKYO_PLACES, [
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "HND" }, start: "09:00" },
                { id: "a", place: "p_tokyo", start: "11:00", delay: 45 },
                { id: "b", place: "p_asakusa", duration: 60 },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT" }, start: "19:00" },
            ]);
            const item: Item = { id: "new1", place: "p_ueno", start: "13:00" };
            const beforeDoc = JSON.stringify(doc);
            const beforeItem = JSON.stringify(item);

            movePosition(doc, item, DATE);
            movePosition(doc, { id: "new2", place: "p_ueno" }, DATE);
            movePosition(doc, { id: "new3", place: "p_none" }, DATE);

            expect(JSON.stringify(doc)).toBe(beforeDoc);
            expect(JSON.stringify(item)).toBe(beforeItem);
        });
    });

    describe("ops.ts integration", () => {
        it("returns indices directly usable with addItem and moveItem on a Y.Doc", () => {
            const ydoc = new Y.Doc();
            createTrip(ydoc, "tester", {
                title: "整合測試",
                start: DATE,
                end: NEXT_DATE,
                timezone: "Asia/Tokyo",
                currency: "JPY",
                settlementCurrency: "TWD",
                members: ["小明"],
            });
            const pTokyo = addPlace(ydoc, "tester", { name: "東京車站", lat: 35.6812, lng: 139.7671 });
            const pUeno = addPlace(ydoc, "tester", { name: "上野", lat: 35.7141, lng: 139.7774 });
            const pAsakusa = addPlace(ydoc, "tester", { name: "淺草", lat: 35.7148, lng: 139.7967 });
            const pOdaiba = addPlace(ydoc, "tester", { name: "台場", lat: 35.6272, lng: 139.7753 });

            const idTokyo = addItem(ydoc, "tester", DATE, { place: pTokyo });
            const idAsakusa = addItem(ydoc, "tester", DATE, { place: pAsakusa });
            const idOdaiba = addItem(ydoc, "tester", DATE, { place: pOdaiba });

            // 用 addItem 加入上野（彈性、有座標），應落在東京車站與淺草之間。
            const uenoDraft: PoolEntry = { id: "pool_ueno", place: pUeno };
            const addIdx = movePosition(readDoc(ydoc), uenoDraft, DATE);
            expect(addIdx).toBe(1);
            const idUeno = addItem(ydoc, "tester", DATE, { place: pUeno }, addIdx);
            expect(readDoc(ydoc).days[0].items.map((x) => x.id)).toEqual([idTokyo, idUeno, idAsakusa, idOdaiba]);

            // 把第二天早上 10:00 的固定時間項目移到第一天；第一天新增一個 15:00 項目驗證時間排序。
            const idFixedLate = addItem(ydoc, "tester", DATE, { title: "晚餐", start: "18:00" });
            const idFixedDay2 = addItem(ydoc, "tester", NEXT_DATE, { title: "預約導覽", start: "15:00" });
            const moving = readDoc(ydoc).days[1].items.find((x) => x.id === idFixedDay2)!;
            const moveIdx = movePosition(readDoc(ydoc), moving, DATE);
            moveItem(ydoc, "tester", NEXT_DATE, idFixedDay2, DATE, moveIdx);
            expect(readDoc(ydoc).days[0].items.map((x) => x.id)).toEqual([
                idTokyo,
                idUeno,
                idAsakusa,
                idOdaiba,
                idFixedDay2,
                idFixedLate,
            ]);
            expect(readDoc(ydoc).days[1].items).toEqual([]);

            // 同一天移動自己：把誤放在最前面的「預約導覽 15:00」移回正確時間位置。
            moveItem(ydoc, "tester", DATE, idFixedDay2, DATE, 0);
            const selfMoving = readDoc(ydoc).days[0].items.find((x) => x.id === idFixedDay2)!;
            const selfIdx = movePosition(readDoc(ydoc), selfMoving, DATE);
            moveItem(ydoc, "tester", DATE, idFixedDay2, DATE, selfIdx);
            expect(readDoc(ydoc).days[0].items.map((x) => x.id)).toEqual([
                idTokyo,
                idUeno,
                idAsakusa,
                idOdaiba,
                idFixedDay2,
                idFixedLate,
            ]);
        });
    });

    describe("date-aware flight boundaries", () => {
        const DAY1 = "2027-03-01";
        const DAY2 = "2027-03-02";
        const DAY3 = "2027-03-03";
        const DAY4 = "2027-03-04";
        const DOMESTIC_PLACES: Place[] = [
            ...TOKYO_PLACES,
            { id: "p_sapporo", name: "札幌", lat: 43.0618, lng: 141.3545 },
            { id: "p_otaru", name: "小樽", lat: 43.1907, lng: 140.9947 },
            { id: "p_sendai_mid", name: "仙台", lat: 38.2682, lng: 140.8694 },
        ];

        function makeThreeDayDoc(dayItems: Partial<Record<string, Item[]>>): TripDoc {
            return {
                schemaVersion: 2,
                trip: {
                    title: "三天日期邊界測試",
                    start: DAY1,
                    end: DAY3,
                    timezone: "Asia/Tokyo",
                    currency: "JPY",
                    rates: {},
                    dayStart: "09:00",
                },
                members: [],
                places: DOMESTIC_PLACES,
                pool: [],
                stays: [],
                bookings: [],
                days: [
                    { date: DAY1, items: dayItems[DAY1] ?? [] },
                    { date: DAY2, items: dayItems[DAY2] ?? [] },
                    { date: DAY3, items: dayItems[DAY3] ?? [] },
                ],
                expenses: [],
                settlement: { currency: "JPY", byCurrency: false, paid: [] },
            };
        }

        function makeOneDayDoc(items: Item[]): TripDoc {
            return {
                schemaVersion: 2,
                trip: {
                    title: "單日行程測試",
                    start: DAY1,
                    end: DAY1,
                    timezone: "Asia/Tokyo",
                    currency: "JPY",
                    rates: {},
                    dayStart: "09:00",
                },
                members: [],
                places: DOMESTIC_PLACES,
                pool: [],
                stays: [],
                bookings: [],
                days: [{ date: DAY1, items }],
                expenses: [],
                settlement: { currency: "JPY", byCurrency: false, paid: [] },
            };
        }

        it("last day split flight [上野, depart, arrive] blocks anything after depart (problem 1)", () => {
            const doc = makeThreeDayDoc({
                [DAY3]: [
                    { id: "ueno", place: "p_ueno", start: "10:00" },
                    { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT", departTime: "14:00" }, start: "14:00" },
                    { id: "arr", transit: { mode: "flight", show: "arrive", to: "TPE", arriveTime: "17:00" }, start: "17:00" },
                ],
            });
            // 合法索引只有 [0, 1]：淺草位於上野與成田之間選 1，澀谷在上野西側選 0。
            expect(movePosition(doc, { id: "m_asakusa", place: "p_asakusa" }, DAY3)).toBe(1);
            expect(movePosition(doc, { id: "m_shibuya", place: "p_shibuya" }, DAY3)).toBe(0);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DAY3)).toBe(1);
            expect(movePosition(doc, { id: "m_early", place: "p_tokyo", start: "08:00" }, DAY3)).toBe(0);
            expect(movePosition(doc, { id: "m_late", place: "p_tokyo", start: "20:00" }, DAY3)).toBe(1);
        });

        it("last day both flight [上野, both] blocks anything after flight (problem 2)", () => {
            const doc = makeThreeDayDoc({
                [DAY3]: [
                    { id: "ueno", place: "p_ueno", start: "10:00" },
                    {
                        id: "flt",
                        transit: {
                            mode: "flight",
                            show: "both",
                            from: "NRT",
                            to: "TPE",
                            departTime: "14:00",
                            arriveTime: "17:00",
                        },
                        start: "14:00",
                    },
                ],
            });
            expect(movePosition(doc, { id: "m_asakusa", place: "p_asakusa" }, DAY3)).toBe(1);
            expect(movePosition(doc, { id: "m_shibuya", place: "p_shibuya" }, DAY3)).toBe(0);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DAY3)).toBe(1);
            expect(movePosition(doc, { id: "m_early", place: "p_tokyo", start: "08:00" }, DAY3)).toBe(0);
            expect(movePosition(doc, { id: "m_late", place: "p_tokyo", start: "20:00" }, DAY3)).toBe(1);
        });

        it("first day both flight [both, 上野] blocks anything before flight (problem 3)", () => {
            const doc = makeThreeDayDoc({
                [DAY1]: [
                    {
                        id: "flt",
                        transit: {
                            mode: "flight",
                            show: "both",
                            from: "TPE",
                            to: "NRT",
                            departTime: "08:00",
                            arriveTime: "12:00",
                        },
                        start: "08:00",
                    },
                    { id: "ueno", place: "p_ueno", start: "15:00" },
                ],
            });
            // 合法索引為 [1, 2]：淺草位於成田與上野之間選 1，澀谷在上野西側選 2。
            expect(movePosition(doc, { id: "m_asakusa", place: "p_asakusa" }, DAY1)).toBe(1);
            expect(movePosition(doc, { id: "m_shibuya", place: "p_shibuya" }, DAY1)).toBe(2);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DAY1)).toBe(2);
            expect(movePosition(doc, { id: "m_early", place: "p_tokyo", start: "08:00" }, DAY1)).toBe(1);
            expect(movePosition(doc, { id: "m_late", place: "p_tokyo", start: "20:00" }, DAY1)).toBe(2);
        });

        it("handles connecting flights on the last day", () => {
            const connecting = makeThreeDayDoc({
                [DAY3]: [
                    { id: "a", place: "p_ueno", start: "10:00" },
                    { id: "d1", transit: { mode: "flight", show: "depart", from: "NRT", departTime: "13:00" }, start: "13:00" },
                    { id: "a1", transit: { mode: "flight", show: "arrive", to: "HKG", arriveTime: "17:00" }, start: "17:00" },
                    { id: "d2", transit: { mode: "flight", show: "depart", from: "HKG", departTime: "19:00" }, start: "19:00" },
                    { id: "a2", transit: { mode: "flight", show: "arrive", to: "TPE", arriveTime: "21:00" }, start: "21:00" },
                ],
            });
            expect(movePosition(connecting, { id: "m_asakusa", place: "p_asakusa" }, DAY3)).toBeLessThanOrEqual(1);
            expect(movePosition(connecting, { id: "m_shibuya", place: "p_shibuya" }, DAY3)).toBeLessThanOrEqual(1);
            expect(movePosition(connecting, { id: "m_none", place: "p_none" }, DAY3)).toBe(1);
            expect(movePosition(connecting, { id: "m_early", place: "p_tokyo", start: "08:00" }, DAY3)).toBe(0);
            expect(movePosition(connecting, { id: "m_late", place: "p_tokyo", start: "22:00" }, DAY3)).toBe(1);

            // [降落, a, 起飛, 降落]：合法區間為 [1, 2]。
            const arriveThenDepart = makeThreeDayDoc({
                [DAY3]: [
                    { id: "a0", transit: { mode: "flight", show: "arrive", to: "OKA", arriveTime: "09:00" }, start: "09:00" },
                    { id: "a", place: "p_ueno", start: "12:00" },
                    { id: "d1", transit: { mode: "flight", show: "depart", from: "NRT", departTime: "16:00" }, start: "16:00" },
                    { id: "a1", transit: { mode: "flight", show: "arrive", to: "TPE", arriveTime: "19:00" }, start: "19:00" },
                ],
            });
            expect(movePosition(arriveThenDepart, { id: "m_shibuya", place: "p_shibuya" }, DAY3)).toBe(1);
            expect(movePosition(arriveThenDepart, { id: "m_asakusa", place: "p_asakusa" }, DAY3)).toBe(2);
            expect(movePosition(arriveThenDepart, { id: "m_none", place: "p_none" }, DAY3)).toBe(2);
            expect(movePosition(arriveThenDepart, { id: "m_early", place: "p_tokyo", start: "07:00" }, DAY3)).toBe(1);
            expect(movePosition(arriveThenDepart, { id: "m_late", place: "p_tokyo", start: "21:00" }, DAY3)).toBe(2);
        });

        it("handles connecting flights on the first day", () => {
            const connecting = makeThreeDayDoc({
                [DAY1]: [
                    { id: "d1", transit: { mode: "flight", show: "depart", from: "TPE", departTime: "07:00" }, start: "07:00" },
                    { id: "a1", transit: { mode: "flight", show: "arrive", to: "HKG", arriveTime: "09:00" }, start: "09:00" },
                    { id: "d2", transit: { mode: "flight", show: "depart", from: "HKG", departTime: "11:00" }, start: "11:00" },
                    { id: "a2", transit: { mode: "flight", show: "arrive", to: "NRT", arriveTime: "15:00" }, start: "15:00" },
                    { id: "a", place: "p_ueno", start: "17:00" },
                ],
            });
            expect(movePosition(connecting, { id: "m_asakusa", place: "p_asakusa" }, DAY1)).toBeGreaterThanOrEqual(4);
            expect(movePosition(connecting, { id: "m_shibuya", place: "p_shibuya" }, DAY1)).toBeGreaterThanOrEqual(4);
            expect(movePosition(connecting, { id: "m_none", place: "p_none" }, DAY1)).toBe(5);
            expect(movePosition(connecting, { id: "m_early", place: "p_tokyo", start: "08:00" }, DAY1)).toBe(4);
            expect(movePosition(connecting, { id: "m_late", place: "p_tokyo", start: "20:00" }, DAY1)).toBe(5);

            // [班機(both), a, 起飛]：合法區間為 [1, 2]。
            const bothThenDepart = makeThreeDayDoc({
                [DAY1]: [
                    {
                        id: "f1",
                        transit: { mode: "flight", show: "both", from: "TPE", to: "HND", departTime: "08:00", arriveTime: "12:00" },
                        start: "08:00",
                    },
                    { id: "a", place: "p_tokyo", start: "14:00" },
                    { id: "d1", transit: { mode: "flight", show: "depart", from: "HND", departTime: "18:00" }, start: "18:00" },
                ],
            });
            expect(movePosition(bothThenDepart, { id: "m_flex", place: "p_ueno" }, DAY1)).toBe(1);
            expect(movePosition(bothThenDepart, { id: "m_none", place: "p_none" }, DAY1)).toBe(2);
            expect(movePosition(bothThenDepart, { id: "m_early", place: "p_ueno", start: "06:00" }, DAY1)).toBe(1);
            expect(movePosition(bothThenDepart, { id: "m_late", place: "p_ueno", start: "21:00" }, DAY1)).toBe(2);
        });

        it("blocks inserting inside a middle-day domestic flight and handles all Rule 3 variants", () => {
            const doc = makeThreeDayDoc({
                [DAY2]: [
                    { id: "a", place: "p_tokyo", start: "09:00" },
                    { id: "dep", transit: { mode: "flight", show: "depart", from: "HND", departTime: "12:00" }, start: "12:00" },
                    { id: "arr", transit: { mode: "flight", show: "arrive", to: "CTS", arriveTime: "14:00" }, start: "14:00" },
                    { id: "b", place: "p_sapporo", start: "16:00" },
                ],
            });
            expect(movePosition(doc, { id: "m_near_a", place: "p_ueno" }, DAY2)).toBe(0);
            expect(movePosition(doc, { id: "m_near_b", place: "p_otaru" }, DAY2)).toBe(4);
            expect(movePosition(doc, { id: "m_mid", place: "p_sendai_mid" }, DAY2)).not.toBe(2);
            expect(movePosition(doc, { id: "m_none", place: "p_none" }, DAY2)).toBe(4);
            expect(movePosition(doc, { id: "t1", place: "p_ueno", start: "08:00" }, DAY2)).toBe(0);
            expect(movePosition(doc, { id: "t2", place: "p_ueno", start: "10:00" }, DAY2)).toBe(1);
            expect(movePosition(doc, { id: "t3", place: "p_ueno", start: "13:00" }, DAY2)).toBe(3);
            expect(movePosition(doc, { id: "t4", place: "p_ueno", start: "15:00" }, DAY2)).toBe(3);
            expect(movePosition(doc, { id: "t5", place: "p_ueno", start: "18:00" }, DAY2)).toBe(4);

            // 中間日單一 both 班機：前後皆可插入。
            const midBoth = makeThreeDayDoc({
                [DAY2]: [
                    { id: "a", place: "p_tokyo", start: "09:00" },
                    {
                        id: "flt",
                        transit: { mode: "flight", show: "both", from: "HND", to: "CTS", departTime: "12:00", arriveTime: "14:00" },
                        start: "12:00",
                    },
                    { id: "b", place: "p_sapporo", start: "16:00" },
                ],
            });
            expect(movePosition(midBoth, { id: "m_near_a", place: "p_ueno" }, DAY2)).toBe(0);
            expect(movePosition(midBoth, { id: "m_near_b", place: "p_otaru" }, DAY2)).toBe(3);
            expect(movePosition(midBoth, { id: "m_none", place: "p_none" }, DAY2)).toBe(3);
            expect(movePosition(midBoth, { id: "t_before1", place: "p_ueno", start: "08:00" }, DAY2)).toBe(0);
            expect(movePosition(midBoth, { id: "t_before2", place: "p_ueno", start: "10:00" }, DAY2)).toBe(1);
            expect(movePosition(midBoth, { id: "t_after1", place: "p_ueno", start: "15:00" }, DAY2)).toBe(2);
            expect(movePosition(midBoth, { id: "t_after2", place: "p_ueno", start: "18:00" }, DAY2)).toBe(3);

            // 中間日只有降落、只有起飛、先降落再起飛。
            const onlyArrive = makeThreeDayDoc({
                [DAY2]: [
                    { id: "a", place: "p_tokyo", start: "09:00" },
                    { id: "arr", transit: { mode: "flight", show: "arrive", to: "HND", arriveTime: "12:00" }, start: "12:00" },
                    { id: "b", place: "p_shibuya", start: "15:00" },
                ],
            });
            expect(movePosition(onlyArrive, { id: "m_flex", place: "p_ueno" }, DAY2)).toBeGreaterThanOrEqual(2);
            expect(movePosition(onlyArrive, { id: "m_early", place: "p_ueno", start: "08:00" }, DAY2)).toBe(2);
            expect(movePosition(onlyArrive, { id: "m_none", place: "p_none" }, DAY2)).toBe(3);

            const onlyDepart = makeThreeDayDoc({
                [DAY2]: [
                    { id: "a", place: "p_tokyo", start: "09:00" },
                    { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT", departTime: "15:00" }, start: "15:00" },
                    { id: "b", place: "p_shibuya", start: "19:00" },
                ],
            });
            expect(movePosition(onlyDepart, { id: "m_flex", place: "p_ueno" }, DAY2)).toBeLessThanOrEqual(1);
            expect(movePosition(onlyDepart, { id: "m_late", place: "p_ueno", start: "21:00" }, DAY2)).toBe(1);
            expect(movePosition(onlyDepart, { id: "m_none", place: "p_none" }, DAY2)).toBe(1);

            const arriveAndDepart = makeThreeDayDoc({
                [DAY2]: [
                    { id: "arr", transit: { mode: "flight", show: "arrive", to: "HND", arriveTime: "09:00" }, start: "09:00" },
                    { id: "a", place: "p_tokyo", start: "12:00" },
                    { id: "dep", transit: { mode: "flight", show: "depart", from: "NRT", departTime: "17:00" }, start: "17:00" },
                ],
            });
            expect(movePosition(arriveAndDepart, { id: "m_early", place: "p_ueno", start: "07:00" }, DAY2)).toBe(1);
            expect(movePosition(arriveAndDepart, { id: "m_late", place: "p_ueno", start: "20:00" }, DAY2)).toBe(2);
            expect(movePosition(arriveAndDepart, { id: "m_none", place: "p_none" }, DAY2)).toBe(2);

            // 單日旅程適用規則 3（而非規則 1 或 2）。
            const oneDaySplit = makeOneDayDoc([
                { id: "a", place: "p_tokyo", start: "09:00" },
                { id: "dep", transit: { mode: "flight", show: "depart", from: "HND", departTime: "12:00" }, start: "12:00" },
                { id: "arr", transit: { mode: "flight", show: "arrive", to: "CTS", arriveTime: "14:00" }, start: "14:00" },
                { id: "b", place: "p_sapporo", start: "16:00" },
            ]);
            expect(movePosition(oneDaySplit, { id: "m_ueno", place: "p_ueno" }, DAY1)).toBe(0);
            expect(movePosition(oneDaySplit, { id: "m_otaru", place: "p_otaru" }, DAY1)).toBe(4);
            expect(movePosition(oneDaySplit, { id: "m_during", place: "p_ueno", start: "13:00" }, DAY1)).toBe(3);
            expect(movePosition(oneDaySplit, { id: "m_after", place: "p_ueno", start: "18:00" }, DAY1)).toBe(4);
            expect(movePosition(oneDaySplit, { id: "m_none", place: "p_none" }, DAY1)).toBe(4);

            const oneDayBoth = makeOneDayDoc([
                { id: "a", place: "p_tokyo", start: "09:00" },
                {
                    id: "flt",
                    transit: { mode: "flight", show: "both", from: "HND", to: "CTS", departTime: "12:00", arriveTime: "14:00" },
                    start: "12:00",
                },
                { id: "b", place: "p_sapporo", start: "16:00" },
            ]);
            expect(movePosition(oneDayBoth, { id: "t_before", place: "p_ueno", start: "08:00" }, DAY1)).toBe(0);
            expect(movePosition(oneDayBoth, { id: "t_mid", place: "p_ueno", start: "15:00" }, DAY1)).toBe(2);
            expect(movePosition(oneDayBoth, { id: "t_after", place: "p_ueno", start: "18:00" }, DAY1)).toBe(3);
            expect(movePosition(oneDayBoth, { id: "m_none", place: "p_none" }, DAY1)).toBe(3);
        });

        it("Rule 4 blocks inserting after an overnight both flight on every day type", () => {
            // 第一天：[a, overnight both] 與 [降落, a, overnight both]。
            const day1Simple = makeThreeDayDoc({
                [DAY1]: [
                    { id: "a", place: "p_tokyo", start: "10:00" },
                    {
                        id: "flt",
                        transit: {
                            mode: "flight",
                            show: "both",
                            from: "NRT",
                            to: "TPE",
                            departDate: DAY1,
                            arriveDate: DAY2,
                            departTime: "23:00",
                            arriveTime: "02:00",
                        },
                        start: "23:00",
                    },
                ],
            });
            expect(movePosition(day1Simple, { id: "m_asakusa", place: "p_asakusa" }, DAY1)).toBe(1);
            expect(movePosition(day1Simple, { id: "m_shibuya", place: "p_shibuya" }, DAY1)).toBe(0);
            expect(movePosition(day1Simple, { id: "m_none", place: "p_none" }, DAY1)).toBe(1);
            expect(movePosition(day1Simple, { id: "m_early", place: "p_ueno", start: "08:00" }, DAY1)).toBe(0);
            expect(movePosition(day1Simple, { id: "m_late", place: "p_ueno", start: "23:30" }, DAY1)).toBe(1);

            const day1AfterArrive = makeThreeDayDoc({
                [DAY1]: [
                    { id: "arr", transit: { mode: "flight", show: "arrive", to: "HND", arriveTime: "08:00" }, start: "08:00" },
                    { id: "a", place: "p_tokyo", start: "12:00" },
                    {
                        id: "flt",
                        transit: {
                            mode: "flight",
                            show: "both",
                            from: "NRT",
                            to: "TPE",
                            departDate: DAY1,
                            arriveDate: DAY2,
                            departTime: "23:00",
                            arriveTime: "02:00",
                        },
                        start: "23:00",
                    },
                ],
            });
            expect(movePosition(day1AfterArrive, { id: "m_asakusa", place: "p_asakusa" }, DAY1)).toBe(2);
            expect(movePosition(day1AfterArrive, { id: "m_shibuya", place: "p_shibuya" }, DAY1)).toBe(1);
            expect(movePosition(day1AfterArrive, { id: "m_none", place: "p_none" }, DAY1)).toBe(2);
            expect(movePosition(day1AfterArrive, { id: "m_early", place: "p_ueno", start: "06:00" }, DAY1)).toBe(1);
            expect(movePosition(day1AfterArrive, { id: "m_late", place: "p_ueno", start: "23:30" }, DAY1)).toBe(2);

            // 中間日：[a, overnight both, b]。
            const day2 = makeThreeDayDoc({
                [DAY2]: [
                    { id: "a", place: "p_tokyo", start: "10:00" },
                    {
                        id: "flt",
                        transit: {
                            mode: "flight",
                            show: "both",
                            from: "NRT",
                            to: "CTS",
                            departDate: DAY2,
                            arriveDate: DAY3,
                            departTime: "23:00",
                            arriveTime: "01:00",
                        },
                        start: "23:00",
                    },
                    { id: "b", place: "p_sapporo", start: "09:00" },
                ],
            });
            expect(movePosition(day2, { id: "m_otaru", place: "p_otaru" }, DAY2)).toBeLessThanOrEqual(1);
            expect(movePosition(day2, { id: "m_none", place: "p_none" }, DAY2)).toBe(1);
            expect(movePosition(day2, { id: "m_early", place: "p_ueno", start: "08:00" }, DAY2)).toBe(0);
            expect(movePosition(day2, { id: "m_late", place: "p_ueno", start: "23:30" }, DAY2)).toBe(1);

            // 最後一天：[a, overnight both]。
            const day3 = makeThreeDayDoc({
                [DAY3]: [
                    { id: "a", place: "p_tokyo", start: "10:00" },
                    {
                        id: "flt",
                        transit: {
                            mode: "flight",
                            show: "both",
                            from: "NRT",
                            to: "TPE",
                            departDate: DAY3,
                            arriveDate: DAY4,
                            departTime: "23:00",
                            arriveTime: "02:00",
                        },
                        start: "23:00",
                    },
                ],
            });
            expect(movePosition(day3, { id: "m_asakusa", place: "p_asakusa" }, DAY3)).toBeLessThanOrEqual(1);
            expect(movePosition(day3, { id: "m_none", place: "p_none" }, DAY3)).toBe(1);
            expect(movePosition(day3, { id: "m_early", place: "p_ueno", start: "08:00" }, DAY3)).toBe(0);
            expect(movePosition(day3, { id: "m_late", place: "p_ueno", start: "23:30" }, DAY3)).toBe(1);

            // 單日旅程：[a, overnight both, b]。
            const oneDay = makeOneDayDoc([
                { id: "a", place: "p_tokyo", start: "10:00" },
                {
                    id: "flt",
                    transit: {
                        mode: "flight",
                        show: "both",
                        from: "NRT",
                        to: "CTS",
                        departDate: DAY1,
                        arriveDate: DAY2,
                        departTime: "23:00",
                        arriveTime: "01:00",
                    },
                    start: "23:00",
                },
                { id: "b", place: "p_sapporo", start: "09:00" },
            ]);
            expect(movePosition(oneDay, { id: "m_otaru", place: "p_otaru" }, DAY1)).toBeLessThanOrEqual(1);
            expect(movePosition(oneDay, { id: "m_none", place: "p_none" }, DAY1)).toBe(1);
            expect(movePosition(oneDay, { id: "m_early", place: "p_ueno", start: "08:00" }, DAY1)).toBe(0);
            expect(movePosition(oneDay, { id: "m_late", place: "p_ueno", start: "23:30" }, DAY1)).toBe(1);
        });
    });
});
