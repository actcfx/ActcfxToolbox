<script lang="ts">
    import type { Snippet } from "svelte";

    // 收據的合計：上緣是鋸齒的灰底，放在對話框或底部面板內容的最後面，左、右和下面都到面板的邊緣。
    //   左右的留白由外層的 --body-l、--body-r 抵掉（ModalDialog、BottomSheet）。
    //   內容比面板短時下面的空白，以及電腦捲軸的軌道，都不在這個元素的範圍裡，所以由捲動的容器畫出同樣的底色；
    //   容器只需要知道鋸齒目前的位置（--receipt-y），內容、捲動和按鈕都不受影響。
    let { children }: { children: Snippet } = $props();

    let foot: HTMLElement | undefined = $state();

    $effect(() => {
        const el = foot;
        let box = el?.parentElement;
        while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
        if (!el || !box) return;
        const scroller = box;
        let last = NaN;
        const place = () => {
            const outer = scroller.getBoundingClientRect();
            // 對話框打開的動畫會縮放，換算回原本的大小
            const scale = outer.width / scroller.offsetWidth || 1;
            const y = Math.min(scroller.clientHeight + 8, (el.getBoundingClientRect().top - outer.top) / scale);
            if (y !== last) scroller.style.setProperty("--receipt-y", `${(last = y)}px`);
        };
        scroller.dataset.receipt = "";
        place();
        const sizes = new ResizeObserver(place);
        sizes.observe(scroller);
        // 上面的內容變長或變短時，這一塊會移動，但是大小不變
        for (let e: HTMLElement | null = el; e && e !== scroller; e = e.parentElement) sizes.observe(e);
        scroller.addEventListener("scroll", place, { passive: true });
        return () => {
            sizes.disconnect();
            scroller.removeEventListener("scroll", place);
            scroller.style.removeProperty("--receipt-y");
            delete scroller.dataset.receipt;
        };
    });
</script>

<section class="foot" bind:this={foot}>{@render children()}</section>

<style>
    /* 齒寬 12px、高 6px。角度的邊緣留 2 度漸層，斜邊才不會有鋸齒狀的像素 */
    .foot,
    :global([data-receipt]) {
        --paper: var(--sub);
        --teeth: conic-gradient(from 134deg at 50% 0, transparent, var(--paper) 2deg 90deg, transparent 92deg);
    }
    .foot {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        margin: var(--space-1) calc(var(--body-r) * -1) 0 calc(var(--body-l) * -1);
        padding: var(--space-4) var(--body-r) 0 var(--body-l);
        background: var(--paper);
    }
    .foot::before {
        content: "";
        position: absolute;
        inset: -6px 0 100%;
        background: var(--teeth) 0 0 / 12px 6px repeat-x;
    }
    :global([data-receipt]) {
        background:
            var(--teeth) 0 calc(var(--receipt-y) - 6px) / 12px 6px repeat-x,
            linear-gradient(var(--paper), var(--paper)) 0 var(--receipt-y) / 200vw calc(100% - var(--receipt-y)) no-repeat;
    }
</style>
