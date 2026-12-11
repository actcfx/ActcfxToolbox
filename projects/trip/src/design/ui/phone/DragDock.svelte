<script lang="ts">
    import Icon from "../Icon.svelte";
    import { ic } from "../../icons";
    import { springEase, springOut } from "../spring";

    // 手機拖卡片時畫面側邊的捷徑：
    //   在景點池（右邊）：先出現行程圖示，拖上去後垂直展開成所有天數；停 1 秒切換到那一天並繼續拖，直接放開加到那一天最後
    //   在行程表（左邊）：出現景點池圖示；停 1 秒切換到景點池並繼續拖，直接放開加到景點池最後
    let {
        side,
        days,
        expanded,
        hoverKey,
        droppedKey = "",
        el = $bindable<HTMLElement | null>(null),
    }: {
        side: "left" | "right";
        days: { n: string; label: string }[];
        expanded: boolean;
        hoverKey: string;
        droppedKey?: string;
        el?: HTMLElement | null;
    } = $props();

    const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    function dockSlide(_node: HTMLElement, opts: { dir: number; out: boolean }) {
        if (reducedMotion()) return { duration: 0 };
        return {
            duration: 240,
            easing: opts.out ? springOut : springEase,
            css: (_t: number, u: number) => `opacity: ${1 - u}; transform: translate3d(${opts.dir * u * 20}px, -50%, 0)`,
        };
    }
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
    <div
        class="pill"
        class:exp={side === "right" && expanded}
        class:on={side === "left" && (hoverKey === "pool" || droppedKey === "pool")}
        class:pop={side === "left" && droppedKey === "pool"}
        style:--days={days.length}
    >
        {#if side === "left" && hoverKey === "pool"}
            <span class="prog"></span>
        {/if}
        <div class="trigger" class:hide={side === "right" && expanded}>
            {#if side === "left"}
                <span class="pinshift"><Icon d={ic.pin} size={24} /></span>
            {:else}
                <Icon d={ic.cal} size={24} />
            {/if}
        </div>
        {#if side === "right"}
            <div class="days" class:show={expanded}>
                {#each days as d, i (d.n)}
                    {@const key = "day:" + i}
                    {@const on = hoverKey === key || droppedKey === key}
                    <div class="day" class:on class:pop={droppedKey === key} data-dock-day={i}>
                        {#if hoverKey === key}
                            <span class="prog"></span>
                            <span class="bar"></span>
                        {/if}
                        <span class="dn t">{d.n}</span>
                        <span class="dd t">{d.label.split("（")[0]}</span>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>

<style>
    /* 層級高於拖起來的卡片（z-index 60），靠邊緣時不會被卡片蓋住 */
    .dock {
        position: fixed;
        top: 50%;
        transform: translate3d(0, -50%, 0);
        z-index: 62;
        pointer-events: none;
        user-select: none;
        -webkit-user-select: none;
    }
    .dock.right {
        right: 10px;
    }
    .dock.left {
        left: 10px;
    }
    .pill {
        width: 52px;
        height: 52px;
        border-radius: 26px;
        position: relative;
        box-sizing: border-box;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: safe center;
        background: var(--glass);
        color: var(--ink);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);
        box-shadow:
            var(--pop-shadow),
            0 0 0 0.5px var(--glass-edge);
        transition:
            width var(--ease-time) var(--ease),
            height var(--ease-time) var(--ease),
            border-radius var(--ease-time) var(--ease),
            background-color 0.15s var(--ease),
            color 0.15s var(--ease),
            transform var(--ease-time) var(--ease);
    }
    .pill.exp {
        width: 68px;
        height: min(calc(var(--days) * 48px + (var(--days) - 1) * 4px + 12px), calc(100dvh - 220px));
        border-radius: 22px;
    }
    .pill.on {
        background: var(--accent);
        color: var(--accent-ink);
        transform: scale(1.08);
    }
    .pill.pop {
        --pop-to: 1.08;
        animation: dock-pop 0.26s var(--ease);
    }
    .trigger {
        position: absolute;
        inset: 0;
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        transition:
            opacity 0.18s var(--ease),
            transform var(--ease-time) var(--ease);
    }
    .trigger.hide {
        opacity: 0;
        transform: scale(0.55);
    }
    /* 景點圖示在 viewBox 裡偏左上，往右下移回中心（和 TabBar 一致） */
    .pinshift {
        display: flex;
    }
    .pinshift :global(path) {
        transform: translate(11px, 4px);
    }
    /* 不縮放整組天數，讓每個 [data-dock-day] 從一開始就有最終的垂直位置可以命中 */
    .days {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 6px;
        flex: none;
        opacity: 0;
        transition: opacity 0.2s var(--ease);
    }
    .days.show {
        opacity: 1;
    }
    .day {
        width: 56px;
        height: 48px;
        border-radius: 16px;
        position: relative;
        overflow: hidden;
        flex: none;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        color: var(--ink);
        background: transparent;
        transition:
            background-color 0.15s var(--ease),
            color 0.15s var(--ease),
            transform 0.2s var(--ease);
    }
    .day.on {
        background: var(--accent);
        color: var(--accent-ink);
        transform: scale(1.04);
    }
    .day.pop {
        --pop-to: 1.04;
        animation: dock-pop 0.26s var(--ease);
    }
    .dn {
        position: relative;
        z-index: 1;
        font-size: 14px;
        font-weight: var(--bold);
        line-height: 1;
    }
    .dd {
        position: relative;
        z-index: 1;
        font-size: 11px;
        font-weight: var(--regular);
        line-height: 1;
        color: var(--ink2);
        transition: color 0.15s var(--ease);
    }
    .day.on .dd {
        color: var(--accent-ink);
        opacity: 0.72;
    }
    .prog {
        position: absolute;
        inset: 0;
        background: color-mix(in srgb, var(--accent-ink) 16%, transparent);
        transform-origin: bottom;
        animation: dock-fill 1000ms linear forwards;
    }
    .bar {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 3px;
        background: var(--accent-ink);
        opacity: 0.55;
        transform-origin: left;
        animation: dock-bar 1000ms linear forwards;
    }
    @keyframes dock-fill {
        from {
            transform: scaleY(0);
        }
        to {
            transform: scaleY(1);
        }
    }
    @keyframes dock-bar {
        from {
            transform: scaleX(0);
        }
        to {
            transform: scaleX(1);
        }
    }
    @keyframes dock-pop {
        0% {
            transform: scale(var(--pop-to, 1.04));
        }
        45% {
            transform: scale(1.12);
        }
        100% {
            transform: scale(var(--pop-to, 1.04));
        }
    }
</style>
