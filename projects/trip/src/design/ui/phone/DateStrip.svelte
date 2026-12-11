<script lang="ts">
    import ChoiceChip from "../ChoiceChip.svelte";
    import { glide } from "../glide";

    // 手機的日期列：總覽固定在最左邊；日期用手指左右滑（電腦用兩端的箭頭，見 desktop/DateStrip）
    let {
        days,
        overviewOn,
        dayOn,
        onOverview,
        onDay,
    }: { days: { n: string; label: string }[]; overviewOn: boolean; dayOn: number; onOverview: () => void; onDay: (i: number) => void } = $props();
</script>

<!-- 切換時，選中的白底從舊的日期滑到新的日期（glide）；總覽和日期之間也會滑過去 -->
<nav class="dates" aria-label="日期" use:glide={{ clip: ".chips" }}>
    <div class="fixed">
        <ChoiceChip label="總覽" on={overviewOn} onclick={onOverview} />
        <span class="divider" aria-hidden="true"></span>
    </div>
    <div class="chips">
        {#each days as d, i (d.n)}<ChoiceChip label="{d.n} {d.label}" on={!overviewOn && dayOn === i} onclick={() => onDay(i)} />{/each}
    </div>
</nav>

<style>
    .dates {
        height: 52px;
        flex: none;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        border-bottom: 1px solid var(--sep);
        position: relative;
        isolation: isolate;
        --glide-z: 1;
        --glide-bg: var(--chip-on);
        --glide-shadow: 0 1px 3px rgba(var(--shadow-rgb), 0.14);
    }
    /* 選項 ChoiceChip：選中的白底改由滑塊畫，按鈕本身透明。
       每個選項都有自己的灰底，所以滑塊要疊在灰底上面（--glide-z: 1），字再疊在滑塊上面（z-index: 2），滑動時才看得到 */
    .dates :global(.chip .t) {
        position: relative;
        z-index: 2;
    }
    .dates :global(.chip) {
        transition:
            background-color 0.15s var(--ease),
            color 0.25s var(--ease),
            font-weight 0.25s var(--ease);
    }
    .dates :global(.chip.on),
    .dates :global(.chip.on:active) {
        background: transparent;
        box-shadow: none;
    }
    @media (hover: hover) {
        .dates :global(.chip.on:hover) {
            background: transparent;
            box-shadow: none;
        }
    }
    @media (hover: hover) {
        .dates:has(:global(.chip.on:hover)) {
            --glide-bg: var(--chip-on-hover);
        }
    }
    .dates:has(:global(.chip.on:active)) {
        --glide-bg: var(--chip-on-press);
    }
    .fixed {
        flex: none;
        display: flex;
        align-items: center;
        gap: 10px;
        padding-left: 16px;
    }
    .divider {
        width: 1px;
        height: 20px;
        background: var(--sep);
    }
    .chips {
        flex: 1;
        min-width: 0;
        height: 100%;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 6px;
        /* 左邊用 margin（不是 padding）：日期往左捲時，被裁掉的地方和細線之間也留 10px，和「總覽」到細線的距離一樣 */
        margin-left: 10px;
        padding: 0 16px 0 0;
        overflow-x: auto;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
    }
    .chips::-webkit-scrollbar {
        display: none;
    }
</style>
