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
    // variant="entry" 用在和行程卡同一類的清單（例如花費明細）：每一列是一張獨立的卡片，外層用 gap: var(--space-2) 排。
    //   第一行是名稱，第二行是標籤和補充資訊，留白和字的大小和行程卡一樣；值和 actions 上下置中。
    // option：這一列是選項（例如搜尋結果），外層要有 role="listbox"。
    // strong：值是這一列的重點（例如花費的金額），用一般的文字顏色，字和名稱一樣大，不換行。
    // lead 放在名稱左邊，取代 icon（例如地點的編號）。
    // sub、value 是文字，或要自己排版的畫面（例如上下對齊的金額）。
    // name 是名稱的畫面，名稱裡要放圖示時用（例如「頭像 美 → 頭像 華」）；沒有時顯示 title。
    // below 是名稱和值下面的內容，佔滿這一列的寬度，也在可以點的範圍裡（例如進度條）。有 below 而名稱和值放不下一行時，值換到第二行。
    let {
        variant = "row",
        title,
        sub = "",
        icon = "",
        tags = [],
        value = "",
        strong = false,
        tone = "default",
        chevron = false,
        selected = false,
        disabled = false,
        option = false,
        href,
        onclick,
        lead,
        name,
        below,
        actions,
        children,
    }: {
        variant?: "row" | "result" | "card" | "entry";
        title: string;
        sub?: string | Snippet;
        icon?: string;
        tags?: RowTag[];
        value?: string | Snippet;
        strong?: boolean;
        tone?: "default" | "warn";
        chevron?: boolean;
        selected?: boolean;
        disabled?: boolean;
        option?: boolean;
        href?: string;
        onclick?: (e: MouseEvent) => void;
        lead?: Snippet;
        name?: Snippet;
        below?: Snippet;
        actions?: Snippet;
        children?: Snippet;
    } = $props();
</script>

{#snippet labels(size: "sm" | "md")}
    {#each tags as t (t.label)}<Tag label={t.label} bg={t.bg} {size} />{/each}
{/snippet}

{#snippet note()}<span class="note">{#if typeof sub === "string"}{sub}{:else}{@render sub()}{/if}</span>{/snippet}

{#snippet main()}
    {#if lead}{@render lead()}{:else if icon}<span class="ico"><Icon d={icon} size={20} /></span>{/if}
    <span class="text">
        <span class="head">
            <span class="name">{#if name}{@render name()}{:else}{title}{/if}</span>
            {#if variant !== "entry"}{@render labels("sm")}{/if}
        </span>
        {#if variant === "entry"}
            {#if tags.length || sub}<span class="meta">{@render labels("md")}{#if sub}{@render note()}{/if}</span>{/if}
        {:else if sub}{@render note()}{/if}
    </span>
    {#if value}<span class="value" class:strong>{#if typeof value === "string"}{value}{:else}{@render value()}{/if}</span>{/if}
{/snippet}

{#snippet content()}
    {#if below}<span class="stack"><span class="first">{@render main()}</span>{@render below()}</span>{:else}{@render main()}{/if}
    {#if chevron}<span class="chev"><Icon d={ic.chev} size={12} /></span>{/if}
{/snippet}

<div class="lr" class:result={variant === "result"} class:card={variant === "card"} class:entry={variant === "entry"} class:sel={selected} class:warn={tone === "warn"} class:disabled>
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
    .lr.entry {
        border-radius: var(--radius-m);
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
    .stack {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .first {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-3);
    }
    .first > .text {
        flex: 1 1 auto;
        min-width: auto;
        max-width: 100%;
    }
    .first > .value {
        max-width: none;
        margin-left: auto;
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
    .value.strong {
        max-width: none;
        white-space: nowrap;
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }
    /* 和行程卡一樣：文字的框切到字的大小，四邊的留白和兩行的距離才相等。放不下時換行，不截斷 */
    .entry .hit {
        padding: var(--space-4) var(--space-3);
    }
    .entry .line:has(> .actions) .hit {
        padding-right: var(--space-2);
    }
    .entry .text {
        gap: var(--space-4);
    }
    .entry .name,
    .entry .note,
    .entry .value {
        text-box: trim-both cap alphabetic;
    }
    .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
        min-width: 0;
    }
    .entry .name {
        text-wrap: pretty;
    }
    /* 先在空格換行（例如付款人和分類之間），不拆開中文的詞 */
    .meta .note {
        min-width: 0;
        word-break: keep-all;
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
    .lr.entry .more,
    .lr:last-child .more {
        border-radius: 0 0 var(--radius-m) var(--radius-m);
    }
    .lr:not(.sel) .more {
        padding-top: 0;
    }
</style>
