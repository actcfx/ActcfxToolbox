<script lang="ts">
    import type { Snippet } from "svelte";

    // 元件總覽的一個示範：示範下面標出元件名稱。
    // 沒有 variant：元件預設的樣子，標「預設」。有 variant：變體，列出和預設不同的設定（例如 size="sm"）。
    // note：補充說明，例如這個示範用到的動畫（reflow）。
    let { name, variant = "", note = "", wide = false, children }: { name: string; variant?: string; note?: string; wide?: boolean; children: Snippet } = $props();
</script>

<figure class="spec" class:wide class:base={!variant}>
    <div class="spec-demo">{@render children()}</div>
    <figcaption class="spec-cap">
        <code class="spec-name">{name}</code>
        {#if variant}<code class="spec-var">{variant}</code>{:else}<span class="spec-base">預設</span>{/if}
        {#if note}<span class="spec-note">{note}</span>{/if}
    </figcaption>
</figure>

<style>
    .spec {
        margin: 0;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-2);
        min-width: 0;
    }
    .wide {
        flex-basis: 100%;
        align-items: stretch;
    }
    .spec-demo {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
        min-width: 0;
        max-width: 100%;
    }
    .wide .spec-demo {
        display: block;
    }
    .spec-cap {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .spec-name {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-weight: var(--bold);
        color: var(--ink);
    }
    .spec-var {
        padding: 0 var(--space-1);
        border-radius: var(--radius-xs);
        background: var(--sub);
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        color: var(--ink2);
    }
    .spec-note {
        color: var(--ink2);
    }
    .spec-base {
        padding: 0 var(--space-1);
        border-radius: var(--radius-xs);
        background: var(--sec-soft);
        color: var(--sec-text);
        font-weight: var(--bold);
    }
</style>
