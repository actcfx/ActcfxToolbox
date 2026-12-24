<script lang="ts" module>
    export interface RailItem {
        /** 頁面上目標元素的 id（點刻度會捲到這裡） */
        id: string;
        /** 刻度的名稱（螢幕閱讀器和預覽卡標題用），例如「第4課」 */
        label: string;
        /** 預覽卡第二行的小字，例如「一般動詞 · 5 個動詞」 */
        sub?: string;
        /** 預覽卡的內文（最多三行，手機兩行） */
        body?: string;
        /** 預覽卡內文的語言（例如 ja） */
        lang?: string;
    }
    export interface RailGroup {
        /** 這組開頭的元素 id（例如區段標題） */
        id: string;
        label: string;
        items: RailItem[];
    }
</script>

<script lang="ts">
    import GlassSurface from "../base/GlassSurface.svelte";
    import { FAST_MS, QUICK_MS, reducedMotion, smoothOut } from "../../ui/motion";

    // 側邊的刻度索引：長頁面的快速跳轉（例如日語動詞的課次）。固定在畫面右側，每個項目是一條短刻度。
    //   只展開目前所在的那一組刻度；滑鼠移到其他組的名稱上時換成那一組，離開後換回來。
    //   滑鼠靠近時刻度放大（越近越大），左邊出現預覽卡（GlassSurface）；目前位置的標記滑到新的刻度。
    //   點一下平滑捲動；按住上下拖曳時，頁面跟著手指立刻跳到對應的項目（手機也一樣）。
    //   第一組的開頭捲到畫面上方以前不顯示。組名按下時呼叫 onlabel（例如打開總覽）；沒有提供時捲到那一組的開頭。
    //   手機（760px 以下）：只有刻度，貼在畫面右邊，預覽卡比較窄。
    // 目前位置依目標元素的 scroll-margin-top 判斷，和 NavBar 的章節連結一樣。
    let {
        groups,
        label = "索引",
        onlabel,
    }: {
        groups: RailGroup[];
        label?: string;
        onlabel?: (groupId: string) => void;
    } = $props();

    let rail: HTMLElement | undefined = $state();
    let current = $state("");
    let currentGroup = $state("");
    let hoverGroup = $state("");
    let visible = $state(false);
    let hovering = $state(false);
    let dragging = $state(false);
    let hoverId = $state("");
    let peekY = $state(0);
    let peekX = $state(0);
    let markerY = $state(0);
    let markerOn = $state(false);

    const openGroup = $derived(hoverGroup || currentGroup || groups[0]?.id || "");
    const maxCount = $derived(Math.max(1, ...groups.map((g) => g.items.length)));
    const itemById = $derived(new Map(groups.flatMap((g) => g.items.map((it) => [it.id, it] as const))));
    const peekItem = $derived(hoverId ? itemById.get(hoverId) : undefined);

    // ── 目前位置：最後一個已經捲到 scroll-margin-top 的項目 ──
    $effect(() => {
        const items = groups.flatMap((g) => g.items.map((it) => ({ it, g: g.id })));
        const first = document.getElementById(groups[0]?.id ?? "");
        let frame = 0;
        function sync() {
            frame = 0;
            const el0 = items[0] && document.getElementById(items[0].it.id);
            const margin = el0 ? parseFloat(getComputedStyle(el0).scrollMarginTop) || 0 : 0;
            const limit = margin + 1;
            let cur = "";
            let grp = "";
            for (const { it, g } of items) {
                const el = document.getElementById(it.id);
                if (!el) continue;
                if (el.getBoundingClientRect().top <= limit) {
                    cur = it.id;
                    grp = g;
                } else break;
            }
            // 還沒捲到第一個項目，但已經在某一組的開頭：算那一組
            if (!grp) {
                for (const g of groups) {
                    const el = document.getElementById(g.id);
                    if (el && el.getBoundingClientRect().top <= innerHeight / 2) grp = g.id;
                }
            }
            current = cur;
            currentGroup = grp;
            // 第一組的開頭捲到畫面上方（停靠位置再往下 40px 以內）才顯示
            visible = !!first && first.getBoundingClientRect().top <= margin + 40;
        }
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(sync);
        };
        sync();
        addEventListener("scroll", schedule, { passive: true });
        addEventListener("resize", schedule);
        return () => {
            cancelAnimationFrame(frame);
            removeEventListener("scroll", schedule);
            removeEventListener("resize", schedule);
        };
    });

    // ── 刻度和放大 ──
    const R = 56; // 放大影響的範圍（px）
    let amp = 0; // 放大的強度 0..1：滑鼠進來時漸強，離開時漸弱
    let ampFrame = 0;
    let lastY = -1;

    function ticks(): HTMLElement[] {
        return rail ? [...rail.querySelectorAll<HTMLElement>(".grp.open .tk")] : [];
    }
    function centers() {
        return ticks().map((el) => {
            const r = el.getBoundingClientRect();
            return [el, r.top + r.height / 2] as const;
        });
    }
    function magnify(y: number) {
        for (const [el, c] of centers()) {
            const k = Math.max(0, 1 - Math.abs(c - y) / R);
            const e = k * k * (3 - 2 * k) * amp;
            el.style.setProperty("--sx", (1 + 2.6 * e).toFixed(3));
            el.style.setProperty("--sy", (1 + e / 1.5).toFixed(3));
            el.style.setProperty("--o", (0.55 + 0.45 * e).toFixed(2));
        }
    }
    function unmagnify() {
        rail?.querySelectorAll<HTMLElement>(".tk").forEach((el) => {
            el.style.removeProperty("--sx");
            el.style.removeProperty("--sy");
            el.style.removeProperty("--o");
        });
    }
    // 從目前的強度接著變，中途進出不會跳
    function ramp(to: number, ms: number, done?: () => void) {
        cancelAnimationFrame(ampFrame);
        if (reducedMotion()) ms = 1;
        const from = amp;
        const t0 = performance.now();
        const step = (now: number) => {
            const p = Math.min(1, (now - t0) / ms);
            amp = from + (to - from) * smoothOut(p);
            if (lastY >= 0) magnify(lastY);
            if (p < 1) ampFrame = requestAnimationFrame(step);
            else done?.();
        };
        ampFrame = requestAnimationFrame(step);
    }

    // 離指標最近的刻度；不是拖曳時，距離超過 14px 就不算
    function nearest(y: number, force: boolean) {
        let best: HTMLElement | null = null;
        let dist = Infinity;
        for (const [el, c] of centers()) {
            const d = Math.abs(c - y);
            if (d < dist) {
                dist = d;
                best = el;
            }
        }
        return best && (force || dist <= 14) ? best : null;
    }

    function point(x: number, y: number) {
        lastY = y;
        magnify(y);
        const tk = nearest(y, dragging);
        hoverId = tk?.dataset.id ?? "";
        if (tk && rail) {
            peekX = rail.getBoundingClientRect().left - 12;
            peekY = y;
        }
        return tk;
    }

    function jump(id: string, smooth: boolean) {
        const el = document.getElementById(id);
        if (!el) return;
        el.scrollIntoView({ block: "start", behavior: smooth && !reducedMotion() ? "smooth" : "instant" });
    }

    // ── 指標事件 ──
    let moveFrame = 0;
    let leaveTimer = 0;
    let dragTarget = "";
    let pending = { x: 0, y: 0 };

    function onenter() {
        clearTimeout(leaveTimer);
        hovering = true;
        ramp(1, FAST_MS);
    }
    function onmove(e: PointerEvent) {
        pending = { x: e.clientX, y: e.clientY };
        if (moveFrame) return;
        moveFrame = requestAnimationFrame(() => {
            moveFrame = 0;
            const onLabel = (document.elementFromPoint(pending.x, pending.y) as Element | null)?.closest(".glabel");
            if (onLabel && !dragging) {
                lastY = pending.y;
                magnify(pending.y);
                hoverId = "";
                return;
            }
            const tk = point(pending.x, pending.y);
            if (dragging && tk && tk.dataset.id !== dragTarget) {
                dragTarget = tk.dataset.id!;
                jump(dragTarget, false);
            }
        });
    }
    function leave() {
        hovering = false;
        hoverId = "";
        ramp(0, QUICK_MS, () => {
            if (!hovering) {
                unmagnify();
                lastY = -1;
            }
        });
        clearTimeout(leaveTimer);
        leaveTimer = window.setTimeout(() => {
            if (!hovering && !dragging) hoverGroup = "";
        }, 450);
    }
    function ondown(e: PointerEvent) {
        if ((e.target as Element).closest(".glabel")) return;
        e.preventDefault();
        dragging = true;
        if (!hovering) onenter();
        try {
            rail?.setPointerCapture(e.pointerId);
        } catch {
            // 有些瀏覽器在元素剛出現時不能捕捉，拖曳仍然可以用
        }
        const tk = point(e.clientX, e.clientY);
        dragTarget = tk?.dataset.id ?? "";
        if (dragTarget) jump(dragTarget, true);
    }
    function onup(e: PointerEvent) {
        if (!dragging) return;
        dragging = false;
        try {
            rail?.releasePointerCapture(e.pointerId);
        } catch {
            // 已經放開
        }
        if (dragTarget) history.replaceState(null, "", `#${dragTarget}`);
        const r = rail?.getBoundingClientRect();
        const inside = !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (e.pointerType !== "mouse" || !inside) leave();
    }

    function pickLabel(id: string) {
        if (onlabel) onlabel(id);
        else jump(id, true);
    }

    // ── 目前位置的標記：滑到目前項目的刻度；打開的不是目前那一組時藏起來 ──
    $effect(() => {
        void current;
        void openGroup;
        if (!rail) return;
        const node = rail;
        let frame = 0;
        const until = performance.now() + 400; // 換組時高度還在變，跟著量到動畫結束
        const measure = () => {
            const tk = current ? node.querySelector<HTMLElement>(`.grp.open .tk[data-id="${CSS.escape(current)}"]`) : null;
            markerOn = !!tk;
            if (tk) {
                let y = tk.offsetHeight / 2;
                for (let el: HTMLElement | null = tk; el && el !== node; el = el.offsetParent as HTMLElement | null) y += el.offsetTop;
                markerY = y;
            }
            if (performance.now() < until) frame = requestAnimationFrame(measure);
        };
        measure();
        return () => cancelAnimationFrame(frame);
    });
</script>

<nav
    class="rail"
    class:show={visible}
    class:dragging
    class:hovering
    aria-label={label}
    bind:this={rail}
    style:--count={maxCount}
    onpointerenter={onenter}
    onpointerleave={() => !dragging && leave()}
    onpointermove={onmove}
    onpointerdown={ondown}
    onpointerup={onup}
    onpointercancel={onup}
>
    {#each groups as g (g.id)}
        <div class="grp" class:open={g.id === openGroup}>
            <button type="button" class="glabel" class:cur={g.id === currentGroup} onpointerenter={() => !dragging && (hoverGroup = g.id)} onclick={() => pickLabel(g.id)}>{g.label}</button>
            <div class="ticks" inert={g.id !== openGroup}>
                <div class="ticks-in">
                    {#each g.items as it (it.id)}
                        <a
                            class="tk"
                            class:on={it.id === current}
                            class:hov={it.id === hoverId}
                            href="#{it.id}"
                            data-id={it.id}
                            aria-label={it.label}
                            aria-current={it.id === current ? "location" : undefined}
                            onclick={(e) => e.preventDefault()}
                        ></a>
                    {/each}
                </div>
            </div>
        </div>
    {/each}
    <span class="marker" class:vis={markerOn && !hovering} style:transform="translateY({markerY}px)"></span>
</nav>

{#if peekItem && hovering}
    <div class="peek" style:top="{peekY}px" style:left="{peekX}px" aria-hidden="true">
        <GlassSurface radius="var(--radius-l)">
            <div class="pk">
                <div class="pk-t">{peekItem.label}</div>
                {#if peekItem.sub}<div class="pk-s">{peekItem.sub}</div>{/if}
                {#if peekItem.body}<div class="pk-b" lang={peekItem.lang}>{peekItem.body}</div>{/if}
            </div>
        </GlassSurface>
    </div>
{/if}

<style>
    .rail {
        --tick-h: min(calc(var(--count) * 8px), calc(100vh - 240px));
        position: fixed;
        z-index: 9;
        top: 50%;
        right: max(4px, calc((100vw - 1120px) / 2 - 80px));
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: var(--space-2);
        width: 64px;
        padding: var(--space-2);
        box-sizing: border-box;
        transform: translate(12px, -50%);
        opacity: 0;
        pointer-events: none;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        /* 這裡是離開的時間，出現的時間在 .show */
        transition:
            opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .rail.show {
        transition-duration: calc(0.25s * var(--motion-scale, 1));
        transform: translate(0, -50%);
        opacity: 1;
        pointer-events: auto;
    }
    /* 滑鼠稍微偏離刻度時不要馬上失去懸停 */
    .rail::before {
        content: "";
        position: absolute;
        inset: -24px -4px -24px -20px;
    }
    .grp {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        width: 100%;
    }
    .glabel {
        position: relative;
        padding: var(--space-1) 0;
        border: 0;
        background: transparent;
        color: var(--ink2);
        font: inherit;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        font-weight: var(--bold);
        white-space: nowrap;
        cursor: pointer;
        opacity: 0.7;
        transition: opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .glabel.cur,
    .grp.open .glabel {
        opacity: 1;
    }
    @media (hover: hover) {
        .glabel:hover {
            color: var(--ink);
        }
    }
    /* 只展開打開的那一組：高度在 0 和 --tick-h 之間滑動。收起和展開的時間一樣，索引的總高度才不會變 */
    .ticks {
        width: 100%;
        height: 0;
        overflow: hidden;
        transition: height calc(0.35s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .grp.open .ticks {
        height: var(--tick-h);
    }
    .ticks-in {
        display: flex;
        flex-direction: column;
        height: var(--tick-h);
    }
    .tk {
        flex: 1 1 0;
        min-height: 4px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        cursor: pointer;
    }
    .tk::after {
        content: "";
        width: 8px;
        height: 1.5px;
        border-radius: 1px;
        background: var(--ink2);
        opacity: var(--o, 0.55);
        transform-origin: right center;
        transform: scale(var(--sx, 1), var(--sy, 1));
    }
    /* 平常由 .marker 標出目前位置（才能滑過去）；滑鼠在索引上時標記藏起來，改成刻度本身變深 */
    .rail.hovering .tk.on::after,
    .tk.hov::after {
        opacity: 1;
        background: var(--ink);
    }
    /* 目前位置：一條比較深的刻度，換位置時滑過去 */
    .marker {
        position: absolute;
        top: -0.75px;
        right: 8px;
        width: 8px;
        height: 1.5px;
        border-radius: 1px;
        background: var(--ink);
        opacity: 0;
        pointer-events: none;
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .marker.vis {
        opacity: 1;
    }
    .peek {
        position: fixed;
        z-index: 20;
        width: 320px;
        transform: translate(-100%, -28px);
        pointer-events: none;
    }
    .pk {
        padding: var(--space-3) var(--space-4) var(--space-4);
    }
    .pk-t {
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-weight: var(--bold);
    }
    .pk-s {
        color: var(--ink2);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .pk-b {
        display: -webkit-box;
        margin-top: var(--space-2);
        overflow: hidden;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        -webkit-line-clamp: 3;
        line-clamp: 3;
        -webkit-box-orient: vertical;
    }
    @media (prefers-reduced-motion: reduce) {
        .rail,
        .glabel,
        .ticks,
        .marker {
            transition: none;
        }
    }
    /* 手機：只有刻度，貼在右邊 */
    @media (max-width: 760px) {
        .rail {
            right: 0;
            width: 28px;
            gap: 0;
            padding: var(--space-2) var(--space-1) var(--space-2) 0;
        }
        .rail::before {
            inset: -24px 0 -24px -8px;
        }
        .glabel {
            display: none;
        }
        .grp:not(.open) {
            display: none;
        }
        .marker {
            right: 4px;
        }
        .peek {
            width: min(260px, calc(100vw - 72px));
        }
        .pk {
            padding: var(--space-3);
        }
        .pk-b {
            -webkit-line-clamp: 2;
            line-clamp: 2;
        }
    }
</style>
