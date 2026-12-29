// 「更多」頁的「離線使用」和「清除快取」（src/design/offline.svelte.ts）：設定、狀態和顯示的文字
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type State = typeof import("../src/design/offline.svelte");

/** 假的瀏覽器。answer 決定 Service Worker 對每件工作的回答 */
async function browser(o: { build?: string; setting?: string; support?: boolean; install?: "ok" | "fail"; active?: boolean } = {}) {
    const saved = new Map<string, string>([["trip-list", "[]"], ["trip-clock", "24"]]);
    if (o.setting) saved.set("trip-offline", o.setting);
    const env = { install: o.install ?? "ok", answer: {} as Record<string, boolean>, jobs: [] as string[], online: true };
    const stores = new Map<string, number>([["trip-app:old", 100], ["other-project", 5]]);
    class Worker extends EventTarget {
        state = "installing";
        postMessage({ type }: { type: string }, [port]: MessagePort[]) {
            env.jobs.push(type);
            port.postMessage({ ok: env.answer[type] ?? true });
        }
        become(state: string) {
            this.state = state;
            this.dispatchEvent(new Event("statechange"));
        }
    }
    const regs: Record<string, unknown>[] = [];
    const registration = (active: boolean) => {
        const reg = {
            scope: "https://tool.example/trip/",
            active: null as Worker | null,
            waiting: null,
            installing: null as Worker | null,
            update: vi.fn(async () => {
                if (!env.online) throw new TypeError("offline");
            }),
            unregister: vi.fn(async () => (regs.splice(regs.indexOf(reg), 1), true)),
        };
        if (active) {
            reg.active = new Worker();
            reg.active.state = "activated";
        }
        regs.push(reg);
        return reg;
    };
    if (o.active) registration(true);
    const other = { scope: "https://tool.example/", unregister: vi.fn() };
    const container = Object.assign(new EventTarget(), {
        controller: null,
        getRegistrations: async () => [other, ...regs],
        register: vi.fn(async () => {
            const reg = registration(false);
            const worker = new Worker();
            reg.installing = worker;
            setTimeout(() => {
                reg.installing = null;
                if (env.install === "ok") {
                    reg.active = worker;
                    stores.set("trip-app:v1", 4_120_000);
                }
                worker.become(env.install === "ok" ? "activated" : "redundant");
            }, 5);
            return reg;
        }),
    });
    const win = Object.assign(new EventTarget(), {});
    vi.stubGlobal("window", win);
    const nav = o.support === false ? {} : { serviceWorker: container, onLine: true };
    vi.stubGlobal("navigator", nav);
    const network = (onLine: boolean) => {
        Object.assign(nav, { onLine });
        win.dispatchEvent(new Event(onLine ? "online" : "offline"));
    };
    vi.stubGlobal("location", { href: "https://tool.example/trip/#/k/id.secret" });
    vi.stubGlobal("document", { readyState: "complete", querySelector: () => (o.build === "" ? null : { content: o.build ?? "v1" }) });
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, v: string) => void saved.set(k, v),
        removeItem: (k: string) => void saved.delete(k),
    });
    vi.stubGlobal("caches", {
        keys: async () => [...stores.keys()],
        has: async (n: string) => stores.has(n),
        delete: async (n: string) => stores.delete(n),
        open: async (n: string) => ({ matchAll: async () => [{ blob: async () => ({ size: stores.get(n) }) }] }),
    });
    vi.resetModules();
    const m: State = await import("../src/design/offline.svelte");
    return { m, env, saved, stores, regs, container, other, win, network };
}

beforeEach(() => vi.stubEnv("BASE_URL", "/trip/"));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe("離線使用", () => {
    it("預設打開：下載中，完成後是已開啟", async () => {
        const { m, container, saved } = await browser();
        m.initOffline();
        expect(m.offlineRow().hint).toBe("下載中");
        await vi.waitFor(() => expect(m.offlineRow().hint).toBe("已開啟"));
        expect(container.register).toHaveBeenCalledWith("/trip/sw.js", { scope: "/trip/", updateViaCache: "none" });
        expect(saved.has("trip-offline")).toBe(false);
    });

    it("已經安裝過時不重新註冊，沒有網路也是已開啟", async () => {
        const { m, env, container } = await browser({ active: true });
        env.online = false;
        m.initOffline();
        await vi.waitFor(() => expect(m.offline.mode).toBe("on"));
        expect(container.register).not.toHaveBeenCalled();
        expect(env.jobs).toEqual(["check"]);
    });

    it("關閉：解除註冊並刪除快取，保留其他專案和其他設定；下次打開時仍然關閉", async () => {
        const { m, stores, regs, saved, other, container } = await browser();
        const end = m.initOffline();
        await vi.waitFor(() => expect(m.offline.mode).toBe("on"));
        m.toggleOffline();
        expect(m.offlineRow().hint).toBe("關閉");
        await vi.waitFor(() => expect([...stores.keys()]).toEqual(["other-project"]));
        expect(regs).toEqual([]);
        expect(other.unregister).not.toHaveBeenCalled();
        expect(Object.fromEntries(saved)).toEqual({ "trip-list": "[]", "trip-clock": "24", "trip-offline": "0" });
        end();
        m.initOffline();
        await new Promise((r) => setTimeout(r, 20));
        expect(m.offline.mode).toBe("off");
        expect(container.register).toHaveBeenCalledOnce();
    });

    it("下載到一半關閉，最後仍然是關閉", async () => {
        const { m, regs, stores } = await browser();
        m.initOffline();
        m.toggleOffline();
        await new Promise((r) => setTimeout(r, 40));
        expect(m.offline.mode).toBe("off");
        expect(regs).toEqual([]);
        expect(stores.has("trip-app:old")).toBe(false);
    });

    it("註冊還沒完成就關閉時，等註冊完成再解除", async () => {
        const { m, regs, container } = await browser();
        const real = container.register.getMockImplementation()!;
        container.register.mockImplementation(async () => (await new Promise((r) => setTimeout(r, 200)), real()));
        m.initOffline();
        await vi.waitFor(() => expect(container.register).toHaveBeenCalled());
        m.toggleOffline();
        await new Promise((r) => setTimeout(r, 300));
        expect(regs).toEqual([]);
        expect(m.offline.mode).toBe("off");
    });

    it("下載失敗時可以重試", async () => {
        const { m, env, regs } = await browser({ install: "fail" });
        m.initOffline();
        await vi.waitFor(() => expect(m.offlineRow()).toEqual({ note: "下載失敗，請檢查網路連線", hint: "重試", disabled: false }));
        expect(m.clearRow().disabled).toBe(true);
        env.install = "ok";
        regs.length = 0;
        m.toggleOffline();
        await vi.waitFor(() => expect(m.offline.mode).toBe("on"));
    });

    it.each([
        ["瀏覽器不支援", { support: false }],
        ["開發伺服器", { build: "" }],
        ["緊急停用的版本", { build: "off" }],
    ])("無法使用：%s", async (_, o) => {
        const { m, regs, stores, container } = await browser({ active: o.support !== false, ...o });
        m.initOffline();
        expect(m.offlineRow()).toMatchObject({ hint: "無法使用", disabled: true });
        m.toggleOffline();
        await new Promise((r) => setTimeout(r, 20));
        expect(container.register).not.toHaveBeenCalled();
        if (o.support !== false) {
            expect(regs).toEqual([]);
            expect([...stores.keys()]).toEqual(["other-project"]);
        }
    });

    it("在另一個分頁關閉時，這個分頁也顯示關閉", async () => {
        const { m, saved, win } = await browser();
        m.initOffline();
        await vi.waitFor(() => expect(m.offline.mode).toBe("on"));
        saved.set("trip-offline", "0");
        win.dispatchEvent(Object.assign(new Event("storage"), { key: "trip-offline" }));
        expect(m.offline.mode).toBe("off");
    });

    it("回答 Service Worker 這個分頁的版本", async () => {
        const { m, container } = await browser();
        m.initOffline();
        const port = { postMessage: vi.fn() };
        container.dispatchEvent(Object.assign(new Event("message"), { data: { type: "trip-build" }, ports: [port] }));
        expect(port.postMessage).toHaveBeenCalledWith({ build: "v1" });
    });
});

describe("清除快取", () => {
    async function on() {
        const b = await browser();
        b.m.initOffline();
        await vi.waitFor(() => expect(b.m.offline.mode).toBe("on"));
        b.stores.delete("trip-app:old");
        await b.m.measureOffline();
        b.env.jobs.length = 0;
        return b;
    }

    it("顯示旅攜歸的檔案大小，重新下載時不刪除快取", async () => {
        const { m, env, stores, saved } = await on();
        expect(m.clearRow()).toMatchObject({ hint: "4.1 MB", disabled: false });
        const work = m.clearOffline();
        expect(m.clearRow().hint).toBe("下載中");
        await work;
        expect(env.jobs).toEqual(["refresh"]);
        expect(m.clearRow()).toMatchObject({ hint: "4.1 MB", note: "開啟離線使用後才會儲存。清除時會重新下載，不會刪除旅程" });
        expect([...stores.keys()].sort()).toEqual(["other-project", "trip-app:v1"]);
        expect([...saved.keys()]).toEqual(["trip-list", "trip-clock"]);
    });

    it.each([
        ["連不上網站", false, true],
        ["下載失敗", true, false],
    ])("%s時顯示訊息，保留原本的檔案", async (_, online, answer) => {
        const { m, env, stores } = await on();
        env.online = online;
        env.answer.refresh = answer;
        await m.clearOffline();
        expect(m.clearRow()).toMatchObject({ note: "無法下載最新版，已保留原本的檔案", hint: "4.1 MB", disabled: false });
        expect(env.jobs.includes("refresh")).toBe(online);
        expect(stores.has("trip-app:v1")).toBe(true);
    });

    it("沒有網路時不能按，恢復後可以按", async () => {
        const { m, env, network } = await on();
        network(false);
        expect(m.clearRow()).toMatchObject({ note: "連上網路後才能清除", hint: "4.1 MB", disabled: true });
        await m.clearOffline();
        expect(env.jobs).not.toContain("refresh");
        network(true);
        expect(m.clearRow()).toMatchObject({ note: "開啟離線使用後才會儲存。清除時會重新下載，不會刪除旅程", disabled: false });
        await m.clearOffline();
        expect(env.jobs).toContain("refresh");
    });

    it("打開時就沒有網路，也不能按", async () => {
        const { m, network } = await browser({ active: true });
        network(false);
        m.initOffline();
        await vi.waitFor(() => expect(m.offline.mode).toBe("on"));
        expect(m.clearRow()).toMatchObject({ note: "連上網路後才能清除", disabled: true });
    });

    it("離線使用關閉時不能按", async () => {
        const { m, env } = await on();
        m.toggleOffline();
        expect(m.clearRow()).toMatchObject({ hint: "0 MB", disabled: true });
        await m.clearOffline();
        expect(env.jobs).not.toContain("refresh");
    });
});
