// 離線使用的 Service Worker（offline/sw.js）：在 vm 裡執行，用假的 caches、fetch 和 clients 檢查快取規則
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { buildApp, reachable, withBuild } from "../offline/integration.mjs";

const SOURCE = readFileSync(new URL("../offline/sw.js", import.meta.url), "utf8");
const STOP = readFileSync(new URL("../offline/stop.js", import.meta.url), "utf8");
const ORIGIN = "https://tool.example";
const JS = "/trip/_astro/App.aaaa.js";
const FONT = "/trip/_astro/font.ffff.woff2";

type Res = { status: number; type: string; headers: Headers; body: string; clone(): Res; arrayBuffer(): Promise<ArrayBuffer> };
function reply(body: string, contentType = "text/javascript", o: Partial<Res> & { broken?: boolean } = {}): Res {
    const res: Res = {
        status: 200,
        type: "basic",
        headers: new Headers({ "content-type": contentType }),
        body,
        clone: () => res,
        arrayBuffer: async () => {
            if (o.broken) throw new TypeError("network error");
            return new TextEncoder().encode(body).buffer as ArrayBuffer;
        },
        ...o,
    };
    return res;
}
const html = (build: string) => reply(`<head><meta name="trip-build" content="${build}"></head>`, "text/html");

/** 假的瀏覽器：同一個來源的快取和伺服器，可以執行好幾個版本的 Service Worker */
function origin() {
    const store = new Map<string, Map<string, Res>>();
    const pathOf = (r: string | { url: string }) => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;
    // WebKit 的問題：put 回報成功，但是檔案沒有存下來。刪除快取後恢復正常
    const lossy = new Set<string>();
    const handle = (name: string) => ({
        keys: async () => [...(store.get(name)?.keys() ?? [])].map((p) => ({ url: ORIGIN + p })),
        put: async (r: string, res: Res) => void (lossy.has(name) && pathOf(r) === JS ? undefined : store.get(name)?.set(pathOf(r), res)),
    });
    const caches = {
        keys: async () => [...store.keys()],
        open: async (name: string) => {
            if (!store.has(name)) store.set(name, new Map());
            return handle(name);
        },
        delete: async (name: string) => (lossy.delete(name), store.delete(name)),
        match: async (r: string, o: { cacheName: string }) => store.get(o.cacheName)?.get(pathOf(r)),
    };
    const server = new Map<string, () => Res | Promise<Res>>();
    const fetched: string[] = [];
    const fetch = vi.fn(async (r: string | { url: string }, o: { signal?: AbortSignal } = {}) => {
        o.signal?.throwIfAborted();
        fetched.push(pathOf(r));
        const make = server.get(pathOf(r));
        if (!make) return reply("找不到", "text/html", { status: 404 });
        return make();
    });
    const windows: { url: string; build?: string }[] = [];
    const deploy = (build: string, js = JS) => {
        server.set("/trip/", () => html(build));
        server.set(js, () => reply(`js ${build}`));
        server.set(FONT, () => reply("font", "font/woff2"));
    };
    /** 執行一個版本的 Service Worker */
    const worker = (build: string, files = ["/trip/", JS, FONT], source = SOURCE) => {
        const on: Record<string, (e: unknown) => void> = {};
        const self = {
            location: new URL(`${ORIGIN}/trip/sw.js`),
            registration: { installing: null as unknown, waiting: null, unregister: vi.fn(async () => true) },
            skipWaiting: vi.fn(async () => {}),
            clients: {
                claim: vi.fn(async () => {}),
                matchAll: async () =>
                    windows.map((w) => ({
                        url: ORIGIN + w.url,
                        postMessage: (_: unknown, [port]: MessagePort[]) => w.build !== undefined && port.postMessage({ build: w.build }),
                    })),
            },
            addEventListener: (type: string, fn: (e: unknown) => void) => (on[type] = fn),
        };
        runInNewContext(source.replace("__APP__;", `${JSON.stringify({ build, base: "/trip/", files })};`), {
            self, caches, fetch, URL, AbortController, MessageChannel, TextDecoder, Headers,
            // 執行時才讀取，測試才能換成假的時間
            setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a),
            clearTimeout: (id: number) => clearTimeout(id),
        });
        const event = async (type: string, extra = {}) => {
            let work: Promise<unknown> = Promise.resolve();
            on[type]?.({ waitUntil: (p: Promise<unknown>) => (work = p), ...extra });
            await work;
        };
        const send = async (type: string) => {
            const post = vi.fn();
            await event("message", { data: { type }, ports: [{ postMessage: post }] });
            return post.mock.calls[0]?.[0]?.ok as boolean | undefined;
        };
        /** 回傳 undefined 表示 Service Worker 沒有處理 */
        const request = (url: string, o: { method?: string; mode?: string } = {}) => {
            let answer: Promise<Res> | undefined;
            on.fetch({ request: { url: new URL(url, ORIGIN).href, method: "GET", mode: "cors", ...o }, respondWith: (p: Promise<Res>) => (answer = p) });
            return answer;
        };
        return { self, event, send, request, open: (url = "/trip/") => request(url, { mode: "navigate" }) };
    };
    return { store, server, fetched, windows, lossy, deploy, worker, fetch };
}
const names = (o: ReturnType<typeof origin>, build: string) => [...(o.store.get(`trip-app:${build}`)?.keys() ?? [])].sort();
const ALL = ["/trip/", JS, FONT].sort();
const down = () => Promise.reject(new TypeError("offline"));

describe("安裝", () => {
    it("全部的檔案都存下來才啟用", async () => {
        const o = origin();
        o.deploy("v1");
        const w = o.worker("v1");
        await w.event("install");
        expect(names(o, "v1")).toEqual(ALL);
        expect(w.self.skipWaiting).toHaveBeenCalledOnce();
    });

    it.each([
        ["404", () => reply("", "text/html", { status: 404 })],
        ["伺服器錯誤", () => reply("", "text/javascript", { status: 500 })],
        ["回應是網頁", () => reply("<p>登入", "text/html")],
        ["下載到一半斷線", () => reply("js", "text/javascript", { broken: true })],
        ["其他網域的回應", () => reply("js", "text/javascript", { type: "opaque", status: 0 })],
        ["沒有網路", down],
    ])("程式下載失敗時不啟用：%s", async (_, make) => {
        const o = origin();
        o.deploy("v1");
        o.server.set(JS, make as () => Res);
        const w = o.worker("v1");
        await expect(w.event("install")).rejects.toThrow();
        expect(w.self.skipWaiting).not.toHaveBeenCalled();
        expect(names(o, "v1")).not.toContain(JS);
    });

    it("頁面不是同一個版本時不啟用", async () => {
        const o = origin();
        o.deploy("v1");
        const w = o.worker("v2");
        await expect(w.event("install")).rejects.toThrow("不是版本 v2");
        expect(names(o, "v2")).not.toContain("/trip/");
    });

    it("下載時不接受重新導向", async () => {
        const o = origin();
        o.deploy("v1");
        await o.worker("v1").event("install");
        for (const [, init] of o.fetch.mock.calls) expect(init).toMatchObject({ redirect: "error" });
    });

    it("瀏覽器遺失已經寫入的檔案時，刪除快取再重新下載", async () => {
        const o = origin();
        o.deploy("v1");
        o.lossy.add("trip-app:v1");
        await o.worker("v1").event("install");
        expect(names(o, "v1")).toEqual(ALL);
    });
});

describe("請求", () => {
    async function installed() {
        const o = origin();
        o.deploy("v1");
        const w = o.worker("v1");
        await w.event("install");
        o.fetched.length = 0;
        return { o, w };
    }

    it("頁面先走網路，不把網路的頁面寫進快取", async () => {
        const { o, w } = await installed();
        o.deploy("v2");
        expect((await w.open())!.body).toContain("v2");
        expect(o.store.get("trip-app:v1")!.get("/trip/")!.body).toContain("v1");
    });

    it("沒有網路或伺服器錯誤時用存下來的頁面，404 照原樣回傳", async () => {
        const { o, w } = await installed();
        o.server.set("/trip/", down);
        expect((await w.open("/trip/?layout=phone#/k/abc.secret"))!.body).toContain("v1");
        o.server.set("/trip/", () => reply("錯誤", "text/html", { status: 502 }));
        expect((await w.open())!.body).toContain("v1");
        o.server.delete("/trip/");
        expect((await w.open())!.status).toBe(404);
    });

    it("網路沒有回應時，3 秒後用存下來的頁面", async () => {
        const { o, w } = await installed();
        vi.useFakeTimers();
        try {
            o.server.set("/trip/", () => new Promise(() => {}));
            const done = vi.fn();
            void w.open()!.then(done);
            await vi.advanceTimersByTimeAsync(2900);
            expect(done).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(200);
            expect(done.mock.calls[0][0].body).toContain("v1");
        } finally {
            vi.useRealTimers();
        }
    });

    it("檔名有 hash 的檔案先用存下來的，沒有時才下載，下載的不寫進快取", async () => {
        const { o, w } = await installed();
        expect((await w.request(JS))!.body).toBe("js v1");
        expect(o.fetched).toEqual([]);
        o.server.set("/trip/_astro/New.bbbb.js", () => reply("new"));
        expect((await w.request("/trip/_astro/New.bbbb.js"))!.body).toBe("new");
        expect(names(o, "v1")).toEqual(ALL);
    });

    it.each([
        ["API", "/trip/api/config", {}],
        ["行事曆", "/trip/api/cal/id.secret.ics", {}],
        ["行事曆（直接打開）", "/trip/api/cal/id.secret.ics", { mode: "navigate" }],
        ["授權頁", "/trip/connect/?client_id=x", { mode: "navigate" }],
        ["入口網站", "/", { mode: "navigate" }],
        ["其他專案", "/quiz/", { mode: "navigate" }],
        ["其他檔案", "/trip/trip.schema.json", {}],
        ["其他網域", "https://maps.googleapis.com/trip/_astro/x.js", {}],
        ["POST", "/trip/", { method: "POST", mode: "navigate" }],
        ["HEAD", JS, { method: "HEAD" }],
    ])("不處理：%s", async (_, url, init) => {
        const { w } = await installed();
        expect(w.request(url, init)).toBeUndefined();
    });
});

describe("更新和清理", () => {
    const NEW = "/trip/_astro/App.bbbb.js";
    async function updated() {
        const o = origin();
        o.deploy("v1");
        const old = o.worker("v1");
        await old.event("install");
        o.server.delete(JS);
        o.deploy("v2", NEW);
        o.fetched.length = 0;
        const w = o.worker("v2", ["/trip/", NEW, FONT]);
        await w.event("install");
        return { o, w, old };
    }

    it("沒有改變的檔案直接複製，頁面一定重新下載", async () => {
        const { o } = await updated();
        expect(o.fetched.sort()).toEqual(["/trip/", NEW].sort());
        expect(o.store.get("trip-app:v2")!.get("/trip/")!.body).toContain("v2");
    });

    it("舊頁面還開著時保留舊版本，關閉後刪除", async () => {
        const { o, w } = await updated();
        o.store.set("other-project", new Map());
        o.windows.push({ url: "/trip/#/t/a", build: "v1" }, { url: "/trip/", build: "v2" }, { url: "/", build: undefined }, { url: "/trip/connect/", build: undefined });
        expect(await w.send("check")).toBe(true);
        expect(names(o, "v1")).toEqual(ALL);
        expect((await w.request(JS))!.body).toBe("js v1");
        o.windows.splice(0, 1);
        await w.send("check");
        expect([...o.store.keys()].sort()).toEqual(["other-project", "trip-app:v2"]);
    });

    it("有分頁沒有回答，或新版本正在安裝時不刪除", async () => {
        const { o, w } = await updated();
        w.self.registration.installing = {};
        await w.send("check");
        expect(o.store.has("trip-app:v1")).toBe(true);
        w.self.registration.installing = null;
        o.windows.push({ url: "/trip/" });
        await w.send("check");
        expect(o.store.has("trip-app:v1")).toBe(true);
    });

    it("沒有網路時只用自己版本的頁面", async () => {
        const { o, w, old } = await updated();
        o.server.set("/trip/", down);
        expect((await w.open())!.body).toContain("v2");
        expect((await old.open())!.body).toContain("v1");
    });
});

describe("頁面送來的工作", () => {
    it("check 補齊缺少的檔案", async () => {
        const o = origin();
        o.deploy("v1");
        const w = o.worker("v1");
        await w.event("install");
        o.store.get("trip-app:v1")!.delete(JS);
        expect(await w.send("check")).toBe(true);
        expect(names(o, "v1")).toEqual(ALL);
        o.store.get("trip-app:v1")!.delete(JS);
        o.server.set(JS, down);
        expect(await w.send("check")).toBe(false);
        expect(names(o, "v1")).toEqual(["/trip/", FONT]);
    });

    it("refresh 全部下載完才換掉，失敗時保留原本的檔案", async () => {
        const o = origin();
        o.deploy("v1");
        const w = o.worker("v1");
        await w.event("install");
        o.server.set(JS, () => reply("js 重新下載"));
        o.server.set(FONT, down);
        expect(await w.send("refresh")).toBe(false);
        expect(o.store.get("trip-app:v1")!.get(JS)!.body).toBe("js v1");
        o.server.set(FONT, () => reply("font", "font/woff2"));
        expect(await w.send("refresh")).toBe(true);
        expect(o.store.get("trip-app:v1")!.get(JS)!.body).toBe("js 重新下載");
    });

    it("stop 之後不再寫入，再次 check 時可以繼續", async () => {
        const o = origin();
        o.deploy("v1");
        let go = () => {};
        o.server.set(JS, () => new Promise<Res>((r) => (go = () => r(reply("js v1")))));
        const w = o.worker("v1");
        const install = w.event("install");
        await vi.waitFor(() => expect(o.fetched).toContain(JS));
        expect(await w.send("stop")).toBe(true);
        go();
        await expect(install).rejects.toThrow();
        expect(names(o, "v1")).not.toContain(JS);
        o.deploy("v1");
        expect(await w.send("check")).toBe(true);
        expect(names(o, "v1")).toEqual(ALL);
    });

    it("不認得的訊息不處理", async () => {
        const w = origin().worker("v1");
        expect(await w.send("toString")).toBeUndefined();
    });
});

describe("緊急停用", () => {
    it("刪除旅攜歸的快取並解除註冊，不刪除其他快取", async () => {
        const o = origin();
        o.deploy("v1");
        await o.worker("v1").event("install");
        o.store.set("other-project", new Map());
        const w = o.worker("off", [], STOP);
        await w.event("install");
        await w.event("activate");
        expect([...o.store.keys()]).toEqual(["other-project"]);
        expect(w.self.registration.unregister).toHaveBeenCalledOnce();
    });
});

describe("建置", () => {
    const assets = new Map(
        Object.entries({
            "App.1.js": 'import "./client.2.js"',
            "client.2.js": "",
            "App.3.css": "url(/trip/_astro/font.4.woff2)",
            "font.4.woff2": "",
            "Connect.5.js": 'import "./client.2.js"',
        }).map(([k, v]) => [k, Buffer.from(v)]),
    );
    const page = '<head><link href="/trip/_astro/App.3.css"></head><script src="/trip/_astro/App.1.js">';

    it("只包括主頁用到的檔案，不包括授權頁的", () => {
        expect(reachable(page, assets)).toEqual(["App.1.js", "App.3.css", "client.2.js", "font.4.woff2"]);
        expect(buildApp(page, assets, "/trip/").files).toEqual(["/trip/", "/trip/_astro/App.1.js", "/trip/_astro/App.3.css", "/trip/_astro/client.2.js", "/trip/_astro/font.4.woff2"]);
    });

    it("版本只跟著內容改變", () => {
        const { build } = buildApp(page, assets, "/trip/");
        expect(buildApp(page, new Map(assets), "/trip/").build).toBe(build);
        expect(buildApp(page + " ", assets, "/trip/").build).not.toBe(build);
        expect(buildApp(page, new Map([...assets, ["font.4.woff2", Buffer.from("x")]]), "/trip/").build).not.toBe(build);
        expect(buildApp(page, new Map([...assets, ["Connect.5.js", Buffer.from("x")]]), "/trip/").build).toBe(build);
        expect(withBuild(page, build)).toContain(`<meta name="trip-build" content="${build}"></head>`);
    });
});
