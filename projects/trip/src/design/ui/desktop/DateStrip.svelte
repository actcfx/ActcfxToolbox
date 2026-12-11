<script lang="ts">
    import ChoiceChip from "../ChoiceChip.svelte";
    import { glide } from "../glide";
    import IconButton from "../IconButton.svelte";
    import { ic } from "../../icons";

    // 電腦的日期列：總覽固定在最左邊；日期放不下時兩端才出現箭頭，可以左右捲（手機用手指滑，見 phone/DateStrip）
    let {
        days,
        overviewOn,
        dayOn,
        onOverview,
        onDay,
    }: { days: { n: string; label: string }[]; overviewOn: boolean; dayOn: number; onOverview: () => void; onDay: (i: number) => void } = $props();

    let scroller: HTMLDivElement | undefined = $state();
    let atStart = $state(true);
    let atEnd = $state(true);
    function measure() {
        if (!scroller) return;
        atStart = scroller.scrollLeft <= 2;
        atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 2;
    }
    $effect(() => {
        if (!scroller) return;
        const ro = new ResizeObserver(measure);
        ro.observe(scroller);
        measure();
        return () => ro.disconnect();
    });
    const scrollDays = (dir: number) => scroller?.scrollBy({ left: dir * scroller.clientWidth * 0.7, behavior: "smooth" });
</script>

<!-- 切換時，選中的白底從舊的日期滑到新的日期（glide）；總覽和日期之間也會滑過去 -->
<nav class="dates" aria-label="日期" use:glide={{ clip: ".scroller" }}>
    <div class="fixed">
        <ChoiceChip label="總覽" on={overviewOn} onclick={onOverview} />
        <span class="divider" aria-hidden="true"></span>
    </div>
    <div class="scrollwrap">
        <div class="scroller" bind:this={scroller} onscroll={measure}>
            {#each days as d, i (d.n)}
                <ChoiceChip label="{d.n} {d.label}" on={!overviewOn && dayOn === i} onclick={() => onDay(i)} />
            {/each}
        </div>
        {#if !atStart}<div class="arrow left"><IconButton icon={ic.prev} label="往前捲動日期" size="sm" filled onclick={() => scrollDays(-1)} /></div>{/if}
        {#if !atEnd}<div class="arrow right"><IconButton icon={ic.next} label="往後捲動日期" size="sm" filled onclick={() => scrollDays(1)} /></div>{/if}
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
        padding-left: 10px;
    }
    .divider {
        width: 1px;
        height: 20px;
        background: var(--sep);
    }
    /* 左邊用 margin（不是 padding）：日期往左捲時，被裁掉的地方和細線之間也留 10px，和「總覽」到細線的距離一樣 */
    .scrollwrap {
        margin-left: 10px;
        position: relative;
        flex: 1;
        min-width: 0;
        height: 100%;
    }
    .scroller {
        height: 100%;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 0 10px 0 0;
        overflow-x: auto;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
    }
    .scroller::-webkit-scrollbar {
        display: none;
    }
    /* 左右的箭頭和漸層蓋在滑塊上面 */
    .arrow {
        z-index: 3;
        position: absolute;
        top: 0;
        bottom: 0;
        display: flex;
        align-items: center;
    }
    .arrow.left {
        left: 0;
        padding: 0 28px 0 8px;
        background: linear-gradient(to right, var(--panel) 55%, var(--panel-clear));
    }
    .arrow.right {
        right: 0;
        padding: 0 8px 0 28px;
        background: linear-gradient(to left, var(--panel) 55%, var(--panel-clear));
    }
</style>
