// MCP 測試：建立行程 → 寫入資料 → 用可編輯和唯讀的 key 讀取 → 其他人修改後馬上讀得到 → 錯誤的 key 被拒絕
// 用法：先開 npx wrangler dev（在 repo 根目錄），再執行 node projects/trip/tests/e2e/mcp-api.mjs [http://127.0.0.1:3999]
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";

const base = process.argv[2] ?? "http://127.0.0.1:3999";
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};

const created = await (await fetch(`${base}/trip/api/trips`, { method: "POST" })).json();
const [id, secret] = created.edit.split(".");

const send = (key, method, params = {}) =>
    fetch(`${base}/trip/api/mcp`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
const rpc = async (key, method, params) => {
    const r = await send(key, method, params);
    const body = await r.text();
    return JSON.parse(r.headers.get("content-type")?.includes("event-stream") ? /^data: (.+)$/m.exec(body)[1] : body).result;
};
const callText = async (key, name, args = {}) => (await rpc(key, "tools/call", { name, arguments: args })).content[0].text;

const doc = new Y.Doc();
const provider = new YProvider(new URL(base).host, id, doc, { prefix: `/trip/api/room/${id}`, params: { k: secret }, protocol: "ws", disableBc: true });
await new Promise((r) => (provider.synced ? r() : provider.once("synced", r)));
const item = (o) => new Y.Map(Object.entries(o));
const items = new Y.Array();
items.push([item({ id: "i1", title: "早餐", start: "09:00", duration: 30 }), item({ id: "i2", title: "散步", duration: 60 })]);
doc.transact(() => {
    const trip = doc.getMap("trip");
    trip.set("schemaVersion", 2);
    trip.set("trip", new Y.Map(Object.entries({ title: "MCP 測試", start: "2027-03-01", end: "2027-03-01", timezone: "Asia/Tokyo", currency: "JPY" })));
    trip.set("settlement", new Y.Map([["currency", "TWD"]]));
    trip.set("days", Y.Array.from([new Y.Map([["date", "2027-03-01"], ["items", items]])]));
});
await new Promise((r) => setTimeout(r, 500));

const init = await rpc(created.edit, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
check(init?.serverInfo?.title === "旅攜歸", "可以連線");
check((await rpc(created.edit, "tools/list")).tools.length === 4, "有 4 個工具");
const trips = await callText(created.view, "list_trips");
check(trips.includes(id) && trips.includes("MCP 測試") && trips.includes("2027-03-01"), "可以列出行程的 id、名稱和日期");
check((await callText(created.edit, "get_trip")).includes("MCP 測試"), "可編輯的 key 可以讀行程");
check((await callText(created.edit, "get_trip", { trip: id })).includes("MCP 測試"), "可以用 trip 指定行程");
const other = await (await fetch(`${base}/trip/api/trips`, { method: "POST" })).json();
const [real, fake] = await Promise.all([other.id, "zzzzzzzzzzzz"].map(async (trip) => (await callText(created.edit, "get_trip", { trip })).replace(trip, "")));
check(real.includes("找不到這個行程") && real === fake, "沒有授權的行程和不存在的行程，錯誤訊息相同");
const day = await callText(created.view, "get_day", { day: "2027-03-01" });
check(day.includes("早餐") && /time: "?09:30"?/.test(day), "唯讀的 key 可以讀一天，時間有推算");

items.get(0).set("title", "早午餐");
await new Promise((r) => setTimeout(r, 500));
check((await callText(created.view, "get_day", { day: "1" })).includes("早午餐"), "其他人修改後馬上讀得到");

check((await send("", "tools/list")).status === 401, "沒有 key 回傳 401");
check((await send(`${id}.wrongwrongwrongwrong`, "tools/list")).status === 401, "錯誤的 key 回傳 401");

provider.destroy();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
