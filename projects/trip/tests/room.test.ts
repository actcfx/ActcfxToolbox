// 行程的 Durable Object（room.ts）和它前面的網址處理（index.ts）：權限、輸入大小、不存在的行程和錯誤訊息
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

const rooms = vi.hoisted(() => ({ get: (_id: string): { fetch: (r: Request) => Promise<Response> } => ({ fetch: async () => new Response() }) }));
const yServerCalls = vi.hoisted(() => ({
    fetch: [] as string[],
    onConnect: [] as string[],
    webSocketMessage: [] as unknown[],
    webSocketClose: [] as unknown[],
    webSocketError: [] as unknown[],
}));
vi.mock("partyserver", () => ({ getServerByName: async (_ns: unknown, id: string) => rooms.get(id) }));
vi.mock("y-partyserver", () => ({
    YServer: class {
        document = new Y.Doc();
        name = "room";
        constructor(public ctx: { started?: boolean }) {}
        // 和 partyserver 一樣，第一次處理請求時會先寫入資料
        async fetch(r: Request) {
            this.ctx.started = true;
            yServerCalls.fetch.push(r.url);
            if (r.headers.get("Upgrade")?.toLowerCase() === "websocket") {
                return new Response(null, { status: 101 });
            }
            const room = this as unknown as TripRoom;
            await room.onLoad();
            return room.onRequest(r);
        }
        onConnect(_conn: unknown, ctx?: { request?: Request }) {
            yServerCalls.onConnect.push(ctx?.request?.url ?? "");
        }
        onMessage() {}
        async webSocketMessage(ws: WebSocket, message: unknown) {
            yServerCalls.webSocketMessage.push({ ws, message });
        }
        async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
            yServerCalls.webSocketClose.push({ ws, code, reason, wasClean });
        }
        async webSocketError(ws: WebSocket, error: unknown) {
            yServerCalls.webSocketError.push({ ws, error });
        }
        sendCustomMessage() {}
    },
}));

import { addItem, readDoc, removeItem } from "../src/lib/ops";
import { importPlain, toPlain } from "../src/lib/ydoc";
import { sampleTrip } from "../src/lib/sample";
import { handleTrip } from "../worker/index";
import { docRev } from "../worker/mutate";
import { TripStore } from "../src/lib/store.svelte";
import { viewSecretOf } from "../worker/key";
import { sha256, TripRoom } from "../worker/room";

interface FakeSocket {
    readyState: number;
    sent: unknown[];
    closed: { code?: number; reason?: string }[];
    send: (msg: unknown) => void;
    close: (code?: number, reason?: string) => void;
}

function makeFakeSocket(readyState = 1): FakeSocket {
    const s: FakeSocket = {
        readyState,
        sent: [],
        closed: [],
        send: (msg) => void s.sent.push(msg),
        close: (code, reason) => {
            s.closed.push({ code, reason });
            s.readyState = 3;
        },
    };
    return s;
}

let stores: Map<string, DatabaseSync>;
let live: Map<string, TripRoom>;
let socketRegistry: Map<string, { ws: FakeSocket; tags: string[] }[]>;
let logs: string[];

const tables = (db: DatabaseSync) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
function open(id: string): TripRoom {
    let room = live.get(id);
    if (!room) {
        const db = stores.get(id) ?? new DatabaseSync(":memory:");
        stores.set(id, db);
        const sockets = socketRegistry.get(id) ?? [];
        socketRegistry.set(id, sockets);
        const exec = (query: string, ...values: (string | number | null)[]) => {
            const rows = db.prepare(query).all(...values);
            return { toArray: () => rows };
        };
        const ctx = {
            storage: { sql: { exec } },
            acceptWebSocket: (ws: FakeSocket, tags: string[] = []) => {
                sockets.push({ ws, tags });
            },
            getWebSockets: (tag?: string) =>
                sockets.filter((entry) => !tag || entry.tags.includes(tag)).map((entry) => entry.ws),
            getTags: (ws: FakeSocket) =>
                sockets.find((entry) => entry.ws === ws)?.tags ?? [],
        };
        room = new TripRoom(ctx as unknown as DurableObjectState, {} as Env);
        (room as unknown as { name: string }).name = id;
        live.set(id, room);
    }
    return room;
}

beforeEach(() => {
    stores = new Map();
    live = new Map();
    socketRegistry = new Map();
    logs = [];
    yServerCalls.fetch = [];
    yServerCalls.onConnect = [];
    yServerCalls.webSocketMessage = [];
    yServerCalls.webSocketClose = [];
    yServerCalls.webSocketError = [];
    const origResponse = globalThis.Response;
    vi.stubGlobal("WebSocketPair", function FakeWebSocketPair() {
        return { 0: makeFakeSocket(), 1: makeFakeSocket() };
    });
    vi.stubGlobal(
        "Response",
        class FakeResponse extends origResponse {
            webSocket?: unknown;
            constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
                if (init?.status === 101) {
                    // Node's undici Response rejects status 101; return a minimal response-like object in tests
                    super(null, { status: 200, headers: init.headers });
                    Object.defineProperty(this, "status", { value: 101 });
                    this.webSocket = init.webSocket;
                    return;
                }
                super(body, init);
                this.webSocket = init?.webSocket;
            }
        },
    );
    rooms.get = (id) => ({ fetch: (r) => open(id).fetch(r) });
    vi.spyOn(console, "error").mockImplementation((...args) => void logs.push(args.map((a) => (a instanceof Error ? a.stack : String(a))).join(" ")));
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const send = (path: string, init: RequestInit = {}) => handleTrip(new Request(`https://tool.example.com/trip/api${path}`, init), { GOOGLE_MAPS_SERVER_KEY: "test" } as Env, {} as ExecutionContext);
async function newTrip() {
    const t = (await (await send("/trips", { method: "POST" })).json()) as { id: string; edit: string; view: string };
    return { id: t.id, edit: t.edit.split(".")[1], view: t.view.split(".")[1] };
}
const as = (id: string, key: string, path: string, init: RequestInit = {}) => send(`/room/${id}${path}`, { ...init, headers: { "x-trip-key": key } });

describe("行程的 key", () => {
    it("快照只有可編輯的 key 可以讀取", async () => {
        const t = await newTrip();
        importPlain(open(t.id).document, sampleTrip());
        await open(t.id).onSave();
        const list = await as(t.id, t.edit, "/snapshots");
        const [{ id }] = (await list.json()) as { id: number }[];
        expect((await as(t.id, t.edit, `/snapshots/${id}`)).status).toBe(200);
        for (const path of ["/snapshots", `/snapshots/${id}`, "/snapshots/999"]) {
            expect([path, (await as(t.id, t.view, path)).status]).toEqual([path, 403]);
            expect((await send(`/room/${t.id}${path}?k=${t.view}`)).status).toBe(403);
        }
        expect((await as(t.id, t.view, "/state")).status).toBe(200);
    });

    it("/info 只有名稱和日期，用 key 或授權讀取", async () => {
        const t = await newTrip();
        importPlain(open(t.id).document, sampleTrip());
        const { title, start, end } = sampleTrip().trip;
        expect(await (await as(t.id, t.view, "/info")).json()).toEqual({ title, start, end });
        expect((await as(t.id, "x".repeat(20), "/info")).status).toBe(403);
        const { secret } = (await (await as(t.id, t.view, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com" }) })).json()) as { secret: string };
        expect(await (await send(`/room/${t.id}/info`, { headers: { "x-trip-grant": secret } })).json()).toEqual({ title, start, end });
        expect((await send(`/room/${t.id}/info`, { headers: { "x-trip-grant": "x" } })).status).toBe(403);
    });
});

describe("AI 的讀取授權與唯讀隔離", () => {
    it("/state 只有可編輯 key 拿到完整文件；唯讀 key 與授權都拿不到變更紀錄或已刪除項目", async () => {
        const t = await newTrip();
        const { document } = open(t.id);
        importPlain(document, sampleTrip());
        const date = readDoc(document).days[0].date;
        const deletedId = addItem(document, "紀錄的成員", date, { title: "刪除的秘密行程" });
        removeItem(document, "紀錄的成員", date, deletedId);
        const { secret } = (await (await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com" }) })).json()) as { secret: string };
        const read = async (headers: Record<string, string>) => {
            const bytes = Buffer.from(await (await send(`/room/${t.id}/state`, { headers })).arrayBuffer());
            const doc = new Y.Doc();
            Y.applyUpdate(doc, bytes);
            return { title: (toPlain(doc) as { trip: { title: string } }).trip.title, log: doc.getArray("log").length, bytes };
        };
        const { title } = sampleTrip().trip;
        const { length } = document.getArray("log");
        expect(length).toBeGreaterThan(0);

        const grantRes = await read({ "x-trip-grant": secret });
        expect({ title: grantRes.title, log: grantRes.log }).toEqual({ title, log: 0 });
        expect(grantRes.bytes.includes("刪除的秘密行程")).toBe(false);
        expect(grantRes.bytes.includes("紀錄的成員")).toBe(false);

        const viewRes = await read({ "x-trip-key": t.view });
        expect({ title: viewRes.title, log: viewRes.log }).toEqual({ title, log: 0 });
        expect(viewRes.bytes.includes("刪除的秘密行程")).toBe(false);
        expect(viewRes.bytes.includes("紀錄的成員")).toBe(false);
        expect(viewRes.bytes.includes("log")).toBe(false);

        const editRes = await read({ "x-trip-key": t.edit });
        expect({ title: editRes.title, log: editRes.log }).toEqual({ title, log: length });
        expect(editRes.bytes.includes("刪除的秘密行程")).toBe(true);
        expect(editRes.bytes.includes("紀錄的成員")).toBe(true);
    });

    it("唯讀 WebSocket 不能進入 YServer 同步，/watch 只接受通知並阻擋寫入訊息", async () => {
        const t = await newTrip();
        const room = open(t.id);
        importPlain(room.document, sampleTrip());
        yServerCalls.fetch = [];

        // 1. 唯讀 key 嘗試升級 Yjs 同步 WebSocket 會回傳 403，且完全不呼叫 YServer.fetch
        const viewSyncRes = await send(`/room/${t.id}?k=${t.view}`, { headers: { Upgrade: "websocket" } });
        expect(viewSyncRes.status).toBe(403);
        expect(yServerCalls.fetch.filter((u) => new URL(u).pathname !== "/auth")).toHaveLength(0);

        // 直接對 TripRoom.fetch 呼叫也一樣會被拒絕
        const directViewSyncRes = await room.fetch(
            new Request(`https://room/room/${t.id}?k=${t.view}`, { headers: { Upgrade: "websocket" } }),
        );
        expect(directViewSyncRes.status).toBe(403);
        expect(yServerCalls.fetch.filter((u) => new URL(u).pathname !== "/auth")).toHaveLength(0);

        // 直接呼叫 onConnect 也會被阻擋並關閉（defense-in-depth）
        let closedCode: number | undefined;
        let connState: unknown;
        await room.onConnect(
            {
                setState: (s: unknown) => (connState = s),
                close: (code: number) => (closedCode = code),
            } as unknown as Parameters<TripRoom["onConnect"]>[0],
            { request: new Request(`https://room/room/${t.id}?k=${t.view}`) },
        );
        expect(connState).toEqual({ role: "denied" });
        expect(closedCode).toBe(4403);
        expect(yServerCalls.onConnect).toHaveLength(0);

        // 2. 錯誤 key 或不存在行程升級 /watch 回傳 403 且不建立資料表
        expect((await send(`/room/${t.id}/watch?k=wrongwrongwrongwrong`, { headers: { Upgrade: "websocket" } })).status).toBe(403);
        expect((await send(`/room/unknownid123/watch?k=wrongwrongwrongwrong`, { headers: { Upgrade: "websocket" } })).status).toBe(403);
        expect(tables(stores.get("unknownid123")!)).toEqual([]);

        // 3. 可編輯 key 仍然可以進入 YServer WebSocket 同步
        const editWsRes = await send(`/room/${t.id}?k=${t.edit}`, { headers: { Upgrade: "websocket" } });
        expect(editWsRes.status).toBe(101);
        expect(yServerCalls.fetch.some((u) => u.includes(`/room/${t.id}`))).toBe(true);

        // 4. 唯讀 key 升級 /watch 會以 tag "view" 接受連線，不進入 YServer
        const fetchBefore = yServerCalls.fetch.length;
        const watchRes = await send(`/room/${t.id}/watch?k=${t.view}`, { headers: { Upgrade: "websocket" } });
        expect(watchRes.status).toBe(101);
        expect(yServerCalls.fetch.filter((u) => new URL(u).pathname === "/watch")).toHaveLength(0);
        expect(yServerCalls.fetch.length).toBe(fetchBefore + 1); // 只有 index.ts 的 /auth
        const viewSockets = socketRegistry.get(t.id) ?? [];
        expect(viewSockets).toHaveLength(1);
        expect(viewSockets[0].tags).toEqual(["view"]);
        const viewerWs = viewSockets[0].ws;

        // 加入一個已關閉的 view socket 確認廣播時會略過
        const closedViewer = makeFakeSocket(3);
        viewSockets.push({ ws: closedViewer, tags: ["view"] });

        // 5. onSave 會廣播 "changed" 給開啟中的 view socket
        await room.onSave();
        expect(viewerWs.sent).toEqual(["changed"]);
        expect(closedViewer.sent).toEqual([]);

        // 6. POST /mutate 成功寫入後會廣播 "changed"
        const mutRes = await as(t.id, t.edit, "/mutate", {
            method: "POST",
            body: JSON.stringify({
                summary: "新增通知測試景點",
                command: { kind: "add_to_pool", entries: [{ name: "通知景點" }] },
            }),
        });
        expect(mutRes.status).toBe(200);
        expect(viewerWs.sent).toEqual(["changed", "changed"]);

        // 7. view socket 傳入的訊息、關閉與錯誤不會進入 YServer；非 view socket 正常轉交
        await room.webSocketMessage(viewerWs as unknown as WebSocket, new Uint8Array([0, 1, 2]));
        await room.webSocketError(viewerWs as unknown as WebSocket, new Error("boom"));
        await room.webSocketClose(viewerWs as unknown as WebSocket, 1006, "", false);
        expect(viewerWs.closed).toEqual([]);
        await room.webSocketClose(viewerWs as unknown as WebSocket, 1000, "bye", true);
        expect(viewerWs.closed).toEqual([{ code: 1000, reason: "bye" }]);
        expect(yServerCalls.webSocketMessage).toHaveLength(0);
        expect(yServerCalls.webSocketError).toHaveLength(0);
        expect(yServerCalls.webSocketClose).toHaveLength(0);

        const editorWs = makeFakeSocket(1) as unknown as WebSocket;
        await room.webSocketMessage(editorWs, "hello");
        await room.webSocketError(editorWs, new Error("ed"));
        await room.webSocketClose(editorWs, 1000, "done", true);
        expect(yServerCalls.webSocketMessage).toHaveLength(1);
        expect(yServerCalls.webSocketError).toHaveLength(1);
        expect(yServerCalls.webSocketClose).toHaveLength(1);
    });

    it("唯讀 key 不能建立 write 授權；POST /mutate 會驗證權限、rev、先存快照並立刻寫入 doc", async () => {
        const t = await newTrip();
        importPlain(open(t.id).document, sampleTrip());
        const baseDoc = readDoc(open(t.id).document);
        const rev = await docRev(baseDoc);

        expect(
            (await as(t.id, t.view, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com", perm: "write" }) })).status,
        ).toBe(403);

        const readGrant = (
            (await (await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "Reader", host: "r.com" }) })).json()) as {
                secret: string;
                perm: string;
            }
        );
        expect(readGrant.perm).toBe("read");
        const writeGrant = (
            (await (
                await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "Writer", host: "w.com", perm: "write" }) })
            ).json()) as { secret: string; perm: string }
        );
        expect(writeGrant.perm).toBe("write");

        const payload = JSON.stringify({
            rev,
            summary: "加入測試景點",
            command: { kind: "add_to_pool", entries: [{ name: "AI 景點" }] },
        });
        for (const [id, headers] of [
            [t.id, { "x-trip-grant": readGrant.secret }],
            [t.id, { "x-trip-key": t.view }],
            [t.id, { "x-trip-key": "x".repeat(20) }],
            ["unknownid123", { "x-trip-key": "x".repeat(20) }],
        ] as [string, Record<string, string>][]) {
            const r = await send(`/room/${id}/mutate`, { method: "POST", headers, body: payload });
            expect([id, r.status]).toEqual([id, 403]);
        }

        // rev 過期時回傳 409 與最新 rev，不建立快照
        const stale = await send(`/room/${t.id}/mutate`, {
            method: "POST",
            headers: { "x-trip-grant": writeGrant.secret },
            body: JSON.stringify({ rev: "000000000000", command: { kind: "add_to_pool", entries: [{ name: "不該寫入" }] } }),
        });
        expect(stale.status).toBe(409);
        expect(await stale.json()).toMatchObject({ error: "conflict", rev });
        expect((await (await as(t.id, t.edit, "/snapshots")).json()) as unknown[]).toHaveLength(0);

        // 試跑驗證失敗時不會寫入也不會建立快照
        const bad = await send(`/room/${t.id}/mutate`, {
            method: "POST",
            headers: { "x-trip-grant": writeGrant.secret },
            body: JSON.stringify({ command: { kind: "update_items", items: [{ id: "nope", patch: { notes: "x" } }] } }),
        });
        expect(bad.status).toBe(400);
        expect((await (await as(t.id, t.edit, "/snapshots")).json()) as unknown[]).toHaveLength(0);

        // 成功寫入並回傳 snapshotId 與新 rev，立刻存進 doc SQLite 表
        const ok = await send(`/room/${t.id}/mutate`, {
            method: "POST",
            headers: { "x-trip-grant": writeGrant.secret },
            body: payload,
        });
        expect(ok.status).toBe(200);
        const body = (await ok.json()) as { ok: boolean; rev: string; snapshotId: number; created: { pool: string[] } };
        expect(body.ok).toBe(true);
        expect(body.rev).not.toBe(rev);
        expect(body.snapshotId).toBeGreaterThan(0);

        const snaps = (await (await as(t.id, t.edit, "/snapshots")).json()) as { id: number; summary: string }[];
        expect(snaps).toHaveLength(1);
        expect(snaps[0].summary).toContain("AI 修改前備份（Writer（AI）：加入測試景點）");
        const docRow = stores.get(t.id)!.prepare("SELECT data FROM doc WHERE id = 1").get() as { data: Uint8Array } | undefined;
        expect(docRow?.data).toBeTruthy();
        const reloaded = new Y.Doc();
        Y.applyUpdate(reloaded, new Uint8Array(docRow!.data));
        expect(readDoc(reloaded).pool.some((p) => p.name === "AI 景點")).toBe(true);

        // 刪除會附帶快照編號提醒
        const del = await send(`/room/${t.id}/mutate`, {
            method: "POST",
            headers: { "x-trip-grant": writeGrant.secret },
            body: JSON.stringify({ command: { kind: "delete_items", pool: [body.created.pool[0]] } }),
        });
        expect(del.status).toBe(200);
        const delBody = (await del.json()) as { snapshotId: number; warnings: string[] };
        expect(delBody.warnings.some((w) => w.includes("AI 景點") && w.includes(`#${delBody.snapshotId}`))).toBe(true);

        // 超過 128 KB 回傳 413
        const big = await send(`/room/${t.id}/mutate`, {
            method: "POST",
            headers: { "x-trip-grant": writeGrant.secret },
            body: JSON.stringify({ summary: "x".repeat(140_000), command: { kind: "add_to_pool", entries: [{ name: "大" }] } }),
        });
        expect(big.status).toBe(413);
    });
});

describe("成員的收款方式", () => {
    it("只保留密文，沒有加密的內容不儲存也不送出；密文只給可編輯和唯讀的 key", async () => {
        const t = await newTrip();
        const room = open(t.id);
        const [PLAIN, ENC] = ["帳號 1234-5678-9012", "enc:v1:Q0lQSEVSVEVYVA"];
        const trip = sampleTrip();
        const write = () => importPlain(room.document, { ...trip, members: trip.members.map((m) => ({ ...m, payment: PLAIN, paymentEnc: ENC })) });
        const raw = (r: Response) => r.arrayBuffer().then((b) => Buffer.from(b));
        const grant = async (perm: string) => ((await (await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com", perm }) })).json()) as { secret: string }).secret;
        const [reader, writer] = [await grant("read"), await grant("write")];
        write();
        await room.onSave();
        write();
        room.onCustomMessage({ state: { role: "edit" } } as never, "snapshot");
        write();
        const mutate = await send(`/room/${t.id}/mutate`, { method: "POST", headers: { "x-trip-grant": writer }, body: JSON.stringify({ command: { kind: "add_to_pool", entries: [{ name: "AI 景點" }] } }) });
        expect(mutate.status).toBe(200);
        const db = stores.get(t.id)!;
        const stored = [...db.prepare("SELECT data FROM doc").all(), ...db.prepare("SELECT data FROM snapshots").all()].map((r) => Buffer.from(r.data as Uint8Array));
        expect(stored).toHaveLength(4);
        for (const data of stored) expect([data.includes(PLAIN), data.includes(ENC)]).toEqual([false, true]);

        write();
        const edit = await raw(await as(t.id, t.edit, "/state"));
        write();
        const outputs: [Buffer, boolean][] = [
            [edit, true],
            [await raw(await as(t.id, t.view, "/state")), true],
            [await raw(await send(`/room/${t.id}/state`, { headers: { "x-trip-grant": reader } })), false],
            [await raw(mutate), false],
            [await raw(await send(`/yaml/${t.id}.${t.view}`)), false],
            [await raw(await send(`/yaml/${t.id}.${t.edit}`)), false],
            [await raw(await send(`/cal/${t.id}.${t.view}.ics`)), false],
        ];
        for (const [data, sealed] of outputs) {
            expect(data.length).toBeGreaterThan(50);
            expect([data.includes(PLAIN), data.includes("1234-5678"), data.includes(ENC)]).toEqual([false, false, sealed]);
        }
    });

    it("載入以前存下來的內容時，也拿掉沒有加密的", async () => {
        const t = await newTrip();
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        expect(Buffer.from(Y.encodeStateAsUpdate(doc)).includes("000-000000")).toBe(true);
        stores.get(t.id)!.prepare("INSERT INTO doc (id, data, updated) VALUES (1, ?, 0)").run(Y.encodeStateAsUpdate(doc));
        live.delete(t.id);
        expect(Buffer.from(await (await as(t.id, t.edit, "/state")).arrayBuffer()).includes("000-000000")).toBe(false);
        expect(Buffer.from(stores.get(t.id)!.prepare("SELECT data FROM doc").get()!.data as Uint8Array).includes("000-000000")).toBe(false);
    });
});

describe("建立授權的內容大小", () => {
    it("超過上限時停止讀取並回傳 413，不相信 content-length", async () => {
        const t = await newTrip();
        let sent = 0;
        const body = new ReadableStream({
            pull(c) {
                if (++sent > 1000) c.close();
                else c.enqueue(new Uint8Array(1024).fill(32));
            },
        });
        const r = await open(t.id).onRequest(new Request("https://room/grants", { method: "POST", headers: { "x-trip-key": t.edit, "content-length": "10" }, body, duplex: "half" } as RequestInit));
        expect(r.status).toBe(413);
        expect(sent).toBeLessThan(20);
        expect((await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "名".repeat(100), host: "a.com" }) })).status).toBe(201);
        expect((await as(t.id, t.edit, "/grants", { method: "POST", body: "{" })).status).toBe(400);
    });

    it("太大的內容在入口就停止讀取，不轉給行程", async () => {
        const t = await newTrip();
        let asked = 0;
        rooms.get = (id) => ({ fetch: (r) => (asked++, open(id).fetch(r)) });
        for (const path of [`/room/${t.id}/grants`, `/room/${t.id}/state`, `/cal/${t.id}.${t.view}.ics`, `/yaml/${t.id}.${t.view}`]) {
            let sent = 0;
            const body = new ReadableStream({
                pull(c) {
                    if (++sent > 1000) c.close();
                    else c.enqueue(new Uint8Array(1024).fill(32));
                },
            });
            const r = await send(path, { method: "POST", headers: { "x-trip-key": t.edit }, body, duplex: "half" } as RequestInit);
            expect([path, r.status]).toEqual([path, 413]);
            expect(sent).toBeLessThan(30);
        }
        expect(asked).toBe(0);
    });

    it("地點和交通的 API 也有上限", async () => {
        const t = await newTrip();
        for (const path of ["/route", "/place/search", "/place/resolve"]) {
            const r = await send(path, { method: "POST", headers: { "x-trip-key": `${t.id}.${t.edit}` }, body: JSON.stringify({ query: "x".repeat(100_000) }) });
            expect([path, r.status]).toEqual([path, 413]);
        }
    });
});

describe("不存在的行程", () => {
    it("不能從網路上占用 id，建立行程仍然正常", async () => {
        const body = JSON.stringify({ edit: "a", view: "b" });
        for (const path of ["/init", "/init/", "//init", "/./init"]) {
            expect((await send(`/room/unusedid1234${path}`, { method: "POST", body })).ok).toBe(false);
        }
        expect(stores.has("unusedid1234") ? tables(stores.get("unusedid1234")!) : []).toEqual([]);
        const t = await newTrip();
        expect(await (await as(t.id, t.edit, "/auth")).json()).toEqual({ role: "edit" });
    });

    it("不建立任何資料表", async () => {
        const id = "unknownid123";
        for (const path of ["/auth", "/state", "/info", "/snapshots", "/grants", "/ics"]) {
            expect((await as(id, "x".repeat(20), path)).status).toBe(403);
            if (path !== "/grants") expect((await send(`/room/${id}${path}`, { headers: { "x-trip-grant": "x" } })).status).toBe(403);
        }
        await open(id).onSave();
        expect(tables(stores.get(id)!)).toEqual([]);
        expect((open(id) as unknown as { ctx: { started?: boolean } }).ctx.started).toBeUndefined();
    });

    it("和錯誤的 key 的回應完全相同", async () => {
        const t = await newTrip();
        const answer = async (id: string, path: string, headers: Record<string, string>) => {
            const r = await send(`/room/${id}${path}`, { headers });
            return [r.status, await r.text(), [...r.headers]];
        };
        for (const path of ["/auth", "/state", "/info", "/snapshots", "/snapshots/1", "/grants", "/ics", "/x"]) {
            for (const headers of [{}, { "x-trip-key": "x".repeat(20) }, { "x-trip-grant": "x" }] as Record<string, string>[]) {
                expect(await answer("unknownid123", path, headers)).toEqual(await answer(t.id, path, headers));
            }
        }
    });

    it("以前建立、還沒有 grants 資料表的行程，仍然會補上", async () => {
        const t = await newTrip();
        stores.get(t.id)!.exec("DROP TABLE grants");
        live.clear();
        expect(await (await as(t.id, t.edit, "/grants")).json()).toEqual([]);
        expect(tables(stores.get(t.id)!)).toEqual(["doc", "grants", "meta", "snapshots"]);
    });
});

describe("全部裝置共用的唯讀 key", () => {
    const ask = (id: string, headers: Record<string, string>, query = "") => send(`/room/${id}/view-key${query}`, { method: "POST", headers });
    const viewOf = async (id: string, edit: string) => ((await (await ask(id, { "x-trip-key": edit })).json()) as { view: string }).view;
    const meta = (id: string) => stores.get(id)!.prepare("SELECT k, v FROM meta WHERE k <> 'created' ORDER BY k").all();
    /** 換成隨機的唯讀 key，和 key 不是計算出來的行程一樣 */
    async function oldTrip() {
        const t = await newTrip();
        const view = "randomviewsecret2345";
        stores.get(t.id)!.prepare("UPDATE meta SET v = ? WHERE k = 'view'").run(await sha256(view));
        return { ...t, view };
    }

    it("計算方式固定，改變時已經傳出去的連結會和畫面不同", async () => {
        expect(await viewSecretOf("abcdefghij12", "editsecret1234567890")).toBe("cfsuvzvcega343ahxd97");
        expect(await viewSecretOf("abcdefghij13", "editsecret1234567890")).not.toBe("cfsuvzvcega343ahxd97");
        expect(await viewSecretOf("abcdefghij12", "editsecret1234567891")).not.toBe("cfsuvzvcega343ahxd97");
    });

    it("新的行程一開始就用這個 key，取得時不寫入資料", async () => {
        const t = await newTrip();
        const before = meta(t.id);
        expect(await viewOf(t.id, t.edit)).toBe(`${t.id}.${t.view}`);
        expect(before.map((r) => r.k)).toEqual(["edit", "view"]);
        expect(meta(t.id)).toEqual(before);
    });

    it("舊的行程每次都得到同一個 key，原本的唯讀 key 仍然有效，權限相同", async () => {
        const t = await oldTrip();
        importPlain(open(t.id).document, sampleTrip());
        const derived = await viewSecretOf(t.id, t.edit);
        expect((await as(t.id, derived, "/auth")).status).toBe(403);
        const all = await Promise.all(Array.from({ length: 10 }, () => viewOf(t.id, t.edit)));
        live.clear();
        importPlain(open(t.id).document, sampleTrip());
        all.push(await viewOf(t.id, t.edit));
        expect(new Set(all)).toEqual(new Set([`${t.id}.${derived}`]));
        expect(meta(t.id)).toEqual([
            { k: "edit", v: await sha256(t.edit) },
            { k: "sharedView", v: await sha256(derived) },
            { k: "view", v: await sha256(t.view) },
        ]);
        for (const key of [t.view, derived]) {
            expect(await (await as(t.id, key, "/auth")).json()).toEqual({ role: "view" });
            for (const path of ["/state", "/info", "/ics", "/yaml"]) expect([path, (await as(t.id, key, path)).status]).toEqual([path, 200]);
            expect((await as(t.id, key, "/snapshots")).status).toBe(403);
            expect((await as(t.id, key, "/mutate", { method: "POST", body: "{}" })).status).toBe(403);
            expect((await send(`/room/${t.id}/watch?k=${key}`, { headers: { Upgrade: "websocket" } })).status).toBe(101);
            expect((await send(`/room/${t.id}?k=${key}`, { headers: { Upgrade: "websocket" } })).status).toBe(403);
        }
        expect((await as((await newTrip()).id, derived, "/auth")).status).toBe(403);
    });

    it("只有 header 裡的可編輯 key 可以取得", async () => {
        const t = await oldTrip();
        const { secret } = (await (await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com", perm: "write" }) })).json()) as { secret: string };
        const derived = await viewSecretOf(t.id, t.edit);
        const refused = async (headers: Record<string, string>, query = "", id = t.id) => {
            const r = await ask(id, headers, query);
            expect([headers, query, r.status]).toEqual([headers, query, 403]);
            expect(await r.text()).not.toContain(derived);
        };
        for (const headers of [{}, { "x-trip-key": t.view }, { "x-trip-key": "x".repeat(20) }, { "x-trip-key": secret }, { "x-trip-grant": secret }, { authorization: `Bearer ${t.id}.${t.edit}` }] as Record<string, string>[]) await refused(headers);
        await refused({}, `?k=${t.edit}`);
        await refused({ "x-trip-key": t.edit }, "", (await newTrip()).id);
        await refused({ "x-trip-key": t.edit }, "", "unknownid123");
        expect(tables(stores.get("unknownid123")!)).toEqual([]);
        expect(meta(t.id).map((r) => r.k)).toEqual(["edit", "view"]);
        await viewOf(t.id, t.edit);
        await refused({ "x-trip-key": derived });
    });

    it("建立共用的裝置和用可編輯連結打開的裝置，得到同一個唯讀連結", async () => {
        const t = await oldTrip();
        vi.stubGlobal("location", { origin: "https://example.com", pathname: "/trip/" });
        vi.stubGlobal("fetch", (url: string, init?: RequestInit) => send(url.replace(/^\/api/, ""), init));
        const entry = { title: "", updated: 0, key: `${t.id}.${t.edit}`, role: "edit" as const };
        const creator = new TripStore({ ...entry, localId: "local_a", viewKey: `${t.id}.${t.view}` });
        const guest = new TripStore({ ...entry, localId: t.id });
        expect(creator.links().view).not.toBe(guest.links().view);
        await Promise.all([creator.loadViewKey(), guest.loadViewKey()]);
        expect(creator.links()).toEqual(guest.links());
        expect(guest.links().view).toBe(`https://example.com/trip/#/k/${t.id}.${await viewSecretOf(t.id, t.edit)}`);
    });
});

describe("發生錯誤時", () => {
    it("不把內部的錯誤傳給對方，log 裡也沒有 key", async () => {
        const key = `abcdefghij12.${"s".repeat(20)}`;
        rooms.get = () => ({ fetch: async (r) => Promise.reject(new Error(`內部錯誤 ${key} ${r.url}`)) });
        for (const path of [`/yaml/${key}`, `/cal/${key}.ics`, `/room/abcdefghij12/state?k=${"s".repeat(20)}`]) {
            const r = await send(path);
            expect([r.status, await r.json()]).toEqual([500, { error: "server error" }]);
        }
        expect(logs).toHaveLength(3);
        expect(logs.join("\n")).toContain("內部錯誤");
        expect(logs.join("\n")).not.toContain("s".repeat(20));
    });
});
