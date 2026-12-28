<script lang="ts">
    import { ChoiceChip, IconButton } from "@toolbox/shared/ui";
    import { glide } from "@toolbox/shared/ui/glide";
    import { ic } from "@toolbox/shared/icons";

    // 日期列：總覽固定在最左邊，切換時選中白底會以 glide 在總覽與每一天之間滑動。
    //   電腦（預設）：日期放不下時兩端出現左右箭頭捲動按鈕。
    //   手機（phone = true）：高 40px，日期（32px）貼齊上緣、下面留 8px，因為頂欄的按鈕下面已經有 8px。手指直接左右滑動，左右內距加寬到 16px 對齊手機內容邊界。
    let {
        days,
        overviewOn,
        dayOn,
        onOverview,
        onDay,
        phone = false,
    }: {
        days: { n: string; label: string }[];
        overviewOn: boolean;
        dayOn: number;
        onOverview: () => void;
        onDay: (i: number) => void;
        phone?: boolean;
    } = $props();

    let scroller: HTMLDivElement | undefined = $state();
    let atStart = $state(true);
    let atEnd = $state(true);
    function measure() {
        if (!scroller) return;
        atStart = scroller.scrollLeft <= 2;
        atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 2;
    }
    $effect(() => {
        if (phone || !scroller) return;
        const ro = new ResizeObserver(measure);
        ro.observe(scroller);
        measure();
        return () => ro.disconnect();
    });
    const scrollDays = (dir: number) => scroller?.scrollBy({ left: dir * scroller.clientWidth * 0.7, behavior: "smooth" });
</script>

<!-- 切換時，選中的白底從舊的日期滑到新的日期（glide）；總覽和日期之間也會滑過去。
     mask：滑塊只在滑動時出現，沒有滑動時由日期自己畫選中的白底 -->
<nav class="dates" class:phone aria-label="日期" use:glide={{ clip: ".scroller", mask: true }}>
    <div class="fixed">
        <ChoiceChip label="總覽" on={overviewOn} onclick={onOverview} />
        <span class="divider" aria-hidden="true"></span>
    </div>
    <div class="scrollwrap">
        <div class="scroller" bind:this={scroller} onscroll={phone ? undefined : measure}>
            {#each days as d, i (d.n)}
                <ChoiceChip label="{d.n} {d.label}" on={!overviewOn && dayOn === i} onclick={() => onDay(i)} />
            {/each}
        </div>
        {#if !phone && !atStart}
            <div class="arrow left"><IconButton icon={ic.prev} label="往前捲動日期" size="sm" filled onclick={() => scrollDays(-1)} /></div>
        {/if}
        {#if !phone && !atEnd}
            <div class="arrow right"><IconButton icon={ic.next} label="往後捲動日期" size="sm" filled onclick={() => scrollDays(1)} /></div>
        {/if}
    </div>
</nav>

<style>
    .dates {
        height: 56px;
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
    /* 每個選項都有自己的灰底，所以滑塊要疊在灰底上面（--glide-z: 1），字再疊在滑塊上面（z-index: 2），滑動時才看得到 */
    .dates :global(.chip .t) {
        position: relative;
        z-index: 2;
    }
    .dates :global(.chip) {
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 滑動時（data-glide 由 glide 設定）：底色直接換，不播放漸變，只有字的顏色慢慢改變 */
    .dates:global([data-glide]) :global(.chip) {
        transition: color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 滑塊抵達之前，剛選中的日期維持灰底，按下的顏色也不留下來 */
    .dates:global([data-glide="run"]) :global(.chip.on) {
        background: var(--sub);
        box-shadow: none;
    }
    /* 滑鼠停在剛選中的日期上：滑塊用一樣的顏色，抵達後換成日期自己的底色時才不會變色 */
    @media (hover: hover) {
        .dates:has(:global(.chip.on:hover)) {
            --glide-bg: var(--chip-on-hover);
        }
    }
    .fixed {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding-left: var(--space-3);
    }
    /* 細線改用陰影畫在外面，不佔高度，下面的留白才是完整的 8px */
    .dates.phone {
        height: 40px;
        align-items: flex-start;
        border-bottom: 0;
        box-shadow: 0 1px 0 var(--sep);
    }
    .dates.phone .fixed {
        padding-left: var(--space-4);
    }
    .divider {
        width: 1px;
        height: 20px;
        background: var(--sep);
    }
    /* 左邊用 margin（不是 padding）：日期往左捲時，被裁掉的地方和細線之間也留 8px，和「總覽」到細線的距離一樣 */
    .scrollwrap {
        margin-left: var(--space-2);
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
        gap: var(--space-2);
        padding: 0 var(--space-2) 0 0;
        overflow-x: auto;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
    }
    /* 捲動區塊往上多 4px：鍵盤選到的外框（2px，距離 2px）和滑塊的陰影才不會被裁掉，日期的位置不變 */
    .dates.phone .scrollwrap {
        height: calc(100% + var(--space-1));
        margin-top: calc(var(--space-1) * -1);
    }
    .dates.phone .scroller {
        align-items: flex-start;
        padding: var(--space-1) var(--space-4) 0 0;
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
        padding: 0 var(--space-6) 0 var(--space-2);
        background: linear-gradient(to right, var(--panel) 55%, var(--panel-clear));
    }
    .arrow.right {
        right: 0;
        padding: 0 var(--space-2) 0 var(--space-6);
        background: linear-gradient(to left, var(--panel) 55%, var(--panel-clear));
    }
</style>
