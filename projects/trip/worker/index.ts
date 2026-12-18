// /trip/api/* 的處理（由根目錄 worker/index.js 呼叫）。
//
//   POST /trip/api/trips                      建立行程，回傳可編輯和唯讀的 key（格式 <tripId>.<secret>）
//   GET  /trip/api/room/<id>?k=<secret>       WebSocket：Yjs 同步（轉給 TripRoom）
//   GET  /trip/api/room/<id>/snapshots?k=     快照清單；/snapshots/<n> 取得快照內容
//   GET  /trip/api/cal/<key>.ics              行事曆訂閱網址（唯讀 key 也可以）
//   GET  /trip/api/yaml/<key>                 目前的行程 YAML
//   POST /trip/api/route                      代理 Google Routes API（需要可編輯 key，header x-trip-key）
//   GET  /trip/api/rates?base=TWD             匯率（open.er-api.com，快取 12 小時）
//   GET  /trip/api/config                     伺服器功能旗標（routes、places）
//   POST /trip/api/place/search               搜尋 Google Places 名稱（需要可編輯 key）
//   POST /trip/api/place/resolve              解析 Google Maps 網址或 placeId（需要可編輯 key）
import { getServerByName } from "partyserver";
import { sha256 } from "./room";
import {
    expandGoogleMapsUrl,
    normalizeGooglePlace,
    parseGoogleMapsUrl,
    parseRoutesSteps,
    PLACE_DETAIL_FIELD_MASK,
    PLACE_TEXT_DETAIL_FIELD_MASK,
    PLACES_SEARCH_FIELD_MASK,
    TRANSIT_ROUTE_FIELD_MASK,
    type RawGooglePlace,
    type RawRouteStep,
} from "./maps";

export { TripRoom } from "./room";

const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "cache-control": "no-store" } });

const ID_RE = /^[a-z0-9]{10,32}$/;

function randomToken(bytes: number): string {
    const a = new Uint8Array(bytes);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
}

/** "<tripId>.<secret>" → [tripId, secret] */
function splitKey(key: string | null | undefined): [string, string] | undefined {
    if (!key) return undefined;
    const i = key.indexOf(".");
    if (i < 0) return undefined;
    const id = key.slice(0, i);
    const secret = key.slice(i + 1);
    return ID_RE.test(id) && secret.length >= 16 ? [id, secret] : undefined;
}

async function room(env: Env, id: string) {
    return getServerByName(env.TripRoom, id);
}

/** 轉給 DO：把網址改成 DO 內部的路徑，保留查詢字串和 header */
async function forward(env: Env, id: string, request: Request, path: string, secret?: string) {
    const url = new URL(request.url);
    url.pathname = path;
    if (secret) url.searchParams.set("k", secret);
    const stub = await room(env, id);
    return stub.fetch(new Request(url, request));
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

    try {
        if (kind === "trips" && request.method === "POST") {
            const id = randomToken(12);
            const edit = randomToken(20);
            const view = randomToken(20);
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
            // WebSocket 升級轉給 DO（partyserver 處理）；先檢查 key，錯誤就在升級前拒絕
            if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
                const auth = await forward(env, id, new Request(request.url), "/auth");
                if (!auth.ok) return json({ error: "invalid key" }, 403);
                return forward(env, id, request, `/room/${id}`);
            }
            return forward(env, id, request, rest === "/" ? "/auth" : rest);
        }

        if (kind === "cal") {
            const key = splitKey((parts[1] ?? "").replace(/\.ics$/, ""));
            if (!key) return json({ error: "bad key" }, 400);
            return forward(env, key[0], request, "/ics", key[1]);
        }

        if (kind === "yaml") {
            const key = splitKey(parts[1]);
            if (!key) return json({ error: "bad key" }, 400);
            return forward(env, key[0], request, "/yaml", key[1]);
        }

        if (kind === "route" && request.method === "POST") {
            const denied = await requireEditKey(request, env);
            if (denied) return denied;
            return computeRoute(request, env, ctx);
        }

        if (kind === "place" && parts[1] === "search" && request.method === "POST") {
            const denied = await requireEditKey(request, env);
            if (denied) return denied;
            return searchPlaces(request, env, ctx);
        }

        if (kind === "place" && parts[1] === "resolve" && request.method === "POST") {
            const denied = await requireEditKey(request, env);
            if (denied) return denied;
            return resolvePlace(request, env, ctx);
        }

        if (kind === "rates" && request.method === "GET") {
            return rates(url.searchParams.get("base") ?? "TWD", ctx);
        }

        if (kind === "config" && request.method === "GET") {
            return json({ routes: !!env.GOOGLE_MAPS_SERVER_KEY, places: !!env.GOOGLE_MAPS_SERVER_KEY });
        }
    } catch (err) {
        console.error(err);
        return json({ error: String(err) }, 500);
    }
    return json({ error: "not found" }, 404);
}

// ── Google Routes API ──
// https://developers.google.com/maps/documentation/routes/compute_route_directions

interface RouteBody {
    origin: { lat?: number; lng?: number; placeId?: string };
    destination: { lat?: number; lng?: number; placeId?: string };
    mode: "walk" | "transit" | "drive" | "bicycle";
    /** 預定出發時間（epoch 毫秒）；大眾運輸會用來查班次 */
    departure?: number;
    timezone?: string;
}

const GMODE = { walk: "WALK", transit: "TRANSIT", drive: "DRIVE", bicycle: "BICYCLE" } as const;

function waypoint(p: RouteBody["origin"]) {
    if (p.placeId) return { placeId: p.placeId };
    return { location: { latLng: { latitude: p.lat, longitude: p.lng } } };
}

function validWaypoint(p?: RouteBody["origin"]): boolean {
    if (!p) return false;
    if (p.placeId?.trim()) return true;
    return typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng);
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

async function computeRoute(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.GOOGLE_MAPS_SERVER_KEY) return json({ error: "GOOGLE_MAPS_SERVER_KEY is not set" }, 501);
    const body = (await request.json().catch(() => null)) as RouteBody | null;
    if (!body || !validWaypoint(body.origin) || !validWaypoint(body.destination) || !(body.mode in GMODE)) {
        return json({ error: "bad request" }, 400);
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
        `https://cache.trip/route/v2?${encodeURIComponent(JSON.stringify([payload.origin, payload.destination, payload.travelMode, hourKey, body.mode === "transit" ? timezone : ""]))}`,
    );
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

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
    if (!route?.duration) return json({ error: "no route" }, 404);
    const minutes = Math.max(1, Math.round(parseInt(route.duration, 10) / 60));
    const parsedTransit = body.mode === "transit" ? parseRoutesSteps(route.legs?.[0]?.steps, timezone) : undefined;
    const result = {
        minutes,
        ...(route.distanceMeters !== undefined ? { distance: route.distanceMeters } : {}),
        ...(parsedTransit?.depart ? { depart: parsedTransit.depart } : {}),
        ...(parsedTransit?.arrive ? { arrive: parsedTransit.arrive } : {}),
        ...(parsedTransit?.steps.length ? { steps: parsedTransit.steps } : {}),
    };
    const res = Response.json(result, { headers: { "cache-control": "max-age=604800" } });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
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
    const body = (await request.json().catch(() => null)) as PlaceSearchBody | null;
    const query = body?.query?.trim() ?? "";
    if (query.length < 1 || query.length > 200) return json({ error: "bad query" }, 400);

    const languageCode = body?.language || "zh-TW";
    const hasBias =
        typeof body?.lat === "number" &&
        typeof body?.lng === "number" &&
        Number.isFinite(body.lat) &&
        Number.isFinite(body.lng);
    const biasKey = hasBias ? `${body!.lat!.toFixed(2)},${body!.lng!.toFixed(2)}` : "";
    const cacheKey = new Request(
        `https://cache.trip/place-search/v1?${encodeURIComponent(JSON.stringify([query.toLowerCase(), biasKey, languageCode]))}`,
    );
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    const payload: Record<string, unknown> = {
        textQuery: query,
        pageSize: 5,
        languageCode,
    };
    if (hasBias) {
        payload.locationBias = {
            circle: {
                center: { latitude: body!.lat, longitude: body!.lng },
                radius: 50_000,
            },
        };
    }

    const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
            "X-Goog-FieldMask": PLACES_SEARCH_FIELD_MASK,
        },
        body: JSON.stringify(payload),
    });
    const data = (await r.json()) as { places?: RawGooglePlace[]; error?: { message: string } };
    if (!r.ok) return json({ error: data.error?.message ?? `places ${r.status}` }, 502);

    const places = (data.places ?? []).map(normalizeGooglePlace).filter((x): x is NonNullable<typeof x> => !!x);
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
    const body = (await request.json().catch(() => null)) as PlaceResolveBody | null;
    const languageCode = body?.language || "zh-TW";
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
    const cacheKey = new Request(`https://cache.trip/place-resolve/v1?${encodeURIComponent(cacheId)}&lang=${encodeURIComponent(languageCode)}`);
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

    const place = rawPlace ? normalizeGooglePlace(rawPlace) : undefined;
    if (!place) return json({ error: "place not found" }, 404);

    const res = Response.json({ place }, { headers: { "cache-control": "max-age=2592000" } });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
}

// ── 匯率 ──
// open.er-api.com：免費、不需要 key、每天更新，支援新台幣（歐洲央行的匯率沒有新台幣）

async function rates(base: string, ctx: ExecutionContext): Promise<Response> {
    if (!/^[A-Z]{3}$/.test(base)) return json({ error: "bad base" }, 400);
    const cacheKey = new Request(`https://cache.trip/rates/${base}`);
    const hit = await caches.default.match(cacheKey);
    if (hit) return hit;
    const r = await fetch(`https://open.er-api.com/v6/latest/${base}`);
    const data = (await r.json()) as { result: string; rates: Record<string, number>; time_last_update_utc: string };
    if (data.result !== "success") return json({ error: "rates unavailable" }, 502);
    // 換成「1 單位外幣 = 多少 base」
    const out: Record<string, number> = {};
    for (const [c, v] of Object.entries(data.rates)) if (v > 0 && c !== base) out[c] = 1 / v;
    const res = Response.json(
        { base, rates: out, updated: data.time_last_update_utc, source: "https://www.exchangerate-api.com" },
        { headers: { "cache-control": "max-age=43200" } },
    );
    ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
    return res;
}
