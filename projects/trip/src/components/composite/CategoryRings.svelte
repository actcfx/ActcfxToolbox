<script lang="ts">
    import { categoryColor, type CategoryCost } from "../../design/splitView";
    import Money from "./Money.svelte";

    // 分類的花費（電腦的報表）：一個分類一個圓環，中間是佔全部的比例，下面是名稱和金額。放不下時換行。
    //   順序由外層決定（金額由多到少）；顏色跟著分類。幣別寫在外層的標題，這裡只有數字。
    let { costs, currency }: { costs: CategoryCost[]; currency: string } = $props();

    const SIZE = 80, WIDTH = 8;
    const R = (SIZE - WIDTH) / 2;
    const ROUND = 2 * Math.PI * R;
    // 線的兩端是圓的，會多出一個線寬：先扣掉，圓環的長度才和比例一樣。比例很小時是一個圓點
    const length = (share: number) => (share >= 1 ? ROUND : Math.max(0.01, share * ROUND - WIDTH));
</script>

<ul>
    {#each costs as c (c.category)}
        <li>
            <span class="ring" style:color={categoryColor(c.category)}>
                <svg viewBox="0 0 {SIZE} {SIZE}" width={SIZE} height={SIZE} fill="none" stroke="currentColor" stroke-width={WIDTH} aria-hidden="true">
                    <circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke-opacity="0.22" />
                    <circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke-linecap="round" stroke-dasharray="{length(c.share)} {ROUND}" stroke-dashoffset={-WIDTH / 2} transform="rotate(-90 {SIZE / 2} {SIZE / 2})" />
                </svg>
                <span class="share">{c.percent}</span>
            </span>
            <span class="name">{c.category}</span>
            <span class="sum"><Money amount={c.amount} {currency} plain /></span>
        </li>
    {/each}
</ul>

<style>
    ul {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
        gap: var(--space-5) var(--space-3);
        margin: 0;
        padding: 0;
        list-style: none;
    }
    li {
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 0;
        text-align: center;
    }
    .ring {
        display: grid;
        place-items: center;
        margin-bottom: var(--space-2);
    }
    .ring > * {
        grid-area: 1 / 1;
    }
    .ring svg {
        display: block;
    }
    .share {
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-variant-numeric: tabular-nums;
    }
    .name {
        max-width: 100%;
        overflow-wrap: anywhere;
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-weight: var(--bold);
    }
    .sum {
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
</style>
