// 唯讀 key 的測試：可編輯的 key 每次取得同一個唯讀 key → 這個 key 可以讀取，但是不能修改、不能讀快照、不能取得 key → 其他憑證都被拒絕 → 建立行程時的唯讀 key 仍然有效
// 用法：先開 npx wrangler dev（在 repo 根目錄），再執行 node projects/trip/tests/e2e/view-key-api.mjs [http://127.0.0.1:3999] [可編輯的 key] [唯讀的 key]
// 加上兩個 key 時，測試已經有的行程（例如唯讀 key 是隨機產生的舊行程），不建立新的
import { spawnSync } from "node:child_process";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";

const [base = "http://127.0.0.1:3999", oldEdit, oldView] = process.argv.slice(2);
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const newTrip = async () => (await fetch(`${base}/trip/api/trips`, { method: "POST" })).json();
const trip = oldEdit ? { id: oldEdit.split(".")[0], edit: oldEdit, view: oldView } : await newTrip();
const [edit, view] = [trip.edit, trip.view].map((k) => k.split(".")[1]);
const room = `${base}/trip/api/room/${trip.id}`;
const as = (key, path, init = {}) => fetch(room + path, { ...init, headers: { "x-trip-key": key } });
const ask = (headers, url = `${room}/view-key`) => fetch(url, { method: "POST", headers });
const mutate = async (headers, name) =>
    (await fetch(`${room}/mutate`, { method: "POST", headers, body: JSON.stringify({ command: { kind: "add_to_pool", entries: [{ name }] } }) })).status;
/** 用 WebSocket 升級的請求，回傳 HTTP 狀態碼。連線成功時 curl 會等到逾時，所以不看它的結束代碼 */
const upgrade = (query) =>
    spawnSync("curl", ["-s", "-m", "2", "-o", "/dev/null", "-w", "%{http_code}", "-H", "Connection: Upgrade", "-H", "Upgrade: websocket", "-H", "Sec-WebSocket-Version: 13",
        "-H", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", room + query]).stdout.toString();
/** 直接用 key 呼叫 MCP（只有本機可以） */
const mcp = async (key, method, params = {}) => {
    const r = await fetch(`${base}/trip/api/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${trip.id}.${key}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = await r.text();
    return JSON.parse(/^data: (.+)$/m.exec(body)?.[1] ?? body).result;
};

const doc = new Y.Doc();
const provider = new YProvider(new URL(base).host, trip.id, doc, { prefix: `/trip/api/room/${trip.id}`, params: { k: edit }, protocol: "ws", disableBc: true });
await new Promise((r) => (provider.synced ? r() : provider.once("synced", r)));
const items = new Y.Array();
doc.getMap("trip").set("trip", new Y.Map(Object.entries({ title: "唯讀測試", start: "2027-03-01", end: "2027-03-01", timezone: "Asia/Tokyo", currency: "JPY" })));
doc.getMap("trip").set("days", Y.Array.from([new Y.Map([["date", "2027-03-01"], ["items", items]])]));
items.push([new Y.Map(Object.entries({ id: "i1", title: "刪除的秘密行程" })), new Y.Map(Object.entries({ id: "i2", title: "留下的行程", start: "10:00" }))]);
items.delete(0, 1);
doc.getArray("log").push([{ at: "2027-03-01T00:00:00Z", who: "紀錄的成員", summary: "刪除「刪除的秘密行程」" }]);
await sleep(3000);

// 取得：同時送出的和之後送出的，都得到同一個 key
const answers = await Promise.all(Array.from({ length: 10 }, () => ask({ "x-trip-key": edit })));
answers.push(await ask({ "x-trip-key": edit }));
const texts = await Promise.all(answers.map((r) => r.text()));
const text = texts[0];
const key = JSON.parse(text).view?.split(".")[1] ?? "";
check(answers.every((r) => r.status === 200 && r.headers.get("cache-control") === "no-store"), "可編輯的 key 可以取得唯讀 key");
check(new Set(texts).size === 1, "每次都是同一個 key，所以每台裝置的唯讀連結相同");
check(text === JSON.stringify({ view: `${trip.id}.${key}` }) && /^[a-z0-9]{20}$/.test(key) && key !== edit, "回應只有唯讀 key，格式和可編輯的 key 相同");
if (oldEdit) check(key !== view, "舊行程取得的 key 和原本的不同（下面檢查兩個都有效）");
else check(key === view, "新行程的唯讀 key 就是建立時回傳的那一個");

// 取得的 key 和建立行程時的 key 權限相同
for (const [name, k] of [["取得的唯讀 key ", key], ...(oldEdit ? [["原本的唯讀 key ", view]] : [])]) {
    check((await (await as(k, "/auth")).json()).role === "view", `${name}的權限是唯讀`);
    const bytes = Buffer.from(await (await as(k, "/state")).arrayBuffer());
    const copy = new Y.Doc();
    Y.applyUpdate(copy, bytes);
    check(copy.getMap("trip").toJSON().trip?.title === "唯讀測試", `${name}可以讀取行程`);
    check(!["刪除的秘密行程", "紀錄的成員", "log"].some((t) => bytes.includes(t)), `${name}拿到的內容沒有變更紀錄和已刪除的項目`);
    const ics = await (await fetch(`${base}/trip/api/cal/${trip.id}.${k}.ics`)).text();
    check(ics.startsWith("BEGIN:VCALENDAR") && ics.includes("留下的行程"), `${name}可以訂閱行事曆`);
    const yaml = await fetch(`${base}/trip/api/yaml/${trip.id}.${k}`);
    check(yaml.status === 200 && (await yaml.text()).includes("留下的行程"), `${name}可以讀取 YAML`);
    const snaps = [await as(k, "/snapshots"), await as(k, "/snapshots/1"), await fetch(`${room}/snapshots?k=${k}`)].map((r) => r.status);
    check(snaps.every((s) => s === 403), `${name}不能讀取快照（${snaps}）`);
    check((await mutate({ "x-trip-key": k }, "不該寫入")) === 403 && upgrade(`?k=${k}`) === "403", `${name}不能修改，也不能用 WebSocket 同步`);
    const again = [await ask({ "x-trip-key": k }), await ask({}, `${room}/view-key?k=${k}`)].map((r) => r.status);
    check(again.every((s) => s === 403), `${name}不能取得唯讀 key（${again}）`);
    const grant = (perm) => as(k, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com", perm }) });
    check((await grant("write")).status === 403 && (await grant("read")).status === 201, `${name}只能建立讀取的授權`);
    const search = await fetch(`${base}/trip/api/place/search`, { method: "POST", headers: { "x-trip-key": `${trip.id}.${k}` }, body: "{}" });
    check(search.status === 403, `${name}不能搜尋地點`);
    const { tools } = await mcp(k, "tools/list");
    check(tools.length === 4 && !tools.some((t) => t.name.startsWith("add_")), `${name}在 MCP 只有讀取工具`);
}

// 唯讀通知
const events = [];
const watch = new WebSocket(`${room.replace(/^http/, "ws")}/watch?k=${key}`);
watch.addEventListener("message", (e) => events.push(e.data));
await new Promise((resolve, reject) => {
    watch.addEventListener("open", resolve, { once: true });
    watch.addEventListener("error", reject, { once: true });
});
check((await mutate({ "x-trip-key": edit }, "通知測試")) === 200, "可編輯的 key 仍然可以修改（對照）");
await sleep(500);
check(events.includes("changed"), "取得的唯讀 key 會收到更新的通知");
watch.close();
const pool = doc.getMap("trip").get("pool")?.toJSON().map((p) => p.name) ?? [];
check(pool.includes("通知測試") && !pool.includes("不該寫入"), "被拒絕的修改沒有寫入");

// 不能取得的憑證
const grant = await (await as(edit, "/grants", { method: "POST", body: JSON.stringify({ client: "AI", host: "a.com", perm: "write" }) })).json();
const refused = {
    "沒有 key": await ask({}),
    "錯誤的 key": await ask({ "x-trip-key": "wrongwrongwrongwrong" }),
    "放在網址裡的可編輯 key": await ask({}, `${room}/view-key?k=${edit}`),
    "放在 Authorization 的可編輯 key": await ask({ authorization: `Bearer ${trip.edit}` }),
    "修改的授權": await ask({ "x-trip-grant": grant.secret }),
    "當成 key 的授權": await ask({ "x-trip-key": grant.secret }),
    "不存在的行程": await ask({ "x-trip-key": edit }, `${base}/trip/api/room/zzzzzzzzzzzz/view-key`),
};
for (const [name, r] of Object.entries(refused)) check(r.status === 403 && !(await r.text()).includes(key), `不能取得唯讀 key：${name}（${r.status}）`);
check((await as(edit, "/view-key")).status === 404, "只接受 POST");

check((await fetch(`${base}/trip/api/cal/${trip.edit}.ics`)).status === 200, "放了可編輯 key 的行事曆網址仍然可以使用");

// 其他行程不受影響
const other = await newTrip();
const otherRoom = `${base}/trip/api/room/${other.id}`;
const cross = [await fetch(`${otherRoom}/state?k=${key}`), await ask({ "x-trip-key": edit }, `${otherRoom}/view-key`), await fetch(`${base}/trip/api/cal/${other.id}.${key}.ics`)].map((r) => r.status);
check(cross.every((s) => s === 403), `兩種 key 都不能用在其他行程（${cross}）`);

check((await (await ask({ "x-trip-key": other.edit.split(".")[1] }, `${otherRoom}/view-key`)).json()).view === other.view && other.view.split(".")[1] !== key, "其他行程有自己的唯讀 key");

provider.destroy();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
