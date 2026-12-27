// 後端同步測試：建立行程 → 兩個可編輯連線互相同步 → 唯讀連線的修改不會傳出去 → 錯誤的 key 被拒絕 → HTTP 備用讀取 → 快照與行事曆
// 用法：先開 npx wrangler dev（在 repo 根目錄），再執行 node projects/trip/tests/e2e/sync-api.mjs [http://127.0.0.1:3999]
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

const a = connect(editSecret);
const b = connect(editSecret);
const v = connect(viewSecret);
await Promise.all([waitSynced(a.provider), waitSynced(b.provider), waitSynced(v.provider)]);
check(true, "三個連線都完成同步");

a.doc.getMap("trip").set("title", "A 寫的");
await sleep(800);
check(b.doc.getMap("trip").get("title") === "A 寫的", "A 的修改傳到 B");
check(v.doc.getMap("trip").get("title") === "A 寫的", "A 的修改傳到唯讀連線");

v.doc.getMap("trip").set("title", "唯讀寫的");
await sleep(800);
check(a.doc.getMap("trip").get("title") === "A 寫的", "唯讀連線的修改沒有傳到 A");

const bad = connect("x".repeat(20));
const closed = await new Promise((r) => {
    bad.provider.on("connection-error", () => r("error"));
    bad.provider.on("connection-close", () => r("closed"));
    setTimeout(() => r("timeout"), 3000);
});
bad.provider.destroy();
check(closed !== "timeout" && !bad.provider.synced, `錯誤的 key 連不上（${closed}）`);
const { execFileSync } = await import("node:child_process");
const code = execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-H", "Connection: Upgrade", "-H", "Upgrade: websocket",
    "-H", "Sec-WebSocket-Version: 13", "-H", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", `${base}/trip/api/room/${id}?k=wrongwrongwrongwrong`]).toString();
check(code === "403", `錯誤的 key 在升級前就回傳 403（${code}）`);

// 等 onSave（debounce 2 秒）寫入快照
a.doc.getArray("log").push([{ at: new Date().toISOString(), who: "A", summary: "測試" }]);
await sleep(3500);
const snaps = await (await fetch(`${base}/trip/api/room/${id}/snapshots?k=${editSecret}`)).json();
check(Array.isArray(snaps) && snaps.length >= 1, `有快照（${snaps.length} 個）`);
if (snaps.length) {
    const bin = new Uint8Array(await (await fetch(`${base}/trip/api/room/${id}/snapshots/${snaps[0].id}?k=${editSecret}`)).arrayBuffer());
    const d = new Y.Doc();
    Y.applyUpdate(d, bin);
    check(d.getMap("trip").get("title") === "A 寫的", "快照內容正確");
    const view = await Promise.all(["", `/${snaps[0].id}`].map(async (p) => (await fetch(`${base}/trip/api/room/${id}/snapshots${p}?k=${viewSecret}`)).status));
    check(view.every((s) => s === 403), `唯讀的 key 不能讀快照的清單和內容（${view}）`);
}
// 不能用 WebSocket 時的備用讀取：HTTP 拿到的狀態和連線中的文件一樣
{
    const r = await fetch(`${base}/trip/api/room/${id}/state?k=${viewSecret}`);
    const doc = new Y.Doc();
    if (r.ok) Y.applyUpdate(doc, new Uint8Array(await r.arrayBuffer()));
    check(r.ok && doc.getMap("trip").get("title") === a.doc.getMap("trip").get("title"), "唯讀 key 可以用 HTTP 讀到目前的文件（/state）");
    const bad = await fetch(`${base}/trip/api/room/${id}/state?k=wrongwrongwrongwrong`);
    check(bad.status === 403, "錯誤的 key 不能用 HTTP 讀文件");
}
const forbidden = await fetch(`${base}/trip/api/room/${id}/snapshots?k=wrongwrongwrongwrong`);
check(forbidden.status === 403, "錯誤的 key 不能讀快照");

const ics = await fetch(`${base}/trip/api/cal/${created.view}.ics`);
check(ics.status === 200 && (await ics.text()).startsWith("BEGIN:VCALENDAR"), "唯讀 key 可以取得行事曆");

const route = await fetch(`${base}/trip/api/route`, { method: "POST", headers: { "x-trip-key": created.view }, body: "{}" });
check(route.status === 403, "唯讀 key 不能呼叫交通時間 API");

for (const c of [a, b, v]) c.provider.destroy();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
