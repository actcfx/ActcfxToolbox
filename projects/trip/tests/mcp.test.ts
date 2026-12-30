import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { parse } from "yaml";

const ID = "abcdefghij12";
const SECRET = "s".repeat(20);
const room = vi.hoisted(() => ({ state: new Uint8Array(), info: {}, role: "view" as "edit" | "view", paths: [] as string[], mutates: [] as unknown[] }));

vi.mock("partyserver", () => ({
    getServerByName: async () => ({
        fetch: async (r: Request) => {
            const url = new URL(r.url);
            room.paths.push(url.pathname + url.search);
            if (r.headers.get("x-trip-key") !== "s".repeat(20)) return Response.json({ error: "invalid key" }, { status: 403 });
            if (url.pathname === "/info") return Response.json(room.info);
            if (url.pathname === "/mutate") {
                const body = await r.json();
                room.mutates.push(body);
                return Response.json({ ok: true, rev: "newrev123456", snapshotId: 7, summary: "測試修改", created: { pool: ["pool_1"] }, warnings: [], days: [] });
            }
            return url.pathname === "/state" ? new Response(room.state) : Response.json({ role: room.role });
        },
    }),
}));
vi.mock("../worker/room", () => ({ TripRoom: class {}, MAX_MUTATE_BODY: 128 * 1024, sha256: async () => "hash" }));

import { designSampleDoc } from "../src/design/docAdapter";
import { withoutPayments } from "../src/lib/payment";
import { parseYaml } from "../src/lib/yaml";
import { importPlain } from "../src/lib/ydoc";
import { handleTrip } from "../worker/index";
import { dayDetail, findDay, poolList, serveMcp, tripSummary, type TripAccess } from "../worker/mcp";
import { applyTripMutation, MutateError, MutateRequest } from "../worker/mutate";

const doc = designSampleDoc();

beforeEach(() => {
    const y = new Y.Doc();
    importPlain(y, doc);
    room.state = Y.encodeStateAsUpdate(y);
    room.info = { title: doc.trip.title, start: doc.trip.start, end: doc.trip.end };
    room.role = "view";
    room.paths = [];
    room.mutates = [];
});

const post = (body: unknown, { key = `${ID}.${SECRET}`, host = "127.0.0.1:3999", query = "" } = {}) =>
    handleTrip(
        new Request(`http://${host}/trip/api/mcp${query}`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json, text/event-stream",
                ...(key ? { authorization: `Bearer ${key}` } : {}),
            },
            body: JSON.stringify(body),
        }),
        {} as Env,
        {} as ExecutionContext,
    );

/** 回應可能是 JSON，也可能是只有一筆資料的 SSE */
async function resultOf(r: Response) {
    const body = await r.text();
    const json = JSON.parse(r.headers.get("content-type")?.includes("event-stream") ? /^data: (.+)$/m.exec(body)![1] : body);
    expect(json.error).toBeUndefined();
    return json.result;
}
const rpc = async (method: string, params: unknown = {}) => resultOf(await post({ jsonrpc: "2.0", id: 1, method, params }));
const call = (name: string, args: unknown = {}) => rpc("tools/call", { name, arguments: args });

/** 每次讀取的行程和內容 */
let reads: string[] = [];
beforeEach(() => void (reads = []));

/** 可以讀取的行程，title 是 HTTP 狀態碼時表示讀不到 */
function access(id: string, title: string | number): TripAccess {
    return {
        id,
        read: async (path) => {
            reads.push(`${id} ${path}`);
            if (typeof title === "number") return Response.json({ error: "x" }, { status: title });
            if (path === "/info") return Response.json({ title, start: doc.trip.start, end: doc.trip.end });
            const y = new Y.Doc();
            importPlain(y, { ...doc, trip: { ...doc.trip, title } });
            return new Response(Y.encodeStateAsUpdate(y) as Uint8Array<ArrayBuffer>);
        },
    };
}
async function callWith(trips: TripAccess[], name: string, args: unknown = {}) {
    const request = new Request("http://127.0.0.1/trip/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const r = await resultOf(await serveMcp(request, trips));
    return { error: !!r.isError, text: r.content[0].text as string };
}

describe("MCP 的權限", () => {
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };

    it("沒有 key、格式錯誤或錯誤的 key 都回傳 401", async () => {
        for (const key of ["", "not-a-key", `${ID}.${"x".repeat(20)}`]) {
            const r = await post(list, { key });
            expect(r.status).toBe(401);
            expect(r.headers.get("www-authenticate")).toContain("Bearer");
        }
        expect(room.paths).not.toContain("/state");
    });

    it("不接受網址裡的 key", async () => {
        expect((await post(list, { key: "", query: `?k=${ID}.${SECRET}` })).status).toBe(401);
    });

    it("不是本機時不開放，正確的 key 也一樣", async () => {
        expect((await post(list, { host: "tool.actcfx.net" })).status).toBe(404);
        expect(room.paths).toEqual([]);
    });

    it("key 不會出現在轉給行程的網址裡", async () => {
        await call("get_trip");
        expect(room.paths).toEqual(["/auth", "/state"]);
    });
});

describe("MCP 的工具", () => {
    it("可以連線，全部的工具都標示成只能讀取", async () => {
        const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
        expect(init.serverInfo.title).toBe("旅攜歸");
        expect(init.instructions).toContain("get_trip");
        const { tools } = await rpc("tools/list");
        expect(tools.map((t: { name: string }) => t.name)).toEqual(["list_trips", "get_trip", "get_day", "get_pool"]);
        for (const t of tools) expect(t.annotations.readOnlyHint).toBe(true);
    });

    it("get_trip 回傳摘要；full 回傳可以再匯入的 YAML", async () => {
        const summary = parse((await call("get_trip")).content[0].text);
        expect(summary.trip.title).toBe(doc.trip.title);
        expect(summary.days).toHaveLength(doc.days.length);
        const full = parseYaml((await call("get_trip", { detail: "full" })).content[0].text);
        expect(full.ok && full.doc).toEqual(withoutPayments(doc));
    });

    it("每個讀取的工具都不回傳成員的收款方式", async () => {
        expect(doc.members.some((m) => m.payment)).toBe(true);
        const calls = [["get_trip", {}], ["get_trip", { detail: "full" }], ["get_day", { day: 1 }], ["get_pool", {}], ["list_trips", {}]] as const;
        for (const [name, args] of calls) {
            const text = JSON.stringify(await call(name, args));
            expect(text).not.toContain("0000-0000");
            expect(text).not.toContain("payment");
        }
        const { tools } = await rpc("tools/list");
        expect(JSON.stringify(tools)).not.toContain("收款方式");
    });

    it("get_day 接受日期、第幾天和數字；找不到時列出可以用的日期", async () => {
        for (const day of ["2027-03-01", "1", "D1", 1]) {
            expect(parse((await call("get_day", { day })).content[0].text).date).toBe("2027-03-01");
        }
        const r = await call("get_day", { day: "2030-01-01" });
        expect(r.isError).toBe(true);
        expect(r.content[0].text).toContain("2027-03-01");
        expect(findDay(doc, "0")).toBe(-1);
        expect(findDay(doc, "99")).toBe(-1);
    });

    it("get_pool 回傳每個景點和地點資料", async () => {
        const pool = parse((await call("get_pool")).content[0].text);
        expect(pool.map((p: { id: string }) => p.id)).toEqual(doc.pool.map((p) => p.id));
        for (const p of poolList(doc)) expect(p.name).toBeTruthy();
    });
});

describe("MCP 可以讀取的行程", () => {
    const osaka = access("osaka0000000", "大阪");
    const seoul = access("seoul0000000", "首爾");

    it("只有一個行程時不用填 trip，也可以填", async () => {
        expect(parse((await call("list_trips")).content[0].text)).toEqual({
            trips: [{ id: ID, title: doc.trip.title, start: doc.trip.start, end: doc.trip.end, access: "read" }],
        });
        const r = await callWith([osaka], "get_trip", { trip: osaka.id });
        expect(parse(r.text).trip.title).toBe("大阪");
    });

    it("本機可編輯 key 註冊全部 13 個工具；混合讀寫連線會擋下寫入唯讀行程", async () => {
        room.role = "edit";
        const { tools } = await rpc("tools/list");
        expect(tools).toHaveLength(13);
        const add = await call("add_to_pool", { entries: [{ name: "新咖啡店" }] });
        expect(add.isError).toBeFalsy();
        expect(parse(add.content[0].text)).toMatchObject({ rev: "newrev123456", snapshotId: 7 });
        expect(room.mutates).toHaveLength(1);

        const writable: TripAccess = {
            ...access("write0000000", "可改"),
            write: async () => Response.json({ ok: true, rev: "r2", snapshotId: 9, summary: "ok", created: {}, warnings: [], days: [] }),
        };
        const roTrip = access("readonly0000", "唯讀");
        const list = parse((await callWith([writable, roTrip], "list_trips")).text);
        expect(list.trips.map((t: { id: string; access: string }) => [t.id, t.access])).toEqual([
            ["write0000000", "write"],
            ["readonly0000", "read"],
        ]);
        const blocked = await callWith([writable, roTrip], "add_to_pool", { trip: "readonly0000", entries: [{ name: "X" }] });
        expect(blocked.error).toBe(true);
        expect(blocked.text).toContain("只開放讀取");
        const allowed = await callWith([writable, roTrip], "add_to_pool", { trip: "write0000000", entries: [{ name: "X" }] });
        expect(allowed.error).toBe(false);
    });

    it("有好幾個行程時要用 trip 指定，沒有填時列出可以選的行程", async () => {
        const list = parse((await callWith([osaka, seoul], "list_trips")).text);
        expect(list.trips.map((t: { id: string; title: string }) => [t.id, t.title])).toEqual([[osaka.id, "大阪"], [seoul.id, "首爾"]]);
        expect(parse((await callWith([osaka, seoul], "get_trip", { trip: seoul.id })).text).trip.title).toBe("首爾");
        expect(parse((await callWith([osaka, seoul], "get_day", { trip: seoul.id, day: 1 })).text).date).toBe("2027-03-01");
        for (const [name, args] of [["get_trip", {}], ["get_day", { day: 1 }], ["get_pool", {}]] as const) {
            const r = await callWith([osaka, seoul], name, args);
            expect(r.error).toBe(true);
            for (const word of ["trip", osaka.id, "大阪", seoul.id, "首爾"]) expect(r.text).toContain(word);
        }
    });

    it("沒有授權和授權已經撤銷的行程，錯誤訊息相同", async () => {
        const revoked = access("revoked00000", 403);
        const errors = [];
        for (const id of [revoked.id, "unknown00000"]) {
            const r = await callWith([osaka, revoked], "get_trip", { trip: id });
            expect(r.error).toBe(true);
            errors.push(r.text.replace(id, "<id>"));
        }
        expect(errors[0]).toBe(errors[1]);
        expect((await callWith([revoked], "get_trip")).text).toContain("沒有可以讀取的行程");
    });

    it("trip 是空白時和沒有填相同", async () => {
        for (const trip of ["", "  "]) {
            expect(await callWith([osaka], "get_trip", { trip })).toEqual(await callWith([osaka], "get_trip"));
            expect(await callWith([osaka, seoul], "get_trip", { trip })).toEqual(await callWith([osaka, seoul], "get_trip"));
        }
        expect(parse((await callWith([osaka, seoul], "get_trip", { trip: ` ${seoul.id} ` })).text).trip.title).toBe("首爾");
    });

    it("列出行程和 id 錯誤時，只讀取名稱和日期，不讀取完整的行程", async () => {
        await callWith([osaka, seoul], "list_trips");
        const r = await callWith([osaka, seoul], "get_trip", { trip: "unknown00000" });
        for (const word of [osaka.id, "大阪", seoul.id, "首爾"]) expect(r.text).toContain(word);
        expect(reads.filter((x) => x.endsWith("/state"))).toEqual([]);
        reads = [];
        await callWith([osaka, seoul], "get_trip", { trip: seoul.id });
        expect(reads).toEqual([`${seoul.id} /state`]);
    });

    it("一個行程讀不到時，其他行程不受影響", async () => {
        for (const status of [403, 500]) {
            const broken = access("broken000000", status);
            const list = await callWith([broken, osaka, seoul], "list_trips");
            expect(parse(list.text).trips).toHaveLength(2);
            expect(parse(list.text).note).toContain("1 個行程讀不到");
            expect(list.text).not.toContain(broken.id);
            expect((await callWith([broken, osaka], "get_pool", { trip: osaka.id })).error).toBe(false);
        }
        const thrown: TripAccess = { id: "thrown000000", read: () => Promise.reject(new Error("斷線")) };
        expect(parse((await callWith([thrown, osaka], "list_trips")).text).trips).toHaveLength(1);
        expect((await callWith([thrown, osaka], "get_trip", { trip: thrown.id })).text).toContain("稍後再試");
    });

    it("只剩一個可以讀取的行程時不用填 trip；暫時讀不到的行程仍然算在內", async () => {
        expect(parse((await callWith([access("revoked00000", 403), osaka], "get_trip")).text).trip.title).toBe("大阪");
        expect((await callWith([access("broken000000", 500), osaka], "get_trip")).error).toBe(true);
    });
});

describe("MCP 的時間和畫面一樣", () => {
    // 這些時間和 view-format.test.ts 的 snapshot 相同
    it("第一天的時間表", () => {
        expect(tripSummary(doc).days[0].items).toEqual([
            "12:00 成田機場第 2 航廈",
            "14:00-14:15 入住 淺草站前飯店",
            "14:23-15:53 淺草寺",
            "16:38-18:38 東京晴空塔",
        ]);
        expect(tripSummary(doc).days[0].backAtHotel).toBe("18:53");
    });

    it("延後的項目和後面受影響的項目都有說明", () => {
        const items = dayDetail(doc, 1).items;
        expect(items.find((it) => it.name === "上野公園")!.problems).toEqual(["可能延後 30 分鐘"]);
        expect(items.find((it) => it.name === "午餐訂位")!.timeType).toBe("booked");
    });

    it("晚到機場和班機延誤分開說明", () => {
        const problems = (d: typeof doc, di: number, id: string) => dayDetail(d, di).items.find((x) => x.id === id)!.problems;
        const late = "會比預定到機場的時間晚 15 分鐘（預定提前 150 分鐘到）";
        expect(problems(doc, 4, "flight")).toEqual([late]);
        expect(problems(doc, 0, "nrt")).toBeUndefined();

        const d = structuredClone(doc);
        d.days[0].items.find((x) => x.id === "nrt")!.delay = 40;
        d.days[4].items.find((x) => x.id === "flight")!.delay = 10;
        expect(problems(d, 0, "nrt")).toEqual(["班機延誤 40 分鐘，預計 12:40 降落，後面的行程已經跟著延後"]);
        expect(tripSummary(d).days[0].items.slice(0, 2)).toEqual(["12:00（延誤到 12:40） 成田機場第 2 航廈", "14:40-14:55 入住 淺草站前飯店"]);
        expect(problems(d, 4, "flight")).toEqual([
            "班機延誤 10 分鐘，預計 11:10 起飛，到機場的時間已經跟著延後",
            "會比預定到機場的時間晚 5 分鐘（預定提前 150 分鐘到）",
        ]);
    });

    it("沒有交通時間時會說明，不會當成 0 分鐘", () => {
        const d = structuredClone(doc);
        const it = d.days[0].items.find((x) => x.travel)!;
        delete it.travel;
        const out = dayDetail(d, 0).items.find((x) => x.id === it.id)!;
        expect(out.travelToHere).toMatchObject({ unknown: expect.stringContaining("沒有交通時間") });
        expect(out.travelToHere).not.toHaveProperty("minutes");
    });

    it("沒有日期、沒有地點的行程也可以讀取", () => {
        const empty = { ...structuredClone(doc), days: [], pool: [], stays: [], places: [] };
        expect(tripSummary(empty).days).toEqual([]);
        expect(poolList(empty)).toEqual([]);
    });

    it("MCP 新增與讀取帳目的時間和店名（含只填店名與兩者皆空被拒）", async () => {
        const y = new Y.Doc();
        importPlain(y, doc);
        const live: TripAccess = {
            id: "expense00000",
            read: async (path) => {
                if (path === "/info") return Response.json({ title: doc.trip.title, start: doc.trip.start, end: doc.trip.end });
                return new Response(Y.encodeStateAsUpdate(y) as Uint8Array<ArrayBuffer>);
            },
            write: async (body) => {
                try {
                    const req = MutateRequest.parse(body);
                    const outcome = applyTripMutation(y, "MCP", req);
                    return Response.json({ ok: true, rev: "r1", snapshotId: 1, summary: outcome.summary, created: outcome.created, warnings: outcome.warnings, days: outcome.affectedDays });
                } catch (e) {
                    if (e instanceof MutateError) return Response.json({ error: e.code, message: e.message }, { status: e.status });
                    throw e;
                }
            },
        };
        const bad = await callWith([live], "manage_expenses_and_members", {
            addExpenses: [{ amount: 500, currency: "JPY", split: { mode: "all", members: doc.members.map((m) => m.id) } }],
        });
        expect(bad.error).toBe(true);
        expect(bad.text).toContain("title");

        const added = await callWith([live], "manage_expenses_and_members", {
            addExpenses: [
                {
                    title: "宵夜拉麵",
                    amount: 1200,
                    currency: "JPY",
                    split: { mode: "all", members: doc.members.map((m) => m.id) },
                    day: "2027-03-01",
                    time: "25:30",
                    shop: "一蘭拉麵",
                },
                {
                    amount: 800,
                    currency: "JPY",
                    split: { mode: "all", members: doc.members.map((m) => m.id) },
                    day: "2027-03-01",
                    shop: "淺草炸肉餅",
                },
            ],
        });
        expect(added.error).toBe(false);
        const full = parseYaml((await callWith([live], "get_trip", { detail: "full" })).text);
        expect(full.ok).toBe(true);
        if (!full.ok) return;
        expect(full.doc.expenses.find((e) => e.title === "宵夜拉麵")).toMatchObject({ time: "25:30", shop: "一蘭拉麵" });
        expect(full.doc.expenses.find((e) => e.title === "淺草炸肉餅")).toMatchObject({ shop: "淺草炸肉餅" });
    });
});
