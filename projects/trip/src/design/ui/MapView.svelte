<script lang="ts">
    import Button from "./Button.svelte";
    import { ic } from "../icons";
    import type { Pin } from "../timeline";

    // 地圖（示意）：虛線路線、編號的點、右上角的導航（按鈕元件的 primary，圓角矩形）；不顯示日期（上方已經有）。之後換成 Google Maps
    let {
        height = "100%",
        pins = [],
        route,
        nav = true,
    }: { height?: string; pins?: Pin[]; route?: { left: number; top: number; w: number; h: number }; nav?: boolean } = $props();
</script>

<div class="map" style:height>
    {#if route}
        <div class="route" style:left="{route.left}px" style:top="{route.top}px" style:width="{route.w}px" style:height="{route.h}px"></div>
    {/if}
    {#each pins as p, i (i)}
        <span class="pin" class:off={!p.on} class:hot={p.hot} style:left="{p.x}px" style:top="{p.y}px" style:width="{p.size}px" style:height="{p.size}px"><span class="t">{p.n}</span></span>
    {/each}
    {#if nav}
        <div class="nav"><Button variant="primary" size="sm" label="導航" icon={ic.nav} /></div>
    {/if}
</div>

<style>
    .map {
        position: relative;
        width: 100%;
        overflow: hidden;
        flex: none;
        background: var(--map-bg);
    }
    .route {
        position: absolute;
        border: 3px dashed var(--sec);
        border-radius: 40px 120px 60px 20px;
        opacity: 0.5;
    }
    .pin {
        position: absolute;
        border-radius: 50%;
        background: var(--sec);
        color: #1d1d1f;
        font-size: 13px;
        font-weight: var(--bold);
        display: flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #ffffff;
        box-shadow: 0 2px 6px rgba(var(--shadow-rgb), 0.25);
    }
    .pin.off {
        background: var(--pin-off);
    }
    /* 主題色的點（拖移中的行程） */
    .pin.hot {
        background: var(--accent);
        color: var(--accent-ink);
    }
    .nav {
        position: absolute;
        right: 12px;
        top: 12px;
    }
</style>
