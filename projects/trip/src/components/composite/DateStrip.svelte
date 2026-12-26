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

<!-- 切換時，選中的白底從舊的日期滑到新的日期（glide）；總覽和日期之間也會滑過去 -->
<nav class="dates" class:phone aria-label="日期" use:glide={{ clip: ".scroller" }}>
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
    /* 選項 ChoiceChip：選中的白底改由滑塊畫，按鈕本身透明。
       每個選項都有自己的灰底，所以滑塊要疊在灰底上面（--glide-z: 1），字再疊在滑塊上面（z-index: 2），滑動時才看得到 */
    .dates :global(.chip .t) {
        position: relative;
        z-index: 2;
    }
    .dates :global(.chip) {
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 剛選中時，自己的灰底和滑塊用同一條曲線、同樣的時間（FAST_MS）淡出，滑塊抵達時剛好接手，中間不會空掉、閃一下 */
    .dates :global(.chip.on) {
        transition:
            background-color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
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
