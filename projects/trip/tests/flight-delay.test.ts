import { describe, expect, it } from "vitest";
import { designSampleDoc, docToDesignView, itemResultToDocPatch } from "../src/design/docAdapter";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { buildDay, detailOf, lateAfterDelay } from "../src/design/timeline";

/** 範例行程加上延誤：第 1 天抵達（12:00 降落）、第 5 天出發（11:00 起飛，提前 150 分到，原本會晚 15 分） */
function delayed({ arrive = 0, depart = 0 }) {
    const doc = designSampleDoc();
    if (arrive) doc.days[0].items.find((x) => x.transit?.show === "arrive")!.delay = arrive;
    if (depart) doc.days[4].items.find((x) => x.transit?.show === "depart")!.delay = depart;
    return docToDesignView(doc);
}
const rowsOf = (view: ReturnType<typeof delayed>, di: number) =>
    buildDay(view.days[di], () => () => {}, { late: {}, toggleLate: () => {} }, di === view.days.length - 1).rows;

describe("班機延誤", () => {
    it("抵達的班機：入關和後面的行程都從延誤後的時間開始算", () => {
        const view = delayed({ arrive: 40 });
        const [flight, customs, checkin] = rowsOf(view, 0);
        expect(flight).toMatchObject({ time: "12:00", newTime: "12:40", delayed: true, meta: ["降落", "JX800", "TPE → NRT", "延誤 40 分"] });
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

    it("儲存班機的延誤不會切換到機場那一列的顯示方式", () => {
        const airport = (depart: number, late: Record<string, boolean>) =>
            buildDay(delayed({ depart }).days[4], () => () => {}, { late, toggleLate: () => {} }, true).rows.at(-2)!;
        // 沒有按過「+N」和按過「+N」：每次儲存後都維持原本的顯示
        for (const [chosen, newTime] of [[{}, undefined], [{ "D5:flight": true }, "08:45"]] as const) {
            let late: Record<string, boolean> = chosen;
            for (const [minutes, time, warn] of [[10, "08:40", "+5"], [12, "08:42", "+3"], [0, "08:30", "+15"]] as const) {
                late = lateAfterDelay(late, "D5:flight", { minutes, applied: true, transit: true });
                const row = airport(minutes, late);
                expect([row.time, row.warn, row.newTime]).toEqual([time, warn, newTime]);
            }
        }
        // 一般行程：新加的直接套用，修改時維持目前的顯示方式，清除時還原
        const save = (minutes: number, applied: boolean) => lateAfterDelay({ "D1:nrt": true }, "D2:ueno", { minutes, applied, transit: false });
        expect(save(20, true)).toEqual({ "D1:nrt": true, "D2:ueno": true });
        expect(save(40, false)["D2:ueno"]).toBe(false);
        expect(save(0, true)["D2:ueno"]).toBe(false);
    });

    it("延誤很久時，延誤前就到不了的時間不會標成來不及", () => {
        const doc = designSampleDoc();
        const day = doc.days[4];
        day.items.find((x) => x.transit?.show === "depart")!.delay = 240;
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

    it("編輯表單保留延誤；一般行程改成固定時間、或班機改成一般行程時才清掉", () => {
        const base: ItemEditorResult = { dayIndex: 0, name: "測試", start: "", booked: false, end: "", category: "", priority: "" };
        const transit = { mode: "flight" as const, show: "arrive" as const, to: "NRT" };
        const flight = { id: "f", transit, start: "12:00", delay: 40 };
        const plain = { id: "p", delay: 20 };
        expect(itemResultToDocPatch(flight, "測試", { ...base, start: "13:00", transit }, "")).not.toHaveProperty("delay");
        expect(itemResultToDocPatch(plain, "測試", base, "09:00")).not.toHaveProperty("delay");
        expect(itemResultToDocPatch(plain, "測試", { ...base, start: "10:00" }, "").delay).toBeNull();
        expect(itemResultToDocPatch(flight, "測試", base, "09:00").delay).toBeNull();
    });

    it("班機和時間不固定的行程可以輸入延誤；飯店、預約和固定時間的行程不行", () => {
        const view = delayed({});
        const can = view.days.flatMap((_, di) => rowsOf(view, di)).filter((r) => r.delayable).map((r) => r.id);
        expect(can).toEqual(expect.arrayContaining(["nrt", "flight", "ueno", "ameyoko"]));
        for (const id of ["lunch", "shibuya_sky", "hotel-am", "hotel-pm"]) expect(can).not.toContain(id);
    });

    it("抵達班機延誤 30 分鐘時，後續彈性行程內有固定時間的子行程跟著順延，且不改寫原始資料", () => {
        const view = delayed({ arrive: 30 });
        const sensoji = detailOf(view.days[0], [], "sensoji")!;
        expect(sensoji.start).toBe("14:53");
        expect(sensoji.subs.map((s) => [s.name, s.time])).toEqual([
            ["雷門", "14:53"],
            ["仲見世通", "15:03"],
            ["本堂", "15:33"],
            ["五重塔", "15:53"],
            ["淺草文化觀光中心", ""],
            ["淺草メンチ", ""],
            ["木村家本店", ""],
        ]);
        const skytree = detailOf(view.days[0], [], "skytree")!;
        expect(skytree.subs.map((s) => [s.name, s.time])).toEqual([
            ["天望甲板 350 m", "17:08"],
            ["天望迴廊 450 m", "18:08"],
            ["晴空街道", "18:38"],
        ]);
        // 原始 Detail 保持不變，避免編輯表單儲存時把暫時延誤寫進文件
        expect(view.days[0].items.find((x) => x.id === "sensoji")!.detail!.subs[0][0]).toBe("14:23");

        // 沒有延誤時維持原時間
        const normal = detailOf(delayed({}).days[0], [], "sensoji")!;
        expect(normal.subs[0]).toMatchObject({ name: "雷門", time: "14:23" });
    });

    it("固定時間主行程及其後的彈性行程不受前序班機延誤影響", () => {
        const doc = designSampleDoc();
        doc.days[0].items.find((x) => x.transit?.show === "arrive")!.delay = 30;
        doc.days[0].items.push({
            id: "dinner",
            title: "預約晚餐",
            start: "19:30",
            booked: true,
            duration: 60,
            subs: [{ id: "sd1", time: "19:35", name: "入座" }],
        });
        doc.days[0].items.push({
            id: "after_dinner",
            title: "餐後散步",
            duration: 30,
            subs: [{ id: "sa1", time: "20:40", name: "拍照" }],
        });
        const view = docToDesignView(doc);
        expect(detailOf(view.days[0], [], "dinner")!.subs[0].time).toBe("19:35");
        expect(detailOf(view.days[0], [], "after_dinner")!.subs[0].time).toBe("20:40");
    });

    it("手動切換「+N」延誤時，定時子行程跟著順延；未切換或遇到固定行程則不動", () => {
        const doc = designSampleDoc();
        doc.days[1].items[0].subs = [{ id: "su1", time: "09:30", name: "不忍池" }];
        doc.days[1].items[1].subs = [{ id: "sa1", time: "10:40", name: "二木菓子" }];
        doc.days[1].items[2].subs = [{ id: "sl1", time: "12:05", name: "點餐" }];
        const view = docToDesignView(doc);
        expect(detailOf(view.days[1], [], "ueno", undefined, {})!.subs[0].time).toBe("09:30");
        expect(detailOf(view.days[1], [], "ameyoko", undefined, {})!.subs[0].time).toBe("10:40");

        const late = { "D2:ueno": true };
        expect(detailOf(view.days[1], [], "ueno", undefined, late)!.subs[0].time).toBe("10:00");
        expect(detailOf(view.days[1], [], "ameyoko", undefined, late)!.subs[0].time).toBe("11:10");
        expect(detailOf(view.days[1], [], "lunch", undefined, late)!.subs[0].time).toBe("12:05");

        // 抵達班機延誤與手動 +N 同時開啟時相加順延
        const d1Doc = designSampleDoc();
        d1Doc.days[0].items.find((x) => x.transit?.show === "arrive")!.delay = 30;
        d1Doc.days[0].items.find((x) => x.id === "sensoji")!.delay = 15;
        const d1View = docToDesignView(d1Doc);
        expect(detailOf(d1View.days[0], [], "sensoji", undefined, {})!.subs[0].time).toBe("14:53");
        expect(detailOf(d1View.days[0], [], "sensoji", undefined, { "D1:sensoji": true })!.subs[0].time).toBe("15:08");
    });
});
