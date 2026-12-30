<script lang="ts">
    import type { Snippet } from "svelte";
    import { GlassSurface } from "@toolbox/shared/ui";

    // 手機每一頁的主要操作（新增、編輯、取消和儲存）：浮在右下角，捲動時留在原位，拖移卡片時先淡出。
    //   頁面：放在捲動內容的最後面，外層是直向的 flex。捲到底時停在內容下面，不蓋住最後一列。
    //   tabbar = false：頁面沒有分頁列（旅程清單）。
    //   只有一個按鈕時沒有玻璃底，按鈕自己有陰影；兩個以上才放在同一塊玻璃上。
    //   sheet：固定在底部面板的右下角，鍵盤打開時（--covered）移到鍵盤上面。和面板之間不能有 position: relative 的元素。
    //     面板看到 data-floating 就在底部多留按鈕的高度（BottomSheet），最後的內容和正在輸入的欄位才不會被蓋住。
    let { sheet = false, tabbar = true, children }: { sheet?: boolean; tabbar?: boolean; children: Snippet } = $props();
</script>

<div class="fa" class:insheet={sheet} class:bare={!tabbar} data-floating={sheet ? "" : undefined}>
    <GlassSurface shadow="bar" radius="var(--radius-l)" class="plate">{@render children()}</GlassSurface>
</div>

<style>
    /* 只有玻璃底和按鈕接收點擊，上面的留白可以點到下面的內容 */
    .fa {
        position: sticky;
        bottom: calc(var(--tabbar-clear) + var(--space-3));
        z-index: 5;
        align-self: flex-end;
        width: fit-content;
        /* 頁面底部的留白比較大，用負的外距補回來：捲到底和捲到一半時，按鈕在同一個高度 */
        margin: auto 0 calc(var(--space-3) - var(--space-10)) auto;
        padding-top: var(--space-4);
        pointer-events: none;
        transition: opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .fa > :global(*) {
        pointer-events: auto;
    }
    .fa.bare {
        bottom: calc(var(--space-4) + env(safe-area-inset-bottom));
        margin-bottom: calc(var(--space-4) - var(--space-6));
    }
    .fa.insheet {
        position: absolute;
        right: var(--space-4);
        bottom: calc(var(--space-4) + max(env(safe-area-inset-bottom), var(--covered, 0px)));
        margin: 0;
        padding: 0;
    }
    /* 只有一個按鈕：沒有玻璃，按鈕的邊緣就在 16px 的位置 */
    .fa > :global(.plate) {
        display: flex;
    }
    .fa > :global(.plate:not(:has(> :nth-child(2)))) {
        background: none;
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        box-shadow: none;
    }
    .fa :global(.plate:not(:has(> :nth-child(2))) :is(.btn, .ib)) {
        box-shadow: var(--float-shadow);
    }
    .fa :global(.plate:not(:has(> :nth-child(2))) .ib:not(.primary)) {
        background: var(--card);
        color: var(--ink);
    }
    /* 兩個以上的按鈕放在同一塊玻璃上（和行程資訊上面的工具列一樣）：玻璃的邊緣在 16px 的位置，次要的按鈕透明，主要的按鈕維持黃色，陰影由玻璃畫 */
    .fa > :global(.plate:has(> :nth-child(2))) {
        gap: var(--space-1);
        padding: var(--space-1);
    }
    .fa :global(.plate:has(> :nth-child(2)) .btn.floating) {
        box-shadow: none;
    }
    .fa :global(.plate:has(> :nth-child(2)) .btn.soft) {
        background: transparent;
    }
    .fa :global(.plate:has(> :nth-child(2)) .btn.soft:active) {
        background: var(--ghost-press);
    }
    :global(html[data-dragging]) .fa {
        opacity: 0;
    }
    :global(html[data-dragging]) .fa > :global(*) {
        pointer-events: none;
    }
    @media (prefers-reduced-motion: reduce) {
        .fa {
            transition: none;
        }
    }
</style>
