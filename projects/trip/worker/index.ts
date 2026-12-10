// /trip/api/* 的處理（由根目錄 worker/index.js 呼叫）。
//
//   POST /trip/api/trips                      建立行程，回傳可編輯和唯讀的 key（格式 <tripId>.<secret>）
//   GET  /trip/api/room/<id>?k=<secret>       WebSocket：Yjs 同步（轉給 TripRoom）
//   GET  /trip/api/room/<id>/snapshots?k=     快照清單；/snapshots/<n> 取得快照內容
//   GET  /trip/api/cal/<key>.ics              行事曆訂閱網址（唯讀 key 也可以）
//   GET  /trip/api/yaml/<key>                 目前的行程 YAML
//   POST /trip/api/route                      代理 Google Routes API（需要可編輯 key，header x-trip-key）
//   GET  /trip/api/rates?base=TWD             匯率（open.er-api.com，快取 12 小時）
import { getServerByName } from "partyserver";
import { sha256 } from "./room";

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
            const key = splitKey(request.headers.get("x-trip-key"));
            if (!key) return json({ error: "need key" }, 401);
            const auth = await forward(env, key[0], new Request(request.url), "/auth", key[1]);
            const role = auth.ok ? ((await auth.json()) as { role: string }).role : undefined;
            if (role !== "edit") return json({ error: "need edit key" }, 403);
            return computeRoute(request, env, ctx);
        }

        if (kind === "rates" && request.method === "GET") {
            return rates(url.searchParams.get("base") ?? "TWD", ctx);
        }

        if (kind === "config" && request.method === "GET") {
            return json({ routes: !!env.GOOGLE_MAPS_SERVER_KEY });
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
}

const GMODE = { walk: "WALK", transit: "TRANSIT", drive: "DRIVE", bicycle: "BICYCLE" } as const;

function waypoint(p: RouteBody["origin"]) {
    if (p.placeId) return { placeId: p.placeId };
    return { location: { latLng: { latitude: p.lat, longitude: p.lng } } };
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
    const body = (await request.json()) as RouteBody;
    if (!body?.origin || !body?.destination || !(body.mode in GMODE)) return json({ error: "bad request" }, 400);

    const departureTime = body.mode === "transit" ? nearDeparture(body.departure) : undefined;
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
    const cacheKey = new Request(`https://cache.trip/route?${encodeURIComponent(JSON.stringify([payload.origin, payload.destination, payload.travelMode, hourKey]))}`);
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
            "X-Goog-FieldMask": "routes.duration,routes.distanceMeters",
        },
        body: JSON.stringify(payload),
    });
    const data = (await r.json()) as { routes?: { duration?: string; distanceMeters?: number }[]; error?: { message: string } };
    if (!r.ok) return json({ error: data.error?.message ?? `routes ${r.status}` }, 502);
    const route = data.routes?.[0];
    if (!route?.duration) return json({ error: "no route" }, 404);
    const minutes = Math.max(1, Math.round(parseInt(route.duration, 10) / 60));
    const res = Response.json({ minutes, distance: route.distanceMeters }, { headers: { "cache-control": "max-age=604800" } });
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
