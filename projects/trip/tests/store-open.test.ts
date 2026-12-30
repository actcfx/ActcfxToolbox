import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { readDoc } from "../src/lib/ops";
import { withoutPayments } from "../src/lib/payment";
import { TripStore } from "../src/lib/store.svelte";
import { importPlain, rootMap } from "../src/lib/ydoc";
import { encodeCurrentTrip } from "../worker/grant-state";

type Handler = (arg: never) => void;

const fakes = vi.hoisted(() => ({
    throwOnCreate: false,
    caches: [] as { finish: (state?: Uint8Array) => void; fail: () => void; destroyed: boolean }[],
    providers: [] as { wsconnected: boolean; connects: number; destroyed: boolean; emit: (type: string, arg: unknown) => void }[],
}));

// 可以決定什麼時候讀完或失敗的本機快取
vi.mock("y-indexeddb", () => ({
    IndexeddbPersistence: class {
        destroyed = false;
        finish!: (state?: Uint8Array) => void;
        fail!: () => void;
        whenSynced: Promise<unknown>;
        _db: Promise<unknown>;
        constructor(_name: string, doc: Y.Doc) {
            if (fakes.throwOnCreate) throw new Error("denied");
            let opened!: (v: unknown) => void;
            this._db = new Promise((resolve, reject) => {
                opened = resolve;
                this.fail = () => reject(new Error("denied"));
            });
            this.whenSynced = new Promise((resolve) => {
                this.finish = (state) => {
                    opened({});
                    if (this.destroyed) return;
                    if (state) Y.applyUpdate(doc, state, this);
                    resolve(this);
                };
            });
            fakes.caches.push(this);
        }
        destroy() {
            this.destroyed = true;
            return this._db.then(() => {});
        }
    },
}));

vi.mock("y-partyserver/provider", () => ({
    default: class {
        wsconnected = false;
        connects = 1;
        destroyed = false;
        handlers = new Map<string, Handler>();
        awareness = { on: () => {}, getLocalState: () => null, setLocalStateField: () => {}, getStates: () => new Map() };
        constructor() {
            fakes.providers.push(this);
        }
        on(type: string, fn: Handler) {
            this.handlers.set(type, fn);
        }
        emit(type: string, arg: unknown) {
            if (type === "status") this.wsconnected = (arg as { status: string }).status === "connected";
            this.handlers.get(type)?.(arg as never);
        }
        connect() {
            this.connects++;
        }
        disconnect() {}
        destroy() {
            this.destroyed = true;
        }
    },
}));

const sample = () => {
    const doc = new Y.Doc();
    importPlain(doc, withoutPayments(designSampleDoc()));
    return doc;
};
const EDIT = { localId: "room12345678", title: "", key: "room12345678.editsecret1234567890", role: "edit" as const, updated: 0 };
const VIEW = { ...EDIT, key: "room12345678.viewsecret1234567890", role: "view" as const };

describe("opening a trip", () => {
    const listeners = new Map<string, () => void>();
    const nav = { onLine: true };
    const fire = (type: "online" | "offline") => {
        nav.onLine = type === "online";
        listeners.get(type)?.();
    };
    let serverDoc: Y.Doc;

    beforeEach(() => {
        fakes.throwOnCreate = false;
        fakes.caches.length = 0;
        fakes.providers.length = 0;
        listeners.clear();
        nav.onLine = true;
        serverDoc = sample();
        vi.useFakeTimers();
        vi.stubGlobal("indexedDB", {});
        vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
        vi.stubGlobal("location", { host: "example.com", protocol: "https:", origin: "https://example.com", pathname: "/trip/" });
        vi.stubGlobal("navigator", nav);
        vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
        vi.stubGlobal("window", {
            setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
            addEventListener: (t: string, fn: () => void) => listeners.set(t, fn),
            removeEventListener: (t: string) => listeners.delete(t),
        });
        vi.stubGlobal(
            "WebSocket",
            class {
                readyState = 0;
                addEventListener() {}
                close() {}
            },
        );
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string) =>
                url.includes("viewsecret") ? new Response(encodeCurrentTrip(serverDoc)) : new Response(Y.encodeStateAsUpdate(serverDoc)),
            ),
        );
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    /** 開始打開旅程，回傳目前是否已經完成 */
    const start = (store: TripStore) => {
        const s = { done: false };
        void store.open().then(() => (s.done = true));
        return s;
    };

    it("connects a cloud trip at once when the cache is ready", async () => {
        const store = new TripStore(EDIT);
        const s = start(store);
        fakes.caches[0].finish(Y.encodeStateAsUpdate(serverDoc));
        await vi.advanceTimersByTimeAsync(0);
        expect(s.done).toBe(true);
        expect(store.data?.trip.title).toBe("東京五日遊");
        expect(fakes.providers).toHaveLength(1);
        store.destroy();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("connects a cloud trip after 2 seconds when the cache does not answer, then merges the late content", async () => {
        const store = new TripStore(EDIT);
        const s = start(store);
        await vi.advanceTimersByTimeAsync(1900);
        expect(s.done).toBe(false);
        expect(fakes.providers).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(200);
        expect(s.done).toBe(true);
        expect(fakes.providers).toHaveLength(1);
        expect(store.data).toBeUndefined();

        await vi.advanceTimersByTimeAsync(3000);
        expect(store.data?.trip.title).toBe("東京五日遊");

        // 快取裡有還沒送出的修改
        const cached = new Y.Doc();
        Y.applyUpdate(cached, Y.encodeStateAsUpdate(serverDoc));
        (rootMap(cached).get("trip") as Y.Map<unknown>).set("title", "只在快取裡的修改");
        fakes.caches[0].finish(Y.encodeStateAsUpdate(cached));
        await vi.advanceTimersByTimeAsync(0);
        expect(store.data?.trip.title).toBe("只在快取裡的修改");
        store.destroy();
    });

    it.each(["throws", "rejects"])("connects a cloud trip at once when opening the cache %s", async (kind) => {
        fakes.throwOnCreate = kind === "throws";
        const store = new TripStore(EDIT);
        const s = start(store);
        if (kind === "rejects") fakes.caches[0].fail();
        await vi.advanceTimersByTimeAsync(0);
        expect(s.done).toBe(true);
        expect(fakes.providers).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(3000);
        expect(store.data?.trip.title).toBe("東京五日遊");
        store.destroy();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("keeps the server content when a read-only trip merges an old cache late", async () => {
        const old = new Y.Doc();
        // clientID 最大的一方會在 Yjs 合併時勝出
        old.clientID = 0xffffffff;
        importPlain(old, { ...designSampleDoc(), trip: { ...designSampleDoc().trip, title: "舊的名稱" } });

        const store = new TripStore(VIEW);
        start(store);
        await vi.advanceTimersByTimeAsync(2100);
        expect(store.data?.trip.title).toBe("東京五日遊");
        fakes.caches[0].finish(Y.encodeStateAsUpdate(old));
        expect(readDoc(store.doc).trip.title).toBe("舊的名稱");
        await vi.advanceTimersByTimeAsync(0);
        expect(store.data?.trip.title).toBe("東京五日遊");
        store.destroy();
    });

    it("keeps waiting for the cache of a trip that exists only on this device", async () => {
        const store = new TripStore({ localId: "local_1", title: "本機旅程", updated: 0 });
        const s = start(store);
        await vi.advanceTimersByTimeAsync(60000);
        expect(s.done).toBe(false);
        expect(store.loaded).toBe(false);
        fakes.caches[0].finish(Y.encodeStateAsUpdate(serverDoc));
        await vi.advanceTimersByTimeAsync(0);
        expect(s.done).toBe(true);
        expect(store.data?.trip.title).toBe("東京五日遊");
        expect(fakes.providers).toHaveLength(0);
        store.destroy();
    });

    it("does not connect when the trip is closed while it waits for the cache", async () => {
        const store = new TripStore(EDIT);
        start(store);
        await vi.advanceTimersByTimeAsync(500);
        store.destroy();
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(5000);
        expect(fakes.providers).toHaveLength(0);
        fakes.caches[0].finish(Y.encodeStateAsUpdate(serverDoc));
        await vi.advanceTimersByTimeAsync(0);
        expect(store.data).toBeUndefined();
    });

    it("returns to connected after a short offline period when the connection stays open", async () => {
        const store = new TripStore(EDIT);
        store.connect();
        const provider = fakes.providers[0];
        provider.emit("status", { status: "connected" });
        fire("offline");
        expect(store.status).toBe("offline");
        fire("online");
        expect(store.status).toBe("connected");
        expect(provider.connects).toBe(1);

        // 連線已經中斷時，恢復網路後重新連線
        fire("offline");
        provider.emit("status", { status: "disconnected" });
        fire("online");
        expect(provider.connects).toBe(2);
        expect(store.status).not.toBe("connected");
        store.destroy();
    });

    it("keeps the denied state of an editable trip through offline and online", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response("forbidden", { status: 403 })));
        const store = new TripStore(EDIT);
        store.connect();
        fakes.providers[0].emit("connection-error", undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(store.status).toBe("denied");
        fire("offline");
        fire("online");
        expect(store.status).toBe("denied");
        expect(fakes.providers[0].connects).toBe(1);
        store.destroy();
    });
});
