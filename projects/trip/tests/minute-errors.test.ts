import { describe, expect, it } from "vitest";
import { minutesOk } from "@toolbox/shared/ui/numberInput";
import { shownMinutes, type ItemEditorDraft, type ItemEditorMode } from "../src/design/itemPatch";
import { linkMinutesOk, type TravelLinkDraft } from "../src/design/travelPatch";
import { exclusiveField } from "../src/design/ui/exclusiveField";

const BAD = ["a", "-5", "1.5", "1e3"];

describe("表單的分鐘欄位", () => {
    const shown = (mode: ItemEditorMode, x: Partial<ItemEditorDraft> = {}) =>
        shownMinutes({ mode, start: "14:30", booked: true, duration: "停留", queue: "等候", lead: "提前", hold: "保留", clearMin: "結束後", ...x });

    it("只檢查畫面上有的欄位", () => {
        for (const mode of ["create", "edit"] as const) {
            expect(shown(mode)).toEqual(["停留", "等候", "保留"]);
            expect(shown(mode, { booked: false })).toEqual(["停留", "等候"]);
            expect(shown(mode, { start: "" })).toEqual(["停留", "等候"]);
        }
        for (const mode of ["pool-create", "pool-edit"] as const) expect(shown(mode)).toEqual(["停留", "等候"]);
        for (const mode of ["sub-create", "sub-edit", "backup-create", "backup-edit"] as const) expect(shown(mode)).toEqual(["停留"]);
        for (const mode of ["transit", "transit-create"] as const) {
            expect([
                shown(mode, { transitMode: "flight", transitShow: "arrive" }),
                shown(mode, { transitMode: "flight", transitShow: "depart" }),
                shown(mode, { transitMode: "flight", transitShow: "both" }),
                shown(mode, { transitMode: "shinkansen", transitShow: "both" }),
                shown(mode, { transitMode: "ferry", transitShow: "both" }),
            ]).toEqual([["結束後"], ["提前"], ["提前", "結束後"], ["提前"], ["提前", "結束後"]]);
        }
        for (const mode of ["hotel-am", "hotel-pm"] as const) expect(shown(mode)).toEqual([]);
    });

    it("轉乘時間：直通運轉和步行沒有這個欄位", () => {
        const link = (minutes: string, kind: TravelLinkDraft["kind"] = "transfer") => ({ kind, station: "", minutes });
        for (const bad of BAD) expect(linkMinutesOk("電車", "地鐵", link(bad))).toBe(false);
        expect([linkMinutesOk("電車", "地鐵", link("")), linkMinutesOk("電車", "地鐵", link("5"))]).toEqual([true, true]);
        expect([linkMinutesOk("電車", "地鐵", link("a", "direct")), linkMinutesOk("步行", "地鐵", link("a"))]).toEqual([true, true]);
        // 電車和公車之間不能直通運轉，所以畫面上是轉乘時間
        expect(linkMinutesOk("電車", "公車", link("a", "direct"))).toBe(false);
    });
});

describe("結束時間和停留時間只留一個", () => {
    // 在停留時間打字，結束時間原本是 16:00；最後一個是離開欄位時的內容
    const typing = (...texts: string[]) => {
        const exclusive = exclusiveField();
        let end = "16:00";
        const steps = texts.map((v, i) => (end = exclusive(end, !!v && minutesOk(v), i === texts.length - 1)));
        return { end, steps, exclusive };
    };

    it("輸入正確的停留時間，清空結束時間", () => expect(typing("7", "75", "75").steps).toEqual(["", "", ""]));
    it.each([
        ["a", ["a", "a"]],
        ["-5", ["-", "-5", "-5"]],
        ["1.5", ["1", "1.", "1.5", "1.5"]],
        ["打了又刪掉", ["9", ""]],
    ])("%s：結束時間還在", (_name, texts) => expect(typing(...texts).end).toBe("16:00"));
    it("改正之後，清空結束時間", () => expect(typing("1", "1.5", "1", "15", "15").steps).toEqual(["", "16:00", "", "", ""]));
    it("離開欄位之後，不再放回之前清空的內容", () => expect(typing("75", "75").exclusive("", false)).toBe(""));
});
