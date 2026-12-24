<script lang="ts">
    import type { Snippet } from "svelte";

    // 毛玻璃懸浮容器：半透明底色搭配背景模糊與微弱邊框，用於手機分頁膠囊（shadow="bar"）與拖移側邊捷徑（shadow="pop"）
    let {
        shadow = "pop",
        radius,
        class: className = "",
        style = "",
        children,
    }: {
        shadow?: "pop" | "bar";
        radius?: string;
        class?: string;
        style?: string;
        children: Snippet;
    } = $props();
</script>

<div class="glass {shadow} {className}" style:border-radius={radius} style:corner-shape={radius === "var(--radius-full)" ? "round" : undefined} {style}>{@render children()}</div>

<style>
    .glass {
        box-sizing: border-box;
        background: var(--glass);
        color: var(--ink);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);
    }
    .glass.pop {
        box-shadow:
            var(--pop-shadow),
            0 0 0 0.5px var(--glass-edge);
    }
    .glass.bar {
        box-shadow:
            0 6px 24px rgba(var(--shadow-rgb), 0.16),
            0 0 0 0.5px var(--glass-edge);
    }
</style>
