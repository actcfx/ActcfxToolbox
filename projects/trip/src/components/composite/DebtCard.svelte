<script lang="ts">
    import { ListRow, underWhite } from "@toolbox/shared/ui";
    import { memberColor } from "../../lib/members";
    import type { Member } from "../../lib/schema";
    import { memberName } from "../../lib/split";
    import type { Debt, MoneyFit } from "../../design/splitView";
    import Money from "./Money.svelte";
    import Person from "./Person.svelte";

    // 一筆欠款（美 → 華）：欠的金額，和還了多少的進度條。整張卡片打開詳細。
    //   進度條是欠錢的人的顏色；進度一定有文字，不只靠顏色和長度。放不下時，欠的金額換到第二行。
    let { members, debt, fit, onclick }: { members: Member[]; debt: Debt; fit?: MoneyFit; onclick: () => void } = $props();
</script>

<ListRow variant="entry" title="{memberName(members, debt.from)} → {memberName(members, debt.to)}" strong chevron {onclick}>
    {#snippet name()}<span class="pair"><Person {members} id={debt.from} /><span>{" → "}</span><Person {members} id={debt.to} /></span>{/snippet}
    {#snippet value()}欠 <Money amount={debt.open} currency={debt.currency} {fit} strong />{/snippet}
    {#snippet below()}
        <span class="bar"><span class="fill" style:width="{(debt.repaid / debt.all) * 100}%" style:background={underWhite(memberColor(members, debt.from))}></span></span>
        <span class="note">{#if debt.repaid}<span class="part">已還 <Money amount={debt.repaid} currency={debt.currency} plain />，</span>{/if}<span class="part">共 <Money amount={debt.all} currency={debt.currency} plain /></span></span>
    {/snippet}
</ListRow>

<style>
    .pair {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
    }
    /* 深色用比較暗的底，和成員的顏色才分得開 */
    .bar {
        display: block;
        height: 8px;
        border-radius: var(--radius-xs);
        background: var(--if-light, var(--sep)) var(--if-dark, var(--panel));
        overflow: hidden;
    }
    /* 手機的卡片和 --panel 同色 */
    :global(.phone) .bar {
        background: var(--if-light, var(--sep)) var(--if-dark, var(--bg));
    }
    .fill {
        display: block;
        height: 100%;
        border-radius: var(--radius-xs);
    }
    .note {
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        text-box: trim-both cap alphabetic;
    }
    .part {
        display: inline-block;
    }
</style>
