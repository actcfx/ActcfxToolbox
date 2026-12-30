<script lang="ts" module>
    export interface MetaItem {
        icon?: string;
        text: string;
        label?: string;
        old?: string;
    }

    const pending = new Set<HTMLElement>();
    const observed = new Set<HTMLElement>();
    const lastWidths = new WeakMap<HTMLElement, number>();
    let scheduled = false;
    let sharedRo: ResizeObserver | null = null;
    let fontsWatching = false;

    // 批次更新所有待處理的 MetaLine，分成寫入、讀取、寫入三個階段，避免交替讀寫造成多次強制重排：
    // 1. 只寫入：恢復先前隱藏的子元素
    // 2. 只讀取：在同一次版面計算內量測容器寬度與每段的位置，收集換到下一行的子元素
    // 3. 只寫入：隱藏放不下的子元素
    export function flushMetaLines() {
        scheduled = false;
        if (!pending.size) return;
        const els = [...pending];
        pending.clear();

        // 階段 1（只寫入）：先把先前藏起來的子元素顯示回來
        const active: { el: HTMLElement; kids: HTMLElement[] }[] = [];
        for (const el of els) {
            if (!el.isConnected) continue;
            const kids = [...el.children] as HTMLElement[];
            for (const k of kids) {
                if (k.style.display === "none") k.style.display = "";
            }
            if (kids.length <= 1) continue;
            active.push({ el, kids });
        }
        if (!active.length) return;

        // 階段 2（只讀取）：所有 MetaLine 共用一次版面計算
        const toHide: HTMLElement[] = [];
        for (const { el, kids } of active) {
            const w = el.clientWidth;
            lastWidths.set(el, w);
            // 目前不可見（例如 .off）；等顯示時 ResizeObserver 會重新排入
            if (!w) continue;
            // 第一行的下緣：比較高的標籤和比較矮的文字垂直置中，文字的上緣會比標籤低一點，所以不能只比上緣
            const firstTop = kids[0].offsetTop;
            const tops = new Array<number>(kids.length);
            let bottom = 0;
            for (let i = 0; i < kids.length; i++) {
                const top = kids[i].offsetTop;
                tops[i] = top;
                if (top <= firstTop + 2) {
                    const b = top + kids[i].offsetHeight;
                    if (b > bottom) bottom = b;
                }
            }
            // 從第二段開始，整段在第一行的下面（換行了）就排入待隱藏清單
            for (let i = 1; i < kids.length; i++) {
                if (tops[i] >= bottom - 2) toHide.push(kids[i]);
            }
        }

        // 階段 3（只寫入）：藏起會換行的子元素
        for (const k of toHide) {
            k.style.display = "none";
        }
    }

    function enqueue(el: HTMLElement) {
        pending.add(el);
        if (!scheduled) {
            scheduled = true;
            queueMicrotask(flushMetaLines);
        }
    }

    function getObserver() {
        if (typeof ResizeObserver === "undefined") return null;
        if (!sharedRo) {
            sharedRo = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    const el = entry.target as HTMLElement;
                    // 只在寬度改變時重算（藏起來後高度會變，不能因為這樣又重算）
                    const w = Math.round(entry.contentRect.width);
                    if (lastWidths.get(el) === w) continue;
                    lastWidths.set(el, w);
                    enqueue(el);
                }
            });
        }
        return sharedRo;
    }

    // 字型載入後文字變寬（框的寬度沒變，ResizeObserver 不會通知）：全部已觀察的 MetaLine 再排入一次
    function watchFonts() {
        if (fontsWatching || typeof document === "undefined" || !document.fonts || document.fonts.status === "loaded") return;
        fontsWatching = true;
        document.fonts.ready.then(() => {
            fontsWatching = false;
            for (const el of observed) enqueue(el);
        });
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
        observed.add(el);
        const ro = getObserver();
        ro?.observe(el);
        enqueue(el);
        watchFonts();
        return () => {
            pending.delete(el);
            observed.delete(el);
            ro?.unobserve(el);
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
