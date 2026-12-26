<script lang="ts">
    import type { ComponentProps, Snippet } from "svelte";
    import NavBar from "./NavBar.svelte";
    import ThemeToggle from "./ThemeToggle.svelte";

    // 頂欄：左邊標題和狀態、右邊常用操作。
    //   電腦（預設）：52px 的圓角面板，分頁（tabs）放在中間。
    //   手機（phone = true）：60px（按鈕 44px，上下各 8px），沒有面板底色，不放分頁；頁面另外放一個 <NavBar phone>，固定在畫面底部。
    //     左邊的返回按鈕離螢幕邊緣 8px，右邊只有切換主題時也是。沒有返回按鈕時，標題對齊頁面左邊 16px；右邊有其他操作時，離邊緣 16px。
    // 章節連結（tabs 全部是 #）在 840px 以下就放第二列。只有日語動詞新頁面在用，改版時再移除。
    //   手機寬度（760px 以下）不用傳 phone，外觀和手機的頂欄一樣：沒有面板底色，第一列 60px，按鈕 44px，離螢幕邊緣 8px。
    //   第二列高 40px，和旅攜歸的日期列一樣：分頁 32px，貼齊上緣、下面留 8px，再一條細線。左邊對齊頁面的內容（12px）。底色由頁面固定頂欄的外層負責。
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
                <NavBar items={tabs} label={navLabel} flush />
            </div>
        {/if}
        <div class="right">
            {#if meta}<span class="meta">{meta}</span>{/if}
            {#if actions}
                {@render actions()}
            {:else}
                <ThemeToggle size={phone ? "lg" : "md"} />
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
        min-height: 52px;
        padding: 0 var(--space-2);
        border-radius: var(--radius-l);
        /* 圖示按鈕、有文字的按鈕和分頁列都一樣高（36px），上下和左右都離頂欄邊緣 8px，圓角才對得上 */
        --ib-size: var(--control-m);
        --btn-height: var(--control-m);
        --nav-item-height: var(--control-m);
        --nav-edge: var(--space-1);
        /* 圖示都是 16px，和 14px 的字搭配。不能按的圖示線條比較細，所以深一點 */
        --ib-icon: 16px;
        --ib-off-op: 0.28;
        background: var(--panel);
    }
    .bar {
        height: var(--topbar-phone);
        padding: 0 var(--space-4) 0 var(--space-2);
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
        padding-right: var(--space-2);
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
    /* 返回按鈕旁邊是 18px 的粗體標題，圖示用 20px 才不會太弱 */
    .top .left {
        --ib-icon: 20px;
    }
    /* 圖示按鈕之間 4px；有文字的按鈕和前面的按鈕距離 8px */
    .top .right > :global(.btn:not(:first-child)) {
        margin-left: var(--space-1);
    }
    .title {
        min-width: 0;
        margin: 0 var(--space-1) 0 0;
        /* 字和旁邊的圖示置中：方框切到字的大小；上下留白，overflow 才不會切到字 */
        padding: var(--space-1) 0;
        text-box: trim-both cap alphabetic;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: var(--text-l);
        font-weight: var(--bold);
        letter-spacing: normal;
        line-height: var(--line-l);
        color: var(--ink);
    }
    .top:not(.flushStart) h1.title {
        margin-left: var(--space-1);
    }
    a.title {
        padding: var(--space-2) var(--space-2);
        text-decoration: none;
    }
    .badge, .meta {
        margin-right: var(--space-1);
        text-box: trim-both cap alphabetic;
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
        /* 分頁列看不見的外框（--nav-edge）不佔位置，灰底才會和旁邊的按鈕對齊 */
        margin: calc(var(--nav-edge) * -1);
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
            min-height: var(--topbar-phone);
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
    /* 章節頂欄的手機外觀：數值和 .bar 相同。放在最後，才會蓋過上面依寬度排列的規則 */
    @media (max-width: 760px) {
        .chapters {
            grid-template-rows: var(--topbar-phone) auto;
            gap: 0 var(--space-1);
            padding: 0 var(--space-2);
            border-radius: 0;
            background: transparent;
            box-shadow: 0 1px 0 var(--sep);
            --ib-size: var(--control-l);
            --btn-height: var(--control-l);
            --ib-icon: 20px;
            /* 分頁往上下各多 8px，觸控範圍 48px，剛好在第一列的按鈕和細線之間 */
            --nav-item-height: var(--control-s);
            --nav-edge: var(--space-2);
        }
        .chapters :global(:is(.ib, .btn)) {
            border-radius: var(--radius-m);
        }
        /* 標題的字離返回按鈕 4px，和手機的頂欄一樣 */
        .chapters a.title {
            padding-left: 0;
        }
        /* 加上頂欄左右的 8px，分頁列離螢幕邊緣 12px。外框的下緣就是分頁下面的 8px，不用抵銷 */
        .chapters .navigation {
            display: block;
            margin-bottom: 0;
            padding: 0 var(--space-1);
        }
    }
</style>
