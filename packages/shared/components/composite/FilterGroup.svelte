<script lang="ts" module>
    export interface FilterOption {
        value: string;
        label: string;
        bg?: string;
    }
</script>

<script lang="ts">
    import Icon from "../base/Icon.svelte";
    import { ic } from "../../icons";

    // 獨立的篩選按鈕組：專用於不切換頁面的條件篩選（不沿用 ChoiceChip 樣式，也不使用 glide 滑塊）。
    // 無框圓膠囊設計：未選為低對比中性淡底、「全部」選中為低彩度淡黃底、其他選項選中改以該標籤顏色（bg）填滿；預設支援複選（multiple = true）。
    // 以 selected = [] 表示「全部」；點選「全部」可一次清除已選條件，取消最後一個或全選所有條件時都會自動回到「全部」。
    // 選取的選項在文字右邊顯示 x，看得到的部分約是字級的三分之二，表示再點一次就會取消；「全部」不能取消，所以沒有 x。x 只是提示，整個標籤仍然是一個按鈕。
    // 選取的標籤會變寬，讓 x 和文字、邊緣保持距離。
    let {
        selected = $bindable<string[]>([]),
        options,
        allLabel = "全部",
        allBg = "color-mix(in srgb, var(--accent) 34%, var(--card))",
        label = "篩選",
        size = "md",
        multiple = true,
        onchange,
    }: {
        selected?: string[];
        options: FilterOption[];
        allLabel?: string | null;
        allBg?: string;
        label?: string;
        size?: "sm" | "md";
        multiple?: boolean;
        onchange?: (selected: string[]) => void;
    } = $props();

    function pickAll() {
        if (selected.length === 0) return;
        selected = [];
        onchange?.([]);
    }

    function toggle(val: string) {
        let next: string[];
        if (multiple) {
            next = selected.includes(val)
                ? selected.filter((v) => v !== val)
                : [...selected, val];
            if (allLabel && options.length > 0 && options.every((o) => next.includes(o.value))) {
                next = [];
            }
        } else {
            next = selected.includes(val) ? [] : [val];
        }
        selected = next;
        onchange?.(next);
    }
</script>

<div class="group" class:md={size === "md"} role="group" aria-label={label}>
    {#if allLabel}
        <button
            type="button"
            class="fbtn"
            class:on={selected.length === 0}
            style:--fbtn-bg={allBg}
            aria-pressed={selected.length === 0}
            onclick={pickAll}
        >
            <span class="w" data-text={allLabel}><span class="t">{allLabel}</span></span>
        </button>
    {/if}
    {#each options as o (o.value)}
        {@const on = selected.includes(o.value)}
        <button
            type="button"
            class="fbtn"
            class:on
            class:clearable={on}
            style:--fbtn-bg={o.bg ?? allBg}
            aria-pressed={on}
            onclick={() => toggle(o.value)}
        >
            <span class="w" data-text={o.label}><span class="t">{o.label}</span></span>
            {#if on}<span class="x"><Icon d={ic.close} stroke={1.2} style="width: 1em; height: 1em" /></span>{/if}
        </button>
    {/each}
</div>

<style>
    .group {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
    }
    .group.md {
        gap: var(--space-2);
    }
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
    /* 無框圓膠囊篩選按鈕：未選為淡底、選中改以標籤顏色填滿（不使用框線與白底） */
    .fbtn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-1);
        flex: none;
        height: var(--control-xs);
        padding: 0 var(--space-3);
        border: 0;
        border-radius: var(--radius-full);
        corner-shape: round;
        font-size: var(--text-xs);
        font-weight: var(--regular);
        white-space: nowrap;
        cursor: pointer;
        background: color-mix(in srgb, var(--tint-ink) 9%, transparent);
        color: var(--ink2);
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .md .fbtn {
        height: var(--control-s);
        padding: 0 var(--space-3);
        gap: var(--space-1);
        font-size: var(--text-s);
    }
    /* 有 x 的選項：左右各留 8px，文字和 x 之間是 .fbtn 的 gap */
    .fbtn.clearable {
        padding: 0 var(--space-2);
    }
    /* 寬度是看得到的 x。圖示的框和字級相同（1em），四周有留白，所以比這裡大，超出的部分左右相等 */
    .x {
        width: 0.68em;
        display: grid;
        grid-template-columns: 100%;
        justify-items: center;
    }
    @media (hover: hover) {
        .fbtn:hover {
            background: color-mix(in srgb, var(--tint-ink) 18%, transparent);
            color: var(--ink);
        }
    }
    .fbtn:active {
        background: color-mix(in srgb, var(--tint-ink) 28%, transparent);
        color: var(--ink);
    }
    .fbtn.on {
        background: var(--fbtn-bg, var(--tag-none));
        color: var(--tag-ink);
        font-weight: var(--bold);
    }
    @media (hover: hover) {
        .fbtn.on:hover {
            background: color-mix(in srgb, var(--fbtn-bg, var(--tag-none)), rgb(var(--shadow-rgb)) 14%);
            color: var(--tag-ink);
        }
    }
    .fbtn.on:active {
        background: color-mix(in srgb, var(--fbtn-bg, var(--tag-none)), rgb(var(--shadow-rgb)) 28%);
        color: var(--tag-ink);
    }
    .fbtn:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
</style>
