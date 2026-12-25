import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemEditorResult } from "../src/design/itemPatch";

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
        const depart = order.shownDays()[last].items.findIndex((x) => x.flight === "depart");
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
        expect(order.delayDraft(0, "nrt")).toMatchObject({ minutes: 0, flight: true });
        expect(order.delayDraft(4, "flight")).toMatchObject({ minutes: 0, flight: true });
        expect(order.delayDraft(1, "ueno")).toMatchObject({ flight: false });
        order.setDelay(0, "nrt", 40);
        order.setDelay(1, "ueno", 45);
        expect(order.delayDraft(0, "nrt")).toMatchObject({ minutes: 40, flight: true });
        expect(order.delayDraft(1, "ueno")).toMatchObject({ minutes: 45, flight: false });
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
    it("手動設定交通時間，再恢復自動計算", async () => {
        await open();
        order.updateTravel(0, "skytree", { mode: "步行", minutes: 25, depart: "", arrive: "", steps: [] });
        expect(rawItem(0, "skytree")?.travel).toMatchObject({ mode: "walk", minutes: 25, pinned: true });
        expect(order.draftForTravel(0, "skytree")).toMatchObject({ from: "淺草寺", to: "東京晴空塔", pinned: true });
        order.resetTravel(0, "skytree");
        expect(rawItem(0, "skytree")?.travel?.pinned).toBeFalsy();
        order.updateTravel(0, "hotel-pm", { mode: "開車", minutes: 9, depart: "", arrive: "", steps: [] });
        expect(order.rawTripDoc()!.days[0].back?.travel).toMatchObject({ mode: "drive", minutes: 9, pinned: true });
    });

    it("沒有設定路線查詢時，寫入原因，不建立雲端房間", async () => {
        await open();
        order.autoCalcTravel(0, "skytree", "drive");
        await settle();
        expect(rawItem(0, "skytree")?.travel).toMatchObject({
            mode: "drive",
            source: "unavailable",
            reason: "尚未設定路線查詢 API，無法自動計算",
        });
        expect(order.isShared()).toBe(false);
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
        await settle();
        order.undo();
        expect(rawItem(0, "skytree")?.travel).toEqual(travel);
        expect(dayIds(1)).toEqual(moved);
        order.redo();
        expect(rawItem(0, "skytree")?.travel?.mode).toBe("drive");
        order.undo();

        order.autoCalcTravel(0, "hotel-pm", "walk");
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

describe("行程狀態：分帳", () => {
    it("新增成員和花費，更新匯率", async () => {
        await open((url) => (url.includes("/rates") ? { rates: { JPY: 0.2, USD: 33 }, updated: "2027-03-01T00:00:00Z" } : undefined));
        const id = order.addTripMember(" 新成員 ")!;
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
});
