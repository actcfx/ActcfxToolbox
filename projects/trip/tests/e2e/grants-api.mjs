// AI 讀取授權的測試：建立 → 用授權讀取 → 其他功能都拒絕授權 → 可編輯和唯讀的 key 看到的範圍 → 撤銷後馬上失效
// 用法：先開 npx wrangler dev（在 repo 根目錄），再執行 node projects/trip/tests/e2e/grants-api.mjs [http://127.0.0.1:3999]
import { spawnSync } from "node:child_process";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";

const base = process.argv[2] ?? "http://127.0.0.1:3999";
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};

const newTrip = async () => {
    const t = await (await fetch(`${base}/trip/api/trips`, { method: "POST" })).json();
    return { id: t.id, edit: t.edit.split(".")[1], view: t.view.split(".")[1] };
};
const trip = await newTrip();
const room = `${base}/trip/api/room/${trip.id}`;
const as = (key, path = "/grants", init = {}) => fetch(room + path, { ...init, headers: { "x-trip-key": key } });
const create = async (key, client = "Claude", host = "claude.ai") => {
    const r = await as(key, "/grants", { method: "POST", body: JSON.stringify({ client, host }) });
    return { status: r.status, ...(await r.json()) };
};
const list = async (key) => (await as(key)).json();
const read = (secret, path = "/state", init = {}) => fetch(room + path, { ...init, headers: { "x-trip-grant": secret } });
/** 用 WebSocket 升級的請求，回傳 HTTP 狀態碼。連線成功時 curl 會等到逾時，所以不看它的結束代碼 */
const upgrade = (query, ...headers) =>
    spawnSync("curl", ["-s", "-m", "2", "-o", "/dev/null", "-w", "%{http_code}", "-H", "Connection: Upgrade", "-H", "Upgrade: websocket", "-H", "Sec-WebSocket-Version: 13",
        "-H", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", ...headers.flatMap((h) => ["-H", h]), room + query]).stdout.toString();

const doc = new Y.Doc();
const provider = new YProvider(new URL(base).host, trip.id, doc, { prefix: `/trip/api/room/${trip.id}`, params: { k: trip.edit }, protocol: "ws", disableBc: true });
await new Promise((r) => (provider.synced ? r() : provider.once("synced", r)));
const items = new Y.Array();
doc.getMap("trip").set("trip", new Y.Map(Object.entries({ title: "授權測試", start: "2027-03-01", end: "2027-03-01", timezone: "Asia/Tokyo", currency: "JPY" })));
doc.getMap("trip").set("days", Y.Array.from([new Y.Map([["date", "2027-03-01"], ["items", items]])]));
// 加入一個項目再刪除，並留下變更紀錄
items.push([new Y.Map(Object.entries({ id: "i1", title: "刪除的秘密行程" })), new Y.Map(Object.entries({ id: "i2", title: "留下的行程" }))]);
items.delete(0, 1);
doc.getArray("log").push([{ at: "2027-03-01T00:00:00Z", who: "紀錄的成員", summary: "刪除「刪除的秘密行程」" }]);
await new Promise((r) => setTimeout(r, 500));

// 建立和讀取
const e = await create(trip.edit);
const v = await create(trip.view, "ChatGPT", "chatgpt.com");
check(e.status === 201 && v.status === 201 && e.secret !== v.secret, "可編輯和唯讀的 key 都可以建立授權");
check(/^[0-9a-f]{64}$/.test(e.secret), "密鑰有 256 bits");
for (const g of [e, v]) {
    const r = await read(g.secret);
    const bytes = Buffer.from(await r.arrayBuffer());
    const copy = new Y.Doc();
    if (r.ok) Y.applyUpdate(copy, bytes);
    const seen = copy.getMap("trip").toJSON();
    check(r.ok && seen.trip?.title === "授權測試" && seen.days[0].items.map((i) => i.title).join() === "留下的行程", "授權可以讀取行程");
    check(!["刪除的秘密行程", "紀錄的成員", "log"].some((t) => bytes.includes(t)), "授權拿到的內容沒有變更紀錄和已刪除的項目");
}
const viewState = Buffer.from(await (await as(trip.view, "/state")).arrayBuffer());
check(!["刪除的秘密行程", "紀錄的成員", "log"].some((t) => viewState.includes(t)), "唯讀 key 拿到的內容沒有變更紀錄和已刪除的項目");
const full = Buffer.from(await (await as(trip.edit, "/state")).arrayBuffer());
check(full.includes("紀錄的成員") && full.includes("刪除的秘密行程"), "可編輯的 key 仍然可以讀取變更紀錄（對照）");

check((await (await read(e.secret, "/info")).json()).title === "授權測試", "授權可以讀取名稱和日期");

// 授權不能做其他事
for (const path of ["/auth", "/snapshots", "/snapshots/1", "/ics", "/yaml", "/grants"]) {
    const codes = [(await read(e.secret, path)).status, (await as(e.secret, path)).status, (await fetch(`${room}${path}?k=${e.secret}`)).status];
    check(codes.every((c) => c === 403), `授權不能用在 ${path}（${codes}）`);
}
check((await as(e.secret, "/state")).status === 403 && (await fetch(`${room}/state?k=${e.secret}`)).status === 403, "授權不能當成 key，也不能放在網址裡");
check((await read(e.secret, "/grants", { method: "POST", body: JSON.stringify({ client: "x", host: "a.com" }) })).status === 403, "授權不能建立授權");
check((await read(e.secret, `/grants/${v.id}`, { method: "DELETE" })).status === 403, "授權不能撤銷授權");
check(upgrade(`?k=${trip.edit}`) === "101", "可編輯的 key 可以用 WebSocket（對照）");
const ws = [upgrade(`?k=${e.secret}`), upgrade("", `x-trip-grant: ${e.secret}`), upgrade("/state", `x-trip-grant: ${e.secret}`), upgrade("", `x-trip-key: ${e.secret}`)];
check(ws.every((c) => c === "403"), `授權不能用 WebSocket，所以不能修改（${ws}）`);
const search = await fetch(`${base}/trip/api/place/search`, { method: "POST", headers: { "x-trip-key": `${trip.id}.${e.secret}` }, body: "{}" });
check(search.status === 403, "授權不能搜尋地點");
const stranger = await newTrip();
const elsewhere = await fetch(`${base}/trip/api/room/${stranger.id}/state`, { headers: { "x-trip-grant": e.secret } });
check(elsewhere.status === 403, "授權不能讀取其他行程");

// 清單
const [all, mine] = [await list(trip.edit), await list(trip.view)];
check(all.length === 2 && all[0].id === v.id, "可編輯的 key 看得到全部的授權，新的在前");
check(mine.length === 1 && mine[0].id === v.id && mine[0].client === "ChatGPT" && mine[0].host === "chatgpt.com", "唯讀的 key 只看得到用唯讀的 key 建立的授權");
check(Object.keys(all[0]).sort().join() === "client,created,host,id,role,used" && ![e, v].some((g) => JSON.stringify(all).includes(g.secret)), "清單沒有密鑰和 hash");
check(all.every((g) => g.used >= g.created), "有記錄使用的時間");

// key 和輸入的檢查
check((await fetch(`${room}/grants?k=${trip.edit}`)).status === 403, "管理授權時不接受網址裡的 key");
check((await as("wrongwrongwrongwrong")).status === 403 && (await create("wrongwrongwrongwrong")).status === 403, "錯誤的 key 不能管理授權");
check((await as(trip.edit, "/grants", { method: "POST", body: "x".repeat(1_000_000) })).status === 413, "內容太大時回傳 413");
check((await create(trip.edit, "\u3164")).status === 400, "看起來是空白的名稱不接受");
const claim = await fetch(`${base}/trip/api/room/zzzzzzzzzzzz/init`, { method: "POST", body: JSON.stringify({ edit: "a", view: "b" }) });
check(claim.status === 404, "不能從網路上占用行程的 id");
check((await create(trip.edit, "x".repeat(101))).status === 400 && (await create(trip.edit, "x", "https://a.com/")).status === 400, "名稱太長或網域格式錯誤時回傳 400");

// 撤銷
check((await as(trip.view, `/grants/${e.id}`, { method: "DELETE" })).status === 404, "唯讀的 key 不能撤銷可編輯的 key 建立的授權");
check((await read(e.secret)).status === 200, "沒有被撤銷的授權還可以使用");
check((await as(trip.edit, `/grants/${e.id}`, { method: "DELETE" })).status === 200 && (await read(e.secret)).status === 403, "撤銷後，下一個請求馬上失效");
check((await read(v.secret)).status === 200, "其他授權不受影響");
check((await as(trip.view, `/grants/${v.id}`, { method: "DELETE" })).status === 200 && (await read(v.secret)).status === 403, "唯讀的 key 可以撤銷用唯讀的 key 建立的授權");
check((await list(trip.edit)).length === 0, "撤銷後不會出現在清單上");

// 名額
const many = [];
for (let i = 0; i < 21; i++) many.push((await create(trip.view)).status);
check(many.slice(0, 20).every((s) => s === 201) && many[20] === 409, "唯讀的 key 最多建立 20 個授權");
check((await create(trip.edit)).status === 201, "唯讀的 key 用完名額時，可編輯的 key 還可以建立");

provider.destroy();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
