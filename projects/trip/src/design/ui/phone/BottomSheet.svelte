<script lang="ts">
    import { untrack, type Snippet } from "svelte";
    import { springTo, tracker } from "../spring";

    // 手機的底部面板：從下面滑上來，後面蓋一層暗色；沒有 ×
    // 關閉：點暗處、往下拉把手，或內容已經捲到最上面時再往下滑（面板是從下面上來的，所以往下滑就收回去）
    // 放開手指時：拉超過 100px 或往下甩就收起來，不然彈回去；動畫從手指的速度接著動（spring.ts，和其他動畫同一條曲線）
    // 內容由使用的頁面放進來（例如小地圖和行程詳情）
    let { label, onclose, children }: { label: string; onclose: () => void; children: Snippet } = $props();

    let sheet: HTMLDivElement | undefined = $state();
    let body: HTMLDivElement | undefined = $state();
    // 面板往下移了多少（0 = 完全打開）
    let pull = $state(0);
    let height = $state(1);
    let stop = () => {};
    const finger = tracker();

    function go(to: number, v: number, done?: () => void) {
        stop();
        stop = springTo(pull, to, v, (x) => (pull = x), done);
    }
    function close(v = 0) {
        go(height, Math.max(v, 0), onclose);
    }
    // 打開：從下面滑上來（只在面板出現時跑一次；untrack：動畫會一直改 pull，不能讓這段跟著重跑）
    $effect(() => {
        const el = sheet;
        if (!el) return;
        untrack(() => {
            height = el.offsetHeight;
            pull = height;
            go(0, 0);
        });
        return () => stop();
    });

    // 把手：一按就可以拉
    let y0: number | null = null;
    function down(e: PointerEvent) {
        stop();
        finger.reset();
        y0 = e.clientY - pull;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
        if (y0 === null) return;
        finger.add(e.clientY);
        pull = Math.max(0, e.clientY - y0);
    }
    function up() {
        if (y0 === null) return;
        y0 = null;
        release(finger.velocity());
    }
    function release(v: number) {
        if (pull > 100 || v > 800) close(v);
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
                y0 = null;
                start = y - pull;
            }
            if (pulling) {
                e.preventDefault();
                finger.add(y);
                pull = Math.max(0, y - start);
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
<div class="scrim" style:opacity={1 - pull / height} onclick={() => close()}></div>
<div class="sheet" role="dialog" aria-label={label} bind:this={sheet} style:transform="translateY({pull}px)">
    <div class="handle" aria-hidden="true" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}><span></span></div>
    <div class="body" bind:this={body}>{@render children()}</div>
</div>

<style>
    /* 固定在畫面上（整頁用瀏覽器本身捲動） */
    .scrim {
        z-index: 20;
        position: fixed;
        inset: 0;
        background: var(--scrim);
    }
    .sheet {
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
