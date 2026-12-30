import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { TripDoc } from "../src/lib/schema";
import { LOCAL_ORIGIN, readDoc } from "../src/lib/ops";
import { importPlain, indexIn, list, rootMap } from "../src/lib/ydoc";
import { designSampleDoc, docToDesignView } from "../src/design/docAdapter";
import { transitEmptyDraft } from "../src/design/itemPatch";
import {
    applyCreateStayInDoc,
    applyDeleteStayInDoc,
    applyUpdateStayInDoc,
} from "../src/design/stayOps";
import { StayForm } from "../src/design/stayForm.svelte";
import {
    stayDateOptions,
    stayEmptyDraft,
    stayNightCount,
    stayToDraft,
    type StayEditorResult,
} from "../src/design/stayPatch";
import { newReminders, tripReminders } from "../src/design/stayNotice";
import { buildDay } from "../src/design/timeline";

function makeIdGen() {
    let n = 0;
    return (prefix: string) => `${prefix}-${++n}`;
}

function makeBlankThreeDayDoc(): Y.Doc {
    const ydoc = new Y.Doc();
    importPlain(ydoc, {
        schemaVersion: 2,
        trip: {
            title: "京都三日遊",
            start: "2027-04-01",
            end: "2027-04-03",
            timezone: "Asia/Tokyo",
            currency: "JPY",
            rates: {},
            dayStart: "09:00",
        },
        members: [],
        places: [],
        pool: [],
        stays: [],
        bookings: [],
        days: [
            {
                date: "2027-04-01",
                items: [
                    {
                        id: "dep-fl",
                        title: "關西機場第 1 航廈",
                        transit: { mode: "flight", show: "depart", from: "KIX", fromTerminal: "T1", departDate: "2027-04-01", departTime: "18:00" },
                        start: "18:00",
                        duration: 0,
                        leadTime: 150,
                        category: "transport",
                    },
                ],
            },
            { date: "2027-04-02", items: [] },
            { date: "2027-04-03", items: [] },
        ],
        expenses: [],
        settlement: { currency: "JPY", byCurrency: false, paid: [] },
    });
    return ydoc;
}

describe("flight and stay helpers", () => {
    it("creates expected transitEmptyDraft defaults for arrive, depart, and both", () => {
        const arr = transitEmptyDraft(0, "flight", "2027-04-01", "arrive");
        expect(arr.mode).toBe("transit-create");
        expect(arr.dayIndex).toBe(0);
        expect(arr.transitMode).toBe("flight");
        expect(arr.transitShow).toBe("arrive");
        expect(arr.start).toBe("12:00");
        expect(arr.booked).toBe(true);
        expect(arr.clearName).toBe("入關");
        expect(arr.clearMin).toBe("60");
        expect(arr.lead).toBe("150");

        const dep = transitEmptyDraft(2, "flight", "2027-04-03", "depart");
        expect(dep.mode).toBe("transit-create");
        expect(dep.dayIndex).toBe(2);
        expect(dep.transitShow).toBe("depart");
        expect(dep.start).toBe("18:00");
        expect(dep.booked).toBe(false);

        const rail = transitEmptyDraft(1, "shinkansen", "2027-04-02", "both");
        expect(rail.transitMode).toBe("shinkansen");
        expect(rail.transitShow).toBe("both");
        expect(rail.departTime).toBe("10:00");
        expect(rail.arriveTime).toBe("12:00");
        expect(rail.lead).toBe("15");
    });

    it("computes stayEmptyDraft, stayToDraft, stayDateOptions, and stayNightCount", () => {
        const days = [
            { date: "2027-04-01" },
            { date: "2027-04-02" },
            { date: "2027-04-03" },
        ];
        expect(stayEmptyDraft(days, 0)).toMatchObject({
            mode: "create",
            checkInDate: "2027-04-01",
            checkOutDate: "2027-04-02",
            checkInTime: "15:00",
            checkOutTime: "11:00",
        });
        expect(stayEmptyDraft(days, 2)).toMatchObject({
            checkInDate: "2027-04-02",
            checkOutDate: "2027-04-03",
        });
        expect(stayEmptyDraft([{ date: "2027-04-01" }], 0)).toMatchObject({
            checkInDate: "2027-04-01",
            checkOutDate: "2027-04-02",
        });

        const draft = stayToDraft(
            {
                id: "s_1",
                place: "p_1",
                checkIn: { date: "2027-04-01", time: "15:00" },
                checkOut: { date: "2027-04-03", time: "10:00" },
                plannedCheckIn: "14:00",
                luggage: { before: true, after: false },
            },
            {
                id: "p_1",
                name: "京都站前飯店",
                category: "hotel",
                address: "京都府京都市下京區",
                info: [{ k: "訂單", v: "KY-101" }],
                tips: [{ kind: "reminder", text: "帶護照" }],
            },
        );
        expect(draft.name).toBe("京都站前飯店");
        expect(draft.luggageBefore).toBe(true);
        expect(draft.luggageAfter).toBe(false);
        expect(draft.info).toEqual([
            { k: "地址", v: "京都府京都市下京區" },
            { k: "訂單", v: "KY-101" },
        ]);
        expect(draft.notes).toEqual([{ kind: "remind", text: "帶護照" }]);

        const oneDayOpts = stayDateOptions([{ n: "D1", label: "4/1（四）", date: "2027-04-01" }], "2027-04-01", "2027-04-02");
        expect(oneDayOpts.checkIn).toHaveLength(1);
        expect(oneDayOpts.checkOut.map((o) => o.value)).toEqual(["2027-04-01", "2027-04-02"]);

        const outOfRangeOpts = stayDateOptions(
            [
                { n: "D1", label: "4/1（四）", date: "2027-04-01" },
                { n: "D2", label: "4/2（五）", date: "2027-04-02" },
            ],
            "2027-03-31",
            "2027-04-04",
        );
        expect(outOfRangeOpts.checkIn[0].value).toBe("2027-03-31");
        expect(outOfRangeOpts.checkOut[outOfRangeOpts.checkOut.length - 1].value).toBe("2027-04-04");

        expect(stayNightCount("2027-04-01", "2027-04-03")).toBe(2);
        expect(stayNightCount("2027-04-02", "2027-04-02")).toBe(0);
    });

    it("StayForm manages validation, dirty state, place lookup, info/notes, and check-in date adjustment", () => {
        const days = [
            { n: "D1", label: "4/1（四）", date: "2027-04-01" },
            { n: "D2", label: "4/2（五）", date: "2027-04-02" },
            { n: "D3", label: "4/3（六）", date: "2027-04-03" },
        ];
        const opts = stayDateOptions(days, "2027-04-01", "2027-04-02");
        const f = new StayForm(stayEmptyDraft(days, 0));
        expect(f.isCreate).toBe(true);
        expect(f.dirty).toBe(false);
        expect(f.valid).toBe(false);
        expect(f.nameInvalid).toBe(false);
        expect(f.datesValid).toBe(true);
        expect(f.timesValid).toBe(true);

        // Blank info row does not trigger dirty
        const infoId1 = f.add("info");
        expect(f.info.find((x) => x._id === infoId1)?.k).toBe("地址");
        expect(f.dirty).toBe(false);

        f.attention++;
        expect(f.nameInvalid).toBe(true);
        f.applyPlace({ googlePlaceId: "gp-stay", name: "河原町飯店", address: "京都市中京區", openHours: "24h" });
        expect(f.nameInvalid).toBe(false);
        expect(f.dirty).toBe(true);
        expect(f.valid).toBe(true);
        expect(f.info.find((x) => x.k === "地址")?.v).toBe("京都市中京區");
        const infoId2 = f.add("info");
        expect(f.info.find((x) => x._id === infoId2)?.k).toBe("訂單");
        const noteId = f.add("notes");
        f.notes.find((x) => x._id === noteId)!.text = "可寄放行李";
        f.remove("info", infoId2);

        // Moving check-in past check-out advances check-out
        f.setCheckInDate("2027-04-02", opts.checkOut);
        expect(f.checkInDate).toBe("2027-04-02");
        expect(f.checkOutDate).toBe("2027-04-03");

        // Invalid time blocks save
        f.checkInTime = "29:99";
        expect(f.checkInTimeValid).toBe(false);
        expect(f.timesValid).toBe(false);
        expect(f.valid).toBe(false);
        f.checkInTime = "15:00";
        expect(f.valid).toBe(true);

        // Editing name clears resolved place
        f.name = "自訂飯店名";
        expect(f.place).toBeUndefined();
        expect(f.result()).toMatchObject({
            name: "自訂飯店名",
            checkInDate: "2027-04-02",
            checkOutDate: "2027-04-03",
            checkInTime: "15:00",
            checkOutTime: "11:00",
            notes: [{ kind: "info", text: "可寄放行李" }],
        });
    });
});

describe("stayOps pure Yjs mutations", () => {
    it("creates a multi-night stay with only checkin item and renders morning/evening anchors", () => {
        const ydoc = makeBlankThreeDayDoc();
        const idGen = makeIdGen();
        const res: StayEditorResult = {
            name: "河原町飯店",
            checkInDate: "2027-04-01",
            checkInTime: "15:00",
            checkOutDate: "2027-04-03",
            checkOutTime: "11:00",
            plannedCheckIn: "14:30",
            plannedCheckOut: "",
            luggageBefore: true,
            luggageAfter: false,
            info: [{ k: "地址", v: "京都市中京區" }],
            notes: [],
        };

        const mut = applyCreateStayInDoc(ydoc, res, idGen);
        const doc = readDoc(ydoc);
        expect(TripDoc.safeParse(doc).success).toBe(true);
        expect(doc.stays).toHaveLength(1);
        expect(doc.stays[0].id).toBe(mut.stayId);
        expect(doc.places.find((p) => p.id === doc.stays[0].place)).toMatchObject({
            name: "河原町飯店",
            category: "hotel",
            address: "京都市中京區",
        });

        // 入住項目排在起飛班機之前，且不會建立重複的 kind: "checkout" 項目
        expect(doc.days[0].items.map((x) => x.kind ?? x.transit?.show)).toEqual(["checkin", "depart"]);
        const allCheckouts = doc.days.flatMap((d) => d.items.filter((x) => x.kind === "checkout"));
        expect(allCheckouts).toHaveLength(0);

        const view = docToDesignView(doc);
        expect(view.days[0].back?.name).toBe("河原町飯店");
        expect(view.days[1].start?.name).toBe("河原町飯店");
        expect(view.days[1].back?.name).toBe("河原町飯店");
        expect(view.days[2].start?.name).toBe("河原町飯店");

        const d2Blocks = buildDay(view.days[1], () => () => {}, { late: {}, toggleLate: () => {} }, false).blocks;
        const d3Blocks = buildDay(view.days[2], () => () => {}, { late: {}, toggleLate: () => {} }, true).blocks;
        expect(d2Blocks[0].rows[0].name).toBe("河原町飯店");
        expect(d2Blocks[0].rows[0].meta).toContain("出發");
        expect(d3Blocks[0].rows[0].name).toBe("河原町飯店");
        expect(d3Blocks[0].rows[0].meta).toContain("退房");
        expect(d3Blocks[0].rows[1].name).toBe("辦理退房 15 分");
    });

    it("updates stay hotel name/dates, resets unpinned travels, and keeps pinned back travel", () => {
        const ydoc = new Y.Doc();
        importPlain(ydoc, designSampleDoc());
        const idGen = makeIdGen();

        // 將 D1 回飯店交通設為手動鎖定
        const day0 = list(rootMap(ydoc), "days").get(0);
        const origBack = day0.get("back") as Record<string, unknown>;
        day0.set("back", {
            ...origBack,
            travel: { mode: "transit", minutes: 42, pinned: true, key: "東京晴空塔→淺草站前飯店" },
        });

        const mut = applyUpdateStayInDoc(
            ydoc,
            "s1",
            {
                name: "淺草雷門新飯店",
                checkInDate: "2027-03-02",
                checkInTime: "15:00",
                checkOutDate: "2027-03-03",
                checkOutTime: "10:00",
                plannedCheckIn: "14:00",
                plannedCheckOut: "",
                luggageBefore: true,
                luggageAfter: true,
                info: [{ k: "地址", v: "東京都台東區雷門 1-2-3" }],
                notes: [],
            },
            idGen,
        );
        expect(mut).not.toBeNull();
        expect(mut?.touchedDays).toEqual([0, 1, 2]);

        const doc = readDoc(ydoc);
        // s1 改為 D2 入住：D1 原本的 in1 移至 D2，D1 back 清除，D2/D3 改顯示新飯店
        expect(doc.days[0].items.some((x) => x.stay === "s1")).toBe(false);
        expect(doc.days[0].back).toBeUndefined();
        const movedIn = doc.days[1].items.find((x) => x.stay === "s1" && x.kind === "checkin");
        expect(movedIn).toBeDefined();
        expect(doc.days[1].startPlace).toBeUndefined();
        expect(doc.days[1].back?.place).toBe(doc.stays.find((s) => s.id === "s1")?.place);
        // D2 back 原本未鎖定，更新地點後應重設掉舊 minutes
        expect(doc.days[1].back?.travel?.minutes).toBeUndefined();

        const view = docToDesignView(doc);
        expect(view.days[1].start).toBeUndefined();
        expect(view.days[1].back?.name).toBe("淺草雷門新飯店");
        expect(view.days[2].start?.name).toBe("淺草雷門新飯店");
        expect(view.days[2].start?.time).toBe("10:00");
        // 驗證未更動日期的情況下，手動鎖定的 back.travel 會被保留
        const ydoc2 = new Y.Doc();
        importPlain(ydoc2, designSampleDoc());
        const d0 = list(rootMap(ydoc2), "days").get(0);
        const ob = d0.get("back") as Record<string, unknown>;
        d0.set("back", {
            ...ob,
            travel: { mode: "transit", minutes: 42, pinned: true, key: "東京晴空塔→淺草站前飯店" },
        });
        applyUpdateStayInDoc(
            ydoc2,
            "s1",
            {
                name: "淺草雷門新飯店",
                checkInDate: "2027-03-01",
                checkInTime: "15:00",
                checkOutDate: "2027-03-03",
                checkOutTime: "11:00",
                plannedCheckIn: "14:00",
                plannedCheckOut: "11:00",
                luggageBefore: true,
                luggageAfter: true,
                info: [{ k: "地址", v: "東京都台東區雷門 1-2-3" }],
                notes: [],
            },
            makeIdGen(),
        );
        const doc2 = readDoc(ydoc2);
        expect(doc2.days[0].back?.travel?.pinned).toBe(true);
        expect(doc2.days[0].back?.travel?.minutes).toBe(42);
    });

    it("deletes stay, checkin item, and stale day-level hotel references", () => {
        const ydoc = new Y.Doc();
        importPlain(ydoc, designSampleDoc());
        const mut = applyDeleteStayInDoc(ydoc, "s1");
        expect(mut?.stayId).toBe("s1");

        const doc = readDoc(ydoc);
        expect(doc.stays.some((s) => s.id === "s1")).toBe(false);
        expect(doc.days.flatMap((d) => d.items).some((x) => x.stay === "s1")).toBe(false);
        expect(doc.days[0].back).toBeUndefined();
        expect(doc.days[1].startPlace).toBeUndefined();
        expect(doc.days[1].back).toBeUndefined();
        expect(doc.days[2].startPlace).toBeUndefined();

        const view = docToDesignView(doc);
        expect(view.days[0].back).toBeUndefined();
        expect(view.days[1].start).toBeUndefined();
        expect(view.days[1].back).toBeUndefined();
        expect(view.days[2].start).toBeUndefined();
    });

    it("supports single-step UndoManager undo/redo for create, update, and delete stay", () => {
        const ydoc = makeBlankThreeDayDoc();
        const um = new Y.UndoManager([rootMap(ydoc)], { trackedOrigins: new Set([LOCAL_ORIGIN]) });
        const idGen = makeIdGen();

        let createdId = "";
        ydoc.transact(() => {
            createdId = applyCreateStayInDoc(
                ydoc,
                {
                    name: "測試飯店",
                    checkInDate: "2027-04-01",
                    checkInTime: "15:00",
                    checkOutDate: "2027-04-03",
                    checkOutTime: "11:00",
                    plannedCheckIn: "",
                    plannedCheckOut: "",
                    luggageBefore: false,
                    luggageAfter: false,
                    info: [],
                    notes: [],
                },
                idGen,
            ).stayId;
        }, LOCAL_ORIGIN);
        um.stopCapturing();
        expect(readDoc(ydoc).stays).toHaveLength(1);
        expect(readDoc(ydoc).days[0].items.some((x) => x.kind === "checkin")).toBe(true);

        um.undo();
        expect(readDoc(ydoc).stays).toHaveLength(0);
        expect(readDoc(ydoc).days[0].items.some((x) => x.kind === "checkin")).toBe(false);

        um.redo();
        expect(readDoc(ydoc).stays).toHaveLength(1);
        expect(readDoc(ydoc).stays[0].id).toBe(createdId);
        expect(readDoc(ydoc).days[0].items.some((x) => x.kind === "checkin")).toBe(true);

        // Update 1-step undo/redo
        ydoc.transact(() => {
            applyUpdateStayInDoc(
                ydoc,
                createdId,
                {
                    name: "更新後飯店",
                    checkInDate: "2027-04-01",
                    checkInTime: "16:00",
                    checkOutDate: "2027-04-02",
                    checkOutTime: "10:00",
                    plannedCheckIn: "",
                    plannedCheckOut: "",
                    luggageBefore: true,
                    luggageAfter: false,
                    info: [],
                    notes: [],
                },
                idGen,
            );
        }, LOCAL_ORIGIN);
        um.stopCapturing();
        expect(readDoc(ydoc).stays[0].checkOut.date).toBe("2027-04-02");

        um.undo();
        expect(readDoc(ydoc).stays[0].checkOut.date).toBe("2027-04-03");
        um.redo();
        expect(readDoc(ydoc).stays[0].checkOut.date).toBe("2027-04-02");

        // Delete 1-step undo/redo
        ydoc.transact(() => {
            applyDeleteStayInDoc(ydoc, createdId);
        }, LOCAL_ORIGIN);
        um.stopCapturing();
        expect(readDoc(ydoc).stays).toHaveLength(0);

        um.undo();
        expect(readDoc(ydoc).stays).toHaveLength(1);
        expect(indexIn(list(rootMap(ydoc), "stays"), createdId)).toBe(0);
    });
});

describe("住宿的提醒", () => {
    const sample = () => structuredClone(designSampleDoc());

    it("列出沒有安排住宿的晚上和日期重疊的飯店", () => {
        const doc = sample();
        expect(tripReminders(doc)).toEqual([]);
        const [first, second] = doc.stays;
        expect(tripReminders({ ...doc, stays: [first] })).toEqual(["尚有 2 晚未安排住宿：D3 3/3、D4 3/4"]);
        expect(tripReminders({ ...doc, stays: [first, { ...second, checkIn: { ...second.checkIn, date: "2027-03-02" } }] })).toEqual([
            "「淺草站前飯店」和「新宿東口飯店」的住宿日期重疊",
        ]);
    });

    it("只回傳修改後才出現的提醒", () => {
        let doc = sample();
        const change = (patch: object) => () => {
            doc = { ...doc, stays: [{ ...doc.stays[0], ...patch }, ...doc.stays.slice(1)] };
        };
        const { checkOut } = doc.stays[0];
        const late = newReminders(() => doc, change({ plannedCheckOut: "23:00" }));
        expect(late).toHaveLength(1);
        expect(late[0]).toContain("23:00");
        expect(newReminders(() => doc, change({ luggage: { before: true } }))).toEqual([]);
        expect(newReminders(() => doc, change({ plannedCheckOut: undefined, checkOut }))).toEqual([]);
    });

    it("預計入住比入住時間早是表單的錯誤，不是提醒", () => {
        const doc = sample();
        const early = { ...doc, stays: [{ ...doc.stays[0], plannedCheckIn: "10:00" }, ...doc.stays.slice(1)] };
        expect(tripReminders(early)).toEqual([]);
        expect(TripDoc.safeParse(early).success).toBe(true);
    });
});

describe("預計入住時間", () => {
    const form = (checkInTime: string, plannedCheckIn: string) => {
        const doc = designSampleDoc();
        const f = new StayForm(stayToDraft(doc.stays[0], doc.places.find((p) => p.id === doc.stays[0].place)));
        f.checkInTime = checkInTime;
        f.plannedCheckIn = plannedCheckIn;
        return f;
    };

    it("早於入住時間時不能儲存", () => {
        for (const [checkIn, planned] of [["15:00", "14:59"], ["15:00", "06:00"], ["", "14:00"]]) {
            const f = form(checkIn, planned);
            expect([checkIn, planned, f.plannedInEarly, f.valid]).toEqual([checkIn, planned, true, false]);
        }
    });

    it("等於或晚於入住時間、沒有填寫、過了半夜才到時可以儲存", () => {
        for (const [checkIn, planned] of [["15:00", "15:00"], ["15:00", "22:30"], ["15:00", ""], ["15:00", "00:30"], ["15:00", "05:59"], ["", "15:00"]]) {
            const f = form(checkIn, planned);
            expect([checkIn, planned, f.plannedInEarly, f.valid]).toEqual([checkIn, planned, false, true]);
        }
    });

    it("時間格式錯誤時只算格式的錯誤", () => {
        const f = form("15:00", "99:99");
        expect([f.plannedInEarly, f.plannedInValid, f.valid]).toEqual([false, false, false]);
    });

    it("範例行程的預計入住時間都符合規則", () => {
        for (const s of designSampleDoc().stays) expect(new StayForm(stayToDraft(s)).plannedInEarly).toBe(false);
    });
});
