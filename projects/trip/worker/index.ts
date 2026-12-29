// /trip/api/* 的處理（由根目錄 worker/index.js 呼叫）。
//
//   POST /trip/api/trips                      建立行程，回傳可編輯和唯讀的 key（格式 <tripId>.<secret>）
//   GET  /trip/api/room/<id>?k=<secret>       WebSocket：Yjs 同步（僅限可編輯 key，轉給 TripRoom）
//   GET  /trip/api/room/<id>/watch?k=<secret> WebSocket：唯讀通知頻道（只送出 "changed"，不含資料與變更紀錄）
//   GET  /trip/api/room/<id>/snapshots?k=     快照清單；/snapshots/<n> 取得快照內容（需要可編輯 key）
//   GET  /trip/api/room/<id>/state?k=         目前的 Yjs 狀態（可編輯 key 為完整文件；唯讀 key 只含目前行程）
//   GET  /trip/api/room/<id>/info?k=          行程的名稱和日期
//   POST /trip/api/room/<id>/view-key         取得唯讀 key，每次都相同；header 是 x-trip-key: <可編輯的 secret>（不接受網址裡的 key）
//        /trip/api/room/<id>/grants           AI 的讀取授權，header 是 x-trip-key: <secret>（不接受網址裡的 key）：
//                                             GET 列出、POST { client, host } 建立並回傳一次密鑰、DELETE /grants/<grantId> 撤銷
//                                             用授權讀取：GET /state 或 /info，header 是 x-trip-grant: <密鑰>，只有目前的行程
//   GET  /trip/api/cal/<key>.ics              行事曆訂閱網址（唯讀 key 也可以）
//   GET  /trip/api/yaml/<key>                 目前的行程 YAML
//   POST /trip/api/mcp                        MCP（讓 AI 讀取或修改行程）；直接用行程 key 只能在本機使用，OAuth token 依 OAUTH_KV 開放，見 mcp.ts
//        /trip/api/room/<id>/mutate           AI 批次寫入（需要具備寫入權限的 x-trip-grant 或可編輯 x-trip-key），見 room.ts
//        /trip/api/oauth/*                    MCP 的 OAuth 授權；有設定 OAUTH_KV 時開放，見 oauth.ts
//   POST /trip/api/route                      代理 Google Routes API（日本大眾運輸可備援 NAVITIME RapidAPI）
//   GET  /trip/api/rates?base=TWD             匯率（open.er-api.com，快取 12 小時）
//   GET  /trip/api/config                     伺服器功能旗標（routes、places、jpTransit）
//   POST /trip/api/place/search               搜尋 Google Places 名稱（需要可編輯 key）
//   POST /trip/api/place/resolve              解析 Google Maps 網址或 placeId（需要可編輯 key）
import { readJson, readText } from "./body";
import { encodeToken, ID_RE, isLocalHost, room, splitKey, viewSecretOf } from "./key";
import { describeError } from "./log";
import { limitByIp, limitByMcpToken } from "./rate-limit";
import { MAX_MUTATE_BODY, sha256 } from "./room";
import {
    expandGoogleMapsUrl,
    formatJstLocalTime,
    inferLocalLanguageFromCoords,
    isInJapan,
    localLanguageForRegion,
    normalizeGooglePlace,
    parseGoogleMapsUrl,
    parseNavitimeRoute,
    parseRoutesSteps,
    PLACE_DETAIL_FIELD_MASK,
    PLACE_LOCAL_NAME_FIELD_MASK,
    PLACE_TEXT_DETAIL_FIELD_MASK,
    PLACES_SEARCH_FIELD_MASK,
    TRANSIT_ROUTE_FIELD_MASK,
    type ComputedRoute,
    type RawGooglePlace,
    type RawNavitimeResponse,
    type RawRouteStep,
} from "./maps";

export { TripRoom } from "./room";

const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "cache-control": "no-store" } });

/** 請求內容的大小上限 */
const MAX_BODY = 16 * 1024;

function randomToken(bytes: number): string {
    const a = new Uint8Array(bytes);
    crypto.getRandomValues(a);
    return encodeToken(a);
}

/** 轉給 DO：把網址改成 DO 內部的路徑，保留查詢字串和 header */
async function forward(env: Env, id: string, request: Request, path: string, secret?: string, maxBody = MAX_BODY) {
    const url = new URL(request.url);
    url.pathname = path;
    if (secret) url.searchParams.set("k", secret);
    // 在這裡讀完內容再轉過去：DO 提早拒絕時，還沒有傳完的內容會讓 runtime 發生錯誤
    const body = request.body ? await readText(request, maxBody) : null;
    if (body === undefined) return json({ error: "too large" }, 413);
    const inner = body === null ? new Request(url, request) : new Request(url, { method: request.method, headers: request.headers, body });
    const stub = await room(env, id);
    return stub.fetch(inner);
}

async function requireEditKey(request: Request, env: Env): Promise<Response | undefined> {
    const key = splitKey(request.headers.get("x-trip-key"));
    if (!key) return json({ error: "need key" }, 401);
    const auth = await forward(env, key[0], new Request(request.url), "/auth", key[1]);
    const role = auth.ok ? ((await auth.json()) as { role: string }).role : undefined;
    if (role !== "edit") return json({ error: "need edit key" }, 403);
    return undefined;
}

export async function handleTrip(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").slice(3); // ["trips"] 或 ["room", id, ...]
    const [kind] = parts;

    // 用 await 等結果，發生的錯誤才會在下面處理
    try {
        if (kind === "trips" && request.method === "POST") {
            const limited = await limitByIp(env.TRIPS_CREATE_LIMIT, request);
            if (limited) return limited;
            const id = randomToken(12);
            const edit = randomToken(20);
            const view = await viewSecretOf(id, edit);
            const stub = await room(env, id);
            const r = await stub.fetch(new Request("https://room/init", {
                method: "POST",
                body: JSON.stringify({ edit: await sha256(edit), view: await sha256(view) }),
            }));
            if (!r.ok) return json({ error: "create failed" }, 500);
            return json({ id, edit: `${id}.${edit}`, view: `${id}.${view}` }, 201);
        }

        if (kind === "room") {
            const id = parts[1];
            if (!ID_RE.test(id ?? "")) return json({ error: "bad id" }, 400);
            const rest = "/" + parts.slice(2).join("/");
            // 只有上面建立行程時可以設定 key，不能從網路上占用 id
            if (rest === "/init") return json({ error: "not found" }, 404);
            // WebSocket 升級轉給 DO（/watch 為唯讀通知頻道，其餘由 partyserver 處理可編輯同步）；先檢查 key，錯誤就在升級前拒絕
            if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
                const auth = await forward(env, id, new Request(request.url), "/auth");
                if (!auth.ok) return json({ error: "invalid key" }, 403);
                const path = rest === "/watch" ? "/watch" : `/room/${id}`;
                return await forward(env, id, request, path);
            }
            return await forward(env, id, request, rest === "/" ? "/auth" : rest, undefined, rest === "/mutate" ? MAX_MUTATE_BODY : MAX_BODY);
        }

        if (kind === "cal") {
            const key = splitKey((parts[1] ?? "").replace(/\.ics$/, ""));
            if (!key) return json({ error: "bad key" }, 400);
            return await forward(env, key[0], request, "/ics", key[1]);
        }

        if (kind === "yaml") {
            const key = splitKey(parts[1]);
            if (!key) return json({ error: "bad key" }, 400);
            return await forward(env, key[0], request, "/yaml", key[1]);
        }

        if (kind === "mcp") {
            const ipLimited = await limitByIp(env.MCP_IP_LIMIT, request);
            if (ipLimited) return ipLimited;
            const tokenLimited = await limitByMcpToken(env.MCP_TOKEN_LIMIT, request);
            if (tokenLimited) return tokenLimited;
            // 工具和 SDK 只有這裡用到，需要時才載入
            const { bearerKey, serveMcp, unauthorized } = await import("./mcp");
            const local = isLocalHost(url.hostname);
            // 只有本機可以直接用行程的 key，其他的都是 OAuth 的 token
            const key = local ? splitKey(bearerKey(request)) : undefined;
            if (!key) return (await oauth(request, env, ctx)) ?? (local ? unauthorized() : json({ error: "not found" }, 404));
            const stub = await room(env, key[0]);
            const ask = (path: string) => stub.fetch(new Request(`https://room${path}`, { headers: { "x-trip-key": key[1] } }));
            const authRes = await ask("/auth");
            if (!authRes.ok) return unauthorized();
            const { role } = (await authRes.json().catch(() => ({}))) as { role?: string };
            const write =
                role === "edit"
                    ? (body: unknown) =>
                          stub.fetch(
                              new Request("https://room/mutate", {
                                  method: "POST",
                                  headers: { "x-trip-key": key[1], "content-type": "application/json" },
                                  body: JSON.stringify(body),
                              }),
                          )
                    : undefined;
            return await serveMcp(request, [{ id: key[0], read: ask, ...(write ? { write } : {}) }]);
        }

        if (kind === "oauth") {
            if (url.pathname === "/trip/api/oauth/token" && request.method === "POST") {
                const limited = await limitByIp(env.OAUTH_TOKEN_LIMIT, request);
                if (limited) return limited;
            }
            return (await oauth(request, env, ctx)) ?? json({ error: "not found" }, 404);
        }

        if (kind === "route" && request.method === "POST") {
            const limited = await limitByIp(env.MAPS_API_LIMIT, request);
            if (limited) return limited;
            const denied = await requireEditKey(request, env);
            if (denied) return denied;
            return await computeRoute(request, env, ctx);
        }

        if (kind === "place" && parts[1] === "search" && request.method === "POST") {
            const limited = await limitByIp(env.MAPS_API_LIMIT, request);
            if (limited) return limited;
            const denied = await requireEditKey(request, env);
            if (denied) return denied;
            return await searchPlaces(request, env, ctx);
        }

        if (kind === "place" && parts[1] === "resolve" && request.method === "POST") {
            const limited = await limitByIp(env.MAPS_API_LIMIT, request);
            if (limited) return limited;
            const denied = await requireEditKey(request, env);
            if (denied) return denied;
            return await resolvePlace(request, env, ctx);
        }

        if (kind === "rates" && request.method === "GET") {
            return await rates(url.searchParams.get("base") ?? "TWD", ctx);
        }

        if (kind === "config" && request.method === "GET") {
            return json({
                routes: !!env.GOOGLE_MAPS_SERVER_KEY || !!env.NAVITIME_RAPIDAPI_KEY,
                places: !!env.GOOGLE_MAPS_SERVER_KEY,
                jpTransit: !!env.NAVITIME_RAPIDAPI_KEY,
            });
        }
    } catch (err) {
        console.error("trip", kind, describeError(err));
        return json({ error: "server error" }, 500);
    }
    return json({ error: "not found" }, 404);
}

/**
 * 有設定 OAUTH_KV 時開放 OAuth。沒有開放時回傳 undefined，所有的 OAuth 網址都當作不存在。
 * 直接用行程 key 呼叫 /trip/api/mcp 的限制仍保留在上方 kind === "mcp"。
 * 套件只有 MCP 用到，需要時才載入。
 */
async function oauth(request: Request, env: Env, ctx: ExecutionContext): Promise<Response | undefined> {
    if (!env.OAUTH_KV) return undefined;
    return (await import("./oauth")).handleOAuth(request, env, ctx);
}

/** /.well-known/ 裡屬於旅攜歸的 OAuth 文件。不是旅攜歸的文件，或還沒有開放時，回傳 undefined */
export async function handleTripWellKnown(request: Request, env: Env, ctx: ExecutionContext): Promise<Response | undefined> {
    return /^\/\.well-known\/oauth-[a-z-]+\/trip(\/|$)/.test(new URL(request.url).pathname) ? oauth(request, env, ctx) : undefined;
}

// ── Google Routes API ──
// https://developers.google.com/maps/documentation/routes/compute_route_directions

interface RoutePoint {
    lat?: number;
    lng?: number;
    placeId?: string;
    address?: string;
}

interface RouteBody {
    origin: RoutePoint;
    destination: RoutePoint;
    mode: "walk" | "transit" | "drive" | "bicycle";
    /** 預定出發時間（epoch 毫秒）；大眾運輸會用來查班次 */
    departure?: number;
    timezone?: string;
}

const GMODE = { walk: "WALK", transit: "TRANSIT", drive: "DRIVE", bicycle: "BICYCLE" } as const;

function waypoint(p: RoutePoint) {
    if (p.placeId?.trim()) return { placeId: p.placeId.trim() };
    if (typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
        return { location: { latLng: { latitude: p.lat, longitude: p.lng } } };
    }
    return { address: p.address!.trim() };
}

function validWaypoint(p?: RoutePoint): boolean {
    if (!p) return false;
    if (p.placeId?.trim()) return true;
    if (typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng)) return true;
    const addr = p.address?.trim();
    return !!addr && addr.length >= 2 && addr.length <= 300;
}

/** 大眾運輸的時刻表只能查近期：太遠或已經過去的時間，改成未來 7 天內同一個星期幾的同一時間 */
export function nearDeparture(departure: number | undefined, now = Date.now()): string | undefined {
    if (!departure) return undefined;
    const week = 7 * 24 * 3600 * 1000;
    let t = departure;
    if (t < now + 60_000 || t > now + 4 * week) {
        const diff = ((t - now) % week + week) % week;
        t = now + (diff < 60_000 ? diff + week : diff);
    }
    return new Date(t).toISOString();
}

async function resolvePointCoords(
    p: RoutePoint,
    env: Env,
    ctx: ExecutionContext,
): Promise<{ lat: number; lng: number } | null> {
    if (typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
        return { lat: p.lat, lng: p.lng };
    }
    if (!env.GOOGLE_MAPS_SERVER_KEY) return null;

    const placeId = p.placeId?.trim();
    const address = p.address?.trim();
    if (!placeId && (!address || address.length < 2)) return null;

    const cache = caches.default;
    const keyPart = placeId ? `id:${placeId}` : `addr:${address}`;
    const cacheKey = new Request(`https://cache.trip/point-coord/v1?${encodeURIComponent(keyPart)}`);
    const hit = await cache.match(cacheKey);
    if (hit) {
        const cached = (await hit.json().catch(() => null)) as { lat?: number; lng?: number } | null;
        if (cached && typeof cached.lat === "number" && typeof cached.lng === "number") {
            return { lat: cached.lat, lng: cached.lng };
        }
    }

    let loc: { latitude?: number; longitude?: number } | undefined;
    if (placeId) {
        const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
            method: "GET",
            headers: {
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                "X-Goog-FieldMask": "location",
            },
        });
        if (!r.ok) return null;
        const data = (await r.json().catch(() => null)) as { location?: { latitude?: number; longitude?: number } } | null;
        loc = data?.location;
    } else if (address) {
        const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                "X-Goog-FieldMask": "places.location",
            },
            body: JSON.stringify({ textQuery: address, pageSize: 1 }),
        });
        if (!r.ok) return null;
        const data = (await r.json().catch(() => null)) as {
            places?: { location?: { latitude?: number; longitude?: number } }[];
        } | null;
        loc = data?.places?.[0]?.location;
    }

    if (
        loc &&
        typeof loc.latitude === "number" &&
        Number.isFinite(loc.latitude) &&
        typeof loc.longitude === "number" &&
        Number.isFinite(loc.longitude)
    ) {
        const coord = { lat: loc.latitude, lng: loc.longitude };
        const res = Response.json(coord, { headers: { "cache-control": "max-age=2592000" } });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return coord;
    }
    return null;
}

async function computeNavitimeRoute(
    origin: RoutePoint,
    destination: RoutePoint,
    departureMs: number | undefined,
    env: Env,
    ctx: ExecutionContext,
): Promise<ComputedRoute | null> {
    if (!env.NAVITIME_RAPIDAPI_KEY) return null;
    const [o, d] = await Promise.all([
        resolvePointCoords(origin, env, ctx),
        resolvePointCoords(destination, env, ctx),
    ]);
    if (!o || !d || !isInJapan(o.lat, o.lng) || !isInJapan(d.lat, d.lng)) return null;

    const depIso = nearDeparture(departureMs) ?? new Date(Date.now() + 3600_000).toISOString();
    const depEpoch = Date.parse(depIso);
    const navUrl = new URL("https://navitime-route-totalnavi.p.rapidapi.com/route_transit");
    navUrl.searchParams.set("start", `${o.lat},${o.lng}`);
    navUrl.searchParams.set("goal", `${d.lat},${d.lng}`);
    navUrl.searchParams.set("start_time", formatJstLocalTime(Number.isFinite(depEpoch) ? depEpoch : Date.now() + 3600_000));
    navUrl.searchParams.set("datum", "wgs84");
    navUrl.searchParams.set("coord_unit", "degree");
    navUrl.searchParams.set("limit", "1");

    const r = await fetch(navUrl.toString(), {
        method: "GET",
        headers: {
            "X-RapidAPI-Key": env.NAVITIME_RAPIDAPI_KEY,
            "X-RapidAPI-Host": "navitime-route-totalnavi.p.rapidapi.com",
        },
    });
    if (!r.ok) return null;
    const data = (await r.json().catch(() => null)) as RawNavitimeResponse | null;
    return parseNavitimeRoute(data);
}

async function computeRoute(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const body = (await readJson(request, MAX_BODY)) as RouteBody | null | undefined;
    if (body === undefined) return json({ error: "too large" }, 413);
    if (!body || !validWaypoint(body.origin) || !validWaypoint(body.destination) || !(body.mode in GMODE)) {
        return json({ error: "bad request" }, 400);
    }
    if (!env.GOOGLE_MAPS_SERVER_KEY && !(body.mode === "transit" && env.NAVITIME_RAPIDAPI_KEY)) {
        return json({ error: "GOOGLE_MAPS_SERVER_KEY is not set" }, 501);
    }

    const departureTime = body.mode === "transit" ? nearDeparture(body.departure) : undefined;
    const timezone = body.timezone || "Asia/Tokyo";
    const payload = {
        origin: waypoint(body.origin),
        destination: waypoint(body.destination),
        travelMode: GMODE[body.mode],
        ...(departureTime ? { departureTime } : {}),
        computeAlternativeRoutes: false,
        languageCode: "zh-TW",
    };

    // 同樣的起訖點和方式快取 7 天（以出發時間的星期幾和小時為準），減少 API 用量
    const hourKey = departureTime ? new Date(departureTime).toISOString().slice(0, 13) : "";
    const cacheKey = new Request(
        `https://cache.trip/route/v3?${encodeURIComponent(JSON.stringify([payload.origin, payload.destination, payload.travelMode, hourKey, body.mode === "transit" ? timezone : ""]))}`,
    );
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    if (env.GOOGLE_MAPS_SERVER_KEY) {
        const fieldMask = body.mode === "transit" ? TRANSIT_ROUTE_FIELD_MASK : "routes.duration,routes.distanceMeters";
        const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                "X-Goog-FieldMask": fieldMask,
            },
            body: JSON.stringify(payload),
        });
        const data = (await r.json()) as {
            routes?: { duration?: string; distanceMeters?: number; legs?: { steps?: RawRouteStep[] }[] }[];
            error?: { message: string };
        };
        if (!r.ok) return json({ error: data.error?.message ?? `routes ${r.status}` }, 502);
        const route = data.routes?.[0];
        if (route?.duration) {
            const minutes = Math.max(1, Math.round(parseInt(route.duration, 10) / 60));
            const parsedTransit = body.mode === "transit" ? parseRoutesSteps(route.legs?.[0]?.steps, timezone) : undefined;
            const result: ComputedRoute = {
                minutes,
                ...(route.distanceMeters !== undefined ? { distance: route.distanceMeters } : {}),
                ...(parsedTransit?.depart ? { depart: parsedTransit.depart } : {}),
                ...(parsedTransit?.arrive ? { arrive: parsedTransit.arrive } : {}),
                ...(parsedTransit?.steps.length ? { steps: parsedTransit.steps } : {}),
                source: "google",
            };
            const res = Response.json(result, { headers: { "cache-control": "max-age=604800" } });
            ctx.waitUntil(cache.put(cacheKey, res.clone()));
            return res;
        }
    }

    if (body.mode === "transit" && env.NAVITIME_RAPIDAPI_KEY) {
        const jpResult = await computeNavitimeRoute(body.origin, body.destination, body.departure, env, ctx);
        if (jpResult) {
            const res = Response.json(jpResult, { headers: { "cache-control": "max-age=604800" } });
            ctx.waitUntil(cache.put(cacheKey, res.clone()));
            return res;
        }
    }

    if (body.mode === "transit" && !env.NAVITIME_RAPIDAPI_KEY) {
        const hasOriginCoord =
            typeof body.origin.lat === "number" &&
            typeof body.origin.lng === "number" &&
            Number.isFinite(body.origin.lat) &&
            Number.isFinite(body.origin.lng);
        const hasDestCoord =
            typeof body.destination.lat === "number" &&
            typeof body.destination.lng === "number" &&
            Number.isFinite(body.destination.lat) &&
            Number.isFinite(body.destination.lng);
        const originJp = hasOriginCoord ? isInJapan(body.origin.lat!, body.origin.lng!) : false;
        const destJp = hasDestCoord ? isInJapan(body.destination.lat!, body.destination.lng!) : false;
        const maybeJapan =
            (hasOriginCoord && hasDestCoord && originJp && destJp) ||
            ((!hasOriginCoord || !hasDestCoord) && body.timezone === "Asia/Tokyo");
        if (maybeJapan) {
            return json({ error: "no route", code: "jp_transit_unconfigured" }, 404);
        }
    }

    return json({ error: "no route", code: "no_route" }, 404);
}

// ── Google Places API (New) ──

interface PlaceSearchBody {
    query?: string;
    lat?: number;
    lng?: number;
    language?: string;
}

async function searchPlaces(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.GOOGLE_MAPS_SERVER_KEY) return json({ error: "GOOGLE_MAPS_SERVER_KEY is not set" }, 501);
    const body = (await readJson(request, MAX_BODY)) as PlaceSearchBody | null | undefined;
    if (body === undefined) return json({ error: "too large" }, 413);
    const query = body?.query?.trim() ?? "";
    if (query.length < 1 || query.length > 200) return json({ error: "bad query" }, 400);

    const explicitLang = body?.language?.trim() || undefined;
    const hasBias =
        typeof body?.lat === "number" &&
        typeof body?.lng === "number" &&
        Number.isFinite(body.lat) &&
        Number.isFinite(body.lng);
    const initialLang = explicitLang || (hasBias ? inferLocalLanguageFromCoords(body!.lat, body!.lng) : undefined) || "zh-TW";
    const biasKey = hasBias ? `${body!.lat!.toFixed(2)},${body!.lng!.toFixed(2)}` : "";
    const cacheKey = new Request(
        `https://cache.trip/place-search/v2?${encodeURIComponent(JSON.stringify([query.toLowerCase(), biasKey, explicitLang || "auto"]))}`,
    );
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    const queryPlacesText = async (lang: string) => {
        const payload: Record<string, unknown> = {
            textQuery: query,
            pageSize: 5,
            languageCode: lang,
        };
        if (hasBias) {
            payload.locationBias = {
                circle: {
                    center: { latitude: body!.lat, longitude: body!.lng },
                    radius: 50_000,
                },
            };
        }
        return fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY!,
                "X-Goog-FieldMask": PLACES_SEARCH_FIELD_MASK,
            },
            body: JSON.stringify(payload),
        });
    };

    const r = await queryPlacesText(initialLang);
    const data = (await r.json()) as { places?: RawGooglePlace[]; error?: { message: string } };
    if (!r.ok) return json({ error: data.error?.message ?? `places ${r.status}` }, 502);

    let rawPlaces = data.places ?? [];
    if (!explicitLang && rawPlaces.length > 0) {
        const first = rawPlaces[0];
        const localLang =
            localLanguageForRegion(first.postalAddress?.regionCode) ??
            inferLocalLanguageFromCoords(first.location?.latitude, first.location?.longitude);
        if (localLang && localLang.toLowerCase() !== initialLang.toLowerCase()) {
            try {
                const rLocal = await queryPlacesText(localLang);
                if (rLocal.ok) {
                    const localData = (await rLocal.json()) as { places?: RawGooglePlace[] };
                    if (localData.places?.length) rawPlaces = localData.places;
                }
            } catch {
                // 當地語言重查失敗時沿用首次結果
            }
        }
    }

    const places = rawPlaces.map(normalizeGooglePlace).filter((x): x is NonNullable<typeof x> => !!x);
    const res = Response.json({ places }, { headers: { "cache-control": "max-age=604800" } });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
}

interface PlaceResolveBody {
    placeId?: string;
    url?: string;
    language?: string;
}

async function resolvePlace(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.GOOGLE_MAPS_SERVER_KEY) return json({ error: "GOOGLE_MAPS_SERVER_KEY is not set" }, 501);
    const body = (await readJson(request, MAX_BODY)) as PlaceResolveBody | null | undefined;
    if (body === undefined) return json({ error: "too large" }, 413);
    const explicitLang = body?.language?.trim() || undefined;
    const languageCode = explicitLang || "zh-TW";
    let placeId = body?.placeId?.trim();
    let query: string | undefined;
    let lat: number | undefined;
    let lng: number | undefined;
    let normalizedUrlKey = "";

    if (!placeId) {
        if (!body?.url?.trim()) return json({ error: "need placeId or url" }, 400);
        const expanded = await expandGoogleMapsUrl(body.url);
        if (!expanded) return json({ error: "invalid Google Maps URL" }, 400);
        normalizedUrlKey = expanded.toString();
        const parsed = parseGoogleMapsUrl(expanded);
        placeId = parsed.placeId;
        query = parsed.query;
        lat = parsed.lat;
        lng = parsed.lng;
        if (!placeId && !query && lat === undefined) return json({ error: "unrecognized Google Maps URL" }, 400);
    }

    const cache = caches.default;
    const cacheId = placeId ? `id:${placeId}` : `url:${normalizedUrlKey}`;
    const cacheKey = new Request(`https://cache.trip/place-resolve/v2?${encodeURIComponent(cacheId)}&lang=${encodeURIComponent(explicitLang || "local")}`);
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    let rawPlace: RawGooglePlace | undefined;
    if (placeId) {
        const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=${encodeURIComponent(languageCode)}`, {
            method: "GET",
            headers: {
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                "X-Goog-FieldMask": PLACE_DETAIL_FIELD_MASK,
            },
        });
        const data = (await r.json()) as RawGooglePlace & { error?: { message: string } };
        if (r.status === 404) return json({ error: "place not found" }, 404);
        if (!r.ok) return json({ error: data.error?.message ?? `places ${r.status}` }, 502);
        rawPlace = data;
    } else {
        const textQuery = query || `${lat},${lng}`;
        const payload: Record<string, unknown> = {
            textQuery,
            pageSize: 1,
            languageCode,
        };
        if (lat !== undefined && lng !== undefined) {
            payload.locationBias = {
                circle: {
                    center: { latitude: lat, longitude: lng },
                    radius: 500,
                },
            };
        }
        const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                "X-Goog-FieldMask": PLACE_TEXT_DETAIL_FIELD_MASK,
            },
            body: JSON.stringify(payload),
        });
        const data = (await r.json()) as { places?: RawGooglePlace[]; error?: { message: string } };
        if (!r.ok) return json({ error: data.error?.message ?? `places ${r.status}` }, 502);
        rawPlace = data.places?.[0];
    }

    if (!explicitLang && rawPlace?.id) {
        const localLang =
            localLanguageForRegion(rawPlace.postalAddress?.regionCode) ??
            inferLocalLanguageFromCoords(rawPlace.location?.latitude, rawPlace.location?.longitude);
        if (localLang && localLang.toLowerCase() !== languageCode.toLowerCase()) {
            try {
                const rLocal = await fetch(
                    `https://places.googleapis.com/v1/places/${encodeURIComponent(rawPlace.id)}?languageCode=${encodeURIComponent(localLang)}`,
                    {
                        method: "GET",
                        headers: {
                            "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                            "X-Goog-FieldMask": PLACE_LOCAL_NAME_FIELD_MASK,
                        },
                    },
                );
                if (rLocal.ok) {
                    const localData = (await rLocal.json()) as {
                        displayName?: { text?: string; languageCode?: string };
                        formattedAddress?: string;
                    };
                    rawPlace = {
                        ...rawPlace,
                        ...(localData.displayName?.text?.trim() ? { displayName: localData.displayName } : {}),
                        ...(localData.formattedAddress?.trim() ? { formattedAddress: localData.formattedAddress } : {}),
                    };
                }
            } catch {
                // 當地語言補強失敗時沿用首次結果
            }
        }
    }

    const place = rawPlace ? normalizeGooglePlace(rawPlace) : undefined;
    if (!place) return json({ error: "place not found" }, 404);

    const res = Response.json({ place }, { headers: { "cache-control": "max-age=2592000" } });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
}

// ── 匯率 ──
// open.er-api.com：免費、不需要 key、每天更新，支援新台幣（歐洲央行的匯率沒有新台幣）

/** 把 ExchangeRate-API 的更新時間轉成標準 UTC ISO-8601 字串（避免直接存 RFC 2822 字串） */
export function normalizeRateUpdated(data: { time_last_update_unix?: number; time_last_update_utc?: string }): string | undefined {
    if (typeof data.time_last_update_unix === "number" && Number.isFinite(data.time_last_update_unix)) {
        return new Date(data.time_last_update_unix * 1000).toISOString();
    }
    if (typeof data.time_last_update_utc === "string" && data.time_last_update_utc.trim()) {
        const ms = Date.parse(data.time_last_update_utc);
        if (Number.isFinite(ms)) return new Date(ms).toISOString();
    }
    return undefined;
}

async function rates(base: string, ctx: ExecutionContext): Promise<Response> {
    if (!/^[A-Z]{3}$/.test(base)) return json({ error: "bad base" }, 400);
    const cacheKey = new Request(`https://cache.trip/rates/${base}`);
    const hit = await caches.default.match(cacheKey);
    if (hit) return hit;
    const r = await fetch(`https://open.er-api.com/v6/latest/${base}`);
    const data = (await r.json()) as {
        result: string;
        rates: Record<string, number>;
        time_last_update_unix?: number;
        time_last_update_utc?: string;
    };
    if (data.result !== "success") return json({ error: "rates unavailable" }, 502);
    // 換成「1 單位外幣 = 多少 base」
    const out: Record<string, number> = {};
    for (const [c, v] of Object.entries(data.rates)) if (v > 0 && c !== base) out[c] = 1 / v;
    const res = Response.json(
        { base, rates: out, updated: normalizeRateUpdated(data), source: "https://www.exchangerate-api.com" },
        { headers: { "cache-control": "max-age=43200" } },
    );
    ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
    return res;
}
