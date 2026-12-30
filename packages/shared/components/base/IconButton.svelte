<script lang="ts">
    import Icon from "./Icon.svelte";
    import { ic } from "../../icons";

    // 只有圖示的按鈕：預設中性灰；tone="primary" 黃底深色（主要動作，例如手機的共用）；filled 有灰底
    // 尺寸：sm 灰底（詳情的 ×、手機詳情的編輯和刪除、日期列的箭頭）、md（電腦頂欄）、lg（手機頂欄，手指按得到的 44px）
    // 卡片和每一列的編輯、刪除不用這個，用 RowActions
    // 提供 href 時以連結呈現（例如頂欄回到首頁），外觀相同
    // 垃圾桶有 data-danger：在底部面板裡，整顆都看得到時才有作用（ui/whole.ts）
    // 滑過、按下（依「狀態」看板）：黃底用色階；灰底深一階；透明的出現灰底；圖示變深
    // 放在卡片上時沒有灰底，只有圖示變深、按下時變淡（和 RowActions 一樣）：外層加上 .bare-ib（tokens.css）
    let {
        icon,
        label,
        size = "md",
        filled = false,
        tone = "neutral",
        turn = 0,
        disabled = false,
        href,
        onclick,
    }: { icon: string; label: string; size?: "sm" | "md" | "lg"; filled?: boolean; tone?: "neutral" | "primary"; turn?: number; disabled?: boolean; href?: string; onclick?: (e: MouseEvent) => void } = $props();
    // turn：圖示轉幾度（例如深淺切換每按一次往右轉 180 度），轉的時候有動畫，時間和切換主題的圓形擴散（SLOW_MS）相同

    // 放在電腦頂欄時由頂欄設定：--ib-size（按鈕 36px）、--ib-icon（圖示大小）、--ib-off-op（不能按時的透明度）
    const box = $derived({ sm: "var(--control-s)", md: "var(--ib-size, var(--control-icon))", lg: "var(--control-l)" }[size]);
    const glyph = $derived({ sm: 16, md: 20, lg: 20 }[size]);
</script>

{#if href}
    <a class="ib" class:filled class:md={size === "md"} class:lg={size === "lg"} class:primary={tone === "primary"} style:width={box} style:height={box} {href} aria-label={label} title={label} {onclick}>
        <Icon d={icon} size={glyph} style="transform: rotate({turn}deg)" />
    </a>
{:else}
    <button class="ib" class:filled class:md={size === "md"} class:lg={size === "lg"} class:primary={tone === "primary"} style:width={box} style:height={box} aria-label={label} title={label} data-danger={icon === ic.trash ? "" : undefined} {disabled} {onclick}>
        <Icon d={icon} size={glyph} style="transform: rotate({turn}deg)" />
    </button>
{/if}

<style>
    .ib :global(svg) {
        transition: transform calc(0.4s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (prefers-reduced-motion: reduce) {
        .ib :global(svg) {
            transition: none;
        }
    }
    .ib {
        flex: none;
        box-sizing: border-box;
        text-decoration: none;
        padding: 0;
        border: 0;
        border-radius: var(--radius-s);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        background: transparent;
        color: var(--ink2);
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .ib:hover {
        text-decoration: none;
    }
    @media (hover: hover) {
        .ib:hover {
            background: var(--ib-hover, var(--ghost-hover));
            color: var(--ink);
        }
    }
    .ib:active {
        background: var(--ib-press, var(--ghost-press));
        color: var(--ink);
        opacity: var(--ib-press-op, 1);
    }
    .md :global(svg) {
        width: var(--ib-icon, 20px);
        height: var(--ib-icon, 20px);
    }
    .lg {
        border-radius: var(--radius-m);
    }
    .filled {
        background: var(--sub);
    }
    @media (hover: hover) {
        .filled:hover {
            background: var(--sub-hover);
        }
    }
    .filled:active {
        background: var(--sub-press);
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
    /* 沒有底色的只剩圖示，而且一般狀態就是灰色，要更淡才看得出來不能按 */
    .ib:disabled:not(.filled, .primary) {
        opacity: var(--ib-off-op, 0.2);
    }
</style>
