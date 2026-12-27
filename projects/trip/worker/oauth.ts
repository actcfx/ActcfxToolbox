// MCP 的 OAuth 授權：讓 AI 應用程式不用拿到行程的 key，就可以依使用者設定的權限讀取或修改選擇的行程。
//
//   GET  /.well-known/oauth-protected-resource/trip/api/mcp   MCP 端點使用哪一個授權伺服器
//   GET  /.well-known/oauth-authorization-server/trip         授權伺服器的網址和功能
//   GET  /trip/api/oauth/authorize    瀏覽器：轉到授權頁 /trip/connect/。
//                                     Accept 是 application/json 時：回傳授權頁要顯示的內容和一次性的 handle
//   POST /trip/api/oauth/authorize    授權頁送出結果：{ handle, approve, trips }（也相容舊的 keys），回傳要前往的網址 { redirect }
//   POST /trip/api/oauth/token        換取和更新 token，也用來撤銷 token（RFC 7009）
//   POST /trip/api/mcp                用 token 讀取或修改行程
//
// 協定的部分（PKCE、redirect URI、token 的輪替和加密）由 @cloudflare/workers-oauth-provider 處理，這裡負責行程的授權：
// 使用者同意後，每個選擇的行程各建立一個授權（見 grants.ts），它們的密鑰加密後和 token 存在一起，只有拿著 token 才能解開。
// 行程的 key 只在同意的那一次請求裡使用，不會存在 KV，也不會寫進 log。
import {
    AuthorizationError,
    CimdFetchError,
    insufficientScope,
    OAuthAuthorizationServer,
    OAuthError,
    OAuthResourceServer,
    type AuthRequest,
    type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { readJson, readText } from "./body";
import { cleanName, IDLE_LIMIT, MAX_CLIENT, type GrantPerm } from "./grants";
import { askRoom, splitKey } from "./key";
import { describeError } from "./log";
import { serveMcp } from "./mcp";

const ISSUER = "/trip";
const MCP = "/trip/api/mcp";
const AUTHORIZE = "/trip/api/oauth/authorize";
const TOKEN = "/trip/api/oauth/token";
const CONSENT_PAGE = "/trip/connect/";

const READ = "trip:read";
const WRITE = "trip:write";
const OFFLINE = "offline_access";

const ACCESS_TTL = 60 * 60;
/** 這麼久沒有更新 token 就要重新授權，和行程裡的授權一樣是 90 天 */
const IDLE_TTL = IDLE_LIMIT / 1000;
/** 一次最多可以選擇的行程數量 */
const MAX_TRIPS = 20;
const MAX_BODY = 16 * 1024;

/** 跟著 token 加密保存的資料：可以存取的行程、授權密鑰與是否允許修改 */
interface Props {
    trips: { id: string; secret: string; write?: boolean }[];
}

const reply = (data: unknown, status = 200, headers?: HeadersInit) => {
    const all = new Headers(headers);
    all.set("cache-control", "no-store");
    return Response.json(data, { status, headers: all });
};

/** 處理一個 OAuth 或 MCP 的請求，不是這裡的網址時回傳 undefined。有沒有開放由 index.ts 檢查 */
export async function handleOAuth(request: Request, env: Env, ctx: ExecutionContext): Promise<Response | undefined> {
    const url = new URL(request.url);
    const { pathname: path } = url;
    try {
        const { authorization, mcp } = servers(url.origin);
        if (path === AUTHORIZE) return await onAuthorize(request, env, authorization);
        if (path === TOKEN || path === `/.well-known/oauth-authorization-server${ISSUER}`) {
            if (request.method !== "POST") return await authorization.fetch(request, env, ctx);
            const body = await readText(request, MAX_BODY);
            if (body === undefined) return reply({ error: "invalid_request" }, 413);
            return await authorization.fetch(new Request(request.url, { method: "POST", headers: request.headers, body }), env, ctx);
        }
        if (path === MCP || path === `/.well-known/oauth-protected-resource${MCP}`) return await mcp.fetch(request, env, ctx);
        return undefined;
    } catch (e) {
        // 不把錯誤的內容傳給對方
        console.error("oauth", path, describeError(e));
        return reply({ error: "server_error" }, 500);
    }
}

// ── 授權伺服器和 MCP 端點 ──

/** issuer 和 token 的使用對象都包括網域，所以每個網域各有一組 */
const cache = new Map<string, ReturnType<typeof createServers>>();

function servers(origin: string) {
    let found = cache.get(origin);
    if (!found) cache.set(origin, (found = createServers(origin)));
    return found;
}

function createServers(origin: string) {
    const issuer = origin + ISSUER;
    const resource = origin + MCP;
    const authorization = new OAuthAuthorizationServer<Env>({
        issuer,
        resources: [resource],
        authorizeEndpoint: origin + AUTHORIZE,
        tokenEndpoint: origin + TOKEN,
        scopesSupported: [READ, WRITE, OFFLINE],
        // 應用程式用自己網站上的說明文件（Client ID Metadata Document）證明身分，不開放自行註冊
        clientIdMetadataDocumentEnabled: true,
        accessTokenTTL: ACCESS_TTL,
        refreshTokenTTL: IDLE_TTL,
        refreshTokenIdleTTL: IDLE_TTL,
        tokenExchangeCallback: ({ env, props }) => keepLiveTrips(env, props as Props),
        onError: ({ code, internal }) => console.warn("oauth", code, internal.reason),
    });
    const mcp = new OAuthResourceServer<Env, Props>({
        resourceMetadata: { resource, authorization_servers: [issuer], resource_name: "旅攜歸" },
        requiredScopes: [READ, WRITE],
        validateToken: (env) => (target, token) => authorization.validateToken<Props>(target, token, env),
        handler: {
            async fetch(request, env, ctx) {
                if (!ctx.auth.scope.includes(READ)) return insufficientScope(ctx.auth, [READ]);
                const tokenCanWrite = ctx.auth.scope.includes(WRITE);
                return serveMcp(
                    request,
                    ctx.props.trips.map(({ id, secret, write }) => ({
                        id,
                        read: (path) => readTrip(env, id, secret, path),
                        ...(write && tokenCanWrite ? { write: (body: unknown) => writeTrip(env, id, secret, body) } : {}),
                    })),
                );
            },
        },
    });
    return { authorization, mcp };
}

const readTrip = (env: Env, id: string, secret: string, path: "/info" | "/state") => askRoom(env, id, path, { "x-trip-grant": secret });
const writeTrip = (env: Env, id: string, secret: string, body: unknown) =>
    askRoom(
        env,
        id,
        "/mutate",
        { "x-trip-grant": secret, "content-type": "application/json" },
        { method: "POST", body: JSON.stringify(body) },
    );

/**
 * 每次換取或更新 token 時，先確認行程的授權還在：
 * 已經撤銷的行程從 token 移除；全部都撤銷時，這個連線結束，要重新授權。
 * 暫時讀不到的行程會保留，不會因為一時的錯誤就要重新授權。
 */
async function keepLiveTrips(env: Env, { trips }: Props): Promise<{ newProps: Props } | undefined> {
    const status = await Promise.all(
        trips.map(async ({ id, secret }) => {
            try {
                const r = await readTrip(env, id, secret, "/info");
                await r.body?.cancel();
                return r.status;
            } catch {
                return 0;
            }
        }),
    );
    const kept = trips.filter((_, i) => status[i] !== 403);
    if (!kept.length) throw new OAuthError("invalid_grant", { description: "The authorization was revoked" });
    if (!status.includes(200)) {
        throw new OAuthError("temporarily_unavailable", { description: "Try again later", statusCode: 503, headers: { "retry-after": "30" } });
    }
    return kept.length < trips.length ? { newProps: { trips: kept } } : undefined;
}

// ── 使用者同意 ──

async function onAuthorize(request: Request, env: Env, server: OAuthAuthorizationServer<Env>): Promise<Response> {
    const url = new URL(request.url);
    const isPost = request.method === "POST";
    if (!isPost && request.method !== "GET") return reply({ error: "method_not_allowed" }, 405, { allow: "GET, POST" });

    if (!isPost && !request.headers.get("accept")?.includes("application/json")) {
        return new Response(null, {
            status: 302,
            headers: { location: CONSENT_PAGE + url.search, "cache-control": "no-store", "referrer-policy": "no-referrer" },
        });
    }

    // 只接受授權頁送出的結果，其他網站不能代替使用者同意
    if (isPost && request.headers.get("origin") !== url.origin) return reply({ error: "bad_origin" }, 403);
    if (env.OAUTH_LIMIT && !(await env.OAUTH_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" })).success) {
        return reply({ error: "too_many_requests" }, 429, { "retry-after": "60" });
    }

    const oauth = server.getOAuthApi(env);
    try {
        return isPost ? await onDecision(request, env, oauth) : await showConsent(oauth, await oauth.parseAuthRequest(request));
    } catch (e) {
        // redirect 只有在應用程式的 redirect URI 正確時才有
        if (e instanceof AuthorizationError) return reply({ error: e.code, ...(e.redirectTo ? { redirect: e.redirectTo } : {}) }, 400);
        if (e instanceof CimdFetchError) return reply({ error: "client_unavailable" }, 400);
        throw e;
    }
}

const allowsWrite = (requested: string[]) => requested.length === 0 || requested.includes(WRITE);
const consentScope = (requested: string[]) => [READ, ...(allowsWrite(requested) ? [WRITE] : []), ...(requested.includes(OFFLINE) ? [OFFLINE] : [])];
const grantedScope = (requested: string[], hasWrite: boolean) => [
    READ,
    ...(hasWrite && allowsWrite(requested) ? [WRITE] : []),
    ...(requested.includes(OFFLINE) ? [OFFLINE] : []),
];

/** 應用程式的名稱是它自己填的，網域才是確認過的身分 */
async function describeClient(oauth: OAuthHelpers, auth: AuthRequest) {
    const about = await oauth.describeConsent(auth);
    const domain = about.clientDomain ?? about.redirectHost;
    // 縮短時可能留下半個字元，所以再整理一次
    const name = cleanName(cleanName(about.clientName).slice(0, MAX_CLIENT)) || domain;
    return { client: { name, domain }, redirect: { host: about.redirectHost, local: about.redirectIsLoopback } };
}

/** 授權頁要顯示的內容，和送出結果時要附上的 handle（只能用一次，10 分鐘內有效，只能在同一個瀏覽器使用） */
async function showConsent(oauth: OAuthHelpers, auth: AuthRequest, problem?: { error: string; trips: string[] }, status = 200) {
    const about = await describeClient(oauth, auth);
    const { handle, headers } = await oauth.beginConsent(auth);
    return reply({ ...problem, handle, ...about, scope: consentScope(auth.scope) }, status, headers);
}

interface Decision {
    handle: string;
    approve: boolean;
    trips: { id: string; key: string; perm: GrantPerm }[];
}

async function readDecision(request: Request): Promise<Decision | undefined> {
    if (!request.headers.get("content-type")?.startsWith("application/json")) return undefined;
    const raw = (await readJson(request, MAX_BODY)) as Record<string, unknown> | null | undefined;
    if (!raw || typeof raw !== "object") return undefined;
    const { handle, approve, keys, trips: rawTrips } = raw;
    if (typeof handle !== "string" || typeof approve !== "boolean") return undefined;
    if (keys !== undefined && rawTrips !== undefined) return undefined;

    const trips: { id: string; key: string; perm: GrantPerm }[] = [];
    if (rawTrips !== undefined) {
        if (!Array.isArray(rawTrips)) return undefined;
        for (const item of rawTrips) {
            if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
            const { key, perm } = item as Record<string, unknown>;
            if (typeof key !== "string") return undefined;
            if (perm !== undefined && perm !== "read" && perm !== "write") return undefined;
            const pair = splitKey(key);
            if (!pair) return undefined;
            trips.push({ id: pair[0], key: pair[1], perm: perm ?? "read" });
        }
    } else if (keys !== undefined) {
        if (!Array.isArray(keys)) return undefined;
        for (const k of keys) {
            const pair = typeof k === "string" ? splitKey(k) : undefined;
            if (!pair) return undefined;
            trips.push({ id: pair[0], key: pair[1], perm: "read" });
        }
    }

    if (trips.length > MAX_TRIPS || new Set(trips.map((t) => t.id)).size !== trips.length) return undefined;
    if (approve !== trips.length > 0) return undefined;
    return { handle, approve, trips };
}

async function onDecision(request: Request, env: Env, oauth: OAuthHelpers): Promise<Response> {
    const decision = await readDecision(request);
    if (!decision) return reply({ error: "bad_request" }, 400);

    if (!decision.approve) {
        const { redirectTo, headers } = await oauth.denyConsent(request, decision.handle);
        headers.delete("location");
        return reply({ redirect: redirectTo }, 200, headers);
    }

    // handle 正確才會檢查行程的 key，所以不能用這個 API 大量猜測
    const { request: auth, headers } = await oauth.approveConsent(request, decision.handle);
    if (!allowsWrite(auth.scope) && decision.trips.some((t) => t.perm === "write")) {
        return reply({ error: "bad_request" }, 400);
    }
    const { client } = await describeClient(oauth, auth);
    const results = await Promise.all(decision.trips.map((t) => createGrant(env, t, client)));
    const made = results.filter((r) => "secret" in r);
    const undo = () => Promise.all(made.map((g) => dropGrant(env, g)));

    // 有一個行程不能授權時全部取消，並給新的 handle，讓使用者修改後可以直接再送出
    const failed = results.filter((r) => "error" in r);
    if (failed.length) {
        await undo();
        const { error, status } = failed[0];
        return showConsent(oauth, auth, { error, trips: failed.filter((f) => f.error === error).map((f) => f.id) }, status);
    }

    const hasWrite = made.some((g) => g.perm === "write");
    try {
        const { redirectTo } = await oauth.completeAuthorization({
            request: auth,
            // 沒有使用者帳號，所以每次授權用一個隨機的 id。metadata 在 KV 裡沒有加密，不放任何資料
            userId: crypto.randomUUID(),
            metadata: {},
            scope: grantedScope(auth.scope, hasWrite),
            props: {
                trips: made.map(({ id, secret, perm }) => ({ id, secret, ...(perm === "write" ? { write: true } : {}) })),
            } satisfies Props,
        });
        return reply({ redirect: redirectTo }, 200, headers);
    } catch (e) {
        await undo();
        throw e;
    }
}

interface Made {
    id: string;
    key: string;
    grant: string;
    secret: string;
    perm: GrantPerm;
}

/** 在一個行程建立授權。行程不存在和 key 錯誤的結果相同；用唯讀 key 要求寫入時回傳 write_requires_edit */
async function createGrant(
    env: Env,
    { id, key, perm }: { id: string; key: string; perm: GrantPerm },
    client: { name: string; domain: string },
): Promise<Made | { id: string; error: string; status: number }> {
    try {
        const body = JSON.stringify({ client: client.name, host: client.domain, perm });
        const r = await askRoom(env, id, "/grants", { "x-trip-key": key }, { method: "POST", body });
        if (r.status === 201) {
            const { id: grant, secret } = (await r.json()) as { id: string; secret: string };
            return { id, key, grant, secret, perm };
        }
        if (r.status === 403) {
            const errData = (await r.json().catch(() => null)) as { error?: string } | null;
            if (errData?.error === "need edit key") return { id, error: "write_requires_edit", status: 403 };
            return { id, error: "invalid_trip", status: 403 };
        }
        await r.body?.cancel();
        if (r.status === 409) return { id, error: "too_many_grants", status: 409 };
    } catch (e) {
        console.error("oauth grant", describeError(e));
    }
    return { id, error: "temporarily_unavailable", status: 503 };
}

/** 取消剛剛建立的授權。失敗時密鑰也沒有交給任何人，90 天後會自動清除 */
async function dropGrant(env: Env, { id, key, grant }: Made) {
    await askRoom(env, id, `/grants/${grant}`, { "x-trip-key": key }, { method: "DELETE" }).catch(() => undefined);
}
