import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { readDoc, removePlace } from "../src/lib/ops";
import { sampleTrip } from "../src/lib/sample";
import type { TripDoc } from "../src/lib/schema";
import { importPlain } from "../src/lib/ydoc";

let order: typeof import("../src/design/order.svelte");

const plain = (): TripDoc => JSON.parse(JSON.stringify(order.rawTripDoc()));
const item = (di: number, id: string) => plain().days[di].items.find((x) => x.id === id)!;
const poolEntry = (id: string) => plain().pool.find((x) => x.id === id);

const result = (patch: Partial<ItemEditorResult>): ItemEditorResult => ({
    dayIndex: 0,
    name: "測試地點",
    start: "",
    booked: false,
    end: "",
    category: "",
    priority: "",
    ...patch,
});

/** 打開東京範例；change 可以先修改行程的內容 */
async function open(change?: (doc: TripDoc) => void): Promise<void> {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    order = await import("../src/design/order.svelte");
    await order.initSession();
    await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
    if (!change) return;
    const doc = plain();
    change(doc);
    expect(await order.importTripYaml(doc)).toBeTruthy();
}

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
    order?.getStore()?.destroy();
    vi.unstubAllGlobals();
});

describe("從景點池拖進子行程和備案", () => {
    it.each([
        ["sub", "subs"],
        ["backup", "backups"],
    ] as const)("%s：離開景點池、接在最後面，內容從地點補齊，復原一次兩邊都回來", async (kind, key) => {
        await open((doc) => {
            // 景點池的這一筆只記地點，名稱、類別和停留時間都在地點裡
            Object.assign(doc.places.find((p) => p.id === "p_ueno")!, { category: "sight", duration: 75 });
            doc.pool = doc.pool.map((x) => (x.place === "p_ueno" ? { id: x.id, place: "p_ueno" } : x));
        });
        const before = plain();
        const entry = before.pool.find((x) => x.place === "p_ueno")!;
        const rows = item(0, "sensoji")[key] ?? [];

        expect(order.movePoolToPart(0, "sensoji", kind, entry.id)).toBe(rows.length);
        const after = item(0, "sensoji")[key]!;
        expect(after.slice(0, -1)).toEqual(rows);
        expect(after.at(-1)).toEqual({ id: expect.any(String), name: "上野公園", place: "p_ueno", category: "sight", duration: 75 });
        expect(new Set(after.map((x) => x.id)).size).toBe(after.length);
        expect(poolEntry(entry.id)).toBeUndefined();
        expect(plain().days[0].items.map((x) => x.id)).toEqual(before.days[0].items.map((x) => x.id));

        order.undo();
        expect(plain()).toEqual(before);
    });

    it("景點池自己填的名稱、類別和停留優先，備註變成說明，其他欄位不帶過去", async () => {
        await open((doc) => {
            doc.pool.push({
                id: "note", name: "巷口小店", category: "food", duration: 20, priority: "must", queue: 15, leadTime: 5, notes: "只收現金",
                info: [{ k: "地址", v: "某處" }], tips: [{ kind: "food", text: "布丁" }],
            });
        });
        order.movePoolToPart(0, "sensoji", "backup", "note");
        expect(item(0, "sensoji").backups!.at(-1)).toEqual({ id: expect.any(String), name: "巷口小店", category: "food", duration: 20, note: "只收現金" });
    });

    it("複製出來的行程沿用來源的子行程時，原本的也留著，來源不變", async () => {
        await open((doc) => {
            doc.days[1].items.push({ id: "copied", origin: "sensoji", place: "p_sensoji" });
        });
        const source = item(0, "sensoji");
        const id = plain().pool[1].id;
        expect(order.movePoolToPart(1, "copied", "sub", id)).toBe(source.subs!.length);
        expect(item(1, "copied").subs!.slice(0, -1)).toEqual(source.subs);
        expect(item(1, "copied").backups).toBeUndefined();
        expect(item(0, "sensoji")).toEqual(source);
    });

    it("行程或景點已經不在時什麼都不改", async () => {
        await open();
        const before = plain();
        expect(order.movePoolToPart(0, "gone", "sub", before.pool[0].id)).toBeUndefined();
        expect(order.movePoolToPart(99, "sensoji", "sub", before.pool[0].id)).toBeUndefined();
        expect(order.movePoolToPart(0, "sensoji", "sub", "gone")).toBeUndefined();
        expect(plain()).toEqual(before);
    });

    it("預覽：只在已經有同名的時候提示，地圖不再顯示拖著的行程", async () => {
        await open();
        const id = plain().pool.find((x) => x.place === "p_ueno")!.id;
        order.previewDrop("pool", id, 0, 0);
        expect(order.dragging.preview).not.toBeNull();
        expect(order.previewPart(0, "sensoji", "backup", id)).toBe("");
        expect(order.dragging).toMatchObject({ day: -1, preview: null, id: "" });
        order.movePoolToPart(0, "sensoji", "backup", id);
        order.undo();
        const copy = order.duplicatePlace(id)!;
        order.movePoolToPart(0, "sensoji", "backup", id);
        expect(order.previewPart(0, "sensoji", "backup", copy)).toBe("已有 上野公園");
        expect(order.previewPart(0, "sensoji", "sub", copy)).toBe("");
    });
});

describe("修改子行程和備案時保留對應的地點", () => {
    const parts = {
        subs: [{ id: "s_a", name: "雷門", place: "p_ueno" }, { id: "s_b", name: "仲見世通" }],
        backups: [{ id: "b_a", name: "咖啡廳", place: "p_ueno", duration: 30 }, { id: "b_b", name: "道具街", place: "p_skytree" }],
    };
    beforeEach(() => open((doc) => void Object.assign(doc.days[0].items.find((x) => x.id === "sensoji")!, structuredClone(parts))));
    const refs = (rows: { id: string; name: string; place?: string }[] = []) => rows.map((x) => [x.id, x.name, x.place]);

    it.each([
        ["sub", "subs"],
        ["backup", "backups"],
    ] as const)("%s：新增、修改或刪除其中一個，其他的 id 和地點不變", (kind, key) => {
        const [a, b] = refs(parts[key]);
        order.updatePart(0, "sensoji", kind, 1, result({ name: b[1]!, duration: 45, note: "改了說明" }));
        expect(refs(item(0, "sensoji")[key])).toEqual([a, b]);
        expect(item(0, "sensoji")[key]![1]).toMatchObject({ duration: 45, note: "改了說明" });

        order.updatePart(0, "sensoji", kind, null, result({ name: "新的" }));
        const added = refs(item(0, "sensoji")[key]);
        expect(added.slice(0, 2)).toEqual([a, b]);
        expect(new Set(added.map(([id]) => id)).size).toBe(3);

        order.updatePart(0, "sensoji", kind, 0, null);
        expect(refs(item(0, "sensoji")[key])).toEqual(added.slice(1));
    });

    it("改了名稱就不再對應原本的地點，但還是同一筆", () => {
        order.updatePart(0, "sensoji", "backup", 0, result({ name: "別的店" }));
        expect(refs(item(0, "sensoji").backups)).toEqual([["b_a", "別的店", undefined], ["b_b", "道具街", "p_skytree"]]);
    });

    it("儲存行程的表單：重新排列和刪除後，同名的還是對應原本的地點", () => {
        const draft = order.draftForItem(0, "sensoji")!;
        order.updateItem(0, "sensoji", result({
            name: draft.name, category: draft.category, priority: draft.priority,
            subs: draft.subs.slice(1), backups: [...draft.backups].reverse(), info: draft.info, notes: draft.notes,
        }));
        expect(refs(item(0, "sensoji").subs)).toEqual([["s_b", "仲見世通", undefined]]);
        expect(refs(item(0, "sensoji").backups)).toEqual([["b_b", "道具街", "p_skytree"], ["b_a", "咖啡廳", "p_ueno"]]);
    });

    it("名稱相同的兩筆各自保留", () => {
        order.updatePart(0, "sensoji", "backup", null, result({ name: "咖啡廳" }));
        const ids = refs(item(0, "sensoji").backups);
        expect(ids[0]).toEqual(["b_a", "咖啡廳", "p_ueno"]);
        expect(ids[2][0]).not.toBe("b_a");
        expect(ids[2][2]).toBeUndefined();
    });
});

it("刪除地點時，子行程和備案留著名稱，不再對應地點", () => {
    const trip = sampleTrip();
    const target = trip.days[0].items.find((x) => x.id === "i_sensoji")!;
    target.subs = [{ id: "s1", name: "咖啡廳", place: "p_cafe" }, { id: "s2", name: "上野", place: "p_ueno" }];
    const doc = new Y.Doc();
    importPlain(doc, trip);
    removePlace(doc, "x", "p_cafe");
    const after = readDoc(doc).days[0].items.find((x) => x.id === "i_sensoji")!;
    expect(after.subs).toEqual([{ id: "s1", name: "咖啡廳" }, { id: "s2", name: "上野", place: "p_ueno" }]);
    expect(after.backups!.find((x) => x.id === "bk_cafe")!.place).toBeUndefined();
});
