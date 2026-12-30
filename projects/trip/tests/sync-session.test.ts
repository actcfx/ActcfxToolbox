import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { addItem, LOCAL_ORIGIN, readDoc, removeItem, restoreDocSnapshot } from "../src/lib/ops";
import { diffDocs } from "../src/lib/yaml";
import { importPlain, list, logArray, rootMap } from "../src/lib/ydoc";
import { applyCurrentTrip, TripStore } from "../src/lib/store.svelte";
import { encodeCurrentTrip } from "../worker/grant-state";
import {
    entryFromKey,
    findEntryByTripId,
    loadEntries,
    parseHashRoute,
    resolveWho,
    saveEntry,
    tripIdOf,
    type TripEntry,
} from "../src/lib/trips";
import { designSampleDoc } from "../src/design/docAdapter";

function installMemoryStorage(): void {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
    });
}

describe("trips & hash routing", () => {
    beforeEach(() => {
        installMemoryStorage();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("parses #/k/<key> and #/t/<localId> routes safely", () => {
        expect(parseHashRoute("#/k/room123abc.editsecret4567890")).toEqual({
            kind: "key",
            key: "room123abc.editsecret4567890",
        });
        expect(parseHashRoute("#/t/local_01ab23cd")).toEqual({
            kind: "local",
            localId: "local_01ab23cd",
        });
        expect(parseHashRoute("#/t/id%20space?foo=1")).toEqual({
            kind: "local",
            localId: "id space",
        });
        expect(parseHashRoute("")).toEqual({ kind: "none" });
        expect(parseHashRoute("#/unknown")).toEqual({ kind: "none" });
    });

    it("finds entries by localId or tripId and deduplicates same-device view links", async () => {
        const localEntry: TripEntry = {
            localId: "local_abcdef123456",
            title: "東京四日遊",
            key: "trip999aaa.editsecret123456",
            viewKey: "trip999aaa.viewsecret123456",
            role: "edit",
            updated: 1000,
        };
        saveEntry(localEntry);

        expect(tripIdOf(localEntry)).toBe("trip999aaa");
        expect(findEntryByTripId("trip999aaa")?.localId).toBe("local_abcdef123456");

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ role: "view" }), { status: 200 })),
        );

        const resolved = await entryFromKey("trip999aaa.viewsecret123456");
        expect(resolved?.localId).toBe("local_abcdef123456");
        expect(resolved?.role).toBe("edit");
        expect(resolved?.key).toBe("trip999aaa.editsecret123456");
        expect(loadEntries()).toHaveLength(1);
    });

    it("falls back to cached entry offline and rejects 403 invalid keys", async () => {
        saveEntry({
            localId: "trip888bbb",
            title: "大阪快閃",
            key: "trip888bbb.validsecret1234567",
            role: "edit",
            updated: 1000,
        });

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new Error("network down");
            }),
        );
        const offlineHit = await entryFromKey("trip888bbb.validsecret1234567");
        expect(offlineHit?.title).toBe("大阪快閃");

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("forbidden", { status: 403 })),
        );
        const denied = await entryFromKey("trip888bbb.wrongsecret1234567");
        expect(denied).toBeUndefined();
    });

    it("opens the saved trip when the server fails or does not answer in 4 seconds", async () => {
        const key = "trip888bbb.validsecret1234567";
        saveEntry({ localId: "trip888bbb", title: "大阪快閃", key, role: "edit", updated: 1000 });
        vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
        expect((await entryFromKey(key))?.title).toBe("大阪快閃");
        expect(await entryFromKey("trip777ccc.unknownsecret1234")).toBeUndefined();

        const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
        const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
            init?.signal?.throwIfAborted();
            return Response.json({ role: "edit" });
        });
        vi.stubGlobal("fetch", fetch);
        expect((await entryFromKey(key))?.title).toBe("大阪快閃");
        expect(timeout).toHaveBeenCalledWith(4000);
        // 沒有存下來的旅程時不限時間
        await entryFromKey("trip777ccc.unknownsecret1234");
        expect(fetch.mock.lastCall?.[1]).toBeUndefined();
        timeout.mockRestore();
    });

    it("resolves user identity from member list or custom nickname", () => {
        const members = [
            { id: "m1", name: "華" },
            { id: "m2", name: "美" },
        ];
        expect(resolveWho(members, undefined)).toBe("訪客");
        expect(resolveWho(members, "m1")).toBe("華");
        expect(resolveWho(members, "name:旅人小新")).toBe("旅人小新");
        expect(resolveWho(members, "name:   ")).toBe("訪客");
        expect(resolveWho(members, "missing")).toBe("訪客");
    });

    it("restores a snapshot in one LOCAL_ORIGIN commit that can be undone in 1 step", () => {
        const doc = new Y.Doc();
        const initial = designSampleDoc();
        importPlain(doc, initial, { auto: true });

        const undo = new Y.UndoManager(rootMap(doc), {
            trackedOrigins: new Set([LOCAL_ORIGIN]),
            captureTimeout: 0,
        });

        // 先模擬一次修改：把第一天「淺草寺」加上自訂停留時間 45 分
        doc.transact(() => {
            const d0 = list(rootMap(doc), "days").get(0);
            const items = list(d0, "items");
            items.get(2).set("duration", 45);
        }, LOCAL_ORIGIN);
        expect(readDoc(doc).days[0].items[2].duration).toBe(45);

        // 差異預覽應顯示地點名稱而非內部 p_sensoji ID
        const lines = diffDocs(readDoc(doc), initial);
        expect(lines.some((l) => l.path === "days.2027-03-01.sensoji" && l.label.includes("淺草寺"))).toBe(true);

        // 還原回初始快照（sensoji 恢復成不覆寫地點預設 duration）
        restoreDocSnapshot(doc, "華", initial, 12);
        expect(readDoc(doc).days[0].items[2].duration).toBeUndefined();

        // 復原一次即回到 45
        undo.undo();
        expect(readDoc(doc).days[0].items[2].duration).toBe(45);

        // 重做一次即再度還原為 undefined
        undo.redo();
        expect(readDoc(doc).days[0].items[2].duration).toBeUndefined();

        undo.destroy();
        doc.destroy();
    });
});

class FakeWebSocket {
    static instances: FakeWebSocket[] = [];
    readyState = 0;
    closed = false;
    listeners = new Map<string, ((ev: unknown) => void)[]>();

    constructor(public url: string) {
        FakeWebSocket.instances.push(this);
    }

    addEventListener(type: string, fn: (ev: unknown) => void) {
        const arr = this.listeners.get(type) ?? [];
        arr.push(fn);
        this.listeners.set(type, arr);
    }

    emit(type: string, ev: unknown = {}) {
        for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev);
    }

    open() {
        this.readyState = 1;
        this.emit("open");
    }

    message(data: unknown) {
        this.emit("message", { data });
    }

    close(code = 1000, reason = "") {
        if (this.closed) return;
        this.closed = true;
        this.readyState = 3;
        this.emit("close", { code, reason });
    }
}

describe("read-only sync isolation", () => {
    beforeEach(() => {
        installMemoryStorage();
        FakeWebSocket.instances = [];
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("applyCurrentTrip cleanly replaces root map, clears deleted items, avoids duplicates, and empties log", () => {
        const serverDoc = new Y.Doc();
        importPlain(serverDoc, designSampleDoc());
        const date = readDoc(serverDoc).days[0].date;
        const secretId = addItem(serverDoc, "紀錄的成員", date, { title: "暫時行程" });

        // 先載入包含暫時行程與舊 log 的狀態（模擬舊版快取或前一次讀取）
        const localDoc = new Y.Doc();
        importPlain(localDoc, readDoc(serverDoc));
        logArray(localDoc).push([{ at: "2027-03-01T00:00:00Z", who: "紀錄的成員", summary: "舊紀錄" }]);
        expect(readDoc(localDoc).days[0].items.some((i) => i.id === secretId)).toBe(true);
        expect(logArray(localDoc).length).toBe(1);

        // 伺服器刪除暫時行程後，透過 encodeCurrentTrip 重送（每次都是新 clientID）
        removeItem(serverDoc, "紀錄的成員", date, secretId);
        const firstPayload = encodeCurrentTrip(serverDoc);
        applyCurrentTrip(localDoc, firstPayload);

        const afterFirst = readDoc(localDoc);
        expect(afterFirst.days[0].items.some((i) => i.id === secretId)).toBe(false);
        expect(logArray(localDoc).length).toBe(0);

        // 再連續更新一次，確認沒有重複項目且刪除項目不會復活
        const secondId = addItem(serverDoc, "華", date, { title: "新增景點" });
        applyCurrentTrip(localDoc, encodeCurrentTrip(serverDoc));
        const afterSecond = readDoc(localDoc);
        expect(afterSecond.days[0].items.filter((i) => i.id === secondId)).toHaveLength(1);
        expect(afterSecond.days[0].items.some((i) => i.id === secretId)).toBe(false);
        expect(logArray(localDoc).length).toBe(0);

        serverDoc.destroy();
        localDoc.destroy();
    });

    it("TripStore readonly fetches /state, refreshes on /watch notifications, handles reconnect and 403", async () => {
        const docListeners = new Map<string, (() => void)[]>();
        const winListeners = new Map<string, (() => void)[]>();
        let visState = "visible";
        vi.stubGlobal("location", { host: "example.com", protocol: "https:", origin: "https://example.com", pathname: "/trip/" });
        vi.stubGlobal("navigator", { onLine: true });
        vi.stubGlobal("document", {
            get visibilityState() {
                return visState;
            },
            addEventListener: (t: string, fn: () => void) => docListeners.set(t, [...(docListeners.get(t) ?? []), fn]),
            removeEventListener: (t: string, fn: () => void) => docListeners.set(t, (docListeners.get(t) ?? []).filter((f) => f !== fn)),
        });
        vi.stubGlobal("window", {
            addEventListener: (t: string, fn: () => void) => winListeners.set(t, [...(winListeners.get(t) ?? []), fn]),
            removeEventListener: (t: string, fn: () => void) => winListeners.set(t, (winListeners.get(t) ?? []).filter((f) => f !== fn)),
        });
        vi.stubGlobal("WebSocket", FakeWebSocket);

        const serverDoc = new Y.Doc();
        importPlain(serverDoc, designSampleDoc());
        const date = readDoc(serverDoc).days[0].date;
        const tempId = addItem(serverDoc, "華", date, { title: "即將刪除的景點" });
        const fetchCalls: string[] = [];
        let stateStatus = 200;
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string) => {
                fetchCalls.push(url);
                if (url.includes("/state")) {
                    if (stateStatus === 403) return new Response("forbidden", { status: 403 });
                    return new Response(encodeCurrentTrip(serverDoc), { status: 200 });
                }
                return new Response(JSON.stringify({ role: "view" }), { status: 200 });
            }),
        );

        const store = new TripStore({
            localId: "ro_test",
            title: "",
            key: "roomro123456.viewsecret1234567890",
            role: "view",
            updated: 0,
        });
        // 模擬本機快取曾殘留 log 與舊項目
        importPlain(store.doc, readDoc(serverDoc));
        logArray(store.doc).push([{ at: "2027-03-01T00:00:00Z", who: "華", summary: "舊紀錄" }]);
        store.refresh();
        expect(store.log).toEqual([]);

        store.connect();
        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(FakeWebSocket.instances[0].url).toBe("wss://example.com/api/room/roomro123456/watch?k=viewsecret1234567890");
        expect(store.status).toBe("connecting");

        await vi.waitFor(() => expect(store.synced).toBe(true));
        expect(store.data?.days[0].items.some((i) => i.id === tempId)).toBe(true);
        expect(store.log).toEqual([]);

        // WebSocket 連線後狀態變為 connected，並再拉取一次 /state（連上之前的修改沒有通知）
        FakeWebSocket.instances[0].open();
        expect(store.status).toBe("connected");
        await vi.advanceTimersByTimeAsync(0);
        const initialStateCalls = fetchCalls.filter((u) => u.includes("/state")).length;
        expect(initialStateCalls).toBe(2);

        // 伺服器刪除項目後連續送出兩次 "changed"，debounce 後只拉取一次並清掉已刪除項目
        removeItem(serverDoc, "華", date, tempId);
        FakeWebSocket.instances[0].message("changed");
        FakeWebSocket.instances[0].message("changed");
        await vi.advanceTimersByTimeAsync(200);
        expect(fetchCalls.filter((u) => u.includes("/state")).length).toBe(initialStateCalls + 1);
        expect(store.data?.days[0].items.some((i) => i.id === tempId)).toBe(false);
        expect(store.log).toEqual([]);

        // 離線與斷線後回到前景會重連 /watch 並立刻刷新
        for (const fn of winListeners.get("offline") ?? []) fn();
        expect(store.status).toBe("offline");
        FakeWebSocket.instances[0].close(1006);
        visState = "visible";
        const callsBeforeWake = fetchCalls.filter((u) => u.includes("/state")).length;
        for (const fn of docListeners.get("visibilitychange") ?? []) fn();
        expect(FakeWebSocket.instances).toHaveLength(2);
        await vi.waitFor(() => expect(fetchCalls.filter((u) => u.includes("/state")).length).toBe(callsBeforeWake + 1));

        // 收到 403 時進入 denied 並關閉通知 WebSocket
        stateStatus = 403;
        FakeWebSocket.instances[1].open();
        await vi.waitFor(() => expect(store.status).toBe("denied"));
        expect(FakeWebSocket.instances[1].closed).toBe(true);

        store.destroy();
        serverDoc.destroy();
    });

    /** 模擬瀏覽器和伺服器，回傳唯讀的 store、伺服器的文件，以及觸發 window 事件和計算讀取次數的函式 */
    function openReadonly(Socket: unknown) {
        const winListeners = new Map<string, (() => void)[]>();
        const nav = { onLine: true };
        vi.stubGlobal("location", { host: "example.com", protocol: "https:", origin: "https://example.com", pathname: "/trip/" });
        vi.stubGlobal("navigator", nav);
        vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
        vi.stubGlobal("window", {
            addEventListener: (t: string, fn: () => void) => winListeners.set(t, [...(winListeners.get(t) ?? []), fn]),
            removeEventListener: () => {},
        });
        vi.stubGlobal("WebSocket", Socket);
        const serverDoc = new Y.Doc();
        importPlain(serverDoc, designSampleDoc());
        const server = { status: 200, reads: 0 };
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string) => {
                if (!url.includes("/state")) return new Response(JSON.stringify({ role: "view" }), { status: 200 });
                server.reads++;
                return new Response(server.status === 200 ? encodeCurrentTrip(serverDoc) : "error", { status: server.status });
            }),
        );
        const store = new TripStore({ localId: "ro_test", title: "", key: "roomro123456.viewsecret1234567890", role: "view", updated: 0 });
        const fire = (type: "online" | "offline") => {
            nav.onLine = type === "online";
            for (const fn of winListeners.get(type) ?? []) fn();
        };
        return { store, serverDoc, server, fire };
    }

    it("reads the trip over HTTP and retries with backoff when the WebSocket constructor throws", async () => {
        const attempts: number[] = [];
        let blocked = true;
        const { store } = openReadonly(
            class extends FakeWebSocket {
                constructor(url: string) {
                    attempts.push(Date.now());
                    if (blocked) throw new DOMException("The operation is insecure.", "SecurityError");
                    super(url);
                }
            },
        );
        const t0 = Date.now();
        await store.open();
        await vi.advanceTimersByTimeAsync(0);
        expect(store.data?.trip.title).toBe("東京五日遊");
        expect(store.status).toBe("connecting");

        await vi.advanceTimersByTimeAsync(27000);
        expect(attempts.map((t) => (t - t0) / 1000)).toEqual([0, 1, 3, 7, 15, 25]);

        blocked = false;
        await vi.advanceTimersByTimeAsync(10000);
        expect(FakeWebSocket.instances).toHaveLength(1);
        FakeWebSocket.instances[0].open();
        expect(store.status).toBe("connected");
        store.destroy();
    });

    it("reads again when the first WebSocket connection opens late", async () => {
        const { store, serverDoc, server } = openReadonly(FakeWebSocket);
        store.connect();
        FakeWebSocket.instances[0].close(1006);
        await vi.advanceTimersByTimeAsync(500);
        expect(store.data?.trip.title).toBe("東京五日遊");

        (rootMap(serverDoc).get("trip") as Y.Map<unknown>).set("title", "連上之前的修改");
        await vi.advanceTimersByTimeAsync(600);
        FakeWebSocket.instances[1].open();
        await vi.advanceTimersByTimeAsync(0);
        expect(store.status).toBe("connected");
        expect(store.data?.trip.title).toBe("連上之前的修改");
        expect(server.reads).toBe(2);
        store.destroy();
    });

    it("retries a failed read that was queued by the WebSocket opening", async () => {
        const { store, server } = openReadonly(FakeWebSocket);
        server.status = 500;
        store.connect();
        FakeWebSocket.instances[0].open();
        await vi.advanceTimersByTimeAsync(100);
        expect(server.reads).toBe(2);
        expect(store.data).toBeUndefined();

        server.status = 200;
        await vi.advanceTimersByTimeAsync(10000);
        expect(store.data?.trip.title).toBe("東京五日遊");
        store.destroy();
    });

    it("returns to connected after a short offline period when the read-only WebSocket stays open", async () => {
        const { store, server, fire } = openReadonly(FakeWebSocket);
        store.connect();
        FakeWebSocket.instances[0].open();
        await vi.advanceTimersByTimeAsync(0);
        fire("offline");
        expect(store.status).toBe("offline");
        fire("online");
        expect(store.status).toBe("connected");
        expect(FakeWebSocket.instances).toHaveLength(1);

        server.status = 403;
        FakeWebSocket.instances[0].message("changed");
        await vi.advanceTimersByTimeAsync(200);
        expect(store.status).toBe("denied");
        fire("offline");
        fire("online");
        expect(store.status).toBe("denied");
        store.destroy();
    });
});
