// 後端同步測試：建立行程 → 兩個可編輯連線互相同步 → 唯讀通知頻道 (/watch) 收到更新且 /state 不含 log 或已刪除項目 → 唯讀 key 不能升級 Yjs WebSocket → 錯誤的 key 被拒絕 → 快照與行事曆
// 用法：先開 npx wrangler dev（在 repo 根目錄），再執行 node projects/trip/tests/e2e/sync-api.mjs [http://127.0.0.1:3999]
import { execFileSync } from "node:child_process";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";

const base = process.argv[2] ?? "http://127.0.0.1:3999";
const host = new URL(base).host;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};

const created = await (await fetch(`${base}/trip/api/trips`, { method: "POST" })).json();
check(created.edit && created.view, `建立行程 ${created.id}`);
const [id, editSecret] = created.edit.split(".");
const viewSecret = created.view.split(".")[1];

const connect = (secret) => {
    const doc = new Y.Doc();
    const provider = new YProvider(host, id, doc, {
        prefix: `/trip/api/room/${id}`,
        params: { k: secret },
        protocol: "ws",
        disableBc: true,
    });
    return { doc, provider };
};
const waitSynced = (p) => new Promise((r) => (p.synced ? r() : p.once("synced", r)));

const wsCode = (query) =>
    execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-H", "Connection: Upgrade", "-H", "Upgrade: websocket",
        "-H", "Sec-WebSocket-Version: 13", "-H", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", `${base}/trip/api/room/${id}${query}`]).toString();

const a = connect(editSecret);
const b = connect(editSecret);
await Promise.all([waitSynced(a.provider), waitSynced(b.provider)]);
check(true, "兩個可編輯連線都完成同步");

const viewSyncCode = wsCode(`?k=${viewSecret}`);
check(viewSyncCode === "403", `唯讀 key 不能升級 Yjs 同步 WebSocket（${viewSyncCode}）`);

const watchEvents = [];
const watch = new WebSocket(`ws://${host}/trip/api/room/${id}/watch?k=${viewSecret}`);
await new Promise((resolve, reject) => {
    watch.addEventListener("open", resolve, { once: true });
    watch.addEventListener("error", reject, { once: true });
});
watch.addEventListener("message", (ev) => watchEvents.push(ev.data));
check(true, "唯讀 key 可以連上 /watch 通知頻道");

a.doc.getMap("trip").set("trip", new Y.Map(Object.entries({ title: "A 寫的", start: "2027-03-01", end: "2027-03-01", timezone: "Asia/Tokyo", currency: "JPY" })));
const items = Y.Array.from([new Y.Map(Object.entries({ id: "i1", title: "秘密刪除項目" })), new Y.Map(Object.entries({ id: "i2", title: "公開項目" }))]);
a.doc.getMap("trip").set("days", Y.Array.from([new Y.Map([["date", "2027-03-01"], ["items", items]])]));
items.delete(0, 1);
await sleep(800);
check(b.doc.getMap("trip").get("trip")?.get("title") === "A 寫的", "A 的修改傳到 B");

// 嘗試從唯讀通知頻道送出資料，不應影響行程內容
watch.send(JSON.stringify({ hack: true }));
await sleep(300);
check(a.doc.getMap("trip").get("trip")?.get("title") === "A 寫的", "唯讀通知頻道送出的訊息不會影響 A");

const bad = connect("x".repeat(20));
const closed = await new Promise((r) => {
    bad.provider.on("connection-error", () => r("error"));
    bad.provider.on("connection-close", () => r("closed"));
    setTimeout(() => r("timeout"), 3000);
});
bad.provider.destroy();
check(closed !== "timeout" && !bad.provider.synced, `錯誤的 key 連不上（${closed}）`);
const code = wsCode("?k=wrongwrongwrongwrong");
check(code === "403", `錯誤的 key 在升級前就回傳 403（${code}）`);

// 等 onSave（debounce 2 秒）寫入快照並通知 /watch
a.doc.getArray("log").push([{ at: new Date().toISOString(), who: "紀錄成員A", summary: "測試" }]);
await sleep(3500);
check(watchEvents.includes("changed"), "儲存後 /watch 收到 changed 通知");
const snaps = await (await fetch(`${base}/trip/api/room/${id}/snapshots?k=${editSecret}`)).json();
check(Array.isArray(snaps) && snaps.length >= 1, `有快照（${snaps.length} 個）`);
if (snaps.length) {
    const bin = new Uint8Array(await (await fetch(`${base}/trip/api/room/${id}/snapshots/${snaps[0].id}?k=${editSecret}`)).arrayBuffer());
    const d = new Y.Doc();
    Y.applyUpdate(d, bin);
    check(d.getMap("trip").get("trip")?.get("title") === "A 寫的", "快照內容正確");
    const view = await Promise.all(["", `/${snaps[0].id}`].map(async (p) => (await fetch(`${base}/trip/api/room/${id}/snapshots${p}?k=${viewSecret}`)).status));
    check(view.every((s) => s === 403), `唯讀的 key 不能讀快照的清單和內容（${view}）`);
}
// 唯讀 key 用 HTTP /state 只拿得到目前行程，不含變更紀錄與刪除歷史
{
    const r = await fetch(`${base}/trip/api/room/${id}/state?k=${viewSecret}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    const doc = new Y.Doc();
    if (r.ok) Y.applyUpdate(doc, bytes);
    check(r.ok && doc.getMap("trip").toJSON().trip?.title === "A 寫的", "唯讀 key 可以用 HTTP 讀到目前的文件（/state）");
    check(doc.getArray("log").length === 0 && !bytes.includes("紀錄成員A") && !bytes.includes("秘密刪除項目") && !bytes.includes("log"), "唯讀 /state 不含 log 或已刪除項目");
    const bad = await fetch(`${base}/trip/api/room/${id}/state?k=wrongwrongwrongwrong`);
    check(bad.status === 403, "錯誤的 key 不能用 HTTP 讀文件");
}
const forbidden = await fetch(`${base}/trip/api/room/${id}/snapshots?k=wrongwrongwrongwrong`);
check(forbidden.status === 403, "錯誤的 key 不能讀快照");

const ics = await fetch(`${base}/trip/api/cal/${created.view}.ics`);
check(ics.status === 200 && (await ics.text()).startsWith("BEGIN:VCALENDAR"), "唯讀 key 可以取得行事曆");

const route = await fetch(`${base}/trip/api/route`, { method: "POST", headers: { "x-trip-key": created.view }, body: "{}" });
check(route.status === 403, "唯讀 key 不能呼叫交通時間 API");

watch.close();
for (const c of [a, b]) c.provider.destroy();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
