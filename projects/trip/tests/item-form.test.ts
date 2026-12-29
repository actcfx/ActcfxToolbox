import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditPanel } from "../src/design/editFlow.svelte";
import { editsInPlace, ItemForm, mergeFormResult, usesItemForm } from "../src/design/itemForm.svelte";
import {
    emptyDraft,
    itemToDraft,
    patchToItemUpdate,
    poolEmptyDraft,
    poolEntryToDraft,
    transitEmptyDraft,
    type ItemEditorDraft,
    type ItemEditorResult,
} from "../src/design/itemPatch";
import { indexIn, list, patchYMap, rootMap } from "../src/lib/ydoc";

const baseDraft = (patch: Partial<ItemEditorDraft> = {}): ItemEditorDraft => ({
    ...emptyDraft(0, "14:00"),
    mode: "edit",
    name: "淺草寺",
    duration: "60",
    category: "景點",
    priority: "必去",
    subs: [{ time: "", name: "雷門", stay: 10, note: "", category: "景點", meet: "", via: "" }],
    backups: [{ name: "仲見世通", note: "" }],
    info: [{ k: "地址", v: "東京都台東區淺草 2-3-1" }],
    notes: [{ kind: "info", text: "早上去人比較少" }],
    ...patch,
});

describe("ItemForm", () => {
    it("edits all timeline items including hotels and stay items in place", () => {
        expect(editsInPlace(baseDraft())).toBe(true);
        expect(editsInPlace(null)).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "create" }))).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "transit-create" }))).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "pool-create" }))).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "pool-edit" }))).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "transit" }))).toBe(true);
        expect(editsInPlace(baseDraft({ mode: "hotel-am" }))).toBe(true);
        expect(editsInPlace(baseDraft({ mode: "hotel-pm" }))).toBe(true);
        expect(editsInPlace(baseDraft({ name: "入住 淺草飯店" }))).toBe(true);
        expect(editsInPlace(baseDraft({ name: "退房 淺草飯店" }))).toBe(true);

        expect(usesItemForm(baseDraft())).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "create" }))).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "transit-create" }))).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "pool-create" }))).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "pool-edit" }))).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "transit" }))).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "hotel-am" }))).toBe(true);
        expect(usesItemForm(baseDraft({ mode: "hotel-pm" }))).toBe(true);
        expect(usesItemForm(baseDraft({ name: "入住 淺草飯店" }))).toBe(true);
        expect(usesItemForm(baseDraft({ name: "退房 淺草飯店" }))).toBe(true);
        expect(usesItemForm(null)).toBe(false);
    });

    it("handles hotel-am, hotel-pm, and stay item rules in ItemForm", () => {
        const am = new ItemForm(
            baseDraft({
                mode: "hotel-am",
                name: "淺草站前飯店",
                start: "09:00",
                autoStart: "09:00",
                checkout: true,
                category: "",
                priority: "",
                subs: [],
                backups: [],
                info: [],
                notes: [],
            }),
        );
        expect(am.isHotel).toBe(true);
        expect(am.isHotelAm).toBe(true);
        expect(am.isHotelPm).toBe(false);
        expect(am.isStayItem).toBe(false);
        expect(am.checkout).toBe(true);
        expect(am.dirty).toBe(false);
        expect(am.valid).toBe(true);

        // Clearing start marks invalid/missing and flags attention only after submit/leave
        am.start = "";
        expect(am.hotelStartMissing).toBe(true);
        expect(am.hotelStartInvalid).toBe(false);
        expect(am.valid).toBe(false);
        expect(am.dirty).toBe(true);
        am.attention++;
        expect(am.hotelStartInvalid).toBe(true);

        // Hotel morning start enforces maxHour 23
        am.start = "25:00";
        expect(am.hotelStartInvalid).toBe(true);
        expect(am.valid).toBe(false);
        am.start = "08:30";
        expect(am.hotelStartInvalid).toBe(false);
        expect(am.valid).toBe(true);

        // applyPlace does not overwrite category for hotels, and info defaults to 地址 then 訂單
        am.applyPlace({ googlePlaceId: "gp-h", name: "淺草新飯店", category: "food", address: "東京都台東區" });
        expect(am.category).toBe("");
        const hInfo1 = am.add("info");
        const hInfo2 = am.add("info");
        expect(am.info.find((x) => x._id === hInfo1)?.k).toBe("訂單");
        expect(am.info.find((x) => x._id === hInfo2)?.k).toBe("訂單");
        expect(am.result()).toMatchObject({
            name: "淺草新飯店",
            start: "08:30",
            booked: false,
            end: "",
            category: "",
            priority: "",
            subs: [],
            backups: [],
        });

        // hotel-pm always clears start and depends only on name
        const pm = new ItemForm(
            baseDraft({
                mode: "hotel-pm",
                name: "新宿東口飯店",
                autoStart: "21:30",
                start: "",
                category: "",
                priority: "",
                info: [],
                notes: [],
            }),
        );
        expect(pm.isHotelPm).toBe(true);
        expect(pm.isHotelAm).toBe(false);
        expect(pm.dirty).toBe(false);
        expect(pm.valid).toBe(true);
        const pmInfo1 = pm.add("info");
        expect(pm.info.find((x) => x._id === pmInfo1)?.k).toBe("地址");
        pm.applyPlace({ googlePlaceId: "gp-pm", name: "新宿新飯店", category: "sight" });
        expect(pm.category).toBe("");
        expect(pm.result().start).toBe("");

        // stay item via stayKind or name prefix clears booked/hold/queue/category/priority/subs/backups
        const stay = new ItemForm(
            baseDraft({
                mode: "edit",
                stayKind: "checkin",
                name: "入住 淺草站前飯店",
                start: "15:00",
                booked: true,
                hold: "15",
                duration: "15",
                queue: "20",
                category: "",
                priority: "",
                info: [],
                notes: [],
            }),
        );
        expect(stay.isStayItem).toBe(true);
        expect(stay.stayKind).toBe("checkin");
        expect(stay.dirty).toBe(false);
        expect(stay.valid).toBe(true);
        stay.applyPlace({ googlePlaceId: "gp-st", name: "淺草飯店", category: "sight" });
        expect(stay.category).toBe("");
        const sInfo1 = stay.add("info");
        expect(stay.info.find((x) => x._id === sInfo1)?.k).toBe("地址");
        const sInfo2 = stay.add("info");
        expect(stay.info.find((x) => x._id === sInfo2)?.k).toBe("訂單");
        expect(stay.result()).toMatchObject({
            booked: false,
            hold: undefined,
            queue: undefined,
            category: "",
            priority: "",
            subs: [],
            backups: [],
        });
        // Fallback detection from name prefix
        const stayPrefix = new ItemForm(baseDraft({ name: "退房 新宿飯店", stayKind: undefined }));
        expect(stayPrefix.isStayItem).toBe(true);
        expect(stayPrefix.stayKind).toBe("checkout");
        // Ignore hidden sub-item errors
        stay.setStay(stay.subs[0], "bad");
        expect(stay.valid).toBe(true);
    });

    it("handles create and pool nameInvalid, queue undefined vs 0, and pool minute checks", () => {
        const createForm = new ItemForm(emptyDraft(1, "09:30"));
        expect(createForm.isCreate).toBe(true);
        expect(createForm.isPool).toBe(false);
        expect(createForm.dirty).toBe(false);
        expect(createForm.valid).toBe(false);
        expect(createForm.nameInvalid).toBe(false);
        // Dirtying another field without filling name keeps nameInvalid false until confirm/leave
        createForm.duration = "90";
        expect(createForm.dirty).toBe(true);
        expect(createForm.nameInvalid).toBe(false);
        expect(createForm.valid).toBe(false);
        createForm.duration = "60";
        expect(createForm.dirty).toBe(false);
        expect(createForm.nameInvalid).toBe(false);
        // Pressing save increments attention and flags nameInvalid
        createForm.attention++;
        expect(createForm.nameInvalid).toBe(true);
        createForm.name = "新行程";
        expect(createForm.nameInvalid).toBe(false);
        expect(createForm.valid).toBe(true);

        const poolCreate = new ItemForm(poolEmptyDraft());
        expect(poolCreate.isCreate).toBe(true);
        expect(poolCreate.isPool).toBe(true);
        expect(poolCreate.dirty).toBe(false);
        expect(poolCreate.valid).toBe(false);
        expect(poolCreate.nameInvalid).toBe(false);
        expect(poolCreate.result().queue).toBeUndefined();
        poolCreate.name = "新地點";
        poolCreate.queue = "0";
        expect(poolCreate.result().queue).toBe(0);
        expect(poolCreate.valid).toBe(true);
        poolCreate.queue = "abc";
        expect(poolCreate.valid).toBe(false);
        expect(poolCreate.dirty).toBe(true);

        const poolEdit = new ItemForm(poolEntryToDraft({ name: "上野公園", duration: 60, queue: 15 }));
        expect(poolEdit.isCreate).toBe(false);
        expect(poolEdit.isPool).toBe(true);
        expect(poolEdit.dirty).toBe(false);
        expect(poolEdit.valid).toBe(true);
        expect(poolEdit.nameInvalid).toBe(false);
        // Pool ignores start/end/sub errors since those fields are not shown
        poolEdit.start = "99:99";
        poolEdit.setStay({ _id: 0, stay: 5 }, "bad");
        expect(poolEdit.valid).toBe(true);
        poolEdit.name = "   ";
        expect(poolEdit.nameInvalid).toBe(false);
        expect(poolEdit.valid).toBe(false);
        poolEdit.attention++;
        expect(poolEdit.nameInvalid).toBe(true);
    });

    it("tracks dirty, valid, setStay, setTime, badPart, and beforeSnapshot", () => {
        const form = new ItemForm(baseDraft({
            subs: [
                { time: "", name: "無時間", stay: 5, note: "", category: "", meet: "", via: "" },
                { time: "14:30", name: "定時活動", stay: 15, note: "", category: "", meet: "", via: "" },
            ],
        }));
        const before = form.beforeSnapshot();
        expect(form.dirty).toBe(false);
        expect(form.valid).toBe(true);
        expect(form.badPart).toBe("");

        // Sub-item card ordering stays frozen during editing
        const sel = {
            name: "淺草寺",
            start: "14:00",
            end: "15:00",
            fixed: false,
            tags: [],
            places: true,
            subs: [],
            backups: [],
            info: [],
            notes: [],
        };
        expect(form.cards(sel).subs.map((s) => s.at)).toEqual([1, 0]);
        form.subs[0].time = "14:10";
        expect(form.cards(sel).subs.map((s) => s.at)).toEqual([1, 0]);

        // Invalid stay on sub-item marks dirty and invalid without losing original stay
        form.setStay(form.subs[0], "abc");
        expect(form.subs[0].stay).toBe(5);
        expect(form.badPart).toBe("subs:0");
        expect(form.dirty).toBe(true);
        expect(form.valid).toBe(false);
        form.setStay(form.subs[0], "");
        expect(form.subs[0].stay).toBe(5);
        expect(form.badPart).toBe("");

        // Invalid time on sub-item marks badPart and restores on empty
        form.setTime(form.subs[1], "29:99");
        expect(form.subs[1].time).toBe("14:30");
        expect(form.badPart).toBe("subs:1");
        expect(form.valid).toBe(false);
        form.setTime(form.subs[1], "");
        expect(form.subs[1].time).toBe("14:30");
        expect(form.badPart).toBe("");

        // Snapshot is isolated from subsequent edits
        form.name = "淺草寺本堂";
        expect(before.name).toBe("淺草寺");
        expect(form.result().name).toBe("淺草寺本堂");
    });

    it("handles booked toggle, auto-filled start, and invalid hold cleanup", () => {
        const form = new ItemForm(baseDraft({ start: "", booked: false, hold: "15" }));
        form.setBooked(true);
        expect(form.start).toBe("14:00");
        expect(form.result()).toMatchObject({ start: "14:00", booked: true, hold: 15 });

        form.hold = "bad";
        expect(form.valid).toBe(false);
        expect(form.dirty).toBe(true);

        form.setBooked(false);
        expect(form.start).toBe("");
        expect(form.hold).toBe("15");
        expect(form.result()).toMatchObject({ start: "", booked: false, hold: undefined });
        expect(form.dirty).toBe(false);
        expect(form.valid).toBe(true);
    });

    it("applyPlace populates name, place, empty category only, and upserts info rows", () => {
        const form = new ItemForm(baseDraft({ category: "", info: [{ k: "地址", v: "舊地址" }] }));
        form.applyPlace({
            googlePlaceId: "gp-1",
            name: "雷門大燈籠",
            address: "新地址",
            openHours: "09:00-17:00",
            category: "food",
            lat: 35.711,
            lng: 139.796,
        });
        expect(form.name).toBe("雷門大燈籠");
        expect(form.place?.googlePlaceId).toBe("gp-1");
        expect(form.category).toBe("美食");
        expect(form.info).toMatchObject([
            { k: "地址", v: "新地址" },
            { k: "營業時間", v: "09:00-17:00" },
        ]);
        expect(form.result().place).toMatchObject({ googlePlaceId: "gp-1", name: "雷門大燈籠" });

        // Existing non-empty category and non-sight/food/shop/other category are not overwritten
        form.applyPlace({ googlePlaceId: "gp-2", name: "別的地點", category: "hotel" });
        expect(form.category).toBe("美食");
    });

    it("merges changes(now) with linked groups [name, place], [start, booked, hold], and [end, duration]", () => {
        const form = new ItemForm(baseDraft({ start: "10:00", booked: false, hold: "10", end: "", duration: "60" }));
        const now: ItemEditorResult = {
            ...form.result(),
            name: "其他裝置改名",
            place: { googlePlaceId: "gp-remote", name: "其他裝置改名" },
            start: "11:00",
            booked: true,
            hold: 20,
            end: "12:30",
            duration: undefined,
            queue: 15,
        };

        // Only editing duration keeps remote [name, place], [start, booked, hold], and queue
        form.duration = "90";
        expect(form.changes(now)).toMatchObject({
            name: "其他裝置改名",
            place: { googlePlaceId: "gp-remote", name: "其他裝置改名" },
            start: "11:00",
            booked: true,
            hold: 20,
            end: "",
            duration: 90,
            queue: 15,
        });

        // Editing place keeps [name, place] together while still preserving remote times
        form.applyPlace({ googlePlaceId: "gp-mine", name: "我選的地點" });
        expect(form.changes(now)).toMatchObject({
            name: "我選的地點",
            place: { googlePlaceId: "gp-mine", name: "我選的地點" },
            start: "11:00",
            booked: true,
            hold: 20,
        });
    });

    it("omits transit-only fields from non-transit result", () => {
        const it = itemToDraft({ id: "x", time: "10:00", end: "11:00", name: "測試", fixed: false, stayMin: 60 }, 0, "10:00");
        const form = new ItemForm(it);
        const res = form.result();
        expect(res).not.toHaveProperty("transit");
        expect(res).not.toHaveProperty("fromPlaceData");
        expect(res).not.toHaveProperty("toPlaceData");
        expect(res).not.toHaveProperty("lead");
        expect(res).not.toHaveProperty("clearName");
        expect(res).not.toHaveProperty("clearMin");
    });

    it("validates transit fields across flight/shinkansen, 3 show modes, IATA codes, negative duration, and linked merges", () => {
        const dates = ["2027-03-01", "2027-03-02"];
        const create = new ItemForm(transitEmptyDraft(0, "flight", dates[0], "arrive"), dates, "Asia/Tokyo");
        expect(create.isTransit).toBe(true);
        expect(create.isCreate).toBe(true);
        expect(create.dirty).toBe(false);
        expect(create.valid).toBe(false);
        expect(create.transitToInvalid).toBe(false);

        create.transitNo = "jx 802";
        expect(create.dirty).toBe(true);
        expect(create.transitToInvalid).toBe(false);
        expect(create.valid).toBe(false);
        create.attention++;
        expect(create.transitToInvalid).toBe(true);

        create.transitTo = "12";
        expect(create.transitToInvalid).toBe(true);
        expect(create.valid).toBe(false);

        create.transitFrom = "tpe";
        create.transitFromTerminal = "T1";
        create.transitTo = "hnd";
        create.transitToTerminal = "T3";
        create.transitSeat = "12A";
        expect(create.transitFromInvalid).toBe(false);
        expect(create.transitToInvalid).toBe(false);
        expect(create.valid).toBe(true);
        expect(create.result()).toMatchObject({
            name: "羽田機場第 3 航廈",
            transit: {
                mode: "flight",
                show: "arrive",
                number: "JX802",
                seat: "12A",
                from: "TPE",
                fromTerminal: "T1",
                to: "HND",
                toTerminal: "T3",
                arriveDate: "2027-03-01",
                arriveTime: "12:00",
            },
            booked: true,
            clearMin: 60,
            lead: undefined,
        });

        // Invalid clearMin blocks save, switching to depart restores it and swaps 12:00 -> 18:00
        create.clearMin = "-5";
        expect(create.valid).toBe(false);
        create.setTransitShow("depart");
        expect(create.departTime).toBe("18:00");
        expect(create.clearMin).toBe("60");
        expect(create.valid).toBe(true);
        create.lead = "bad";
        expect(create.valid).toBe(false);
        create.setTransitShow("arrive");
        expect(create.arriveTime).toBe("12:00");
        expect(create.lead).toBe("150");
        expect(create.valid).toBe(true);

        // Switching to both validates negative duration
        create.setTransitShow("both");
        create.departDate = "2027-03-01";
        create.departTime = "23:30";
        create.arriveDate = "2027-03-01";
        create.arriveTime = "03:45";
        expect(create.arriveTimeNegative).toBe(true);
        expect(create.arriveTimeInvalid).toBe(true);
        expect(create.valid).toBe(false);
        create.arriveDate = "2027-03-02";
        expect(create.arriveTimeNegative).toBe(false);
        expect(create.valid).toBe(true);

        // Switching to shinkansen accepts free-text stations and rail fields
        const rail = new ItemForm(transitEmptyDraft(0, "shinkansen", dates[0], "both"), dates, "Asia/Tokyo");
        rail.transitLine = "東海道新幹線";
        rail.transitTrainType = "のぞみ";
        rail.transitNo = "25";
        rail.transitCar = "7";
        rail.transitSeat = "12E";
        rail.transitFrom = "東京站";
        rail.transitTo = "京都站";
        rail.departTime = "09:00";
        rail.arriveTime = "11:15";
        expect(rail.valid).toBe(true);
        expect(rail.result().transit).toMatchObject({
            mode: "shinkansen",
            show: "both",
            line: "東海道新幹線",
            trainType: "のぞみ",
            number: "25",
            car: "7",
            seat: "12E",
            from: "東京站",
            to: "京都站",
        });

        // Transit info rows default to 訂單 then 其他; applyPlace does not overwrite category
        const infoId1 = create.add("info");
        const infoId2 = create.add("info");
        expect(create.info.find((x) => x._id === infoId1)?.k).toBe("訂單");
        expect(create.info.find((x) => x._id === infoId2)?.k).toBe("其他");
        create.category = "";
        create.applyPlace({ googlePlaceId: "gp-hnd", name: "羽田機場", category: "food" });
        expect(create.category).toBe("");

        // Legacy transit with name fallback and no airport codes remains valid
        const legacy = new ItemForm(
            itemToDraft(
                { id: "old", time: "09:30", end: "", name: "地方小機場", fixed: true, transit: { mode: "flight", show: "depart", departTime: "09:30" }, leadTime: 120 },
                0,
                "",
            ),
        );
        expect(legacy.valid).toBe(true);
        expect(legacy.transitFromInvalid).toBe(false);
        expect(patchToItemUpdate(null, create.result(), "").name).toBe("桃園機場第 1 航廈 → 羽田機場第 3 航廈");

        // Linked group [transit, fromPlaceData, toPlaceData, lead, clearName, clearMin] merges atomically
        const edit = new ItemForm(
            itemToDraft(
                {
                    id: "nrt",
                    time: "12:00",
                    end: "",
                    name: "成田機場第 2 航廈",
                    fixed: true,
                    transit: { mode: "flight", show: "arrive", number: "JX800", from: "TPE", fromTerminal: "T1", to: "NRT", toTerminal: "T2", arriveTime: "12:00" },
                    clear: { name: "入關", minutes: 60 },
                },
                0,
                "",
            ),
        );
        const before = edit.beforeSnapshot();
        const remote: ItemEditorResult = {
            ...before,
            transit: { mode: "flight", show: "arrive", number: "JX888", from: "TPE", fromTerminal: "T1", to: "NRT", toTerminal: "T1", arriveTime: "12:30" },
            clearMin: 45,
            start: "12:30",
        };
        edit.info.push({ _id: 99, k: "訂單", v: "ABC123" });
        expect(mergeFormResult(before, edit.result(), remote)).toMatchObject({
            transit: { number: "JX888", toTerminal: "T1" },
            clearMin: 45,
            start: "12:30",
            info: [{ k: "訂單", v: "ABC123" }],
        });
        edit.transitNo = "JX802";
        expect(mergeFormResult(before, edit.result(), remote)).toMatchObject({
            transit: { number: "JX802", toTerminal: "T2" },
            clearMin: 60,
            start: "12:30",
        });

        // Switching an existing arrive-only flight to both leaves empty departTime unflagged until confirm/leave
        const switchForm = new ItemForm(
            itemToDraft(
                {
                    id: "nrt",
                    time: "12:00",
                    end: "",
                    name: "成田機場第 2 航廈",
                    fixed: true,
                    transit: { mode: "flight", show: "arrive", number: "JX800", from: "TPE", fromTerminal: "T1", to: "NRT", toTerminal: "T2", arriveTime: "12:00" },
                    clear: { name: "入關", minutes: 60 },
                },
                0,
                "",
            ),
        );
        switchForm.setTransitShow("both");
        expect(switchForm.departTimeInvalid).toBe(false);
        expect(switchForm.valid).toBe(false);
        switchForm.attention++;
        expect(switchForm.departTimeInvalid).toBe(true);
    });
});

describe("updateItem partial base updates and editFlow edge cases", () => {
    let storage: Map<string, string>;
    let visState: DocumentVisibilityState;
    let visListeners: Set<() => void>;
    let order: typeof import("../src/design/order.svelte");
    let createEditFlow: typeof import("../src/design/editFlow.svelte").createEditFlow;
    const flush = () => new Promise<void>((r) => setTimeout(r, 0));
    let panel: EditPanel;
    let notices: string[];
    let edit: ReturnType<typeof createEditFlow>;

    beforeEach(async () => {
        storage = new Map();
        visState = "visible";
        visListeners = new Set();
        notices = [];
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => storage.get(k) ?? null,
            setItem: (k: string, v: string) => void storage.set(k, v),
            removeItem: (k: string) => void storage.delete(k),
            clear: () => storage.clear(),
        });
        vi.stubGlobal("document", {
            get visibilityState() {
                return visState;
            },
            addEventListener: (type: string, fn: () => void) => {
                if (type === "visibilitychange") visListeners.add(fn);
            },
            removeEventListener: (type: string, fn: () => void) => {
                if (type === "visibilitychange") visListeners.delete(fn);
            },
        });
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
        vi.resetModules();
        order = await import("../src/design/order.svelte");
        ({ createEditFlow } = await import("../src/design/editFlow.svelte"));
        await order.initSession();
        await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
        panel = {
            day: 0,
            item: "",
            travel: null,
            selectWhileEditing: true,
            beforeOpen: vi.fn(),
            remove: vi.fn((di: number, id: string) => order.removeItem("D" + (di + 1))(id)),
            onNotice: (msg) => notices.push(msg),
        };
        edit = createEditFlow(panel);
    });

    afterEach(() => {
        order.getStore()?.destroy();
        vi.unstubAllGlobals();
    });

    const fireVis = (state: DocumentVisibilityState) => {
        visState = state;
        for (const fn of visListeners) fn();
    };
    const rawItem = (di: number, id: string) => order.rawTripDoc()!.days[di].items.find((x) => x.id === id)!;
    const mutateRaw = (di: number, id: string, patch: Record<string, unknown>) => {
        const store = order.getStore()!;
        const itemsArr = list(list(rootMap(store.doc), "days").get(di), "items");
        patchYMap(itemsArr.get(indexIn(itemsArr, id)), patch);
        store.refresh();
    };
    const pendingKey = () => `trip:pending-edit:${order.activeEntry()!.localId}`;

    it("preserves sub.id/sub.place, merges concurrent edits, keeps noCategory/noPriority & wait D7/Case C, and undoes in 1 step", () => {
        const store = order.getStore()!;
        // Seed sub.place and legacy partial wait fields on item and its copy
        mutateRaw(0, "sensoji", {
            subs: [{ id: "sub_keep", place: "p_kaminarimon", name: "雷門", duration: 15, category: "sight" }],
            queue: 5,
            leadTime: 10,
        });
        const copyId = order.duplicateItem(0, "sensoji")!;
        // Simulate legacy copy that only stored leadTime
        mutateRaw(0, copyId, { queue: null, leadTime: 10 });

        const baseForm = new ItemForm(order.draftForItem(0, "sensoji")!);
        const base = baseForm.result();
        const beforeRaw = JSON.parse(JSON.stringify(rawItem(0, "sensoji")));

        // Remote device edits category, queue, and notes concurrently
        mutateRaw(0, "sensoji", {
            category: "food",
            noCategory: null,
            tips: [{ kind: "info", text: "遠端新增提醒" }],
            travel: { mode: "walk", minutes: 12, pinned: true },
        });
        // User edits only duration and sub note (leaving category, priority, queue, notes, name untouched)
        baseForm.duration = "95";
        baseForm.subs[0].note = "拍燈籠";
        const merged = baseForm.changes(base);
        order.updateItem(0, "sensoji", merged, base);

        const after = rawItem(0, "sensoji");
        expect(after.duration).toBe(95);
        expect(after.category).toBe("food");
        expect(after.tips).toEqual([{ kind: "info", text: "遠端新增提醒" }]);
        // Untouched wait keeps legacy queue/leadTime untouched (D7)
        expect(after.queue).toBe(5);
        expect(after.leadTime).toBe(10);
        // Sub reference id and place preserved
        expect(after.subs?.[0]).toMatchObject({ id: "sub_keep", place: "p_kaminarimon", note: "拍燈籠" });
        // Pinned/unpinned travel preserved because name/place/address/day untouched
        expect(after.travel).toMatchObject({ mode: "walk", minutes: 12, pinned: true });

        // Single undo reverts exact user transaction
        order.undo();
        expect(rawItem(0, "sensoji").duration).toBe(beforeRaw.duration);
        expect(rawItem(0, "sensoji").subs?.[0].note).toBeUndefined();

        // Touching category to empty sets noCategory: true; touching queue freezes partial legacy copy (Case C)
        const f2 = new ItemForm(order.draftForItem(0, "sensoji")!);
        const b2 = f2.result();
        f2.category = "";
        f2.queue = "25";
        order.updateItem(0, "sensoji", f2.changes(b2), b2);
        const after2 = rawItem(0, "sensoji");
        expect(after2.category).toBeUndefined();
        expect(after2.noCategory).toBe(true);
        expect(after2.queue).toBe(25);
        expect(after2.leadTime).toBe(0);
        // Legacy copy frozen to its merged wait before parent changed
        expect(rawItem(0, copyId).queue).toBe(15);
        expect(rawItem(0, copyId).leadTime).toBe(0);
        expect(store.canUndo).toBe(true);
    });

    it("Case B inherits default queue when changing to a new place without user-cleared wait", () => {
        const freeId = order.createItem({
            dayIndex: 0,
            name: "自由時間",
            start: "",
            booked: false,
            end: "",
            duration: 30,
            category: "",
            priority: "",
        });
        const form = new ItemForm(order.draftForItem(0, freeId)!);
        const base = form.result();
        form.applyPlace({ googlePlaceId: "gp-skytree", name: "東京晴空塔" });
        order.updateItem(0, freeId, form.changes(base), base);
        expect(rawItem(0, freeId).queue).toBeUndefined();
        expect(rawItem(0, freeId).leadTime).toBeUndefined();
    });

    it("does not trigger locationChanged when name, place, address, and day are untouched", () => {
        // Set non-pinned travel with matching edge key on sensoji (whose linked place has an address)
        const edgeKey = rawItem(0, "sensoji").travel?.key;
        mutateRaw(0, "sensoji", { travel: { mode: "walk", minutes: 14, key: edgeKey } });
        const f = new ItemForm(order.draftForItem(0, "sensoji")!);
        const b = f.result();
        f.duration = "80";
        order.updateItem(0, "sensoji", f.changes(b), b);
        expect(rawItem(0, "sensoji").travel).toMatchObject({ mode: "walk", minutes: 14, key: edgeKey });
        expect(rawItem(0, "sensoji").duration).toBe(80);
    });

    it("stashes valid dirty draft on visibilitychange hidden and restores on next connect()", () => {
        const off1 = edit.connect();
        edit.openEdit(0, "sensoji", true);
        edit.form!.duration = "110";
        fireVis("hidden");

        // Yjs is not mutated yet, stash is saved in localStorage
        expect(rawItem(0, "sensoji").duration).not.toBe(110);
        const raw = storage.get(pendingKey());
        expect(raw).toBeTruthy();

        // Invalid edit followed by hiding clears stale stash
        edit.form!.name = "   ";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeUndefined();

        // Valid edit stashed again; simulate fresh mount without teardown persisting
        edit.form!.name = "淺草寺";
        edit.form!.duration = "120";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeTruthy();

        // Cancel clears stash
        edit.cancelEdit();
        expect(storage.get(pendingKey())).toBeUndefined();

        // Stash again and simulate tab reload via a fresh editFlow instance
        edit.openEdit(0, "sensoji", true);
        edit.form!.duration = "125";
        fireVis("hidden");
        const stashed = storage.get(pendingKey());
        expect(stashed).toBeTruthy();
        expect(rawItem(0, "sensoji").duration).not.toBe(125);
        // Clear old edit target without persisting, simulating killed tab losing in-memory state
        edit.close();
        storage.set(pendingKey(), stashed!);
        const freshEdit = createEditFlow(panel);
        const offFresh = freshEdit.connect();
        expect(rawItem(0, "sensoji").duration).toBe(125);
        expect(storage.get(pendingKey())).toBeUndefined();

        offFresh();
        off1();
    });

    it("clears stash without applying if stashed item no longer exists", () => {
        storage.set(
            pendingKey(),
            JSON.stringify({
                tripKey: order.activeEntry()!.localId,
                id: "missing-id",
                before: new ItemForm(baseDraft()).result(),
                res: new ItemForm(baseDraft({ duration: "99" })).result(),
            }),
        );
        const off = edit.connect();
        expect(storage.get(pendingKey())).toBeUndefined();
        off();
    });

    it("notices and closes without saving on remote delete while editing", async () => {
        const off = edit.connect();
        edit.openEdit(0, "sensoji", true);
        edit.form!.name = "改過的名字";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeTruthy();

        // Simulate remote delete from another device (wait for TripStore microtask refresh, then reactive check)
        order.removeItem("D1")("sensoji");
        await flush();
        edit.checkActive();

        expect(edit.target).toBeNull();
        expect(panel.item).toBe("");
        expect(storage.get(pendingKey())).toBeUndefined();
        expect(notices).toEqual(["「改過的名字」已被其他裝置刪除"]);
        off();
    });

    it("does not emit remote-delete notice for local deleteFromEdit or moveBackToPool", async () => {
        const off = edit.connect();
        edit.openEdit(0, "skytree", true);
        edit.deleteFromEdit();
        await flush();
        edit.checkActive();
        expect(notices).toEqual([]);

        edit.openEdit(0, "sensoji", true);
        edit.moveBackToPool();
        await flush();
        edit.checkActive();
        expect(notices).toEqual([]);
        off();
    });

    it("notices and discards unsaved edits on read-only downgrade", async () => {
        const off = edit.connect();
        edit.openEdit(0, "sensoji", true);
        const origDur = rawItem(0, "sensoji").duration;
        edit.form!.duration = "155";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeTruthy();

        // Simulate permission downgrade on active store
        const store = order.getStore()!;
        store.entry = { ...store.entry, role: "view" };
        edit.checkActive();

        expect(edit.target).toBeNull();
        expect(rawItem(0, "sensoji").duration).toBe(origDur);
        expect(storage.get(pendingKey())).toBeUndefined();
        expect(notices).toEqual(["權限已改為唯讀，未儲存剛才的修改"]);
        off();
    });

    it("handles create, pool-create, and pool-edit stash, remote delete, closePoolFor, and read-only downgrade", async () => {
        const off = edit.connect();

        // create and pool-create are never stashed
        edit.openCreate(0);
        edit.form!.name = "不該暫存的行程";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeUndefined();
        edit.cancelEdit();

        edit.openPoolCreate();
        edit.form!.name = "不該暫存的地點";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeUndefined();
        edit.cancelEdit();

        // pool-edit stashes with kind: "pool-edit" and restores cleanly on next connect()
        const poolId = order.rawTripDoc()!.pool[0].id;
        edit.openPoolEdit(poolId);
        edit.form!.name = "暫存地點名稱";
        edit.form!.queue = "20";
        fireVis("hidden");
        const stashed = storage.get(pendingKey());
        expect(stashed).toBeTruthy();
        expect(JSON.parse(stashed!).kind).toBe("pool-edit");
        edit.close();
        storage.set(pendingKey(), stashed!);
        const freshEdit = createEditFlow(panel);
        const offFresh = freshEdit.connect();
        expect(order.shownPlaces().find((p) => p.id === poolId)?.name).toBe("暫存地點名稱");
        expect(storage.get(pendingKey())).toBeUndefined();
        offFresh();

        // remote delete of pool-edit notifies and clears stash
        edit.openPoolEdit(poolId);
        edit.form!.name = "被刪掉的地點";
        fireVis("hidden");
        expect(storage.get(pendingKey())).toBeTruthy();
        order.removePlace(poolId);
        await flush();
        edit.checkActive();
        expect(edit.target).toBeNull();
        expect(storage.get(pendingKey())).toBeUndefined();
        expect(notices.at(-1)).toBe("「被刪掉的地點」已被其他裝置刪除");

        // local closePoolFor before removePlace emits no notice
        const poolId2 = order.rawTripDoc()!.pool[0].id;
        const noticeCount = notices.length;
        edit.openPoolEdit(poolId2);
        edit.closePoolFor(poolId2);
        order.removePlace(poolId2);
        await flush();
        edit.checkActive();
        expect(notices.length).toBe(noticeCount);

        // read-only downgrade closes create, pool-create, and pool-edit with notice
        const store = order.getStore()!;
        const poolId3 = order.rawTripDoc()!.pool[0].id;
        for (const opener of [
            () => edit.openCreate(0),
            () => edit.openPoolCreate(),
            () => edit.openPoolEdit(poolId3),
        ]) {
            store.entry = { ...store.entry, role: "edit" };
            opener();
            expect(edit.form).not.toBeNull();
            const beforeLen = notices.length;
            store.entry = { ...store.entry, role: "view" };
            edit.checkActive();
            expect(edit.target).toBeNull();
            expect(notices.slice(beforeLen)).toEqual(["權限已改為唯讀，未儲存剛才的修改"]);
        }

        off();
    });

    it("flushOnUnload stashes and persists without clearing stash, and restoreStash is idempotent for item and pool-edit", () => {
        const off = edit.connect();

        // 1. item: flushOnUnload writes both localStorage stash and Yjs, leaving stash intact
        const origItemName = order.shownDays()[0].items.find((x) => x.id === "sensoji")?.name;
        edit.openEdit(0, "sensoji", true);
        edit.form!.name = "卸載儲存行程";
        edit.flushOnUnload();
        expect(edit.target).toBeNull();
        expect(rawItem(0, "sensoji").title ?? order.shownDays()[0].items.find((x) => x.id === "sensoji")?.name).toBe("卸載儲存行程");
        const itemStash = storage.get(pendingKey());
        expect(itemStash).toBeTruthy();
        expect(JSON.parse(itemStash!).res.name).toBe("卸載儲存行程");

        // Reconnecting when change is already applied clears stash without adding an extra undo step
        const logBeforeItem = order.changeLog().length;
        const freshItemEdit = createEditFlow(panel);
        const offFreshItem = freshItemEdit.connect();
        expect(storage.get(pendingKey())).toBeUndefined();
        expect(order.changeLog().length).toBe(logBeforeItem);
        offFreshItem();
        order.undo();
        expect(order.shownDays()[0].items.find((x) => x.id === "sensoji")?.name).toBe(origItemName);

        // 2. pool-edit: flushOnUnload writes both localStorage stash and Yjs, leaving stash intact
        const poolId = order.rawTripDoc()!.pool[0].id;
        const origPoolName = order.shownPlaces().find((p) => p.id === poolId)?.name;
        edit.openPoolEdit(poolId);
        edit.form!.name = "卸載儲存地點";
        edit.form!.queue = "25";
        edit.flushOnUnload();
        expect(edit.target).toBeNull();
        expect(order.shownPlaces().find((p) => p.id === poolId)?.name).toBe("卸載儲存地點");
        const poolStash = storage.get(pendingKey());
        expect(poolStash).toBeTruthy();
        expect(JSON.parse(poolStash!).kind).toBe("pool-edit");

        // Reconnecting when pool-edit change is already applied clears stash without adding an extra undo step
        const logBeforePool = order.changeLog().length;
        const freshPoolEdit = createEditFlow(panel);
        const offFreshPool = freshPoolEdit.connect();
        expect(storage.get(pendingKey())).toBeUndefined();
        expect(order.changeLog().length).toBe(logBeforePool);
        offFreshPool();
        order.undo();
        expect(order.shownPlaces().find((p) => p.id === poolId)?.name).toBe(origPoolName);

        // Verify pool-edit restoreStash merges untouched remote field when replaying an unapplied stash
        const origBefore = new ItemForm(order.draftForPoolEdit(poolId)!).result();
        const unapplied = { ...origBefore, name: "未套用地名" };
        order.updatePoolPlace(poolId, { ...origBefore, duration: 120 });
        storage.set(
            pendingKey(),
            JSON.stringify({
                tripKey: order.activeEntry()!.localId,
                kind: "pool-edit",
                id: poolId,
                before: origBefore,
                res: unapplied,
            }),
        );
        const mergeEdit = createEditFlow(panel);
        const offMerge = mergeEdit.connect();
        expect(storage.get(pendingKey())).toBeUndefined();
        expect(order.shownPlaces().find((p) => p.id === poolId)?.name).toBe("未套用地名");
        expect(order.rawTripDoc()!.pool.find((p) => p.id === poolId)?.duration).toBe(120);
        offMerge();

        off();
    });

    it("clears stale airport place reference when transit airport or local terminal changes and duplicates transit", () => {
        expect(rawItem(0, "nrt").place).toBe("p_nrt");
        const copyId = order.duplicateItem(0, "nrt")!;
        expect(rawItem(0, copyId).transit).toEqual({
            mode: "flight",
            show: "arrive",
            number: "JX800",
            from: "TPE",
            fromTerminal: "T1",
            to: "NRT",
            toTerminal: "T2",
            arriveDate: "2027-03-01",
            arriveTime: "12:00",
        });

        // Changing transitNo clears place because transitLocChanged only fires on endpoint/terminal/show/placeData changes
        const f1 = new ItemForm(order.draftForItem(0, "nrt")!);
        const b1 = f1.result();
        f1.transitNo = "JX802";
        order.updateItem(0, "nrt", f1.changes(b1), b1);
        expect(rawItem(0, "nrt").place).toBe("p_nrt");
        expect(rawItem(0, "nrt").transit).toMatchObject({
            number: "JX802",
            from: "TPE",
            fromTerminal: "T1",
            to: "NRT",
            toTerminal: "T2",
        });

        // Changing local terminal (toTerminal on arrive flight) clears stale place reference and updates display name
        const fTerm = new ItemForm(order.draftForItem(0, "nrt")!);
        const bTerm = fTerm.result();
        fTerm.transitToTerminal = "T3";
        order.updateItem(0, "nrt", fTerm.changes(bTerm), bTerm);
        expect(rawItem(0, "nrt").place).toBeUndefined();
        expect(rawItem(0, "nrt").title).toBeUndefined();
        expect(order.shownDays()[0].items.find((x) => x.id === "nrt")?.name).toBe("成田機場第 3 航廈");
        order.undo();
        expect(rawItem(0, "nrt").place).toBe("p_nrt");

        // Changing local airport clears stale place reference and title
        const f2 = new ItemForm(order.draftForItem(0, "nrt")!);
        const b2 = f2.result();
        f2.transitTo = "HND";
        f2.transitToTerminal = "T3";
        order.updateItem(0, "nrt", f2.changes(b2), b2);
        expect(rawItem(0, "nrt").place).toBeUndefined();
        expect(rawItem(0, "nrt").title).toBeUndefined();
        expect(order.shownDays()[0].items.find((x) => x.id === "nrt")?.name).toBe("羽田機場第 3 航廈");

        // Single undo restores previous airport and place
        order.undo();
        expect(rawItem(0, "nrt").place).toBe("p_nrt");
        expect(rawItem(0, "nrt").transit?.to).toBe("NRT");
    });
});
