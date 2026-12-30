<script lang="ts">
    import type { Snippet } from "svelte";

    // 單一選項（日期、總覽、開關）：預設選中是白底黑字、粗體、淡陰影；tone="accent" 選中為主色黃底黑字；沒選是灰底灰字
    let {
        label,
        on = false,
        size = "md",
        tone = "default",
        touch = false,
        lead,
        onclick,
    }: {
        label: string;
        on?: boolean;
        size?: "sm" | "md";
        tone?: "default" | "accent";
        // 和欄位排在同一列時：外觀不變，點擊範圍的高度是 44px
        touch?: boolean;
        // 放在字的前面（例如頭像）。有 lead 時，太長的字會截斷，不會超出外層
        lead?: Snippet;
        onclick?: () => void;
    } = $props();
</script>

<button type="button" class="chip" class:on class:sm={size === "sm"} class:accent={tone === "accent"} class:touch class:led={!!lead} aria-pressed={on} title={lead ? label : undefined} {onclick}>{@render lead?.()}<span class="w" data-text={label}><span class="t">{label}</span></span></button>

<style>
    /* 字變粗時寬度不變：先用看不見的粗體字撐出寬度（::after，高 0），切換時按鈕不會變寬、後面的選項不會移動，
       滑塊往左、往右的動畫才會一樣 */
    .w {
        display: inline-grid;
        justify-items: center;
    }
    .w::after {
        content: attr(data-text);
        font-weight: var(--bold);
        height: 0;
        overflow: hidden;
        visibility: hidden;
    }
    .t {
        text-box: trim-both cap alphabetic;
    }
    /* 字置中：按鈕用 flex 置中，字的框切到字的大小（不然行高會讓字看起來往下偏） */
    .chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        height: var(--control-s);
        padding: 0 var(--space-3);
        border: 0;
        border-radius: var(--radius-s);
        font-size: var(--text-s);
        font-weight: var(--regular);
        white-space: nowrap;
        cursor: pointer;
        background: var(--sub);
        color: var(--ink2);
    }
    .sm {
        height: var(--control-xs);
        padding: 0 var(--space-2);
        font-size: var(--text-xs);
    }
    .touch {
        position: relative;
    }
    .touch::before {
        content: "";
        position: absolute;
        top: 50%;
        left: 0;
        right: 0;
        height: var(--control-l);
        transform: translateY(-50%);
    }
    .on {
        background: var(--chip-on);
        color: var(--ink);
        font-weight: var(--bold);
        box-shadow: 0 1px 3px rgba(var(--shadow-rgb), 0.14);
    }
    .led {
        min-width: 0;
        max-width: 100%;
        gap: var(--space-2);
        padding-left: var(--space-2);
    }
    .led .w {
        min-width: 0;
        grid-template-columns: minmax(0, auto);
    }
    .led .w::after,
    .led .t {
        max-width: 100%;
        overflow-x: clip;
        text-overflow: ellipsis;
    }
    /* 滑過、按下：沒選的灰底深一階、字變深；選中的白底變淺灰 */
    .chip {
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .chip:hover {
            background: var(--sub-hover);
            color: var(--ink);
        }
    }
    .chip:active {
        background: var(--sub-press);
        color: var(--ink);
    }
    @media (hover: hover) {
        .on:hover {
            background: var(--chip-on-hover);
        }
    }
    .on:active {
        background: var(--chip-on-press);
    }
    .accent.on {
        background: var(--accent);
        color: var(--accent-ink);
        box-shadow: 0 1px 4px rgba(var(--shadow-rgb), 0.16);
    }
    @media (hover: hover) {
        .accent.on:hover {
            background: var(--accent-hover);
            color: var(--accent-ink);
        }
    }
    .accent.on:active {
        background: var(--accent-press);
        color: var(--accent-ink);
    }
    .chip:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
</style>
