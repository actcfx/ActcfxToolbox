// 錯誤分類、快照與授權請求錯誤文案，以及地點搜尋錯誤提示測試
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetMapsConfigCache } from "../src/lib/mapsApi";
import { sampleTrip } from "../src/lib/sample";
import {
    classifyRequestError,
    formatGrantError,
    formatSnapshotError,
    TripRequestError,
    TripStore,
} from "../src/lib/store.svelte";
import type { TripEntry } from "../src/lib/trips";
import { session } from "../src/design/state/base.svelte";
import { searchPlaces } from "../src/design/state/places";

const EDIT = "trip999aaa.editsecret1234567890";
const VIEW = "trip999aaa.viewsecret1234567890";

function makeStore(entry: Partial<TripEntry>): TripStore {
    return new TripStore({ localId: "trip999aaa", title: "東京", updated: 0, ...entry });
}

function mockStatus(status: number, body: unknown = { error: "err" }) {
    return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

function mockOffline() {
    return vi.fn(async () => {
        throw new TypeError("Failed to fetch");
    });
}

beforeEach(() => {
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, v: string) => void saved.set(k, v),
        removeItem: (k: string) => void saved.delete(k),
    });
    vi.spyOn(TripStore.prototype, "connect").mockImplementation(() => {});
    resetMapsConfigCache();
    session.store = undefined;
    session.routesApiAvailable = false;
    session.placesApiAvailable = null;
});

afterEach(() => {
    session.store?.destroy();
    session.store = undefined;
    resetMapsConfigCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("TripStore 請求錯誤分類", () => {
    const ops: { name: string; run: (store: TripStore) => Promise<unknown> }[] = [
        { name: "snapshots()", run: (s) => s.snapshots() },
        { name: "snapshotDoc()", run: (s) => s.snapshotDoc(1) },
        { name: "restoreSnapshot()", run: (s) => s.restoreSnapshot(1) },
        { name: "grants()", run: (s) => s.grants() },
        { name: "revokeGrant()", run: (s) => s.revokeGrant("grant-1") },
    ];

    const cases: { label: string; setup: () => void; kind: string; status?: number }[] = [
        { label: "離線（fetch reject）", setup: () => vi.stubGlobal("fetch", mockOffline()), kind: "offline" },
        { label: "401 權限不足", setup: () => vi.stubGlobal("fetch", mockStatus(401)), kind: "forbidden", status: 401 },
        { label: "403 權限不足", setup: () => vi.stubGlobal("fetch", mockStatus(403)), kind: "forbidden", status: 403 },
        { label: "429 請求過於頻繁", setup: () => vi.stubGlobal("fetch", mockStatus(429)), kind: "rate_limited", status: 429 },
        { label: "404 找不到資源", setup: () => vi.stubGlobal("fetch", mockStatus(404)), kind: "not_found", status: 404 },
        { label: "500 伺服器錯誤", setup: () => vi.stubGlobal("fetch", mockStatus(500)), kind: "server", status: 500 },
    ];

    for (const op of ops) {
        for (const c of cases) {
            it(`${op.name} 在 ${c.label} 時拋出對應 TripRequestError`, async () => {
                c.setup();
                const store = makeStore({ key: EDIT, role: "edit" });
                try {
                    await expect(op.run(store)).rejects.toMatchObject({
                        name: "TripRequestError",
                        kind: c.kind,
                        ...(c.status !== undefined ? { status: c.status } : {}),
                    });
                } finally {
                    store.destroy();
                }
            });
        }
    }

    it("restoreSnapshot() 在唯讀 store 拋出 forbidden 403 且不送出請求", async () => {
        const fetchSpy = mockStatus(200);
        vi.stubGlobal("fetch", fetchSpy);
        const store = makeStore({ key: VIEW, role: "view" });
        try {
            await expect(store.restoreSnapshot(1)).rejects.toMatchObject({
                name: "TripRequestError",
                kind: "forbidden",
                status: 403,
            });
            expect(fetchSpy).not.toHaveBeenCalled();
        } finally {
            store.destroy();
        }
    });

    it("本機未共用 store 不送出請求並回傳空值或 false", async () => {
        const fetchSpy = mockStatus(200);
        vi.stubGlobal("fetch", fetchSpy);
        const store = makeStore({});
        try {
            expect(await store.snapshots()).toEqual([]);
            expect(await store.snapshotDoc(1)).toBeUndefined();
            expect(await store.restoreSnapshot(1)).toBe(false);
            expect(await store.grants()).toEqual([]);
            expect(await store.revokeGrant("grant-1")).toBe(false);
            expect(fetchSpy).not.toHaveBeenCalled();
        } finally {
            store.destroy();
        }
    });
});

describe("classifyRequestError", () => {
    it("保留 TripRequestError 的 kind 與 status", () => {
        expect(classifyRequestError(new TripRequestError("forbidden", "沒有權限", 403))).toEqual({ kind: "forbidden", status: 403 });
        expect(classifyRequestError(new TripRequestError("offline", "無法連線"))).toEqual({ kind: "offline" });
    });

    it("線上時的 TypeError 分類為 server，不誤判為 offline；fetch 失敗經 fetchChecked 仍為 offline", async () => {
        vi.stubGlobal("navigator", { onLine: true });
        expect(classifyRequestError(new TypeError("Cannot read properties of undefined"))).toEqual({ kind: "server" });
        vi.stubGlobal("fetch", mockOffline());
        const store = makeStore({ key: EDIT, role: "edit" });
        try {
            await expect(store.snapshots()).rejects.toMatchObject({ name: "TripRequestError", kind: "offline" });
        } finally {
            store.destroy();
        }
        vi.stubGlobal("navigator", { onLine: false });
        expect(classifyRequestError(new Error("unknown"))).toEqual({ kind: "offline" });
    });

    it("其餘錯誤分類為 server", () => {
        vi.stubGlobal("navigator", { onLine: true });
        expect(classifyRequestError(new Error("boom"))).toEqual({ kind: "server" });
        expect(classifyRequestError("unexpected")).toEqual({ kind: "server" });
    });
});

describe("formatSnapshotError", () => {
    it("list 涵蓋全部錯誤種類與狀態碼", () => {
        expect(formatSnapshotError("list", new TripRequestError("offline", "x"))).toBe("目前離線，連上網路後請重新整理。");
        expect(formatSnapshotError("list", new TripRequestError("forbidden", "x", 403))).toBe("目前連結沒有檢視快照的權限，請改用可編輯連結開啟。");
        expect(formatSnapshotError("list", new TripRequestError("rate_limited", "x", 429))).toBe("請求過於頻繁，請稍候一分鐘再重新整理。");
        expect(formatSnapshotError("list", new TripRequestError("server", "x", 500))).toBe("無法讀取快照清單（錯誤碼 500），請稍後重新整理。");
        expect(formatSnapshotError("list", new Error("unknown"))).toBe("無法讀取快照清單，請稍後重新整理。");
    });

    it("diff 涵蓋全部錯誤種類與狀態碼", () => {
        expect(formatSnapshotError("diff", new TripRequestError("offline", "x"))).toBe("目前離線，連上網路後再點選快照檢視差異。");
        expect(formatSnapshotError("diff", new TripRequestError("forbidden", "x", 403))).toBe("目前連結沒有讀取快照的權限，請改用可編輯連結開啟。");
        expect(formatSnapshotError("diff", new TripRequestError("rate_limited", "x", 429))).toBe("請求過於頻繁，請稍候一分鐘再試。");
        expect(formatSnapshotError("diff", new TripRequestError("not_found", "x", 404))).toBe("找不到這份快照（可能已被較新快照取代），請重新整理清單。");
        expect(formatSnapshotError("diff", new TripRequestError("server", "x", 502))).toBe("無法讀取快照差異（錯誤碼 502），請稍後再試。");
        expect(formatSnapshotError("diff", new Error("unknown"))).toBe("無法讀取快照差異，請稍後再試。");
    });

    it("restore 涵蓋全部錯誤種類與狀態碼", () => {
        expect(formatSnapshotError("restore", new TripRequestError("offline", "x"))).toBe("目前離線，連上網路後再還原快照。");
        expect(formatSnapshotError("restore", new TripRequestError("forbidden", "x", 403))).toBe("目前連結沒有還原快照的權限，請改用可編輯連結開啟。");
        expect(formatSnapshotError("restore", new TripRequestError("rate_limited", "x", 429))).toBe("請求過於頻繁，請稍候一分鐘再試。");
        expect(formatSnapshotError("restore", new TripRequestError("not_found", "x", 404))).toBe("找不到這份快照（可能已被較新快照取代），請重新整理清單後再選擇。");
        expect(formatSnapshotError("restore", new TripRequestError("server", "x", 500))).toBe("還原快照失敗（錯誤碼 500），請稍後再試。");
        expect(formatSnapshotError("restore", new Error("unknown"))).toBe("還原快照失敗，請稍後再試。");
    });
});

describe("formatGrantError", () => {
    it("list 涵蓋全部錯誤種類與狀態碼", () => {
        expect(formatGrantError("list", new TripRequestError("offline", "x"))).toBe("目前離線，連上網路後請點「重試」。");
        expect(formatGrantError("list", new TripRequestError("forbidden", "x", 403))).toBe("目前連結沒有檢視授權清單的權限，請確認連結是否有效。");
        expect(formatGrantError("list", new TripRequestError("rate_limited", "x", 429))).toBe("請求過於頻繁，請稍候一分鐘再重試。");
        expect(formatGrantError("list", new TripRequestError("server", "x", 500))).toBe("無法讀取授權清單（錯誤碼 500），請稍後重試。");
        expect(formatGrantError("list", new Error("unknown"))).toBe("無法讀取授權清單，請稍後重試。");
    });

    it("revoke 涵蓋全部錯誤種類、狀態碼與後備訊息", () => {
        expect(formatGrantError("revoke", new TripRequestError("offline", "x"))).toBe("目前離線，連上網路後再撤銷授權。");
        expect(formatGrantError("revoke", new TripRequestError("forbidden", "x", 403))).toBe("目前連結沒有撤銷這筆授權的權限，請改用可編輯連結開啟。");
        expect(formatGrantError("revoke", new TripRequestError("rate_limited", "x", 429))).toBe("請求過於頻繁，請稍候一分鐘再試。");
        expect(formatGrantError("revoke", new TripRequestError("not_found", "x", 404))).toBe("找不到這筆授權（可能已在其他裝置撤銷），重新開啟面板即可更新清單。");
        expect(formatGrantError("revoke", new TripRequestError("server", "x", 500))).toBe("撤銷授權失敗（錯誤碼 500），請稍後再試。");
        expect(formatGrantError("revoke", new Error("自訂錯誤訊息"))).toBe("自訂錯誤訊息");
        expect(formatGrantError("revoke", new Error(""))).toBe("撤銷授權失敗，請稍後再試。");
        expect(formatGrantError("revoke", "non-error")).toBe("撤銷授權失敗，請稍後再試。");
    });
});

describe("places.ts searchPlaces()", () => {
    function setupStore(entry: Partial<TripEntry>): TripStore {
        const store = makeStore(entry);
        store.seed(sampleTrip());
        session.store = store;
        return store;
    }

    it("cfg.offline 時回傳離線錯誤訊息並引導手動輸入", async () => {
        setupStore({});
        vi.stubGlobal("fetch", mockOffline());
        const res = await searchPlaces("淺草寺");
        expect(res).toEqual({
            status: "error",
            places: [],
            message: "目前離線，無法搜尋地點；請檢查網路後再試，或直接手動輸入。",
        });
    });

    it("未設定 Places API 時回傳 disabled", async () => {
        setupStore({});
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            if (url === "/api/config") return new Response(JSON.stringify({ routes: true, places: false }), { status: 200 });
            throw new Error(`unexpected fetch: ${url}`);
        }));
        const res = await searchPlaces("淺草寺");
        expect(res).toEqual({ status: "disabled", places: [] });
        expect(session.placesApiAvailable).toBe(false);
        expect(session.routesApiAvailable).toBe(true);
    });

    it("本機未共用行程建立房間 HTTP 500 失敗時，區分為尚未開啟雲端共用並引導手動輸入", async () => {
        setupStore({});
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            if (url === "/api/config") return new Response(JSON.stringify({ routes: true, places: true }), { status: 200 });
            if (url === "/api/trips") return new Response(JSON.stringify({ error: "fail" }), { status: 500 });
            throw new Error(`unexpected fetch: ${url}`);
        }));
        const res = await searchPlaces("淺草寺");
        expect(res).toEqual({
            status: "error",
            places: [],
            message: "無法開啟雲端共用，所以不能搜尋地點，請稍後再試或直接手動輸入。",
        });
    });

    it("本機未共用行程建立房間網路斷線時，區分為網路錯誤並引導手動輸入", async () => {
        setupStore({});
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            if (url === "/api/config") return new Response(JSON.stringify({ routes: true, places: true }), { status: 200 });
            if (url === "/api/trips") throw new TypeError("Failed to fetch");
            throw new Error(`unexpected fetch: ${url}`);
        }));
        const res = await searchPlaces("淺草寺");
        expect(res).toEqual({
            status: "error",
            places: [],
            message: "網路連線異常，無法搜尋地點；請檢查網路後再試，或直接手動輸入。",
        });
    });

    it("已共用行程搜尋成功", async () => {
        setupStore({ key: EDIT, role: "edit" });
        const places = [{ googlePlaceId: "gp1", name: "淺草寺", address: "東京都台東區" }];
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            if (url === "/api/config") return new Response(JSON.stringify({ routes: true, places: true }), { status: 200 });
            if (url === "/api/place/search") return new Response(JSON.stringify({ places }), { status: 200 });
            throw new Error(`unexpected fetch: ${url}`);
        }));
        const res = await searchPlaces("淺草寺");
        expect(res).toEqual({ status: "ok", places });
    });
});
