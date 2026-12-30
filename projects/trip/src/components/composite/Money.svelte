<script lang="ts">
    import { moneyParts } from "../../lib/split";
    import { bareMoney, type MoneyFit } from "../../design/splitView";

    // 金額（TWD $1.00）。同一區的金額上下對齊：代碼、符號各自從同一條直線開始，數字靠右，小數點在同一條直線上。
    //   fit：這一區全部的金額（splitView.ts 的 moneyFit）。每一欄用看不見的文字撐開到最寬的寫法，所以換字體也會對齊；沒有給時維持原本的寬度
    //   bare：這一區只有一種幣別時，不寫代碼
    //   plain：只寫數字，用在標題已經寫了幣別的表格。報讀軟體仍然讀整個金額
    //   strong：粗體。每個數字放在和一般粗細一樣寬的格子裡，才會和其他列對齊
    //   報讀軟體讀 data-text 的整個金額，複製的文字也沒有空白
    let { amount, currency, fit, bare = false, plain = false, strong = false }: { amount: number; currency: string; fit?: MoneyFit; bare?: boolean; plain?: boolean; strong?: boolean } = $props();

    const parts = $derived(moneyParts(amount, currency));
    const number = $derived(plain ? parts.number.trim() : parts.number);
    const text = $derived((bare ? "" : `${parts.code} `) + bareMoney({ amount, currency }));
</script>

{#snippet cell(shown: string, widest: string | undefined)}<span class="col" data-fit={widest ?? shown}>{#if strong}<span class="ink">{shown}</span>{:else}{shown}{/if}</span>{/snippet}

<span class="money" class:strong data-text={text}><span aria-hidden="true">{#if !bare && !plain}{@render cell(parts.code, fit?.code)}<span class="gap">{" "}</span>{/if}{#if !plain}{@render cell(parts.symbol, fit?.symbol)}{/if}<span class="col number" data-fit={fit?.number}>{#if strong}{#each number as c, i (i)}{@render cell(c, c)}{/each}{:else}{number}{/if}</span></span></span>

<style>
    .money {
        position: relative;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
        /* 字距調整會讓「1,」和「0,」的寬度不同 */
        font-kerning: none;
    }
    .strong {
        font-weight: var(--bold);
    }
    /* 給報讀軟體：畫面上看不到，也不會被選取 */
    .money::after {
        content: attr(data-text);
        position: absolute;
        left: 0;
        bottom: 0;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
    }
    .col {
        display: inline-block;
        text-align: left;
    }
    /* 負號前面的空格也要顯示 */
    .number {
        text-align: right;
        white-space: pre;
    }
    /* 撐開寬度的文字，不佔高度 */
    .col[data-fit]::before {
        content: attr(data-fit);
        display: block;
        height: 0;
        overflow: hidden;
        visibility: hidden;
        white-space: pre;
        font-weight: var(--regular);
    }
    /* 粗體的字比較寬，不能把格子撐開：寬度少算 1em，位置不變。Safari 只有在前面少算才有效 */
    .ink {
        position: relative;
        left: 1em;
        margin-left: -1em;
    }
    /* 粗體的空格比較寬 */
    .gap {
        font-weight: var(--regular);
    }
    /* 每一格都有一行，沒有符號的幣別基準線才會和其他欄相同 */
    .col::after {
        content: "\200b";
    }
</style>
