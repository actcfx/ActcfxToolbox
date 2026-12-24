<script lang="ts" module>
    export interface FilterOption {
        value: string;
        label: string;
        bg?: string;
    }
</script>

<script lang="ts">
    // 獨立的篩選按鈕組：專用於不切換頁面的條件篩選（不沿用 ChoiceChip 樣式，也不使用 glide 滑塊）。
    // 無框圓膠囊設計：未選為低對比中性淡底、「全部」選中為低彩度淡黃底、其他選項選中改以該標籤顏色（bg）填滿；預設支援複選（multiple = true）。
    // 以 selected = [] 表示「全部」；點選「全部」可一次清除已選條件，取消最後一個或全選所有條件時都會自動回到「全部」。
    // showLabel：在按鈕左邊顯示 label，同一個畫面有兩組以上的篩選時使用；按鈕換行時對齊第一個按鈕，不排到文字下面。
    let {
        selected = $bindable<string[]>([]),
        options,
        allLabel = "全部",
        allBg = "color-mix(in srgb, var(--accent) 34%, var(--card))",
        label = "篩選",
        showLabel = false,
        size = "md",
        multiple = true,
        onchange,
    }: {
        selected?: string[];
        options: FilterOption[];
        allLabel?: string | null;
        allBg?: string;
        label?: string;
        showLabel?: boolean;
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
    {#if showLabel}<span class="lbl" aria-hidden="true"><span class="t">{label}</span></span>{/if}
    <div class="filters">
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
                style:--fbtn-bg={o.bg ?? allBg}
                aria-pressed={on}
                onclick={() => toggle(o.value)}
            >
                <span class="w" data-text={o.label}><span class="t">{o.label}</span></span>
            </button>
        {/each}
    </div>
</div>

<style>
    .group {
        display: flex;
        gap: var(--space-2);
    }
    /* 高度和按鈕一樣，文字對齊第一排的按鈕；最少 3 個字寬，上下兩組的按鈕才會對齊 */
    .lbl {
        display: flex;
        align-items: center;
        flex: none;
        min-width: 3em;
        height: var(--control-xs);
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .md .lbl {
        height: var(--control-s);
        font-size: var(--text-s);
    }
    .filters {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
    }
    .md .filters {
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
