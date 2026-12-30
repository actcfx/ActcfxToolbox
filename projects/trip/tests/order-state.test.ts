import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { ItemEditorResult } from "../src/design/itemPatch";
import type { Travel, TripDoc } from "../src/lib/schema";
import { indexIn, list, mapFrom, patchYMap, rootMap } from "../src/lib/ydoc";

type Order = typeof import("../src/design/order.svelte");
type Handler = (url: string, init?: RequestInit) => unknown;

let order: Order;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** 每個測試都重新載入模組，狀態才不會互相影響，再建立東京範例。handler 沒有回傳內容的網址一律回 404。 */
async function open(handler: Handler = () => undefined, sample = true): Promise<void> {
    vi.resetModules();
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
            const body = handler(String(url), init);
            if (body instanceof Response) return body;
            return body === undefined ? json({}, 404) : json(body);
        }),
    );
    order = await import("../src/design/order.svelte");
    await order.initSession();
    if (sample) await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
    await settle();
}

/** 等待路線查詢這類非同步工作完成 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const dayIds = (di: number) => order.rawTripDoc()!.days[di].items.map((x) => x.id);
const poolIds = () => order.rawTripDoc()!.pool.map((x) => x.id);
const rawItem = (di: number, id: string) => order.rawTripDoc()!.days[di].items.find((x) => x.id === id);
const plain = () => JSON.parse(JSON.stringify(order.rawTripDoc()));

const poolEntry = (id: string) => order.rawTripDoc()!.pool.find((x) => x.id === id);
/** 直接改資料，做出舊版本留下來的內容 */
function setRaw(di: number, id: string, patch: Record<string, unknown>): void {
    const store = order.getStore()!;
    store.transact("測試", () => {
        const items = list(list(rootMap(store.doc), "days").get(di), "items");
        patchYMap(items.get(indexIn(items, id)), patch);
    });
}

const result = (patch: Partial<ItemEditorResult>): ItemEditorResult => ({
    dayIndex: 0,
    name: "測試地點",
    start: "",
    booked: false,
    end: "",
    category: "景點",
    priority: "想去",
    ...patch,
});

beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
    });
});

afterEach(() => {
    order.getStore()?.destroy();
    vi.unstubAllGlobals();
});

describe("行程狀態：開啟行程", () => {
    it("沒有指定旅程時停在首頁，不自動建立範例", async () => {
        await open(undefined, false);
        expect(order.effectiveSessionState()).toBe("home");
        expect(order.tripEntries()).toEqual([]);
        expect(order.getStore()).toBeUndefined();
    });

    it("建立東京範例", async () => {
        await open();
        expect(order.effectiveSessionState()).toBe("ready");
        expect(order.tripInfo().title).toBe("東京五日遊");
        expect(order.shownDays()).toHaveLength(5);
        expect(dayIds(0)).toEqual(["nrt", "in1", "sensoji", "skytree"]);
        expect(order.shownPlaces().length).toBe(poolIds().length);
        expect(order.canUndo()).toBe(false);
    });

    it("收款方式：去掉前後空白，沒有改變或太長時不寫入，清空就是刪除，可以復原", async () => {
        await open();
        const id = order.rawMembers()[0].id;
        const payment = () => {
            const { payment: text } = order.rawMembers()[0];
            expect(order.memberPayments()[id]).toEqual(text ? { text } : undefined);
            return text;
        };
        order.setMemberPayment(id, "  測試帳號 0000\n ");
        expect(payment()).toBe("測試帳號 0000");
        order.setMemberPayment(id, "測試帳號 0000 ");
        order.setMemberPayment(id, "0".repeat(501));
        expect(payment()).toBe("測試帳號 0000");
        order.setMemberPayment(id, " ");
        expect(payment()).toBeUndefined();
        order.undo();
        expect(payment()).toBe("測試帳號 0000");
    });

    it("建立、切換、回到首頁和刪除旅程", async () => {
        await open();
        const first = order.activeEntry()!.localId;
        const made = await order.createLocalTrip({ title: "大阪", start: "2027-05-01", end: "2027-05-03", members: ["甲"] });
        expect(order.tripMeta()?.title).toBe("大阪");
        expect(order.shownDays()).toHaveLength(3);
        expect(order.rawMembers().map((m) => m.name)).toEqual(["甲"]);
        expect(order.tripEntries()).toHaveLength(2);

        await order.switchTrip(first);
        expect(order.tripMeta()?.title).toBe("東京五日遊");
        expect(order.tripEntries().map((e) => e.localId)).toEqual([first, made!.localId]);

        order.goHome();
        expect(order.effectiveSessionState()).toBe("home");
        expect(order.getStore()).toBeUndefined();
        await order.deleteLocalTrip(made!.localId);
        expect(order.effectiveSessionState()).toBe("home");
        expect(order.tripEntries().map((e) => e.localId)).toEqual([first]);
    });
});

describe("行程狀態：資料已經不在的旅程", () => {
    it("依照清單的名稱和日期建立空白旅程，不填入東京範例", async () => {
        localStorage.setItem("trip-list", JSON.stringify([{ localId: "local_lost", title: "沖繩", start: "2027-07-10", end: "2027-07-12", updated: 1 }]));
        await open(undefined, false);
        await order.switchTrip("local_lost");
        expect(order.effectiveSessionState()).toBe("ready");
        expect(order.tripMeta()?.title).toBe("沖繩");
        expect(order.rawTripDoc()!.days.map((d) => [d.date, d.items.length])).toEqual([["2027-07-10", 0], ["2027-07-11", 0], ["2027-07-12", 0]]);
    });
});

describe("行程狀態：移動、新增、刪除", () => {
    beforeEach(() => open());

    it("在同一天內移動，復原和重做", () => {
        const before = plain();
        order.moveItem(0)("skytree", 1);
        expect(dayIds(0)).toEqual(["nrt", "skytree", "in1", "sensoji"]);
        expect(order.shownDays()[0].items.map((x) => x.id)).toEqual(["nrt", "skytree", "in1", "sensoji"]);
        order.undo();
        expect(dayIds(0)).toEqual(before.days[0].items.map((x: { id: string }) => x.id));
        order.redo();
        expect(dayIds(0)).toEqual(["nrt", "skytree", "in1", "sensoji"]);
    });

    it("編輯入住的行程：名稱不會重複加上「入住」，地點和交通都保留", () => {
        const before = rawItem(0, "in1")!;
        const name = order.shownDays()[0].items[1].name;
        expect(name).toBe("入住 淺草站前飯店");
        for (const duration of [20, 25]) {
            const draft = order.draftForItem(0, "in1")!;
            order.updateItem(0, "in1", result({ name: draft.name, start: draft.start, duration, category: "", priority: "", info: draft.info, notes: draft.notes }));
            expect(order.shownDays()[0].items[1].name).toBe(name);
            expect(rawItem(0, "in1")).toMatchObject({ kind: "checkin", place: before.place, travel: before.travel, duration });
        }
        order.undo();
        order.undo();
        expect(rawItem(0, "in1")).toEqual(before);
    });

    it("名稱已經重複「入住」的舊資料：儲存一次就恢復，刪掉一個「入住」也不會拿掉地點", () => {
        const place = rawItem(0, "in1")!.place;
        for (const [title, typed] of [["入住 淺草站前飯店", ""], ["入住 入住 淺草站前飯店", ""], ["入住 淺草站前飯店", "入住 淺草站前飯店"]]) {
            setRaw(0, "in1", { title, place });
            const draft = order.draftForItem(0, "in1")!;
            expect(draft.name).toBe("入住 " + title);
            order.updateItem(0, "in1", result({ name: typed || draft.name, duration: 15, category: "", priority: "", info: draft.info, notes: draft.notes }));
            expect(order.draftForItem(0, "in1")!.name).toBe("入住 淺草站前飯店");
            expect(rawItem(0, "in1")).toMatchObject({ kind: "checkin", place });
            expect(rawItem(0, "in1")).not.toHaveProperty("title");
        }
    });

    it("儲存入住的行程時不寫入排隊時間", () => {
        const draft = order.draftForItem(0, "in1")!;
        order.updateItem(0, "in1", result({ name: draft.name, duration: 20, category: "", priority: "", info: draft.info, notes: draft.notes }));
        expect(rawItem(0, "in1")).toMatchObject({ duration: 20 });
        expect(rawItem(0, "in1")).not.toHaveProperty("queue");
    });

    it("編輯時換成另一個地點：沒有填的等候時間用新地點的預設值，清空的才是 0", () => {
        const spot = (name: string, more = {}) => ({ name, place: { googlePlaceId: `g-${name}`, name }, ...more });
        order.createPoolPlace(result(spot("人氣餐廳", { queue: 30 })));
        order.createPoolPlace(result(spot("人氣咖啡", { queue: 15 })));
        const shown = (id: string) => [order.draftForItem(0, id)!.queue, order.draftForItem(0, id)!.lead];
        const id = order.createItem(result({ name: "手動輸入" }));
        order.updateItem(0, id, result(spot("人氣餐廳")));
        expect(shown(id)).toEqual(["30", ""]);
        // 原本有數字，換地點後清空
        order.updateItem(0, id, result(spot("人氣咖啡")));
        expect(shown(id)).toEqual(["", ""]);
        expect(rawItem(0, id)).toMatchObject({ queue: 0, leadTime: 0 });
        // 已經清空過，重新選同一個地點
        order.updateItem(0, id, result(spot("人氣咖啡")));
        expect(shown(id)).toEqual(["", ""]);
    });

    it("自己取的名稱，再次儲存後還在", () => {
        const place = { googlePlaceId: "g-tower", name: "東京鐵塔" };
        const id = order.createItem(result({ name: "看夜景", place }));
        const pid = rawItem(0, id)!.place;
        for (const duration of [50, 55]) {
            order.updateItem(0, id, result({ name: order.draftForItem(0, id)!.name, duration }));
            expect(rawItem(0, id)).toMatchObject({ place: pid, title: "看夜景", duration });
        }
        // 改用另一個地點時，名稱和地點相同就不另外存
        order.updateItem(0, id, result({ name: "淺草寺", place: { googlePlaceId: "g-sensoji", name: "淺草寺" } }));
        expect(rawItem(0, id)).toMatchObject({ place: "p_sensoji" });
        expect(rawItem(0, id)).not.toHaveProperty("title");
    });

    it("清空等候時間之後是 0，不會變回地點的預設值", () => {
        const pool = order.createPoolPlace(result({ name: "人氣餐廳", place: { googlePlaceId: "g-food", name: "人氣餐廳" }, queue: 30 }));
        const id = order.addPlace(0, pool, 0)!;
        expect(order.draftForItem(0, id)).toMatchObject({ queue: "30", lead: "" });
        order.updateItem(0, id, result({ name: "人氣餐廳" }));
        expect(order.draftForItem(0, id)).toMatchObject({ queue: "", lead: "" });
        expect(rawItem(0, id)).toMatchObject({ queue: 0, leadTime: 0 });
        order.updatePoolPlace(pool, result({ name: "人氣餐廳" }));
        expect(order.draftForPoolEdit(pool)).toMatchObject({ queue: "", lead: "" });
        expect(poolEntry(pool)).toMatchObject({ queue: 0, leadTime: 0 });
    });

    it("複製班機時保留起飛和降落的時間，延誤不複製", () => {
        order.setDelay(0, "nrt", 40);
        const src = rawItem(0, "nrt")!;
        const copy = rawItem(0, order.duplicateItem(0, "nrt")!)!;
        expect([copy.transit?.show, copy.start, copy.booked]).toEqual(["arrive", src.start, src.booked]);
        expect(copy).not.toHaveProperty("delay");
        const last = order.shownDays().length - 1;
        const dep = order.createItem(result({ dayIndex: last, name: "羽田機場", start: "15:30", transit: { mode: "flight", show: "depart", from: "HND", departTime: "15:30" }, lead: 120 }));
        expect(rawItem(last, order.duplicateItem(last, dep)!)).toMatchObject({ transit: { mode: "flight", show: "depart", from: "HND" }, start: "15:30", leadTime: 120 });
        // 降落的時間和時區
        const { end, endTimezone } = rawItem(last, "flight")!;
        expect([end, endTimezone]).toEqual(["14:30", "Asia/Taipei"]);
        expect(rawItem(last, order.duplicateItem(last, "flight")!)).toMatchObject({ end, endTimezone });
        // 一般行程的複製仍然依前一項推算時間
        order.updateItem(0, "sensoji", result({ name: "淺草寺", start: "14:30" }));
        expect(rawItem(0, order.duplicateItem(0, "sensoji")!)).not.toHaveProperty("start");
    });

    it("移到另一天，一次復原就回到兩天原本的內容", () => {
        const [a, b] = [dayIds(0), dayIds(1)];
        expect(order.moveToDay(0, "sensoji", 1, 1)).toBe("sensoji");
        expect(dayIds(0)).toEqual(["nrt", "in1", "skytree"]);
        expect(dayIds(1)).toEqual([b[0], "sensoji", ...b.slice(1)]);
        order.undo();
        expect(dayIds(0)).toEqual(a);
        expect(dayIds(1)).toEqual(b);
        expect(order.moveToDay(0, "不存在", 1, 0)).toBeUndefined();
    });

    it("複製和刪除行程", () => {
        const copy = order.duplicateItem(0, "sensoji")!;
        expect(dayIds(0)).toEqual(["nrt", "in1", "sensoji", copy, "skytree"]);
        expect(rawItem(0, copy)).toMatchObject({ place: "p_sensoji", origin: "sensoji" });
        order.removeItem("D1")(copy);
        expect(dayIds(0)).toEqual(["nrt", "in1", "sensoji", "skytree"]);
        order.undo();
        expect(dayIds(0)).toContain(copy);
    });

    it("新增行程排在離境航班之前", () => {
        const last = order.shownDays().length - 1;
        const depart = order.shownDays()[last].items.findIndex((x) => x.transit?.show === "depart");
        expect(depart).toBeGreaterThanOrEqual(0);
        const id = order.createItem(result({ dayIndex: last, name: "買伴手禮", duration: 30 }));
        expect(dayIds(last).indexOf(id)).toBe(depart);
        expect(rawItem(last, id)).toMatchObject({ title: "買伴手禮", duration: 30, category: "sight", priority: "want" });
        order.undo();
        expect(dayIds(last)).not.toContain(id);
    });

    it("修改行程：改內容、換到另一天", () => {
        order.updateItem(0, "skytree", result({ name: "晴空塔夜景", duration: 45 }));
        expect(rawItem(0, "skytree")).toMatchObject({ title: "晴空塔夜景", duration: 45 });
        order.updateItem(0, "skytree", result({ dayIndex: 1, name: "晴空塔夜景", duration: 45 }));
        expect(dayIds(0)).not.toContain("skytree");
        expect(dayIds(1)).toContain("skytree");
        order.undo();
        order.undo();
        expect(dayIds(0)).toEqual(["nrt", "in1", "sensoji", "skytree"]);
        expect(rawItem(0, "skytree")?.title).toBeUndefined();
    });

    it("設定和清除延誤：只改延誤，編輯內容後還在，一次復原就回到原本", () => {
        const before = plain();
        order.setDelay(0, "nrt", 40);
        expect(order.delayDraft(0, "nrt")).toMatchObject({ time: "12:00", minutes: 40 });
        expect({ ...rawItem(0, "nrt"), delay: undefined }).toEqual({ ...before.days[0].items[0], delay: undefined });
        order.undo();
        expect(plain()).toEqual(before);

        order.setDelay(1, "ueno", 45);
        order.updateItem(1, "ueno", result({ dayIndex: 1, name: "上野公園", duration: 70 }));
        expect(rawItem(1, "ueno")).toMatchObject({ delay: 45, duration: 70 });
        order.setDelay(1, "ueno", 0);
        expect(rawItem(1, "ueno")).not.toHaveProperty("delay");
        expect(order.delayDraft(1, "hotel-am")).toBeNull();
    });

    it("延誤彈窗分得出班機和一般行程，沒有延誤時也一樣", () => {
        expect(order.delayDraft(0, "nrt")).toMatchObject({ minutes: 0, transit: true });
        expect(order.delayDraft(4, "flight")).toMatchObject({ minutes: 0, transit: true });
        expect(order.delayDraft(1, "ueno")).toMatchObject({ transit: false });
        order.setDelay(0, "nrt", 40);
        order.setDelay(1, "ueno", 45);
        expect(order.delayDraft(0, "nrt")).toMatchObject({ minutes: 40, transit: true });
        expect(order.delayDraft(1, "ueno")).toMatchObject({ minutes: 45, transit: false });
    });

    it("修改早上和晚上的飯店", () => {
        const draft = order.draftForItem(1, "hotel-am")!;
        expect(draft.mode).toBe("hotel-am");
        order.updateHotel(1, "hotel-am", result({ dayIndex: 1, name: "新飯店", start: "08:15" }));
        expect(order.shownDays()[1].start).toMatchObject({ name: "新飯店", time: "08:15" });
        order.updateHotel(0, "hotel-pm", result({ name: "新飯店" }));
        expect(order.shownDays()[0].back?.name).toBe("新飯店");
        expect(order.rawTripDoc()!.places.filter((p) => p.name === "新飯店")).toHaveLength(1);
    });
});

describe("行程狀態：景點池", () => {
    beforeEach(() => open());

    it("景點池的詳細內容和編輯表單的內容相同，沒有時間", () => {
        const id = poolIds()[0];
        const draft = order.draftForPoolEdit(id)!;
        const detail = order.poolDetail(id)!;
        expect(detail.sel).toMatchObject({ name: draft.name, start: "", end: "" });
        expect(detail.sel.info.map(({ k, v }) => ({ k, v }))).toEqual(draft.info.map(({ k, v }) => ({ k, v })));
        expect(detail.place?.id).toBe(poolEntry(id)!.place);
        expect(order.poolDetail("沒有這個地點")).toBeNull();
    });

    it("從景點池排入行程，一次復原就回到兩邊原本的內容", () => {
        const [pool, day] = [poolIds(), dayIds(0)];
        const id = order.movePoolToDay(0, "上野公園", 2)!;
        expect(dayIds(0)).toEqual(["nrt", "in1", id, "sensoji", "skytree"]);
        expect(rawItem(0, id)?.place).toBe("p_ueno");
        expect(poolIds()).not.toContain("上野公園");
        order.undo();
        expect(poolIds()).toEqual(pool);
        expect(dayIds(0)).toEqual(day);
    });

    it("加入行程時，景點池保留原本的景點", () => {
        const id = order.addPlace(0, "上野公園", 0)!;
        expect(dayIds(0)[0]).toBe(id);
        expect(poolIds()).toContain("上野公園");
    });

    it("放回景點池：已經有同名景點時只移動位置，沒有時新增一筆", () => {
        const size = poolIds().length;
        expect(order.toPool(0, "sensoji", 3)).toBe("淺草寺");
        expect(dayIds(0)).not.toContain("sensoji");
        expect(poolIds()).toHaveLength(size);
        expect(poolIds()[2]).toBe("淺草寺");
        order.undo();
        expect(poolIds()[0]).toBe("淺草寺");
        expect(dayIds(0)).toContain("sensoji");

        order.removePlace("淺草寺");
        expect(poolIds()).toHaveLength(size - 1);
        expect(order.toPool(0, "sensoji", 0)).toBe("淺草寺");
        expect(poolIds()).toHaveLength(size);
        expect(poolIds()[0]).toBe("淺草寺");
    });

    it("放回景點池再排入行程，資訊、注意事項和等候時間都還在", () => {
        const parts = {
            queue: 25,
            info: [{ k: "門票", v: "500 円" }],
            notes: [{ kind: "food" as const, text: "先吃早餐" }, { kind: "remind" as const, text: "帶零錢" }],
        };
        const placed = "sensoji";
        order.removePlace("淺草寺");
        order.updateItem(0, placed, result({ name: "淺草寺", ...parts }));
        const typed = order.createItem(result({ name: "手動輸入的地點", ...parts }));
        for (const id of [placed, typed]) {
            const before = plain();
            const kept = { queue: 25, leadTime: 0, info: rawItem(0, id)!.info, tips: rawItem(0, id)!.tips };
            const pool = order.toPool(0, id, 0)!;
            expect(order.draftForPoolEdit(pool)).toMatchObject({ queue: "25", lead: "", info: parts.info, notes: parts.notes });
            const back = order.movePoolToDay(0, pool, 0)!;
            expect(rawItem(0, back)).toMatchObject(kept);
            order.undo();
            order.undo();
            expect(plain().pool).toEqual(before.pool);
            expect(dayIds(0)).toEqual(before.days[0].items.map((x: { id: string }) => x.id));
        }
    });

    it("有地點又有自己取的名稱：放回景點池、編輯、再排入行程，兩個都還在", () => {
        const id = order.createItem(result({ name: "看夜景", place: { googlePlaceId: "g-tower", name: "東京鐵塔" } }));
        const place = rawItem(0, id)!.place;
        const pool = order.toPool(0, id, 0)!;
        expect(poolEntry(pool)).toMatchObject({ place, name: "看夜景" });
        order.updatePoolPlace(pool, result({ name: order.draftForPoolEdit(pool)!.name, duration: 30 }));
        expect(poolEntry(pool)).toMatchObject({ place, name: "看夜景", duration: 30 });
        const back = order.movePoolToDay(0, pool, 0)!;
        expect(rawItem(0, back)).toMatchObject({ place, title: "看夜景" });
        // 名稱改回地點的名稱，就不另外存
        const again = order.toPool(0, back, 0)!;
        order.updatePoolPlace(again, result({ name: "東京鐵塔" }));
        expect(poolEntry(again)).toMatchObject({ place });
        expect(poolEntry(again)).not.toHaveProperty("name");
        expect(rawItem(0, order.movePoolToDay(0, again, 0)!)).not.toHaveProperty("title");
    });

    it("清空景點的停留時間、資訊和注意事項後，不會變回地點的預設值", () => {
        const place = { googlePlaceId: "g-x", name: "清空測試" };
        const id = order.createPoolPlace(result({ name: "清空測試", place, duration: 90, info: [{ k: "門票", v: "500" }], notes: [{ kind: "food", text: "先吃" }] }));
        order.updatePoolPlace(id, result({ name: "清空測試", info: [], notes: [] }));
        expect(order.draftForPoolEdit(id)).toMatchObject({ duration: "", info: [], notes: [] });
        expect(poolEntry(id)).toMatchObject({ duration: 0, info: [], tips: [] });
        // 本來就沒有停留時間：不存 0，排入行程後仍然是預設的 60 分
        const plainPlace = order.createPoolPlace(result({ name: "沒有預設", place: { googlePlaceId: "g-y", name: "沒有預設" } }));
        order.updatePoolPlace(plainPlace, result({ name: "沒有預設", info: [], notes: [] }));
        expect(poolEntry(plainPlace)).not.toHaveProperty("duration");
        const added = order.addPlace(0, plainPlace, 0)!;
        expect(order.shownDays()[0].items.find((x) => x.id === added)?.stayMin).toBe(60);
    });

    it("放回景點池：已經有同一個地點時合併，行程的內容優先，一次復原就回到原本", () => {
        order.updatePoolPlace("淺草寺", result({ name: "淺草寺", duration: 40, queue: 10, info: [{ k: "門票", v: "景點池" }], notes: [{ kind: "food", text: "景點池的筆記" }] }));
        setRaw(0, "sensoji", { leadTime: 25, queue: 5, info: [{ k: "門票", v: "行程" }], notes: "行程的筆記" });
        const before = plain();
        expect(order.toPool(0, "sensoji", 2)).toBe("淺草寺");
        expect(poolIds()[1]).toBe("淺草寺");
        expect(poolEntry("淺草寺")).toMatchObject({
            place: "p_sensoji",
            leadTime: 25,
            queue: 5,
            info: [{ k: "門票", v: "行程" }],
            notes: "行程的筆記",
            duration: 40,
        });
        expect(poolEntry("淺草寺")!.tips!.map((t) => t.text)).toContain("準備零錢抽籤");
        order.undo();
        expect(plain()).toEqual(before);

        // 手動輸入的行程沒有注意事項：景點池原本的留著
        const typed = order.createItem(result({ name: "淺草寺", duration: 15 }));
        order.updateItem(0, typed, result({ name: "淺草寺", duration: 15, info: [], notes: [] }));
        expect(order.toPool(0, typed, 0)).toBe("淺草寺");
        expect(poolEntry("淺草寺")).toMatchObject({ place: "p_sensoji", duration: 15, info: [{ k: "門票", v: "景點池" }], tips: [{ kind: "food", text: "景點池的筆記" }] });
        expect(poolIds().filter((x) => x === "淺草寺")).toHaveLength(1);
    });

    it("放回景點池：同名但不同地點的不合併，同一個地點但名稱不同的合併", () => {
        const spot = (gid: string, name: string) => ({ name, place: { googlePlaceId: gid, name } });
        const pool = order.createPoolPlace(result(spot("g-1", "星巴克 A")));
        const id = order.createItem(result({ ...spot("g-2", "星巴克 B"), name: "星巴克 A" }));
        const size = poolIds().length;
        const other = order.toPool(0, id, 0)!;
        expect(other).not.toBe(pool);
        expect(poolIds()).toHaveLength(size + 1);
        expect(poolEntry(other)!.place).not.toBe(poolEntry(pool)!.place);
        const same = order.createItem(result({ ...spot("g-1", "星巴克 A"), name: "休息一下" }));
        expect(order.toPool(0, same, 0)).toBe(pool);
        expect(poolEntry(pool)).toMatchObject({ name: "休息一下" });
        expect(poolIds()).toHaveLength(size + 1);
    });

    it("新增、修改、複製、移動和刪除景點", () => {
        const id = order.createPoolPlace(result({ name: "測試景點", duration: 20 }));
        expect(poolIds()[0]).toBe(id);
        order.updatePoolPlace(id, result({ name: "改過的景點", duration: 40 }));
        expect(order.draftForPoolEdit(id)).toMatchObject({ name: "改過的景點", duration: "40" });
        const copy = order.duplicatePlace(id)!;
        expect(poolIds().slice(0, 2)).toEqual([id, copy]);
        order.movePlace(id, 1);
        expect(poolIds().slice(0, 2)).toEqual([copy, id]);
        order.removePlace(copy);
        expect(poolIds()[0]).toBe(id);
    });

    it("修改景點的地址時，清除相鄰行程的交通時間", () => {
        order.updatePoolPlace("淺草寺", result({ name: "淺草寺", info: [{ k: "地址", v: "新的地址 1-2-3" }] }));
        expect(order.rawTripDoc()!.places.find((p) => p.id === "p_sensoji")?.address).toBe("新的地址 1-2-3");
        expect(rawItem(0, "sensoji")?.travel?.minutes).toBeUndefined();
        expect(rawItem(0, "skytree")?.travel?.minutes).toBeUndefined();
        expect(rawItem(0, "in1")?.travel?.minutes).toBe(60);
    });
});

describe("行程狀態：拖曳預覽", () => {
    beforeEach(() => open());

    it("預覽只更新畫面狀態，不修改行程", () => {
        const before = plain();
        order.previewDrop("pool", "上野公園", 0, 1);
        expect(order.dragging.day).toBe(0);
        expect(order.dragging.preview?.items.map((x) => x.id)).toEqual(["nrt", "add-preview", "in1", "sensoji", "skytree"]);
        order.previewDrop(0, "sensoji", 1, 0);
        expect(order.dragging.day).toBe(1);
        expect(order.dragging.preview?.items[0].id).toBe("sensoji");
        expect(order.previewDrop(0, "sensoji", "pool", 0)).toBe("放回景點池");
        expect(order.withoutItem(0, "sensoji").items.map((x) => x.id)).toEqual(["nrt", "in1", "skytree"]);
        order.endDragPreview();
        expect(order.dragging).toMatchObject({ day: -1, preview: null, id: "", lift: null });
        expect(plain()).toEqual(before);
        expect(order.canUndo()).toBe(false);
    });

    it("放下後找不到項目時，復原那一次修改", () => {
        const before = dayIds(0);
        const back = order.keepItem(() => {
            order.removeItem("D1")("sensoji");
            return "不存在";
        }, "sensoji");
        expect(back).toBe("sensoji");
        expect(dayIds(0)).toEqual(before);
    });
});

describe("行程狀態：交通時間", () => {
    it("手動設定交通時間，再重新計算", async () => {
        await open();
        order.updateTravel(0, "skytree", { mode: "步行", minutes: 25, depart: "", arrive: "", steps: [] });
        expect(rawItem(0, "skytree")?.travel).toMatchObject({ mode: "walk", minutes: 25, pinned: true });
        expect(order.draftForTravel(0, "skytree")).toMatchObject({ from: "淺草寺", to: "東京晴空塔", pinned: true });
        order.resetTravel(0, "skytree");
        expect(rawItem(0, "skytree")?.travel?.mode).toBe("transit");
        expect(rawItem(0, "skytree")?.travel?.pinned).toBeFalsy();
        order.updateTravel(0, "hotel-pm", { mode: "開車", minutes: 9, depart: "", arrive: "", steps: [] });
        expect(order.rawTripDoc()!.days[0].back?.travel).toMatchObject({ mode: "drive", minutes: 9, pinned: true });
    });

    it("沒有設定路線查詢時，寫入原因，不建立雲端房間", async () => {
        await open((url) => {
            if (url.endsWith("/config")) return { routes: false, places: false };
            return undefined;
        });
        order.autoCalcTravel(0, "skytree", "drive");
        await settle();
        expect(rawItem(0, "skytree")?.travel).toMatchObject({
            mode: "drive",
            source: "unavailable",
            reason: "尚未設定路線查詢 API，無法自動計算",
        });
        expect(order.isShared()).toBe(false);
    });

    it("離線時，寫入無法連線原因，不快取設定且恢復網路後會重新查詢", async () => {
        let offline = true;
        let configCalls = 0;
        const route = vi.fn(() => ({ minutes: 17, source: "google" }));
        await open((url) => {
            if (url.endsWith("/config")) {
                configCalls++;
                if (offline) throw new Error("offline");
                return { routes: true, places: true };
            }
            if (url.endsWith("/trips")) return { edit: "room1.editsecret", view: "room1.viewsecret" };
            if (url.includes("/route")) return route();
            return undefined;
        });
        const callsAfterOpen = configCalls;
        order.autoCalcTravel(0, "skytree", "drive");
        await settle();
        expect(rawItem(0, "skytree")?.travel).toMatchObject({
            mode: "drive",
            source: "unavailable",
            reason: "無法連線，連上網路後再重新計算",
        });
        expect(order.isShared()).toBe(false);

        offline = false;
        order.autoCalcTravel(0, "skytree", "drive");
        await settle();
        expect(configCalls).toBeGreaterThan(callsAfterOpen);
        expect(route).toHaveBeenCalledTimes(1);
        expect(rawItem(0, "skytree")?.travel).toMatchObject({ mode: "drive", minutes: 17, source: "google" });
    });

    it("沒有設定路線查詢時，沿用同一種方式的結果，不用其他方式的結果", async () => {
        await open();
        // 這一段是範例行程的大眾運輸 15 分
        const travel = rawItem(0, "skytree")?.travel;
        order.updateTravel(0, "skytree", { mode: "大眾運輸", minutes: 40, depart: "", arrive: "", steps: [] });
        order.autoCalcTravel(0, "skytree", "transit");
        await settle();
        expect(rawItem(0, "skytree")?.travel).toEqual(travel);

        // 範例行程的步行存在沒有交通方式的鍵值
        const [di, walk] = order.rawTripDoc()!.days.flatMap((d, i) => d.items.filter((x) => x.travel?.mode === "walk" && !x.travel.pinned && x.travel.key).map((x) => [i, x] as const))[0];
        expect(walk.travel!.key).not.toContain("|");
        order.updateTravel(di, walk.id, { mode: "步行", minutes: 25, depart: "", arrive: "", steps: [] });
        order.resetTravel(di, walk.id);
        await settle();
        expect(rawItem(di, walk.id)?.travel).toMatchObject({ mode: "transit", source: "unavailable" });
        // 選回步行：沿用範例行程的時間
        order.autoCalcTravel(di, walk.id, "walk");
        await settle();
        expect(rawItem(di, walk.id)?.travel).toMatchObject({ mode: "walk", minutes: walk.travel!.minutes });
    });

    it("改成自動計算後，復原只還原交通方式，不影響前一個修改", async () => {
        await open();
        const [travel, back] = [rawItem(0, "skytree")?.travel, order.rawTripDoc()!.days[0].back];
        const day2 = dayIds(1);
        order.moveItem(1)(day2[0], 2);
        await settle();
        const moved = dayIds(1);
        expect(moved).not.toEqual(day2);

        order.autoCalcTravel(0, "skytree", "drive");
        expect(order.changeLog().at(-1)?.summary).toBe("自動計算前往「東京晴空塔」的交通");
        await settle();
        order.undo();
        expect(rawItem(0, "skytree")?.travel).toEqual(travel);
        expect(dayIds(1)).toEqual(moved);
        order.redo();
        expect(rawItem(0, "skytree")?.travel?.mode).toBe("drive");
        order.undo();

        order.autoCalcTravel(0, "hotel-pm", "walk");
        expect(order.changeLog().at(-1)?.summary).toBe("自動計算第 1 天回飯店交通");
        await settle();
        order.undo();
        expect(order.rawTripDoc()!.days[0].back).toEqual(back);
        expect(dayIds(1)).toEqual(moved);
        order.undo();
        expect(dayIds(1)).toEqual(day2);
        expect(order.canUndo()).toBe(false);
    });

    it("可以查詢路線時，寫入查詢結果，而且不占用復原紀錄", async () => {
        const route = vi.fn((_init?: RequestInit) => ({ minutes: 17, distance: 1800, source: "google" }));
        await open((url, init) => {
            if (url.endsWith("/config")) return { routes: true, places: true };
            if (url.endsWith("/trips")) return { edit: "room1.editsecret", view: "room1.viewsecret" };
            if (url.includes("/route")) return route(init);
            return undefined;
        });
        expect(order.isPlacesAvailable()).toBe(true);
        const di = 0;
        order.updateItem(di, "sensoji", {
            ...result({ name: "淺草寺", info: [{ k: "地址", v: "東京都台東區淺草 2-3-1" }] }),
        });
        order.updateItem(di, "skytree", {
            ...result({ name: "東京晴空塔", info: [{ k: "地址", v: "東京都墨田區押上 1-1-2" }] }),
        });
        await settle();
        route.mockClear();
        order.autoCalcTravel(di, "skytree", "drive");
        expect(order.shownDays()[di].items.find((x) => x.id === "skytree")?.travelLoading).toBe(true);
        await settle();
        expect(route).toHaveBeenCalledTimes(1);
        expect(rawItem(di, "skytree")?.travel).toMatchObject({ mode: "drive", minutes: 17, source: "google" });
        expect(order.isShared()).toBe(true);

        // 系統寫回的查詢結果不算一次修改：移動之後按一次復原，就回到移動前的順序
        order.moveItem(di)("skytree", 1);
        await settle();
        order.undo();
        expect(dayIds(di)).toEqual(["nrt", "in1", "sensoji", "skytree"]);
    });
});

describe("行程狀態：班機和交通", () => {
    it("機場有預設的排隊時間時，儲存班機不會重新查詢下一段路線", async () => {
        const route = vi.fn(() => ({ minutes: 17, source: "google" }));
        await open((url) => {
            if (url.endsWith("/config")) return { routes: true, places: true };
            if (url.endsWith("/trips")) return { edit: "room1.editsecret", view: "room1.viewsecret" };
            return url.includes("/route") ? route() : undefined;
        });
        const store = order.getStore()!;
        store.transact("測試", () => {
            const places = list(rootMap(store.doc), "places");
            patchYMap(places.get(indexIn(places, "p_nrt")), { queue: 20, address: "千葉縣成田市古込 1-1" });
        });
        const save = () => {
            const d = order.draftForItem(0, "nrt")!;
            order.updateItem(0, "nrt", result({ name: d.name, start: d.start, transit: { mode: "flight", show: "arrive", number: "JX800", from: "TPE", fromTerminal: "T1", to: "NRT", toTerminal: "T2", arriveDate: "2027-03-01", arriveTime: "12:00" }, clearName: d.clearName, clearMin: Number(d.clearMin), info: d.info, notes: d.notes }));
        };
        save();
        await settle();
        route.mockClear();
        const travel = rawItem(0, "in1")?.travel;
        save();
        await settle();
        expect(route).not.toHaveBeenCalled();
        expect(rawItem(0, "in1")?.travel).toEqual(travel);
    });
});

describe("行程狀態：分帳", () => {
    it("新增成員和花費，更新匯率", async () => {
        await open((url) => (url.includes("/rates") ? { rates: { JPY: 0.2, USD: 33 }, updated: "2027-03-01T00:00:00Z" } : undefined));
        const id = order.addTripMember(" 新成員 ")!;
        expect(order.rawMembers().at(-1)).toMatchObject({ id, name: "新成員" });
        order.renameTripMember(id, " 改名 ");
        expect(order.rawMembers().at(-1)).toMatchObject({ id, name: "改名" });
        order.renameTripMember(id, "  ");
        expect(order.rawMembers().at(-1)).toMatchObject({ id, name: "改名" });
        order.undo();
        expect(order.rawMembers().at(-1)).toMatchObject({ id, name: "新成員" });
        order.removeTripMember(id);
        expect(order.rawMembers().some((m) => m.id === id)).toBe(false);

        const base = order.tripExpenses()[0];
        const { id: _id, ...rest } = base;
        const added = order.saveExpense({ ...rest, amount: 999 })!;
        expect(order.tripExpenses().find((x) => x.id === added)?.amount).toBe(999);
        order.saveExpense({ ...rest, id: added, amount: 1000 });
        expect(order.tripExpenses().find((x) => x.id === added)?.amount).toBe(1000);
        order.deleteExpense(added);
        expect(order.tripExpenses().some((x) => x.id === added)).toBe(false);

        order.updateTripRate("jpy", 0.5);
        expect(order.tripMeta()?.rates?.JPY).toBe(0.5);
        expect(await order.refreshExchangeRates()).toMatchObject({ ok: true });
        expect(order.tripMeta()?.rates?.JPY).toBe(0.2);
    });

    it("更換結算幣別：缺少匯率時回傳原因且不修改，有匯率時換算，一次復原全部恢復", async () => {
        await open((url) => (url.includes("/rates") ? { rates: { JPY: 0.2, CHF: 36 }, updated: "2027-03-01T00:00:00Z" } : undefined));
        const settlement = () => order.rawTripDoc()!.settlement.currency;
        const before = plain();
        expect(order.setSettlementOptions({ currency: "CHF" })).toEqual({ ok: false, reason: "missing_rate" });
        expect(plain()).toEqual(before);

        // 更新匯率時一起取得等待中的幣別
        await order.refreshExchangeRates();
        expect(order.tripMeta()?.rates?.CHF).toBeUndefined();
        await order.refreshExchangeRates(["CHF"]);
        expect(order.tripMeta()?.rates?.CHF).toBe(36);

        const withRate = plain();
        expect(order.setSettlementOptions({ currency: "CHF" })).toEqual({ ok: true });
        expect(settlement()).toBe("CHF");
        expect(order.tripMeta()?.rates?.TWD).toBeCloseTo(1 / 36, 10);
        order.undo();
        expect(plain()).toEqual(withRate);
    });
});

describe("行程狀態：地點移走再移回來時的交通", () => {
    // 第 1 天：飯店 → 甲 → 乙 → 丙 → 飯店；第 2 天：丁 → 戊。分鐘數依交通方式不同，用錯方式時看得出來
    const MINUTES: Record<string, number> = { transit: 30, walk: 12, drive: 9, bicycle: 7 };
    const NAMES = ["飯店", "甲", "乙", "丙", "丁", "戊"];
    let calls: string[] = [];
    let failing: string[] = [];

    const trip = (edit?: (doc: TripDoc) => void): TripDoc => {
        const item = (name: string) => ({ id: name, place: `p-${name}` });
        const doc = {
            schemaVersion: 1,
            trip: { title: "測試", start: "2027-03-01", end: "2027-03-02", timezone: "Asia/Tokyo", currency: "JPY", dayStart: "09:00" },
            members: [], pool: [], bookings: [], expenses: [], settlement: { currency: "TWD", byCurrency: false, paid: [] },
            places: NAMES.map((name, i) => ({ id: `p-${name}`, name, lat: 35 + i / 10, lng: 139, duration: 60 })),
            stays: [{ id: "s", place: "p-飯店", checkIn: { date: "2027-02-28", time: "15:00" }, checkOut: { date: "2027-03-03", time: "11:00" } }],
            days: [
                { date: "2027-03-01", startTime: "09:00", back: { stay: "s", place: "p-飯店" }, items: ["甲", "乙", "丙"].map(item) },
                { date: "2027-03-02", startTime: "09:00", items: ["丁", "戊"].map(item) },
            ],
        } as unknown as TripDoc;
        edit?.(doc);
        return doc;
    };
    const setMode = (doc: TripDoc, id: string, mode: Travel["mode"], di = 0) => {
        doc.days[di].items.find((x) => x.id === id)!.travel = { mode } as Travel;
    };

    /** 等查詢完成，再像 DesignApp 一樣把行程的內容放進快取 */
    const done = async () => {
        await settle();
        order.syncTravelCacheFromActiveDoc();
    };
    const load = async (edit?: (doc: TripDoc) => void) => {
        calls = [];
        failing = [];
        await open((url, init) => {
            if (url.endsWith("/config")) return { routes: true, places: true };
            if (url.endsWith("/trips")) return { edit: "room1.editsecret", view: "room1.viewsecret" };
            if (!url.endsWith("/route")) return undefined;
            const body = JSON.parse(String(init!.body));
            const name = (p: { lat: number }) => NAMES[Math.round((p.lat - 35) * 10)];
            const pair = `${name(body.origin)}→${name(body.destination)}`;
            calls.push(`${pair} ${body.mode}`);
            return failing.includes(pair) ? json({}, 502) : { minutes: MINUTES[body.mode], source: "google" };
        }, false);
        await order.createLocalTrip({ title: "測試", start: "2027-03-01", end: "2027-03-02" });
        await order.importTripYaml(trip(edit));
        await done();
        calls = [];
    };

    const leg = (id: string, di = 0) => {
        const t = rawItem(di, id)?.travel;
        return t && `${t.mode} ${t.minutes ?? t.source}`;
    };
    const backLeg = () => {
        const t = order.rawTripDoc()!.days[0].back?.travel;
        return t && `${t.mode} ${t.minutes ?? t.source}`;
    };
    const day = (di = 0) => ({ raw: plain().days[di], shown: JSON.parse(JSON.stringify(order.shownDays()[di])) });

    it.each(["walk", "drive", "bicycle"] as const)("%s 的路段：移走再移回來，和原本一樣，不重新查詢", async (mode) => {
        await load((doc) => setMode(doc, "乙", mode));
        const before = day();
        expect(leg("乙")).toBe(`${mode} ${MINUTES[mode]}`);
        order.moveItem(0)("乙", 2);
        await done();
        expect(leg("乙")).toBe("transit 30");
        calls = [];
        order.moveItem(0)("乙", 1);
        await done();
        expect(day()).toEqual(before);
        expect(calls).toEqual([]);
    });

    it("只移動前面的地點時，後面地點的步行也會恢復", async () => {
        await load((doc) => setMode(doc, "丙", "walk"));
        const before = day();
        order.moveItem(0)("乙", 2);
        await done();
        order.moveItem(0)("乙", 1);
        await done();
        expect(day()).toEqual(before);
    });

    it("從飯店出發和回飯店的步行也會恢復", async () => {
        await load((doc) => {
            setMode(doc, "甲", "walk");
            doc.days[0].back!.travel = { mode: "walk" } as Travel;
        });
        const before = day();
        expect([leg("甲"), backLeg()]).toEqual(["walk 12", "walk 12"]);
        order.moveItem(0)("甲", 2);
        await done();
        expect([leg("乙"), backLeg()]).toEqual(["transit 30", "transit 30"]);
        order.moveItem(0)("甲", 0);
        await done();
        expect(day()).toEqual(before);
    });

    it("鍵值沒有交通方式的步行（範例行程）也會恢復，分鐘數不變", async () => {
        await load((doc) => {
            doc.days[0].items[1].travel = { mode: "walk", minutes: 8, key: "甲→乙" } as Travel;
        });
        order.moveItem(0)("乙", 2);
        await done();
        calls = [];
        order.moveItem(0)("乙", 1);
        await done();
        expect(leg("乙")).toBe("walk 8");
        expect(calls).toEqual([]);
    });

    it("移到另一天再移回來", async () => {
        await load((doc) => setMode(doc, "丙", "walk"));
        const before = [day(0), day(1)];
        order.moveToDay(0, "丙", 1, 1);
        await done();
        expect(leg("丙", 1)).toBe("transit 30");
        order.moveToDay(1, "丙", 0, 2);
        await done();
        expect([day(0), day(1)]).toEqual(before);
    });

    it("放回景點池再排進原本的位置", async () => {
        await load((doc) => {
            setMode(doc, "乙", "walk");
            setMode(doc, "丙", "drive");
        });
        order.toPool(0, "乙", 0);
        await done();
        calls = [];
        const id = order.movePoolToDay(0, poolIds()[0], 1)!;
        await done();
        expect([leg(id), leg("丙")]).toEqual(["walk 12", "drive 9"]);
        expect(calls).toEqual([]);
    });

    it("同一段路在兩天用不同的方式時，各自恢復成那一天的方式", async () => {
        await load((doc) => {
            setMode(doc, "乙", "walk");
            doc.days[1].items = [{ id: "甲2", place: "p-甲" }, { id: "乙2", place: "p-乙" }, { id: "丁", place: "p-丁" }] as typeof doc.days[1]["items"];
        });
        for (const [di, id, mode] of [[0, "乙", "walk 12"], [1, "乙2", "transit 30"]] as const) {
            order.moveItem(di)(id, 2);
            await done();
            order.moveItem(di)(id, 1);
            await done();
            expect(leg(id, di)).toBe(mode);
        }
    });

    it("移到已經有查詢結果的位置：沿用那一段路的方式和分鐘數，不重新查詢", async () => {
        // 甲→丙只有第 2 天用過，是步行
        await load((doc) => {
            doc.days[1].items = [{ id: "甲2", place: "p-甲" }, { id: "丙2", place: "p-丙", travel: { mode: "walk" } }] as typeof doc.days[1]["items"];
        });
        order.moveItem(0)("乙", 2);
        await done();
        expect(dayIds(0)).toEqual(["甲", "丙", "乙"]);
        expect(leg("丙")).toBe("walk 12");
        expect(calls.filter((c) => c.startsWith("甲→丙"))).toEqual([]);
    });

    it("使用者選的交通方式，不會被移動、復原或另一天的方式蓋掉", async () => {
        await load((doc) => {
            doc.days[1].items = [{ id: "甲2", place: "p-甲" }, { id: "乙2", place: "p-乙", travel: { mode: "walk" } }] as typeof doc.days[1]["items"];
        });
        order.autoCalcTravel(0, "乙", "drive");
        await done();
        expect(leg("乙")).toBe("drive 9");
        order.moveItem(0)("乙", 2);
        await done();
        order.moveItem(0)("乙", 1);
        await done();
        expect(leg("乙")).toBe("drive 9");
        // 另一個修改和復原會重新整理每一天的交通
        order.moveItem(1)("乙2", 0);
        await done();
        order.undo();
        await done();
        expect([leg("乙"), leg("乙2", 1)]).toEqual(["drive 9", "walk 12"]);

        // 手動填的時間不受影響
        order.updateTravel(0, "丙", { mode: "步行", minutes: 25, depart: "", arrive: "", steps: [] });
        order.moveItem(0)("乙", 2);
        await done();
        order.moveItem(0)("乙", 1);
        await done();
        expect(rawItem(0, "丙")?.travel).toMatchObject({ mode: "walk", minutes: 25, pinned: true });
    });

    it("拖曳預覽的交通方式和分鐘數與放下後相同", async () => {
        await load((doc) => setMode(doc, "乙", "walk"));
        order.moveItem(0)("乙", 2);
        await done();
        order.previewDrop(0, "乙", 0, 1);
        const preview = order.dragging.preview!.items.map((x) => [x.id, x.time, x.travel?.mode, x.travel?.minutes]);
        order.endDragPreview();
        order.moveItem(0)("乙", 1);
        await done();
        expect(preview[1]).toEqual(["乙", "10:42", "步行", 12]);
        expect(order.shownDays()[0].items.map((x) => [x.id, x.time, x.travel?.mode, x.travel?.minutes])).toEqual(preview);
    });

    it("查詢失敗的路段：再移到同一個位置時重新查詢", async () => {
        await load();
        failing = ["甲→丙"];
        order.moveItem(0)("乙", 2);
        await done();
        expect(leg("丙")).toBe("transit unavailable");
        order.moveItem(0)("乙", 1);
        await done();
        failing = [];
        calls = [];
        order.moveItem(0)("乙", 2);
        await done();
        expect(leg("丙")).toBe("transit 30");
        expect(calls).toEqual(["甲→丙 transit"]);
    });

    it("一直失敗的路段，每次修改只查詢一次，不會一直重複查詢", async () => {
        await load();
        failing = ["甲→丙", "丙→乙", "乙→飯店"];
        for (let i = 0; i < 2; i++) {
            calls = [];
            order.moveItem(0)("乙", 2);
            for (let n = 0; n < 5; n++) await done();
            expect(calls.sort()).toEqual(["丙→乙 transit", "乙→飯店 transit", "甲→丙 transit"].sort());
            calls = [];
            order.moveItem(0)("乙", 1);
            for (let n = 0; n < 5; n++) await done();
            expect(calls).toEqual([]);
        }
    });

    it("選了步行但結果還沒回來就移走，移回來時還是步行", async () => {
        await load();
        order.autoCalcTravel(0, "乙", "walk");
        order.moveItem(0)("乙", 2);
        await done();
        order.moveItem(0)("乙", 1);
        await done();
        expect(leg("乙")).toBe("walk 12");
    });

    /** 做出手動設定的交通。腳踏車和「其他」在編輯畫面沒有選項，只會來自匯入的行程 */
    const pin = (mode: Travel["mode"], key: string) => ({ mode, minutes: 99, pinned: true, key }) as Travel;

    it.each(["walk", "transit", "drive", "bicycle", "flight", "other"] as const)("重新計算：手動的 %s 變成自動的大眾運輸，真的重新查詢", async (from) => {
        await load((doc) => {
            doc.days[0].items[1].travel = pin(from, "甲→乙");
            doc.days[0].back!.travel = pin(from, "丙→飯店");
            // 另一天的同一段路已經有大眾運輸的結果：還是要重新查詢
            doc.days[1].items = [{ id: "甲2", place: "p-甲" }, { id: "乙2", place: "p-乙" }] as typeof doc.days[1]["items"];
        });
        order.resetTravel(0, "乙");
        order.resetTravel(0, "hotel-pm");
        // 交通方式馬上寫進行程，其他裝置不會用自己記住的方式
        expect([rawItem(0, "乙")?.travel?.mode, order.rawTripDoc()!.days[0].back?.travel?.mode]).toEqual(["transit", "transit"]);
        await done();
        expect(calls.sort()).toEqual(["甲→乙 transit", "丙→飯店 transit"].sort());
        const auto = { mode: "transit", minutes: 30, source: "google" };
        expect(rawItem(0, "乙")?.travel).toEqual({ ...auto, key: "甲→乙" });
        expect(order.rawTripDoc()!.days[0].back).toEqual({ stay: "s", place: "p-飯店", name: "飯店", travel: { ...auto, key: "丙→飯店" } });
    });

    it("重新計算：沒有交通資料時是大眾運輸", async () => {
        await load();
        const store = order.getStore()!;
        store.transact("測試", () => {
            const items = list(list(rootMap(store.doc), "days").get(0), "items");
            items.get(indexIn(items, "乙")).delete("travel");
        });
        order.resetTravel(0, "乙");
        await done();
        expect(leg("乙")).toBe("transit 30");
    });

    it("改成自動計算時，不影響另一天同一段路正在查詢的其他方式", async () => {
        await load((doc) => {
            doc.days[1].items = [{ id: "甲2", place: "p-甲" }, { id: "乙2", place: "p-乙" }] as typeof doc.days[1]["items"];
        });
        order.resetTravel(1, "乙2");
        order.autoCalcTravel(0, "乙", "walk");
        await done();
        expect([leg("乙"), leg("乙2", 1)]).toEqual(["walk 12", "transit 30"]);
    });

    it.each(["乙", "hotel-pm"])("重新計算是一次復原，重做後是查詢的結果：%s", async (id) => {
        await load((doc) => {
            doc.days[0].items[1].travel = pin("walk", "甲→乙|walk");
            doc.days[0].back!.travel = pin("walk", "丙→飯店|walk");
        });
        const before = plain().days;
        order.resetTravel(0, id);
        await done();
        const after = plain().days;
        expect(after).not.toEqual(before);
        order.undo();
        await done();
        expect(plain().days).toEqual(before);
        order.redo();
        await done();
        expect(plain().days).toEqual(after);
    });

    it("按「!」的重新計算後是大眾運輸；再移動前一個地點時自動更新，沒有「!」", async () => {
        await load((doc) => setMode(doc, "乙", "walk"));
        const shown = () => order.shownDays()[0].items.find((x) => x.id === "乙")!;
        order.updateTravel(0, "乙", { mode: "步行", minutes: 25, depart: "", arrive: "", steps: [] });
        order.moveItem(0)("甲", 1);
        await done();
        expect(leg("乙")).toBe("walk 25");
        expect(shown().travelKept).toBeTruthy();

        calls = [];
        order.travelHint(shown().travelKept!, true);
        await done();
        expect(calls).toEqual(["飯店→乙 transit"]);
        expect(rawItem(0, "乙")?.travel).toEqual({ mode: "transit", minutes: 30, source: "google", key: "飯店→乙" });

        // 丙移到前面、移回去，再把甲移回前面：每次都自動換成那一段路的交通
        for (const [id, to, want] of [["丙", 0, "transit 30"], ["丙", 2, "transit 30"], ["甲", 0, "walk 12"]] as const) {
            order.moveItem(0)(id, to);
            await done();
            expect(leg("乙")).toBe(want);
            expect([!!shown().travelPinned, !!shown().travelKept]).toEqual([false, false]);
        }
    });

    it("重新計算成大眾運輸後，結果還沒回來就移走，移回來時還是大眾運輸，不受另一天的步行影響", async () => {
        await load((doc) => {
            doc.days[0].items[1].travel = pin("walk", "甲→乙|walk");
            doc.days[1].items = [{ id: "甲2", place: "p-甲" }, { id: "乙2", place: "p-乙", travel: { mode: "walk" } }] as typeof doc.days[1]["items"];
        });
        order.resetTravel(0, "乙");
        for (const to of [2, 1]) {
            order.moveItem(0)("乙", to);
            await done();
        }
        expect([leg("乙"), leg("乙2", 1)]).toEqual(["transit 30", "walk 12"]);
    });

    it("其他裝置改過的交通方式優先於這台裝置記住的方式", async () => {
        await load((doc) => setMode(doc, "乙", "walk"));
        /** 在另一份文件修改，再同步回來 */
        const remote = async (edit: (items: ReturnType<typeof list>) => void) => {
            const mine = order.getStore()!.doc;
            const other = new Y.Doc();
            Y.applyUpdate(other, Y.encodeStateAsUpdate(mine));
            other.transact(() => edit(list(list(rootMap(other), "days").get(0), "items")));
            Y.applyUpdate(mine, Y.encodeStateAsUpdate(other), "remote");
            await Promise.resolve();
        };
        const driving = { mode: "drive", minutes: 9, source: "google", key: "甲→乙|drive" };

        // 這段路還在行程裡時改成開車。不等 done()：移動時也要用行程裡最新的方式
        await remote((items) => items.get(indexIn(items, "乙")).set("travel", driving));
        expect(leg("乙")).toBe("drive 9");
        order.moveItem(0)("乙", 2);
        await done();
        order.moveItem(0)("乙", 1);
        await done();
        expect(leg("乙")).toBe("drive 9");

        // 移走之後，另一台裝置移回來並改成腳踏車
        order.moveItem(0)("乙", 2);
        await done();
        await remote((items) => {
            const at = indexIn(items, "乙");
            const moved = items.get(at).toJSON();
            items.delete(at, 1);
            items.insert(1, [mapFrom({ ...moved, travel: { mode: "bicycle", minutes: 7, source: "google", key: "甲→乙|bicycle" } })]);
        });
        expect(dayIds(0)).toEqual(["甲", "乙", "丙"]);
        await done();
        expect(leg("乙")).toBe("bicycle 7");
        order.moveItem(0)("乙", 2);
        await done();
        order.moveItem(0)("乙", 1);
        await done();
        expect(leg("乙")).toBe("bicycle 7");
    });

    it("匯入新的內容後，不沿用之前記住的交通方式", async () => {
        await load((doc) => setMode(doc, "乙", "walk"));
        await order.importTripYaml(trip());
        await done();
        expect(leg("乙")).toBe("transit 30");
    });

    it("打開另一份旅程後，同名的路段不沿用上一份旅程的交通方式", async () => {
        await load((doc) => setMode(doc, "乙", "walk"));
        await order.createLocalTrip({ title: "另一份", start: "2027-03-01", end: "2027-03-02" });
        order.createItem(result({ name: "甲" }));
        const id = order.createItem(result({ name: "乙" }));
        await done();
        expect(order.tripMeta()?.title).toBe("另一份");
        expect(order.shownDays()[0].items.map((x) => x.name)).toEqual(["甲", "乙"]);
        expect(rawItem(0, id)?.travel).toMatchObject({ mode: "transit", key: "甲→乙" });
    });

    it("移走再移回來各是一次復原，復原和重做都恢復成當時的交通方式", async () => {
        await load((doc) => setMode(doc, "乙", "walk"));
        const home = day();
        order.moveItem(0)("乙", 2);
        await done();
        const away = day();
        order.undo();
        await done();
        expect(day()).toEqual(home);
        order.redo();
        await done();
        expect(day()).toEqual(away);

        order.moveItem(0)("乙", 1);
        await done();
        expect(day()).toEqual(home);
        order.undo();
        await done();
        expect(day()).toEqual(away);
        order.undo();
        await done();
        expect(day()).toEqual(home);
        order.redo();
        order.redo();
        await done();
        expect(day()).toEqual(home);
        expect(order.canRedo()).toBe(false);
    });
});
