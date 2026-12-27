import { describe, expect, it, vi } from "vitest";
import { createPinLayer, createSharedMapManager, type LoadedMapLibs, type SharedMapHost } from "../src/lib/gmaps";

interface FakeEl {
    style: { width: string; height: string };
    parentElement: FakeHost | null;
    remove: () => void;
}

interface FakeHost extends SharedMapHost {
    children: FakeEl[];
    isConnected: boolean;
}

function createFakeHost(isConnected = true): FakeHost {
    const host: FakeHost = {
        children: [],
        isConnected,
        replaceChildren(...nodes: Node[]) {
            for (const old of host.children) {
                if (old.parentElement === host) old.parentElement = null;
            }
            host.children = [];
            for (const node of nodes) {
                const el = node as unknown as FakeEl;
                if (el.parentElement && el.parentElement !== host) {
                    el.parentElement.children = el.parentElement.children.filter((c) => c !== el);
                }
                el.parentElement = host;
                host.children.push(el);
            }
        },
    };
    return host;
}

function createFakeEl(): FakeEl {
    const el: FakeEl = {
        style: { width: "", height: "" },
        parentElement: null,
        remove() {
            if (!el.parentElement) return;
            const parent = el.parentElement;
            parent.children = parent.children.filter((c) => c !== el);
            el.parentElement = null;
        },
    };
    return el;
}

function createFakeLibs() {
    const setOptions = vi.fn();
    const mapInstances: { el: unknown; opts: unknown }[] = [];
    const MapCtor = vi.fn(function (this: { setOptions: typeof setOptions }, el: unknown, opts: unknown) {
        mapInstances.push({ el, opts });
        this.setOptions = setOptions;
    });
    const libs = {
        Map: MapCtor,
        Polyline: vi.fn(),
        OverlayView: vi.fn(),
        LatLngBounds: vi.fn(),
        ColorScheme: { DARK: "DARK", LIGHT: "LIGHT" },
    } as unknown as LoadedMapLibs;
    return { libs, MapCtor, setOptions, mapInstances };
}

describe("createSharedMapManager", () => {
    it("reuses a single google.maps.Map instance across multiple hosts", async () => {
        const { libs, MapCtor, setOptions } = createFakeLibs();
        const triggerResize = vi.fn();
        const manager = createSharedMapManager({
            loadLibraries: vi.fn(async () => libs),
            createElement: () => createFakeEl() as unknown as HTMLDivElement,
            triggerResize,
            observeError: () => () => {},
            installAuthHook: () => {},
        });

        const hosts = [createFakeHost(), createFakeHost(), createFakeHost(), createFakeHost(), createFakeHost(), createFakeHost()];
        const firstHandle = await manager.acquire(hosts[0], { center: { lat: 35.7, lng: 139.8 }, compact: false, dark: true });
        expect(firstHandle).not.toBeNull();
        expect(MapCtor).toHaveBeenCalledTimes(1);
        expect(hosts[0].children).toEqual([firstHandle!.el as unknown as FakeEl]);

        let prev = firstHandle!;
        for (let i = 1; i < hosts.length; i++) {
            const next = await manager.acquire(hosts[i], { center: { lat: 35.7 + i * 0.01, lng: 139.8 }, compact: i % 2 === 1 });
            expect(next).not.toBeNull();
            expect(next!.map).toBe(prev.map);
            expect(next!.el).toBe(prev.el);
            expect(hosts[i].children).toEqual([next!.el as unknown as FakeEl]);
            expect(hosts[i - 1].children).toEqual([]);
            prev = next!;
        }

        expect(MapCtor).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledTimes(hosts.length - 1);
        expect(triggerResize).toHaveBeenCalledTimes(hosts.length - 1);
    });

    it("guards ownership so a stale release from host A does not detach host B", async () => {
        const { libs } = createFakeLibs();
        const manager = createSharedMapManager({
            loadLibraries: vi.fn(async () => libs),
            createElement: () => createFakeEl() as unknown as HTMLDivElement,
            triggerResize: () => {},
            observeError: () => () => {},
            installAuthHook: () => {},
        });

        const hostA = createFakeHost();
        const hostB = createFakeHost();
        const handleA = await manager.acquire(hostA, { center: { lat: 35.7, lng: 139.8 } });
        const handleB = await manager.acquire(hostB, { center: { lat: 35.8, lng: 139.9 } });

        handleA!.release();
        expect(hostB.children).toHaveLength(1);
        expect(hostB.children[0]).toBe(handleB!.el as unknown as FakeEl);

        handleB!.release();
        expect(hostB.children).toEqual([]);
    });

    it("handles concurrent initial acquire calls by creating only one Map for the latest caller", async () => {
        const { libs, MapCtor } = createFakeLibs();
        let resolveLibs!: (value: LoadedMapLibs) => void;
        const sharedPromise = new Promise<LoadedMapLibs>((resolve) => {
            resolveLibs = resolve;
        });
        const loadLibraries = vi.fn(() => sharedPromise);
        const manager = createSharedMapManager({
            loadLibraries,
            createElement: () => createFakeEl() as unknown as HTMLDivElement,
            triggerResize: () => {},
            observeError: () => () => {},
            installAuthHook: () => {},
        });

        const hostA = createFakeHost();
        const hostB = createFakeHost();
        const pendingA = manager.acquire(hostA, { center: { lat: 35.7, lng: 139.8 } });
        const pendingB = manager.acquire(hostB, { center: { lat: 35.8, lng: 139.9 } });

        resolveLibs(libs);
        const [resultA, resultB] = await Promise.all([pendingA, pendingB]);

        expect(resultA).toBeNull();
        expect(resultB).not.toBeNull();
        expect(MapCtor).toHaveBeenCalledTimes(1);
        expect(hostA.children).toEqual([]);
        expect(hostB.children).toHaveLength(1);
    });

    it("does not instantiate Map when acquire is cancelled", async () => {
        const { libs, MapCtor } = createFakeLibs();
        let cancelled = false;
        let resolveLibs!: (value: LoadedMapLibs) => void;
        const sharedPromise = new Promise<LoadedMapLibs>((resolve) => {
            resolveLibs = resolve;
        });
        const loadLibraries = vi.fn(() => sharedPromise);
        const manager = createSharedMapManager({
            loadLibraries,
            createElement: () => createFakeEl() as unknown as HTMLDivElement,
            triggerResize: () => {},
            observeError: () => () => {},
            installAuthHook: () => {},
        });

        const host = createFakeHost();
        const pending = manager.acquire(host, {
            center: { lat: 35.7, lng: 139.8 },
            isCancelled: () => cancelled,
        });
        cancelled = true;
        resolveLibs(libs);

        const result = await pending;
        expect(result).toBeNull();
        expect(MapCtor).not.toHaveBeenCalled();

        const skipped = await manager.acquire(host, {
            center: { lat: 35.7, lng: 139.8 },
            isCancelled: () => true,
        });
        expect(skipped).toBeNull();
        expect(MapCtor).not.toHaveBeenCalled();
    });

    it("falls back on gm_authFailure, detaches element, notifies listeners, and rejects future acquires", async () => {
        const { libs, MapCtor } = createFakeLibs();
        let triggerAuthFailure: (() => void) | undefined;
        const manager = createSharedMapManager({
            loadLibraries: vi.fn(async () => libs),
            createElement: () => createFakeEl() as unknown as HTMLDivElement,
            triggerResize: () => {},
            observeError: () => () => {},
            installAuthHook: (onFail) => {
                triggerAuthFailure = onFail;
            },
        });

        const host = createFakeHost();
        const listener = vi.fn();
        manager.onAuthFailure(listener);
        await manager.acquire(host, { center: { lat: 35.7, lng: 139.8 } });
        expect(host.children).toHaveLength(1);
        expect(manager.isAuthFailed()).toBe(false);

        triggerAuthFailure?.();
        expect(manager.isAuthFailed()).toBe(true);
        expect(host.children).toEqual([]);
        expect(listener).toHaveBeenCalledTimes(1);

        const lateListener = vi.fn();
        manager.onAuthFailure(lateListener);
        expect(lateListener).toHaveBeenCalledTimes(1);

        await expect(manager.acquire(createFakeHost(), { center: { lat: 35.7, lng: 139.8 } })).rejects.toThrow(
            "Google Maps unavailable",
        );
        expect(MapCtor).toHaveBeenCalledTimes(1);
    });

    it("triggers fallback state when the error DOM observer detects .gm-err-container", async () => {
        const { libs, MapCtor } = createFakeLibs();
        let triggerDomError: (() => void) | undefined;
        const disconnect = vi.fn();
        const manager = createSharedMapManager({
            loadLibraries: vi.fn(async () => libs),
            createElement: () => createFakeEl() as unknown as HTMLDivElement,
            triggerResize: () => {},
            observeError: (_el, onError) => {
                triggerDomError = onError;
                return disconnect;
            },
            installAuthHook: () => {},
        });

        const host = createFakeHost();
        const listener = vi.fn();
        manager.onAuthFailure(listener);
        await manager.acquire(host, { center: { lat: 35.7, lng: 139.8 } });

        triggerDomError?.();
        expect(manager.isAuthFailed()).toBe(true);
        expect(disconnect).toHaveBeenCalledTimes(1);
        expect(host.children).toEqual([]);
        expect(listener).toHaveBeenCalledTimes(1);
        await expect(manager.acquire(createFakeHost(), { center: { lat: 35.7, lng: 139.8 } })).rejects.toThrow(
            "Google Maps unavailable",
        );
        expect(MapCtor).toHaveBeenCalledTimes(1);
    });
});

describe("createPinLayer", () => {
    type Stop = { id: string; lat: number; lng: number };
    type Pixel = { x: number; y: number } | null;

    /** 假的地圖：view 決定經緯度怎麼換成像素；ready 之前 API 還沒呼叫 onAdd() */
    function setup() {
        const view = { scale: 1, x: 0, y: 0, hasSize: true };
        const views: Overlay[] = [];
        const blocked: unknown[] = [];
        const project = vi.fn((p: { lat: number; lng: number }): Pixel => (view.hasSize ? { x: p.lng * view.scale + view.x, y: -p.lat * view.scale + view.y } : null));
        class Overlay {
            map: unknown = null;
            attached = false;
            static preventMapHitsFrom(el: unknown) {
                blocked.push(el);
            }
            constructor() {
                views.push(this);
            }
            setMap(map: unknown) {
                this.map = map;
            }
            getPanes() {
                return this.attached ? { overlayMouseTarget: { append: () => el.appended++ } } : null;
            }
            getProjection() {
                return this.attached ? { fromLatLngToDivPixel: project } : undefined;
            }
            onAdd() {}
            draw() {}
            onRemove() {}
        }
        const el = { style: { left: "", top: "" }, appended: 0, removed: 0, remove: () => el.removed++ };
        const map = {};
        const placed: { stop: Stop; x: number; y: number }[][] = [];
        const layer = createPinLayer<Stop>(
            { OverlayView: Overlay } as unknown as LoadedMapLibs,
            map as google.maps.Map,
            el as unknown as HTMLElement,
            (pins) => placed.push(pins),
        );
        const attach = () => {
            views[0].attached = true;
            views[0].onAdd();
            views[0].draw();
        };
        return { view, views, blocked, project, el, map, placed, layer, attach, draw: () => views[0].draw() };
    }
    const A: Stop = { id: "a", lat: -10, lng: 10 };
    const C: Stop = { id: "c", lat: -20, lng: 40 };

    it("waits for the map, then places the pins relative to the first one", () => {
        const t = setup();
        t.layer.update([A, C]);
        expect(t.placed).toEqual([]);
        t.attach();
        expect(t.views).toHaveLength(1);
        expect(t.views[0].map).toBe(t.map);
        expect(t.blocked).toEqual([t.el]);
        expect(t.el.appended).toBe(1);
        expect(t.el.style).toEqual({ left: "10px", top: "10px" });
        expect(t.placed).toEqual([[{ stop: A, x: 0, y: 0 }, { stop: C, x: 30, y: 10 }]]);
    });

    it("moves only the element on a pan, and places the pins again after a zoom", () => {
        const t = setup();
        t.layer.update([A, C]);
        t.attach();
        for (let i = 1; i <= 20; i++) {
            t.view.x = i * 7.3;
            t.view.y = -i * 3.1;
            t.draw();
        }
        expect(t.placed).toHaveLength(1);
        expect(parseFloat(t.el.style.left)).toBeCloseTo(156);
        expect(parseFloat(t.el.style.top)).toBeCloseTo(-52);

        t.view.scale = 2;
        t.draw();
        expect(t.placed).toHaveLength(2);
        expect(t.placed[1].map((p) => [p.x, p.y])).toEqual([[0, 0], [60, 20]]);
        t.draw();
        expect(t.placed).toHaveLength(2);
    });

    it("small zoom steps add up instead of leaving the pins behind", () => {
        const t = setup();
        t.layer.update([A, C]);
        t.attach();
        for (let i = 1; i <= 100; i++) {
            t.view.scale = 1 + i / 100;
            t.draw();
            const c = t.placed.at(-1)![1];
            expect(Math.abs(c.x - 30 * t.view.scale)).toBeLessThanOrEqual(1);
        }
    });

    it("replaces the places without adding the element again", () => {
        const t = setup();
        t.layer.update([A, C]);
        t.attach();
        const same = { ...A };
        t.layer.update([same]);
        expect(t.placed.at(-1)).toEqual([{ stop: same, x: 0, y: 0 }]);
        expect(t.placed.at(-1)![0].stop).toBe(same);
        t.layer.update([]);
        expect(t.placed.at(-1)).toEqual([]);
        expect(t.el.appended).toBe(1);
    });

    it("keeps the last positions while the projection returns null, and catches up on the next draw", () => {
        const t = setup();
        t.layer.update([A]);
        t.attach();
        t.view.hasSize = false;
        t.layer.update([A, C]);
        t.draw();
        expect(t.placed).toHaveLength(1);
        t.view.hasSize = true;
        t.draw();
        expect(t.placed.at(-1)!.map((p) => p.stop.id)).toEqual(["a", "c"]);
    });

    it("removes the overlay and the element, and ignores later calls from the map", () => {
        const t = setup();
        t.layer.update([A]);
        t.layer.remove();
        expect(t.views[0].map).toBeNull();
        expect(t.el.removed).toBe(1);
        // setMap(null) 之前排定的 onAdd() 可能比較晚到
        t.attach();
        t.layer.update([A, C]);
        expect(t.el.appended).toBe(0);
        expect(t.placed).toEqual([]);
    });
});
