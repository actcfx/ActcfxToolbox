// 行程的 Durable Object（room.ts）和它前面的網址處理（index.ts）：權限、輸入大小、不存在的行程和錯誤訊息
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

const rooms = vi.hoisted(() => ({ get: (_id: string): { fetch: (r: Request) => Promise<Response> } => ({ fetch: async () => new Response() }) }));
vi.mock("partyserver", () => ({ getServerByName: async (_ns: unknown, id: string) => rooms.get(id) }));
vi.mock("y-partyserver", () => ({
    YServer: class {
        document = new Y.Doc();
        name = "room";
        constructor(public ctx: { started?: boolean }) {}
        // 和 partyserver 一樣，第一次處理請求時會先寫入資料
        async fetch(r: Request) {
            this.ctx.started = true;
            const room = this as unknown as TripRoom;
            await room.onLoad();
            return room.onRequest(r);
        }
        onConnect() {}
        onMessage() {}
        sendCustomMessage() {}
    },
}));

import { importPlain, toPlain } from "../src/lib/ydoc";
import { sampleTrip } from "../src/lib/sample";
import { handleTrip } from "../worker/index";
import { TripRoom } from "../worker/room";

let stores: Map<string, DatabaseSync>;
let live: Map<string, TripRoom>;
let logs: string[];

const tables = (db: DatabaseSync) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
function open(id: string): TripRoom {
    let room = live.get(id);
    if (!room) {
        const db = stores.get(id) ?? new DatabaseSync(":memory:");
        stores.set(id, db);
        const exec = (query: string, ...values: (string | number | null)[]) => {
            const rows = db.prepare(query).all(...values);
            return { toArray: () => rows };
        };
        room = new TripRoom({ storage: { sql: { exec } } } as unknown as DurableObjectState, {} as Env);
        live.set(id, room);
    }
    return room;
}

beforeEach(() => {
    stores = new Map();
    live = new Map();
    logs = [];
    rooms.get = (id) => ({ fetch: (r) => open(id).fetch(r) });
    vi.spyOn(console, "error").mockImplementation((...args) => void logs.push(args.map((a) => (a instanceof Error ? a.stack : String(a))).join(" ")));
});
afterEach(() => vi.restoreAllMocks());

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

describe("AI 的讀取授權", () => {
    it("/state 只有目前的行程；行程的 key 仍然拿到完整的文件", async () => {
        const t = await newTrip();
        const { document } = open(t.id);
        importPlain(document, sampleTrip());
        document.getArray("log").push([{ who: "小明", summary: "刪除已取消的餐廳" }]);
        const { secret } = (await (await as(t.id, t.edit, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com" }) })).json()) as { secret: string };
        const read = async (headers: Record<string, string>) => {
            const doc = new Y.Doc();
            Y.applyUpdate(doc, new Uint8Array(await (await send(`/room/${t.id}/state`, { headers })).arrayBuffer()));
            return { title: (toPlain(doc) as { trip: { title: string } }).trip.title, log: doc.getArray("log").length };
        };
        const { title } = sampleTrip().trip;
        const { length } = document.getArray("log");
        expect(length).toBeGreaterThan(0);
        expect(await read({ "x-trip-grant": secret })).toEqual({ title, log: 0 });
        expect(await read({ "x-trip-key": t.view })).toEqual({ title, log: length });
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
