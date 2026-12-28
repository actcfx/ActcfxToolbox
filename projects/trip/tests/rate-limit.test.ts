// API 次數限制（rate-limit.ts 與 index.ts 的各端點整合）
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
    roomCalls: [] as string[],
    oauthCalls: [] as string[],
    mcpCalls: 0,
}));

vi.mock("cloudflare:workers", () => ({ WorkerEntrypoint: class {} }));
vi.mock("partyserver", () => ({
    getServerByName: async (_ns: unknown, id: string) => ({
        fetch: async (r: Request) => {
            const url = new URL(r.url);
            state.roomCalls.push(`${r.method} ${id} ${url.pathname}`);
            if (url.pathname === "/init") return Response.json({ ok: true });
            if (url.pathname === "/auth") return Response.json({ role: "edit" });
            return Response.json({ ok: true });
        },
    }),
}));
vi.mock("y-partyserver", () => ({ YServer: class {} }));
vi.mock("../worker/oauth", () => ({
    handleOAuth: async (request: Request) => {
        state.oauthCalls.push(`${request.method} ${new URL(request.url).pathname}`);
        return Response.json({ ok: "oauth" });
    },
}));
vi.mock("../worker/mcp", () => ({
    bearerKey: (request: Request) => /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1],
    serveMcp: async () => {
        state.mcpCalls += 1;
        return Response.json({ ok: "mcp" });
    },
    unauthorized: () => Response.json({ error: "invalid key" }, { status: 401 }),
}));

import { handleTrip } from "../worker/index";
import { sha256 } from "../worker/room";

const ORIGIN = "https://tool.actcfx.net";
const LOCAL_ORIGIN = "http://127.0.0.1:3999";

/** 每個 key 各有獨立額度的記憶體 RateLimit 模擬 */
function makeLimiter(maxPerKey: number) {
    const counts = new Map<string, number>();
    const keys: string[] = [];
    const binding = {
        limit: async ({ key }: { key: string }) => {
            keys.push(key);
            const next = (counts.get(key) ?? 0) + 1;
            counts.set(key, next);
            return { success: next <= maxPerKey };
        },
    } as RateLimit;
    return { binding, keys, counts };
}

async function expectRateLimited(res: Response) {
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "rate_limited", message: "請求過於頻繁，請稍後再試。" });
}

const send = (path: string, env: Env, init: RequestInit = {}, origin = ORIGIN) =>
    handleTrip(new Request(origin + path, init), env, {} as ExecutionContext);

const jsonReq = (ip?: string, headers: Record<string, string> = {}, body: unknown = {}) => ({
    method: "POST",
    headers: {
        "content-type": "application/json",
        ...(ip ? { "cf-connecting-ip": ip } : {}),
        ...headers,
    },
    body: JSON.stringify(body),
});

beforeEach(() => {
    state.roomCalls = [];
    state.oauthCalls = [];
    state.mcpCalls = 0;
});

describe("API 次數限制", () => {
    it("POST /trip/api/oauth/token 超過額度回傳 429，且不影響 authorize 與非 POST 請求", async () => {
        const tokenLimit = makeLimiter(1);
        const env = { OAUTH_KV: {} as KVNamespace, OAUTH_TOKEN_LIMIT: tokenLimit.binding } as Env;

        expect((await send("/trip/api/oauth/token", env, jsonReq("203.0.113.1"))).status).toBe(200);
        await expectRateLimited(await send("/trip/api/oauth/token", env, jsonReq("203.0.113.1")));
        expect(state.oauthCalls).toEqual(["POST /trip/api/oauth/token"]);

        // 不同 IP、authorize 與 GET 不會消耗或受到此額度影響
        expect((await send("/trip/api/oauth/token", env, jsonReq("203.0.113.2"))).status).toBe(200);
        expect((await send("/trip/api/oauth/authorize", env, { headers: { "cf-connecting-ip": "203.0.113.1" } })).status).toBe(200);
        expect((await send("/trip/api/oauth/token", env, { method: "GET", headers: { "cf-connecting-ip": "203.0.113.1" } })).status).toBe(200);
        expect(tokenLimit.keys).toEqual(["203.0.113.1", "203.0.113.1", "203.0.113.2"]);
    });

    it("/trip/api/mcp 的 IP 限制會在呼叫 OAuth 或 serveMcp 前擋下無憑證的大量請求", async () => {
        const ipLimit = makeLimiter(1);
        const tokenLimit = makeLimiter(10);
        const env = {
            OAUTH_KV: {} as KVNamespace,
            MCP_IP_LIMIT: ipLimit.binding,
            MCP_TOKEN_LIMIT: tokenLimit.binding,
        } as Env;

        expect((await send("/trip/api/mcp", env, jsonReq("203.0.113.10"))).status).toBe(200);
        await expectRateLimited(await send("/trip/api/mcp", env, jsonReq("203.0.113.10")));
        expect(state.oauthCalls).toEqual(["POST /trip/api/mcp"]);
        expect(tokenLimit.keys).toEqual([]);

        // 本機 serveMcp 路徑同樣先受 IP 限制保護
        const localReq = jsonReq("203.0.113.20", { authorization: "Bearer abcdefghij12.ssssssssssssssssssss" });
        expect((await send("/trip/api/mcp", env, localReq, LOCAL_ORIGIN)).status).toBe(200);
        await expectRateLimited(await send("/trip/api/mcp", env, localReq, LOCAL_ORIGIN));
        expect(state.mcpCalls).toBe(1);
        expect(tokenLimit.keys).toHaveLength(1);
    });

    it("/trip/api/mcp 的憑證雜湊限制支援 Bearer、x-trip-grant 與 x-trip-key，不傳原始密鑰且不影響其他 token", async () => {
        const ipLimit = makeLimiter(20);
        const tokenLimit = makeLimiter(1);
        const env = {
            OAUTH_KV: {} as KVNamespace,
            MCP_IP_LIMIT: ipLimit.binding,
            MCP_TOKEN_LIMIT: tokenLimit.binding,
        } as Env;
        const ip = "203.0.113.30";

        const cases = [
            { name: "Bearer", secret: "bearer-secret-alpha-123", headers: { authorization: "Bearer bearer-secret-alpha-123" } },
            { name: "x-trip-grant", secret: "grant-secret-beta-456", headers: { "x-trip-grant": "grant-secret-beta-456" } },
            { name: "x-trip-key", secret: "key-secret-gamma-789", headers: { "x-trip-key": "key-secret-gamma-789" } },
        ];

        for (const c of cases) {
            const expectedHash = await sha256(c.secret);
            expect(expectedHash).toMatch(/^[0-9a-f]{64}$/);
            expect((await send("/trip/api/mcp", env, jsonReq(ip, c.headers))).status).toBe(200);
            await expectRateLimited(await send("/trip/api/mcp", env, jsonReq(ip, c.headers)));
            expect(tokenLimit.keys.at(-1)).toBe(expectedHash);
            expect(tokenLimit.keys.every((k) => !k.includes(c.secret))).toBe(true);
        }

        // 同一個 IP 換用另一個 token 仍可正常通過
        const freshToken = "bearer-secret-fresh-000";
        expect((await send("/trip/api/mcp", env, jsonReq(ip, { authorization: `Bearer ${freshToken}` }))).status).toBe(200);
        expect(tokenLimit.keys.at(-1)).toBe(await sha256(freshToken));

        // 沒有憑證（或非 Bearer 的 Authorization header）時略過憑證限制
        const beforeCount = tokenLimit.keys.length;
        expect((await send("/trip/api/mcp", env, jsonReq(ip, { authorization: "Basic dXNlcjpwYXNz" }))).status).toBe(200);
        expect(tokenLimit.keys).toHaveLength(beforeCount);
    });

    it("/trip/api/route、/trip/api/place/search 與 /trip/api/place/resolve 共用 MAPS_API_LIMIT 並在驗證 key 前擋下", async () => {
        const mapsLimit = makeLimiter(3);
        const env = { MAPS_API_LIMIT: mapsLimit.binding } as Env;
        const ip = "203.0.113.40";

        // 未帶 key 時先消耗額度並回傳 401，第四次請求直接回傳 429
        expect((await send("/trip/api/route", env, jsonReq(ip))).status).toBe(401);
        expect((await send("/trip/api/place/search", env, jsonReq(ip))).status).toBe(401);
        expect((await send("/trip/api/place/resolve", env, jsonReq(ip))).status).toBe(401);
        await expectRateLimited(await send("/trip/api/route", env, jsonReq(ip)));
        await expectRateLimited(await send("/trip/api/place/search", env, jsonReq(ip)));
        await expectRateLimited(await send("/trip/api/place/resolve", env, jsonReq(ip)));
        expect(state.roomCalls).toEqual([]);
        expect(mapsLimit.counts.get(ip)).toBe(6);

        // 其他 IP 仍不受影響
        expect((await send("/trip/api/route", env, jsonReq("203.0.113.41"))).status).toBe(401);
    });

    it("POST /trip/api/trips 使用 TRIPS_CREATE_LIMIT 並在建立 Durable Object 前擋下", async () => {
        const createLimit = makeLimiter(1);
        const env = { TRIPS_CREATE_LIMIT: createLimit.binding } as Env;

        expect((await send("/trip/api/trips", env, jsonReq("203.0.113.50"))).status).toBe(201);
        expect(state.roomCalls).toHaveLength(1);
        await expectRateLimited(await send("/trip/api/trips", env, jsonReq("203.0.113.50")));
        expect(state.roomCalls).toHaveLength(1);

        // 缺少 cf-connecting-ip 時退回 unknown
        expect((await send("/trip/api/trips", env, jsonReq())).status).toBe(201);
        expect(createLimit.keys.at(-1)).toBe("unknown");
    });

    it("缺少 rate limit 綁定時會安全略過，不影響正常請求", async () => {
        const env = { OAUTH_KV: {} as KVNamespace } as Env;

        expect((await send("/trip/api/oauth/token", env, jsonReq("203.0.113.60"))).status).toBe(200);
        expect((await send("/trip/api/mcp", env, jsonReq("203.0.113.60", { authorization: "Bearer some-token" }))).status).toBe(200);
        expect((await send("/trip/api/route", env, jsonReq("203.0.113.60"))).status).toBe(401);
        expect((await send("/trip/api/place/search", env, jsonReq("203.0.113.60"))).status).toBe(401);
        expect((await send("/trip/api/place/resolve", env, jsonReq("203.0.113.60"))).status).toBe(401);
        expect((await send("/trip/api/trips", env, jsonReq("203.0.113.60"))).status).toBe(201);
    });
});
