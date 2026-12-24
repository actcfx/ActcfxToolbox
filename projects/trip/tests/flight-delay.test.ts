import { describe, expect, it } from "vitest";
import { designSampleDoc, docToDesignView, itemResultToDocPatch } from "../src/design/docAdapter";
import { itemToDraft, type ItemEditorResult } from "../src/design/itemPatch";
import { buildDay, detailOf } from "../src/design/timeline";

/** 範例行程加上延誤：第 1 天抵達（12:00 降落）、第 5 天出發（11:00 起飛，提前 150 分到，原本會晚 15 分） */
function delayed({ arrive = 0, depart = 0 }) {
    const doc = designSampleDoc();
    if (arrive) doc.days[0].items.find((x) => x.flight === "arrive")!.delay = arrive;
    if (depart) doc.days[4].items.find((x) => x.flight === "depart")!.delay = depart;
    return docToDesignView(doc);
}
const rowsOf = (view: ReturnType<typeof delayed>, di: number) =>
    buildDay(view.days[di], () => () => {}, { late: {}, toggleLate: () => {} }, di === view.days.length - 1).rows;

describe("班機延誤", () => {
    it("抵達的班機：入關和後面的行程都從延誤後的時間開始算", () => {
        const view = delayed({ arrive: 40 });
        const [flight, customs, checkin] = rowsOf(view, 0);
        expect(flight).toMatchObject({ time: "12:00", newTime: "12:40", delayed: true, meta: ["降落", "延誤 40 分"] });
        expect(customs.time).toBe("13:40");
        expect(checkin.time).toBe("14:40");
        expect([view.days[0].depart, view.days[0].backTime]).toEqual(["12:40", "19:33"]);
    });

    it("出發的班機：到機場的時間跟著延後，來得及就不標晚到", () => {
        const rows = rowsOf(delayed({ depart: 90 }), 4);
        const [airport, flight] = rows.slice(-2);
        expect(airport).toMatchObject({ time: "10:00", name: "提前 2 小時 30 分到機場" });
        expect(airport.warn).toBeUndefined();
        expect(flight).toMatchObject({ time: "11:00", newTime: "12:30", delayed: true });
        expect(flight.missed).toBeUndefined();
    });

    it("出發的班機：延誤比較短時，只減少晚到的時間", () => {
        const [airport] = rowsOf(delayed({ depart: 10 }), 4).slice(-2);
        expect(airport).toMatchObject({ time: "08:40", warn: "+5" });
    });

    it("延誤很久時，延誤前就到不了的時間不會標成來不及", () => {
        const doc = designSampleDoc();
        const day = doc.days[4];
        day.items.find((x) => x.flight === "depart")!.delay = 240;
        day.items.unshift({ id: "stroll", title: "散步", duration: 30, delay: 20 });
        const rows = buildDay(docToDesignView(doc).days[4], () => () => {}, { late: {}, toggleLate: () => {} }, true).rows;
        expect(rows.at(-1)).toMatchObject({ newTime: "15:00" });
        expect(rows.at(-1)!.missed).toBeUndefined();
    });

    it("詳情顯示延誤後的時間；沒有延誤時和原本一樣", () => {
        const view = delayed({ arrive: 40 });
        expect(detailOf(view.days[0], [], "nrt")).toMatchObject({ start: "12:00", delayed: "12:40" });
        expect(detailOf(delayed({}).days[0], [], "nrt")).not.toHaveProperty("delayed");
        expect(rowsOf(delayed({}), 0)[0].delayed).toBeUndefined();
    });

    it("編輯表單讀得到延誤，填 0 或沒有填就沒有延誤", () => {
        const item = delayed({ arrive: 40 }).days[0].items[0];
        expect(itemToDraft(item, 0, "").delay).toBe("40");
        const res: ItemEditorResult = { dayIndex: 0, name: item.name, start: "12:00", booked: false, end: "", category: "", priority: "", flight: "arrive", clearMin: 60, delay: 25 };
        expect(itemResultToDocPatch(null, item.name, res, "").delay).toBe(25);
        expect(itemResultToDocPatch(null, item.name, { ...res, delay: 0 }, "").delay).toBeNull();
        expect(itemResultToDocPatch(null, item.name, { ...res, delay: undefined }, "").delay).toBeNull();
    });
});
