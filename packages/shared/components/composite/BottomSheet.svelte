<script lang="ts">
    import { tick, type Snippet } from "svelte";
    import { springTo, tracker } from "../../ui/spring";
    import { SHEET_IN_MS, SHEET_OUT_MS, SMOOTH_OUT, cancelSheetMotion, reducedMotion, scrimIn, scrimOut, sheetIn, sheetOut } from "../../ui/motion";

    // 手機的底部面板：由 ui/motion.ts 的原生雙端點合成屬性轉場（sheetIn / sheetOut / scrimIn / scrimOut）負責開關；沒有 ×。
    // 關閉：點暗處、往下拉把手，或內容已經捲到最上面時再往下滑（面板是從下面上來的，所以往下滑就收回去）。
    // 放開手指時：拉超過一定距離或往下甩就帶速度收起，不然從手指位置順著速度彈回（spring.ts）。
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
    let closeVel = 0;
    let closeDragged = false;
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
        closeVel = 0;
        closeDragged = false;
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
    function close(v = 0, dragged = false) {
        flushDrag();
        stop();
        readHeight();
        const curY = sheet ? readY(sheet) : pull;
        const curTr = sheet ? readTr(sheet) : "none";
        const curSheetOp = sheet ? readOp(sheet) : 1;
        const curOp = scrim ? readOp(scrim) : Math.max(0, 1 - curY / height);
        cancelSheetMotion(sheet);
        cancelSheetMotion(scrim);
        if (sheet) sheet.style.transition = "";
        if (scrim) scrim.style.transition = "";
        closeVel = v;
        closeDragged = dragged;
        if (dragged) {
            if (sheet) sheet.style.opacity = "";
            paint(curY, curOp);
        } else {
            pull = curY;
            if (sheet) {
                sheet.style.transform = curTr === "none" ? "" : curTr;
                sheet.style.opacity = String(curSheetOp);
            }
            if (scrim) scrim.style.opacity = curOp < 1 ? String(curOp) : "";
        }
        onclose();
        // 外層沒有關閉（例如內容有錯，要留在編輯）：回到打開的位置
        void tick().then(() => {
            if (leaving || !sheet) return;
            closeVel = 0;
            closeDragged = grabbed = false;
            sheet.style.opacity = "";
            go(0, 0);
        });
    }
    function readSheetOut() {
        const to = readHeight();
        const from = sheet ? readY(sheet) : pull;
        const tr = sheet ? readTr(sheet) : "none";
        const op = sheet ? readOp(sheet) : 1;
        const v = closeVel;
        const dragged = closeDragged;
        closeVel = 0;
        closeDragged = false;
        return { from, to, v, dragged, tr, op };
    }
    function readScrimOut() {
        return {
            op: scrim ? readOp(scrim) : Math.max(0, 1 - pull / height),
            ms: closeDragged ? SHEET_IN_MS : SHEET_OUT_MS,
        };
    }

    $effect(() => () => {
        stop();
        cancelSheetMotion(sheet);
        cancelSheetMotion(scrim);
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
        if ((pull > 100 && dragged > 20) || v > 800) close(Math.max(0, v), true);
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
    onclick={() => close(0)}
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
    onoutrostart={() => (leaving = true)}
>
    <div class="handle" aria-hidden="true" bind:this={handle} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}><span></span></div>
    <div class="body" bind:this={body}>{@render children()}</div>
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
        padding: 0 var(--space-4) calc(var(--space-8) + env(safe-area-inset-bottom));
    }
</style>
