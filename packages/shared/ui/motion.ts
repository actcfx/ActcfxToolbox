// 跨工具共用的基礎動畫工具（曲線與時間的規則在 docs/DESIGN.md 第 7 節）：
//   reflow                              列表排序位移（animate:reflow）
//   popSlide                            右欄浮窗水平滑入／滑出（transition:popSlide）
//   sheetIn / sheetOut / scrimIn / scrimOut  手機底部面板與背景遮罩轉場
//   dockSlide                           畫面側邊懸浮目標滑入／滑出
//   revealCircle                        深淺主題切換的圓形擴散（View Transitions API）
//   slideIn / slideOut / slideAway / slideBack  手機頁面與日期水平滑動轉場
//   fadeZoom                            選單與對話框原地縮放淡入／淡出（transition:fadeZoom）
//   settle                              同一頁在檢視和編輯之間切換時，留下來的內容滑到新的位置
//   swapLabel                           按鈕文字改變時，新文字從下方進入；回到原本的文字時從上方進入
import { flushSync } from "svelte";
import { flip } from "svelte/animate";
import { SETTLE_MS } from "./spring";

export const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
// 標準曲線（transitions.dev）：SMOOTH_OUT 是預設，SWAP_EASE 只用在同一個位置的內容替換；和 tokens.css 的 --ease-smooth-out、--ease-in-out 相同
const SMOOTH_OUT_POINTS = [0.22, 1, 0.36, 1] as const;
export const SMOOTH_OUT = `cubic-bezier(${SMOOTH_OUT_POINTS.join(", ")})`;
export const SWAP_EASE = "ease-in-out";
// 全部動畫的時間倍數：改這個數字就能一起調快或調慢（和 tokens.css 的 --motion-scale 相同，單元測試會檢查）
export const MOTION_SCALE = 1.5;
export const scaleMs = (ms: number) => Math.round(ms * MOTION_SCALE);
// 標準時間（基準值是 transitions.dev 的 --duration-*，再乘上 MOTION_SCALE）：QUICK_MS 用在滑過、關閉和文字替換；FAST_MS 用在選單和對話框開啟、滑動底色、換頁和淡入淡出；
//   MEDIUM_MS 用在關閉浮窗；SLOW_MS 用在開啟浮窗和底部面板、切換主題
//   MOVE_MS 用在排序和拖移卡片（transitions.dev 的表格排序 --tsort-dur）
export const QUICK_MS = scaleMs(150);
export const FAST_MS = scaleMs(250);
export const MEDIUM_MS = scaleMs(350);
export const SLOW_MS = scaleMs(400);
export const MOVE_MS = scaleMs(300);

// 把 cubic-bezier 寫成 0～1 的函式（給 Svelte 的 transition 用）：用二分法找出時間 p 對應的曲線參數
function bezier([x1, y1, x2, y2]: readonly [number, number, number, number]) {
    const at = (a: number, b: number, u: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
    return (p: number) => {
        if (p <= 0 || p >= 1) return Math.min(1, Math.max(0, p));
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 20; i++) {
            const mid = (lo + hi) / 2;
            if (at(x1, x2, mid) < p) lo = mid;
            else hi = mid;
        }
        return at(y1, y2, (lo + hi) / 2);
    };
}
export const smoothOut = bezier(SMOOTH_OUT_POINTS);

const reflowAnims = new WeakMap<Element, Animation>();

// 排序：列表的順序改變時，每一個項目從原本的位置滑到新的位置
//   用法：{#each items as it (it.id)}<div animate:reflow>…</div>{/each}
//   手機（.phone）改用原生兩端點 WAAPI 搭配 cubic-bezier，避免 Svelte flip 產生多組 60Hz 關鍵影格；電腦用 Svelte flip
export function reflow(node: Element, rects: { from: DOMRect; to: DOMRect }) {
    if (reducedMotion() || !rects.from.height || !rects.to.height) return { duration: 0 };
    if (!node.closest(".phone")) return flip(node, rects, { duration: MOVE_MS, easing: smoothOut });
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
        { duration: MOVE_MS, easing: SMOOTH_OUT },
    );
    reflowAnims.set(node, anim);
    const clear = () => {
        if (reflowAnims.get(node) === anim) reflowAnims.delete(node);
    };
    anim.onfinish = clear;
    anim.oncancel = clear;
    return { duration: 0 };
}

// ---- 同一頁在檢視和編輯之間切換：留下來的內容從原本的位置滑到新的位置，新出現的內容跟著打開的空間出現 ----
//   新的內容切到「下面那一塊目前的上緣」：和那一塊用同一條曲線、同樣的時間，所以中間不會有空白，也不會重疊
//   root 裡要一起移動的元素加上 data-keep="名稱"，兩種狀態用同一個名稱；change 是切換狀態的程式
//   data-text：這個元素是一段會變成欄位的文字，用文字（不是欄位的框）對齊，所以字不會跳動，欄位的底色另外淡入；靠右的欄位用字的實際寬度計算
//   data-after：新出現的分隔符號（例如時間中間的 –），等相鄰文字歸位後再淡入
//   已經往下捲動時，畫面最上面的那一塊留在原地（內容變長或變短都由捲動位置吸收）；root 的 scroll-margin-top 是上面固定住的區塊的高度
const settling = new WeakMap<Element, Animation>();
export function settle(root: HTMLElement | undefined, change: () => void) {
    if (!root) return change();
    const kept = () => new Map([...root.querySelectorAll<HTMLElement>("[data-keep]")].map((el) => [el.dataset.keep!, el]));
    // 靠右的輸入框：第一個字和輸入框左邊的距離
    const indent = (el: HTMLElement) => {
        const css = getComputedStyle(el);
        if (!(el instanceof HTMLInputElement) || css.textAlign !== "right") return parseFloat(css.paddingLeft);
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
        return Math.max(0, el.clientWidth - pen.measureText(el.value || el.placeholder).width);
    };
    // 對齊用的點：一般元素是左上角，文字是第一個字的左邊和垂直的中間
    const spot = (el: HTMLElement) => {
        const text = "text" in el.dataset;
        const at = (text && el.querySelector<HTMLElement>("input, textarea, [aria-haspopup]")) || el;
        const r = at.getBoundingClientRect();
        return { left: r.left + (text ? indent(at) : 0), top: text ? (r.top + r.bottom) / 2 : r.top, height: r.height, y: r.top, bottom: r.bottom, field: at !== el };
    };
    const old = kept();
    const before = new Map([...old].map(([k, el]) => [k, spot(el)]));
    let scroller = root.parentElement;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    flushSync(change);
    const now = kept();
    for (const el of now.values()) settling.get(el)?.cancel();
    if (scroller?.scrollTop) {
        const edge = scroller.getBoundingClientRect().top + parseFloat(getComputedStyle(root).scrollMarginTop);
        const anchor = [...before].find(([k, r]) => r.top >= edge && r.height && now.has(k));
        if (anchor) scroller.scrollTop += spot(now.get(anchor[0])!).top - anchor[1].top;
    }
    if (reducedMotion()) return;
    // 只有檢視時才有的文字（例如預約標籤）：和前一個標籤一起移動並淡出、淡入，不會突然消失，也不會和它重疊
    const beside = (el: Element) => (el.previousElementSibling as HTMLElement | null)?.dataset.keep ?? "";
    const box = root.getBoundingClientRect();
    for (const [k, el] of old) {
        const from = before.get(k)!;
        if (now.has(k) || from.field || !("text" in el.dataset)) continue;
        const [a, z] = [before.get(beside(el)), now.get(beside(el))];
        const to = a && z ? spot(z) : null;
        const ghost = el.cloneNode(true) as HTMLElement;
        delete ghost.dataset.keep;
        ghost.inert = true;
        Object.assign(ghost.style, { position: "absolute", left: `${from.left - box.left}px`, top: `${from.y - box.top}px` });
        root.append(ghost);
        const drop = () => ghost.remove();
        ghost.animate({ opacity: [1, 0] }, { duration: QUICK_MS, easing: SMOOTH_OUT, fill: "forwards" });
        ghost.animate({ transform: ["translate3d(0, 0, 0)", to ? `translate3d(${to.left - a!.left}px, ${to.top - a!.top}px, 0)` : "translate3d(0, 0, 0)"] }, { duration: MEDIUM_MS, easing: SMOOTH_OUT, fill: "forwards" }).finished.then(drop, drop);
    }
    const moves = new Map<Element, [number, number]>();
    const after = new Map([...now].map(([k, el]) => [k, spot(el)]));
    const order = [...now];
    const ease = { duration: MEDIUM_MS, easing: SMOOTH_OUT };
    for (const [i, [k, el]] of order.entries()) {
        const from = before.get(k);
        const to = after.get(k)!;
        const outer = el.parentElement?.closest("[data-keep]");
        const [ox, oy] = (outer && moves.get(outer)) || [0, 0];
        const dx = from ? from.left - to.left : ox;
        const dy = from ? from.top - to.top : oy;
        moves.set(el, [dx, dy]);
        const [x, y] = [dx - ox, dy - oy];
        if (!from) {
            // 外層也是新的：跟著外層一起出現
            if (outer && !before.has((outer as HTMLElement).dataset.keep!)) continue;
            // 分隔符號（例如時間中間的 –）：等相鄰文字歸位後再淡入
            if ("after" in el.dataset) {
                settling.set(el, el.animate({ opacity: [0, 1] }, { duration: QUICK_MS, delay: Math.max(0, MEDIUM_MS - QUICK_MS), easing: SMOOTH_OUT, fill: "backwards" }));
                continue;
            }
            // 下面第一個留下來的內容，比原本往下移多少，就是打開多少空間
            const next = order.slice(i + 1).find(([n, e]) => before.has(n) && !el.contains(e) && after.get(n)!.y >= to.bottom - 1);
            const gap = next ? after.get(next[0])!.y - to.bottom : 0;
            const open = next ? after.get(next[0])!.top - before.get(next[0])!.top + oy : 0;
            const clip = (cut: number) => (open > 0.5 ? { clipPath: `inset(-${gap}px -${gap}px ${cut - gap}px)` } : {});
            const [bx, by] = ("text" in el.dataset && el.previousElementSibling && moves.get(el.previousElementSibling)) || [ox, oy];
            const slide = Math.abs(bx - ox) > 0.5 || Math.abs(by - oy) > 0.5;
            const at = (x: number, y: number) => (slide ? { transform: `translate3d(${x}px, ${y}px, 0)` } : {});
            settling.set(el, el.animate([{ opacity: 0, ...clip(open), ...at(bx - ox, by - oy) }, { opacity: 1, ...clip(0), ...at(0, 0) }], ease));
            continue;
        }
        const frames = [{ transform: `translate3d(${x}px, ${y}px, 0)` }, { transform: "translate3d(0, 0, 0)" }];
        // 剛變成欄位：底色淡入，單位和清除按鈕等字到位之後才出現
        if (!from.field && to.field) {
            for (const f of el.querySelectorAll(".field, .trigger")) {
                f.animate([{ backgroundColor: "transparent", offset: 0 }], { duration: MEDIUM_MS, easing: SMOOTH_OUT });
                for (const x of f.querySelectorAll(":scope > :not(input, textarea, .content)")) x.animate({ opacity: [0, 1] }, { duration: FAST_MS, delay: QUICK_MS / 2, easing: SMOOTH_OUT, fill: "backwards" });
            }
        }
        if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
        settling.set(el, el.animate(frames, ease));
    }
}

// ---- 電腦資訊浮窗：從右邊滑進來／往右滑出去，關閉比開啟快 ----
//   和 fadeZoom 一樣要用 transition:，中途反向時才會從目前的位置繼續；關閉期間 Svelte 會加上 inert，不擋點擊
export function popSlide(node: HTMLElement) {
    return (opts?: { direction: "in" | "out" }) => {
        const w = node.offsetWidth + 16;
        return {
            duration: reducedMotion() ? 0 : opts?.direction === "out" ? MEDIUM_MS : SLOW_MS,
            easing: smoothOut,
            css: (_t: number, u: number) => `transform: translate3d(${u * w}px, 0, 0)`,
        };
    };
}

// ---- 下拉選單、對話框與背景：原地縮放並淡入淡出，關閉比開啟快 ----
//   一定要用 transition:（不要拆成 in: 和 out:），關到一半再打開時才會從目前的大小和透明度繼續
//   from：開啟時從多大開始；to：關閉時縮到多大（1 表示不縮放，沒有指定時和 from 相同）
//   fade：是否改變透明度（外層已經淡出時設成 false，避免重複變淡）
//   關閉期間 Svelte 會加上 inert，所以不會擋住底下的點擊
export const ZOOM_IN_MS = FAST_MS;
export const ZOOM_OUT_MS = QUICK_MS;
export function fadeZoom(_node: Element, { from = 0.97, to = from, fade = true }: { from?: number; to?: number; fade?: boolean } = {}) {
    // 目前這段動畫在進度 t 時的大小；中途反向時，新的一段從這個大小接著走
    let scaleAt: ((t: number) => number) | undefined;
    return (opts?: { direction: "in" | "out" }) => {
        const out = opts?.direction === "out";
        const prev = scaleAt;
        const end = out ? to : 1;
        let t0: number | undefined;
        let s0 = 1;
        const scale = (t: number) => {
            // 第一次呼叫的 t 就是這一段的起點
            if (t0 === undefined) {
                t0 = t;
                s0 = prev ? prev(t) : out ? 1 : from;
            }
            const span = (out ? 0 : 1) - t0;
            return span ? s0 + ((end - s0) * (t - t0)) / span : end;
        };
        scaleAt = scale;
        return {
            duration: reducedMotion() ? 0 : out ? ZOOM_OUT_MS : ZOOM_IN_MS,
            easing: smoothOut,
            css: (t: number) => `${fade ? `opacity: ${t};` : ""}${from === 1 && to === 1 ? "" : `transform: scale(${scale(t)});`}`,
        };
    };
}

// ---- 按鈕文字替換：舊文字往上 4px 模糊淡出，完全離開後新文字才從下方 4px 進入；按鈕寬度在舊文字離開時跟著改變 ----
//   back：回到原本的文字，方向相反（舊文字往下離開，新文字從上方進入）
//   在畫面更新之後呼叫：label 是文字的元素（已經是新文字），before 是舊文字；label 的上一層要是 position: relative
//   連續改變時，從目前的寬度和透明度接著播放
export const SWAP_MS = QUICK_MS;
const SWAP_SHIFT = 4;
// 動畫期間文字四周的留白：.t 把文字框裁到大寫字母的高度，中文字會超出；Safari 播放 filter 時只畫框內的部分，沒有留白時上下會被切掉
const SWAP_PAD = 8;
const swaps = new WeakMap<HTMLElement, () => void>();

// 按鈕寬度：沿著 SMOOTH_OUT 走，但每次只改變 2 個實體像素，和終點的差永遠是整數步
//   按鈕置中時左右各走 1 個實體像素。直接用連續的寬度，邊緣會停在差不到 1px 的地方，到最後才跳過去
function widthSteps(from: number, to: number, ms: number): Keyframe[] {
    const step = 2 / (window.devicePixelRatio || 1);
    const frames: Keyframe[] = [{ width: `${from}px`, offset: 0, easing: "steps(1)" }];
    let last = NaN;
    const n = Math.ceil(ms / 4);
    for (let i = 1; i < n; i++) {
        const left = Math.round(((from - to) * (1 - smoothOut(i / n))) / step);
        if (left !== last) frames.push({ width: `${to + left * step}px`, offset: i / n, easing: "steps(1)" });
        last = left;
    }
    frames.push({ width: `${to}px`, offset: 1 });
    return frames;
}

export function swapLabel(label: HTMLElement, before: string, back = false) {
    const shift = back ? -SWAP_SHIFT : SWAP_SHIFT;
    const box = label.parentElement;
    if (!box) return;
    const running = swaps.has(label);
    const op = running ? getComputedStyle(label).opacity : "1";
    const midWidth = running ? box.getBoundingClientRect().width : 0;
    swaps.get(label)?.();
    if (reducedMotion() || !box.offsetWidth) return;

    // 舊文字只用來播放離開的動畫，不讓螢幕報讀和點擊碰到
    const ghost = label.cloneNode(false) as HTMLElement;
    ghost.textContent = before;
    ghost.setAttribute("aria-hidden", "true");
    const toWidth = box.getBoundingClientRect().width;
    label.style.display = "none";
    label.after(ghost);
    const fromWidth = midWidth || box.getBoundingClientRect().width;
    label.style.display = "";
    const alone = box.childElementCount === 2;
    ghost.style.cssText = `position: absolute; pointer-events: none; padding: ${SWAP_PAD}px; left: ${alone ? "50%" : `${label.offsetLeft - SWAP_PAD}px`}; top: ${label.offsetTop - SWAP_PAD}px`;
    // 負的 margin 抵銷留白，按鈕的大小和文字的位置都不變
    Object.assign(label.style, { padding: `${SWAP_PAD}px`, margin: `${-SWAP_PAD}px` });

    const x = alone ? "-50%" : "0";
    const easing = SWAP_EASE;
    const total = SWAP_MS * 2;
    const anims = [
        ghost.animate(
            [
                { opacity: op, transform: `translate(${x}, 0)`, filter: "blur(0)" },
                { opacity: 0, transform: `translate(${x}, ${-shift}px)`, filter: "blur(2px)" },
            ],
            { duration: SWAP_MS, easing, fill: "forwards" },
        ),
        label.animate(
            [
                { opacity: 0, filter: "blur(2px)" },
                { opacity: 1, filter: "blur(0)" },
            ],
            { duration: SWAP_MS, delay: SWAP_MS, easing, fill: "backwards" },
        ),
        // 位移用 SMOOTH_OUT：最後 1px 在文字還很淡時就走完，不會在變清楚之後才跳一下
        label.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
            duration: SWAP_MS,
            delay: SWAP_MS,
            easing: SMOOTH_OUT,
            fill: "backwards",
        }),
    ];
    if (Math.abs(fromWidth - toWidth) >= 0.5)
        anims.push(box.animate(widthSteps(fromWidth, toWidth, total), { duration: total }));
    const stop = () => {
        for (const a of anims) a.cancel();
        ghost.remove();
        Object.assign(label.style, { padding: "", margin: "" });
        if (swaps.get(label) === stop) swaps.delete(label);
    };
    swaps.set(label, stop);
    anims[1].onfinish = stop;
}

// ---- 手機底部面板（BottomSheet）：短距離上浮（40px）＋ 微縮放（0.97→1）＋ 淡入；關閉是同一套動畫倒過來，時間比較短；手動拖移關閉維持跟手滑到底 ----
export const SHEET_IN_MS = SLOW_MS;
const SHEET_FADE_IN_MS = FAST_MS;
export const SHEET_OUT_MS = FAST_MS;
// 開啟時淡入在前面的 SHEET_FADE_IN_MS 完成；關閉時倒過來，淡出放在最後同樣比例的時間，才看得到面板沿原路退回
const SHEET_FADE_OUT_MS = Math.round((SHEET_OUT_MS * SHEET_FADE_IN_MS) / SHEET_IN_MS);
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
        node.style.transition = `transform ${SHEET_IN_MS}ms ${SMOOTH_OUT}, opacity ${SHEET_FADE_IN_MS}ms ${SMOOTH_OUT}`;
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
            node.style.transition = `transform ${SHEET_IN_MS}ms ${SMOOTH_OUT}, opacity ${SHEET_FADE_IN_MS}ms ${SMOOTH_OUT}`;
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
    const ms = SHEET_IN_MS;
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
                node.style.transition = `opacity ${ms}ms ${SMOOTH_OUT}`;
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
    node.style.transition = `opacity ${ms}ms ${SMOOTH_OUT}`;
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
            node.style.transition = `transform ${SHEET_OUT_MS}ms ${SMOOTH_OUT}, opacity ${SHEET_FADE_OUT_MS}ms ${SMOOTH_OUT} ${SHEET_OUT_MS - SHEET_FADE_OUT_MS}ms`;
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
            const maxT = SETTLE_MS / 1000;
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
        node.style.transition = `transform ${SHEET_IN_MS}ms ${SMOOTH_OUT}`;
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
        node.style.transition = `opacity ${ms}ms ${SMOOTH_OUT}`;
        node.style.opacity = "0";
        trackTransition(node, "opacity", ms);
        return { duration: ms };
    };
}

// ---- 畫面側邊懸浮目標（DragDock 等）：從畫面側邊水平滑入／滑出（原生兩端點 cubic-bezier 曲線與預先光柵化）----
const DOCK_IN_MS = FAST_MS;
const DOCK_OUT_MS = QUICK_MS;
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
        node.style.transition = `transform ${DOCK_OUT_MS}ms ${SMOOTH_OUT}, opacity ${DOCK_OUT_MS}ms ${SMOOTH_OUT}`;
        node.style.transform = edgeTr;
        node.style.opacity = "0";
        trackDock(
            node,
            DOCK_OUT_MS,
            () => {},
            () => {
                node.style.transition = "";
            },
        );
        return { duration: DOCK_OUT_MS };
    }
    node.style.willChange = "transform, opacity";
    if (wasActive) {
        node.style.transition = "none";
        node.style.transform = fromTr === "none" ? edgeTr : fromTr;
        node.style.opacity = String(fromOp);
        void node.offsetWidth;
        node.style.transition = `transform ${DOCK_IN_MS}ms ${SMOOTH_OUT}, opacity ${DOCK_IN_MS}ms ${SMOOTH_OUT}`;
        node.style.transform = restTr;
        node.style.opacity = "1";
        trackDock(
            node,
            DOCK_IN_MS,
            () => clearDockStyle(node),
            () => {
                node.style.transition = "";
            },
        );
        return { duration: DOCK_IN_MS };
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
            node.style.transition = `transform ${DOCK_IN_MS}ms ${SMOOTH_OUT}, opacity ${DOCK_IN_MS}ms ${SMOOTH_OUT}`;
            node.style.transform = restTr;
            node.style.opacity = "1";
            stopTr = trackDock(
                node,
                DOCK_IN_MS,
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
    return { duration: DOCK_IN_MS + 40 };
}

// ---- 深淺主題切換：從按下的元件往外擴散成圓形覆蓋全頁（View Transitions API）----
//   apply 切換主題，再呼叫一次要能切回來。動畫中再按一次時，圓從目前的大小收回去（收完再 apply 一次），不會跳成整片新顏色
const REVEAL = "::view-transition-new(root)";
let revealing: (() => void) | null = null;

// 切換的瞬間關掉元件自己的換色動畫（tokens.css 的 data-instant），不然新畫面裡的卡片和按鈕會從舊顏色慢慢變過來
function applyInstant(apply: () => void) {
    const root = document.documentElement;
    root.dataset.instant = "";
    apply();
    void document.body.offsetWidth;
    delete root.dataset.instant;
}

export function revealCircle(origin: Element | null | undefined, apply: () => void) {
    const root = document.documentElement;
    if (revealing) {
        revealing();
        return;
    }
    if (!document.startViewTransition || reducedMotion()) {
        applyInstant(apply);
        return;
    }
    // 圓心：按鈕中心（鍵盤操作時一樣對齊按鈕）；沒有來源元素時從右上角展開
    const btn = origin ? origin.getBoundingClientRect() : null;
    const x = btn ? btn.left + btn.width / 2 : innerWidth;
    const y = btn ? btn.top + btn.height / 2 : 0;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const circle = (radius: number) => `circle(${radius}px at ${x}px ${y}px)`;
    // 展開由 CSS 的 reveal-circle 播放：新畫面第一次畫出來時就已經裁成 0，不會先閃一下整片新顏色
    root.style.setProperty("--reveal-from", circle(0));
    root.style.setProperty("--reveal-to", circle(r));
    root.dataset.reveal = "";

    let open = true;
    let anim: Animation | null = null;
    let ready = false;
    const turn = () => {
        const from = getComputedStyle(root, REVEAL).clipPath;
        const prev = anim;
        const cur = root.animate(
            { clipPath: [from === "none" ? circle(open ? 0 : r) : from, circle(open ? r : 0)] },
            { duration: SLOW_MS, easing: SMOOTH_OUT, fill: "forwards", pseudoElement: REVEAL },
        );
        anim = cur;
        prev?.cancel();
        // 收完時畫面上全是舊畫面，這時把主題換回來，接著拿掉動畫層就看不出差別
        cur.finished.then(() => {
            if (anim !== cur) return;
            if (!open) applyInstant(apply);
            // fill 會讓動畫層一直留著，所以主動結束
            t.skipTransition();
        }, () => {});
    };
    revealing = () => {
        open = !open;
        if (ready) turn();
    };
    // 動畫中點擊會落在 <html> 上，不會到按鈕：點在按鈕的位置時轉給按鈕
    const onClick = (e: MouseEvent) => {
        if (!btn || e.target !== root) return;
        if (e.clientX >= btn.left && e.clientX <= btn.right && e.clientY >= btn.top && e.clientY <= btn.bottom) (origin as HTMLElement).click();
    };
    document.addEventListener("click", onClick);

    const t = document.startViewTransition(() => applyInstant(apply));
    t.ready.then(
        () => {
            ready = true;
            if (!open) turn();
        },
        (error) => {
            // 分頁在背景等情況會略過動畫：主題已經切換；這段時間又按過一次的話，切回來
            if (!open) applyInstant(apply);
            if (error.name !== "AbortError" && error.name !== "InvalidStateError") throw error;
        },
    );
    t.finished.finally(() => {
        revealing = null;
        // 反向時的動畫有 fill，不取消的話會留到下一次切換
        anim?.cancel();
        document.removeEventListener("click", onClick);
        delete root.dataset.reveal;
        root.style.removeProperty("--reveal-from");
        root.style.removeProperty("--reveal-to");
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

// ---- 電腦換頁、換日期的舊內容（transitions.dev 的 page side-by-side）：固定在原本的位置，往反方向滑 8px、變模糊並淡出 ----
//   新內容用 tokens.css 的 .page-in 同時進來；外層要 position: relative。dir：1 往後（舊內容往左），-1 往前，0 直接消失
//   要用 out:（不要用 transition:），參數可以傳函式，換頁時才讀方向
export function pageOut(node: HTMLElement, opts: { dir: number } | (() => { dir: number })) {
    const { dir } = typeof opts === "function" ? opts() : opts;
    if (!dir || reducedMotion()) return { duration: 0 };
    Object.assign(node.style, {
        position: "absolute",
        top: `${node.offsetTop}px`,
        left: `${node.offsetLeft}px`,
        width: `${node.offsetWidth}px`,
        height: `${node.offsetHeight}px`,
        margin: "0",
        pointerEvents: "none",
    });
    return {
        duration: FAST_MS,
        easing: smoothOut,
        css: (t: number, u: number) => `opacity: ${t}; transform: translate3d(${-dir * PAGE_SHIFT * u}px, 0, 0); filter: blur(${PAGE_BLUR * u}px)`,
    };
}

// ---- 手機換頁、換日期（transitions.dev 的 page side-by-side）：新頁滑進來 8px、模糊 3px 變清楚並淡入；舊頁同時往反方向滑 8px、變模糊並淡出 ----
//   dir：1 往後（從右進、往左出），-1 往前（從左進、往右出），0 不滑
export const PAGE_SHIFT = 8;
export const PAGE_BLUR = 3;
const SLIDE_SHIFT = PAGE_SHIFT;
const BLUR = `blur(${PAGE_BLUR}px)`;
export const SLIDE_IN_MS = FAST_MS;
export const SLIDE_OUT_MS = FAST_MS;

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
    node.style.filter = "";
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

const slideTr = (ms: number) => `transform ${ms}ms ${SMOOTH_OUT}, opacity ${ms}ms ${SMOOTH_OUT}, filter ${ms}ms ${SMOOTH_OUT}`;

function runSlideEnter(node: HTMLElement, dir: number, fromLeave: boolean) {
    let fromTr = "none";
    let fromOp = 0;
    let fromBlur = BLUR;
    if (fromLeave) {
        const cs = getComputedStyle(node);
        fromTr = cs.transform;
        fromOp = Math.max(0, Math.min(1, parseFloat(cs.opacity) || 0));
        fromBlur = cs.filter === "none" ? "blur(0px)" : cs.filter;
    }
    cancelSlide(node);
    node.classList.remove("leaving", "off");
    node.style.top = "";
    node.style.pointerEvents = "";
    if (!dir || reducedMotion()) {
        clearSlideStyle(node);
        return 0;
    }
    node.style.willChange = "transform, opacity, filter";
    node.style.zIndex = "1";
    if (fromLeave) {
        node.style.transition = "none";
        node.style.transform = fromTr === "none" ? `translate3d(${dir * SLIDE_SHIFT}px, 0, 0)` : fromTr;
        node.style.opacity = String(fromOp);
        node.style.filter = fromBlur;
        void node.offsetWidth;
        node.style.transition = slideTr(SLIDE_IN_MS);
        node.style.transform = "translate3d(0, 0, 0)";
        node.style.opacity = "1";
        node.style.filter = "blur(0px)";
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
    // 初次掛載或自 off 恢復時，先在目標旁 8px 處完成一次排版與光柵化，下一個繪製幀再滑入淡入
    node.style.transition = "none";
    node.style.transform = `translate3d(${dir * SLIDE_SHIFT}px, 0, 0)`;
    node.style.opacity = "0";
    node.style.filter = BLUR;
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
            node.style.transition = slideTr(SLIDE_IN_MS);
            node.style.transform = "translate3d(0, 0, 0)";
            node.style.opacity = "1";
            node.style.filter = "blur(0px)";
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
    node.style.willChange = "transform, opacity, filter";
    node.style.zIndex = "0";
    node.style.transition = "none";
    node.style.transform = fromTr === "none" ? "translate3d(0, 0, 0)" : fromTr;
    node.style.opacity = String(fromOp);
    void node.offsetWidth;
    node.style.transition = slideTr(SLIDE_OUT_MS);
    node.style.transform = `translate3d(${-dir * SLIDE_SHIFT}px, 0, 0)`;
    node.style.opacity = "0";
    node.style.filter = BLUR;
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
