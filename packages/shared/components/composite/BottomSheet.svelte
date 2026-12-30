<script lang="ts">
    import { tick, type Snippet } from "svelte";
    import { springTo, tracker } from "../../ui/spring";
    import { guardDanger } from "../../ui/whole";
    import { SHEET_IN_MS, SMOOTH_OUT, cancelSheetMotion, reducedMotion, scrimIn, scrimOut, sheetIn, sheetOut } from "../../ui/motion";

    // 手機的底部面板：由 ui/motion.ts 的原生雙端點合成屬性轉場（sheetIn / sheetOut / scrimIn / scrimOut）負責開關；沒有 ×。
    // 關閉：點暗處、往下拉把手，或內容已經捲到最上面時再往下滑（面板是從下面上來的，所以往下滑就收回去）。
    // 放開手指時：拉超過一定距離或往下甩就從手指的位置收起，動畫和點暗處相同；不然順著速度彈回（spring.ts）。
    let { label, onclose, children }: { label: string; onclose: () => void; children: Snippet } = $props();

    let sheet: HTMLDivElement | undefined = $state();
    let scrim: HTMLDivElement | undefined = $state();
    let handle: HTMLDivElement | undefined = $state();
    let body: HTMLDivElement | undefined = $state();
    // 面板往下移了多少（0 = 完全打開）。直接改元素的 style 與單一 rAF 合併寫入，不經過 Svelte 重新整理
    let pull = 0;
    let height = 1;
    let mounted = false;
    let scrimMounted = false;
    let grabbed = false;
    let bodyPulling = false;
    let leaving = false;
    let dragStartPull = 0;
    let dragFrame = 0;
    let pendingPull: number | null = null;
    let stopAnim = () => {};
    const finger = tracker();

    const snap = (v: number) => {
        const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
        return Math.round(v * dpr) / dpr;
    };

    function readHeight() {
        return sheet ? (height = sheet.offsetHeight || window.innerHeight || 1) : height;
    }
    function readY(el: HTMLElement) {
        const raw = getComputedStyle(el).transform;
        if (!raw || raw === "none") return 0;
        const m42 = new DOMMatrix(raw).m42;
        return Number.isFinite(m42) ? Math.max(0, m42) : 0;
    }
    function readOp(el: HTMLElement) {
        const n = parseFloat(getComputedStyle(el).opacity);
        return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
    }
    function readTr(el: HTMLElement) {
        return getComputedStyle(el).transform || "none";
    }
    function paint(y: number, op?: number) {
        pull = y;
        const r = y ? snap(y) : 0;
        if (sheet) sheet.style.transform = r ? `translate3d(0, ${r}px, 0)` : "";
        if (scrim) {
            const nextOp = op ?? Math.max(0, 1 - y / Math.max(1, height));
            scrim.style.opacity = nextOp < 1 ? String(nextOp) : "";
        }
    }
    function flushDrag() {
        if (dragFrame) {
            cancelAnimationFrame(dragFrame);
            dragFrame = 0;
        }
        if (pendingPull !== null) {
            const y = pendingPull;
            pendingPull = null;
            paint(y);
        }
    }
    function schedulePaint(y: number) {
        pendingPull = y;
        if (!dragFrame) {
            dragFrame = requestAnimationFrame(() => {
                dragFrame = 0;
                if (pendingPull === null) return;
                const next = pendingPull;
                pendingPull = null;
                paint(next);
            });
        }
    }
    function stop() {
        if (dragFrame) {
            cancelAnimationFrame(dragFrame);
            dragFrame = 0;
        }
        pendingPull = null;
        stopAnim();
        stopAnim = () => {};
    }

    // 進出場由 Svelte 的 in / out（必須 in 在前、out 在後）協調，重開時可讀出未完成退場的即時座標並銜接滑上
    function enterSheet(node: HTMLElement) {
        stop();
        const fromTr = mounted ? readTr(node) : null;
        const fromOp = mounted ? readOp(node) : 0;
        mounted = true;
        leaving = false;
        grabbed = false;
        pull = fromTr ? readY(node) : 0;
        return sheetIn(node, { fromTr, fromOp });
    }
    function enterScrim(node: HTMLElement) {
        const delayPaint = !scrimMounted;
        const fromOp = scrimMounted ? readOp(node) : 0;
        scrimMounted = true;
        return scrimIn(node, { fromOp, delayPaint });
    }
    function settleOpen() {
        if (grabbed || y0 !== null || bodyPulling || dragFrame) return;
        pull = 0;
        if (sheet) {
            sheet.style.transition = "";
            sheet.style.transform = "";
            sheet.style.opacity = "";
            sheet.style.pointerEvents = "";
        }
    }
    function settleScrim() {
        if (grabbed || y0 !== null || bodyPulling || dragFrame) return;
        if (scrim) {
            scrim.style.transition = "";
            scrim.style.opacity = "";
            scrim.style.pointerEvents = "";
        }
    }

    // 中斷滑入或彈回並開始手動拖曳：先讀取當下即時位置再取消進行中的轉場，避免瞬跳
    function grab() {
        grabbed = true;
        stop();
        readHeight();
        const curY = sheet ? readY(sheet) : pull;
        const curOp = scrim ? readOp(scrim) : Math.max(0, 1 - curY / Math.max(1, height));
        cancelSheetMotion(sheet);
        cancelSheetMotion(scrim);
        if (sheet) {
            sheet.style.transition = "";
            sheet.style.opacity = "";
        }
        if (scrim) scrim.style.transition = "";
        dragStartPull = curY;
        paint(curY, curOp);
    }

    // 放開後彈回 to：有速度時用 spring.ts 延續手指速度；無速度時用雙端點原生 CSS 轉場
    function go(to: number, v: number, done?: () => void) {
        stop();
        const finish = () => {
            if (sheet) {
                sheet.style.transition = "";
                sheet.style.opacity = "";
            }
            if (scrim) scrim.style.transition = "";
            paint(to);
            done?.();
        };
        if (Math.abs(v) > 50 || !sheet || !scrim || reducedMotion()) {
            stopAnim = springTo(pull, to, v, paint, finish);
            return;
        }
        readHeight();
        const from = pull;
        if (Math.abs(from - to) <= 0.5) {
            finish();
            return;
        }
        const sh = sheet;
        const sc = scrim;
        const fromOp = Math.max(0, 1 - from / height);
        const toOp = Math.max(0, 1 - to / height);
        sh.style.transition = "none";
        sc.style.transition = "none";
        sh.style.opacity = "";
        paint(from, fromOp);
        void sh.offsetWidth;
        const total = SHEET_IN_MS;
        const tr = `${total}ms ${SMOOTH_OUT}`;
        sh.style.transition = `transform ${tr}`;
        sc.style.transition = `opacity ${tr}`;
        sh.style.transform = to ? `translate3d(0, ${snap(to)}px, 0)` : "translate3d(0, 0, 0)";
        sc.style.opacity = String(toOp);
        let live = true;
        let timer = 0;
        const onEnd = (e: TransitionEvent) => {
            if (e.target === sh && e.propertyName === "transform") end();
        };
        const end = () => {
            if (!live) return;
            live = false;
            sh.removeEventListener("transitionend", onEnd);
            clearTimeout(timer);
            finish();
        };
        sh.addEventListener("transitionend", onEnd);
        timer = window.setTimeout(end, total + 60);
        // 動畫中又用手指拉：停在目前的位置，接著拖
        stopAnim = () => {
            if (!live) return;
            live = false;
            sh.removeEventListener("transitionend", onEnd);
            clearTimeout(timer);
            const curY = readY(sh);
            const curOp = readOp(sc);
            sh.style.transition = "";
            sc.style.transition = "";
            paint(curY, curOp);
        };
    }

    // 收起：先讀取並凍結目前即時位置／外觀再通知外層，再由延遲評估的 sheetOut / scrimOut 從該狀態收起
    function close() {
        flushDrag();
        stop();
        const curTr = sheet ? readTr(sheet) : "none";
        const curSheetOp = sheet ? readOp(sheet) : 1;
        const curOp = scrim ? readOp(scrim) : 1;
        if (sheet) pull = readY(sheet);
        cancelSheetMotion(sheet);
        cancelSheetMotion(scrim);
        if (sheet) {
            sheet.style.transition = "";
            sheet.style.transform = curTr === "none" ? "" : curTr;
            sheet.style.opacity = String(curSheetOp);
        }
        if (scrim) {
            scrim.style.transition = "";
            scrim.style.opacity = curOp < 1 ? String(curOp) : "";
        }
        onclose();
        // 外層沒有關閉（例如內容有錯，要留在編輯）：回到打開的位置
        void tick().then(() => {
            if (leaving || !sheet) return;
            grabbed = false;
            sheet.style.opacity = "";
            go(0, 0);
        });
    }
    // 退場開始時由 sheetOut 呼叫，比 close 的 tick 早。outrostart 事件比較晚，用它來判斷時，close 會以為外層沒有關閉，取消退場動畫
    function readSheetOut() {
        leaving = true;
        return { tr: sheet ? readTr(sheet) : "none", op: sheet ? readOp(sheet) : 1 };
    }
    function readScrimOut() {
        return scrim ? readOp(scrim) : 1;
    }

    $effect(() => () => {
        stop();
        cancelSheetMotion(sheet);
        cancelSheetMotion(scrim);
    });

    // 打開手機鍵盤時面板的高度不變，下半部會被鍵盤蓋住。內容的底部多留被蓋住的高度，
    // 再把正在輸入的欄位捲到看得到的地方，也不被浮在右下角的按鈕蓋住；瀏覽器已經自己捲好時不動。
    // 瀏覽器自己的捲動可能打斷這裡的捲動，所以捲動停下來以後再檢查一次。
    // 手指或滾輪動過內容以後就不再捲，等到換欄位或鍵盤改變才重新開始
    const TYPING = "textarea, select, [contenteditable=true], input:not([type=checkbox], [type=radio], [type=button], [type=range])";
    const FIELD_GAP = 24;
    // 多久沒有捲動算是停下來，以及同一個欄位最多捲幾次
    const SETTLED_MS = 150;
    const MAX_REVEALS = 4;
    $effect(() => {
        const vv = window.visualViewport;
        const el = body;
        if (!vv || !el) return;
        let frame = 0;
        let timer = 0;
        let byHand = false;
        let reveals = 0;
        const cover = () => {
            const bottom = vv.offsetTop + vv.height;
            const covered = Math.max(0, Math.round(window.innerHeight - bottom));
            el.style.setProperty("--covered", `${covered}px`);
            return { bottom, covered };
        };
        const reveal = () => {
            frame = 0;
            clearTimeout(timer);
            if (vv.scale > 1.01) return;
            const { bottom, covered } = cover();
            if (byHand || reveals >= MAX_REVEALS) return;
            const field = document.activeElement;
            // 手指正在拉面板時不捲
            if (!covered || y0 !== null || bodyPulling || !field?.matches(TYPING) || !el.contains(field)) return;
            const r = field.getBoundingClientRect();
            const top = Math.max(el.getBoundingClientRect().top, vv.offsetTop) + FIELD_GAP;
            const floating = parseFloat(getComputedStyle(el).scrollPaddingBottom) - covered || 0;
            const low = r.bottom + FIELD_GAP + floating - bottom;
            // 比畫面高的欄位（很長的備註）：瀏覽器會讓游標看得到，還看得到欄位時就不往回捲
            const tall = r.height > bottom - floating - FIELD_GAP - top;
            const by = r.top < top ? (tall && r.bottom > top ? 0 : r.top - top) : low > 0 ? Math.min(low, r.top - top) : 0;
            if (Math.abs(by) <= 1) return;
            reveals++;
            el.scrollBy({ top: by, behavior: reducedMotion() ? "instant" : "smooth" });
            later(SETTLED_MS);
        };
        const later = (ms: number) => {
            clearTimeout(timer);
            timer = window.setTimeout(reveal, ms);
        };
        const restart = () => {
            byHand = false;
            reveals = 0;
        };
        const onresize = () => {
            restart();
            if (!frame) frame = requestAnimationFrame(reveal);
        };
        // 鍵盤已經打開時換欄位，畫面的大小不變，所以等瀏覽器自己捲完再檢查
        const onfocus = () => {
            restart();
            later(300);
        };
        const onscroll = () => later(SETTLED_MS);
        // 整個畫面移動時，鍵盤蓋住的高度也會變
        const onpan = () => {
            if (vv.scale <= 1.01) cover();
            onscroll();
        };
        const onhand = () => (byHand = true);
        vv.addEventListener("resize", onresize);
        vv.addEventListener("scroll", onpan);
        el.addEventListener("scroll", onscroll, { passive: true });
        el.addEventListener("focusin", onfocus);
        el.addEventListener("touchstart", onhand, { passive: true });
        el.addEventListener("wheel", onhand, { passive: true });
        return () => {
            vv.removeEventListener("resize", onresize);
            vv.removeEventListener("scroll", onpan);
            el.removeEventListener("scroll", onscroll);
            el.removeEventListener("focusin", onfocus);
            el.removeEventListener("touchstart", onhand);
            el.removeEventListener("wheel", onhand);
            cancelAnimationFrame(frame);
            clearTimeout(timer);
        };
    });

    // 把手：一按就可以拉（觸控統一交給原生 TouchEvent；非觸控滑鼠用 PointerEvent）
    let y0: number | null = null;
    function down(e: PointerEvent) {
        if (e.pointerType === "touch") return;
        grab();
        finger.reset();
        finger.add(e.clientY);
        y0 = e.clientY - pull;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
        if (e.pointerType === "touch" || y0 === null) return;
        finger.add(e.clientY);
        schedulePaint(Math.max(0, e.clientY - y0));
    }
    function up(e: PointerEvent) {
        if (e.pointerType === "touch" || y0 === null) return;
        y0 = null;
        flushDrag();
        release(finger.velocity());
    }
    function release(v: number) {
        const dragged = pull - dragStartPull;
        if ((pull > 100 && dragged > 20) || v > 800) close();
        else go(0, v);
    }

    $effect(() => {
        const el = handle;
        if (!el) return;
        let handleId = -1;
        const findTouch = (tl: TouchList) => [...tl].find((t) => t.identifier === handleId);
        const ts = (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            handleId = e.touches[0].identifier;
            const y = e.touches[0].clientY;
            grab();
            finger.reset();
            finger.add(y);
            y0 = y - pull;
        };
        const tm = (e: TouchEvent) => {
            if (y0 === null) return;
            const t = findTouch(e.touches);
            if (!t) return;
            if (e.cancelable) e.preventDefault();
            finger.add(t.clientY);
            schedulePaint(Math.max(0, t.clientY - y0));
        };
        const te = (e: TouchEvent) => {
            if (y0 === null || !findTouch(e.changedTouches)) return;
            handleId = -1;
            y0 = null;
            flushDrag();
            release(finger.velocity());
        };
        el.addEventListener("touchstart", ts, { passive: true });
        el.addEventListener("touchmove", tm, { passive: false });
        el.addEventListener("touchend", te);
        el.addEventListener("touchcancel", te);
        return () => {
            el.removeEventListener("touchstart", ts);
            el.removeEventListener("touchmove", tm);
            el.removeEventListener("touchend", te);
            el.removeEventListener("touchcancel", te);
        };
    });

    // 內容：已經捲到最上面時再往下滑，就變成拉面板（不能用 pointer events，要擋掉瀏覽器的捲動，所以用 touch events）
    $effect(() => {
        if (!body) return;
        const el = body;
        let start: number | null = null;
        let pulling = false;
        const ts = (e: TouchEvent) => {
            start = e.touches[0].clientY;
            pulling = false;
            bodyPulling = false;
            finger.reset();
        };
        const tm = (e: TouchEvent) => {
            if (start === null) return;
            const y = e.touches[0].clientY;
            if (!pulling && el.scrollTop <= 0 && y > start) {
                pulling = true;
                bodyPulling = true;
                grab();
                y0 = null;
                start = y - pull;
            }
            if (pulling) {
                if (e.cancelable) e.preventDefault();
                finger.add(y);
                schedulePaint(Math.max(0, y - start));
            }
        };
        const te = () => {
            if (pulling) {
                bodyPulling = false;
                flushDrag();
                release(finger.velocity());
            }
            start = null;
            pulling = false;
        };
        el.addEventListener("touchstart", ts, { passive: true });
        el.addEventListener("touchmove", tm, { passive: false });
        el.addEventListener("touchend", te);
        el.addEventListener("touchcancel", te);
        return () => {
            bodyPulling = false;
            el.removeEventListener("touchstart", ts);
            el.removeEventListener("touchmove", tm);
            el.removeEventListener("touchend", te);
            el.removeEventListener("touchcancel", te);
        };
    });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
    class="scrim"
    bind:this={scrim}
    onclick={close}
    in:enterScrim|global
    out:scrimOut|global={readScrimOut}
    onintroend={settleScrim}
></div>
<div
    class="sheet"
    role="dialog"
    aria-label={label}
    bind:this={sheet}
    in:enterSheet|global
    out:sheetOut|global={readSheetOut}
    onintroend={settleOpen}
>
    <div class="handle" aria-hidden="true" bind:this={handle} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}><span></span></div>
    <div class="body" bind:this={body} use:guardDanger>{@render children()}</div>
</div>

<style>
    /* 固定在畫面上（整頁用瀏覽器本身捲動）；進出動畫由 ui/motion.ts 的原生雙端點轉場負責 */
    .scrim {
        opacity: 1;
        z-index: 20;
        position: fixed;
        inset: 0;
        background: var(--scrim);
        will-change: opacity;
        contain: strict;
    }
    .sheet {
        transform: translate3d(0, 0, 0);
        transform-origin: center bottom;
        z-index: 21;
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        top: calc(env(safe-area-inset-top) + 96px);
        display: flex;
        flex-direction: column;
        border-radius: var(--radius-l) var(--radius-l) 0 0;
        background: var(--panel);
        box-shadow: 0 -2px 16px rgba(var(--shadow-rgb), 0.14);
        overflow: hidden;
        will-change: transform, opacity;
        isolation: isolate;
    }
    .handle {
        flex: none;
        height: 24px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: grab;
        touch-action: none;
    }
    .handle span {
        width: 36px;
        height: 4px;
        border-radius: 2px;
        background: var(--sep);
    }
    .body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        /* 被手機鍵盤蓋住的高度，由上面的程式更新 */
        --covered: 0px;
        /* 浮在右下角的按鈕（data-floating）和它下面的留白，沒有時是 0 */
        --floating: 0px;
        --below: calc(max(env(safe-area-inset-bottom), var(--covered)) + var(--floating));
        /* 左右的留白。滿版的內容用它抵掉 */
        --body-l: var(--space-4);
        --body-r: var(--space-4);
        padding: 0 var(--body-r) calc(var(--space-6) + var(--below)) var(--body-l);
        scroll-padding-bottom: var(--below);
    }
    .body:has(:global([data-floating])) {
        /* 離下緣 16、按鈕 44、玻璃上下各 4，再空 8 */
        --floating: calc(var(--space-4) + var(--control-l) + var(--space-2) + var(--space-2));
    }
</style>
