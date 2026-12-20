// 跨工具共用的基礎動畫工具（曲線與時間對應 tokens.css 的 --ease、--ease-time）：
//   reflow                              列表排序位移（animate:reflow）
//   popIn / popOut                      右欄浮窗水平滑入／滑出
//   sheetIn / sheetOut / scrimIn / scrimOut  手機底部面板與背景遮罩轉場
//   dockSlide                           畫面側邊懸浮目標滑入／滑出
//   revealCircle                        深淺主題切換的圓形擴散（View Transitions API）
//   slideIn / slideOut / slideAway / slideBack  手機頁面與日期水平滑動轉場
import { flushSync } from "svelte";
import { flip } from "svelte/animate";
import { easeTime, springEase, springOut } from "./spring";

export const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
// 曲線（CSS 的 linear()，不支援時退回 ease-out）、時間（毫秒）、「時間 曲線」（transition 用）
export const ease = () => {
    const s = cssVar("--ease", "");
    return s && typeof CSS !== "undefined" && CSS.supports("transition-timing-function", s) ? s : "cubic-bezier(0.2, 0, 0, 1)";
};
export const dur = () => (parseFloat(cssVar("--ease-time", "0.47s")) || 0.47) * 1000;
export const easeOf = () => `${cssVar("--ease-time", "0.47s")} ${ease()}`;
export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
// 手機原生合成曲線（對應 WebKit Core Animation 三次貝茲曲線，供底部面板、換頁、手機排序與側邊捷徑共用）
export const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

const reflowAnims = new WeakMap<Element, Animation>();

// 排序：列表的順序改變時，每一個項目從原本的位置滑到新的位置
//   用法：{#each items as it (it.id)}<div animate:reflow>…</div>{/each}
//   手機（.phone）改用原生兩端點 WAAPI 搭配 cubic-bezier，避免 Svelte flip 產生多組 60Hz 關鍵影格；電腦維持原本的 spring flip
export function reflow(node: Element, rects: { from: DOMRect; to: DOMRect }) {
    if (reducedMotion() || !rects.from.height || !rects.to.height) return { duration: 0 };
    if (!node.closest(".phone")) return flip(node, rects, { duration: easeTime(), easing: springEase });
    const prev = reflowAnims.get(node);
    if (prev) {
        prev.cancel();
        reflowAnims.delete(node);
    }
    const target = prev ? node.getBoundingClientRect() : rects.to;
    const dx = rects.from.left - target.left;
    const dy = rects.from.top - target.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return { duration: 0 };
    const anim = node.animate(
        [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
        ],
        { duration: dur(), easing: SHEET_EASE },
    );
    reflowAnims.set(node, anim);
    const clear = () => {
        if (reflowAnims.get(node) === anim) reflowAnims.delete(node);
    };
    anim.onfinish = clear;
    anim.oncancel = clear;
    return { duration: 0 };
}

function popSlide(node: HTMLElement, easing: (t: number) => number, out: boolean) {
    return () => {
        node.style.pointerEvents = out ? "none" : "";
        const fromX = out ? new DOMMatrix(getComputedStyle(node).transform).m41 || 0 : 0;
        if (out) for (const a of node.getAnimations()) a.cancel();
        if (reducedMotion()) return { duration: 0 };
        const w = node.offsetWidth + 16;
        return {
            duration: easeTime(),
            easing,
            css: (_t: number, u: number) => `transform: translate3d(${out ? fromX + (w - fromX) * u : u * w}px, 0, 0)`,
        };
    };
}

// ---- 電腦資訊浮窗：從右邊滑進來／往右滑出去（滑出中不擋點擊，純合成屬性）----
export const popIn = (node: HTMLElement) => popSlide(node, springEase, false);
export const popOut = (node: HTMLElement) => popSlide(node, springOut, true);

// ---- 手機底部面板（BottomSheet）：短距離上浮（40px）＋ 微縮放（0.97→1）＋ 淡入，搭配原生 Core Animation 曲線；手動拖移關閉維持跟手滑到底 ----
export const SHEET_IN_MS = 440;
export const SHEET_OUT_MS = 240;
const SHEET_LIFT = 40;
const SHEET_CLOSED_TR = `translate3d(0, ${SHEET_LIFT}px, 0) scale(0.97)`;

const sheetMotions = new WeakMap<HTMLElement, () => void>();
const snapPx = (v: number) => {
    const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
    return Math.round(v * dpr) / dpr;
};

export function cancelSheetMotion(node: HTMLElement | undefined) {
    if (!node) return;
    sheetMotions.get(node)?.();
    sheetMotions.delete(node);
}

function trackTransition(node: HTMLElement, prop: "transform" | "opacity", total: number, extraStop?: () => void) {
    let done = false;
    let timer = 0;
    const onEnd = (e: TransitionEvent) => {
        if (e.target === node && e.propertyName === prop) stop();
    };
    const stop = () => {
        if (done) return;
        done = true;
        extraStop?.();
        node.removeEventListener("transitionend", onEnd);
        clearTimeout(timer);
        node.style.transition = "";
        if (sheetMotions.get(node) === stop) sheetMotions.delete(node);
    };
    node.addEventListener("transitionend", onEnd);
    timer = window.setTimeout(stop, total + 80);
    sheetMotions.set(node, stop);
    return stop;
}

export function sheetIn(node: HTMLElement, opts: { fromTr: string | null; fromOp: number }) {
    cancelSheetMotion(node);
    node.style.pointerEvents = "";
    if (reducedMotion()) {
        node.style.transition = "";
        node.style.transform = "";
        node.style.opacity = "";
        return { duration: 0 };
    }
    if (opts.fromTr !== null) {
        node.style.transition = "none";
        node.style.transform = opts.fromTr === "none" ? "translate3d(0, 0, 0)" : opts.fromTr;
        node.style.opacity = String(Math.max(0, Math.min(1, opts.fromOp)));
        void node.offsetWidth;
        node.style.transition = `transform ${SHEET_IN_MS}ms ${SHEET_EASE}, opacity 320ms ${SHEET_EASE}`;
        node.style.transform = "translate3d(0, 0, 0) scale(1)";
        node.style.opacity = "1";
        trackTransition(node, "transform", SHEET_IN_MS);
        return { duration: SHEET_IN_MS };
    }
    // 首次開啟時先在目標下方 40px 完成一次排版與光柵化，下一個繪製幀再上浮淡入
    node.style.transition = "none";
    node.style.transform = SHEET_CLOSED_TR;
    node.style.opacity = "0";
    let raf1 = 0;
    let raf2 = 0;
    let stopTr: (() => void) | null = null;
    const cancel = () => {
        if (raf1) {
            cancelAnimationFrame(raf1);
            raf1 = 0;
        }
        if (raf2) {
            cancelAnimationFrame(raf2);
            raf2 = 0;
        }
        if (stopTr) {
            stopTr();
            stopTr = null;
        } else {
            node.style.transition = "";
        }
        if (sheetMotions.get(node) === cancel) sheetMotions.delete(node);
    };
    sheetMotions.set(node, cancel);
    raf1 = requestAnimationFrame(() => {
        raf1 = 0;
        raf2 = requestAnimationFrame(() => {
            raf2 = 0;
            if (!node.isConnected) return;
            node.style.transition = `transform ${SHEET_IN_MS}ms ${SHEET_EASE}, opacity 320ms ${SHEET_EASE}`;
            node.style.transform = "translate3d(0, 0, 0) scale(1)";
            node.style.opacity = "1";
            stopTr = trackTransition(node, "transform", SHEET_IN_MS);
            sheetMotions.set(node, cancel);
        });
    });
    return { duration: SHEET_IN_MS + 40 };
}

export function scrimIn(node: HTMLElement, opts: { fromOp: number; delayPaint?: boolean }) {
    cancelSheetMotion(node);
    node.style.pointerEvents = "";
    const from = Math.max(0, Math.min(1, opts.fromOp));
    if (reducedMotion() || 1 - from <= 0.01) {
        node.style.transition = "";
        node.style.opacity = "";
        return { duration: 0 };
    }
    const ms = 360;
    if (opts.delayPaint) {
        node.style.transition = "none";
        node.style.opacity = String(from);
        let raf1 = 0;
        let raf2 = 0;
        let stopTr: (() => void) | null = null;
        const cancel = () => {
            if (raf1) {
                cancelAnimationFrame(raf1);
                raf1 = 0;
            }
            if (raf2) {
                cancelAnimationFrame(raf2);
                raf2 = 0;
            }
            if (stopTr) {
                stopTr();
                stopTr = null;
            } else {
                node.style.transition = "";
            }
            if (sheetMotions.get(node) === cancel) sheetMotions.delete(node);
        };
        sheetMotions.set(node, cancel);
        raf1 = requestAnimationFrame(() => {
            raf1 = 0;
            raf2 = requestAnimationFrame(() => {
                raf2 = 0;
                if (!node.isConnected) return;
                node.style.transition = `opacity ${ms}ms ${SHEET_EASE}`;
                node.style.opacity = "1";
                stopTr = trackTransition(node, "opacity", ms);
                sheetMotions.set(node, cancel);
            });
        });
        return { duration: SHEET_IN_MS + 40 };
    }
    node.style.transition = "none";
    node.style.opacity = String(from);
    void node.offsetWidth;
    node.style.transition = `opacity ${ms}ms ${SHEET_EASE}`;
    node.style.opacity = "1";
    trackTransition(node, "opacity", ms);
    return { duration: ms };
}

export function sheetOut(node: HTMLElement, get: () => { from: number; to: number; v?: number; dragged?: boolean; tr?: string; op?: number }) {
    return () => {
        cancelSheetMotion(node);
        node.style.pointerEvents = "none";
        const { from, to, v = 0, dragged = false, tr = "none", op = 1 } = get();
        if (reducedMotion()) {
            node.style.transition = "none";
            node.style.opacity = "0";
            node.style.transform = dragged ? `translate3d(0, ${snapPx(to)}px, 0)` : SHEET_CLOSED_TR;
            return { duration: 0 };
        }
        if (!dragged) {
            node.style.transition = "none";
            node.style.transform = tr === "none" ? "translate3d(0, 0, 0)" : tr;
            node.style.opacity = String(Math.max(0, Math.min(1, op)));
            void node.offsetWidth;
            node.style.transition = `transform ${SHEET_OUT_MS}ms ${SHEET_EASE}, opacity ${SHEET_OUT_MS}ms ${SHEET_EASE}`;
            node.style.transform = SHEET_CLOSED_TR;
            node.style.opacity = "0";
            trackTransition(node, "transform", SHEET_OUT_MS);
            return { duration: SHEET_OUT_MS };
        }
        if (to <= from) {
            node.style.transition = "none";
            node.style.transform = `translate3d(0, ${snapPx(to)}px, 0)`;
            return { duration: 0 };
        }
        if (v > 200) {
            // 下甩帶速度時以同一條 0.35s 臨界阻尼 spring 公式延續手指速度滑到底部
            const w = (2 * Math.PI) / 0.35;
            const A = from - to;
            const B = v + w * A;
            const maxT = easeTime() / 1000;
            const yAt = (sec: number) => to + (A + B * sec) * Math.exp(-w * sec);
            let T = maxT;
            for (let s = 0.18; s <= maxT; s += 0.01) {
                if (yAt(s) >= to - 0.5) {
                    T = s;
                    break;
                }
            }
            const ms = Math.round(T * 1000);
            node.style.transition = "none";
            node.style.transform = `translate3d(0, ${snapPx(from)}px, 0)`;
            let raf = 0;
            const t0 = performance.now();
            const cancel = () => {
                if (raf) {
                    cancelAnimationFrame(raf);
                    raf = 0;
                }
                if (sheetMotions.get(node) === cancel) sheetMotions.delete(node);
            };
            const step = (now: number) => {
                const sec = (now - t0) / 1000;
                if (sec >= T || !node.isConnected) {
                    node.style.transform = `translate3d(0, ${snapPx(to)}px, 0)`;
                    cancel();
                    return;
                }
                const y = Math.min(to, Math.max(from, yAt(sec)));
                node.style.transform = `translate3d(0, ${snapPx(y)}px, 0)`;
                raf = requestAnimationFrame(step);
            };
            sheetMotions.set(node, cancel);
            raf = requestAnimationFrame(step);
            return { duration: ms };
        }
        node.style.transition = "none";
        node.style.transform = `translate3d(0, ${snapPx(from)}px, 0)`;
        void node.offsetWidth;
        node.style.transition = `transform ${SHEET_IN_MS}ms ${SHEET_EASE}`;
        node.style.transform = `translate3d(0, ${snapPx(to)}px, 0)`;
        trackTransition(node, "transform", SHEET_IN_MS);
        return { duration: SHEET_IN_MS };
    };
}

export function scrimOut(node: HTMLElement, get: () => number | { op: number; ms?: number }) {
    return () => {
        cancelSheetMotion(node);
        node.style.pointerEvents = "none";
        const val = get();
        const raw = typeof val === "number" ? val : val.op;
        const ms = typeof val === "number" ? SHEET_OUT_MS : (val.ms ?? SHEET_OUT_MS);
        const from = Math.max(0, Math.min(1, raw));
        if (reducedMotion() || from <= 0.01) {
            node.style.transition = "none";
            node.style.opacity = "0";
            return { duration: 0 };
        }
        node.style.transition = "none";
        node.style.opacity = String(from);
        void node.offsetWidth;
        node.style.transition = `opacity ${ms}ms ${SHEET_EASE}`;
        node.style.opacity = "0";
        trackTransition(node, "opacity", ms);
        return { duration: ms };
    };
}

// ---- 畫面側邊懸浮目標（DragDock 等）：從畫面側邊水平滑入／滑出（原生兩端點 cubic-bezier 曲線與預先光柵化）----
const DOCK_MS = 240;
const DOCK_SHIFT = 20;
const dockMotions = new WeakMap<HTMLElement, () => void>();

function cancelDock(node: HTMLElement) {
    dockMotions.get(node)?.();
    dockMotions.delete(node);
}

function clearDockStyle(node: HTMLElement) {
    node.style.transition = "";
    node.style.transform = "";
    node.style.opacity = "";
    node.style.willChange = "";
}

function trackDock(node: HTMLElement, total: number, onFinish: () => void, onCancel?: () => void) {
    let ended = false;
    let timer = 0;
    const detach = () => {
        node.removeEventListener("transitionend", onEnd);
        clearTimeout(timer);
        if (dockMotions.get(node) === abort) dockMotions.delete(node);
    };
    const onEnd = (e: TransitionEvent) => {
        if (e.target === node && e.propertyName === "transform") finish();
    };
    const finish = () => {
        if (ended) return;
        ended = true;
        detach();
        onFinish();
    };
    const abort = () => {
        if (ended) return;
        ended = true;
        detach();
        onCancel?.();
    };
    node.addEventListener("transitionend", onEnd);
    timer = window.setTimeout(finish, total + 80);
    dockMotions.set(node, abort);
    return abort;
}

export function dockSlide(node: HTMLElement, opts: { dir: number; out: boolean }) {
    const cs = getComputedStyle(node);
    const fromTr = cs.transform;
    const rawOp = parseFloat(cs.opacity);
    const fromOp = Math.max(0, Math.min(1, Number.isNaN(rawOp) ? 1 : rawOp));
    const wasActive = dockMotions.has(node);
    cancelDock(node);
    if (reducedMotion()) {
        if (opts.out) {
            node.style.transition = "none";
            node.style.opacity = "0";
        } else {
            clearDockStyle(node);
        }
        return { duration: 0 };
    }
    const edgeTr = `translate3d(${opts.dir * DOCK_SHIFT}px, -50%, 0)`;
    const restTr = "translate3d(0, -50%, 0)";
    if (opts.out) {
        if (fromOp <= 0.01) {
            node.style.transition = "none";
            node.style.opacity = "0";
            return { duration: 0 };
        }
        node.style.willChange = "transform, opacity";
        node.style.transition = "none";
        node.style.transform = fromTr === "none" ? restTr : fromTr;
        node.style.opacity = String(fromOp);
        void node.offsetWidth;
        node.style.transition = `transform ${DOCK_MS}ms ${SHEET_EASE}, opacity ${DOCK_MS}ms ${SHEET_EASE}`;
        node.style.transform = edgeTr;
        node.style.opacity = "0";
        trackDock(
            node,
            DOCK_MS,
            () => {},
            () => {
                node.style.transition = "";
            },
        );
        return { duration: DOCK_MS };
    }
    node.style.willChange = "transform, opacity";
    if (wasActive) {
        node.style.transition = "none";
        node.style.transform = fromTr === "none" ? edgeTr : fromTr;
        node.style.opacity = String(fromOp);
        void node.offsetWidth;
        node.style.transition = `transform ${DOCK_MS}ms ${SHEET_EASE}, opacity ${DOCK_MS}ms ${SHEET_EASE}`;
        node.style.transform = restTr;
        node.style.opacity = "1";
        trackDock(
            node,
            DOCK_MS,
            () => clearDockStyle(node),
            () => {
                node.style.transition = "";
            },
        );
        return { duration: DOCK_MS };
    }
    // 首次出現先在畫面邊緣外完成一次排版與光柵化，下一個繪製幀再滑入淡入
    node.style.transition = "none";
    node.style.transform = edgeTr;
    node.style.opacity = "0";
    let raf1 = 0;
    let raf2 = 0;
    let stopTr: (() => void) | null = null;
    const abort = () => {
        if (raf1) {
            cancelAnimationFrame(raf1);
            raf1 = 0;
        }
        if (raf2) {
            cancelAnimationFrame(raf2);
            raf2 = 0;
        }
        if (stopTr) {
            stopTr();
            stopTr = null;
        } else {
            node.style.transition = "";
        }
        if (dockMotions.get(node) === abort) dockMotions.delete(node);
    };
    dockMotions.set(node, abort);
    raf1 = requestAnimationFrame(() => {
        raf1 = 0;
        raf2 = requestAnimationFrame(() => {
            raf2 = 0;
            if (!node.isConnected) {
                if (dockMotions.get(node) === abort) dockMotions.delete(node);
                clearDockStyle(node);
                return;
            }
            node.style.transition = `transform ${DOCK_MS}ms ${SHEET_EASE}, opacity ${DOCK_MS}ms ${SHEET_EASE}`;
            node.style.transform = restTr;
            node.style.opacity = "1";
            stopTr = trackDock(
                node,
                DOCK_MS,
                () => {
                    stopTr = null;
                    if (dockMotions.get(node) === abort) dockMotions.delete(node);
                    clearDockStyle(node);
                },
                () => {
                    stopTr = null;
                    if (dockMotions.get(node) === abort) dockMotions.delete(node);
                    node.style.transition = "";
                },
            );
            dockMotions.set(node, abort);
        });
    });
    return { duration: DOCK_MS + 40 };
}

// ---- 深淺主題切換：從按下的元件往外擴散成圓形覆蓋全頁（View Transitions API）----
export function revealCircle(origin: Element | null | undefined, apply: () => void) {
    const root = document.documentElement;
    if (!document.startViewTransition || reducedMotion()) {
        apply();
        return;
    }
    // 圓心：按鈕中心（鍵盤操作時一樣對齊按鈕）；沒有來源元素時從右上角展開
    const btn = origin ? origin.getBoundingClientRect() : null;
    const x = btn ? btn.left + btn.width / 2 : innerWidth;
    const y = btn ? btn.top + btn.height / 2 : 0;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const t = document.startViewTransition(apply);
    t.ready.then(() => {
        root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
            { duration: dur(), easing: ease(), pseudoElement: "::view-transition-new(root)" },
        );
    }, (error) => {
        if (error.name !== "AbortError") throw error;
    });
}

function restoreLeavingSlots(node: HTMLElement) {
    for (const s of node.querySelectorAll<HTMLElement>("[data-leaving-slot]")) {
        s.removeAttribute("data-leaving-slot");
        s.setAttribute("data-drop-slot", "");
        s.style.visibility = "";
    }
}

function hideLeavingSlots(node: HTMLElement) {
    for (const s of node.querySelectorAll<HTMLElement>("[data-drop-slot]")) {
        s.removeAttribute("data-drop-slot");
        s.setAttribute("data-leaving-slot", "");
        s.style.visibility = "hidden";
    }
}

// ---- 手機換頁、換日期：短距離水平滑動（36px）搭配淡入淡出，原生兩端點 cubic-bezier 曲線與預先光柵化 ----
//   dir：1 往後（從右進、往左出），-1 往前（從左進、往右出），0 不滑
const SLIDE_SHIFT = 36;
export const SLIDE_IN_MS = 380;
const SLIDE_IN_OP_MS = 300;
export const SLIDE_OUT_MS = 280;

type SlideOutOpts = number | { dir: number; top?: number };

const slideMotions = new WeakMap<HTMLElement, () => void>();

function cancelSlide(node: HTMLElement) {
    slideMotions.get(node)?.();
    slideMotions.delete(node);
}

function clearSlideStyle(node: HTMLElement) {
    node.style.transition = "";
    node.style.transform = "";
    node.style.opacity = "";
    node.style.willChange = "";
    node.style.zIndex = "";
}

function trackSlide(node: HTMLElement, total: number, onFinish: () => void, onCancel?: () => void) {
    let ended = false;
    let timer = 0;
    const detach = () => {
        node.removeEventListener("transitionend", onEnd);
        clearTimeout(timer);
        if (slideMotions.get(node) === abort) slideMotions.delete(node);
    };
    const onEnd = (e: TransitionEvent) => {
        if (e.target === node && e.propertyName === "transform") finish();
    };
    const finish = () => {
        if (ended) return;
        ended = true;
        detach();
        onFinish();
    };
    const abort = () => {
        if (ended) return;
        ended = true;
        detach();
        onCancel?.();
    };
    node.addEventListener("transitionend", onEnd);
    timer = window.setTimeout(finish, total + 80);
    slideMotions.set(node, abort);
    return abort;
}

function runSlideEnter(node: HTMLElement, dir: number, fromLeave: boolean) {
    let fromTr = "none";
    let fromOp = 0;
    if (fromLeave) {
        const cs = getComputedStyle(node);
        fromTr = cs.transform;
        fromOp = Math.max(0, Math.min(1, parseFloat(cs.opacity) || 0));
    }
    cancelSlide(node);
    node.classList.remove("leaving", "off");
    node.style.top = "";
    node.style.pointerEvents = "";
    if (!dir || reducedMotion()) {
        clearSlideStyle(node);
        return 0;
    }
    node.style.willChange = "transform, opacity";
    node.style.zIndex = "1";
    if (fromLeave) {
        node.style.transition = "none";
        node.style.transform = fromTr === "none" ? `translate3d(${dir * SLIDE_SHIFT}px, 0, 0)` : fromTr;
        node.style.opacity = String(fromOp);
        void node.offsetWidth;
        node.style.transition = `transform ${SLIDE_IN_MS}ms ${SHEET_EASE}, opacity ${SLIDE_IN_OP_MS}ms ${SHEET_EASE}`;
        node.style.transform = "translate3d(0, 0, 0)";
        node.style.opacity = "1";
        trackSlide(
            node,
            SLIDE_IN_MS,
            () => clearSlideStyle(node),
            () => {
                node.style.transition = "";
            },
        );
        return SLIDE_IN_MS;
    }
    // 初次掛載或自 off 恢復時，先在目標旁 36px 處完成一次排版與光柵化，下一個繪製幀再滑入淡入
    node.style.transition = "none";
    node.style.transform = `translate3d(${dir * SLIDE_SHIFT}px, 0, 0)`;
    node.style.opacity = "0";
    let raf1 = 0;
    let raf2 = 0;
    let stopTr: (() => void) | null = null;
    const abort = () => {
        if (raf1) {
            cancelAnimationFrame(raf1);
            raf1 = 0;
        }
        if (raf2) {
            cancelAnimationFrame(raf2);
            raf2 = 0;
        }
        if (stopTr) {
            stopTr();
            stopTr = null;
        } else {
            node.style.transition = "";
        }
        if (slideMotions.get(node) === abort) slideMotions.delete(node);
    };
    slideMotions.set(node, abort);
    raf1 = requestAnimationFrame(() => {
        raf1 = 0;
        raf2 = requestAnimationFrame(() => {
            raf2 = 0;
            if (!node.isConnected) {
                if (slideMotions.get(node) === abort) slideMotions.delete(node);
                clearSlideStyle(node);
                return;
            }
            node.style.transition = `transform ${SLIDE_IN_MS}ms ${SHEET_EASE}, opacity ${SLIDE_IN_OP_MS}ms ${SHEET_EASE}`;
            node.style.transform = "translate3d(0, 0, 0)";
            node.style.opacity = "1";
            stopTr = trackSlide(
                node,
                SLIDE_IN_MS,
                () => {
                    stopTr = null;
                    if (slideMotions.get(node) === abort) slideMotions.delete(node);
                    clearSlideStyle(node);
                },
                () => {
                    stopTr = null;
                    if (slideMotions.get(node) === abort) slideMotions.delete(node);
                    node.style.transition = "";
                },
            );
            slideMotions.set(node, abort);
        });
    });
    return SLIDE_IN_MS + 40;
}

function runSlideLeave(node: HTMLElement, dir: number, top: number, onFinish?: () => void) {
    const cs = getComputedStyle(node);
    const fromTr = cs.transform;
    const rawOp = parseFloat(cs.opacity);
    const fromOp = Math.max(0, Math.min(1, Number.isNaN(rawOp) ? 1 : rawOp));
    cancelSlide(node);
    node.classList.add("leaving");
    node.classList.remove("page-in");
    node.style.top = top ? `${top}px` : "";
    node.style.pointerEvents = "none";
    if (!dir || reducedMotion() || fromOp <= 0.01) {
        node.style.transition = "none";
        node.style.opacity = "0";
        onFinish?.();
        return 0;
    }
    node.style.willChange = "transform, opacity";
    node.style.zIndex = "0";
    node.style.transition = "none";
    node.style.transform = fromTr === "none" ? "translate3d(0, 0, 0)" : fromTr;
    node.style.opacity = String(fromOp);
    void node.offsetWidth;
    node.style.transition = `transform ${SLIDE_OUT_MS}ms ${SHEET_EASE}, opacity ${SLIDE_OUT_MS}ms ${SHEET_EASE}`;
    node.style.transform = `translate3d(${-dir * SLIDE_SHIFT}px, 0, 0)`;
    node.style.opacity = "0";
    trackSlide(
        node,
        SLIDE_OUT_MS,
        () => {
            onFinish?.();
        },
        () => {
            node.style.transition = "";
        },
    );
    return SLIDE_OUT_MS;
}

export function slideIn(node: HTMLElement, dir: number) {
    const fromLeave = node.classList.contains("leaving");
    if (node.classList.contains("day-pane")) node.classList.add("page-in");
    restoreLeavingSlots(node);
    return { duration: runSlideEnter(node, dir, fromLeave) };
}

export function slideOut(node: HTMLElement, opts: SlideOutOpts | (() => SlideOutOpts)) {
    return () => {
        const resolved = typeof opts === "function" ? opts() : opts;
        const dir = typeof resolved === "number" ? resolved : resolved.dir;
        const top = typeof resolved === "number" ? 0 : (resolved.top ?? 0);
        hideLeavingSlots(node);
        return { duration: runSlideLeave(node, dir, top) };
    };
}

// 拖移中的頁面（keepPool / keepTrip 留在 DOM 裡）：切出去和切回來時用同一條曲線水平滑動搭配淡入淡出
export function slideAway(node: HTMLElement, dir: number, top: number, onDone: () => void) {
    hideLeavingSlots(node);
    if (!dir || reducedMotion()) {
        cancelSlide(node);
        node.classList.remove("leaving");
        node.style.top = "";
        node.style.pointerEvents = "";
        clearSlideStyle(node);
        onDone();
        return;
    }
    runSlideLeave(node, dir, top, () => {
        flushSync(onDone);
        node.classList.remove("leaving");
        node.style.top = "";
        node.style.pointerEvents = "";
        clearSlideStyle(node);
    });
}

export function slideBack(node: HTMLElement, dir: number) {
    const fromLeave = node.classList.contains("leaving");
    restoreLeavingSlots(node);
    runSlideEnter(node, dir, fromLeave);
}
