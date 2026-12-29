// 旅攜歸的 Service Worker（/trip/sw.js）：把網頁程式和字體存在這台裝置，沒有網路時也能打開。
// 這是範本：建置時由 integration.mjs 填入 __APP__（版本、網址和檔案清單）。
//
// - 每個版本有自己的快取（trip-app:<版本>），全部的檔案都下載完成才會啟用，不會混用不同版本的檔案。
// - 頁面（/trip/）先走網路，逾時、斷線或伺服器錯誤時才用存下來的。網路拿到的頁面不寫進快取。
// - 檔名有 hash 的檔案（/trip/_astro/）先用存下來的。
// - 其他請求（API、授權頁、其他網域、非 GET）完全不處理。旅程資料在 IndexedDB 和 localStorage，這裡不會碰。
const { build: BUILD, base: BASE, files: FILES } = __APP__;

const PREFIX = "trip-app:";
const CACHE = PREFIX + BUILD;
const ASSETS = `${BASE}_astro/`;
// 有存下來的頁面時，最多等網路這麼久
const PAGE_WAIT_MS = 3000;
// 清理舊版本前，等每個分頁回答版本的時間
const ASK_WAIT_MS = 1000;
// 同時下載的檔案數
const PARALLEL = 6;

// 使用者關閉離線使用後，正在進行的下載要停下來，不再寫入快取。
// 頁面還沒有重新整理就再打開時，瀏覽器可能會繼續用同一個 Service Worker，所以收到 check 時要換新的
let stopped = new AbortController();

const appCaches = async () => (await caches.keys()).filter((name) => name.startsWith(PREFIX));

// 讀取時用 caches.match，不用 caches.open：快取剛被刪除時，open 會再建立一個空的
// 快取壞掉而無法讀取時當作沒有，改用網路
const saved = (name, path) => caches.match(path, { cacheName: name, ignoreVary: true }).catch(() => undefined);

/** 在每個版本的快取裡找檔案，目前的版本優先 */
async function find(path) {
    const names = (await appCaches()).sort((a, b) => Number(b === CACHE) - Number(a === CACHE));
    for (const name of names) {
        const hit = await saved(name, path);
        if (hit) return hit;
    }
    return undefined;
}

/** 下載一個檔案，內容完整而且屬於這個版本才回傳 */
async function download(path, cache, signal) {
    const res = await fetch(path, { cache, redirect: "error", signal });
    if (res.status !== 200 || res.type !== "basic") throw new Error(`${path}: ${res.status}`);
    // 先讀完整個內容：下載到一半斷線時會在這裡失敗，不會寫入不完整的檔案
    const body = await res.clone().arrayBuffer();
    if (path === BASE) {
        if (!new TextDecoder().decode(body).includes(`name="trip-build" content="${BUILD}"`)) throw new Error(`${path}: 不是版本 ${BUILD}`);
    } else if ((res.headers.get("content-type") ?? "").includes("text/html")) {
        throw new Error(`${path}: 回應是網頁`);
    }
    return res;
}

/** 同時最多處理 PARALLEL 個。任何一個失敗就不再開始新的，等正在處理的都結束才丟出錯誤 */
async function each(list, run) {
    const rest = [...list];
    const worker = async () => {
        try {
            for (let item = rest.shift(); item !== undefined; item = rest.shift()) await run(item);
        } catch (e) {
            rest.length = 0;
            throw e;
        }
    };
    const failed = (await Promise.allSettled(Array.from({ length: PARALLEL }, worker))).find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
}

/** 補齊這個版本缺少的檔案，回傳寫入後仍然缺少的數量。檔名有 hash 的檔案如果舊版本已經有，直接複製 */
async function fillOnce(signal) {
    const cache = await caches.open(CACHE);
    const missing = async () => {
        const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
        return FILES.filter((path) => !have.has(path));
    };
    const list = await missing();
    await each(list, async (path) => {
        const res = (path === BASE ? undefined : await find(path)) ?? (await download(path, "no-cache", signal));
        signal.throwIfAborted();
        await cache.put(path, res);
    });
    return list.length && (await missing()).length;
}

async function fill() {
    const { signal } = stopped;
    signal.throwIfAborted();
    if (!(await fillOnce(signal))) return;
    // WebKit 前一次安裝失敗後，同一個快取可能會遺失 put 已經回報成功的檔案，要刪除快取再重新開始
    await caches.delete(CACHE);
    if (await fillOnce(signal)) throw new Error("寫入的檔案不完整");
}

/** 全部重新下載。先下載完再換掉，失敗時保留原本的檔案 */
async function refresh() {
    const { signal } = stopped;
    const fresh = new Map();
    await each(FILES, async (path) => void fresh.set(path, await download(path, "reload", signal)));
    signal.throwIfAborted();
    const cache = await caches.open(CACHE);
    for (const [path, res] of fresh) await cache.put(path, res);
}

/** 問一個分頁它是哪個版本；沒有回答時回傳空字串 */
function buildOf(client) {
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        const timer = setTimeout(() => resolve(""), ASK_WAIT_MS);
        port1.onmessage = (e) => {
            clearTimeout(timer);
            resolve(String(e.data?.build ?? ""));
        };
        client.postMessage({ type: "trip-build" }, [port2]);
    });
}

/** 刪除沒有分頁在用的舊版本。有分頁沒有回答，或新版本正在下載時，這次先不刪除 */
async function clean() {
    if (self.registration.installing || self.registration.waiting) return;
    const old = (await appCaches()).filter((name) => name !== CACHE);
    if (!old.length) return;
    const pages = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((c) => {
        const path = new URL(c.url).pathname;
        return path.startsWith(BASE) && !path.startsWith(`${BASE}connect`);
    });
    const builds = await Promise.all(pages.map(buildOf));
    if (builds.includes("")) return;
    await Promise.all(old.filter((name) => !builds.includes(name.slice(PREFIX.length))).map((name) => caches.delete(name)));
}

async function page(request) {
    const network = fetch(request);
    let timer;
    const late = new Promise((resolve) => (timer = setTimeout(resolve, PAGE_WAIT_MS)));
    const res = await Promise.race([network, late]).catch(() => undefined);
    clearTimeout(timer);
    if (res && res.status < 500) return res;
    return (await saved(CACHE, BASE)) ?? network;
}

self.addEventListener("install", (e) => e.waitUntil(fill().then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
    const { request } = e;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (request.mode === "navigate") {
        if (url.pathname === BASE) e.respondWith(page(request));
    } else if (url.pathname.startsWith(ASSETS)) {
        e.respondWith(find(url.pathname).catch(() => undefined).then((hit) => hit ?? fetch(request)));
    }
});

// 頁面（src/design/offline.svelte.ts）送來的工作，完成後用 port 回答 { ok }
const jobs = {
    check: () => {
        if (stopped.signal.aborted) stopped = new AbortController();
        return fill().then(clean);
    },
    refresh: () => refresh().then(fill).then(clean),
    stop: async () => stopped.abort(),
};

self.addEventListener("message", (e) => {
    const job = Object.hasOwn(jobs, e.data?.type) ? jobs[e.data.type] : undefined;
    const port = e.ports[0];
    if (!job || !port) return;
    e.waitUntil(
        job().then(
            () => port.postMessage({ ok: true }),
            () => port.postMessage({ ok: false }),
        ),
    );
});
