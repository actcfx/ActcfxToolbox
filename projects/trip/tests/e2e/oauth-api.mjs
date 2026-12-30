// MCP 的 OAuth 測試：401 → 說明文件 → 同意 → 授權碼 → token → 讀取兩個行程 → 更新 → 撤銷 → 只能修改選了「可以修改」的行程，以及各種應該拒絕的情況
// 用法：先開 npx wrangler dev（在 repo 根目錄，wrangler.toml 要有 OAUTH_KV），再執行 node projects/trip/tests/e2e/oauth-api.mjs [http://localhost:3999]
// 用 Claude Code 公開的說明文件當作應用程式，所以要能連上網路。沒有授權頁也可以測試：這個程式直接送出授權頁會送出的請求。
import { createHash, randomBytes } from "node:crypto";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";

const base = new URL(process.argv[2] ?? "http://localhost:3999").origin;
const CLIENT = "https://claude.ai/oauth/claude-code-client-metadata";
const REDIRECT = "http://localhost:53682/callback";
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};

// 每次授權用不同的 IP，不會碰到次數限制；最後再測試次數限制
let ip = 0;
const nextIp = () => `203.0.113.${++ip}`;

async function newTrip(title) {
    const t = await (await fetch(`${base}/trip/api/trips`, { method: "POST" })).json();
    const doc = new Y.Doc();
    const provider = new YProvider(new URL(base).host, t.id, doc, { prefix: `/trip/api/room/${t.id}`, params: { k: t.edit.split(".")[1] }, protocol: "ws", disableBc: true });
    await new Promise((r) => (provider.synced ? r() : provider.once("synced", r)));
    doc.getMap("trip").set("trip", new Y.Map(Object.entries({ title, start: "2027-03-01", end: "2027-03-01", timezone: "Asia/Tokyo", currency: "JPY" })));
    await new Promise((r) => setTimeout(r, 500));
    provider.destroy();
    return t;
}
const grants = async (trip) => (await fetch(`${base}/trip/api/room/${trip.id}/grants`, { headers: { "x-trip-key": trip.edit.split(".")[1] } })).json();
const revokeGrant = async (trip) => {
    const [g] = await grants(trip);
    return fetch(`${base}/trip/api/room/${trip.id}/grants/${g.id}`, { method: "DELETE", headers: { "x-trip-key": trip.edit.split(".")[1] } });
};

const mcp = (bearer, name = "list_trips", args = {}) =>
    fetch(`${base}/trip/api/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
const call = async (...args) => {
    const body = await (await mcp(...args)).text();
    const { result, error } = JSON.parse(/^data: (.+)$/m.exec(body)?.[1] ?? body);
    return { ok: !error && !result.isError, text: error?.message ?? result.content[0].text };
};
const callText = async (...args) => (await call(...args)).text;
/** 用 token 在景點池加入一個地點 */
const add = (bearer, trip, name) => call(bearer, "add_to_pool", { trip: trip.id, entries: [{ name }] });
/** 用可編輯的 key 讀取景點池的名稱，不經過 OAuth 和 MCP */
const poolNames = async (trip) => {
    const r = await fetch(`${base}/trip/api/room/${trip.id}/state`, { headers: { "x-trip-key": trip.edit.split(".")[1] } });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(await r.arrayBuffer()));
    return (doc.getMap("trip").toJSON().pool ?? []).map((p) => p.name).join();
};

// 說明文件
const denied = await mcp();
const metadataUrl = /resource_metadata="([^"]+)"/.exec(denied.headers.get("www-authenticate") ?? "")?.[1];
check(denied.status === 401 && !!metadataUrl, "沒有 token 時回傳 401 和說明文件的網址");
const resource = await (await fetch(metadataUrl)).json();
check(resource.resource === `${base}/trip/api/mcp` && resource.scopes_supported.join() === "trip:read,trip:write", "MCP 端點的說明文件正確");
const issuer = new URL(resource.authorization_servers[0]);
const server = await (await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`)).json();
check(server.issuer === issuer.href && server.code_challenge_methods_supported.join() === "S256" && server.client_id_metadata_document_supported === true, "授權伺服器的說明文件正確，支援 PKCE 和 CIMD");
check(!server.registration_endpoint, "不開放應用程式自行註冊");
check((await fetch(`${base}/.well-known/oauth-authorization-server`)).status === 404, "其他 /.well-known/ 網址不受影響");

// 授權的步驟
const verifier = randomBytes(32).toString("base64url");
const query = (change = {}) => {
    const all = {
        response_type: "code", client_id: CLIENT, redirect_uri: REDIRECT, state: "s1", scope: "trip:read offline_access", resource: resource.resource,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", ...change,
    };
    return new URLSearchParams(Object.entries(all).filter(([, v]) => v !== undefined));
};
async function begin(change, from = nextIp()) {
    const r = await fetch(`${server.authorization_endpoint}?${query(change)}`, { headers: { accept: "application/json", "cf-connecting-ip": from } });
    return { status: r.status, cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), ...(await r.json()) };
}
async function decide({ cookie, handle }, body, headers = {}) {
    const r = await fetch(server.authorization_endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base, cookie, "cf-connecting-ip": nextIp(), ...headers },
        body: JSON.stringify({ handle, ...body }),
    });
    return { status: r.status, cookie: r.headers.getSetCookie().filter((c) => !c.includes("Max-Age=0")).map((c) => c.split(";")[0]).join("; "), ...(await r.json()) };
}
async function token(params) {
    const r = await fetch(server.token_endpoint, { method: "POST", body: new URLSearchParams({ client_id: CLIENT, ...params }) });
    const text = await r.text();
    return { status: r.status, ...(text ? JSON.parse(text) : {}) };
}
const exchange = (code, change = {}) => token({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, code_verifier: verifier, resource: resource.resource, ...change });
const refresh = (refresh_token) => token({ grant_type: "refresh_token", refresh_token });
const codeFor = async (...trips) => new URL((await decide(await begin(), { approve: true, keys: trips.map((t) => t.edit) })).redirect).searchParams.get("code");

const [osaka, seoul] = [await newTrip("大阪"), await newTrip("首爾")];
const page = await fetch(`${server.authorization_endpoint}?${query()}`, { redirect: "manual", headers: { accept: "text/html" } });
check(page.status === 302 && page.headers.get("location").startsWith("/trip/connect/?"), "瀏覽器會轉到授權頁");

// 應該拒絕的授權請求
for (const [name, change] of [["其他網站的 redirect URI", { redirect_uri: "https://evil.example.com/callback" }], ["路徑不同的本機 redirect URI", { redirect_uri: "http://localhost:53682/other" }]]) {
    const r = await begin(change);
    check(r.status === 400 && !r.redirect && !r.handle, `拒絕${name}，也不會轉過去`);
}
for (const [name, change] of [["沒有 PKCE", { code_challenge: undefined, code_challenge_method: undefined }], ["PKCE 用 plain", { code_challenge_method: "plain" }], ["其他服務的 resource", { resource: "https://other.example.com/mcp" }]]) {
    const r = await begin(change);
    check(r.status === 400 && !r.handle, `拒絕${name}（${r.error}）`);
}

// 同意
const consent = await begin();
check(consent.client.name === "Claude Code" && consent.client.domain === "claude.ai" && consent.redirect.host === "localhost" && consent.redirect.local, "授權頁取得應用程式的名稱、網域和接收的網域");
const both = { approve: true, keys: [osaka.edit, seoul.view] };
check((await decide(consent, both, { origin: "https://evil.example.com" })).status === 403, "其他網站不能代替使用者同意");
check((await decide({ ...consent, cookie: "" }, both)).status === 400, "其他瀏覽器不能使用這個 handle");
const wrong = [];
for (const id of ["zzzzzzzzzzzz", seoul.id]) {
    const r = await decide(await begin(), { approve: true, keys: [osaka.edit, `${id}.${"x".repeat(20)}`] });
    wrong.push(JSON.stringify([r.status, r.error, r.trips.map((t) => t === id)]));
}
check(wrong[0] === wrong[1] && wrong[0].includes("invalid_trip"), "不存在的行程和錯誤的 key，結果相同");
check((await grants(osaka)).length === 0, "有一個行程不能授權時，其他行程的授權也會取消");
const approved = await decide(consent, both);
const back = new URL(approved.redirect);
check(back.origin === "http://localhost:53682" && back.searchParams.get("state") === "s1" && back.searchParams.get("iss") === server.issuer, "同意後帶著授權碼回到應用程式");
check((await decide(consent, both)).status === 400, "handle 只能用一次");
const no = new URL((await decide(await begin(), { approve: false })).redirect);
check(no.searchParams.get("error") === "access_denied" && !no.searchParams.has("code"), "拒絕時通知應用程式");
const [row] = await grants(seoul);
check(row.client === "Claude Code" && row.host === "claude.ai" && row.role === "view", "行程的授權清單有應用程式的名稱和網域");

// 換 token
const code = back.searchParams.get("code");
check((await exchange(code, { code_verifier: "w".repeat(43) })).error === "invalid_grant", "PKCE 的 verifier 錯誤時不能換 token");
check((await exchange(code, { redirect_uri: "http://localhost:1/callback" })).error === "invalid_grant", "redirect URI 和授權時不同時不能換 token");
check((await exchange(code, { resource: `${base}/other` })).status === 400, "resource 錯誤時不能換 token");
const first = await exchange(code);
check(first.status === 200 && first.expires_in === 3600 && !!first.refresh_token && first.scope === "trip:read offline_access", "授權碼可以換 token");
const list = await callText(first.access_token);
check(list.includes("大阪") && list.includes("首爾"), "一個 token 可以讀取全部選擇的行程");
check((await callText(first.access_token, "get_trip", { trip: seoul.id })).includes("首爾"), "可以用 trip 指定行程");
const other = new URL(base);
other.hostname = other.hostname === "localhost" ? "127.0.0.1" : "localhost";
check((await fetch(`${other.origin}/trip/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${first.access_token}` } })).status === 401, "其他網域不接受這個 token");
check((await mcp(`${first.access_token}x`)).status === 401, "錯誤的 token 回傳 401");

// 更新和撤銷
const second = await refresh(first.refresh_token);
check(second.status === 200 && second.refresh_token !== first.refresh_token, "可以更新 token，更新 token 會輪替");
const third = await refresh(second.refresh_token);
check((await refresh(first.refresh_token)).error === "invalid_grant", "舊的更新 token 失效");
await revokeGrant(osaka);
const left = await callText(third.access_token);
check(!left.includes("大阪") && left.includes("首爾"), "在一個行程撤銷後馬上讀不到，其他行程不受影響");
const fourth = await refresh(third.refresh_token);
check(fourth.status === 200 && !(await callText(fourth.access_token)).includes("note"), "更新 token 後不再包括已經撤銷的行程");
await revokeGrant(seoul);
check((await refresh(fourth.refresh_token)).error === "invalid_grant" && (await mcp(fourth.access_token)).status === 401, "全部的行程都撤銷後，要重新授權");

const replay = await codeFor(osaka);
const stolen = await exchange(replay);
check((await exchange(replay)).error === "invalid_grant" && (await mcp(stolen.access_token)).status === 401, "授權碼用第二次時，已經發出的 token 也失效");
const own = await exchange(await codeFor(osaka));
await token({ token: own.refresh_token, token_type_hint: "refresh_token" });
check((await mcp(own.access_token)).status === 401 && (await refresh(own.refresh_token)).error === "invalid_grant", "應用程式可以撤銷自己的 token");

// 修改的權限
const [kyoto, busan] = [await newTrip("京都"), await newTrip("釜山")];
const readOnly = await begin({ scope: "trip:read offline_access" });
check(!readOnly.scope.includes("trip:write"), "應用程式只要求讀取時，授權頁不提供修改");
check((await decide(readOnly, { approve: true, trips: [{ key: kyoto.edit, perm: "write" }] })).status === 400 && (await grants(kyoto)).length === 0, "應用程式只要求讀取時，不能授權修改");
const reader = await exchange(new URL((await decide(await begin({ scope: "trip:read offline_access" }), { approve: true, keys: [kyoto.edit] })).redirect).searchParams.get("code"));
check(reader.scope === "trip:read offline_access" && !(await add(reader.access_token, kyoto, "只能讀取")).ok, "只要求讀取的應用程式拿不到修改的權限");

const all = await begin({ scope: "trip:read trip:write offline_access" });
const viewKey = await decide(all, { approve: true, trips: [{ key: kyoto.edit, perm: "write" }, { key: busan.view, perm: "write" }] });
check(viewKey.status === 403 && viewKey.error === "write_requires_edit" && viewKey.trips.join() === busan.id, "唯讀的 key 不能授權修改，並指出是哪一個行程");
check((await grants(kyoto)).every((g) => g.perm === "read") && (await grants(busan)).length === 0, "失敗時不會留下修改的授權");
const mixed = await decide(viewKey, { approve: true, trips: [{ key: kyoto.edit, perm: "write" }, { key: busan.edit, perm: "read" }] });
const writer = await exchange(new URL(mixed.redirect).searchParams.get("code"));
check(writer.scope === "trip:read trip:write offline_access", "修改後可以直接再送出，token 有修改的權限");
const allowed = await add(writer.access_token, kyoto, "第一次");
check(allowed.ok && (await poolNames(kyoto)) === "第一次", `選了「可以修改」的行程可以寫入${allowed.ok ? "" : `（${allowed.text}）`}`);
const blocked = await add(writer.access_token, busan, "不該寫入");
check(!blocked.ok && blocked.text.includes("只開放讀取"), "只選讀取的行程不能寫入，並說明原因");
const renewed = await refresh(writer.refresh_token);
check(renewed.scope === writer.scope && (await add(renewed.access_token, kyoto, "第二次")).ok && (await poolNames(kyoto)) === "第一次,第二次", "更新 token 後還可以修改");
check(!(await add(renewed.access_token, busan, "不該寫入")).ok && (await poolNames(busan)) === "", "更新 token 後，只選讀取的行程還是不能寫入");
const writeGrant = (await grants(kyoto)).find((g) => g.perm === "write");
await fetch(`${base}/trip/api/room/${kyoto.id}/grants/${writeGrant.id}`, { method: "DELETE", headers: { "x-trip-key": kyoto.edit.split(".")[1] } });
check(!(await add(renewed.access_token, kyoto, "撤銷之後")).ok && (await poolNames(kyoto)) === "第一次,第二次", "撤銷後馬上不能修改");

// 取得和使用唯讀 key
const askViewKey = (headers) => fetch(`${base}/trip/api/room/${busan.id}/view-key`, { method: "POST", headers });
const busanToken = (await exchange(new URL((await decide(await begin({ scope: "trip:read trip:write offline_access" }), { approve: true, trips: [{ key: busan.edit, perm: "write" }] })).redirect).searchParams.get("code"))).access_token;
check((await add(busanToken, busan, "對照")).ok, "這個 token 可以修改行程（對照）");
const refused = [await askViewKey({ authorization: `Bearer ${busanToken}` }), await askViewKey({ "x-trip-key": busanToken }), await askViewKey({ "x-trip-grant": busanToken })].map((r) => r.status);
check(refused.every((c) => c === 403), `可以修改的 token 也不能取得唯讀 key（${refused}）`);
const { view: shared } = await (await askViewKey({ "x-trip-key": busan.edit.split(".")[1] })).json();
const viewWrite = await decide(await begin({ scope: "trip:read trip:write offline_access" }), { approve: true, trips: [{ key: shared, perm: "write" }] });
check(viewWrite.status === 403 && viewWrite.error === "write_requires_edit", "從可編輯的 key 取得的唯讀 key 不能授權修改");
const viewToken = (await exchange(new URL((await decide(viewWrite, { approve: true, trips: [{ key: shared, perm: "read" }] })).redirect).searchParams.get("code"))).access_token;
check((await callText(viewToken)).includes("釜山") && !(await add(viewToken, busan, "不該寫入")).ok, "從可編輯的 key 取得的唯讀 key 可以授權讀取");

// 次數限制
const same = nextIp();
const codes = [];
for (let i = 0; i < 14; i++) codes.push((await begin({ client_id: "x" }, same)).status);
check(codes[0] === 400 && codes.at(-1) === 429, `同一個 IP 的次數太多時回傳 429（${codes}）`);

console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
