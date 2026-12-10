<script lang="ts">
    import Icon from "./Icon.svelte";

    // 有文字的按鈕：primary 黃底（高優先度）、link 強調文字色、floating 黃色膠囊（地圖上，可以點所以用主色）、plain 一般文字
    let {
        label,
        icon = "",
        variant = "primary",
        size = "md",
        onclick,
    }: { label: string; icon?: string; variant?: "primary" | "link" | "floating" | "plain"; size?: "sm" | "md" | "lg"; onclick?: () => void } = $props();

    const fs = $derived({ sm: 13, md: 14, lg: 16 }[size]);
    // plain 是一般粗細，其他都是粗體；圖示跟著粗體加描邊（700 時線條多約 0.7px）
    const stroke = $derived(variant === "plain" ? 0 : (0.7 * 56) / (fs + 2));
</script>

<button class="btn {variant} {size}" {onclick}>
    {#if icon}<Icon d={icon} size={fs + 2} {stroke} />{/if}
    <span class="t">{label}</span>
</button>

<style>
    .btn {
        flex: none;
        height: 34px;
        padding: 0 12px;
        border: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        font-size: 14px;
        font-weight: var(--bold);
        white-space: nowrap;
        cursor: pointer;
    }
    .sm {
        height: 30px;
        font-size: 13px;
    }
    .lg {
        height: 44px;
        font-size: 16px;
    }
    .primary {
        border-radius: 9px;
        background: var(--accent);
        color: var(--accent-ink);
    }
    .link {
        padding: 0 4px;
        border-radius: 6px;
        background: transparent;
        color: var(--accent-text);
    }
    .floating {
        border-radius: 999px;
        background: var(--accent);
        color: var(--accent-ink);
        box-shadow: 0 1px 4px rgba(var(--shadow-rgb), 0.2);
    }
    .plain {
        padding: 0 8px 0 4px;
        border-radius: 8px;
        background: transparent;
        color: var(--ink);
        font-weight: var(--regular);
    }
    /* 滑過、按下（依「狀態」看板）：黃色按鈕用色階，透明的按鈕出現灰底 */
    .btn {
        transition: background-color 0.15s var(--ease);
    }
    @media (hover: hover) {
        .primary:hover,
        .floating:hover {
            background: var(--accent-hover);
        }
    }
    .primary:active,
    .floating:active {
        background: var(--accent-press);
    }
    @media (hover: hover) {
        .link:hover,
        .plain:hover {
            background: var(--sub);
        }
    }
    .link:active,
    .plain:active {
        background: var(--sub-press);
    }
    .btn:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
</style>
