import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemForm } from "../src/design/itemForm.svelte";
import { emptyDraft, type ItemEditorDraft } from "../src/design/itemPatch";
import { createPlaceLookup } from "../src/design/placeLookup.svelte";
import type { PlaceCandidate, PlaceSearchResponse } from "../src/lib/mapsApi";

const makeCand = (patch: Partial<PlaceCandidate> = {}): PlaceCandidate => ({
    googlePlaceId: "gp-1",
    name: "淺草寺",
    address: "東京都台東區淺草 2-3-1",
    lat: 35.7148,
    lng: 139.7967,
    category: "sight",
    ...patch,
});

const baseDraft = (patch: Partial<ItemEditorDraft> = {}): ItemEditorDraft => ({
    ...emptyDraft(0, "10:00"),
    mode: "edit",
    name: "舊地點",
    duration: "60",
    ...patch,
});

const flushMicrotasks = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
};

describe("createPlaceLookup", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("debounces text search by 350ms and handles ok, empty, error, and disabled responses", async () => {
        let value = "淺草";
        const onApply = vi.fn();
        const onSearch = vi
            .fn<(q: string) => Promise<PlaceSearchResponse | PlaceCandidate[]>>()
            .mockResolvedValueOnce({ status: "ok", places: [makeCand()] })
            .mockResolvedValueOnce({ status: "ok", places: [] })
            .mockResolvedValueOnce({ status: "error", places: [], message: "配額已滿" })
            .mockResolvedValueOnce({ status: "disabled", places: [] });

        const lookup = createPlaceLookup({ onApply, getValue: () => value, onSearch });

        // Queries shorter than 2 characters do not search
        value = "淺";
        lookup.handleInput(value);
        await vi.advanceTimersByTimeAsync(400);
        expect(onSearch).not.toHaveBeenCalled();

        // Valid query waits 350ms before invoking onSearch
        value = "淺草";
        lookup.handleInput(value);
        await vi.advanceTimersByTimeAsync(349);
        expect(onSearch).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await flushMicrotasks();
        expect(onSearch).toHaveBeenCalledWith("淺草");
        expect(lookup.suggestions).toHaveLength(1);
        expect(lookup.hint).toBe("");

        // Empty result shows fallback hint
        value = "不存在";
        lookup.handleInput(value);
        await vi.advanceTimersByTimeAsync(350);
        await flushMicrotasks();
        expect(lookup.suggestions).toEqual([]);
        expect(lookup.hintTone).toBe("muted");
        expect(lookup.hint).toBe("Google 地圖查無相符地點，可直接手動輸入");

        // Error response shows error hint
        value = "失敗詞";
        lookup.handleInput(value);
        await vi.advanceTimersByTimeAsync(350);
        await flushMicrotasks();
        expect(lookup.hintTone).toBe("error");
        expect(lookup.hint).toBe("配額已滿");

        // Disabled response permanently stops further searches
        value = "停用詞";
        lookup.handleInput(value);
        await vi.advanceTimersByTimeAsync(350);
        await flushMicrotasks();
        expect(lookup.searchDisabled).toBe(true);
        expect(lookup.hint).toBe("");

        value = "再搜一次";
        lookup.handleInput(value);
        await vi.advanceTimersByTimeAsync(400);
        expect(onSearch).toHaveBeenCalledTimes(4);
        lookup.destroy();
    });

    it("resolves Google Maps URLs after 180ms and ignores stale responses", async () => {
        const firstUrl = "https://www.google.com/maps/place/First/@35.7,139.7,15z";
        const secondUrl = "https://maps.app.goo.gl/secondPlace";
        let value = firstUrl;
        let resolveFirst!: (c: PlaceCandidate | null) => void;
        let resolveSecond!: (c: PlaceCandidate | null) => void;
        const onApply = vi.fn();
        const onClearPlace = vi.fn();
        const onResolve = vi
            .fn<(input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>>()
            .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
            .mockImplementationOnce(() => new Promise((r) => (resolveSecond = r)));

        const lookup = createPlaceLookup({ onApply, onClearPlace, getValue: () => value, onResolve });

        lookup.handleInput(firstUrl);
        expect(lookup.busy).toBe(true);
        expect(lookup.hasPending).toBe(true);
        await vi.advanceTimersByTimeAsync(180);
        expect(onResolve).toHaveBeenCalledWith({ url: firstUrl });

        // User replaces input with second URL before first finishes
        value = secondUrl;
        lookup.handleInput(secondUrl);
        await vi.advanceTimersByTimeAsync(180);
        expect(onResolve).toHaveBeenCalledWith({ url: secondUrl });

        resolveFirst(makeCand({ googlePlaceId: "old", name: "舊結果" }));
        await flushMicrotasks();
        expect(onApply).not.toHaveBeenCalled();
        expect(lookup.busy).toBe(true);

        const secondCand = makeCand({ googlePlaceId: "new", name: "新結果" });
        resolveSecond(secondCand);
        await flushMicrotasks();
        expect(onApply).toHaveBeenCalledTimes(1);
        expect(onApply).toHaveBeenCalledWith(secondCand);
        expect(lookup.resolvedPlace).toEqual(secondCand);
        expect(lookup.busy).toBe(false);
        expect(lookup.hasPending).toBe(false);
        expect(lookup.hint).toBe("已從 Google 地圖帶入地點資訊");

        // Editing text away from resolved place clears it and fires onClearPlace
        value = "新結果修改";
        lookup.handleInput(value);
        expect(lookup.resolvedPlace).toBeNull();
        expect(onClearPlace).toHaveBeenCalledTimes(1);
        lookup.destroy();
    });

    it("cancels timers and ignores responses after destroy() or when disabled", async () => {
        const url = "https://maps.google.com/?q=test";
        let value = url;
        let resolveReq!: (c: PlaceCandidate | null) => void;
        const onApply = vi.fn();
        const onResolve = vi.fn(() => new Promise<PlaceCandidate | null>((r) => (resolveReq = r)));

        const disabledLookup = createPlaceLookup({
            onApply,
            getValue: () => value,
            enabled: () => false,
            onResolve,
        });
        disabledLookup.handleInput(url);
        await vi.advanceTimersByTimeAsync(300);
        expect(onResolve).not.toHaveBeenCalled();

        const lookup = createPlaceLookup({ onApply, getValue: () => value, onResolve });
        lookup.handleInput(url);
        await vi.advanceTimersByTimeAsync(180);
        lookup.destroy();
        resolveReq(makeCand());
        await flushMicrotasks();
        expect(onApply).not.toHaveBeenCalled();
    });

    it("pickSuggestion applies candidate immediately, fetches detail, and falls back on error", async () => {
        const base = makeCand({ googlePlaceId: "gp-1", name: "東京晴空塔", openHours: undefined });
        const full = makeCand({ googlePlaceId: "gp-1", name: "東京晴空塔", openHours: "10:00–21:00" });
        const onApply = vi.fn();
        const onResolve = vi
            .fn<(input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>>()
            .mockResolvedValueOnce(full)
            .mockRejectedValueOnce(new Error("boom"));

        const lookup = createPlaceLookup({ onApply, getValue: () => "晴空塔", onResolve });
        await lookup.pickSuggestion(base);
        expect(onApply).toHaveBeenNthCalledWith(1, base);
        expect(onResolve).toHaveBeenCalledWith({ placeId: "gp-1" });
        expect(onApply).toHaveBeenNthCalledWith(2, full);
        expect(lookup.resolvedPlace).toEqual(full);
        expect(lookup.hint).toBe("已從 Google 地圖帶入地點資訊");

        await lookup.pickSuggestion(base);
        expect(lookup.busy).toBe(false);
        expect(lookup.hint).toBe("已套用基本地點資訊");
        expect(lookup.resolvedPlace).toEqual(base);
        lookup.destroy();
    });

    it("waitPending fires queued URL resolve immediately and swallows resolve errors", async () => {
        const url = "https://www.google.com/maps/place/Skytree/@35.71,139.81,16z";
        const cand = makeCand({ googlePlaceId: "gp-sky", name: "晴空塔" });
        const onApply = vi.fn();
        const onResolve = vi
            .fn<(input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>>()
            .mockResolvedValueOnce(cand)
            .mockRejectedValueOnce(new Error("network down"));

        const lookup = createPlaceLookup({ onApply, getValue: () => url, onResolve });
        lookup.handleInput(url);
        expect(onResolve).not.toHaveBeenCalled();

        // Fires immediately without waiting 180ms
        await lookup.waitPending();
        expect(onResolve).toHaveBeenCalledTimes(1);
        expect(onApply).toHaveBeenCalledWith(cand);
        expect(lookup.hasPending).toBe(false);

        // Second queued resolve rejects — waitPending resolves silently with error hint
        lookup.handleInput(url);
        await expect(lookup.waitPending()).resolves.toBeUndefined();
        expect(onResolve).toHaveBeenCalledTimes(2);
        expect(lookup.hintTone).toBe("error");
        expect(lookup.busy).toBe(false);
        lookup.destroy();
    });
});

describe("ItemForm place wiring and pending lookup", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("applies place fields and clears place when name changes", () => {
        const form = new ItemForm(baseDraft({ category: "" }));
        const cand = makeCand({ name: "雷門", address: "淺草 2-3-1", openHours: "00:00–24:00", category: "sight" });
        form.applyPlace(cand);
        expect(form.name).toBe("雷門");
        expect(form.place).toEqual(cand);
        expect(form.category).toBe("景點");
        expect(form.result().place).toEqual(cand);

        // Same name (ignoring surrounding spaces) keeps place
        form.name = " 雷門 ";
        expect(form.place).toEqual(cand);

        // Editing name away clears place
        form.name = "雷門旁邊咖啡店";
        expect(form.place).toBeUndefined();
        expect(form.result().place).toBeUndefined();
    });

    it("saveForm and leaveAsync wait for pending URL resolve, while synchronous leave persists typed text", async () => {
        vi.useRealTimers();
        const storage = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => storage.get(k) ?? null,
            setItem: (k: string, v: string) => void storage.set(k, v),
            removeItem: (k: string) => void storage.delete(k),
        });
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
        vi.resetModules();
        const order = await import("../src/design/order.svelte");
        const { createEditFlow } = await import("../src/design/editFlow.svelte");
        await order.initSession();
        await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });

        const panel = {
            day: 0,
            item: "",
            travel: null,
            selectWhileEditing: true,
            beforeOpen: vi.fn(),
            remove: vi.fn(),
        };
        const edit = createEditFlow(panel);

        // saveForm awaits queued URL resolve and saves the resolved name
        edit.openEdit(0, "sensoji", true);
        const url = "https://www.google.com/maps/place/NewPlace/@35.7,139.8,15z";
        const lookup1 = createPlaceLookup({
            onApply: (c) => edit.form?.applyPlace(c),
            onClearPlace: () => {
                if (edit.form) edit.form.place = undefined;
            },
            getValue: () => edit.form?.name ?? "",
            onResolve: async () => makeCand({ googlePlaceId: "gp-new", name: "解析後新名稱", address: "新地址" }),
        });
        edit.form!.setPendingLookup({ has: () => lookup1.hasPending, wait: () => lookup1.waitPending() });
        edit.form!.name = url;
        lookup1.handleInput(url);
        await edit.saveForm();
        expect(edit.target).toBeNull();
        expect(order.shownDays()[0].items.find((x) => x.id === "sensoji")?.name).toBe("解析後新名稱");
        lookup1.destroy();

        // leaveAsync awaits failing URL resolve and still saves typed URL text
        edit.openEdit(0, "skytree", true);
        const lookup2 = createPlaceLookup({
            onApply: (c) => edit.form?.applyPlace(c),
            getValue: () => edit.form?.name ?? "",
            onResolve: async () => {
                throw new Error("resolve failed");
            },
        });
        edit.form!.setPendingLookup({ has: () => lookup2.hasPending, wait: () => lookup2.waitPending() });
        edit.form!.name = url;
        lookup2.handleInput(url);
        expect(await edit.leaveAsync()).toBe(true);
        expect(order.shownDays()[0].items.find((x) => x.id === "skytree")?.name).toBe(url);
        lookup2.destroy();

        // Synchronous leave() persists typed text immediately without crashing
        edit.openEdit(0, "skytree", true);
        const lookup3 = createPlaceLookup({
            onApply: (c) => edit.form?.applyPlace(c),
            getValue: () => edit.form?.name ?? "",
            onResolve: () => new Promise(() => {}),
        });
        edit.form!.setPendingLookup({ has: () => lookup3.hasPending, wait: () => lookup3.waitPending() });
        edit.form!.name = "同步離開保留文字";
        lookup3.handleInput(url);
        expect(edit.leave()).toBe(true);
        expect(order.shownDays()[0].items.find((x) => x.id === "skytree")?.name).toBe("同步離開保留文字");
        lookup3.destroy();

        order.getStore()?.destroy();
        vi.unstubAllGlobals();
    });
});
