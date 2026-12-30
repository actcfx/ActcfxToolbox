// 共用的連結（store.svelte.ts 的 links）和取得唯讀 key（loadViewKey）：可編輯的 key 不能出現在唯讀連結和行事曆網址
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TripStore } from "../src/lib/store.svelte";
import { entryFromKey, findEntry, type TripEntry } from "../src/lib/trips";

const EDIT = "trip999aaa.editsecret1234567890";
const VIEW = "trip999aaa.viewsecret1234567890";
const VIEW_LINKS = { view: `https://example.com/trip/#/k/${VIEW}`, calendar: `https://example.com/api/cal/${VIEW}.ics` };

const answer = (data: unknown, status = 200) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(data), { status }));
const open = (entry: Partial<TripEntry>) => new TripStore({ localId: "trip999aaa", title: "東京", updated: 0, ...entry });

beforeEach(() => {
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, v: string) => void saved.set(k, v),
        removeItem: (k: string) => void saved.delete(k),
    });
    vi.stubGlobal("location", { origin: "https://example.com", pathname: "/trip/" });
    vi.spyOn(TripStore.prototype, "connect").mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("共用的連結", () => {
    it("建立共用的裝置有全部的連結，行事曆用唯讀的 key", async () => {
        vi.stubGlobal("fetch", answer({ id: "trip999aaa", edit: EDIT, view: VIEW }, 201));
        const store = open({});
        expect(store.links()).toEqual({});
        await store.share();
        expect(store.links()).toMatchObject({ edit: `https://example.com/trip/#/k/${EDIT}`, ...VIEW_LINKS });
    });

    it("用可編輯連結打開的裝置，沒有唯讀連結和行事曆網址", async () => {
        vi.stubGlobal("fetch", answer({ role: "edit" }));
        const { edit, ...others } = new TripStore((await entryFromKey(EDIT))!).links();
        expect(edit).toBe(`https://example.com/trip/#/k/${EDIT}`);
        expect(others.view).toBeUndefined();
        expect(others.calendar).toBeUndefined();
        expect(JSON.stringify(others)).not.toContain("editsecret");
    });

    it("沒有記錄權限的 key 不會放進唯讀連結和行事曆網址", () => {
        const { view, calendar } = open({ key: EDIT }).links();
        expect([view, calendar]).toEqual([undefined, undefined]);
    });

    it("用唯讀連結打開的裝置，只有唯讀連結和行事曆網址", async () => {
        vi.stubGlobal("fetch", answer({ role: "view" }));
        const links = new TripStore((await entryFromKey(VIEW))!).links();
        expect(links).toMatchObject(VIEW_LINKS);
        expect(links.edit).toBeUndefined();
    });
});

describe("取得唯讀 key", () => {
    it("把 key 放在 header，儲存後馬上有唯讀連結和行事曆網址；成功後不再送出", async () => {
        const fetch = answer({ view: VIEW });
        vi.stubGlobal("fetch", fetch);
        const store = open({ key: EDIT, role: "edit" });
        await Promise.all([store.loadViewKey(), store.loadViewKey(), store.loadViewKey()]);
        await store.loadViewKey();
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0]).toEqual(["/api/room/trip999aaa/view-key", { method: "POST", headers: { "x-trip-key": "editsecret1234567890" }, signal: expect.any(AbortSignal) }]);
        expect(store.links()).toMatchObject({ edit: `https://example.com/trip/#/k/${EDIT}`, ...VIEW_LINKS });
        expect(findEntry("trip999aaa")).toMatchObject({ key: EDIT, viewKey: VIEW, role: "edit" });
    });

    it("已經有其他唯讀 key 的裝置先顯示原本的連結，再換成共用的", async () => {
        vi.stubGlobal("fetch", answer({ view: VIEW }));
        const store = open({ key: EDIT, role: "edit", viewKey: "trip999aaa.oldviewsecret1234567" });
        const loading = store.loadViewKey();
        expect(store.links().view).toContain("oldviewsecret1234567");
        await loading;
        expect(store.links()).toMatchObject(VIEW_LINKS);
        expect(findEntry("trip999aaa")?.viewKey).toBe(VIEW);
    });

    it("失敗時說明原因，不改變連結，可以再試一次", async () => {
        const store = open({ key: EDIT, role: "edit" });
        vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
        await expect(store.loadViewKey()).rejects.toThrow("無法連線，請稍後再試");
        vi.stubGlobal("fetch", answer({ error: "server error" }, 500));
        await expect(store.loadViewKey()).rejects.toThrow("讀取失敗（500）");
        expect(store.links().view).toBeUndefined();
        expect(store.links().calendar).toBeUndefined();
        vi.stubGlobal("fetch", answer({ view: VIEW }));
        await store.loadViewKey();
        expect(store.links()).toMatchObject(VIEW_LINKS);
    });

    it("旅程已經關閉時不儲存，所以移除的旅程不會回到清單", async () => {
        vi.stubGlobal("fetch", answer({ view: VIEW }));
        const store = open({ key: EDIT, role: "edit" });
        const loading = store.loadViewKey();
        store.destroy();
        await loading;
        expect(findEntry("trip999aaa")).toBeUndefined();
    });

    it("唯讀的裝置和還沒有共用的旅程不送出請求", async () => {
        const fetch = answer({});
        vi.stubGlobal("fetch", fetch);
        await open({ key: VIEW, role: "view" }).loadViewKey();
        await open({}).loadViewKey();
        expect(fetch).not.toHaveBeenCalled();
    });
});
