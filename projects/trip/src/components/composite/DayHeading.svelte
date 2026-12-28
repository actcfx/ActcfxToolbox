<script lang="ts">
    import type { Snippet } from "svelte";
    import { MetaLine } from "@toolbox/shared/ui";
    import type { Stat } from "../../design/timeline";

    // 每天（和總覽）的標題列：左邊是標題和摘要兩行字，右邊的操作（children）和這兩行置中。
    // 兩行字的文字框都切到字的大小。n 是第幾天（D1），總覽沒有。
    // onclick 放在最外層：呼叫的人用 e.target === e.currentTarget 判斷是不是點在空白上。
    //   電腦（預設）：左右和行程表的捲動區塊一樣留 24px。
    //   手機（phone = true）：左右的留白由頁面決定；左邊可以縮得比內容窄，右邊的按鈕才不會被擠出畫面。
    let {
        phone = false,
        n,
        label,
        items,
        onclick,
        children,
    }: {
        phone?: boolean;
        n?: string;
        label: string;
        items: Stat[];
        onclick?: (e: MouseEvent) => void;
        children?: Snippet;
    } = $props();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="dayhead" class:phone {onclick}>
    <div class="titlecol">
        {#if n}
            <div class="title"><span class="dx">{n}</span><h2>{label}</h2></div>
        {:else}
            <h2>{label}</h2>
        {/if}
        <MetaLine {items} gap={12} />
    </div>
    {@render children?.()}
</div>

<style>
    .dayhead {
        padding: var(--space-5) var(--space-6);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
    }
    .dayhead.phone {
        padding: var(--space-5) 0 var(--space-4);
    }
    .titlecol {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .phone .titlecol {
        min-width: 0;
    }
    .title {
        display: flex;
        align-items: baseline;
        gap: var(--space-2);
    }
    .dx,
    h2 {
        margin: 0;
        font-size: var(--text-h2);
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    .dx {
        color: var(--accent-text);
    }
</style>
