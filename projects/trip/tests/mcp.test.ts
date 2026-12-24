import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { parse } from "yaml";

const ID = "abcdefghij12";
const SECRET = "s".repeat(20);
const room = vi.hoisted(() => ({ state: new Uint8Array(), paths: [] as string[] }));

vi.mock("partyserver", () => ({
    getServerByName: async () => ({
        fetch: async (r: Request) => {
            const url = new URL(r.url);
            room.paths.push(url.pathname + url.search);
            if (r.headers.get("x-trip-key") !== "s".repeat(20)) return Response.json({ error: "invalid key" }, { status: 403 });
            return url.pathname === "/state" ? new Response(room.state) : Response.json({ role: "view" });
        },
    }),
}));
vi.mock("../worker/room", () => ({ TripRoom: class {}, sha256: async () => "hash" }));

import { designSampleDoc } from "../src/design/docAdapter";
import { parseYaml } from "../src/lib/yaml";
import { importPlain } from "../src/lib/ydoc";
import { handleTrip } from "../worker/index";
import { dayDetail, findDay, poolList, tripSummary } from "../worker/mcp";

const doc = designSampleDoc();

beforeEach(() => {
    const y = new Y.Doc();
    importPlain(y, doc);
    room.state = Y.encodeStateAsUpdate(y);
    room.paths = [];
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
async function rpc(method: string, params: unknown = {}) {
    const r = await post({ jsonrpc: "2.0", id: 1, method, params });
    const body = await r.text();
    const json = JSON.parse(r.headers.get("content-type")?.includes("event-stream") ? /^data: (.+)$/m.exec(body)![1] : body);
    expect(json.error).toBeUndefined();
    return json.result;
}
const call = (name: string, args: unknown = {}) => rpc("tools/call", { name, arguments: args });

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
        expect(tools.map((t: { name: string }) => t.name)).toEqual(["get_trip", "get_day", "get_pool"]);
        for (const t of tools) expect(t.annotations.readOnlyHint).toBe(true);
    });

    it("get_trip 回傳摘要；full 回傳可以再匯入的 YAML", async () => {
        const summary = parse((await call("get_trip")).content[0].text);
        expect(summary.trip.title).toBe(doc.trip.title);
        expect(summary.days).toHaveLength(doc.days.length);
        const full = parseYaml((await call("get_trip", { detail: "full" })).content[0].text);
        expect(full.ok && full.doc).toEqual(doc);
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
});
