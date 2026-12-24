<script lang="ts">
    import { GlassSurface, HoldTarget, Icon } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { dockSlide } from "@toolbox/shared/ui/motion";
    import { DOCK_HOLD } from "../../design/ui/reorder";

    // 手機拖卡片時畫面側邊的捷徑（由基礎元件 GlassSurface、HoldTarget 與 Icon 組成）：
    //   在景點池（右邊）：先出現行程圖示，拖上去後垂直展開成所有天數；停 0.35 秒切換到那一天並繼續拖，直接放開加到那一天最後並跳過去
    //   在行程表（左邊）：出現景點池圖示；停 0.35 秒切換到景點池並繼續拖，直接放開加到景點池最後並跳過去
    let {
        side,
        days,
        expanded,
        hoverKey,
        droppedKey = "",
        holdMs = DOCK_HOLD,
        el = $bindable<HTMLElement | null>(null),
    }: {
        side: "left" | "right";
        days: { n: string; label: string }[];
        expanded: boolean;
        hoverKey: string;
        droppedKey?: string;
        holdMs?: number;
        el?: HTMLElement | null;
    } = $props();

    const leftOn = $derived(side === "left" && (hoverKey === "pool" || droppedKey === "pool"));
    const leftPop = $derived(side === "left" && droppedKey === "pool");
    const expH = $derived(days.length * 48 + Math.max(0, days.length - 1) * 4 + 12);
    const collapseSY = $derived(Math.max(0.18, Math.min(1, 52 / expH)));
</script>

<div
    class="dock"
    class:left={side === "left"}
    class:right={side === "right"}
    bind:this={el}
    in:dockSlide={{ dir: side === "right" ? 1 : -1, out: false }}
    out:dockSlide={{ dir: side === "right" ? 1 : -1, out: true }}
    aria-hidden="true"
>
    {#if side === "left"}
        <GlassSurface shadow="pop" radius="var(--radius-full)" class="pill {leftOn ? 'on' : ''}">
            <HoldTarget active={leftOn} progress={hoverKey === "pool"} pop={leftPop} {holdMs} fill>
                <Icon d={ic.pin} size={24} shift />
            </HoldTarget>
        </GlassSurface>
    {:else}
        <!-- 展開只靠固定尺寸毛玻璃層的 transform / opacity；[data-dock-day] 不縮放，從一開始就有最終命中座標 -->
        <div class="pill" class:exp={expanded} style:--days={days.length} style:--sy={collapseSY}>
            <GlassSurface shadow="pop" radius="var(--radius-full)" class="fab {expanded ? 'hide' : ''}">
                <Icon d={ic.cal} size={24} />
            </GlassSurface>
            <GlassSurface shadow="pop" radius="var(--radius-l)" class="panel {expanded ? 'show' : ''}">{""}</GlassSurface>
            <div class="days" class:show={expanded}>
                {#each days as d, i (d.n)}
                    {@const key = "day:" + i}
                    {@const on = hoverKey === key || droppedKey === key}
                    <HoldTarget active={on} progress={hoverKey === key} pop={droppedKey === key} {holdMs} bar data-dock-day={i}>
                        <span class="dn t">{d.n}</span>
                        <span class="dd t" class:on>{d.label.split("（")[0]}</span>
                    </HoldTarget>
                {/each}
            </div>
        </div>
    {/if}
</div>

<style>
    /* 層級高於拖起來的卡片（z-index 60），靠邊緣時不會被卡片蓋住 */
    .dock {
        position: fixed;
        top: 62%;
        transform: translate3d(0, -50%, 0);
        z-index: 62;
        pointer-events: none;
        user-select: none;
        -webkit-user-select: none;
    }
    .dock.right {
        right: 8px;
    }
    .dock.left {
        left: 8px;
    }
    .dock.left :global(.pill) {
        width: 52px;
        height: 52px;
        position: relative;
        overflow: hidden;
        isolation: isolate;
        display: flex;
        align-items: center;
        justify-content: center;
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .dock.left :global(.pill.on) {
        background: var(--accent);
        color: var(--accent-ink);
        transform: scale(1.08);
    }
    .dock.right .pill {
        width: 52px;
        height: 52px;
        position: relative;
    }
    .dock :global(.fab) {
        width: 52px;
        height: 52px;
        position: relative;
        z-index: 1;
        overflow: hidden;
        isolation: isolate;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 1;
        visibility: visible;
        transform: scale(1);
        will-change: transform, opacity;
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            visibility 0s;
    }
    .dock :global(.fab.hide) {
        opacity: 0;
        visibility: hidden;
        transform: scale(0.72);
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            visibility 0s linear calc(0.15s * var(--motion-scale, 1));
    }
    .dock :global(.panel) {
        position: absolute;
        right: 0;
        top: 50%;
        width: 68px;
        height: min(calc(var(--days) * 48px + (var(--days) - 1) * 4px + 8px), calc(76dvh - 192px));
        overflow: hidden;
        isolation: isolate;
        transform-origin: right center;
        transform: translate3d(0, -50%, 0) scale(0.7647, var(--sy));
        opacity: 0;
        visibility: hidden;
        will-change: transform, opacity;
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            visibility 0s linear calc(0.15s * var(--motion-scale, 1));
    }
    .dock :global(.panel.show) {
        transform: translate3d(0, -50%, 0) scale(1);
        opacity: 1;
        visibility: visible;
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            visibility 0s;
    }
    /* 不縮放整組天數，讓每個 [data-dock-day] 從一開始就有最終的垂直位置可以命中 */
    .days {
        position: absolute;
        right: 0;
        top: 50%;
        transform: translate3d(0, -50%, 0);
        z-index: 2;
        width: 68px;
        max-height: calc(76dvh - 192px);
        box-sizing: border-box;
        border-radius: var(--radius-l);
        overflow: hidden;
        isolation: isolate;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: safe center;
        gap: var(--space-1);
        padding: var(--space-1);
        opacity: 0;
        transition: opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .days.show {
        opacity: 1;
    }
    @media (prefers-reduced-motion: reduce) {
        .dock.left :global(.pill),
        .dock :global(.fab),
        .dock :global(.panel),
        .days {
            transition-duration: 0s;
        }
    }
    .dn {
        font-size: var(--text-s);
        font-weight: var(--bold);
        line-height: var(--line-s);
    }
    .dd {
        font-size: var(--text-xs);
        font-weight: var(--regular);
        line-height: 1;
        color: var(--ink2);
        transition: color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .dd.on {
        color: var(--accent-ink);
        opacity: 0.72;
    }
</style>
