<script lang="ts">
    import { untrack, type Snippet } from "svelte";
    import { easeTime, springOut, springTo, tracker } from "../spring";

    // 手機的底部面板：從下面滑上來，後面蓋一層暗色；沒有 ×
    // 關閉：點暗處、往下拉把手，或內容已經捲到最上面時再往下滑（面板是從下面上來的，所以往下滑就收回去）
    // 放開手指時：拉超過 100px 或往下甩就收起來，不然彈回去；動畫從手指的速度接著動（spring.ts，和其他動畫同一條曲線）
    // 內容由使用的頁面放進來（例如小地圖和行程詳情）
    let { label, onclose, children }: { label: string; onclose: () => void; children: Snippet } = $props();

    let sheet: HTMLDivElement | undefined = $state();
    let scrim: HTMLDivElement | undefined = $state();
    let body: HTMLDivElement | undefined = $state();
    // 面板往下移了多少（0 = 完全打開）。直接改元素的 style，不經過 Svelte 重新整理，動畫才不會掉幀
    let pull = 0;
    let height = 1;
    let stop = () => {};
    const finger = tracker();

    function paint(y: number) {
        pull = y;
        if (sheet) sheet.style.transform = `translate3d(0, ${y}px, 0)`;
        if (scrim) scrim.style.opacity = String(Math.max(0, 1 - y / height));
    }
    // 動畫中讓面板自己一個圖層（移動時不用重畫）；停下來就拿掉
    function layer(on: boolean) {
        if (sheet) sheet.style.willChange = on ? "transform" : "";
    }
    // 動到 to：沒有速度時用瀏覽器的動畫（Web Animations，在合成執行緒上跑，不經過每一格的 JavaScript）；
    // 放開手指有速度時用 spring.ts 從手指的速度接著動（直接改 style）
    function go(to: number, v: number, done?: () => void) {
        stop();
        layer(true);
        const finish = () => {
            layer(false);
            done?.();
        };
        if (Math.abs(v) > 50 || !sheet || !scrim || matchMedia("(prefers-reduced-motion: reduce)").matches) {
            stop = springTo(pull, to, v, paint, finish);
            return;
        }
        const css = getComputedStyle(document.documentElement);
        const opts = { duration: parseFloat(css.getPropertyValue("--ease-time")) * 1000 || 470, easing: css.getPropertyValue("--ease").trim() || "ease-out" };
        const from = pull;
        const a = sheet.animate([{ transform: `translate3d(0, ${from}px, 0)` }, { transform: `translate3d(0, ${to}px, 0)` }], opts);
        const b = scrim.animate([{ opacity: Math.max(0, 1 - from / height) }, { opacity: Math.max(0, 1 - to / height) }], opts);
        paint(to);
        let live = true;
        a.onfinish = () => {
            if (!live) return;
            live = false;
            finish();
        };
        // 動畫中又用手指拉：停在目前的位置，接著拖
        stop = () => {
            if (!live) return;
            live = false;
            const m = sheet ? new DOMMatrix(getComputedStyle(sheet).transform) : null;
            a.cancel();
            b.cancel();
            if (m) paint(m.m42);
        };
    }
    // 收起：馬上通知外層（狀態馬上改，下面的卡片馬上可以點）；面板和暗色由 out 動畫從目前的位置慢慢退出，退出中不接收點擊
    function close() {
        stop();
        onclose();
    }
    // 退出動畫的曲線和時間：spring.ts 的 springOut、easeTime（和其他動畫同一條曲線）
    function sheetOut(_node: HTMLElement) {
        const from = pull;
        const to = height;
        return {
            duration: easeTime(),
            easing: springOut,
            css: (t: number) => `pointer-events: none; transform: translate3d(0, ${from + (to - from) * (1 - t)}px, 0)`,
        };
    }
    function scrimOut(_node: HTMLElement) {
        const from = Math.max(0, 1 - pull / height);
        return {
            duration: easeTime(),
            easing: springOut,
            css: (t: number) => `pointer-events: none; opacity: ${from * t}`,
        };
    }
    // 打開：從下面滑上來（只在面板出現時跑一次；untrack：不能讓這段跟著狀態重跑）
    $effect(() => {
        const el = sheet;
        if (!el) return;
        untrack(() => {
            height = el.offsetHeight || 1;
            paint(height);
            go(0, 0);
        });
        return () => stop();
    });

    // 把手：一按就可以拉
    let y0: number | null = null;
    function down(e: PointerEvent) {
        stop();
        layer(true);
        finger.reset();
        y0 = e.clientY - pull;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
        if (y0 === null) return;
        finger.add(e.clientY);
        paint(Math.max(0, e.clientY - y0));
    }
    function up() {
        if (y0 === null) return;
        y0 = null;
        release(finger.velocity());
    }
    function release(v: number) {
        if (pull > 100 || v > 800) close();
        else go(0, v);
    }

    // 內容：已經捲到最上面時再往下滑，就變成拉面板（不能用 pointer events，要擋掉瀏覽器的捲動，所以用 touch events）
    $effect(() => {
        if (!body) return;
        const el = body;
        let start: number | null = null;
        let pulling = false;
        const ts = (e: TouchEvent) => {
            start = e.touches[0].clientY;
            pulling = false;
            finger.reset();
        };
        const tm = (e: TouchEvent) => {
            if (start === null) return;
            const y = e.touches[0].clientY;
            if (!pulling && el.scrollTop <= 0 && y > start) {
                pulling = true;
                stop();
                layer(true);
                y0 = null;
                start = y - pull;
            }
            if (pulling) {
                e.preventDefault();
                finger.add(y);
                paint(Math.max(0, y - start));
            }
        };
        const te = () => {
            if (pulling) release(finger.velocity());
            start = null;
            pulling = false;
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
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" bind:this={scrim} onclick={close} out:scrimOut|global></div>
<div class="sheet" role="dialog" aria-label={label} bind:this={sheet} out:sheetOut|global>
    <div class="handle" aria-hidden="true" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}><span></span></div>
    <div class="body" bind:this={body}>{@render children()}</div>
</div>

<style>
    /* 固定在畫面上（整頁用瀏覽器本身捲動） */
    /* 第一格先放在畫面外、暗色先透明，程式接著從這裡開始動畫（不會先閃一下完整的面板） */
    .scrim {
        opacity: 0;
        z-index: 20;
        position: fixed;
        inset: 0;
        background: var(--scrim);
    }
    .sheet {
        transform: translate3d(0, 100%, 0);
        z-index: 21;
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        top: calc(env(safe-area-inset-top) + 96px);
        display: flex;
        flex-direction: column;
        border-radius: 16px 16px 0 0;
        background: var(--panel);
        box-shadow: 0 -4px 24px rgba(var(--shadow-rgb), 0.18);
        overflow: hidden;
    }
    .handle {
        flex: none;
        height: 26px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: grab;
        touch-action: none;
    }
    .handle span {
        width: 36px;
        height: 5px;
        border-radius: 3px;
        background: var(--sep);
    }
    .body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 0 16px calc(34px + env(safe-area-inset-bottom));
    }
</style>
