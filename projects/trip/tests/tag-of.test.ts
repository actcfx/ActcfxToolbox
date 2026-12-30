import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { designSampleDoc, docToDesignView, mergeItemIntoPoolEntry } from "../src/design/docAdapter";
import type { ItemEditorResult } from "../src/design/itemPatch";
import { readDoc, swapBackup } from "../src/lib/ops";
import type { Item, Place, PoolEntry } from "../src/lib/schema";
import { categoryOf, priorityOf } from "../src/lib/tagOf";
import { parseYaml, toYaml } from "../src/lib/yaml";
import { importPlain, indexIn, list, mapFrom, patchYMap, rootMap } from "../src/lib/ydoc";
import { applyTripMutation, dryRunMutation, MutateRequest } from "../worker/mutate";
import { dayDetail, poolList } from "../worker/view";

type Order = typeof import("../src/design/order.svelte");

let order: Order;

async function open(): Promise<void> {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    order = await import("../src/design/order.svelte");
    await order.initSession();
    await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
    await new Promise((resolve) => setTimeout(resolve, 20));
}

const rawItem = (di: number, id: string) => order.rawTripDoc()!.days[di].items.find((x) => x.id === id);
const poolEntry = (id: string) => order.rawTripDoc()!.pool.find((x) => x.id === id);

function setRawItem(di: number, id: string, patch: Record<string, unknown>): void {
    const store = order.getStore()!;
    store.transact("測試", () => {
        const items = list(list(rootMap(store.doc), "days").get(di), "items");
        patchYMap(items.get(indexIn(items, id)), patch);
    });
}

function setRawPool(id: string, patch: Record<string, unknown>): void {
    const store = order.getStore()!;
    store.transact("測試", () => {
        const pool = list(rootMap(store.doc), "pool");
        patchYMap(pool.get(indexIn(pool, id)), patch);
    });
}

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

function makeDoc() {
    const y = new Y.Doc();
    importPlain(y, designSampleDoc());
    return y;
}

function runMutate(y: Y.Doc, raw: unknown) {
    const req = MutateRequest.parse(raw);
    dryRunMutation(Y.encodeStateAsUpdate(y), "Claude（AI）", req);
    return applyTripMutation(y, "Claude（AI）", req);
}

describe("categoryOf / priorityOf 優先順序", () => {
    it("遵守本身值 > 本身 no* > 來源值 > 來源 no* > 地點值，舊資料同時有值與 no* 時以值為準", () => {
        const place = { category: "sight" as const, priority: "must" as const };
        expect(categoryOf({}, {}, place)).toBe("sight");
        expect(categoryOf({}, { category: "food" }, place)).toBe("food");
        expect(categoryOf({}, { noCategory: true }, place)).toBeUndefined();
        expect(categoryOf({ noCategory: true }, { category: "food" }, place)).toBeUndefined();
        expect(categoryOf({ category: "shop" }, { noCategory: true }, place)).toBe("shop");
        expect(categoryOf({ category: "food", noCategory: true }, place)).toBe("food");
        expect(categoryOf(undefined, { noCategory: true }, place)).toBeUndefined();

        expect(priorityOf({}, {}, place)).toBe("must");
        expect(priorityOf({}, { priority: "want" }, place)).toBe("want");
        expect(priorityOf({}, { noPriority: true }, place)).toBeUndefined();
        expect(priorityOf({ noPriority: true }, { priority: "want" }, place)).toBeUndefined();
        expect(priorityOf({ priority: "maybe" }, { noPriority: true }, place)).toBe("maybe");
        expect(priorityOf({ priority: "want", noPriority: true }, place)).toBe("want");
    });
});

describe("介面狀態與 Yjs 操作：noCategory / noPriority", () => {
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

    it("把有地點分類與優先度的項目改成無，復原一次回復；重選新標籤或改名脫離地點會清除旗標", async () => {
        await open();
        expect(order.draftForItem(0, "sensoji")).toMatchObject({ category: "景點", priority: "必去" });
        expect(order.shownDays()[0].items.find((x) => x.id === "sensoji")?.cat).toBe("景點・必去");

        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "", priority: "" }));
        expect(rawItem(0, "sensoji")).toMatchObject({ noCategory: true, noPriority: true });
        expect(rawItem(0, "sensoji")?.category).toBeUndefined();
        expect(rawItem(0, "sensoji")?.priority).toBeUndefined();
        expect(order.draftForItem(0, "sensoji")).toMatchObject({ category: "", priority: "" });
        expect(order.shownDays()[0].items.find((x) => x.id === "sensoji")?.cat).toBeUndefined();

        order.undo();
        expect(rawItem(0, "sensoji")?.noCategory).toBeUndefined();
        expect(rawItem(0, "sensoji")?.noPriority).toBeUndefined();
        expect(order.draftForItem(0, "sensoji")).toMatchObject({ category: "景點", priority: "必去" });
        expect(order.shownDays()[0].items.find((x) => x.id === "sensoji")?.cat).toBe("景點・必去");

        // 改成無之後再重選新分類與優先度，旗標清除
        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "", priority: "" }));
        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "美食", priority: "想去" }));
        expect(rawItem(0, "sensoji")).toMatchObject({ category: "food", priority: "want" });
        expect(rawItem(0, "sensoji")?.noCategory).toBeUndefined();
        expect(rawItem(0, "sensoji")?.noPriority).toBeUndefined();

        // 改成無之後再改名（脫離地點），旗標清除
        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "", priority: "" }));
        expect(rawItem(0, "sensoji")).toMatchObject({ noCategory: true, noPriority: true });
        order.updateItem(0, "sensoji", result({ name: "自由散策", category: "", priority: "" }));
        expect(rawItem(0, "sensoji")?.place).toBeUndefined();
        expect(rawItem(0, "sensoji")?.noCategory).toBeUndefined();
        expect(rawItem(0, "sensoji")?.noPriority).toBeUndefined();
    });

    it("duplicateItem 保留旗標，複製項目也遵守 origin 的 noCategory / noPriority 覆寫", async () => {
        await open();
        // 來源自己設成無：複製出的項目保留旗標
        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "", priority: "" }));
        const copy1 = order.duplicateItem(0, "sensoji")!;
        expect(rawItem(0, copy1)).toMatchObject({ noCategory: true, noPriority: true });
        expect(order.draftForItem(0, copy1)).toMatchObject({ category: "", priority: "" });

        // 複製項目本身沒設標籤，沿用 origin 的 noCategory / noPriority
        setRawItem(0, copy1, { noCategory: null, noPriority: null });
        expect(order.draftForItem(0, copy1)).toMatchObject({ category: "", priority: "" });
        expect(order.shownDays()[0].items.find((x) => x.id === copy1)?.cat).toBeUndefined();

        // origin 有明確分類時，複製項目仍可改成無來覆寫 origin
        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "美食", priority: "想去" }));
        order.updateItem(0, copy1, result({ name: "淺草寺", category: "", priority: "" }));
        expect(rawItem(0, copy1)).toMatchObject({ noCategory: true, noPriority: true });
        expect(order.draftForItem(0, copy1)).toMatchObject({ category: "", priority: "" });
        expect(order.draftForItem(0, "sensoji")).toMatchObject({ category: "美食", priority: "想去" });
    });

    it("toPool → movePoolToDay 保留旗標，mergeItemIntoPoolEntry 正確解決衝突", async () => {
        await open();
        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "", priority: "" }));
        const poolId = order.toPool(0, "sensoji", 0)!;
        expect(poolEntry(poolId)).toMatchObject({ noCategory: true, noPriority: true });
        expect(poolEntry(poolId)?.category).toBeUndefined();
        expect(poolEntry(poolId)?.priority).toBeUndefined();
        expect(order.draftForPoolEdit(poolId)).toMatchObject({ category: "", priority: "" });

        const movedId = order.movePoolToDay(0, poolId, 0)!;
        expect(rawItem(0, movedId)).toMatchObject({ noCategory: true, noPriority: true });
        expect(order.draftForItem(0, movedId)).toMatchObject({ category: "", priority: "" });

        const places = new Map<string, Place>([["p_sensoji", { id: "p_sensoji", name: "淺草寺", category: "sight", priority: "must" }]]);
        const entryWithTag: PoolEntry = { id: "pool_1", place: "p_sensoji", category: "sight", priority: "must" };
        const itemWithNoTag: Item = { id: "i_1", place: "p_sensoji", noCategory: true, noPriority: true };
        const merged1 = mergeItemIntoPoolEntry(entryWithTag, itemWithNoTag, places);
        expect(merged1).toMatchObject({ noCategory: true, noPriority: true });
        expect(merged1).not.toHaveProperty("category");
        expect(merged1).not.toHaveProperty("priority");

        const entryWithNoTag: PoolEntry = { id: "pool_1", place: "p_sensoji", noCategory: true, noPriority: true };
        const itemWithTag: Item = { id: "i_2", place: "p_sensoji", category: "food", priority: "want" };
        const merged2 = mergeItemIntoPoolEntry(entryWithNoTag, itemWithTag, places);
        expect(merged2).toMatchObject({ category: "food", priority: "want" });
        expect(merged2).not.toHaveProperty("noCategory");
        expect(merged2).not.toHaveProperty("noPriority");
    });

    it("updatePoolPlace 設成無會保留旗標，movePoolToPart 不會把地點分類抄進子行程或備案", async () => {
        await open();
        order.updatePoolPlace("淺草寺", result({ name: "淺草寺", category: "", priority: "" }));
        expect(poolEntry("淺草寺")).toMatchObject({ noCategory: true, noPriority: true });
        expect(order.draftForPoolEdit("淺草寺")).toMatchObject({ category: "", priority: "" });

        const subIdx = order.movePoolToPart(0, "skytree", "sub", "淺草寺")!;
        expect(rawItem(0, "skytree")?.subs?.[subIdx]?.category).toBeUndefined();

        order.undo();
        const bkIdx = order.movePoolToPart(0, "skytree", "backup", "淺草寺")!;
        expect(rawItem(0, "skytree")?.backups?.[bkIdx]?.category).toBeUndefined();
    });

    it("換地點與新增：未標記項目沿用新地點預設、清空已顯示標籤會寫旗標、入住退房不寫旗標", async () => {
        await open();
        // 未標記的自由項目換到淺草寺：沿用淺草寺的分類與優先度
        const freeId = order.createItem(result({ name: "待定景點", category: "", priority: "" }));
        order.updateItem(0, freeId, result({ name: "淺草寺", place: { googlePlaceId: "g-sensoji", name: "淺草寺" }, category: "", priority: "" }));
        expect(rawItem(0, freeId)?.noCategory).toBeUndefined();
        expect(rawItem(0, freeId)?.noPriority).toBeUndefined();
        expect(order.draftForItem(0, freeId)).toMatchObject({ category: "景點", priority: "必去" });

        // 原本有顯示分類／優先度的項目，換地點時清空成無：寫入旗標
        order.updateItem(0, freeId, result({ name: "東京晴空塔", place: { googlePlaceId: "g-skytree", name: "東京晴空塔" }, category: "", priority: "" }));
        expect(rawItem(0, freeId)).toMatchObject({ noCategory: true, noPriority: true });
        expect(order.draftForItem(0, freeId)).toMatchObject({ category: "", priority: "" });

        // 新增行程時把 Google 自動帶入的分類清成無：只寫 noCategory，不寫 noPriority
        const createdId = order.createItem(
            result({
                name: "新咖啡店",
                place: { googlePlaceId: "g-cafe", name: "新咖啡店", category: "food" },
                category: "",
                priority: "",
            }),
        );
        expect(rawItem(0, createdId)?.noCategory).toBe(true);
        expect(rawItem(0, createdId)?.noPriority).toBeUndefined();

        // 新增景點池時把 Google 自動帶入的分類清成無：只寫 noCategory，不寫 noPriority
        const createdPoolId = order.createPoolPlace(
            result({
                name: "新甜點店",
                place: { googlePlaceId: "g-sweet", name: "新甜點店", category: "food" },
                category: "",
                priority: "",
            }),
        );
        expect(poolEntry(createdPoolId)?.noCategory).toBe(true);
        expect(poolEntry(createdPoolId)?.noPriority).toBeUndefined();

        // 入住自動項目換地點不寫入 noCategory / noPriority
        const stayDraft = order.draftForItem(0, "in1")!;
        order.updateItem(0, "in1", result({ name: stayDraft.name, place: { googlePlaceId: "g-hotel-new", name: "新飯店" }, category: "", priority: "" }));
        expect(rawItem(0, "in1")).not.toHaveProperty("noCategory");
        expect(rawItem(0, "in1")).not.toHaveProperty("noPriority");
    });

    it("舊資料同時含有 category 與 noCategory: true 時仍顯示分類，儲存後會清掉殘留旗標", async () => {
        await open();
        setRawItem(0, "sensoji", { category: "food", noCategory: true, priority: "want", noPriority: true });
        expect(order.draftForItem(0, "sensoji")).toMatchObject({ category: "美食", priority: "想去" });
        expect(order.shownDays()[0].items.find((x) => x.id === "sensoji")?.cat).toBe("美食・想去");

        order.updateItem(0, "sensoji", result({ name: "淺草寺", category: "美食", priority: "想去" }));
        expect(rawItem(0, "sensoji")).toMatchObject({ category: "food", priority: "want" });
        expect(rawItem(0, "sensoji")?.noCategory).toBeUndefined();
        expect(rawItem(0, "sensoji")?.noPriority).toBeUndefined();

        // 景點池也相容舊資料
        setRawPool("淺草寺", { category: "shop", noCategory: true });
        expect(order.draftForPoolEdit("淺草寺")?.category).toBe("購物");

        // 沒有 noCategory / noPriority 的舊 YAML 行為維持不變
        const parsed = parseYaml(toYaml(designSampleDoc()));
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
            const view = docToDesignView(parsed.doc);
            expect(view.days[0].items.find((x) => x.id === "sensoji")?.cat).toBe("景點・必去");
        }
    });
});

describe("swapBackup 處理 noCategory", () => {
    it("原項目設成 noCategory: true 時，備案不會繼承地點分類；換入無分類備案會寫上 noCategory: true，換入有分類備案會清掉", () => {
        const y = makeDoc();
        const dayDate = readDoc(y).days[0].date;
        const items = list(list(rootMap(y), "days").get(0), "items");
        const idx = indexIn(items, "sensoji");
        const m = items.get(idx);
        patchYMap(m, { category: null, noCategory: true });

        // 先換入沒有 category 的備案（bk_kappabashi，其 place p_kappabashi 有 category: "shop"）
        swapBackup(y, "測試", dayDate, "sensoji", "bk_kappabashi");
        const after1 = readDoc(y).days[0].items.find((x) => x.id === "sensoji")!;
        expect(after1.place).toBe("p_kappabashi");
        expect(after1.category).toBeUndefined();
        expect(after1.noCategory).toBe(true);
        expect(after1.backups?.[0].place).toBe("p_sensoji");
        expect(after1.backups?.[0].category).toBeUndefined();

        // 再換入有明確 category 的備案，會清掉 noCategory
        const backupsArr = m.get("backups") as Y.Array<Y.Map<unknown>>;
        backupsArr.push([mapFrom({ id: "bk_food", name: "午餐訂位", place: "p_lunch", category: "food", duration: 50 })]);
        swapBackup(y, "測試", dayDate, "sensoji", "bk_food");
        const after2 = readDoc(y).days[0].items.find((x) => x.id === "sensoji")!;
        expect(after2.category).toBe("food");
        expect(after2.noCategory).toBeUndefined();
    });
});

describe("MCP view 與 mutate 支援 noCategory / noPriority", () => {
    it("update_items 傳入 null 會設定旗標，dayDetail / poolList 不洩漏旗標且正確計算，pool_to_day / item_to_pool 來回保留", () => {
        const y = makeDoc();
        // 1. 將淺草寺的分類與優先度設成 null
        runMutate(y, {
            command: {
                kind: "update_items",
                items: [{ id: "sensoji", day: "D1", patch: { category: null, priority: null } }],
                pool: [{ id: "淺草寺", patch: { category: null, priority: null } }],
            },
        });

        const rawSensoji = readDoc(y).days[0].items.find((x) => x.id === "sensoji")!;
        expect(rawSensoji.noCategory).toBe(true);
        expect(rawSensoji.noPriority).toBe(true);
        const rawPool = readDoc(y).pool.find((x) => x.id === "淺草寺")!;
        expect(rawPool.noCategory).toBe(true);
        expect(rawPool.noPriority).toBe(true);

        // dayDetail 與 poolList 不洩漏 noCategory / noPriority，且 category / priority 為 undefined
        const detail = dayDetail(readDoc(y), 0);
        const detailItem = detail.items.find((x) => x.id === "sensoji")!;
        expect(detailItem.category).toBeUndefined();
        expect(detailItem.priority).toBeUndefined();
        expect(detailItem).not.toHaveProperty("noCategory");
        expect(detailItem).not.toHaveProperty("noPriority");

        const pools = poolList(readDoc(y));
        const poolView = pools.find((x) => x.id === "淺草寺")!;
        expect(poolView.category).toBeUndefined();
        expect(poolView.priority).toBeUndefined();
        expect(poolView).not.toHaveProperty("noCategory");
        expect(poolView).not.toHaveProperty("noPriority");

        // 2. 入住項目與班機不寫入 noCategory / noPriority
        runMutate(y, {
            force: true,
            command: {
                kind: "update_items",
                items: [
                    { id: "in1", day: "D1", patch: { category: null, priority: null } },
                    { id: "nrt", day: "D1", patch: { category: null, priority: null } },
                ],
            },
        });
        expect(readDoc(y).days[0].items.find((x) => x.id === "in1")).not.toHaveProperty("noCategory");
        expect(readDoc(y).days[0].items.find((x) => x.id === "nrt")).not.toHaveProperty("noCategory");

        // 3. pool_to_day → item_to_pool 來回保留旗標
        const toDayRes = runMutate(y, {
            command: {
                kind: "move_items",
                moves: [{ action: "pool_to_day", poolId: "淺草寺", toDay: "D2" }],
            },
        });
        const addedItemId = toDayRes.created.items![0];
        const addedItem = readDoc(y).days[1].items.find((x) => x.id === addedItemId)!;
        expect(addedItem.noCategory).toBe(true);
        expect(addedItem.noPriority).toBe(true);

        const toPoolRes = runMutate(y, {
            command: {
                kind: "move_items",
                moves: [{ action: "item_to_pool", id: addedItemId, fromDay: "D2" }],
            },
        });
        const backPoolId = toPoolRes.created.pool![0];
        const backPool = readDoc(y).pool.find((x) => x.id === backPoolId)!;
        expect(backPool.noCategory).toBe(true);
        expect(backPool.noPriority).toBe(true);

        // 4. 再設回具體標籤會清掉旗標
        runMutate(y, {
            command: {
                kind: "update_items",
                items: [{ id: "sensoji", day: "D1", patch: { category: "food", priority: "want" } }],
                pool: [{ id: backPoolId, patch: { category: "shop", priority: "maybe" } }],
            },
        });
        const restoredItem = readDoc(y).days[0].items.find((x) => x.id === "sensoji")!;
        expect(restoredItem.category).toBe("food");
        expect(restoredItem.noCategory).toBeUndefined();
        expect(restoredItem.priority).toBe("want");
        expect(restoredItem.noPriority).toBeUndefined();

        const restoredPool = readDoc(y).pool.find((x) => x.id === backPoolId)!;
        expect(restoredPool.category).toBe("shop");
        expect(restoredPool.noCategory).toBeUndefined();
        expect(restoredPool.priority).toBe("maybe");
        expect(restoredPool.noPriority).toBeUndefined();

        // 5. add_items 使用 fromPoolId 也會傳遞 noCategory / noPriority，若同時覆寫分類則不殘留旗標
        const poolNoTag = runMutate(y, {
            command: {
                kind: "add_to_pool",
                entries: [{ placeId: "p_sensoji" }, { placeId: "p_skytree" }],
            },
        }).created.pool!;
        runMutate(y, {
            command: {
                kind: "update_items",
                pool: poolNoTag.map((id) => ({ id, patch: { category: null, priority: null } })),
            },
        });
        const [fromPoolKeepNo, fromPoolOverride] = runMutate(y, {
            command: {
                kind: "add_items",
                items: [
                    { day: "D3", fromPoolId: poolNoTag[0] },
                    { day: "D3", fromPoolId: poolNoTag[1], category: "food", priority: "want" },
                ],
            },
        }).created.items!;
        const kept = readDoc(y).days[2].items.find((x) => x.id === fromPoolKeepNo)!;
        expect(kept.noCategory).toBe(true);
        expect(kept.noPriority).toBe(true);
        const overridden = readDoc(y).days[2].items.find((x) => x.id === fromPoolOverride)!;
        expect(overridden.category).toBe("food");
        expect(overridden.priority).toBe("want");
        expect(overridden.noCategory).toBeUndefined();
        expect(overridden.noPriority).toBeUndefined();
    });
});
