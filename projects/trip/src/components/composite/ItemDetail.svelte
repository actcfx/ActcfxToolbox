<script lang="ts">
    import type { Snippet } from "svelte";
    import { Button, Icon, IconButton, MetaLine, RowActions, Tag } from "@toolbox/shared/ui";
    import TripCard from "./TripCard.svelte";
    import { ic } from "@toolbox/shared/icons";
    import { clockText } from "../../design/clock.svelte";
    import { detailRows, type Row, type Sel } from "../../design/timeline";
    import { reveal, shift } from "../../design/ui/motion";
    import { dropList, type Slot } from "../../design/ui/reorder";

    // 行程詳情（和畫布一樣）：標題 → 子行程（包括美食，有類別標籤）、備案 → 資訊 → 注意事項
    //   子行程、備案：用行程卡的模板（共用元件 TripCard，和行程表、景點池一樣）；電腦滑過時右邊出現編輯和刪除，手機往左滑
    //   電腦：景點池的卡片可以拖進子行程、備案（data-part），放的位置在最後面（新加的沒有時間，本來就排在最後）
    //   資訊、注意事項：滑鼠在這個區塊裡，標題旁才出現「＋」；滑到某一列時那一列出現編輯和刪除
    //   標題旁：電腦是關閉（浮窗）；手機的底部面板往下拉或點暗處就關閉，所以沒有關閉，改放編輯行程和刪除
    let {
        sel,
        closable = true,
        phone = false,
        canDelete = true,
        onclose,
        onedit,
        ondelete,
        onpart,
        onpartdelete,
    }: {
        sel: Sel;
        closable?: boolean;
        phone?: boolean;
        canDelete?: boolean;
        onclose?: () => void;
        onedit?: () => void;
        ondelete?: () => void;
        // 子行程、備案：打開表單（index 是第幾個，null 是新增）、刪除
        onpart?: (kind: "sub" | "backup", index: number | null) => void;
        onpartdelete?: (kind: "sub" | "backup", index: number) => void;
    } = $props();

    // 每一列右邊的編輯和刪除只有電腦在非唯讀時顯示；手機之後用往左滑
    const rowActions = $derived(!phone && !!onedit);
    const rows = $derived(detailRows(sel));
    const droppable = $derived(!phone && !!onpart);
    // 拖移時的放的位置（ui/reorder.ts 告訴這裡）：在哪一個區塊、多高、提示
    let slot = $state.raw<{ kind: "sub" | "backup"; s: NonNullable<Slot> } | null>(null);
    const setSlot = (kind: "sub" | "backup") => (s: Slot) => {
        if (s) slot = { kind, s };
        else if (slot?.kind === kind) slot = null;
    };
    type Part = { kind: "sub" | "backup"; what: string; rows: Row[]; at: number[]; empty: string; slot?: NonNullable<Slot> };
    const slotOf = (kind: "sub" | "backup") => (slot?.kind === kind ? slot.s : undefined);
    const parts = $derived<Part[]>([
        // 有時間的子行程排在前面，at 是它在行程資料裡的第幾個
        { kind: "sub", what: "子行程", rows: rows.subs, at: sel.subs.map((x) => x.at), empty: phone ? "從景點池加入子行程或美食" : "從景點池拖地點或美食到這裡", slot: slotOf("sub") },
        { kind: "backup", what: "備案", rows: rows.backups, at: sel.backups.map((_, i) => i), empty: phone ? "從景點池加入備案" : "從景點池拖備案到這裡", slot: slotOf("backup") },
    ]);
    // 每一個區塊是列表的一項：出現放的位置或卡片增減時，下面的區塊滑開。key 包括名稱，換成別的行程時直接換掉
    const sections = $derived<{ key: string; part?: Part; body?: Snippet }[]>([
        ...(sel.places ? parts.map((part) => ({ key: part.kind, part })) : []),
        ...(sel.info.length ? [{ key: "info", body: infoList }] : []),
        ...(sel.notes.length ? [{ key: "notes", body: noteList }] : []),
    ]);
</script>

<div class="detail" class:phone class:closable class:editable={!!onedit}>
    <!-- 關閉（×）：往下捲動時固定在右上角（sticky），不會跟著捲走 -->
    {#if closable || (!phone && onedit)}
        <div class="closebar">
            {#if !phone && onedit}<IconButton icon={ic.edit} label="編輯行程" size="sm" filled onclick={onedit} />{/if}
            {#if closable}<IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled onclick={onclose} />{/if}
        </div>
    {/if}
    <div class="head">
        <div class="title">
            {#if sel.tags.length}<MetaLine tags={sel.tags} gap={4} />{/if}
            <h2>{sel.name}</h2>
            {#if sel.start}<span class="range"><span class:fixed={sel.fixed} class:old={!!sel.delayed}>{clockText(sel.start)}</span>{#if sel.delayed}<span class="late">{clockText(sel.delayed)}</span>{/if}{sel.end ? "–" + clockText(sel.end) : ""}</span>{/if}
        </div>
        <div class="tools">
            {#if phone}
                <!-- 手機：手指要按得到，用 md（40px；觸碰範圍再往外多 6px，見 tokens.css） -->
                {#if onedit}<IconButton icon={ic.edit} label="編輯行程" size="md" filled onclick={onedit} />{/if}
                {#if canDelete && ondelete}<IconButton icon={ic.trash} label="刪除行程" size="md" filled onclick={ondelete} />{/if}
            {/if}
        </div>
    </div>

    {#each sections as s (sel.name + ":" + s.key)}
        <section class:sec={!s.part} data-part={droppable ? s.part?.kind : undefined} use:dropList={droppable && s.part ? setSlot(s.part.kind) : undefined} animate:shift>
            {#if s.part}{@render partList(s.part)}{:else}{@render s.body?.()}{/if}
        </section>
    {/each}
</div>

<!-- 子行程（有時間的是行程表那種，沒有時間的也留著時間欄）、備案（沒有時間，景點池那種）：一張一張的行程卡，放的位置也是列表裡的一項 -->
{#snippet partList(p: Part)}
    <div class="sechead">
        <h3>{p.what}</h3>
        {#if onpart}<Button variant="primary" size={phone ? "md" : "sm"} label="＋ 新增" onclick={() => onpart(p.kind, null)} />{/if}
    </div>
    {#if p.rows.length || p.slot}
        <div class="cards">
            {#each p.rows as r, i (r.id + r.name)}{@render part(p.kind, p.what, r, p.at[i])}{/each}
            {#if p.slot}<div class="slotwrap" style:height="{p.slot.height}px" use:reveal><TripCard key="part-slot" placeholder slotMode={p.slot.mode} slotLabel={p.slot.label} /></div>{/if}
        </div>
    {:else}
        <div class="drop">{onedit ? p.empty : "沒有" + p.what}</div>
    {/if}
{/snippet}

{#snippet infoList()}
    <div class="sechead">
        <h3>資訊</h3>
        {#if rowActions}<span class="add"><RowActions what="資訊" add /></span>{/if}
    </div>
    <div class="list">
        {#each sel.info as f, i (i + ":" + f.k)}
            <div class="irow">
                <span class="ico"><Icon d={f.icon} size={16} label={f.k} /></span><span>{f.v}</span>
                {#if rowActions}{@render actions("資訊")}{/if}
            </div>
        {/each}
    </div>
{/snippet}

{#snippet noteList()}
    <div class="sechead">
        <h3>注意事項</h3>
        {#if rowActions}<span class="add"><RowActions what="注意事項" add /></span>{/if}
    </div>
    <div class="list">
        {#each sel.notes as n, i (i + ":" + n.kind + ":" + n.text)}
            <!-- 標籤和文字置中：文字框切到字的大小，再用 align-items: center -->
            <div class="tip">
                <Tag label={n.kind} bg={n.bg} size="md" /><span class="tiptext">{n.text}</span>
                {#if rowActions}{@render actions("注意事項")}{/if}
            </div>
        {/each}
    </div>
{/snippet}

<!-- 子行程、備案的行程卡：和編輯表單裡的一樣，點卡片或編輯都打開它的表單 -->
{#snippet part(kind: "sub" | "backup", what: string, r: Row, i: number)}
    <TripCard
        key={kind + ":" + sel.name + ":" + r.id}
        {phone}
        {what}
        shell
        clickEdit={!!onpart}
        landId={droppable ? `part-${kind}-${i}` : undefined}
        actions={!!onpart}
        row={onpart ? { ...r, onPick: () => onpart(kind, i) } : r}
        onedit={() => onpart?.(kind, i)}
        ondelete={() => onpartdelete?.(kind, i)}
    />
{/snippet}

{#snippet actions(what: string)}
    <span class="act"><RowActions {what} /></span>
{/snippet}

<style>
    .detail {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
        --row-pad: var(--space-2) var(--space-3);
        --sub-pad: var(--space-4) var(--space-3);
        --note-shift: 1px;
        --tw: 44px;
    }
    .phone {
        --row-pad: var(--space-3) var(--space-3);
        --sub-pad: var(--space-4) var(--space-3);
        --note-shift: 1.5px;
        --tw: 44px;
    }
    /* × 那一列高度是 0（不佔空間，下面的 gap 也扣掉）；捲動時停在捲動區塊的內距下緣（和沒捲動時一樣的位置） */
    .closebar {
        position: sticky;
        top: 0;
        z-index: 3;
        height: 0;
        margin-bottom: calc(var(--space-4) * -1);
        display: flex;
        justify-content: flex-end;
        gap: var(--space-1);
    }
    /* 標題右邊留出 × 與編輯按鈕的位置 */
    .closable .title,
    .editable:not(.phone) .title {
        padding-right: calc(var(--control-s) + var(--space-3));
    }
    .closable.editable:not(.phone) .title {
        padding-right: calc(var(--control-s) * 2 + var(--space-1) + var(--space-3));
    }
    .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-3);
    }
    /* 標籤、名稱、時間之間看起來一樣遠：文字的框切到剛好是字的大小，再用同一個間距 */
    .title {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        min-width: 0;
    }
    h2 {
        margin: 0;
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    /* 上面沒有標籤時，補回切掉的空白，名稱才會和右邊的按鈕對齊 */
    h2:first-child {
        margin-top: calc((var(--line-h3) - 1cap) / 2);
    }
    .phone h2 {
        font-size: var(--text-h2);
        line-height: var(--line-h2);
    }
    .range {
        font-size: var(--text-s);
        line-height: var(--line-s);
        text-box: trim-both cap alphabetic;
    }
    .range .fixed {
        color: var(--accent-text);
        font-weight: var(--bold);
    }
    /* 班機延誤：和行程列一樣，原定的時間畫掉，後面是延誤後的時間 */
    .range .old {
        font-weight: var(--regular);
        color: var(--ink2);
        text-decoration: line-through;
    }
    .late {
        margin-left: var(--space-1);
        font-weight: var(--bold);
        color: var(--warn);
    }
    .tools {
        display: flex;
        gap: var(--space-1);
        flex: none;
    }
    section {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: var(--control-s);
    }
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .list {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        border-radius: var(--radius-m);
        overflow: hidden;
    }
    /* 子行程、備案：一張一張分開的行程卡（TripCard），中間留 8px */
    .cards {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    /* 放的位置：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotwrap {
        display: grid;
    }
    /* 拖移時捲到放的位置或新的卡片：和捲動區塊的邊留一點距離 */
    .cards > .slotwrap,
    .cards > :global(.card) {
        scroll-margin: var(--space-4);
    }
    /* 沒有子行程、備案時：灰色虛線框，提示可以拖進來 */
    .drop {
        display: flex;
        align-items: center;
        justify-content: center;
        height: var(--control-l);
        box-sizing: border-box;
        border-radius: var(--radius-m);
        border: 2px dashed var(--sep);
        font-size: var(--text-s);
        color: var(--ink2);
    }
    .irow {
        position: relative;
        display: grid;
        grid-template-columns: 16px minmax(0, 1fr);
        gap: var(--space-2);
        align-items: start;
        padding: var(--row-pad);
        background: var(--fill);
    }
    .ico {
        display: flex;
        margin-top: var(--space-1);
        color: var(--ink2);
    }
    .tip {
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: var(--sub-pad);
        background: var(--fill);
    }
    .tiptext {
        min-width: 0;
        text-box: trim-both cap alphabetic;
    }
    /* 資訊、注意事項：電腦滑過時右邊出現編輯和刪除（只亮圖示，不疊色） */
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
    .irow:has(:focus-visible) .act,
    .tip:has(:focus-visible) .act {
        opacity: 1;
    }
    @media (hover: hover) {
        .irow:hover .act,
        .tip:hover .act {
            opacity: 1;
        }
    }
    /* 資訊、注意事項：滑鼠在這個區塊裡，標題旁才出現「＋」（RowActions，只亮圖示）；
       按鈕 44px 比標題列（32px）高，上下各收 6px，標題列的高度不變；右邊和每一列的編輯、刪除對齊 */
    .add {
        display: flex;
        margin: calc(var(--space-1) * -1) 0;
        opacity: 0;
    }
    .sec:has(:focus-visible) .add {
        opacity: 1;
    }
    @media (hover: hover) {
        .sec:hover .add {
            opacity: 1;
        }
    }
</style>
