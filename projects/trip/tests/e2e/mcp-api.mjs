// MCP 測試：建立行程 → 寫入資料 → 用可編輯和唯讀的 key 讀取 → 其他人修改後馬上讀得到 → 錯誤的 key 被拒絕
// → 用全部的寫入工具修改，其他裝置馬上收到 → 不應該套用的修改被拒絕，行程不變
// 用法：先開 npx wrangler dev（在 repo 根目錄），再執行 node projects/trip/tests/e2e/mcp-api.mjs [http://127.0.0.1:3999]
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import { parse } from "yaml";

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
const reply = async (key, method, params) => {
    const r = await send(key, method, params);
    const body = await r.text();
    return JSON.parse(r.headers.get("content-type")?.includes("event-stream") ? /^data: (.+)$/m.exec(body)[1] : body);
};
const rpc = async (key, method, params) => (await reply(key, method, params)).result;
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
const READ_TOOLS = ["get_day", "get_pool", "get_trip", "list_trips"];
const WRITE_TOOLS = [
    "add_items", "add_to_pool", "delete_items", "manage_expenses_and_members", "manage_places",
    "manage_stays_and_bookings", "move_items", "update_items", "update_trip",
];
const toolNames = async (key) => (await rpc(key, "tools/list")).tools.map((t) => t.name).sort().join();
check((await toolNames(created.edit)) === [...READ_TOOLS, ...WRITE_TOOLS].sort().join(), "可編輯的 key 有 4 個讀取工具和 9 個寫入工具");
check((await toolNames(created.view)) === READ_TOOLS.join(), "唯讀的 key 只有 4 個讀取工具");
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

// ── 寫入 ──
// doc 是另一個連線中的裝置。每次寫入後，都從 doc 檢查有沒有收到修改
const root = doc.getMap("trip");
const log = doc.getArray("log");
const listOf = (name) => root.get(name)?.toJSON() ?? [];
const itemsOn = (date) => listOf("days").find((d) => d.date === date)?.items ?? [];
const titles = (date) => itemsOn(date).map((i) => i.title).join();
/** 等另一個裝置收到修改，最多 2 秒 */
const arrives = async (test) => {
    for (let i = 0; i < 40; i++) {
        if (test()) return true;
        await new Promise((r) => setTimeout(r, 50));
    }
    return false;
};
const room = (path, init = {}) => fetch(`${base}/trip/api/room/${id}${path}`, { ...init, headers: { "x-trip-key": secret, ...init.headers } });
const snapshots = async () => (await room("/snapshots")).json();
const snapshotTrip = async (n) => {
    const r = await room(`/snapshots/${n}`);
    const copy = new Y.Doc();
    if (r.ok) Y.applyUpdate(copy, new Uint8Array(await r.arrayBuffer()));
    return copy.getMap("trip").toJSON();
};
const currentRev = async () => parse(await callText(created.edit, "get_trip")).rev;
const AI = "本機 MCP（AI）";
const used = new Set();

/** 呼叫寫入工具，檢查另一個裝置收到修改，而且只多一筆 AI 的變更紀錄。回傳工具的結果 */
async function write(name, args, test, msg) {
    used.add(name);
    const before = log.length;
    const r = await rpc(created.edit, "tools/call", { name, arguments: args });
    const out = r?.isError ? {} : parse(r.content[0].text);
    const got = !r?.isError && (await arrives(() => test(out)));
    const last = log.toJSON().at(-1);
    check(got && log.length === before + 1 && last?.who === AI, `${name}：${msg}${r?.isError ? `（${r.content[0].text}）` : ""}`);
    return out;
}
/** 呼叫應該被拒絕的修改，檢查行程、變更紀錄和快照都沒有改變。回傳錯誤訊息 */
async function refused(name, args, pattern, msg, key = created.edit) {
    const state = () => JSON.stringify([root.toJSON(), log.toJSON()]);
    const [before, saved] = [state(), (await snapshots()).length];
    const { result, error } = await reply(key, "tools/call", { name, arguments: args });
    await new Promise((r) => setTimeout(r, 300));
    const message = error?.message ?? (result.isError ? result.content[0].text : "");
    check(pattern.test(message) && state() === before && (await snapshots()).length === saved, `${msg}${pattern.test(message) ? "" : `（回傳：${message || "成功"}）`}`);
    return message;
}

const oldRev = await currentRev();
const renamed = await write("update_trip", { rev: oldRev, summary: "改名稱並多一天", tripInfo: { title: "MCP 改名", end: "2027-03-02" } },
    () => root.get("trip").get("title") === "MCP 改名" && listOf("days").length === 2, "可以改名稱和日期，新的一天會出現");
check(log.toJSON().at(-1)?.summary === "改名稱並多一天", "變更紀錄使用 AI 提供的說明");
check(renamed.rev !== oldRev && renamed.rev === (await currentRev()), "寫入後回傳新的 rev");
const backup = (await snapshots()).find((s) => s.id === renamed.snapshotId);
const saved = await snapshotTrip(renamed.snapshotId);
check(backup?.summary === `AI 修改前備份（${AI}：改名稱並多一天）`, "寫入前建立快照，快照清單說明是 AI 修改前的備份");
check(saved.trip?.title === "MCP 測試" && saved.days.length === 1 && saved.days[0].items.map((i) => i.title).join() === "早午餐,散步", "快照是修改前的內容");

const pool = await write("add_to_pool", { entries: [{ name: "咖啡店", category: "food" }, { place: { name: "公園", category: "sight" } }] },
    (out) => listOf("pool").map((p) => p.id).join() === out.created?.pool?.join() && listOf("places").some((p) => p.name === "公園"), "可以加入景點池，並建立地點");
const added = await write("add_items", { items: [{ day: "2027-03-02", title: "看展覽", duration: 60 }, { day: 2, title: "已預約的晚餐", start: "18:00", booked: true }] },
    (out) => itemsOn("2027-03-02").map((i) => i.id).join() === out.created?.items?.join(), "可以在一天加入行程");
const [show, dinner] = added.created?.items ?? [];
await write("update_items", { items: [{ id: show, patch: { title: "看畫展", notes: "帶學生證" } }], pool: [{ id: pool.created?.pool?.[0], patch: { notes: "下午去" } }] },
    () => itemsOn("2027-03-02")[0]?.notes === "帶學生證" && listOf("pool")[0]?.notes === "下午去", "可以修改行程和景點池");
await write("move_items", { moves: [{ action: "move_item", id: show, toDay: "2027-03-01", toIndex: 0 }, { action: "pool_to_day", poolId: pool.created?.pool?.[0], toDay: 1 }] },
    () => itemsOn("2027-03-01").length === 4 && itemsOn("2027-03-01")[0].id === show && listOf("pool").length === 1, "可以把行程移到另一天，並把景點池的地點排進一天");
const hotel = await write("manage_places", { add: [{ name: "飯店", category: "hotel" }] },
    (out) => listOf("places").some((p) => p.id === out.created?.places?.[0] && p.name === "飯店"), "可以新增地點");
await write("manage_stays_and_bookings", {
    addBookings: [{ provider: "官網", orderNo: "B1", price: 20000, currency: "JPY" }],
    addStays: [{ place: hotel.created?.places?.[0], checkIn: { date: "2027-03-01", time: "15:00" }, checkOut: { date: "2027-03-02", time: "11:00" } }],
}, (out) => listOf("bookings")[0]?.orderNo === "B1" && itemsOn("2027-03-01").some((i) => i.kind === "checkin" && i.stay === out.created?.stays?.[0]) && itemsOn("2027-03-02").some((i) => i.kind === "checkout"),
"可以新增訂單和住宿，入住和退房會出現在行程");
const paid = () => root.get("settlement").toJSON().paid?.[0];
const people = await write("manage_expenses_and_members", { addMembers: [{ name: "甲" }, { name: "乙" }] },
    (out) => listOf("members").map((m) => m.id).join() === out.created?.members?.join(), "可以新增成員");
await write("manage_expenses_and_members", {
    addExpenses: [{ title: "晚餐", amount: 3000, currency: "JPY", split: { mode: "all", members: people.created?.members } }],
    addTransfers: [{ from: people.created?.members?.[1], to: people.created?.members?.[0], amount: 500, currency: "JPY", method: "transfer" }],
}, () => listOf("expenses")[0]?.amount === 3000 && paid()?.amount === 500 && paid().method === "transfer", "可以新增花費和還錢，還錢可以填方式");
check((await callText(created.view, "get_trip", { detail: "full" })).includes("method: transfer"), "讀得到還錢方式");
await write("manage_expenses_and_members", { updateTransfers: [{ id: paid().id, patch: { method: "cash" } }] }, () => paid().method === "cash" && paid().amount === 500, "可以修改還錢方式");
await refused("manage_expenses_and_members", { updateTransfers: [{ id: paid().id, patch: { method: "信用卡" } }] }, /還錢方式只能是 cash/, "還錢方式不對時，說明可以填什麼");
const removed = await write("delete_items", { items: [{ id: show }] }, () => !itemsOn("2027-03-01").some((i) => i.id === show), "可以刪除行程");
check(removed.warnings?.some((w) => w.includes("看畫展") && w.includes(`#${removed.snapshotId}`)), "刪除後說明刪了什麼，以及可以還原的快照");
check((await snapshotTrip(removed.snapshotId)).days?.[0].items.some((i) => i.id === show), "刪除前的快照還有這個行程");
check((await callText(created.view, "get_day", { day: "2" })).includes("已預約的晚餐"), "唯讀的 key 讀得到 AI 修改的內容");

// 不應該套用的修改
const conflict = await refused("update_items", { rev: oldRev, items: [{ id: "i2", patch: { title: "舊版本" } }] }, /已被其他裝置修改/, "rev 過期時拒絕寫入");
check(conflict.includes(`最新 rev：${await currentRev()}`), "拒絕時回傳最新的 rev");
await refused("delete_items", { items: [{ id: dinner }] }, /已預約的晚餐/, "沒有 force 時不能刪除已預約的行程");
await refused("update_items", { items: [{ id: dinner, patch: { start: "19:00" } }] }, /已預約的晚餐/, "沒有 force 時不能修改已預約的時間");
await refused("update_items", { items: [{ id: "i2", patch: { title: "只改一半" } }, { id: "nothing", patch: { title: "x" } }] }, /找不到行程項目：nothing/, "其中一筆錯誤時，全部都不套用");
await refused("update_items", { items: [{ id: "i2", patch: { start: "99:99" } }] }, /start/, "時間格式錯誤時拒絕寫入");
await refused("add_items", { items: [{ day: "2027-04-01", title: "x" }] }, /找不到這一天/, "日期不在行程裡時拒絕寫入");
await refused("add_to_pool", { entries: [{ name: "x", unknown: 1 }] }, /unknown/i, "有不認識的欄位時拒絕寫入");
await refused("add_to_pool", { entries: [{ name: "唯讀" }] }, /add_to_pool/, "唯讀的 key 不能使用寫入工具", created.view);
const direct = await fetch(`${base}/trip/api/room/${id}/mutate`, {
    method: "POST", headers: { "x-trip-key": created.view.split(".")[1] }, body: JSON.stringify({ command: { kind: "add_to_pool", entries: [{ name: "唯讀" }] } }),
});
check(direct.status === 403 && !JSON.stringify(root.toJSON()).includes("唯讀"), "唯讀的 key 也不能直接呼叫寫入的 API");
await write("delete_items", { force: true, items: [{ id: dinner }] }, () => !titles("2027-03-02").includes("已預約的晚餐"), "有 force 時可以刪除已預約的行程");
check([...used].sort().join() === WRITE_TOOLS.join(), "9 個寫入工具都測試過");

provider.destroy();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
