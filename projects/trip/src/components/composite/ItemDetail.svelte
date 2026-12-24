<script lang="ts">
    import { Button, Icon, IconButton, MetaLine, RowActions, Tag } from "@toolbox/shared/ui";
    import TripCard from "./TripCard.svelte";
    import { ic } from "@toolbox/shared/icons";
    import { clockText } from "../../design/clock.svelte";
    import { detailRows, type Row, type Sel } from "../../design/timeline";

    // 行程詳情（和畫布一樣）：標題 → 子行程（包括美食，有類別標籤）、備案 → 資訊 → 注意事項
    //   子行程、備案：用行程卡的模板（共用元件 TripCard，和行程表、景點池一樣）；電腦滑過時右邊出現編輯和刪除，手機往左滑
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

    {#if sel.places}
        <section>
            <div class="sechead">
                <h3>子行程</h3>
                {#if onpart}<Button variant="primary" size={phone ? "md" : "sm"} label="＋ 新增" onclick={() => onpart("sub", null)} />{/if}
            </div>
            {#if sel.subs.length}
                <!-- 子行程：一張一張的行程卡（有時間的是行程表那種，沒有時間的也留著時間欄） -->
                <div class="cards">
                    {#each rows.subs as r, i (r.id + r.name)}{@render part("sub", "子行程", r, sel.subs[i].at)}{/each}
                </div>
            {:else}
                <div class="drop">{!onedit ? "沒有子行程" : phone ? "從景點池加入子行程或美食" : "從景點池拖地點或美食到這裡"}</div>
            {/if}
        </section>

        <section>
            <div class="sechead">
                <h3>備案</h3>
                {#if onpart}<Button variant="primary" size={phone ? "md" : "sm"} label="＋ 新增" onclick={() => onpart("backup", null)} />{/if}
            </div>
            {#if sel.backups.length}
                <!-- 備案：沒有時間的行程卡（景點池那種） -->
                <div class="cards">
                    {#each rows.backups as r, i (r.id + r.name)}{@render part("backup", "備案", r, i)}{/each}
                </div>
            {:else}
                <div class="drop">{!onedit ? "沒有備案" : phone ? "從景點池加入備案" : "從景點池拖備案到這裡"}</div>
            {/if}
        </section>
    {/if}

    {#if sel.info.length}
        <section class="sec">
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
        </section>
    {/if}

    {#if sel.notes.length}
        <section class="sec">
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
        </section>
    {/if}
</div>

<!-- 子行程、備案的行程卡：和編輯表單裡的一樣，點卡片或編輯都打開它的表單 -->
{#snippet part(kind: "sub" | "backup", what: string, r: Row, i: number)}
    <TripCard
        key={kind + ":" + sel.name + ":" + r.id}
        {phone}
        {what}
        shell
        clickEdit={!!onpart}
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
