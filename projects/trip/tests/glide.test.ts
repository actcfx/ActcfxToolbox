import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { glide } from "../../../packages/shared/ui/glide";
import { FAST_MS } from "../../../packages/shared/ui/motion";

// 測試環境沒有瀏覽器，所以用最少的假元素記錄滑塊和 data-glide 的順序。
// 真正的顏色和畫面由 tests/design/glide-mask.cjs 檢查。
type Fake = ReturnType<typeof fakeElement>;

let reduced = false;
let changed: (list: unknown[]) => void = () => {};
let log: string[] = [];

function fakeElement(left = 0) {
    const style: Record<string, unknown> = { setProperty: () => {} };
    return {
        style,
        left,
        parentElement: null as unknown,
        clientLeft: 0,
        clientTop: 0,
        scrollLeft: 0,
        scrollTop: 0,
        setAttribute: () => {},
        remove: () => {},
        getBoundingClientRect: () => ({ left, top: 0, width: 50, height: 32 }),
    };
}

function setup(opts: { mask?: boolean } | undefined, nodeLeft = 0) {
    const pill = fakeElement();
    let selected: Fake | null = fakeElement(0);
    // 滑塊的透明度和 data-glide 每次改變都記下來
    let opacity = "";
    Object.defineProperty(pill.style, "opacity", {
        get: () => opacity,
        set: (v: string) => {
            if (v !== opacity) log.push(`pill ${v}`);
            opacity = v;
        },
    });
    const dataset = new Proxy({} as Record<string, string>, {
        set: (o, k: string, v: string) => {
            if (o[k] !== v) log.push(`state ${v}`);
            o[k] = v;
            return true;
        },
        deleteProperty: (o, k: string) => {
            if (k in o) log.push("state none");
            return delete o[k];
        },
    });
    const node = {
        ...fakeElement(nodeLeft),
        dataset,
        get offsetWidth() {
            log.push("layout");
            return 200;
        },
        prepend: (e: Fake) => (e.parentElement = node),
        querySelector: () => selected,
        querySelectorAll: () => [],
        contains: () => true,
    };
    vi.stubGlobal("document", { createElement: () => pill });
    const action = glide(node as unknown as HTMLElement, opts);
    const select = (left: number | null) => {
        selected = left === null ? null : fakeElement(left);
        changed([{ type: "attributes" }]);
    };
    const start = opacity;
    log = [];
    return { action, dataset, pill, select, start };
}

beforeEach(() => {
    reduced = false;
    log = [];
    vi.useFakeTimers();
    vi.stubGlobal("getComputedStyle", () => ({ position: "relative", borderRadius: "8px", getPropertyValue: () => "" }));
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
    vi.stubGlobal("window", { setTimeout, clearTimeout, matchMedia: () => ({ matches: reduced }) });
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("MutationObserver", class {
        constructor(fn: typeof changed) {
            changed = fn;
        }
        observe() {}
        disconnect() {}
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("glide with mask", () => {
    it("hides the pill at rest", () => {
        const { dataset, start } = setup({ mask: true });
        expect(start).toBe("0");
        expect(dataset.glide).toBeUndefined();
    });

    it("covers the old button, moves, then gives the mark to the new button", () => {
        const { pill, select } = setup({ mask: true });
        select(120);
        expect(log).toEqual(["state run", "pill 1"]);
        expect(pill.style.transform).toBe("translate3d(120px, 0px, 0)");
        vi.advanceTimersByTime(FAST_MS);
        expect(log).toHaveLength(2);
        vi.advanceTimersByTime(40);
        // 先算好沒有 transition 的底色，再拿掉 data-glide
        expect(log).toEqual(["state run", "pill 1", "state end", "pill 0", "layout", "state none"]);
    });

    it("stays in the glide when another button is selected on the way", () => {
        const { select } = setup({ mask: true });
        select(120);
        vi.advanceTimersByTime(200);
        select(60);
        vi.advanceTimersByTime(FAST_MS);
        expect(log).toEqual(["state run", "pill 1"]);
        vi.advanceTimersByTime(40);
        expect(log.at(-1)).toBe("state none");
    });

    it("changes the mark at once with reduced motion", () => {
        reduced = true;
        const { dataset, pill, select } = setup({ mask: true });
        select(120);
        expect(log).toEqual(["state end", "layout", "state none"]);
        expect(pill.style.opacity).toBe("0");
        expect(dataset.glide).toBeUndefined();
    });

    it("clears the state when nothing is selected or the action is removed", () => {
        const a = setup({ mask: true });
        a.select(120);
        a.select(null);
        expect(a.dataset.glide).toBeUndefined();
        expect(a.pill.style.opacity).toBe("0");
        const b = setup({ mask: true });
        b.select(120);
        b.action.destroy();
        expect(b.dataset.glide).toBeUndefined();
        vi.advanceTimersByTime(FAST_MS * 2);
        expect(b.dataset.glide).toBeUndefined();
    });
});

describe("glide on a scaled screen", () => {
    it("rounds half a pixel up like the browser, also with a floating-point error", () => {
        vi.stubGlobal("devicePixelRatio", 1.25);
        const { pill, select } = setup({ mask: true });
        // 14.5 個螢幕像素，瀏覽器畫在第 15 個
        select(91.6 - 80);
        expect(pill.style.transform).toBe("translate3d(12px, 0px, 0)");
    });

    it("aligns the button and the row to pixels before it subtracts them", () => {
        vi.stubGlobal("devicePixelRatio", 1.5);
        // 外層在 0.4、按鈕在 16.6 個螢幕像素，瀏覽器畫在第 0 和第 17 個，所以距離是 17，不是 16.2
        const { pill, select } = setup({ mask: true }, 0.4 / 1.5);
        select(16.6 / 1.5);
        expect(pill.style.transform).toBe(`translate3d(${17 / 1.5}px, 0px, 0)`);
    });

    it("unscales coordinates and size inside a CSS-scaled container such as BottomSheet", () => {
        vi.stubGlobal("devicePixelRatio", 1);
        const scale = 0.97;
        const pill = fakeElement();
        const selected = {
            ...fakeElement(0),
            getBoundingClientRect: () => ({
                left: 16 + 121 * scale,
                top: 100 + 4 * scale,
                width: 115 * scale,
                height: 36 * scale,
            }),
        };
        const dataset: Record<string, string> = {};
        const node = {
            ...fakeElement(16),
            clientWidth: 358,
            clientHeight: 44,
            dataset,
            offsetWidth: 358,
            prepend: (e: Fake) => (e.parentElement = node),
            querySelector: () => selected,
            querySelectorAll: () => [],
            contains: () => true,
            getBoundingClientRect: () => ({
                left: 16,
                top: 100,
                width: 358 * scale,
                height: 44 * scale,
            }),
        };
        vi.stubGlobal("document", { createElement: () => pill });
        vi.stubGlobal("getComputedStyle", () => ({
            position: "relative",
            borderRadius: "8px",
            borderLeftWidth: "0px",
            borderRightWidth: "0px",
            borderTopWidth: "0px",
            borderBottomWidth: "0px",
            getPropertyValue: () => "",
        }));
        glide(node as unknown as HTMLElement);
        expect(pill.style.transform).toBe("translate3d(121px, 4px, 0)");
        expect(pill.style.width).toBe("115px");
        expect(pill.style.height).toBe("36px");
    });
});

describe("glide without mask", () => {
    it("always shows the pill and never sets a state", () => {
        const { dataset, select, start } = setup(undefined);
        expect(start).toBe("1");
        select(120);
        vi.advanceTimersByTime(FAST_MS * 2);
        expect(log).toEqual([]);
        expect(dataset.glide).toBeUndefined();
    });
});
