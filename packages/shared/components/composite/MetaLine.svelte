<script lang="ts" module>
    export interface MetaItem {
        icon?: string;
        text: string;
        label?: string;
        old?: string;
    }
</script>

<script lang="ts">
    import Icon from "../base/Icon.svelte";
    import Tag from "../base/Tag.svelte";

    // 一行補充資訊（共用元件）：標籤、圖示加文字、純文字。景點池、行程列的小字、每天的摘要都用這個。
    // 每段文字的框都切到 cap 和基線之間（框 ≈ 字），全部用 align-items: center 置中，不手動位移；
    // 標籤（20px 高）比旁邊 14px 的字略高。延後時舊的值劃掉、新的值紅色粗體。
    // fit：只排一行，放不下的那幾段（會換到下一行的）整段不顯示，不會只切掉半個字（例如總覽的窄欄，行程列最多兩行）
    let {
        tags = [],
        items = [],
        size = 14,
        gap = 12,
        fit = false,
    }: { tags?: { label: string; bg: string }[]; items?: MetaItem[]; size?: 12 | 14; gap?: 4 | 8 | 12 | 16; fit?: boolean } = $props();

    let line: HTMLSpanElement | undefined = $state();
    $effect(() => {
        if (!fit || !line) return;
        const el = line;
        void tags;
        void items;
        let lastW = -1;
        const check = () => {
            const kids = [...el.children] as HTMLElement[];
            kids.forEach((k) => (k.style.display = ""));
            // 第一行的下緣：比較高的標籤和比較矮的文字垂直置中，文字的上緣會比標籤低一點，所以不能只比上緣
            const bottom = Math.max(...kids.filter((k) => k.offsetTop <= (kids[0]?.offsetTop ?? 0) + 2).map((k) => k.offsetTop + k.offsetHeight), 0);
            // 從第二段開始，整段在第一行的下面（換行了）就藏起來
            for (const k of kids) if (k.offsetTop >= bottom - 2) k.style.display = "none";
        };
        const ro = new ResizeObserver(() => {
            // 只在寬度改變時重算（藏起來後高度會變，不能因為這樣又重算）
            if (el.clientWidth === lastW) return;
            lastW = el.clientWidth;
            check();
        });
        ro.observe(el);
        check();
        // 字型載入後文字變寬（框的寬度沒變，ResizeObserver 不會通知）：再算一次
        let live = true;
        document.fonts?.ready.then(() => live && check());
        return () => {
            live = false;
            ro.disconnect();
        };
    });
</script>

<span class="line" bind:this={line} class:small={size === 12} style:column-gap="var(--space-{gap / 4})">
    {#each tags as tg (tg.label)}<Tag label={tg.label} bg={tg.bg} size="md" />{/each}
    {#each items as it, i (i)}
        <span class="item" title={it.label || undefined}>
            {#if it.icon}<Icon d={it.icon} size={12} />{/if}
            {#if it.old}<span class="t old">{it.old}</span><span class="t late">{it.text}</span>{:else}<span class="t">{it.text}</span>{/if}
        </span>
    {/each}
</span>

<style>
    .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        row-gap: var(--space-1);
        min-width: 0;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .small {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .item {
        display: inline-flex;
        gap: var(--space-1);
        align-items: center;
        white-space: nowrap;
    }
    .old {
        font-size: var(--text-xs);
        text-decoration: line-through;
    }
    .late {
        color: var(--warn);
        font-weight: var(--bold);
    }
</style>
