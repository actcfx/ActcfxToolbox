<script lang="ts">
    import Icon from "./Icon.svelte";
    import { swapLabel } from "../../ui/motion";

    // 有文字的按鈕：primary 黃底（高優先度）、soft 填色底（次要或警告操作）、link 強調文字色、floating 浮在內容上面的黃色按鈕（有陰影）、plain 一般文字、pill 灰底小膠囊（跟著內容臨時出現的按鈕，高 24px，不分 size）；提供 href 時以連結呈現
    // tone="warn" 有 data-danger：在底部面板裡，整顆都看得到時才有作用（ui/whole.ts）
    // ariaLabel：同一個畫面有好幾個一樣的 label 時（例如兩個「複製」），給報讀軟體的完整名稱，裡面要有 label 的文字
    // label 改變時（例如「複製」變成「已複製」），文字和寬度會自動播放替換動畫；回到原本的文字時方向相反
    let {
        label,
        ariaLabel,
        icon = "",
        variant = "primary",
        size = "md",
        tone = "default",
        href,
        external = false,
        disabled = false,
        open,
        onclick,
    }: {
        label: string;
        ariaLabel?: string;
        icon?: string;
        variant?: "primary" | "soft" | "link" | "floating" | "plain" | "pill";
        size?: "sm" | "md" | "lg";
        tone?: "default" | "warn";
        href?: string;
        external?: boolean;
        disabled?: boolean;
        // 按鈕控制一塊會展開的內容時才給：打開中維持按下的底色
        open?: boolean;
        onclick?: () => void;
    } = $props();

    const fs = $derived({ sm: 14, md: 14, lg: 16 }[size]);
    const glyph = $derived(variant === "pill" ? 12 : size === "lg" ? 20 : 16);
    // plain 是一般粗細，其他都是粗體；圖示跟著粗體加描邊（700 時線條多約 0.7px）
    const stroke = $derived(variant === "plain" ? 0 : (0.7 * 56) / glyph);

    let textEl: HTMLSpanElement | undefined = $state();
    // 從最初到目前依序出現過的文字：新的 label 已經在裡面，就是回到原本的文字
    let trail: string[] = [];
    $effect(() => {
        const next = label;
        const shown = trail.at(-1);
        if (shown === next) return;
        const i = trail.indexOf(next);
        trail = i < 0 ? [...trail, next] : trail.slice(0, i + 1);
        if (shown !== undefined && textEl) swapLabel(textEl, shown, i >= 0);
    });
</script>

{#if href}
    <a
        {href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        class="btn {variant} {size}"
        class:warn={tone === "warn"}
        aria-label={ariaLabel}
        {onclick}
    >
        {#if icon}<Icon d={icon} size={glyph} {stroke} />{/if}
        <span class="t" bind:this={textEl}>{label}</span>
    </a>
{:else}
    <button type="button" class="btn {variant} {size}" class:warn={tone === "warn"} class:open aria-label={ariaLabel} aria-expanded={open} data-danger={tone === "warn" ? "" : undefined} {disabled} {onclick}>
        {#if icon}<Icon d={icon} size={glyph} {stroke} />{/if}
        <span class="t" bind:this={textEl}>{label}</span>
    </button>
{/if}

<style>
    .btn {
        position: relative;
        box-sizing: border-box;
        flex: none;
        /* --btn-height：放在電腦頂欄時由頂欄設定，sm 和預設都一樣高 */
        height: var(--btn-height, var(--control-m));
        padding: 0 var(--space-3);
        border: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-1);
        font-size: var(--text-s);
        font-weight: var(--bold);
        white-space: nowrap;
        text-decoration: none;
        cursor: pointer;
    }
    .btn:hover {
        text-decoration: none;
    }
    .sm {
        height: var(--btn-height, var(--control-s));
    }
    /* 左右留白約高度的 1/3、圓角約高度的 0.22（取 4 的倍數）：sm 和預設是 12、8，lg 是 16、12 */
    .lg {
        height: var(--control-l);
        padding: 0 var(--space-4);
        font-size: var(--text-m);
    }
    .primary {
        border-radius: var(--radius-s);
        background: var(--accent);
        color: var(--accent-ink);
    }
    .soft {
        border-radius: var(--radius-s);
        background: var(--sub);
        color: var(--ink);
    }
    .link {
        padding: 0 var(--space-2);
        border-radius: var(--radius-s);
        background: transparent;
        color: var(--accent-text);
    }
    .floating {
        border-radius: var(--radius-s);
        background: var(--accent);
        color: var(--accent-ink);
        box-shadow: var(--float-shadow);
    }
    .plain {
        padding: 0 var(--space-2);
        border-radius: var(--radius-s);
        background: transparent;
        color: var(--ink);
        font-weight: var(--regular);
    }
    .btn.pill {
        height: var(--control-2xs);
        padding: 0 var(--space-2);
        border-radius: var(--radius-full);
        corner-shape: round;
        background: var(--sub);
        color: var(--ink);
        font-size: var(--text-xs);
    }
    .lg.primary,
    .lg.floating,
    .lg.soft,
    .lg.link,
    .lg.plain {
        border-radius: var(--radius-m);
    }
    /* 滑過、按下（依「狀態」看板）：黃色按鈕用色階，透明的按鈕出現灰底 */
    .btn {
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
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
        .soft:hover,
        .btn.pill:hover {
            background: var(--sub-hover);
        }
    }
    .soft:active,
    .soft.open,
    .btn.pill:active,
    .btn.pill.open {
        background: var(--sub-press);
    }
    .soft.warn {
        background: color-mix(in srgb, var(--warn) 14%, var(--sub));
        color: var(--warn);
    }
    @media (hover: hover) {
        .soft.warn:hover {
            background: color-mix(in srgb, var(--warn) var(--if-light, 24%) var(--if-dark, 32%), var(--sub));
            color: color-mix(in srgb, var(--warn), var(--ink) 55%);
        }
    }
    .soft.warn:active {
        background: color-mix(in srgb, var(--warn) var(--if-light, 34%) var(--if-dark, 46%), var(--sub));
        color: color-mix(in srgb, var(--warn), var(--ink) 75%);
    }
    @media (hover: hover) {
        .link:hover,
        .plain:hover {
            background: var(--ghost-hover);
        }
    }
    .link:active,
    .plain:active,
    .link.open,
    .plain.open {
        background: var(--ghost-press);
    }
    .link.warn,
    .plain.warn {
        color: var(--warn);
    }
    /* 底色變深時，有顏色的字混進文字色，對比才有 4.5:1 */
    .link {
        --tone: var(--accent-text);
    }
    .link.warn,
    .plain.warn {
        --tone: var(--warn);
    }
    @media (hover: hover) {
        .link:hover,
        .plain.warn:hover {
            color: color-mix(in srgb, var(--tone), var(--ink) 45%);
        }
    }
    .link:active,
    .plain.warn:active {
        color: color-mix(in srgb, var(--tone), var(--ink) 75%);
    }
    .btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        pointer-events: none;
    }
    /* 浮在內容上面的按鈕停用時，下面的字不能透出來，也不能點到下面的內容 */
    .floating:disabled {
        opacity: 1;
        pointer-events: auto;
        background: color-mix(in srgb, var(--accent) 45%, var(--panel));
        color: color-mix(in srgb, var(--accent-ink) 45%, var(--panel));
    }
    .btn:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
</style>
