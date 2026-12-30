import { describe, expect, it } from "vitest";
import {
    backupToDraft,
    clearOf,
    detailToDraftParts,
    draftPartsToDetail,
    emptyDraft,
    formatCategoryPair,
    hotelToDraft,
    itemToDraft,
    parseCategoryPair,
    partAskName,
    patchToItemUpdate,
    poolEmptyDraft,
    poolEntryToDraft,
    resultToBackupDraft,
    resultToSubDraft,
    subToDraft,
} from "../src/design/itemPatch";
import type { Detail, Item } from "../src/design/types";

describe("itemPatch", () => {
    it("builds clear entries and parses category pairs", () => {
        expect(clearOf(" 入關 ", 60)).toEqual({ name: "入關", minutes: 60 });
        expect(clearOf("", 15)).toEqual({ name: "附屬", minutes: 15 });
        expect(clearOf("逛藥妝", 0)).toBeUndefined();

        expect(parseCategoryPair("景點・必去")).toEqual({ category: "景點", priority: "必去" });
        expect(parseCategoryPair("美食")).toEqual({ category: "美食", priority: "" });
        expect(parseCategoryPair("住宿")).toEqual({ category: "", priority: "" });
        expect(formatCategoryPair("購物", "想去")).toBe("購物・想去");
    });

    it("converts Item to draft and patches back across flexible, fixed, booked, endPinned, and flight modes", () => {
        const flex: Item = {
            id: "sensoji",
            time: "14:23",
            end: "15:53",
            name: "淺草寺",
            stayMin: 90,
            fixed: false,
            travel: { mode: "步行", minutes: 8 },
        };
        const flexDetail: Detail = {
            cat: "景點・必去",
            subs: [
                ["14:30", "天望甲板", 30, "建議日落前上去", { meet: "4F 入口", via: "官網" }, "景點"],
                ["", "伴手禮商店", 0, "買限定點心", null, "購物"],
            ],
            info: [["營業時間", "09:00–21:00"]],
            tips: [
                ["pitfall", "假日排隊較久"],
                ["info", "可先線上購票"],
            ],
            more: [["bell", "提醒", "提前 10 分鐘集合"]],
            backups: [["墨田水族館", "下雨時改去"]],
        };
        const dFlex = itemToDraft(flex, 0, "14:23", flexDetail);
        expect(dFlex.mode).toBe("edit");
        expect(dFlex.start).toBe("");
        expect(dFlex.autoStart).toBe("14:23");
        expect(dFlex.duration).toBe("90");
        expect(dFlex.end).toBe("");
        expect(dFlex.category).toBe("景點");
        expect(dFlex.priority).toBe("必去");
        expect(dFlex.subs).toHaveLength(2);
        expect(dFlex.subs[0]).toMatchObject({ time: "14:30", name: "天望甲板", meet: "4F 入口", via: "官網", category: "景點" });
        expect(dFlex.backups).toEqual([{ name: "墨田水族館", note: "下雨時改去" }]);
        expect(dFlex.info).toEqual([{ k: "營業時間", v: "09:00–21:00" }]);
        expect(dFlex.notes).toEqual([
            { kind: "pitfall", text: "假日排隊較久" },
            { kind: "info", text: "可先線上購票" },
            { kind: "remind", text: "提前 10 分鐘集合" },
        ]);

        const pFixed = patchToItemUpdate(
            flex,
            {
                dayIndex: 0,
                name: "淺草寺",
                start: "08:23",
                booked: true,
                hold: 15,
                end: "",
                duration: 45,
                queue: 20,
                lead: 10,
                clearName: "買御守",
                clearMin: 10,
                category: "景點",
                priority: "必去",
                subs: [
                    { time: "08:30", name: "本堂", stay: 0, note: "參觀", category: "景點", meet: "正門", via: "現場" },
                    { time: "", name: "", stay: 0, note: "空白列應濾除", category: "景點", meet: "", via: "" },
                ],
                backups: [{ name: "仲見世通", note: "提早結束" }],
                info: [{ k: "地址", v: "東京都台東區" }, { k: "門票", v: "  " }],
                notes: [
                    { kind: "food", text: "門前炸肉餅好吃" },
                    { kind: "remind", text: "帶現金" },
                    { kind: "info", text: "" },
                ],
            },
            "14:23",
        );
        expect(pFixed.time).toBe("08:23");
        expect(pFixed.end).toBe("09:08");
        expect(pFixed.fixed).toBe(true);
        expect(pFixed.pinned).toBe(false);
        expect(pFixed.hold).toBe(15);
        expect(pFixed.queueMin).toBe(20);
        expect(pFixed.stayMin).toBe(45);
        expect(pFixed.leadMin).toBeUndefined();
        expect(pFixed.clear).toBeUndefined();
        expect(pFixed.detail).toEqual({
            cat: "景點・必去",
            subs: [["08:30", "本堂", 0, "參觀", { meet: "正門", via: "現場" }, "景點"]],
            backups: [["仲見世通", "提早結束"]],
            info: [["地址", "東京都台東區"]],
            tips: [["food", "門前炸肉餅好吃"]],
            more: [["bell", "提醒", "帶現金"]],
        });

        const pEnd = patchToItemUpdate(
            flex,
            {
                dayIndex: 0,
                name: "淺草寺",
                start: "",
                booked: false,
                end: "16:23",
                category: "景點",
                priority: "",
            },
            "14:23",
        );
        expect(pEnd.time).toBe("");
        expect(pEnd.end).toBe("16:23");
        expect(pEnd.endPinned).toBe(true);
        expect(pEnd.fixed).toBe(false);
        expect(pEnd.pinned).toBe(false);
        expect(pEnd.queueMin).toBeUndefined();
        expect(pEnd.stayMin).toBe(120);

        const flight: Item = {
            id: "nrt",
            transit: { mode: "flight", show: "arrive", to: "NRT", toTerminal: "T2", arriveTime: "12:00" },
            time: "12:00",
            end: "",
            name: "成田機場第 2 航廈",
            place: "成田機場第 2 航廈",
            clear: { name: "入關", minutes: 60 },
            fixed: true,
        };
        const dFlight = itemToDraft(flight, 0, "12:00");
        expect(dFlight.mode).toBe("transit");
        expect(dFlight.transitMode).toBe("flight");
        expect(dFlight.transitShow).toBe("arrive");
        expect(dFlight.start).toBe("12:00");
        expect(dFlight.clearName).toBe("入關");
        expect(dFlight.clearMin).toBe("60");

        const pFlight = patchToItemUpdate(
            flight,
            {
                dayIndex: 3,
                name: "羽田機場",
                start: "14:00",
                booked: false,
                end: "",
                lead: 120,
                category: "",
                priority: "",
                transit: { mode: "flight", show: "depart", from: "HND", departTime: "14:00" },
            },
            "14:00",
        );
        expect(pFlight.transit).toMatchObject({ mode: "flight", show: "depart", from: "HND", departTime: "14:00" });
        expect(pFlight.fixed).toBe(false);
        expect(pFlight.pinned).toBe(true);
        expect(pFlight.leadMin).toBe(120);
        expect(pFlight.clear).toBeUndefined();
    });

    it("round-trips hotel details and skips blank entries in draftPartsToDetail", () => {
        const h = hotelToDraft("hotel-am", 1, "淺草站前飯店", "09:00", true, {
            cat: "住宿",
            subs: [],
            info: [["入住", "15:00"]],
            tips: [["info", "可寄放行李"]],
            more: [["bell", "提醒", "記得拿收據"]],
        });
        expect(h.mode).toBe("hotel-am");
        expect(h.start).toBe("09:00");
        expect(h.checkout).toBe(true);
        expect(h.info).toEqual([{ k: "入住", v: "15:00" }]);
        expect(h.notes).toEqual([
            { kind: "info", text: "可寄放行李" },
            { kind: "remind", text: "記得拿收據" },
        ]);

        const parts = detailToDraftParts(undefined);
        expect(parts).toEqual({ subs: [], backups: [], info: [], notes: [] });

        const built = draftPartsToDetail("美食", {
            subs: [{ time: "", name: "  ", stay: 0, note: "", category: "", meet: "", via: "" }],
            backups: [{ name: "  ", note: "忽略" }],
            info: [{ k: "", v: "24 小時" }],
            notes: [{ kind: "pitfall", text: "   " }],
        });
        expect(built).toEqual({
            cat: "美食",
            subs: [],
            backups: [],
            info: [["其他", "24 小時"]],
            tips: [],
            more: [],
        });

        const c = emptyDraft(2, "15:50");
        expect(c.mode).toBe("create");
        expect(c.autoStart).toBe("15:50");
        expect(c.start).toBe("");
        expect(c.duration).toBe("60");
        expect(c.subs).toEqual([]);
        expect(c.backups).toEqual([]);
        expect(c.info).toEqual([]);
        expect(c.notes).toEqual([]);
    });

    it("converts sub-items and backups between detail parts and editor drafts", () => {
        const sNew = subToDraft(null);
        expect(sNew.mode).toBe("sub-create");
        expect(sNew.category).toBe("景點");
        expect(sNew.booked).toBe(false);

        const sEdit = subToDraft({
            time: "16:38",
            name: "天望甲板 350 m",
            stay: 60,
            note: "日落前後景色最好",
            category: "景點",
            meet: "4F 售票處",
            via: "官網",
        });
        expect(sEdit.mode).toBe("sub-edit");
        expect(sEdit.start).toBe("16:38");
        expect(sEdit.duration).toBe("60");
        expect(sEdit.booked).toBe(true);
        expect(sEdit.note).toBe("日落前後景色最好");
        expect(sEdit.meet).toBe("4F 售票處");
        expect(sEdit.via).toBe("官網");

        const sEnd = resultToSubDraft({
            dayIndex: 0,
            name: "天望迴廊",
            start: "17:00",
            booked: false,
            end: "17:45",
            category: "景點",
            priority: "",
            note: "高空風景",
            meet: "",
            via: "",
        });
        expect(sEnd).toEqual({
            time: "17:00",
            name: "天望迴廊",
            stay: 45,
            note: "高空風景",
            category: "景點",
            meet: "",
            via: "",
        });

        const sBooked = resultToSubDraft({
            dayIndex: 0,
            name: "天望甲板",
            start: "",
            booked: false,
            end: "",
            duration: 90,
            category: "美食",
            priority: "",
            note: "",
            meet: "B1 入口",
            via: "Klook",
        });
        expect(sBooked).toEqual({
            time: "",
            name: "天望甲板",
            stay: 90,
            note: "",
            category: "美食",
            meet: "B1 入口",
            via: "Klook",
        });

        const bNew = backupToDraft(null);
        expect(bNew.mode).toBe("backup-create");
        expect(bNew.duration).toBe("");
        expect(bNew.category).toBe("");

        const bDraft = backupToDraft({ name: "墨田水族館", note: "下雨時", category: "景點", stay: 90 });
        expect(bDraft.mode).toBe("backup-edit");
        expect(bDraft.duration).toBe("90");
        expect(bDraft.category).toBe("景點");
        expect(bDraft.note).toBe("下雨時");

        const bRes = resultToBackupDraft({
            dayIndex: 0,
            name: "東武博物館",
            start: "",
            booked: false,
            end: "",
            duration: 45,
            category: "景點",
            priority: "",
            note: "雨天方案",
        });
        expect(bRes).toEqual({
            name: "東武博物館",
            note: "雨天方案",
            category: "景點",
            stay: 45,
        });

        const roundTrip = draftPartsToDetail("景點", { backups: [bRes] });
        expect(roundTrip.backups).toEqual([["東武博物館", "雨天方案", "景點", 45]]);
        expect(detailToDraftParts(roundTrip).backups).toEqual([bRes]);
    });

    it("creates blank and prefilled drafts for pool place create and edit modes", () => {
        const blank = poolEmptyDraft();
        expect(blank.mode).toBe("pool-create");
        expect(blank.name).toBe("");
        expect(blank.start).toBe("");
        expect(blank.end).toBe("");
        expect(blank.booked).toBe(false);
        expect(blank.info).toEqual([]);
        expect(blank.notes).toEqual([]);

        const edited = poolEntryToDraft({
            name: "新宿御苑",
            duration: 90,
            queue: 15,
            leadTime: 10,
            category: "景點",
            priority: "必去",
            info: [{ k: "地址", v: "東京都新宿區內藤町 11" }],
            notes: [{ kind: "remind", text: "記得帶學生證" }],
        });
        expect(edited.mode).toBe("pool-edit");
        expect(edited.name).toBe("新宿御苑");
        expect(edited.duration).toBe("90");
        expect(edited.queue).toBe("15");
        expect(edited.lead).toBe("");
        expect(edited.category).toBe("景點");
        expect(edited.priority).toBe("必去");
        expect(edited.info).toEqual([{ k: "地址", v: "東京都新宿區內藤町 11" }]);
        expect(edited.notes).toEqual([{ kind: "remind", text: "記得帶學生證" }]);
    });

    it("刪除子行程和備案前的確認：整列空白時不用問，有內容但是沒有名稱時不寫名稱", () => {
        const sub = { time: "", name: "", stay: 0, note: "", category: "", meet: "", via: "" };
        expect(partAskName(undefined)).toBeUndefined();
        expect(partAskName(sub)).toBeUndefined();
        expect(partAskName({ ...sub, _id: 3 } as typeof sub)).toBeUndefined();
        expect(partAskName({ ...sub, name: " 雷門 " })).toBe("雷門");
        expect(partAskName({ ...sub, note: "拍照" })).toBe("");
        expect(partAskName({ ...sub, stay: 10 })).toBe("");
        expect(partAskName({ name: "", note: "" })).toBeUndefined();
    });
});
