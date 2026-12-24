<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLAttributes } from "svelte/elements";

    // 拖移停留進度目標格：用於手機或觸控邊緣切換時的安全區停留回饋。
    //   active   停在上方時切換為主題黃色高亮
    //   progress 顯示填滿進度條（dock-fill；bar 為 true 時底部加進度細線 dock-bar）
    //   pop      直接放開時播放輕微彈跳（dock-pop）
    //   fill     填滿外層容器（用於左側單格膠囊）
    let {
        active = false,
        progress = false,
        pop = false,
        bar = false,
        fill = false,
        holdMs = 350,
        class: className = "",
        children,
        ...rest
    }: {
        active?: boolean;
        progress?: boolean;
        pop?: boolean;
        bar?: boolean;
        fill?: boolean;
        holdMs?: number;
        class?: string;
        children: Snippet;
    } & HTMLAttributes<HTMLDivElement> = $props();
</script>

<div class="hold {className}" class:on={active} class:pop class:fill style:--hold-ms="{holdMs}ms" {...rest}>
    {#if progress}
        <span class="prog"></span>
        {#if bar}<span class="bar"></span>{/if}
    {/if}
    <div class="inner">{@render children()}</div>
</div>

<style>
    .hold {
        width: 56px;
        height: 48px;
        border-radius: var(--radius-inner, var(--radius-m));
        position: relative;
        overflow: hidden;
        isolation: isolate;
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--ink);
        background: transparent;
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.2s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .hold.fill {
        width: 100%;
        height: 100%;
        border-radius: inherit;
        corner-shape: inherit;
    }
    .hold.on {
        background: var(--accent);
        color: var(--accent-ink);
    }
    .hold.on:not(.fill) {
        transform: scale(1.04);
    }
    .hold.pop:not(.fill) {
        --pop-to: 1.04;
        animation: dock-pop calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .hold.fill.pop .inner {
        --pop-to: 1;
        animation: dock-pop calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .inner {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-1);
        width: 100%;
        height: 100%;
    }
    .prog {
        position: absolute;
        inset: 0;
        background: color-mix(in srgb, var(--accent-ink) 16%, transparent);
        transform-origin: bottom;
        animation: dock-fill var(--hold-ms, 350ms) linear forwards;
    }
    .bar {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 4px;
        background: var(--accent-ink);
        opacity: 0.55;
        transform-origin: left;
        animation: dock-bar var(--hold-ms, 350ms) linear forwards;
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
    @media (prefers-reduced-motion: reduce) {
        .hold {
            transition-duration: 0s;
        }
        .hold.pop:not(.fill),
        .hold.fill.pop .inner {
            animation: none;
        }
    }
</style>
