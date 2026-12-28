import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditPanel } from "../src/design/editFlow.svelte";
import { render } from "svelte/server";
import TravelEditor from "../src/components/composite/TravelEditor.svelte";
import { schemaTravelToDesign } from "../src/design/docAdapter";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { travelToDraft } from "../src/design/travelPatch";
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

    it("直接編輯行程：原地編輯一定打開資訊，取消後關閉，資訊也不留著", () => {
        panel.travel = { di: 0, id: "skytree" };
        edit.openEdit(1, "ueno", false);
        expect(panel).toMatchObject({ day: 1, travel: null, item: "ueno" });
        expect(panel.beforeOpen).toHaveBeenCalledTimes(1);
        expect(edit.key).toBe("edit:1:ueno");
        expect(edit.draft?.name).toBe("上野公園");
        expect(edit.form?.name).toBe("上野公園");
        edit.cancelEdit();
        expect([edit.target, edit.draft, edit.form, edit.key, panel.item]).toEqual([null, null, null, "", ""]);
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

    it("新增行程和修改飯店", () => {
        edit.openCreate(2);
        const before = ids(2).length;
        edit.saveEdit(res({ dayIndex: 3 }));
        expect(ids(2)).toHaveLength(before);
        expect(panel).toMatchObject({ day: 3, item: "" });
        edit.openEdit(1, "hotel-am", true);
        edit.saveEdit(res({ dayIndex: 1, name: "新飯店", start: "08:15" }));
        expect(order.shownDays()[1].start?.name).toBe("新飯店");
        expect(panel).toMatchObject({ day: 1, item: "hotel-am" });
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

    it("景點池：新增、修改和刪除", () => {
        panel.item = "sensoji";
        edit.openPoolCreate();
        expect(panel.item).toBe("");
        edit.saveEdit(res({ name: "新景點" }));
        const id = pool()[0];
        edit.openPoolEdit(id);
        expect(edit.draft?.name).toBe("新景點");
        edit.saveEdit(res({ name: "改名" }));
        edit.openPoolEdit(id);
        expect(edit.draft?.name).toBe("改名");
        edit.deleteFromEdit();
        expect(pool()).not.toContain(id);
        expect(panel.remove).not.toHaveBeenCalled();
    });

    it("只關閉正在編輯同一個行程的表單", () => {
        edit.openEdit(0, "skytree", false);
        edit.closeFor("sensoji");
        expect(edit.target).not.toBeNull();
        edit.closeFor("skytree");
        expect(edit.target).toBeNull();
        edit.openPoolEdit("淺草寺");
        edit.closeFor("淺草寺");
        expect(edit.target).not.toBeNull();
        edit.close();
        expect(edit.target).toBeNull();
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
