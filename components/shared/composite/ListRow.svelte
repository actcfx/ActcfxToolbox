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
    import { ic } from "../../../packages/shared/icons";

    // 可以點的列表列：一個名稱、一行補充資訊、右邊的值。用在行程、快照、帳目、設定選項這類清單。
    //   onclick 執行動作，href 前往連結，兩個都沒有時只顯示內容。點整列（除了 actions）都有反應。
    //   actions 放在右邊、不屬於這一列的操作（例如刪除）；操作它們時這一列的底色不變。
    //   children 接在下面（例如確認刪除、展開的內容）。
    // 相鄰的列合成一組：外層用 gap: 2px 排，第一列和最後一列自動加上大圓角。
    // 底色用 --row-bg（預設是卡片）；放在白色的底部面板上時，外層設成 var(--sub) 才看得出一列一列。
    let {
        title,
        sub = "",
        icon = "",
        tags = [],
        value = "",
        tone = "default",
        chevron = false,
        selected = false,
        disabled = false,
        href,
        onclick,
        actions,
        children,
    }: {
        title: string;
        sub?: string;
        icon?: string;
        tags?: RowTag[];
        value?: string;
        tone?: "default" | "warn";
        chevron?: boolean;
        selected?: boolean;
        disabled?: boolean;
        href?: string;
        onclick?: (e: MouseEvent) => void;
        actions?: Snippet;
        children?: Snippet;
    } = $props();
</script>

{#snippet content()}
    {#if icon}<span class="ico"><Icon d={icon} size={20} /></span>{/if}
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

<div class="lr" class:sel={selected} class:warn={tone === "warn"} class:disabled>
    <div class="line">
        {#if href !== undefined && !disabled}
            <a class="hit can" {href} aria-current={selected ? "true" : undefined} {onclick}>{@render content()}</a>
        {:else if onclick}
            <button type="button" class="hit can" {disabled} aria-current={selected ? "true" : undefined} {onclick}>{@render content()}</button>
        {:else}
            <div class="hit">{@render content()}</div>
        {/if}
        {#if actions}<div class="actions">{@render actions()}</div>{/if}
    </div>
    {#if children}<div class="more">{@render children()}</div>{/if}
</div>

<style>
    .lr {
        --lr-bg: var(--row-bg, var(--card));
        border-radius: 4px;
        background: var(--lr-bg);
        color: var(--ink);
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .lr:first-child {
        border-top-left-radius: 12px;
        border-top-right-radius: 12px;
    }
    .lr:last-child {
        border-bottom-left-radius: 12px;
        border-bottom-right-radius: 12px;
    }
    /* 選中：深色混得比較少，補充資訊的對比才有 4.5:1 */
    .lr.sel {
        --lr-bg: light-dark(
            color-mix(in srgb, var(--accent) 24%, var(--row-bg, var(--card))),
            color-mix(in srgb, var(--accent) 12%, var(--row-bg, var(--card)))
        );
    }
    @media (hover: hover) {
        .lr:has(.can:hover:not(:disabled)) {
            background: color-mix(in srgb, var(--lr-bg), var(--tint-ink) var(--tint-hover));
        }
    }
    .lr:has(.can:active:not(:disabled)) {
        background: color-mix(in srgb, var(--lr-bg), var(--tint-ink) var(--tint-press));
    }
    .line {
        display: flex;
        align-items: center;
    }
    .hit {
        flex: 1;
        min-width: 0;
        min-height: 44px;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 12px;
        margin: 0;
        padding: 12px 16px;
        border: 0;
        border-radius: inherit;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        text-decoration: none;
    }
    .hit.can {
        cursor: pointer;
        border-radius: 12px;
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
        gap: 4px 8px;
        min-width: 0;
    }
    .name {
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: 16px;
        line-height: 24px;
        font-weight: var(--bold);
    }
    .note {
        overflow-wrap: anywhere;
        color: var(--ink2);
        font-size: 14px;
        line-height: 20px;
        font-variant-numeric: tabular-nums;
    }
    .value {
        flex: none;
        max-width: 50%;
        color: var(--ink2);
        font-size: 14px;
        line-height: 20px;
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
        gap: 4px;
        padding-right: 8px;
    }
    /* 展開的部分維持原本的底色：警告的紅字放在選中的黃底上，對比會不夠 */
    .more {
        padding: 12px 16px;
        border-radius: 0 0 4px 4px;
        background: var(--row-bg, var(--card));
    }
    .lr:last-child .more {
        border-radius: 0 0 12px 12px;
    }
    .lr:not(.sel) .more {
        padding-top: 0;
    }
</style>
