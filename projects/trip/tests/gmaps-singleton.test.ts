import { describe, expect, it, vi } from "vitest";
import { createSharedMapManager, type LoadedMapLibs, type SharedMapHost } from "../src/lib/gmaps";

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
        Marker: vi.fn(),
        LatLngBounds: vi.fn(),
        SymbolPath: { CIRCLE: 0 },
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
