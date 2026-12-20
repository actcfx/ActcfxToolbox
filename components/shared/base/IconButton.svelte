<script lang="ts">
    import Icon from "./Icon.svelte";

    // 只有圖示的按鈕：預設中性灰；tone="primary" 黃底深色（主要動作，例如手機的共用）；filled 有灰底
    // 尺寸：sm 灰底（詳情的 ×、手機詳情的編輯和刪除、日期列的箭頭）、md（電腦頂欄）、lg（手機頂欄，手指按得到的 44px）
    // 卡片和每一列的編輯、刪除不用這個，用 RowActions
    // 滑過、按下（依「狀態」看板）：黃底用色階；灰底深一階；透明的出現灰底；圖示變深
    let {
        icon,
        label,
        size = "md",
        filled = false,
        tone = "neutral",
        turn = 0,
        disabled = false,
        onclick,
    }: { icon: string; label: string; size?: "sm" | "md" | "lg"; filled?: boolean; tone?: "neutral" | "primary"; turn?: number; disabled?: boolean; onclick?: (e: MouseEvent) => void } = $props();
    // turn：圖示轉幾度（例如深淺切換每按一次往右轉 180 度），轉的時候有動畫，和其他動畫同一條曲線

    const box = $derived({ sm: 32, md: 40, lg: 44 }[size]);
    const glyph = $derived({ sm: 16, md: 20, lg: 20 }[size]);
</script>

<button class="ib" class:filled class:lg={size === "lg"} class:primary={tone === "primary"} style:width="{box}px" style:height="{box}px" aria-label={label} title={label} {disabled} {onclick}>
    <Icon d={icon} size={glyph} style="transform: rotate({turn}deg)" />
</button>

<style>
    .ib :global(svg) {
        transition: transform var(--ease-time) var(--ease);
    }
    @media (prefers-reduced-motion: reduce) {
        .ib :global(svg) {
            transition: none;
        }
    }
    .ib {
        flex: none;
        padding: 0;
        border: 0;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        background: transparent;
        color: var(--ink2);
        transition:
            background-color 0.15s var(--ease),
            color 0.15s var(--ease);
    }
    @media (hover: hover) {
        .ib:hover {
            background: var(--sub);
            color: var(--ink);
        }
    }
    .ib:active {
        background: var(--sub-press);
        color: var(--ink);
    }
    .lg {
        border-radius: 12px;
    }
    .filled {
        background: var(--sub);
    }
    @media (hover: hover) {
        .filled:hover {
            background: var(--sub-hover);
        }
    }
    .primary,
    .primary:active {
        color: var(--accent-ink);
    }
    @media (hover: hover) {
        .primary:hover {
            color: var(--accent-ink);
        }
    }
    .primary {
        background: var(--accent);
    }
    @media (hover: hover) {
        .primary:hover {
            background: var(--accent-hover);
        }
    }
    .primary:active {
        background: var(--accent-press);
    }
    .ib:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
    .ib:disabled {
        opacity: 0.35;
        cursor: default;
        pointer-events: none;
    }
</style>
