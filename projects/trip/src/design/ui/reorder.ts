// 拖移改變順序（電腦和手機共用）：<div use:reorder={{ onMove, slot }}>，用在每一天的行程表、總覽的每一天、景點池
//   - 可以拖的卡片要有 data-drag-id（共用元件 TripCard 標上；飯店沒有，班機有）
//   - 手機：按住 0.45 秒不動，卡片浮起來（陰影變大、稍微放大，Android 會輕輕震動）；按住期間移動超過 8px 就當作捲動或往左滑，不浮起來
//   - 電腦：用滑鼠按住拖，移動超過 4px 就浮起來（不用長按）；按在按鈕上（編輯、刪除、+N）不會拖
//     （手機版面用滑鼠時，往左右拖是往左滑，不是拖移）
//   - 拖動：浮起來的卡片跟著手指（滑鼠）；靠近上下緣時自動捲動（手機捲整個頁面；電腦捲卡片所在的捲動區塊）
//   - 放的位置（資料驅動）：這裡只算出「放在第幾個」，用 slot 告訴列表（第幾個、多高、排序或加入、提示、要藏起來的卡片）；
//     列表自己把放的位置畫成列表裡的一項（TripCard placeholder，行程表是 TimelineBlock 的放的位置變種），
//     其他卡片用 animate:reflow 滑開。這裡不畫框、不推開卡片
//   - 放開：onMove(id, 新的位置)；拖到別的列表是 transfer.drop。放下的動畫在 ui/motion.ts（landInto）
//   - transfer（可以不給）：拖到別的列表，例如景點池 → 行程表。手指（滑鼠）下面是哪一個列表，就放進哪一個（transfer.target）：
//     電腦：拖到某一天的行程表（或總覽的某一天）上面；手機：拖到畫面側邊的「行程」或「景點池」捷徑（transfer.dock），
//     或拖到日期列的按鈕上停一下，就像按了那個按鈕（transfer.spring）；手指不用放開，接著拖選位置，放開就加進去
//   - 所有的動畫都在 ui/motion.ts（這裡只呼叫）
import { flushSync, mount, unmount } from "svelte";
import { flushMetaLines } from "@toolbox/shared/ui";
import { swipe } from "@toolbox/shared/ui/swipe.svelte";
import { FAST_MS, MOVE_MS, SMOOTH_OUT, cancelGrowIn, landAfterJump, landInto, liftScale, returnHome, shrinkToPool } from "./motion";
import type { Row } from "../timeline";

export type DockTarget = {
    key: string;
    rect: DOMRect;
    enter: () => void;
    // 直接放開：加到最後；回傳新的卡片的 id（沒回傳就用原本的 id）
    drop: (id: string) => string | void;
};
type Dock = {
    hit: (x: number, y: number, isInit: boolean) => { target: DockTarget | null; over: boolean };
    hover: (key: string) => void;
    reset: (droppedKey?: string) => void;
};
type Transfer = {
    // 手指（滑鼠）在 (x, y) 時要放進去的列表（例如這一天的行程表、總覽的某一天）；null 是沒有可以放的地方。
    // 原本的列表看得到、手指在它上面時，不會問這裡（放回原本的列表）
    target: (x: number, y: number) => HTMLElement | null;
    // 放開：加到 list 的第 to 個位置；回傳新的卡片的 id（浮起來的卡片會滑進那一張；沒回傳就用原本的 id）
    drop: (id: string, to: number, list: HTMLElement) => string | void;
    // 拖移結束（放開或取消）
    end?: () => void;
    // 卡片浮起來時（例如行程表先畫成拿掉這個行程的樣子）
    lift?: (id: string) => void;
    // 浮起來的卡片換成行程卡的景點池變種（沒有時間）：回傳那一列；null 就照原本的卡片複製（例如本來就是景點池的卡片）
    ghostRow?: (id: string) => Row | null;
    // 拖到這些按鈕上停一下，就像按了它（例如日期列）
    spring?: string;
    // 手機側邊捷徑：拖到行程／景點池圖示上展開並切換分頁，或直接放開加入最後並跳到那一頁
    dock?: Dock;
    // 放下去會怎樣（寫在放的位置裡，例如「午餐訂位 晚 30 分」）；list 是現在要放進去的列表
    preview?: (id: string, to: number, list: HTMLElement) => string;
};

// 正在拖的那一個（transfer 用）：拖的時候用另一隻手指換頁（點分頁、點日期），頁面通知這裡重新對準新的列表
let activeDrag: { retarget: () => void } | null = null;
export function retargetDrag() {
    activeDrag?.retarget();
}
// 放的位置（給列表的）：第幾個（在其他可以拖的卡片之間）、高度、sort 排序（灰色、排序圖示）或 add 加入（黃色、「+」）、
// 提示（晚到或重複提示）、要藏起來的卡片（被拖的那一張；藏起來但要留在頁面上，手機的觸控事件還要送到它）。null 是拿掉
export type Slot = { index: number; height: number; mode: "sort" | "add"; label: string; hide: string } | null;
const slotFns = new WeakMap<HTMLElement, (s: Slot) => void>();
// 只能放進來的列表（裡面的卡片不能拖，例如行程資訊的子行程、備案）：<div use:dropList={slot}>；沒有給 slot 就不能放
export function dropList(node: HTMLElement, slot?: (s: Slot) => void) {
    const set = (fn?: (s: Slot) => void) => (fn ? slotFns.set(node, fn) : slotFns.delete(node));
    set(slot);
    return { update: set, destroy: () => set() };
}
type Opts = { onMove: (id: string, to: number) => void; transfer?: Transfer; slot: (s: Slot) => void; disabled?: boolean };

const HOLD = 450;
const SLOP = 8;
const MOUSE_SLOP = 4;
// 自動捲動：離上緣、下緣多近開始捲（手機下面有懸浮的分頁列，所以下緣比較寬）
const EDGE_TOP = 150;
const EDGE_BOTTOM = 160;
const EDGE_BOX = 60;
// 拖進別的列表時，放的位置（「+」）的高度：比卡片小一點，下面有提示（晚到或重複提示）時再高一點
const ADD_H = 56;
const ADD_H_LABEL = 84;
// 拖到按鈕上停多久按下去（transfer.spring）
const SPRING = 500;
// 拖到手機側邊捷徑停多久切換過去（transfer.dock）
export const DOCK_HOLD = 350;

// 診斷用（網址加 ?debug=drag）：畫面最上面列出最近收到的觸控事件，用來查真的手機上為什麼不能拖
const DEBUG = typeof location !== "undefined" && new URLSearchParams(location.search).get("debug") === "drag";
let debugBox: HTMLElement | null = null;
const debugLines: string[] = [];
function dbg(msg: string) {
    if (!DEBUG) return;
    if (!debugBox) {
        debugBox = document.createElement("pre");
        Object.assign(debugBox.style, { position: "fixed", left: "4px", right: "4px", top: "4px", zIndex: "99", margin: "0", padding: "6px", font: "11px/1.35 monospace", background: "rgba(0,0,0,.8)", color: "#fff", pointerEvents: "none", whiteSpace: "pre-wrap", borderRadius: "8px" });
        document.body.appendChild(debugBox);
    }
    debugLines.push(`${(performance.now() / 1000).toFixed(2)} ${msg}`);
    if (debugLines.length > 14) debugLines.shift();
    debugBox.textContent = debugLines.join("\n");
}

// 卡片所在的捲動區塊（電腦的行程表、景點池）；沒有就是整個頁面（手機）
function scrollerOf(node: HTMLElement): HTMLElement | null {
    for (let n = node.parentElement; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n).overflowY;
        if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight) return n;
    }
    return null;
}
// 卡片所在的捲動區塊（不管現在能不能捲）：判斷滑鼠在不在這個列表上用它，列表變短（拖起的卡片拿掉）時下面的空白也算
function scrollAreaOf(node: HTMLElement): HTMLElement | null {
    for (let n = node.parentElement; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n).overflowY;
        if (o === "auto" || o === "scroll") return n;
    }
    return null;
}
// 列表的直接子元素（每一張卡片、每一個放的位置外面包的那一層）
function wrapIn(list: HTMLElement, n: HTMLElement) {
    let w = n;
    while (w.parentElement && w.parentElement !== list) w = w.parentElement;
    return w;
}

export function reorder(node: HTMLElement, opts: Opts) {
    let current = opts;
    slotFns.set(node, opts.slot);
    const phone = () => !!node.closest(".phone");
    let timer = 0;
    let start: { x: number; y: number } | null = null;
    let el: HTMLElement | null = null;
    // 被拖的卡片的 id（浮起來後畫面可能重畫，el 會變成別張卡片，所以記 id）
    let dragId = "";
    let active = false;
    let ghost: HTMLElement | null = null;
    // 景點池變種的浮起來的卡片（mount 的元件）、大小變化的動畫（拖動中保留）
    let ghostCard: ReturnType<typeof mount> | null = null;
    let ghostSizing = "none";
    let opTr = "";
    let ghostTr = "";
    // 電腦：拖起行程表裡的行程（lift）後，當作已經拿掉（後面的時間照拿掉的樣子算），原位先顯示放的位置；
    // 還沒移到別的位置前（pristine）放開就放回原位
    let lifted = false;
    let pristine = false;
    let firstTarget = -2;
    let startIdx = -1;
    let cardH = 0;
    let lastY = 0;
    let lastX = 0;
    // 拖到別的列表（transfer）：現在放進去的列表；null 是原本的列表
    let ext: HTMLElement | null = null;
    let list: HTMLElement = node;
    // 手指下面沒有可以放的列表（例如切到地圖頁）：不顯示放的位置，放開就回到原位
    let none = false;
    // 換頁後要重新量（列表可能換成新的元素）
    let forced = false;
    // 位置都用「捲動內容裡的座標」（content y）：捲動後也不會變
    let scroller: HTMLElement | null = null;
    let others: { top: number; bottom: number }[] = [];
    let ids: string[] = [];
    let target = 0;
    let lastTarget = -1;
    let raf = 0;
    let moveRaf = 0;
    let hasPending = false;
    let pendX = 0;
    let pendY = 0;
    // 列表的間距、放的位置現在在第幾個（-1 是沒有）和它的高度：判斷位置時，放的位置後面的卡片在畫面上往下移了這麼多
    let listGap = 0;
    let slotIdx = -1;
    let slotH = 0;
    // 拖的方向（往下 1、往上 −1）和上一次的 y
    let dirY = 1;
    let prevY = 0;

    // 畫面上的 y → 捲動內容裡的 y
    const toContent = (viewY: number) => (scroller ? viewY - scroller.getBoundingClientRect().top + scroller.scrollTop : viewY + scrollY);

    function cancel(why = "") {
        if (start || timer) dbg("cancel " + why);
        clearTimeout(timer);
        timer = 0;
        start = null;
        el = null;
    }
    // 拖動中（html[data-dragging]）：其他卡片滑過時不浮起來
    const clearDragging = () => {
        delete document.documentElement.dataset.dragging;
    };
    const clearSlot = (l: HTMLElement | null) => {
        if (l) slotFns.get(l)?.(null);
        if (l === list) slotIdx = -1;
    };

    function activate() {
        dbg("activate " + (el ? el.dataset.dragId : "no card") + (start ? "" : " (no start)"));
        if (!el || !start) return;
        active = true;
        swipe.reorder = true;
        swipe.key = "";
        navigator.vibrate?.(15);
        // 拖動中不要選到字
        document.body.style.userSelect = "none";
        dragId = el.dataset.dragId ?? "";
        cancelGrowIn(el);
        const r = el.getBoundingClientRect();
        cardH = r.height;
        // 浮起來的卡片：複製一份放在最上層（fixed）
        // 行程表的卡片一拖起來就縮成行程卡的景點池變種（沒有時間）：先放原本的卡片的複製，縮的動畫做完再換（motion.shrinkToPool）
        const poolRow = current.transfer?.ghostRow?.(dragId) ?? null;
        const copy = el.cloneNode(true) as HTMLElement;
        copy.removeAttribute("data-drag-id");
        if (poolRow) {
            ghost = document.createElement("div");
            ghost.appendChild(copy);
        } else ghost = copy;
        Object.assign(ghost.style, {
            position: "fixed",
            left: r.left + "px",
            top: r.top + "px",
            width: r.width + "px",
            height: r.height + "px",
            margin: "0",
            zIndex: "60",
            pointerEvents: "none",
            borderRadius: "var(--radius-m)",
            overflow: "hidden",
            background: "var(--fill)",
            transform: "translate3d(0, 0, 0)",
            boxShadow: phone() ? "var(--card-lift)" : "var(--card-float)",
            transition: `transform ${MOVE_MS}ms ${SMOOTH_OUT}`,
            willChange: "transform",
        });
        opTr = `opacity ${FAST_MS}ms ${SMOOTH_OUT}`;
        ghostTr = "";
        (node.closest(".phone") ?? document.body).appendChild(ghost);
        if (poolRow) {
            ghostSizing = shrinkToPool(
                ghost,
                r,
                start,
                poolRow,
                (c) => {
                    ghostCard = c;
                    ghostSizing = "none";
                    if (ghost) {
                        ghostTr = opTr;
                        ghost.style.transition = opTr;
                    }
                },
                phone(),
            );
        }
        // 下一格再放大，才有浮起來的動畫
        requestAnimationFrame(() => ghost && (ghost.style.transform = `translate3d(0, 0, 0) scale(${liftScale(phone())})`));
        document.documentElement.dataset.dragging = "";
        // 行程表馬上畫成拿掉這個行程的樣子（時間、交通重新計算）；拿掉前記下它在列表裡是第幾個（放的位置先放在原位）
        if (current.transfer?.lift) {
            startIdx = [...node.querySelectorAll<HTMLElement>("[data-drag-id]")].filter((n) => n.offsetParent !== null).indexOf(el);
            current.transfer.lift(dragId);
            flushSync();
            flushMetaLines();
            lifted = true;
            pristine = true;
            firstTarget = -2;
        }
        measure(node);
        lastY = start.y;
        lastX = start.x;
        activeDrag = { retarget };
        update(start.y, start.x, true);
        raf = requestAnimationFrame(autoScroll);
    }

    // 量出這個列表裡其他卡片「沒有放的位置、也沒有被拖的卡片」時的位置（照版面，扣掉 animate:reflow 正在進行的移動），
    // 這樣放的位置換來換去時，判斷的位置不會跟著變
    function measure(container: HTMLElement) {
        list = container;
        scroller = scrollerOf(container);
        const all = [...container.querySelectorAll<HTMLElement>("[data-drag-id]")].filter((n) => n.offsetParent !== null);
        ids = all.map((n) => n.dataset.dragId!);
        const me = all.find((n) => n.dataset.dragId === dragId) ?? null;
        const slotEl = container.querySelector<HTMLElement>("[data-drop-slot]");
        // 照版面的上緣：扣掉自己和外層正在進行的 transform
        const layoutTop = (n: HTMLElement) => {
            let d = 0;
            for (let p: HTMLElement | null = n; p && p !== container; p = p.parentElement) {
                const tf = getComputedStyle(p).transform;
                if (tf && tf !== "none") d += new DOMMatrix(tf).m42;
            }
            return n.getBoundingClientRect().top - d;
        };
        listGap = parseFloat(getComputedStyle(container).rowGap) || 0;
        const skip = [me, slotEl].filter((n): n is HTMLElement => !!n).map((n) => wrapIn(container, n));
        others = all
            .filter((n) => n !== me)
            .map((n) => {
                let off = 0;
                for (const w of skip) if (w.offsetHeight && w.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) off += w.offsetHeight + listGap;
                const top = layoutTop(n) - off;
                return { top: toContent(top), bottom: toContent(top + n.offsetHeight) };
            });
        lastTarget = -1;
        // 被拖的卡片還在列表裡、還看得到（還沒藏起來）：它佔的位置就像放的位置
        if (me && me.offsetHeight) {
            slotIdx = all.indexOf(me);
            slotH = wrapIn(container, me).offsetHeight;
        } else if (!slotEl) slotIdx = -1;
    }

    // 手指（滑鼠）下面是哪一個列表：原本的列表看得到、手指在它上面（手機：看得到就算）就是原本的列表，不然問 transfer.target
    const visible = (n: HTMLElement) => n.isConnected && n.offsetParent !== null && !n.closest(".leaving");
    function pick(x: number, y: number): HTMLElement | null {
        const tr = current.transfer;
        if (!tr) return node;
        if (visible(node)) {
            // 上下看整個捲動區塊（列表變短時下面的空白也算），左右看列表自己（總覽的每一天是並排的）；手機只看上下（左右是換頁的邊緣）
            const a = (scrollAreaOf(node) ?? node).getBoundingClientRect();
            const r = node.getBoundingClientRect();
            if (y >= a.top && y <= a.bottom && (phone() || (x >= r.left && x <= r.right))) return node;
        }
        const t = tr.target(x, y);
        if (t && visible(t)) return t;
        // 手機：沒有別的列表時回到原本的列表（例如手指在景點池的篩選上面）；電腦：沒有地方放
        return phone() && visible(node) ? node : null;
    }

    // 換到另一個列表：原本的列表拿掉放的位置（其他卡片自己滑回去），量新的列表
    function switchTo(t: HTMLElement | null) {
        if (!el) return;
        // 離開原本的列表（拖到別的列表或沒有地方放的地方）就算移動過了：回到原本的位置也會顯示放的位置，放開就放在那裡
        if (t !== node) pristine = false;
        if (t !== list) clearSlot(list);
        lastTarget = -1;
        if (!t) {
            none = true;
            ext = null;
            return;
        }
        none = false;
        ext = t === node ? null : t;
        measure(t);
    }

    // 換頁後重新對準（例如另一隻手指點了分頁、日期）：等下一次 update 重新量
    function retarget() {
        if (!active || !current.transfer) return;
        if (moveRaf) {
            cancelAnimationFrame(moveRaf);
            moveRaf = 0;
        }
        if (hasPending) {
            lastX = pendX;
            lastY = pendY;
            hasPending = false;
        }
        forced = true;
        update(lastY, lastX);
    }

    // 拖到按鈕上停一下就按下去（transfer.spring，例如分頁列、日期列）：按鈕外面出現外框，時間到就按
    let springEl: HTMLElement | null = null;
    let springT = 0;
    let springDone = false;
    function springOff() {
        clearTimeout(springT);
        if (springEl) springEl.style.outline = "";
        springEl = null;
        springDone = false;
    }
    function springAt(x: number, y: number) {
        const sel = current.transfer?.spring;
        if (!sel) return;
        const b = document.elementFromPoint(x, y)?.closest<HTMLElement>(sel) ?? null;
        if (b === springEl) return;
        springOff();
        if (!b) return;
        springEl = b;
        Object.assign(b.style, { outline: "2px solid var(--accent)", outlineOffset: "2px" });
        springT = window.setTimeout(() => {
            if (springEl !== b || springDone) return;
            springDone = true;
            b.style.outline = "";
            navigator.vibrate?.(10);
            b.click();
            requestAnimationFrame(() => requestAnimationFrame(retarget));
        }, SPRING);
    }

    // 手機側邊捷徑（transfer.dock）：在景點池拖到右邊圖示上展開成天數，在行程表拖到左邊圖示上；停 DOCK_HOLD 切換過去，馬上放開則加到最後並跳到那一頁
    let dockTarget: DockTarget | null = null;
    let dockOver = false;
    let dockT = 0;
    let dockKey = "";
    let dockNeedLeave = false;
    function dockClear(droppedKey?: string) {
        clearTimeout(dockT);
        dockT = 0;
        dockTarget = null;
        dockOver = false;
        dockKey = "";
        dockNeedLeave = false;
        if (ghost) ghost.style.opacity = "";
        current.transfer?.dock?.reset(droppedKey);
    }
    function dockAt(x: number, y: number, isInit = false): boolean {
        const dock = current.transfer?.dock;
        if (!dock) {
            if (dockOver || dockKey || dockTarget) dockClear();
            return false;
        }
        const res = dock.hit(x, y, isInit);
        if (isInit) {
            if (res.over) dockNeedLeave = true;
            return false;
        }
        if (dockNeedLeave) {
            if (!res.over || (start && Math.hypot(x - start.x, y - start.y) >= 18)) dockNeedLeave = false;
            else return false;
        }
        dockOver = res.over;
        if (ghost) ghost.style.opacity = dockOver ? "0.78" : "";
        if (!res.over) {
            if (dockKey || dockTarget || dockT) {
                clearTimeout(dockT);
                dockT = 0;
                dockTarget = null;
                dockKey = "";
                dock.hover("");
            }
            return false;
        }
        springOff();
        clearSlot(list);
        lastTarget = -1;
        pristine = false;
        const next = res.target;
        dockTarget = next;
        const nextKey = next?.key ?? "";
        if (nextKey !== dockKey) {
            clearTimeout(dockT);
            dockT = 0;
            dockKey = nextKey;
            dock.hover(nextKey);
            if (next) {
                const snapped = next;
                dockT = window.setTimeout(() => {
                    if (!active || dockTarget?.key !== snapped.key) return;
                    dockClear();
                    navigator.vibrate?.(10);
                    snapped.enter();
                    requestAnimationFrame(() => requestAnimationFrame(retarget));
                }, DOCK_HOLD);
            }
        }
        return true;
    }

    function flushMove() {
        if (moveRaf) {
            cancelAnimationFrame(moveRaf);
            moveRaf = 0;
        }
        if (!hasPending) return;
        hasPending = false;
        if (active) update(pendY, pendX);
    }

    function scheduleMove(y: number, x: number) {
        pendX = x;
        pendY = y;
        hasPending = true;
        if (!moveRaf) {
            moveRaf = requestAnimationFrame(() => {
                moveRaf = 0;
                if (!hasPending || !active) return;
                hasPending = false;
                update(pendY, pendX);
            });
        }
    }

    function update(y: number, x = lastX, isInit = false) {
        lastY = y;
        lastX = x;
        if (!ghost || !start) return;
        const onDock = dockAt(x, y, isInit);
        if (!onDock) {
            springAt(x, y);
            // 手指（滑鼠）下面換了列表（或換頁後）：換過去
            if (current.transfer) {
                const t = pick(x, y);
                if (forced || t !== (none ? null : list)) {
                    forced = false;
                    switchTo(t);
                }
            }
            if (!none) {
                const se = list.querySelector<HTMLElement>("[data-drop-slot]");
                if (se) slotH = wrapIn(list, se).offsetHeight;
            }
        }
        // 浮起來的卡片上下左右都跟著手指（滑鼠）；縮成景點池變種的大小變化還在進行時不要打斷（只停掉 transform 的動畫）
        const nextTr = ghostSizing === "none" ? opTr : ghostSizing + ", " + opTr;
        if (ghostTr !== nextTr) {
            ghostTr = nextTr;
            ghost.style.transition = nextTr;
        }
        ghost.style.transform = `translate3d(${x - start.x}px, ${y - start.y}px, 0) scale(${liftScale(phone())})`;
        if (onDock || none) return;
        // 用浮起來的卡片前進那一邊的點（往下拖：70% 的高度；往上拖：30%）和其他卡片在畫面上的中線比：反應比用正中間快，來回小幅移動也不會跳。
        // 放的位置後面的卡片在畫面上往下移了（放的位置的高度 + 間距）
        const gr = ghost.getBoundingClientRect();
        if (y !== prevY) dirY = y > prevY ? 1 : -1;
        prevY = y;
        const cy = toContent(gr.top + gr.height * (dirY > 0 ? 0.7 : 0.3));
        // 剛拖起來（還沒移動過）：放的位置在原位
        if (pristine && firstTarget === -2 && list === node && startIdx >= 0) target = startIdx;
        else target = others.filter((o, i) => (o.top + o.bottom) / 2 + (slotIdx >= 0 && i >= slotIdx ? slotH + listGap : 0) < cy).length;
        if (target !== lastTarget) {
            lastTarget = target;
            layout();
        }
    }

    // 告訴列表放的位置（列表自己畫）
    function layout() {
        const fn = slotFns.get(list);
        if (!fn) return;
        // 拖起來時先在原位顯示放的位置；移到別的位置（或別的列表）就算移動過了
        if (pristine) {
            if (firstTarget === -2) firstTarget = target;
            if (list !== node || target !== firstTarget) pristine = false;
        }
        const label = current.transfer?.preview?.(dragId, target, list) ?? "";
        const lines = label ? label.split("\n").length : 0;
        const h = ext ? (lines ? Math.max(ADD_H_LABEL, 64 + lines * 18) : ADD_H) : cardH;
        // 列表畫好之前先用這個高度算（畫好後 update 會照畫出來的高度，行程表的放的位置還包括上下的虛線）
        slotIdx = target;
        slotH = h;
        fn({ index: target, height: h, mode: ext ? "add" : "sort", label, hide: ext ? "" : dragId });
    }

    function autoScroll() {
        if (!active) return;
        let speed = 0;
        // 停在按鈕或側邊捷徑（日期列、DragDock）上時不捲動
        if (springEl || dockOver) speed = 0;
        else if (scroller) {
            const b = scroller.getBoundingClientRect();
            if (lastY < b.top + EDGE_BOX) speed = -Math.min(14, (b.top + EDGE_BOX - lastY) / 4);
            else if (lastY > b.bottom - EDGE_BOX) speed = Math.min(14, (lastY - (b.bottom - EDGE_BOX)) / 4);
            if (speed) scroller.scrollTop += speed;
        } else {
            if (lastY < EDGE_TOP) speed = -Math.min(14, (EDGE_TOP - lastY) / 8);
            else if (lastY > innerHeight - EDGE_BOTTOM) speed = Math.min(14, (lastY - (innerHeight - EDGE_BOTTOM)) / 8);
            if (speed) scrollBy(0, speed);
        }
        if (speed && !hasPending) update(lastY, lastX);
        raf = requestAnimationFrame(autoScroll);
    }

    // 放開後：馬上把資料的變化畫出來（flushSync），同一格就開始放下的動畫，新的卡片在畫出來之前就先藏好，不會閃一下
    function settle(go: () => void) {
        try {
            flushSync();
            flushMetaLines();
        } catch {
            requestAnimationFrame(go);
            return;
        }
        go();
    }

    function finish() {
        el = null;
        start = null;
        // 讓往左滑恢復（這一下手指放開後）
        setTimeout(() => (swipe.reorder = false), 0);
    }

    function drop() {
        flushMove();
        active = false;
        if (dead) setTimeout(teardown, 1000);
        cancelAnimationFrame(raf);
        document.body.style.userSelect = "";
        clearDragging();
        const docked = dockTarget;
        // 直接放在捷徑上會換頁：捷徑馬上收起，不留在新的頁面上彈跳
        dockClear();
        springOff();
        if (activeDrag?.retarget === retarget) activeDrag = null;
        const g = ghost;
        const wasNone = none;
        none = false;
        forced = false;
        const id = dragId;
        const into = ext;
        dbg(`drop ${dragId} at ${target} into ${docked ? "dock " + docked.key : into ? "day " + (into.dataset.day ?? "?") : wasNone ? "nothing" : "the same list"}`);
        if (docked) clearSlot(list);
        ext = null;
        list = node;
        ghost = null;
        // 景點池變種的元件：動畫做完後再拿掉
        const gc = ghostCard;
        ghostCard = null;
        ghostSizing = "none";
        ghostTr = "";
        if (gc) setTimeout(() => unmount(gc), docked ? 2500 : 1500);
        // 放開後的那一下點擊（會打開詳情）擋掉
        const stop = (e: Event) => {
            e.stopPropagation();
            e.preventDefault();
        };
        window.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 400);
        const wasPristine = pristine && lifted;
        lifted = false;
        pristine = false;
        if (docked) {
            // 停在側邊捷徑還沒滿 DOCK_HOLD 就放開：加到那一天或景點池的最後，換到那一頁，浮起來的卡片等新頁滑好再落進新的卡片
            const newId = docked.drop(id) || id;
            current.transfer?.end?.();
            docked.enter();
            try {
                flushSync();
            } catch {
                // 頁面還在更新中：landAfterJump 會在新頁滑好後再找一次新的卡片
            }
            if (g) landAfterJump(g, newId, phone());
        } else if (wasPristine) {
            // 拖起來後沒有移到別的位置就放開：放回原位（拿掉的預覽已經結束，行程回來了）
            current.transfer?.end?.();
            clearSlot(node);
            settle(() => landInto(g, id, phone()));
        } else if (wasNone) {
            // 沒有可以放的地方：原本的列表看得到時，將原本的卡片與浮起卡片同步歸位，避免背景先跳回原位而內容分開移動；看不到時淡出
            current.transfer?.end?.();
            clearSlot(node);
            if (visible(node)) {
                settle(() => {
                    if (!g) return;
                    const key = CSS.escape(id);
                    const hasDest = [...document.querySelectorAll<HTMLElement>(`[data-drag-id="${key}"], [data-land-id="${key}"]`)].some(
                        (el) => !el.closest(".off, .leaving, .block.hidden"),
                    );
                    if (hasDest) landInto(g, id, phone());
                    else returnHome(g, true);
                });
            } else if (g) {
                returnHome(g, true);
            }
        } else if (into) {
            // 拖到別的列表：加進去；放的位置和新的卡片在同一次更新換掉，浮起來的卡片滑進新的那一張
            const newId = current.transfer?.drop(id, target, into) || id;
            clearSlot(into);
            current.transfer?.end?.();
            settle(() => landInto(g, newId, phone()));
        } else {
            // 同一個列表：換位置（電腦拿掉預覽時，列表裡沒有被拖的卡片（from 是 -1）：一定要移，放回原位也一樣）
            current.transfer?.end?.();
            const from = ids.indexOf(id);
            if (from === -1 || target !== from) current.onMove(id, target);
            clearSlot(node);
            settle(() => landInto(g, id, phone()));
        }
        finish();
    }

    // 按在哪一張可以拖的卡片上（按在按鈕、連結、輸入框上不算）
    function hitOf(t: EventTarget | null) {
        const e = t as Element | null;
        const hit = e?.closest?.<HTMLElement>("[data-drag-id]");
        if (!hit || !node.contains(hit) || e!.closest("button, a, input, .ra")) return null;
        return hit;
    }

    // 手機：touch events，長按
    // 按住卡片的是哪一隻手指：拖的時候另一隻手指可以去點分頁、日期，不會影響拖動
    let touchId = -1;
    const mine = (tl: TouchList) => [...tl].find((t) => t.identifier === touchId);
    const ts = (e: TouchEvent) => {
        if (current.disabled || active) return;
        if (e.touches.length !== 1) return cancel("touches=" + e.touches.length);
        const hit = hitOf(e.target);
        dbg("touchstart " + (hit ? hit.dataset.dragId : "not a card: " + (e.target as Element)?.className));
        if (!hit) return;
        el = hit;
        touchId = e.touches[0].identifier;
        start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        clearTimeout(timer);
        timer = window.setTimeout(activate, HOLD);
    };
    const tm = (e: TouchEvent) => {
        const p = mine(e.touches);
        if (!p) return;
        if (!active) {
            if (start && Math.hypot(p.clientX - start.x, p.clientY - start.y) > SLOP) cancel("moved " + Math.round(Math.hypot(p.clientX - start.x, p.clientY - start.y)) + "px before hold");
            return;
        }
        // 拖動中：擋掉頁面的捲動
        if (!e.cancelable) dbg("touchmove not cancelable (page scrolls)");
        if (e.cancelable) e.preventDefault();
        scheduleMove(p.clientY, p.clientX);
    };
    const te = (e: TouchEvent) => {
        // 另一隻手指放開（例如點了分頁）：不是放開卡片
        if (!mine(e.changedTouches)) return;
        dbg(e.type + (active ? " → drop" : ""));
        if (active) drop();
        else cancel(e.type);
    };
    // 長按時 iOS 會跳出選單或選取文字：浮起來之後擋掉
    const cm = (e: Event) => {
        dbg("contextmenu" + (active || timer ? " (blocked)" : ""));
        if (active || timer) e.preventDefault();
    };

    // 電腦：滑鼠按住拖（pointer events，只處理滑鼠；手指交給上面的 touch events）
    let mouse = false;
    const pd = (e: PointerEvent) => {
        if (current.disabled || e.pointerType !== "mouse" || e.button !== 0) return;
        const hit = hitOf(e.target);
        if (!hit) return;
        el = hit;
        start = { x: e.clientX, y: e.clientY };
        mouse = true;
        window.addEventListener("pointermove", pm);
        window.addEventListener("pointerup", pu);
        window.addEventListener("pointercancel", pu);
    };
    const pm = (e: PointerEvent) => {
        if (!mouse || !start) return;
        if (!active) {
            const dx = Math.abs(e.clientX - start.x);
            const dy = Math.abs(e.clientY - start.y);
            if (Math.hypot(dx, dy) < MOUSE_SLOP) return;
            // 手機版面用滑鼠測試時：往左右拖是往左滑，不是拖移順序（電腦版面往哪個方向拖都可以，例如往右拖到行程表）
            if (dx > dy && phone()) {
                pu();
                return;
            }
            activate();
        }
        e.preventDefault();
        scheduleMove(e.clientY, e.clientX);
    };
    const pu = () => {
        window.removeEventListener("pointermove", pm);
        window.removeEventListener("pointerup", pu);
        window.removeEventListener("pointercancel", pu);
        if (!mouse) return;
        mouse = false;
        if (active) drop();
        else cancel();
    };

    let dead = false;
    function teardown() {
        cancel();
        clearSlot(node);
        slotFns.delete(node);
        if (ghostCard) unmount(ghostCard);
        ghostCard = null;
        if (dockOver || dockKey || dockTarget || dockT) dockClear();
        springOff();
        if (activeDrag?.retarget === retarget) activeDrag = null;
        cancelAnimationFrame(raf);
        if (moveRaf) {
            cancelAnimationFrame(moveRaf);
            moveRaf = 0;
        }
        hasPending = false;
        ghostSizing = "none";
        ghostTr = "";
        ghost?.remove();
        document.body.style.userSelect = "";
        clearDragging();
        node.removeEventListener("touchstart", ts);
        node.removeEventListener("touchmove", tm);
        node.removeEventListener("touchend", te);
        node.removeEventListener("touchcancel", te);
        node.removeEventListener("contextmenu", cm);
        node.removeEventListener("pointerdown", pd);
        window.removeEventListener("pointermove", pm);
        window.removeEventListener("pointerup", pu);
        window.removeEventListener("pointercancel", pu);
    }

    node.addEventListener("touchstart", ts, { passive: true });
    node.addEventListener("touchmove", tm, { passive: false });
    node.addEventListener("touchend", te);
    node.addEventListener("touchcancel", te);
    node.addEventListener("contextmenu", cm);
    node.addEventListener("pointerdown", pd);

    return {
        update(next: Opts) {
            current = next;
            slotFns.set(node, next.slot);
        },
        // 拖動中列表被移除（例如換天，這一天的行程表重新建立）：先不清掉，手指還按著這個列表裡的卡片，
        // 觸控事件還是送到這裡（已經不在畫面上的元素）；放開後再清掉
        destroy() {
            if (active) {
                dead = true;
                return;
            }
            teardown();
        },
    };
}
