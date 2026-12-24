<script lang="ts">
    import type { ComponentProps, Snippet } from "svelte";
    import NavBar from "./NavBar.svelte";
    import ThemeToggle from "./ThemeToggle.svelte";

    // 頂欄：左邊標題和狀態、右邊常用操作。
    //   電腦（預設）：56px 的圓角面板，分頁（tabs）放在中間。
    //   手機（phone = true）：52px，沒有面板底色，不放分頁；頁面另外放一個 <NavBar phone>，固定在畫面底部。
    //     沒有返回按鈕時，標題對齊頁面左邊 16px；右邊只有切換主題時，圖示對齊頁面右邊 16px。
    // 章節連結（tabs 全部是 #）在 840px 以下就放第二列。只有日語動詞新頁面在用，改版時再移除。
    let {
        title,
        href,
        badge,
        badgeTitle,
        tabs = [],
        navLabel,
        phone = false,
        leading,
        status,
        actions,
        meta,
    }: {
        title: string;
        href?: string;
        badge?: string;
        badgeTitle?: string;
        tabs?: ComponentProps<typeof NavBar>["items"];
        navLabel?: string;
        phone?: boolean;
        leading?: Snippet;
        status?: Snippet;
        actions?: Snippet;
        meta?: string;
    } = $props();
    const chapters = $derived(tabs.length > 0 && tabs.every((t) => t.href?.startsWith("#")));
</script>

<div class="top-container">
    <header class={phone ? "bar" : "top"} class:withNav={!phone && !!tabs.length} class:chapters class:flushStart={!leading} class:flushEnd={!actions} aria-label="頂欄">
        <div class="left">
            {@render leading?.()}
            {#if href}
                <a class="title" {href}>{title}</a>
            {:else}
                <h1 class="title">{title}</h1>
            {/if}
            {#if badge && !phone}
                <span class="badge" title={badgeTitle} aria-label={badgeTitle}>{badge}</span>
            {/if}
            {@render status?.()}
        </div>
        {#if tabs.length && !phone}
            <div class="navigation">
                <NavBar items={tabs} label={navLabel} />
            </div>
        {/if}
        <div class="right">
            {#if meta}<span class="meta">{meta}</span>{/if}
            {#if actions}
                {@render actions()}
            {:else}
                <ThemeToggle size={phone ? "lg" : "sm"} />
            {/if}
        </div>
    </header>
</div>

<style>
    .top-container {
        flex: none;
        container-type: inline-size;
        width: 100%;
    }
    header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        box-sizing: border-box;
        gap: var(--space-1);
    }
    .top {
        min-height: 56px;
        padding: 0 var(--space-3) 0 var(--space-1);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    .bar {
        height: 52px;
        padding: 0 var(--space-4) 0 var(--space-1);
    }
    /* 圖示按鈕靠近螢幕邊緣時，看不見的觸控範圍會超出畫面；裁掉，頁面才不會變寬 */
    .bar {
        overflow-x: clip;
    }
    .bar.flushStart {
        padding-left: var(--space-4);
    }
    .bar.flushStart a.title {
        margin-left: calc(var(--space-2) * -1);
    }
    .bar.flushEnd {
        padding-right: var(--space-1);
    }
    .withNav {
        grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
        gap: var(--space-4);
    }
    .left, .right {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        min-width: 0;
    }
    .right {
        justify-content: flex-end;
    }
    .title {
        min-width: 0;
        margin: 0 var(--space-1) 0 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: var(--text-l);
        font-weight: var(--bold);
        letter-spacing: normal;
        line-height: var(--line-l);
        color: var(--ink);
    }
    a.title {
        padding: var(--space-2) var(--space-2);
        text-decoration: none;
    }
    .badge, .meta {
        margin-right: var(--space-1);
        color: var(--ink2);
        font-weight: var(--bold);
    }
    .meta {
        font-size: var(--text-s);
        font-weight: var(--regular);
    }
    /* 依頂欄實際可用的寬度排列。電腦的寬度一定放得下一列；更窄只會出現在元件總覽的預覽，分頁放第二列。 */
    .navigation {
        min-width: 0;
    }
    @container (max-width: 840px) {
        .withNav {
            grid-template-columns: minmax(0, 1fr) auto auto;
            gap: var(--space-1);
        }
        .chapters {
            grid-template-columns: minmax(0, 1fr) auto;
            padding: var(--space-1);
        }
        .chapters .navigation {
            grid-column: 1 / -1;
            grid-row: 2;
            min-width: 0;
            display: flex;
            justify-content: center;
        }
    }
    @container (max-width: 720px) {
        .withNav:not(.chapters) {
            grid-template-columns: minmax(0, 1fr) auto;
            padding: var(--space-1);
        }
        .withNav:not(.chapters) .navigation {
            grid-column: 1 / -1;
            grid-row: 2;
        }
    }
    @container (max-width: 400px) {
        .withNav:not(.chapters) {
            grid-template-columns: minmax(0, 1fr);
        }
        .withNav:not(.chapters) .right {
            justify-content: center;
        }
    }
    @container (max-width: 308px) {
        .bar {
            height: auto;
            min-height: 52px;
            grid-template-columns: minmax(0, 1fr);
            padding-inline: var(--space-1);
        }
        .bar .right {
            justify-content: center;
        }
    }
    @container (max-width: 540px) {
        .badge {
            display: none;
        }
        .chapters .navigation {
            display: block;
        }
    }
</style>
