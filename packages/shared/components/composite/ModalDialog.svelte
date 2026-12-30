<script lang="ts">
    import type { Snippet } from "svelte";
    import IconButton from "../base/IconButton.svelte";
    import { ic } from "../../icons";
    import { fadeZoom } from "../../ui/motion";
    import { scrollHide } from "../../ui/scrollbar";

    // 桌面版置中對話框容器：點擊暗處遮罩或按 Escape 關閉；手機版改用 @toolbox/shared/ui/phone 的 BottomSheet。
    let {
        title,
        heading,
        width = "480px",
        onclose,
        children,
    }: {
        title: string;
        // 標題的畫面，標題裡要放圖示時用（例如成員的頭像）；沒有時顯示 title
        heading?: Snippet;
        width?: string;
        onclose: () => void;
        children: Snippet;
    } = $props();

    $effect(() => {
        const onKey = (e: KeyboardEvent) => {
            // 裡面的下拉選單已經用 Escape 收起來時，不關閉對話框
            if (e.key === "Escape" && !e.defaultPrevented) {
                e.preventDefault();
                onclose();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" transition:fadeZoom={{ from: 1 }} onclick={(e) => e.target === e.currentTarget && onclose()}>
    <div
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-modal="true"
        style:width
        transition:fadeZoom={{ from: 0.96, fade: false }}
    >
        <div class="head">
            <h2>{#if heading}{@render heading()}{:else}{title}{/if}</h2>
            <IconButton icon={ic.close} label="關閉" size="sm" filled onclick={onclose} />
        </div>
        <div class="body inset-scroll" use:scrollHide>
            {@render children()}
        </div>
    </div>
</div>

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 30;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-6);
        background: var(--scrim);
    }
    .dialog {
        max-width: 100%;
        max-height: calc(100dvh - 48px);
        display: flex;
        flex-direction: column;
        border-radius: var(--radius-l);
        background: var(--panel);
        color: var(--ink);
        box-shadow: var(--pop-shadow);
        overflow: hidden;
    }
    .head {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: var(--space-4) var(--space-4) var(--space-3) var(--space-5);
    }
    .head h2 {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: var(--text-l);
        font-weight: var(--bold);
    }
    .body {
        flex: 1;
        min-height: 0;
        /* 捲到底時，後面的頁面不會跟著捲動 */
        overscroll-behavior: contain;
        /* 捲軸的軌道上下各縮 16px，不碰到對話框的圓角 */
        --scroll-inset: var(--space-4);
        /* 左右的留白。滿版的內容用它抵掉 */
        --body-l: var(--space-5);
        --body-r: calc(var(--space-5) - var(--scroll-w));
        padding: var(--space-1) var(--body-r) var(--space-5) var(--body-l);
    }
</style>
