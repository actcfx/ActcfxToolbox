import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditPanel } from "../src/design/editFlow.svelte";
import { render } from "svelte/server";
import TravelEditor from "../src/components/composite/TravelEditor.svelte";
import { schemaTravelToDesign } from "../src/design/docAdapter";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { travelToDraft } from "../src/design/travelPatch";
import { buildDay } from "../src/design/timeline";
import type { Travel } from "../src/lib/schema";

let order: typeof import("../src/design/order.svelte");
let edit: ReturnType<typeof import("../src/design/editFlow.svelte").createEditFlow>;
let panel: EditPanel;

const res = (patch: Partial<ItemEditorResult>): ItemEditorResult => ({
    dayIndex: 0,
    name: "測試地點",
    start: "",
    booked: false,
    end: "",
    category: "景點",
    priority: "想去",
    ...patch,
});
const ids = (di: number) => order.rawTripDoc()!.days[di].items.map((x) => x.id);
const pool = () => order.rawTripDoc()!.pool.map((x) => x.id);

// selectWhileEditing：電腦版是 true，手機版是 false
describe.each([
    ["電腦版", true],
    ["手機版", false],
])("編輯流程：%s", (_name, selectWhileEditing) => {
    beforeEach(async () => {
        const data = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => data.get(k) ?? null,
            setItem: (k: string, v: string) => void data.set(k, v),
            removeItem: (k: string) => void data.delete(k),
        });
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
        vi.resetModules();
        order = await import("../src/design/order.svelte");
        const { createEditFlow } = await import("../src/design/editFlow.svelte");
        await order.initSession();
        await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
        panel = {
            day: 0,
            item: "",
            travel: null,
            selectWhileEditing,
            beforeOpen: vi.fn(),
            remove: vi.fn((di: number, id: string) => order.removeItem("D" + (di + 1))(id)),
        };
        edit = createEditFlow(panel);
    });
    afterEach(() => {
        order.getStore()?.destroy();
        vi.unstubAllGlobals();
    });

    it("直接編輯行程：原地編輯取消或儲存後皆回到檢視模式，獨立表單取消仍關閉", () => {
        panel.travel = { di: 0, id: "skytree" };
        edit.openEdit(1, "ueno", false);
        expect(panel).toMatchObject({ day: 1, travel: null, item: "ueno" });
        expect(panel.beforeOpen).toHaveBeenCalledTimes(1);
        expect(edit.key).toBe("edit:1:ueno");
        expect(edit.draft?.name).toBe("上野公園");
        expect(edit.form?.name).toBe("上野公園");
        edit.cancelEdit();
        expect([edit.target, edit.draft, edit.form, edit.key, panel.item]).toEqual([null, null, null, "", "ueno"]);

        // 原地編輯：未修改按儲存回到檢視模式
        edit.openEdit(1, "ueno", false);
        expect(edit.form!.dirty).toBe(false);
        edit.saveForm();
        expect([edit.target, panel.item]).toEqual([null, "ueno"]);

        // 原地編輯：有修改按儲存也回到檢視模式
        edit.openEdit(1, "ueno", false);
        edit.form!.name = "上野恩賜公園";
        edit.saveForm();
        expect([edit.target, panel.item]).toEqual([null, "ueno"]);
        expect(order.shownDays()[1].items.find((x) => x.id === "ueno")?.name).toBe("上野恩賜公園");

        // hotel-am 與一般行程相同都在原地編輯：取消後留在詳細頁
        edit.openEdit(1, "hotel-am", false);
        expect(edit.form?.isHotelAm).toBe(true);
        edit.cancelEdit();
        expect([edit.target, edit.draft, edit.form, panel.item]).toEqual([null, null, null, "hotel-am"]);
    });

    it("從資訊新增、編輯和刪除子行程與備案：只改那一個，之後回到資訊", () => {
        const raw = () => JSON.parse(JSON.stringify(order.rawTripDoc()!.days[0].items.find((x) => x.id === "sensoji")));
        const names = () => [raw().subs, raw().backups].map((rows: { name: string }[]) => rows.map((x) => x.name));
        const before = raw();
        const [subs, backups] = names();

        edit.openPart(0, "sensoji", "sub", 1);
        expect(edit.draft).toMatchObject({ mode: "sub-edit", name: subs[1] });
        edit.saveEdit(res({ name: "改過的子行程", start: "14:40", duration: 25 }));
        expect(names()).toEqual([subs.with(1, "改過的子行程"), backups]);
        expect(raw().subs[1]).toMatchObject({ time: "14:40", duration: 25 });
        expect({ ...raw(), subs: 0 }).toEqual({ ...before, subs: 0 });
        expect([edit.target, panel.item]).toEqual([null, "sensoji"]);
        order.undo();
        expect(raw()).toEqual(before);

        edit.openPart(0, "sensoji", "backup", null);
        expect(edit.draft).toMatchObject({ mode: "backup-create", name: "" });
        edit.cancelEdit();
        expect([raw(), edit.target, panel.item]).toEqual([before, null, "sensoji"]);
        edit.openPart(0, "sensoji", "backup", null);
        edit.saveEdit(res({ name: "新的備案" }));
        edit.openPart(0, "sensoji", "sub", 0);
        edit.deleteFromEdit();
        expect(names()).toEqual([subs.slice(1), [...backups, "新的備案"]]);
        expect(panel.remove).not.toHaveBeenCalled();

        // 沒有這一個時不動作
        order.updatePart(0, "sensoji", "sub", 99, null);
        expect(names()[0]).toEqual(subs.slice(1));
    });

    it("從資訊打開編輯：儲存或取消後回到資訊", () => {
        panel.item = "skytree";
        edit.openEdit(0, "skytree", true);
        edit.cancelEdit();
        expect(panel.item).toBe("skytree");
        edit.openEdit(0, "skytree", true);
        edit.form!.dayIndex = 1;
        edit.form!.name = "晴空塔夜景";
        edit.saveForm();
        expect(edit.target).toBeNull();
        expect(panel).toMatchObject({ day: 1, item: "skytree" });
        expect(ids(1)).toContain("skytree");
    });

    it("原地編輯：沒有修改不儲存，內容有錯時留在編輯並標出欄位", () => {
        edit.openEdit(0, "skytree", true);
        expect(edit.form!.dirty).toBe(false);
        edit.saveForm();
        expect([edit.target, panel.item]).toEqual([null, "skytree"]);

        edit.openEdit(0, "skytree", false);
        edit.form!.name = "   ";
        expect(edit.leave()).toBe(false);
        expect(edit.form!.attention).toBe(1);
        expect(edit.target).not.toBeNull();
        edit.form!.name = "晴空塔改名";
        expect(edit.leave()).toBe(true);
        expect(edit.target).toBeNull();
        expect(order.shownDays()[0].items.find((x) => x.id === "skytree")?.name).toBe("晴空塔改名");
    });

    it("新增行程和原地修改飯店與入住項目", () => {
        edit.openCreate(2);
        const before = ids(2).length;
        edit.saveEdit(res({ dayIndex: 3 }));
        expect(ids(2)).toHaveLength(before);
        expect(panel).toMatchObject({ day: 3, item: "" });
        edit.openEdit(1, "hotel-am", true);
        expect(edit.form?.isHotelAm).toBe(true);
        edit.form!.name = "新飯店";
        edit.form!.start = "08:15";
        edit.saveForm();
        expect(order.shownDays()[1].start?.name).toBe("新飯店");
        expect(order.shownDays()[1].start?.time).toBe("08:15");
        expect(panel).toMatchObject({ day: 1, item: "hotel-am" });

        // hotel-pm 原地編輯與取消／儲存
        edit.openEdit(0, "hotel-pm", false);
        expect(edit.form?.isHotelPm).toBe(true);
        edit.form!.name = "新回程飯店";
        edit.saveForm();
        expect(order.shownDays()[0].back?.name).toBe("新回程飯店");
        expect(panel).toMatchObject({ day: 0, item: "hotel-pm" });

        // 入住項目原地編輯
        edit.openEdit(0, "in1", false);
        expect(edit.form?.isStayItem).toBe(true);
        edit.form!.duration = "25";
        edit.saveForm();
        expect(order.rawTripDoc()!.days[0].items.find((x) => x.id === "in1")?.duration).toBe(25);
        expect(panel).toMatchObject({ day: 0, item: "in1" });
    });

    it("hotel-am / hotel-pm 暫存復原與遠端刪除偵測", async () => {
        const key = () => `trip:pending-edit:${order.activeEntry()!.localId}`;
        edit.openEdit(1, "hotel-am", true);
        const before = edit.form!.beforeSnapshot();
        const next = { ...before, start: "08:45" };
        edit.close();
        localStorage.setItem(
            key(),
            JSON.stringify({ tripKey: order.activeEntry()!.localId, kind: "item", di: 1, id: "hotel-am", before, res: next }),
        );
        const off = edit.connect();
        expect(order.shownDays()[1].start?.time).toBe("08:45");
        expect(localStorage.getItem(key())).toBeNull();

        // 若遠端沒有 hotel-pm（用第 4 天，最後一天沒有 back），checkActive 不會誤留在編輯
        edit.openEdit(0, "hotel-pm", true);
        expect(edit.form?.isHotelPm).toBe(true);
        edit.checkActive();
        expect(edit.target).not.toBeNull();
        off();
    });

    it("新增飯店 StayForm：空白離開不建立、有錯攔截、有改自動儲存不覆寫導航、明確加入跳到入住日", () => {
        const stayCount = () => order.rawTripDoc()!.stays.length;
        const initCount = stayCount();

        // 空白離開不建立
        edit.openStayCreate(1);
        expect(edit.stayForm?.isCreate).toBe(true);
        expect(edit.stayForm?.dirty).toBe(false);
        expect(edit.leave()).toBe(true);
        expect(stayCount()).toBe(initCount);

        // 改了行李沒填名稱，離開攔截並設 attention
        edit.openStayCreate(1);
        edit.stayForm!.luggageBefore = true;
        expect(edit.leave()).toBe(false);
        expect(edit.stayForm?.attention).toBe(1);
        expect(edit.stayForm?.nameInvalid).toBe(true);

        // 填合法內容後離開會自動建立，且不覆寫導航目標
        edit.stayForm!.name = "自動儲存飯店";
        edit.stayForm!.checkInDate = "2027-03-02";
        edit.stayForm!.checkOutDate = "2027-03-03";
        panel.day = 0;
        panel.item = "sensoji";
        expect(edit.leave()).toBe(true);
        expect(stayCount()).toBe(initCount + 1);
        expect(panel).toMatchObject({ day: 0, item: "sensoji" });
        order.undo();
        expect(stayCount()).toBe(initCount);

        // 明確按「加入」儲存跳到入住日並清空 panel.item
        edit.openStayCreate(0);
        edit.stayForm!.name = "明確加入飯店";
        edit.stayForm!.checkInDate = "2027-03-03";
        edit.stayForm!.checkOutDate = "2027-03-04";
        edit.saveForm();
        expect(stayCount()).toBe(initCount + 1);
        expect(panel).toMatchObject({ day: 2, item: "" });
    });

    it("刪除行程和放回景點池", () => {
        edit.openEdit(0, "skytree", false);
        edit.deleteFromEdit();
        expect(panel.remove).toHaveBeenCalledWith(0, "skytree");
        expect(edit.target).toBeNull();
        panel.item = "sensoji";
        edit.openEdit(0, "sensoji", true);
        edit.moveBackToPool();
        expect(ids(0)).toEqual(["nrt", "in1"]);
        expect(pool().at(-1)).toBe("淺草寺");
        expect(panel.item).toBe("");
    });

    it("交通：儲存、自動計算和取消", () => {
        const travel = () => order.rawTripDoc()!.days[0].items.find((x) => x.id === "skytree")?.travel;
        const ref = { di: 0, id: "skytree" };
        panel.item = "sensoji";
        edit.openTravelEdit(0, "skytree");
        expect(panel).toMatchObject({ item: "", travel: ref });
        expect(edit.travelDraft).toMatchObject({ from: "淺草寺", to: "東京晴空塔" });
        edit.saveTravelEdit({ mode: "步行", minutes: 25, depart: "", arrive: "", steps: [] });
        expect(travel()).toMatchObject({ mode: "walk", minutes: 25, pinned: true });
        expect(panel.travel).toEqual(ref);
        edit.openTravelEdit(0, "skytree", false);
        edit.autoCalcTravelEdit("步行");
        expect(travel()?.mode).toBe("walk");
        expect(travel()?.pinned).toBeFalsy();
        expect(panel.travel).toBeNull();
        edit.openTravelEdit(0, "skytree");
        edit.autoCalcTravelEdit("開車");
        expect(travel()?.mode).toBe("drive");
        expect(panel.travel).toEqual(ref);
        edit.openTravelEdit(0, "skytree", false);
        edit.cancelEdit();
        expect(panel.travel).toBeNull();
    });

    it("景點池：新增、修改、刪除、單步復原與離開規則", () => {
        panel.item = "sensoji";
        const initialCount = pool().length;

        // 空白離開不建立，也不設 attention
        edit.openPoolCreate();
        expect(panel.item).toBe("");
        expect(edit.form?.isCreate).toBe(true);
        expect(edit.form?.dirty).toBe(false);
        expect(edit.leave()).toBe(true);
        expect(edit.target).toBeNull();
        expect(pool()).toHaveLength(initialCount);

        // 空白按下「加入」留在表單並標紅
        edit.openPoolCreate();
        edit.saveForm();
        expect(edit.target).not.toBeNull();
        expect(edit.form?.attention).toBe(1);
        expect(edit.form?.nameInvalid).toBe(true);

        // 有改且合法離開會自動建立，單步復原移除
        edit.form!.name = "自動建立景點";
        edit.form!.queue = "10";
        expect(edit.leave()).toBe(true);
        expect(pool()).toHaveLength(initialCount + 1);
        expect(order.shownPlaces()[0]?.name).toBe("自動建立景點");
        order.undo();
        expect(pool()).toHaveLength(initialCount);

        // 透過 saveForm 新增，再編輯並支援單步復原
        edit.openPoolCreate();
        edit.form!.name = "新景點";
        edit.form!.queue = "0";
        edit.saveForm();
        const id = pool()[0];
        expect(order.rawTripDoc()!.pool[0]).toMatchObject({ id, queue: 0, leadTime: 0 });

        edit.openPoolEdit(id);
        expect(edit.form?.name).toBe("新景點");
        // 未修改直接儲存不新增額外變更步驟
        edit.saveForm();
        expect(edit.target).toBeNull();

        // 編輯有錯攔截離開
        edit.openPoolEdit(id);
        edit.form!.name = "   ";
        expect(edit.leave()).toBe(false);
        expect(edit.form?.attention).toBe(1);
        edit.form!.name = "改名";
        edit.saveForm();
        expect(order.shownPlaces().find((p) => p.id === id)?.name).toBe("改名");
        order.undo();
        expect(order.shownPlaces().find((p) => p.id === id)?.name).toBe("新景點");

        // 不存在的地點 ID 不打開表單
        edit.openPoolEdit("missing-pool-id");
        expect(edit.target).toBeNull();

        edit.openPoolEdit(id);
        edit.deleteFromEdit();
        expect(pool()).not.toContain(id);
        expect(panel.remove).not.toHaveBeenCalled();
    });

    it("新增行程：空白離開不建立、有錯攔截、有改自動儲存不覆寫導航目標、明確加入跳到目標日", () => {
        const beforeD2 = ids(1).length;
        const beforeD3 = ids(2).length;

        // 空白離開不建立
        edit.openCreate(1);
        expect(edit.form?.isCreate).toBe(true);
        expect(edit.leave()).toBe(true);
        expect(ids(1)).toHaveLength(beforeD2);

        // 填了停留時間沒填名稱，離開被攔截
        edit.openCreate(1);
        edit.form!.duration = "90";
        expect(edit.leave()).toBe(false);
        expect(edit.form?.attention).toBe(1);
        expect(edit.form?.nameInvalid).toBe(true);

        // 合法內容離開會自動儲存，且不覆寫外部已設好的 panel.day／panel.item
        edit.form!.name = "離開自動加入";
        edit.form!.dayIndex = 2;
        panel.day = 0;
        panel.item = "sensoji";
        expect(edit.leave()).toBe(true);
        expect(ids(2)).toHaveLength(beforeD3 + 1);
        expect(panel).toMatchObject({ day: 0, item: "sensoji" });
        order.undo();
        expect(ids(2)).toHaveLength(beforeD3);

        // 明確按「加入」儲存會跳到 res.dayIndex 並清空 panel.item
        edit.openCreate(1);
        edit.form!.name = "明確加入";
        edit.form!.dayIndex = 2;
        edit.saveForm();
        expect(ids(2)).toHaveLength(beforeD3 + 1);
        expect(panel).toMatchObject({ day: 2, item: "" });
    });

    it("只關閉正在編輯同一個行程或地點的表單", () => {
        edit.openEdit(0, "skytree", false);
        edit.closeFor("sensoji");
        expect(edit.target).not.toBeNull();
        edit.closeFor("skytree");
        expect(edit.target).toBeNull();
        const existingPoolId = pool()[0];
        edit.openPoolEdit(existingPoolId);
        edit.closeFor(existingPoolId);
        expect(edit.target).not.toBeNull();
        edit.closePoolFor("other-pool-id");
        expect(edit.target).not.toBeNull();
        edit.closePoolFor(existingPoolId);
        expect(edit.target).toBeNull();
        edit.openPoolEdit(existingPoolId);
        edit.close();
        expect(edit.target).toBeNull();
    });

    it("交通班次原地編輯與新增：取消／儲存回到檢視、單步復原、空白離開不建立、跨日投影與錯誤攔截", () => {
        // In-place transit edit: cancel returns to view mode
        edit.openEdit(0, "nrt", false);
        expect(edit.form?.isTransit).toBe(true);
        expect(panel.item).toBe("nrt");
        edit.cancelEdit();
        expect([edit.target, edit.form, panel.item]).toEqual([null, null, "nrt"]);

        // Valid transit edit saves in 1 undo step and returns to view mode
        edit.openEdit(0, "nrt", true);
        edit.form!.transitNo = "JX802";
        edit.form!.transitTo = "HND";
        edit.form!.transitToTerminal = "T3";
        edit.saveForm();
        expect([edit.target, panel.item]).toEqual([null, "nrt"]);
        expect(order.rawTripDoc()!.days[0].items.find((x) => x.id === "nrt")?.transit).toMatchObject({
            mode: "flight",
            show: "arrive",
            number: "JX802",
            from: "TPE",
            fromTerminal: "T1",
            to: "HND",
            toTerminal: "T3",
        });
        expect(order.rawTripDoc()!.days[0].items.find((x) => x.id === "nrt")?.place).toBeUndefined();
        order.undo();
        expect(order.rawTripDoc()!.days[0].items.find((x) => x.id === "nrt")?.place).toBe("p_nrt");
        expect(order.rawTripDoc()!.days[0].items.find((x) => x.id === "nrt")?.transit?.to).toBe("NRT");

        // transit-create: blank leave does not create; save blocks invalid; valid save inserts transit without title/place
        const beforeCount = ids(0).length;
        edit.openTransitCreate(0);
        expect(edit.form?.mode).toBe("transit-create");
        expect(edit.leave()).toBe(true);
        expect(ids(0)).toHaveLength(beforeCount);

        edit.openTransitCreate(0);
        edit.saveForm();
        expect(edit.target).not.toBeNull();
        expect(edit.form?.attention).toBe(1);
        expect(edit.form?.transitToInvalid).toBe(true);

        edit.form!.transitNo = "JL098";
        edit.form!.transitFrom = "TSA";
        edit.form!.transitFromTerminal = "T1";
        edit.form!.transitTo = "HND";
        edit.form!.transitToTerminal = "T3";
        edit.saveForm();
        expect(ids(0)).toHaveLength(beforeCount + 1);
        expect(panel.item).toBe("");
        const created = order.rawTripDoc()!.days[0].items.find((x) => x.transit?.number === "JL098");
        expect(created).toMatchObject({
            transit: { mode: "flight", show: "arrive", number: "JL098", from: "TSA", fromTerminal: "T1", to: "HND", toTerminal: "T3" },
        });
        expect(created?.title).toBeUndefined();
        expect(created?.place).toBeUndefined();

        // Cross-day both projection: D1 23:30 -> D2 03:45 appears on D2 and can be edited from D2
        edit.openTransitCreate(0);
        edit.form!.setTransitShow("both");
        edit.form!.transitNo = "MM860";
        edit.form!.transitFrom = "TPE";
        edit.form!.transitTo = "HND";
        edit.form!.departDate = "2027-03-01";
        edit.form!.departTime = "23:30";
        edit.form!.arriveDate = "2027-03-02";
        edit.form!.arriveTime = "03:45";
        edit.saveForm();
        const mm = order.shownDays()[1].items.find((x) => x.transit?.number === "MM860");
        expect(mm).toMatchObject({ projected: true, ownerDay: 0, crossDayNote: "3/1 23:30 起飛" });
        // 03:45 跨日抵達投影列早於 D2 09:00 飯店出發列，應排在 D2 最前面且飯店列沒有多餘飛行連接
        const d2Blocks = buildDay(order.shownDays()[1], () => () => {}, { late: {}, toggleLate: () => {} }, false).blocks;
        expect(d2Blocks[0].rows[0]).toMatchObject({ id: mm!.id, time: "03:45", projected: true });
        expect(d2Blocks[0].ids.every((id) => id === mm!.id)).toBe(true);
        expect(d2Blocks[0].travel).toMatchObject({ transitLeg: true, text: "3 小時 15 分" });
        expect(d2Blocks[1].ids).toEqual(["hotel-am"]);
        expect(d2Blocks[1].travel?.text).toBe("");
        expect(d2Blocks[1].travel?.transitLeg).toBeUndefined();
        edit.openEdit(1, mm!.id, true);
        edit.form!.transitSeat = "14C";
        edit.saveForm();
        expect(order.rawTripDoc()!.days[0].items.find((x) => x.id === mm!.id)?.transit?.seat).toBe("14C");
    });
});

describe("交通編輯畫面的「自動計算」按鈕", () => {
    /** 打開手動設定的交通，回傳選到的交通方式、「自動計算」按鈕的數量，以及有沒有放按鈕的區域 */
    const open = (mode: Travel["mode"]) => {
        const { info, meta } = schemaTravelToDesign({ mode, minutes: 20, pinned: true });
        const draft = travelToDraft("A", "B", info, true, "", meta);
        const { body } = render(TravelEditor, { props: { draft, onsave() {}, oncancel() {}, onAutoCalc() {} } });
        expect(body).not.toContain("<a ");
        const text = body.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "|");
        return [draft.mode, text.match(/\|\s*自動計算\s*\|/g)?.length ?? 0, /class="footer/.test(body)];
    };

    it.each([
        ["walk", "步行"],
        ["transit", "大眾運輸"],
        ["drive", "開車"],
        // 沒有自己的選項，顯示成大眾運輸
        ["bicycle", "大眾運輸"],
        ["other", "大眾運輸"],
    ] as const)("手動設定的 %s 只有一個按鈕", (mode, shown) => expect(open(mode)).toEqual([shown, 1, true]));

    it("飛機沒有按鈕，也不留下空的區域", () => expect(open("flight")).toEqual(["飛機", 0, false]));
});
