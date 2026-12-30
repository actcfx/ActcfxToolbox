// 離線使用：安裝或移除 Service Worker（offline/sw.js），以及「更多」頁的「離線使用」和「清除快取」。
// 設定記在這台裝置，預設打開。這裡只管理網頁程式的快取，不會動到旅程資料（IndexedDB）和其他設定。

const KEY = "trip-offline";
const PREFIX = "trip-app:";
const BASE = import.meta.env.BASE_URL;
// Service Worker 沒有回答時最多等這麼久
const STOP_WAIT_MS = 1000;
const WORK_WAIT_MS = 120_000;

export type OfflineMode = "unavailable" | "off" | "loading" | "on" | "failed";

// online：裝置有沒有網路。瀏覽器只知道有沒有連上網路，不知道能不能連到網站
export const offline = $state<{ mode: OfflineMode; bytes: number; clearing: "" | "busy" | "failed"; online: boolean }>({ mode: "off", bytes: 0, clearing: "", online: true });

// 每次切換加 1，較早開始的工作完成時就不會再改變狀態
let turn = 0;
let removing: Promise<void> = Promise.resolve();
// 正在註冊的工作：關閉時要等它完成才能解除註冊
let registering: Promise<unknown> = Promise.resolve();

function enabled(): boolean {
    try {
        return localStorage.getItem(KEY) !== "0";
    } catch {
        return true;
    }
}

function setEnabled(on: boolean): void {
    try {
        if (on) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, "0");
    } catch {
        // 不能寫入時，只影響這一次
    }
}

/** 這個頁面的版本，建置時寫入。開發伺服器沒有版本，緊急停用時是 "off" */
const build = () => document.querySelector<HTMLMetaElement>('meta[name="trip-build"]')?.content ?? "";
const supported = () => typeof navigator !== "undefined" && !!navigator.serviceWorker && typeof caches !== "undefined";
const scope = () => new URL(BASE, location.href).href;
const registrations = async () => (await navigator.serviceWorker.getRegistrations()).filter((r) => r.scope === scope());
const appCaches = async () => (await caches.keys()).filter((name) => name.startsWith(PREFIX));

/** 請 Service Worker 做一件工作，回傳有沒有成功 */
function send(worker: ServiceWorker, type: "check" | "refresh" | "stop", wait = WORK_WAIT_MS): Promise<boolean> {
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        const timer = setTimeout(() => resolve(false), wait);
        port1.onmessage = (e: MessageEvent) => {
            clearTimeout(timer);
            port1.close();
            resolve(!!e.data?.ok);
        };
        worker.postMessage({ type }, [port2]);
    });
}

/** 等正在安裝的版本啟用；安裝失敗時丟出錯誤 */
function activated(worker: ServiceWorker): Promise<ServiceWorker> {
    return new Promise((resolve, reject) => {
        const look = () => {
            if (worker.state === "activated") resolve(worker);
            else if (worker.state === "redundant") reject(new Error("離線檔案下載失敗"));
            else return;
            worker.removeEventListener("statechange", look);
        };
        worker.addEventListener("statechange", look);
        look();
    });
}

/** 頁面載入完成後才開始下載，不和畫面需要的檔案搶網路 */
function pageLoaded(): Promise<void> {
    if (document.readyState === "complete") return Promise.resolve();
    return new Promise((resolve) => window.addEventListener("load", () => resolve(), { once: true }));
}

async function start(): Promise<void> {
    const mine = ++turn;
    offline.mode = "loading";
    let ok = false;
    try {
        await removing;
        await pageLoaded();
        if (mine !== turn) return;
        let [reg] = await registrations();
        // 已經有可以用的版本時直接使用，更新在背景進行；沒有網路時也不會失敗
        if (reg?.active) void reg.update().catch(() => {});
        else {
            const work = navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE, updateViaCache: "none" });
            registering = work.catch(() => {});
            reg = await work;
        }
        if (mine !== turn) return;
        const next = reg.active ?? reg.waiting ?? reg.installing;
        ok = !!next && (await send(await activated(next), "check"));
    } catch {
        ok = false;
    }
    if (mine !== turn) return;
    offline.mode = ok ? "on" : "failed";
}

/** 解除註冊並刪除存下來的檔案 */
async function remove(): Promise<void> {
    turn++;
    try {
        await registering;
        for (const reg of await registrations()) {
            const workers = [reg.installing, reg.waiting, reg.active].filter((w) => !!w);
            await Promise.all(workers.map((w) => send(w, "stop", STOP_WAIT_MS)));
            await reg.unregister();
        }
        for (const name of await appCaches()) await caches.delete(name);
    } catch {
        // 瀏覽器不允許存取時，沒有可以移除的內容
    }
}

function stop(): void {
    offline.mode = "off";
    offline.clearing = "";
    offline.bytes = 0;
    removing = remove();
}

function onMessage(e: MessageEvent): void {
    // Service Worker 清理舊版本前，會問每個分頁的版本
    if (e.data?.type === "trip-build") e.ports[0]?.postMessage({ build: build() });
}

function onNewWorker(): void {
    // 新版本啟用後，刪除沒有分頁在用的舊版本
    const worker = navigator.serviceWorker.controller;
    if (worker && offline.mode === "on") void send(worker, "check");
}

function onStorage(e: StorageEvent): void {
    // 在另一個分頁切換設定（key 是 null 表示 localStorage 被清空）
    if (e.key !== KEY && e.key !== null) return;
    if (enabled()) {
        if (offline.mode === "off") void start();
    } else if (offline.mode !== "off") stop();
}

function onNetwork(): void {
    offline.online = navigator.onLine !== false;
}

/** 打開旅攜歸時執行一次，回傳清理用的函式 */
export function initOffline(): () => void {
    if (!supported()) {
        offline.mode = "unavailable";
        return () => {};
    }
    // 開發伺服器和緊急停用的版本不使用 Service Worker，以前安裝過的也要移除
    if (!build() || build() === "off") {
        offline.mode = "unavailable";
        removing = remove();
        return () => {};
    }
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.addEventListener("controllerchange", onNewWorker);
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    onNetwork();
    if (enabled()) void start();
    else stop();
    return () => {
        navigator.serviceWorker.removeEventListener("message", onMessage);
        navigator.serviceWorker.removeEventListener("controllerchange", onNewWorker);
        window.removeEventListener("storage", onStorage);
        window.removeEventListener("online", onNetwork);
        window.removeEventListener("offline", onNetwork);
    };
}

/** 「離線使用」：打開、關閉，失敗時重試 */
export function toggleOffline(): void {
    if (offline.mode === "unavailable") return;
    if (offline.mode === "on" || offline.mode === "loading") {
        setEnabled(false);
        stop();
    } else {
        setEnabled(true);
        void start();
    }
}

/** 「清除快取」：重新下載最新版，成功後才換掉存下來的檔案。不重新整理頁面，編輯中的內容不受影響 */
export async function clearOffline(): Promise<void> {
    if (clearRow().disabled || offline.clearing === "busy") return;
    const mine = turn;
    offline.clearing = "busy";
    let ok = false;
    try {
        const [reg] = await registrations();
        // 沒有網路時會丟出錯誤，存下來的檔案保持不變
        await reg.update();
        const next = reg.installing ?? reg.waiting;
        if (next) await activated(next);
        ok = !!reg.active && (await send(reg.active, "refresh"));
    } catch {
        ok = false;
    }
    if (mine !== turn) return;
    offline.clearing = ok ? "" : "failed";
    await measureOffline();
}

/** 計算存下來的檔案大小。要讀取全部的檔案，所以只在「更多」頁顯示時計算 */
export async function measureOffline(): Promise<void> {
    if (!supported()) return;
    let bytes = 0;
    try {
        for (const name of await appCaches()) {
            // 剛被刪除時不要用 open 再建立一個空的
            if (!(await caches.has(name))) continue;
            const cache = await caches.open(name);
            for (const res of await cache.matchAll()) bytes += (await res.blob()).size;
        }
    } catch {
        bytes = 0;
    }
    // 計算到一半時關閉了離線使用，檔案已經刪除
    offline.bytes = offline.mode === "off" ? 0 : bytes;
}

/** 「離線使用」這一列的文字 */
export function offlineRow(): { note: string; hint: string; disabled: boolean } {
    const HINT: Record<OfflineMode, string> = { unavailable: "無法使用", off: "關閉", loading: "下載中", on: "已開啟", failed: "重試" };
    return {
        note: offline.mode === "failed" ? "下載失敗，請檢查網路連線" : "沒有網路時也能打開和修改旅程",
        hint: HINT[offline.mode],
        disabled: offline.mode === "unavailable",
    };
}

/** 「清除快取」這一列的文字 */
export function clearRow(): { note: string; hint: string; disabled: boolean } {
    const noNetwork = offline.mode === "on" && !offline.online;
    const note = offline.clearing === "failed" ? "無法下載最新版，已保留原本的檔案" : "開啟離線使用後才會儲存。清除時會重新下載，不會刪除旅程";
    return {
        note: noNetwork ? "連上網路後才能清除" : note,
        hint: offline.clearing === "busy" ? "下載中" : offline.bytes ? `${(offline.bytes / 1e6).toFixed(1)} MB` : "0 MB",
        disabled: offline.mode !== "on" || noNetwork,
    };
}
