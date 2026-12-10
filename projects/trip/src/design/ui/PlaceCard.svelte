<script lang="ts">
    import RowActions from "./RowActions.svelte";
    import MetaLine from "./MetaLine.svelte";
    import type { Stat } from "../timeline";

    // 景點池的地點卡片：名稱、補充資訊（共用元件 MetaLine：標籤、停留、排隊）。整張卡片都可以拖動（有陰影），所以不另外放把手。
    // 名稱的文字框切到 cap 和基線之間，間距由 gap 和 padding 決定，不靠行高
    let { place, phone = false }: { place: { name: string; tags: { label: string; bg: string }[]; stats: Stat[] }; phone?: boolean } = $props();
</script>

<!-- 電腦：滑過時右邊出現編輯和刪除（和注意事項一樣只亮圖示，卡片不疊色）；按下時疊一層淡色 -->
<div class="card" class:phone tabindex="0" role="button">
    <div class="body">
        <span class="name">{place.name}</span>
        {#if place.tags.length || place.stats.length}<MetaLine tags={place.tags} items={place.stats} gap={8} />{/if}
    </div>
    {#if !phone}
        <span class="act"><RowActions what="地點" /></span>
    {/if}
</div>

<style>
    .card {
        position: relative;
        cursor: grab;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 14px 12px;
        border-radius: 12px;
        background: var(--fill);
        /* 景點卡可以拖動，所以有陰影 */
        box-shadow: var(--card-shadow);
        transition: box-shadow 0.25s var(--ease);
        color: var(--ink);
        font-size: 16px;
        line-height: 1.5;
    }
    .phone {
        padding: 15px 14px;
    }
    .body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .name {
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    /* 按下時疊一層淡色；按的是右邊的編輯和刪除（安全區）時不疊 */
    /* 電腦：可以拖動，滑鼠移上去時陰影變大（像被拿起來） */
    @media (hover: hover) {
        .card:not(.phone):hover {
            box-shadow: var(--card-lift);
        }
    }
    /* 按下的淡色：疊在整張卡片上的一層，用透明度做動畫；按的是編輯和刪除（安全區）時不疊 */
    .card::after {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: inherit;
        background: var(--veil-press);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.15s var(--ease);
    }
    .card:active:not(:has(:global(.ra:active)))::after {
        opacity: 1;
    }
    /* 安全區：卡片右邊整個高度都是編輯和刪除的範圍（RowActions 自己會擋掉點擊，不會點到卡片） */
    .act {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        display: flex;
        background: inherit;
        /* 安全區蓋到卡片右邊的兩個角，圓角要跟著卡片，不然會露出方角 */
        border-top-right-radius: inherit;
        border-bottom-right-radius: inherit;
        opacity: 0;
    }
    .card:has(:focus-visible) .act {
        opacity: 1;
    }
    @media (hover: hover) {
        .card:hover .act {
            opacity: 1;
        }
    }
</style>
