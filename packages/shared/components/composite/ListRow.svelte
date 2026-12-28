<script lang="ts" module>
    export interface RowTag {
        label: string;
        bg: string;
    }
</script>

<script lang="ts">
    import type { Snippet } from "svelte";
    import Icon from "../base/Icon.svelte";
    import Tag from "../base/Tag.svelte";
    import { ic } from "../../icons";

    // 可以點的列表列：一個名稱、一行補充資訊、右邊的值。用在行程、快照、帳目、設定選項這類清單。
    //   onclick 執行動作，href 前往連結，兩個都沒有時只顯示內容。點整列（除了 actions）都有反應。
    //   actions 放在右邊、不屬於這一列的操作（例如刪除）；操作它們時這一列的底色不變。
    //   children 接在下面（例如確認刪除、展開的內容）。
    // 相鄰的列合成一組：外層用 gap: 2px 排，第一列和最後一列自動加上大圓角。
    // 底色用 --row-bg（預設是卡片）；放在白色的底部面板上時，外層設成 var(--sub) 才看得出一列一列。
    // variant="result" 用在浮動清單（搜尋結果、地圖的地點清單）：沒有自己的底色，字小一級，每一列圓角相同。
    // variant="card" 用在多欄排列（例如課次總覽）：每一列是一張獨立的卡片，四個角都是大圓角。
    //   在 grid 裡和同一排最高的卡片一樣高，內容靠上，整張卡片都可以點。
    // option：這一列是選項（例如搜尋結果），外層要有 role="listbox"。
    // lead 放在名稱左邊，取代 icon（例如地點的編號）。
    let {
        variant = "row",
        title,
        sub = "",
        icon = "",
        tags = [],
        value = "",
        tone = "default",
        chevron = false,
        selected = false,
        disabled = false,
        option = false,
        href,
        onclick,
        lead,
        actions,
        children,
    }: {
        variant?: "row" | "result" | "card";
        title: string;
        sub?: string;
        icon?: string;
        tags?: RowTag[];
        value?: string;
        tone?: "default" | "warn";
        chevron?: boolean;
        selected?: boolean;
        disabled?: boolean;
        option?: boolean;
        href?: string;
        onclick?: (e: MouseEvent) => void;
        lead?: Snippet;
        actions?: Snippet;
        children?: Snippet;
    } = $props();
</script>

{#snippet content()}
    {#if lead}{@render lead()}{:else if icon}<span class="ico"><Icon d={icon} size={20} /></span>{/if}
    <span class="text">
        <span class="head">
            <span class="name">{title}</span>
            {#each tags as t (t.label)}<Tag label={t.label} bg={t.bg} size="sm" />{/each}
        </span>
        {#if sub}<span class="note">{sub}</span>{/if}
    </span>
    {#if value}<span class="value">{value}</span>{/if}
    {#if chevron}<span class="chev"><Icon d={ic.chev} size={12} /></span>{/if}
{/snippet}

<div class="lr" class:result={variant === "result"} class:card={variant === "card"} class:sel={selected} class:warn={tone === "warn"} class:disabled>
    <div class="line">
        {#if href !== undefined && !disabled}
            <a class="hit can" {href} aria-current={selected ? "true" : undefined} {onclick}>{@render content()}</a>
        {:else if onclick}
            <button
                type="button"
                class="hit can"
                role={option ? "option" : undefined}
                aria-selected={option ? selected : undefined}
                aria-current={!option && selected ? "true" : undefined}
                {disabled}
                {onclick}
            >
                {@render content()}
            </button>
        {:else}
            <div class="hit">{@render content()}</div>
        {/if}
        {#if actions}<div class="actions bare-ib">{@render actions()}</div>{/if}
    </div>
    {#if children}<div class="more">{@render children()}</div>{/if}
</div>

<style>
    .lr {
        --lr-bg: var(--row-bg, var(--card));
        border-radius: var(--radius-xs);
        background: var(--lr-bg);
        color: var(--ink);
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .lr:first-child {
        border-top-left-radius: var(--radius-m);
        border-top-right-radius: var(--radius-m);
    }
    .lr:last-child {
        border-bottom-left-radius: var(--radius-m);
        border-bottom-right-radius: var(--radius-m);
    }
    .lr.result {
        --lr-bg: transparent;
        border-radius: var(--radius-inner, var(--radius-s));
    }
    /* 卡片：這一列本身被 grid 拉高時，可以點的範圍跟著填滿 */
    .lr.card {
        display: flex;
        flex-direction: column;
        border-radius: var(--radius-m);
    }
    .card .line {
        flex: 1;
    }
    .card .hit {
        align-self: stretch;
        align-items: flex-start;
    }
    /* 選中：深色混得比較少，補充資訊的對比才有 4.5:1 */
    .lr.sel {
        --lr-bg: color-mix(in srgb, var(--accent) var(--if-light, 24%) var(--if-dark, 12%), var(--row-bg, var(--card)));
    }
    @media (hover: hover) {
        .lr:has(.can:hover:not(:disabled)) {
            background: color-mix(in srgb, var(--lr-bg), var(--tint-ink) var(--tint-hover));
        }
    }
    .lr:has(.can:active:not(:disabled)) {
        background: color-mix(in srgb, var(--lr-bg), var(--tint-ink) var(--tint-press));
    }
    @media (hover: hover) {
        .lr.result:not(.sel):has(.can:hover:not(:disabled)) {
            background: var(--ghost-hover);
        }
    }
    .lr.result:not(.sel):has(.can:active:not(:disabled)) {
        background: var(--ghost-press);
    }
    .line {
        display: flex;
        align-items: center;
    }
    .hit {
        flex: 1;
        min-width: 0;
        min-height: var(--control-l);
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: var(--space-3);
        margin: 0;
        padding: var(--space-3) var(--space-4);
        border: 0;
        border-radius: inherit;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        text-decoration: none;
    }
    .hit:hover {
        text-decoration: none;
    }
    .hit.can {
        cursor: pointer;
        border-radius: var(--radius-m);
    }
    .result .hit {
        min-height: var(--control-m);
        gap: var(--space-2);
        padding: var(--space-2);
        border-radius: inherit;
    }
    .hit.can:disabled {
        cursor: not-allowed;
    }
    .lr.disabled .hit {
        opacity: 0.35;
    }
    .hit:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
    .ico,
    .chev {
        flex: none;
        display: flex;
        color: var(--ink2);
    }
    .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
    }
    .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1) var(--space-2);
        min-width: 0;
    }
    .name {
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-weight: var(--bold);
    }
    .note {
        overflow-wrap: anywhere;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-variant-numeric: tabular-nums;
    }
    .result .text {
        gap: var(--space-1);
    }
    .result .name {
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .result .note {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .value {
        flex: none;
        max-width: 50%;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
    .warn .name,
    .warn .ico {
        color: var(--warn);
    }
    .actions {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--space-1);
        padding-right: var(--space-2);
    }
    /* 展開的部分維持原本的底色：警告的紅字放在選中的黃底上，對比會不夠 */
    .more {
        padding: var(--space-3) var(--space-4);
        border-radius: 0 0 var(--radius-xs) var(--radius-xs);
        background: var(--row-bg, var(--card));
    }
    /* children 裡的 {#if} 還沒成立時沒有內容，不留空白 */
    .more:empty {
        display: none;
    }
    .lr.card .more,
    .lr:last-child .more {
        border-radius: 0 0 var(--radius-m) var(--radius-m);
    }
    .lr:not(.sel) .more {
        padding-top: 0;
    }
</style>
