// MCP 的 OAuth 授權：使用真正的 OAuth 套件，KV 和行程的 Durable Object 用記憶體模擬
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { parse } from "yaml";
import { GrantTable, IDLE_LIMIT, MAX_GRANTS, readClient } from "../worker/grants";

const rooms = vi.hoisted(() => ({ fetch: (_id: string, _r: Request): Promise<Response> => Promise.reject(new Error("no room")) }));
vi.mock("cloudflare:workers", () => ({ WorkerEntrypoint: class {} }));
vi.mock("partyserver", () => ({ getServerByName: async (_ns: unknown, id: string) => ({ fetch: (r: Request) => rooms.fetch(id, r) }) }));
vi.mock("../worker/room", () => ({ TripRoom: class {}, MAX_MUTATE_BODY: 128 * 1024, sha256: async (s: string) => `hash:${s}` }));

import { handleTrip, handleTripWellKnown } from "../worker/index";

const ORIGIN = "http://localhost:3999";
const RESOURCE = `${ORIGIN}/trip/api/mcp`;
const CLIENT = "https://app.example.com/oauth/client.json";
const REDIRECT = "https://app.example.com/callback";
const LOOPBACK = "http://localhost/callback";
const VERIFIER = "v".repeat(64);
const OSAKA = "osaka0000000";
const SEOUL = "seoul0000000";

interface Room {
    edit: string;
    view: string;
    title: string;
    grants: GrantTable;
    down?: boolean;
}
let trips: Record<string, Room>;
let kv: Map<string, { value: string; expires?: number }>;
let requests: string[];
let logs: string[];
let metadata: Record<string, unknown>;
let env: Env;

function addTrip(id: string, title: string) {
    const db = new DatabaseSync(":memory:");
    const sql = {
        exec: (query: string, ...values: (string | number | null)[]) => {
            const rows = db.prepare(query).all(...values) as Record<string, unknown>[];
            return { toArray: () => rows };
        },
    };
    trips[id] = { edit: `${id}-edit-secret-000`, view: `${id}-view-secret-000`, title, grants: new GrantTable(sql) };
}

/** 和 room.ts 相同的授權規則 */
async function roomFetch(id: string, r: Request): Promise<Response> {
    const url = new URL(r.url);
    requests.push(`${r.method} ${id} ${url.pathname}${url.search}`);
    const room = trips[id];
    if (room?.down) return new Response("error", { status: 500 });
    const denied = Response.json({ error: "invalid" }, { status: 403 });
    if (!room) return denied;
    const grant = r.headers.get("x-trip-grant");
    if ((url.pathname === "/state" || url.pathname === "/info") && grant) {
        if (!room.grants.use(`hash:${grant}`, Date.now())) return denied;
        if (url.pathname === "/info") return Response.json({ title: room.title, start: "2027-03-01", end: "2027-03-01" });
        const doc = new Y.Doc();
        doc.getMap("trip").set("trip", new Y.Map(Object.entries({ title: room.title, start: "2027-03-01", end: "2027-03-01", timezone: "Asia/Tokyo", currency: "JPY" })));
        return new Response(Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer>);
    }
    if (url.pathname === "/mutate" && r.method === "POST" && grant) {
        const auth = room.grants.use(`hash:${grant}`, Date.now());
        if (!auth || auth.perm !== "write") return denied;
        return Response.json({ ok: true, rev: "updated12345", snapshotId: 1, summary: "ok", created: { pool: ["p_1"] }, warnings: [], days: [] });
    }
    const key = r.headers.get("x-trip-key");
    const role = key === room.edit ? "edit" : key === room.view ? "view" : undefined;
    if (!role) return denied;
    if (url.pathname === "/grants" && r.method === "POST") {
        const info = readClient(await r.json());
        if (!info) return Response.json({}, { status: 400 });
        if (info.perm === "write" && role !== "edit") return Response.json({ error: "need edit key" }, { status: 403 });
        const secret = `${id}-grant-${crypto.randomUUID()}`;
        const made = room.grants.add(role, `hash:${secret}`, info.client, info.host, Date.now(), info.perm);
        return made ? Response.json({ id: made, secret, perm: info.perm }, { status: 201 }) : Response.json({}, { status: 409 });
    }
    if (r.method === "DELETE" && room.grants.revoke(role, url.pathname.slice("/grants/".length))) return Response.json({ ok: true });
    return Response.json({}, { status: 404 });
}

const fakeKv = () => ({
    get: async (key: string, options?: { type?: string }) => {
        const hit = kv.get(key);
        if (!hit || (hit.expires && hit.expires <= Date.now())) return null;
        return options?.type === "json" ? JSON.parse(hit.value) : hit.value;
    },
    put: async (key: string, value: string, o: { expiration?: number; expirationTtl?: number } = {}) => {
        const expires = o.expiration ? o.expiration * 1000 : o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : undefined;
        kv.set(key, { value, expires });
    },
    delete: async (key: string) => void kv.delete(key),
    list: async ({ prefix = "" } = {}) => ({ keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T00:00:00Z") });
    trips = {};
    addTrip(OSAKA, "大阪");
    addTrip(SEOUL, "首爾");
    kv = new Map();
    requests = [];
    logs = [];
    metadata = { client_id: CLIENT, client_name: "Example AI", redirect_uris: [REDIRECT, LOOPBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
    rooms.fetch = roomFetch;
    env = { OAUTH_KV: fakeKv() } as unknown as Env;
    vi.stubGlobal("Cloudflare", { compatibilityFlags: { global_fetch_strictly_public: true } });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        return url === CLIENT ? Response.json(metadata) : new Response("not found", { status: 404 });
    });
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.map(String).join(" ")));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const send = (path: string, init: RequestInit = {}, origin = ORIGIN) => handleTrip(new Request(origin + path, init), env, {} as ExecutionContext);
const wellKnown = (path: string, origin = ORIGIN) => handleTripWellKnown(new Request(origin + path), env, {} as ExecutionContext);
const challenge = async (verifier: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
const keyOf = (id: string, role: "edit" | "view" = "edit") => `${id}.${trips[id][role]}`;

async function authorizeQuery(change: Record<string, string | undefined> = {}) {
    const all = {
        response_type: "code", client_id: CLIENT, redirect_uri: REDIRECT, state: "state-1", scope: "trip:read offline_access",
        code_challenge: await challenge(VERIFIER), code_challenge_method: "S256", resource: RESOURCE, ...change,
    };
    return "?" + new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => e[1] !== undefined));
}
async function begin(change = {}) {
    const r = await send(`/trip/api/oauth/authorize${await authorizeQuery(change)}`, { headers: { accept: "application/json" } });
    return { status: r.status, headers: r.headers, cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), body: await r.json() };
}
async function decide(cookie: string, body: unknown, headers: Record<string, string> = {}) {
    const r = await send("/trip/api/oauth/authorize", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN, cookie, ...headers },
        body: JSON.stringify(body),
    });
    return { status: r.status, cookie: r.headers.getSetCookie().filter((c) => !c.includes("Max-Age=0")).map((c) => c.split(";")[0]).join("; "), body: await r.json() };
}
async function codeFor(ids: string[], change = {}) {
    const { cookie, body } = await begin(change);
    const r = await decide(cookie, { handle: body.handle, approve: true, keys: ids.map((id) => keyOf(id)) });
    expect(r.status).toBe(200);
    return new URL(r.body.redirect).searchParams.get("code")!;
}
async function token(params: Record<string, string>) {
    const r = await send("/trip/api/oauth/token", { method: "POST", body: new URLSearchParams({ client_id: CLIENT, ...params }) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
const exchange = (code: string, change = {}) => token({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, code_verifier: VERIFIER, resource: RESOURCE, ...change });
const refresh = (refresh_token: string, change = {}) => token({ grant_type: "refresh_token", refresh_token, ...change });
const connect = async (...ids: string[]) => (await exchange(await codeFor(ids))).body as { access_token: string; refresh_token: string; scope: string; expires_in: number };

const mcp = (bearer?: string, name = "list_trips", args: unknown = {}) =>
    send("/trip/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
async function titles(bearer: string) {
    const r = await mcp(bearer);
    expect(r.status).toBe(200);
    const body = await r.text();
    const { result } = JSON.parse(/^data: (.+)$/m.exec(body)?.[1] ?? body);
    return (parse(result.content[0].text).trips as { title: string }[]).map((t) => t.title);
}
const grantCount = (id: string) => trips[id].grants.list("edit", Date.now()).length;

describe("OAuth 的說明文件", () => {
    it("沒有 token 時回傳 401，並指出說明文件的網址和需要的 scope", async () => {
        const r = await mcp();
        expect(r.status).toBe(401);
        const header = r.headers.get("www-authenticate")!;
        expect(header).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/trip/api/mcp"`);
        expect(header).toContain('scope="trip:read trip:write"');
    });

    it("兩份說明文件互相對應，不開放自行註冊", async () => {
        const resource = await (await wellKnown("/.well-known/oauth-protected-resource/trip/api/mcp"))!.json();
        expect(resource).toMatchObject({ resource: RESOURCE, authorization_servers: [`${ORIGIN}/trip`], scopes_supported: ["trip:read", "trip:write"] });
        const server = await (await wellKnown("/.well-known/oauth-authorization-server/trip"))!.json();
        expect(server).toMatchObject({
            issuer: `${ORIGIN}/trip`,
            authorization_endpoint: `${ORIGIN}/trip/api/oauth/authorize`,
            token_endpoint: `${ORIGIN}/trip/api/oauth/token`,
            code_challenge_methods_supported: ["S256"],
            client_id_metadata_document_supported: true,
            authorization_response_iss_parameter_supported: true,
        });
        expect(server.registration_endpoint).toBeUndefined();
        expect((await send("/trip/api/oauth/register", { method: "POST" })).status).toBe(404);
    });

    it("其他專案的 /.well-known/ 不受影響", async () => {
        for (const path of ["/.well-known/security.txt", "/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/tripx", "/.well-known/oauth-authorization-server/trip/x"]) {
            expect(await wellKnown(path)).toBeUndefined();
        }
    });
});

describe("OAuth 的開放條件", () => {
    it("正式網站有設定 KV 時開放 OAuth，但不能直接用行程的 key 呼叫 MCP", async () => {
        const site = "https://tool.actcfx.net";
        const direct = await send(
            "/trip/api/mcp",
            { method: "POST", headers: { authorization: `Bearer ${keyOf(OSAKA)}` } },
            site,
        );
        expect(direct.status).toBe(401);
        expect(requests).toEqual([]);

        const resource = await wellKnown("/.well-known/oauth-protected-resource/trip/api/mcp", site);
        expect(resource?.status).toBe(200);
        const server = await wellKnown("/.well-known/oauth-authorization-server/trip", site);
        expect(server?.status).toBe(200);

        const query = await authorizeQuery({ resource: `${site}/trip/api/mcp` });
        const page = await send(`/trip/api/oauth/authorize${query}`, { headers: { accept: "text/html" } }, site);
        expect([page.status, page.headers.get("location")]).toEqual([302, `/trip/connect/${query}`]);
        const info = await send(`/trip/api/oauth/authorize${query}`, { headers: { accept: "application/json" } }, site);
        expect(info.status).toBe(200);
    });

    it("沒有設定 KV 時不開放 OAuth，正式網站的 MCP 也回傳 404", async () => {
        delete env.OAUTH_KV;
        const site = "https://tool.actcfx.net";
        expect((await send("/trip/api/oauth/authorize")).status).toBe(404);
        expect((await send("/trip/api/oauth/token", { method: "POST" })).status).toBe(404);
        expect(await wellKnown("/.well-known/oauth-authorization-server/trip")).toBeUndefined();
        expect(await wellKnown("/.well-known/oauth-protected-resource/trip/api/mcp")).toBeUndefined();
        expect((await send("/trip/api/mcp", { method: "POST", headers: { authorization: `Bearer ${keyOf(OSAKA)}` } }, site)).status).toBe(404);
        expect((await mcp()).status).toBe(401);
    });
});

describe("OAuth 的授權請求", () => {
    it("瀏覽器轉到授權頁；授權頁取得應用程式的名稱、網域和接收的網域", async () => {
        const query = await authorizeQuery();
        const page = await send(`/trip/api/oauth/authorize${query}`, { headers: { accept: "text/html" } });
        expect([page.status, page.headers.get("location")]).toEqual([302, `/trip/connect/${query}`]);
        const { status, headers, body } = await begin();
        expect(status).toBe(200);
        expect(body).toEqual({
            handle: expect.any(String),
            client: { name: "Example AI", domain: "app.example.com" },
            redirect: { host: "app.example.com", local: false },
            scope: ["trip:read", "offline_access"],
        });
        expect(headers.get("set-cookie")).toMatch(/^__Host-/);
        for (const flag of ["Path=/", "Secure", "HttpOnly", "SameSite=Lax"]) expect(headers.get("set-cookie")).toContain(flag);
        expect(headers.get("cache-control")).toBe("no-store");
        expect(headers.get("access-control-allow-origin")).toBeNull();
    });

    it("名稱去掉看不見的字元，太長時縮短", async () => {
        metadata.client_name = `\u202e${"長".repeat(150)}\u200b`;
        const { cookie, body } = await begin();
        expect(body.client.name).toBe("長".repeat(100));
        expect((await decide(cookie, { handle: body.handle, approve: true, keys: [keyOf(OSAKA)] })).status).toBe(200);
        expect(trips[OSAKA].grants.list("edit", Date.now())[0]).toMatchObject({ client: "長".repeat(100), host: "app.example.com" });
    });

    it("redirect URI 要完全相同，錯誤時不會轉過去；本機的網址可以用其他埠號", async () => {
        for (const redirect_uri of ["https://evil.example.com/callback", `${REDIRECT}/`, `${REDIRECT}?a=1`, "http://app.example.com/callback", "http://localhost/other", undefined]) {
            const { status, body } = await begin({ redirect_uri });
            expect([redirect_uri, status, body]).toEqual([redirect_uri, 400, { error: "invalid_request" }]);
        }
        const local = await begin({ redirect_uri: "http://localhost:53682/callback" });
        expect(local.body.redirect).toEqual({ host: "localhost", local: true });
    });

    it("一定要用 S256 的 PKCE，resource 一定要是這個 MCP 端點", async () => {
        const cases = [
            [{ code_challenge: undefined, code_challenge_method: undefined }, "invalid_request"],
            [{ code_challenge_method: "plain" }, "invalid_request"],
            [{ response_type: "token" }, "unsupported_response_type"],
            [{ resource: "https://other.example.com/mcp" }, "invalid_target"],
        ] as const;
        for (const [change, error] of cases) {
            const { status, body } = await begin(change);
            expect([status, body.error, new URL(body.redirect).searchParams.get("error")]).toEqual([400, error, error]);
            expect(body.redirect).toContain(REDIRECT);
        }
    });

    it("不認識的應用程式或讀不到說明文件時拒絕", async () => {
        expect((await begin({ client_id: "abc" })).body).toEqual({ error: "invalid_request" });
        expect((await begin({ client_id: "https://missing.example.com/client.json" })).body).toEqual({ error: "client_unavailable" });
        metadata.client_id = "https://other.example.com/client.json";
        expect((await begin()).body).toEqual({ error: "client_unavailable" });
    });

    it("超過次數限制時回傳 429", async () => {
        const keys: string[] = [];
        env.OAUTH_LIMIT = { limit: async ({ key }: { key: string }) => ({ success: keys.push(key) <= 1 }) } as RateLimit;
        const ask = () => send("/trip/api/oauth/authorize", { headers: { accept: "application/json", "cf-connecting-ip": "203.0.113.7" } });
        expect((await ask()).status).toBe(400);
        const r = await ask();
        expect([r.status, r.headers.get("retry-after")]).toEqual([429, "60"]);
        expect((await decide("", {})).status).toBe(429);
        expect(keys.slice(0, 2)).toEqual(["203.0.113.7", "203.0.113.7"]);
    });
});

describe("OAuth 的同意", () => {
    it("只接受同一個網站、同一個瀏覽器送出的結果，handle 只能用一次", async () => {
        const { cookie, body } = await begin();
        const approve = { handle: body.handle, approve: true, keys: [keyOf(OSAKA)] };
        expect((await decide(cookie, approve, { origin: "https://evil.example.com" })).status).toBe(403);
        expect((await decide(cookie, approve, { "content-type": "text/plain" })).status).toBe(400);
        expect(await decide("", approve)).toMatchObject({ status: 400, body: { error: "invalid_request" } });
        expect((await decide(cookie, { ...approve, handle: "x" })).status).toBe(400);
        expect(requests).toEqual([]);
        expect((await decide(cookie, approve)).status).toBe(200);
        expect((await decide(cookie, approve)).status).toBe(400);
        expect(grantCount(OSAKA)).toBe(1);
    });

    it("handle 10 分鐘後失效", async () => {
        const { cookie, body } = await begin();
        vi.advanceTimersByTime(11 * 60 * 1000);
        expect((await decide(cookie, { handle: body.handle, approve: true, keys: [keyOf(OSAKA)] })).status).toBe(400);
    });

    it("資料不正確時不使用 handle，也不檢查行程", async () => {
        const { cookie, body } = await begin();
        const { handle } = body;
        const many = Array.from({ length: 21 }, (_, i) => `trip${String(i).padStart(8, "0")}.${"s".repeat(20)}`);
        const bad = [null, { handle }, { handle, approve: true }, { handle, approve: true, keys: [] }, { handle, approve: true, keys: ["x"] }, { handle, approve: true, keys: [1] },
            { handle, approve: true, keys: many }, { handle, approve: true, keys: [keyOf(OSAKA), keyOf(OSAKA, "view")] }, { handle, approve: false, keys: [keyOf(OSAKA)] }];
        for (const b of bad) expect(await decide(cookie, b)).toMatchObject({ status: 400, body: { error: "bad_request" } });
        expect(requests).toEqual([]);
        expect((await decide(cookie, { handle, approve: true, keys: [keyOf(OSAKA)] })).status).toBe(200);
    });

    it("拒絕時轉回應用程式，不建立授權", async () => {
        const { cookie, body } = await begin();
        const r = await decide(cookie, { handle: body.handle, approve: false });
        const url = new URL(r.body.redirect);
        expect(url.origin + url.pathname).toBe(REDIRECT);
        expect(Object.fromEntries(url.searchParams)).toMatchObject({ error: "access_denied", state: "state-1", iss: `${ORIGIN}/trip` });
        expect(requests).toEqual([]);
    });

    it("行程不存在和 key 錯誤的結果相同；全部取消，並可以用新的 handle 再送出", async () => {
        const results = [];
        for (const bad of ["unknown00000.xxxxxxxxxxxxxxxxxxxx", `${SEOUL}.xxxxxxxxxxxxxxxxxxxx`]) {
            const { cookie, body } = await begin();
            const r = await decide(cookie, { handle: body.handle, approve: true, keys: [keyOf(OSAKA), bad] });
            const id = bad.split(".")[0];
            expect(r.body.trips).toEqual([id]);
            results.push({ status: r.status, body: { ...r.body, handle: "", trips: [] } });
            expect(grantCount(OSAKA)).toBe(0);
            expect((await decide(r.cookie, { handle: r.body.handle, approve: true, keys: [keyOf(OSAKA)] })).status).toBe(200);
            trips[OSAKA].grants.revoke("edit", trips[OSAKA].grants.list("edit", Date.now())[0].id);
        }
        expect(results[0]).toMatchObject({ status: 403, body: { error: "invalid_trip" } });
        expect(results[0]).toEqual(results[1]);
    });

    it("行程的授權數量已滿或暫時不能使用時，取消其他行程的授權", async () => {
        for (let i = 0; i < MAX_GRANTS; i++) trips[SEOUL].grants.add("edit", `h${i}`, "x", "a.com", Date.now());
        const first = await begin();
        const full = await decide(first.cookie, { handle: first.body.handle, approve: true, keys: [keyOf(OSAKA), keyOf(SEOUL)] });
        expect(full).toMatchObject({ status: 409, body: { error: "too_many_grants", trips: [SEOUL] } });
        trips[SEOUL].down = true;
        const down = await decide(full.cookie, { handle: full.body.handle, approve: true, keys: [keyOf(OSAKA), keyOf(SEOUL)] });
        expect(down).toMatchObject({ status: 503, body: { error: "temporarily_unavailable", trips: [SEOUL] } });
        expect(grantCount(OSAKA)).toBe(0);
    });

    it("不能產生授權碼時，取消行程的授權，也不說明內部的錯誤", async () => {
        const { cookie, body } = await begin();
        const put = env.OAUTH_KV!.put;
        env.OAUTH_KV!.put = (async (key: string, ...rest: [string]) => {
            if (key.startsWith("grant:")) throw new Error("KV PUT failed");
            return put.call(env.OAUTH_KV, key, ...rest);
        }) as typeof put;
        expect(await decide(cookie, { handle: body.handle, approve: true, keys: [keyOf(OSAKA)] })).toMatchObject({ status: 500, body: { error: "server_error" } });
        expect(grantCount(OSAKA)).toBe(0);
    });
});

describe("OAuth 的 token", () => {
    it("換到的 token 可以讀取全部選擇的行程，只能讀取", async () => {
        const t = await connect(OSAKA, SEOUL);
        expect(t).toMatchObject({ scope: "trip:read offline_access", expires_in: 3600, resource: RESOURCE });
        expect(await titles(t.access_token)).toEqual(["大阪", "首爾"]);
    });

    it("應用程式只要求讀取時，不會核發 trip:write，也拒絕授權 write", async () => {
        const { cookie, body } = await begin({ scope: "trip:read offline_access" });
        expect(body.scope).toEqual(["trip:read", "offline_access"]);
        const deniedWrite = await decide(cookie, { handle: body.handle, approve: true, trips: [{ key: keyOf(OSAKA), perm: "write" }] });
        expect(deniedWrite).toMatchObject({ status: 400, body: { error: "bad_request" } });
        const t = (await exchange(await codeFor([OSAKA], { scope: "trip:read" }))).body;
        expect(t.scope).toBe("trip:read");
    });

    it("混合讀寫授權：只有選「可以修改」的行程可以寫入，更新 token 保留寫入權限；唯讀 key 要求寫入會回傳 write_requires_edit", async () => {
        const badView = await begin({ scope: "trip:read trip:write offline_access" });
        expect(badView.body.scope).toEqual(["trip:read", "trip:write", "offline_access"]);
        const viewErr = await decide(badView.cookie, {
            handle: badView.body.handle,
            approve: true,
            trips: [
                { key: keyOf(OSAKA), perm: "write" },
                { key: keyOf(SEOUL, "view"), perm: "write" },
            ],
        });
        expect(viewErr).toMatchObject({ status: 403, body: { error: "write_requires_edit", trips: [SEOUL] } });
        expect(grantCount(OSAKA)).toBe(0);

        const mixed = await decide(viewErr.cookie, {
            handle: viewErr.body.handle,
            approve: true,
            trips: [
                { key: keyOf(OSAKA), perm: "write" },
                { key: keyOf(SEOUL), perm: "read" },
            ],
        });
        expect(mixed.status).toBe(200);
        const code = new URL(mixed.body.redirect).searchParams.get("code")!;
        const t = (await exchange(code)).body;
        expect(t.scope).toBe("trip:read trip:write offline_access");

        const writeOsaka = await mcp(t.access_token, "add_to_pool", { trip: OSAKA, entries: [{ name: "新景點" }] });
        const osakaBody = await writeOsaka.text();
        expect(JSON.parse(/^data: (.+)$/m.exec(osakaBody)?.[1] ?? osakaBody).result.isError).toBeFalsy();

        const writeSeoul = await mcp(t.access_token, "add_to_pool", { trip: SEOUL, entries: [{ name: "不該寫入" }] });
        const seoulBody = await writeSeoul.text();
        expect(JSON.parse(/^data: (.+)$/m.exec(seoulBody)?.[1] ?? seoulBody).result.isError).toBe(true);

        const refreshed = (await refresh(t.refresh_token)).body;
        expect(refreshed.scope).toBe("trip:read trip:write offline_access");
        const writeAfterRefresh = await mcp(refreshed.access_token, "add_to_pool", { trip: OSAKA, entries: [{ name: "更新後寫入" }] });
        const refreshBody = await writeAfterRefresh.text();
        expect(JSON.parse(/^data: (.+)$/m.exec(refreshBody)?.[1] ?? refreshBody).result.isError).toBeFalsy();

        trips[OSAKA].grants.revoke("edit", trips[OSAKA].grants.list("edit", Date.now())[0].id);
        expect(await titles(refreshed.access_token)).toEqual(["首爾"]);
    });

    it("應用程式要求其他 scope 時，仍然只會回傳支援的 scope", async () => {
        const t = (await exchange(await codeFor([OSAKA], { scope: "trip:write admin" }))).body;
        expect(t.scope).toBe("trip:read");
    });

    it("token 沒有 trip:read 時拒絕，並說明需要的 scope", async () => {
        const t = (await exchange(await codeFor([OSAKA]), { scope: "offline_access" })).body;
        const r = await mcp(t.access_token);
        expect(r.status).toBe(403);
        expect(r.headers.get("www-authenticate")).toMatch(/insufficient_scope.*trip:read/);
    });

    it("PKCE、redirect URI、應用程式或 resource 錯誤時不能換 token", async () => {
        const code = await codeFor([OSAKA]);
        for (const change of [{ code_verifier: "w".repeat(64) }, { redirect_uri: LOOPBACK }, { resource: `${ORIGIN}/other` }, { client_id: "https://missing.example.com/c.json" }]) {
            const r = await exchange(code, change);
            expect(r.status).toBeGreaterThanOrEqual(400);
            expect(r.body.access_token).toBeUndefined();
        }
        expect((await exchange(code)).status).toBe(200);
    });

    it("授權碼用第二次時，已經發出的 token 也失效", async () => {
        const code = await codeFor([OSAKA]);
        const t = (await exchange(code)).body;
        expect((await exchange(code)).body.error).toBe("invalid_grant");
        expect((await mcp(t.access_token)).status).toBe(401);
        expect((await refresh(t.refresh_token)).body.error).toBe("invalid_grant");
    });

    it("換取 token 的內容太大時停止讀取並回傳 413", async () => {
        let sent = 0;
        const body = new ReadableStream({
            pull(c) {
                if (++sent > 1000) c.close();
                else c.enqueue(new Uint8Array(1024).fill(97));
            },
        });
        const headers = { "content-type": "application/x-www-form-urlencoded" };
        const r = await send("/trip/api/oauth/token", { method: "POST", headers, body, duplex: "half" } as RequestInit);
        expect(r.status).toBe(413);
        expect(sent).toBeLessThan(30);
    });

    it("別的網域發出的 token 不能使用", async () => {
        const t = await connect(OSAKA);
        const r = await send("/trip/api/mcp", { method: "POST", headers: { authorization: `Bearer ${t.access_token}` } }, "http://127.0.0.1:3999");
        expect(r.status).toBe(401);
    });

    it("access token 1 小時後失效，更新後可以再使用；更新 token 會輪替", async () => {
        const t = await connect(OSAKA);
        vi.advanceTimersByTime(61 * 60 * 1000);
        expect((await mcp(t.access_token)).status).toBe(401);
        const second = (await refresh(t.refresh_token)).body;
        expect(second.refresh_token).not.toBe(t.refresh_token);
        expect(await titles(second.access_token)).toEqual(["大阪"]);
        const third = (await refresh(second.refresh_token)).body;
        expect((await refresh(t.refresh_token)).body.error).toBe("invalid_grant");
        expect(await titles(third.access_token)).toEqual(["大阪"]);
    });

    it("持續使用時一直有效，90 天沒有使用就失效", async () => {
        let t = await connect(OSAKA);
        for (let i = 0; i < 3; i++) {
            vi.advanceTimersByTime(IDLE_LIMIT - 2 * 24 * 60 * 60 * 1000);
            t = (await refresh(t.refresh_token)).body;
            expect(await titles(t.access_token)).toEqual(["大阪"]);
        }
        // KV 裡的資料也會在 90 天後自動清除，不只是不能使用
        const grants = [...kv].filter(([k]) => k.startsWith("grant:"));
        expect(grants).toHaveLength(1);
        expect(grants[0][1].expires).toBeLessThanOrEqual(Date.now() + IDLE_LIMIT + 1000);
        vi.advanceTimersByTime(IDLE_LIMIT + 1000);
        expect((await refresh(t.refresh_token)).body.error).toBe("invalid_grant");
    });
});

describe("OAuth 的撤銷", () => {
    const revokeIn = (id: string) => trips[id].grants.revoke("edit", trips[id].grants.list("edit", Date.now())[0].id);

    it("在一個行程撤銷後馬上讀不到，其他行程不受影響；更新時從 token 移除", async () => {
        const t = await connect(OSAKA, SEOUL);
        revokeIn(OSAKA);
        expect(await titles(t.access_token)).toEqual(["首爾"]);
        const next = (await refresh(t.refresh_token)).body;
        requests = [];
        expect(await titles(next.access_token)).toEqual(["首爾"]);
        expect(requests).toEqual([`GET ${SEOUL} /info`]);
    });

    it("全部的行程都撤銷後，要重新授權", async () => {
        const t = await connect(OSAKA);
        revokeIn(OSAKA);
        expect(await titles(t.access_token)).toEqual([]);
        expect(await refresh(t.refresh_token)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
        expect((await mcp(t.access_token)).status).toBe(401);
        expect([...kv.keys()].filter((k) => /^(grant|token):/.test(k))).toEqual([]);
    });

    it("行程暫時讀不到時不會結束授權", async () => {
        const t = await connect(OSAKA, SEOUL);
        trips[OSAKA].down = true;
        const second = (await refresh(t.refresh_token)).body;
        trips[SEOUL].down = true;
        expect(await refresh(second.refresh_token)).toMatchObject({ status: 503, body: { error: "temporarily_unavailable" } });
        trips[OSAKA].down = trips[SEOUL].down = false;
        expect(await titles((await refresh(second.refresh_token)).body.access_token)).toEqual(["大阪", "首爾"]);
    });

    it("應用程式可以撤銷自己的 token", async () => {
        const t = await connect(OSAKA);
        expect((await token({ token: t.refresh_token, token_type_hint: "refresh_token" })).status).toBe(200);
        expect((await mcp(t.access_token)).status).toBe(401);
        expect((await refresh(t.refresh_token)).body.error).toBe("invalid_grant");
    });
});

describe("OAuth 的保密", () => {
    it("KV、log、網址和回應裡沒有行程的 id、key 和授權的密鑰", async () => {
        const { cookie, body } = await begin();
        await decide(cookie, { handle: body.handle, approve: true, keys: [`${OSAKA}.xxxxxxxxxxxxxxxxxxxx`] });
        const t = await connect(OSAKA, SEOUL);
        const next = (await refresh(t.refresh_token)).body;
        await titles(next.access_token);
        await refresh("a:b:c");
        const stored = JSON.stringify([...kv]);
        expect(stored).toContain("grant:");
        for (const secret of [OSAKA, SEOUL, "-secret-", "-grant-", t.access_token, next.refresh_token]) {
            expect(stored).not.toContain(secret);
            expect(logs.join("\n")).not.toContain(secret);
        }
        expect(requests.join("\n")).not.toMatch(/secret|xxxx|\?/);
        expect(JSON.stringify([t, next])).not.toMatch(/osaka|seoul|secret/);
    });

    it("OAuth 的 token 不能當成行程的 key", async () => {
        const t = await connect(OSAKA);
        const r = await send("/trip/api/place/search", { method: "POST", headers: { "x-trip-key": t.access_token }, body: "{}" });
        expect(r.status).toBe(401);
    });
});
