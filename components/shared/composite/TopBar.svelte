<script lang="ts">
    import type { ComponentProps, Snippet } from "svelte";
    import NavBar from "./NavBar.svelte";
    import ThemeToggle from "./ThemeToggle.svelte";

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
</script>

<div class="top-container">
    <header class={phone ? "bar" : "top"} class:withNav={!!tabs.length} aria-label="頂欄">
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
        {#if tabs.length}
            <div class="navigation">
                <NavBar items={tabs} label={navLabel} />
            </div>
        {/if}
        <div class="right">
            {#if meta}<span class="meta">{meta}</span>{/if}
            {#if actions}
                {@render actions()}
            {:else}
                <ThemeToggle />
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
        gap: 4px;
    }
    .top {
        min-height: 56px;
        padding: 0 12px 0 4px;
        border-radius: 16px;
        background: var(--panel);
    }
    .bar {
        height: 52px;
        padding: 0 16px 0 4px;
    }
    .withNav {
        grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
        gap: 16px;
    }
    .left, .right {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
    }
    .right {
        justify-content: flex-end;
    }
    .title {
        min-width: 0;
        margin: 0 4px 0 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 18px;
        font-weight: var(--bold);
        letter-spacing: normal;
        line-height: 24px;
        color: var(--ink);
    }
    a.title {
        padding: 8px 8px;
        text-decoration: none;
    }
    .badge, .meta {
        margin-right: 4px;
        color: var(--ink2);
        font-weight: var(--bold);
    }
    .meta {
        font-size: 14px;
        font-weight: var(--regular);
    }
    /* 依頂欄實際可用寬度換列，包含嵌入元件總覽的預覽。 */
    @container (max-width: 840px) {
        .withNav {
            grid-template-columns: minmax(0, 1fr) auto;
            gap: 4px;
            padding: 4px;
        }
        .navigation {
            grid-column: 1 / -1;
            grid-row: 2;
            min-width: 0;
            display: flex;
            justify-content: center;
        }
    }
    @container (max-width: 308px) {
        .bar {
            height: auto;
            min-height: 52px;
            grid-template-columns: minmax(0, 1fr);
            padding-inline: 4px;
        }
        .bar .right {
            justify-content: center;
        }
    }
    @container (max-width: 540px) {
        .badge {
            display: none;
        }
        .withNav:has(h1) {
            grid-template-columns: minmax(0, 1fr);
        }
        .withNav:has(h1) .right {
            justify-content: center;
        }
        .navigation {
            display: block;
            overflow-x: auto;
        }
    }
</style>
