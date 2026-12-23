<script lang="ts">
    import { Icon } from "@toolbox/shared/ui";
    import { scaleMs } from "@toolbox/shared/ui/motion";
    import { ic } from "@toolbox/shared/icons";
    import TimelineRow from "./TimelineRow.svelte";
    import TripCard from "./TripCard.svelte";
    import type { Block, Row } from "../../design/timeline";

    // 行程表的一張卡片：上方的交通列 + 同一地點的幾列（共用元件 TimelineRow；沒有框線，每列一段填色，中間留 2px）
    // 同一個行程的列放成一組（例如排隊和行程本身、彈性時間和前一個行程）：畫面上分開方便看，但滑過、按下、編輯和刪除都是一整組
    //   電腦：滑過一組時整組疊淡色，右邊出現編輯和刪除
    //   手機：一組可以用手指往左滑（共用元件 SwipeRow），右邊露出編輯（灰）和刪除（紅）；飯店只有編輯；往左滑到底是刪除，再呼叫 ondelete
    // 變種：slot 放的位置（拖移時；上面一段虛線是新的交通、TripCard placeholder，下一張沒有交通時下面也一段虛線）；
    //   pending 交通的時間先藏起來（放的位置下面那一張，交通要放下去才知道多久）；hidden 藏起來（被拖的那一張，還留在頁面上）
    let {
        block = null,
        slot = null,
        pending = false,
        hidden = false,
        phone = false,
        readonly = false,
        onTravel,
        oncopy,
        onedit,
        ondelete,
        onTravelHint,
    }: {
        block?: Block | null;
        slot?: { height: number; mode: "sort" | "add"; label: string; topLine: boolean; bottomLine: boolean } | null;
        pending?: boolean;
        hidden?: boolean;
        phone?: boolean;
        readonly?: boolean;
        onTravel?: (id: string) => void;
        oncopy?: (id: string) => void;
        onedit?: (id: string) => void;
        ondelete?: (id: string) => void;
        // 交通旁邊的提示（手動調整過的交通沒有跟著重新計算）：recalc 重新計算、不然是保留
        onTravelHint?: (key: string, recalc: boolean) => void;
    } = $props();

    const travel = $derived(block?.travel ?? null);
    // 「!」點開後的重新計算、保留
    let keptOpen = $state(false);
    const legs = $derived(travel?.legs ?? []);
    const multi = $derived(legs.length > 1);
    const canOpenTravel = $derived(!pending && !travel?.loading && !!onTravel && !!(travel?.text || travel?.icon));
    let reveal = $state(false);
    let prevLoading = false;
    $effect(() => {
        const cur = !!travel?.loading;
        if (prevLoading && !cur) {
            reveal = true;
            const id = setTimeout(() => (reveal = false), scaleMs(300));
            prevLoading = cur;
            return () => clearTimeout(id);
        }
        prevLoading = cur;
    });

    function openTravelDetail() {
        if (canOpenTravel && block?.ids[0]) onTravel?.(block.ids[0]);
    }

    // 連續、同一個 id 的列放成一組；有編輯和刪除的是主列（飯店只能編輯）
    const groups = $derived.by(() => {
        const out: { id: string; rows: Row[] }[] = [];
        for (const r of block?.rows ?? []) {
            const last = out[out.length - 1];
            if (last && last.id === r.id) last.rows.push(r);
            else out.push({ id: r.id, rows: [r] });
        }
        return out.map((g) => {
            const main = g.rows.find((r) => r.actions);
            return { ...g, key: (block?.place ?? "") + ":" + g.id, main, actions: !!main, canDelete: !!main && !main.editOnly, anchor: main?.kind === "anchor" };
        });
    });

    // 手機往左滑：每一組用共用元件 SwipeRow（ui/phone/SwipeRow.svelte）；往右滑沒有動作時，整張卡片一起移動（橡皮筋）
    let rowsEl: HTMLDivElement | undefined = $state();
    const showAct = (g: { rows: Row[] }) => !block?.selId || g.rows.some((x) => x.id === block?.selId);
    // 可以拖的：有編輯和刪除的行程（飯店不能拖；班機可以，時間固定）
    const canDrag = (g: { rows: Row[]; actions: boolean; main?: Row; anchor: boolean }) => !!(g.actions && g.main && (!g.anchor || g.main.fixed));
    function paintBand(x: number) {
        if (rowsEl) rowsEl.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
    }
</script>

{#if slot}
    <!-- 放的位置（拖移時）：上面一段虛線（新的交通，還不知道多久），TripCard 的放的位置變種，下一張沒有交通時下面也一段虛線 -->
    <div class="block slotblock" class:phone>
        {#if slot.topLine}<div class="travelrow"><div class="travel"></div></div>{/if}
        <div class="slotcard" style:height="{slot.height}px"><TripCard key="timeline-slot" placeholder slotMode={slot.mode} slotLabel={slot.label} /></div>
        {#if slot.bottomLine}<div class="travelrow"><div class="travel"></div></div>{/if}
    </div>
{:else if block}
<div class="block" class:phone class:sel={!!block.selId} class:hidden class:pending style:opacity={block.op}>
    {#if travel}
        <!-- 交通：精簡是交通工具的圖示加總時間；點一下顯示交通詳細資訊，從詳細資訊內再進入編輯 -->
        <div class="travelrow" data-blank={canOpenTravel ? undefined : ""}>
            {#if canOpenTravel}
                <button
                    class="travel can"
                    class:selected={!!block.travelSel}
                    class:reveal={reveal && !travel.loading}
                    class:pinned={travel.pinned}
                    style:opacity={block.travelOp}
                    title="查看交通詳細資訊"
                    onclick={openTravelDetail}
                >
                    {@render travelBody()}
                </button>
            {:else}
                <div class="travel" class:loading={!!travel.loading} class:reveal={reveal && !travel.loading} class:pinned={travel.pinned} style:opacity={block.travelOp}>{@render travelBody()}</div>
            {/if}
            {#if travel.kept && !readonly}
                <!-- 手動調整過的交通：行程改變後沒有重新計算。平常只有一個「!」（滑過看說明），點了才出現重新計算、保留 -->
                <span class="kept">
                    <button class="bang" class:on={keptOpen} title="手動設定的交通，前一個地點換了，沒有重新計算" aria-label="手動設定的交通，沒有重新計算" aria-expanded={keptOpen} onclick={() => (keptOpen = !keptOpen)}>
                        <Icon d={ic.warn} size={16} />
                    </button>
                    {#if keptOpen}
                        <button class="kb" onclick={() => ((keptOpen = false), onTravelHint?.(travel.kept, true))}>重新計算</button>
                        <button class="kb" onclick={() => ((keptOpen = false), onTravelHint?.(travel.kept, false))}>保留</button>
                    {/if}
                </span>
            {/if}
        </div>
    {/if}

    <div class="rows" bind:this={rowsEl}>
        {#each groups as g (g.key)}
            <div class="group">
                <!-- 每一組是一張行程卡（共用元件 TripCard，和景點池一樣）：拖動、編輯和刪除、手機往左滑、按下的淡色都在 TripCard 裡；
                     可以拖的標上 drag id（飯店不能拖；班機可以拖，時間固定）；打開行程資訊時，只有選中的那一組有編輯和刪除（其他的是半啟用） -->
                <TripCard
                    key={g.key}
                    {phone}
                    what="行程"
                    actions={!readonly && g.actions}
                    showActions={showAct(g)}
                    canDelete={g.canDelete}
                    dragId={!readonly && canDrag(g) ? g.main?.id : undefined}
                    gap={2}
                    collapse={!ondelete}
                    onband={paintBand}
                    oncopy={!readonly && g.canDelete && oncopy ? () => g.main && oncopy(g.main.id) : undefined}
                    onedit={!readonly && g.actions && onedit ? () => g.main && onedit(g.main.id) : undefined}
                    ondelete={() => !readonly && g.main && ondelete?.(g.main.id)}
                >
                    {#snippet children(act)}
                        {#each g.rows as r (r.id + r.kind + r.name)}
                            <!-- 電腦：編輯和刪除放在主行程那一列（有附屬行程時也一樣），滑過這一組才出現 -->
                            {#if !phone && !readonly && r === g.main && g.actions && showAct(g)}
                                <TimelineRow row={r} {phone}>
                                    {#snippet actions()}{@render act()}{/snippet}
                                </TimelineRow>
                            {:else}
                                <TimelineRow row={r} {phone} />
                            {/if}
                        {/each}
                    {/snippet}
                </TripCard>
            </div>
        {/each}
    </div>
</div>
{/if}

{#snippet travelBody()}
    {#if travel?.loading}
        <span class="compact loading" role="status" aria-live="polite"><span class="spin" aria-hidden="true"></span><span class="t total">計算中</span></span>
    {:else if travel?.text || travel?.icon}
        <span class="compact">
            {#if multi}
                {#each legs as lg, i (i)}{#if i}<span class="t sep" aria-hidden="true">›</span>{/if}<Icon d={lg.icon} size={12} />{/each}
            {:else}
                <Icon d={travel?.icon ?? ""} size={12} />
            {/if}
            <span class="t total">{travel?.text}</span>
        </span>
    {/if}
{/snippet}

<style>
    .block {
        display: flex;
        flex-direction: column;
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }

    /* 交通列 */
    .travel {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: var(--space-1);
        /* 編輯按鈕沒有外框，所以維持原本的高度 */
        min-height: var(--control-xs);
        box-sizing: border-box;
        margin: 0 0 0 28px;
        padding: 0 0 0 var(--space-4);
        border: 0;
        border-left: 2px dotted var(--sep);
        background: transparent;
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink2);
        text-align: left;
    }
    /* 手動調整過的交通：固定，和固定時間一樣是藍色 */
    .travel.pinned {
        color: var(--accent-text);
        font-weight: var(--bold);
    }
    /* 放的位置（拖移時）：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotcard {
        display: grid;
    }
    /* 被拖的那一張：藏起來（還留在頁面上） */
    .block.hidden {
        display: none;
    }
    /* 放的位置下面那一張：交通的時間先藏起來，只留虛線（放下去才知道多久） */
    .pending .travel > *,
    .pending .kept {
        visibility: hidden;
    }
    /* 交通旁邊的提示：手動調整過的交通沒有跟著重新計算。只有一個紅色的「!」；點開後旁邊出現重新計算、保留 */
    .kept {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        margin-left: var(--space-2);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        white-space: nowrap;
    }
    .bang {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: var(--radius-full);
        background: transparent;
        color: var(--warn);
        cursor: pointer;
        animation: kept-in calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .bang:hover {
            background: var(--ghost-hover);
        }
    }
    .bang:active,
    .bang.on {
        background: var(--ghost-press);
        color: color-mix(in srgb, var(--warn), var(--ink) 45%);
    }
    .kb {
        padding: var(--space-1) var(--space-2);
        border: 0;
        border-radius: var(--radius-full);
        background: var(--sub);
        color: var(--ink);
        font: inherit;
        font-weight: var(--bold);
        cursor: pointer;
        animation: kept-in calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .kb:hover {
            background: var(--sub-hover);
        }
    }
    .kb:active {
        background: var(--sub-press);
    }
    @keyframes kept-in {
        from {
            opacity: 0;
            transform: translate3d(-4px, 0, 0) scale(0.9);
        }
    }
    .travel.can {
        cursor: pointer;
    }
    .compact {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        white-space: nowrap;
    }
    .travel.selected .total {
        text-decoration: underline;
        text-underline-offset: 4px;
    }
    .sep {
        opacity: 0.6;
    }
    .total {
        margin-left: 1px;
    }
    /* 向地圖服務查詢中：中性灰旋轉圈搭配「計算中」；結果寫入後平滑浮現 */
    .compact.loading {
        gap: var(--space-1);
        color: var(--ink2);
    }
    .spin {
        width: 12px;
        height: 12px;
        box-sizing: border-box;
        border-radius: 50%;
        border: 1.5px solid color-mix(in srgb, var(--ink2) 28%, transparent);
        border-top-color: var(--ink2);
        animation: travel-spin 0.8s linear infinite;
        flex: none;
    }
    .loading .total {
        margin-left: 0;
        animation: travel-pulse 1.2s ease-in-out infinite;
    }
    .travel.reveal .compact {
        transform-origin: left center;
        animation: travel-reveal calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @keyframes travel-spin {
        to {
            transform: rotate(360deg);
        }
    }
    @keyframes travel-pulse {
        0%,
        100% {
            opacity: 0.6;
        }
        50% {
            opacity: 1;
        }
    }
    @keyframes travel-reveal {
        from {
            opacity: 0;
            transform: scale(0.92);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .bang,
        .kb,
        .spin,
        .loading .total,
        .travel.reveal .compact {
            animation: none;
        }
    }

    /* 交通列：可點擊的交通在滑過時加底線、按下變淡；點一下開啟交通詳細資訊 */
    /* 交通列在卡片上面一層：卡片滑過時往上浮 4px，浮上來的那一條不算卡片，交通（時間）還是點得到 */
    .travelrow {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: center;
    }
    @media (hover: hover) {
        .travel.can:hover .total {
            text-decoration: underline;
            text-underline-offset: 4px;
        }
    }
    .travel.can:active {
        opacity: 0.6 !important;
    }

    /* 卡片裡的列 */
    /* 行程卡可以拖動，所以有陰影 */
    .rows {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        border-radius: var(--radius-m);
        overflow: hidden;
        isolation: isolate;
        box-shadow: var(--card-shadow);
        transition:
            box-shadow calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 電腦：卡片可以拖動，滑鼠移上去時陰影變大（像被拿起來）；可以拖的（有 drag id）再往上浮 2px。拖動中不浮（html[data-dragging]） */
    :global(html[data-dragging]) .rows {
        transition: none;
    }
    @media (hover: hover) {
        /* 滑過停一下才浮起來（0.08 秒），滑鼠只是經過時卡片不會跳；離開時馬上落下 */
        :global(html:not([data-dragging])) .block:not(.phone) .rows:has(:global([data-drag-id]):hover) {
            transform: translate3d(0, -4px, 0);
            box-shadow: var(--card-float);
            transition:
                box-shadow calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out) 0.08s,
                transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out) 0.08s;
        }
        /* 可以點的提示在 TripCard（和按鈕一樣的淡色）；這裡只有可以拖的往上浮 */
    }
    /* 選了行程時，其他卡片和交通淡出、淡入 */
    .block,
    .travel {
        transition: opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 電腦：打開行程資訊時（其他行程變淡），滑鼠移到別的行程或交通上，那個元素變亮；拖移中不變亮 */
    @media (hover: hover) {
        :global(html:not([data-dragging])) .block.sel:not(.phone):has(.group:hover),
        :global(html:not([data-dragging])) .block.sel:not(.phone):has(.travel.can:hover) {
            opacity: 1 !important;
        }
        :global(html:not([data-dragging])) .block.sel:not(.phone) .group:hover :global(.row) {
            opacity: 1 !important;
        }
        :global(html:not([data-dragging])) .block.sel:not(.phone):has(.group:hover) .travel {
            opacity: 0.45 !important;
        }
        :global(html:not([data-dragging])) .block.sel:not(.phone):has(.travel.can:hover) .travel.can {
            opacity: 1 !important;
        }
    }
    .group {
        position: relative;
        overflow: hidden;
        display: flex;
        flex-direction: column;
    }
</style>
