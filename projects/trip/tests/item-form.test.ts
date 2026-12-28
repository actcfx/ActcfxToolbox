import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditPanel } from "../src/design/editFlow.svelte";
import { editsInPlace, ItemForm } from "../src/design/itemForm.svelte";
import { emptyDraft, itemToDraft, type ItemEditorDraft, type ItemEditorResult } from "../src/design/itemPatch";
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
    it("only edits regular items in place", () => {
        expect(editsInPlace(baseDraft())).toBe(true);
        expect(editsInPlace(null)).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "create" }))).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "flight" }))).toBe(false);
        expect(editsInPlace(baseDraft({ mode: "hotel-am" }))).toBe(false);
        expect(editsInPlace(baseDraft({ name: "入住 淺草飯店" }))).toBe(false);
        expect(editsInPlace(baseDraft({ name: "退房 淺草飯店" }))).toBe(false);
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

    it("omits cleared clearName and clearMin from result", () => {
        const it = itemToDraft({ id: "x", time: "10:00", end: "11:00", name: "測試", fixed: false, stayMin: 60 }, 0, "10:00");
        const form = new ItemForm(it);
        expect(form.result()).not.toHaveProperty("clearName");
        expect(form.result()).not.toHaveProperty("clearMin");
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
});
