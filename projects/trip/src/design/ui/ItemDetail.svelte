<script lang="ts">
    import Button from "./Button.svelte";
    import Icon from "./Icon.svelte";
    import IconButton from "./IconButton.svelte";
    import MetaLine from "./MetaLine.svelte";
    import RowActions from "./RowActions.svelte";
    import Tag from "./Tag.svelte";
    import { ic } from "../icons";
    import type { Sel } from "../timeline";

    // 行程詳情（和畫布一樣）：標題 → 子行程（包括美食，有類別標籤）、備案 → 資訊 → 注意事項
    //   子行程、備案：每一列和卡片一樣，可以拖出來（有陰影），電腦滑過時右邊出現編輯和刪除
    //   資訊、注意事項：滑鼠在這個區塊裡，標題旁才出現「＋」；滑到某一列時那一列出現編輯和刪除
    //   標題旁：電腦是關閉（浮窗）；手機的底部面板往下拉或點暗處就關閉，所以沒有關閉，改放編輯行程和刪除
    let { sel, closable = true, phone = false, onclose }: { sel: Sel; closable?: boolean; phone?: boolean; onclose?: () => void } = $props();

    // 每一列右邊的編輯和刪除只有電腦（滑過時出現）；手機之後用往左滑
    const rowActions = $derived(!phone);
</script>

<div class="detail" class:phone>
    <div class="head">
        <div class="title">
            {#if sel.tags.length}<MetaLine tags={sel.tags} gap={4} />{/if}
            <h2>{sel.name}</h2>
            {#if sel.start}<span class="range"><span class:fixed={sel.fixed}>{sel.start}</span>{sel.end ? "–" + sel.end : ""}</span>{/if}
        </div>
        <div class="tools">
            {#if phone}
                <!-- 手機：手指要按得到，用 md（40px；觸碰範圍再往外多 6px，見 tokens.css） -->
                <IconButton icon={ic.edit} label="編輯行程" size="md" filled />
                <IconButton icon={ic.trash} label="刪除行程" size="md" filled />
            {/if}
            {#if closable}<IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled onclick={onclose} />{/if}
        </div>
    </div>

    {#if sel.places}
        <section>
            <div class="sechead">
                <h3>子行程</h3>
                <Button variant="primary" size={phone ? "md" : "sm"} label="＋ 新增" />
            </div>
            {#if sel.subs.length}
                <!-- 子行程是一張一張的卡片，電腦可以拖出來（拖到行程表或備案），所以有陰影 -->
                <div class="cards">
                    {#each sel.subs as sb (sb.time + sb.name)}
                        <div class="sub row card" class:a={!!(sb.note || sb.tags.length || sb.meet || sb.via)} tabindex="0" role="button">
                            <span class="subtime" class:booked={sb.booked}>{sb.time}</span>
                            <span class="subname">{sb.name}</span>
                            {#if sb.note || sb.tags.length}<span class="subline"><MetaLine tags={sb.tags} items={sb.note ? [{ text: sb.note }] : []} gap={8} /></span>{/if}
                            {#if sb.meet}<span class="subline more">集合地點　<span class="v">{sb.meet}</span></span>{/if}
                            {#if sb.via}<span class="subline more">預約方式　<a href="#top" class="v link">{sb.via}</a></span>{/if}
                            {#if rowActions}{@render actions("子行程")}{/if}
                        </div>
                    {/each}
                </div>
            {:else}
                <div class="drop">{phone ? "從景點池加入子行程或美食" : "從景點池拖地點或美食到這裡"}</div>
            {/if}
        </section>

        <section>
            <div class="sechead">
                <h3>備案</h3>
                <Button variant="primary" size={phone ? "md" : "sm"} label="＋ 新增" />
            </div>
            {#if sel.backups.length}
                <div class="cards">
                    {#each sel.backups as bk (bk.name)}
                        <div class="backup row card" class:a={!!bk.note} tabindex="0" role="button">
                            <span class="bkname">{bk.name}</span>
                            {#if bk.note}<span class="bknote">{bk.note}</span>{/if}
                            {#if rowActions}{@render actions("備案")}{/if}
                        </div>
                    {/each}
                </div>
            {:else}
                <div class="drop">{phone ? "從景點池加入備案" : "從景點池拖備案到這裡"}</div>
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
                {#each sel.info as f (f.k)}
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
                {#each sel.notes as n (n.text)}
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

{#snippet actions(what: string)}
    <span class="act"><RowActions {what} /></span>
{/snippet}

<style>
    .detail {
        display: flex;
        flex-direction: column;
        gap: 16px;
        color: var(--ink);
        font-size: 16px;
        line-height: 1.5;
        --row-pad: 9px 12px;
        --sub-pad: 15px 12px;
        --note-shift: 1px;
        --tw: 44px;
    }
    .phone {
        --row-pad: 11px 14px;
        --sub-pad: 17px 14px;
        --note-shift: 1.5px;
        --tw: 46px;
    }
    .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
    }
    .title {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
    }
    h2 {
        margin: 0;
        font-size: 22px;
        line-height: 1.3;
        font-weight: var(--bold);
    }
    .phone h2 {
        font-size: 26px;
    }
    .range .fixed {
        color: var(--accent-text);
        font-weight: var(--bold);
    }
    .tools {
        display: flex;
        gap: 6px;
        flex: none;
    }
    section {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 32px;
        padding: 0 2px;
    }
    h3 {
        margin: 0;
        font-size: 14px;
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .list {
        display: flex;
        flex-direction: column;
        gap: 2px;
        border-radius: 12px;
        overflow: hidden;
    }
    /* 子行程、備案：一張一張分開的卡片（和行程卡、景點卡一樣），有陰影 */
    .cards {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .card {
        border-radius: 12px;
        box-shadow: var(--card-shadow);
        transition: box-shadow 0.25s var(--ease);
    }
    /* 電腦：子行程、備案可以拖出來，滑鼠移上去時陰影變大 */
    @media (hover: hover) {
        .detail:not(.phone) .card:hover {
            box-shadow: var(--card-lift);
        }
    }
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
    .row {
        position: relative;
        cursor: grab;
    }
    /* 手機不能拖動，所以不顯示可以拖、可以點的提示 */
    .phone .row {
        cursor: default;
    }
    /* 子行程：文字框切到字的大小，再用 align-self 對齊；有小字時時間和名稱靠上 */
    .sub {
        display: grid;
        grid-template-columns: var(--tw) minmax(0, 1fr);
        column-gap: 12px;
        row-gap: 0;
        line-height: 24px;
        padding: var(--sub-pad);
        background: var(--fill);
    }
    .sub.a {
        row-gap: 15px;
    }
    .subtime,
    .subname {
        grid-row: 1;
        align-self: center;
        text-box: trim-both cap alphabetic;
    }
    .a .subtime,
    .a .subname {
        align-self: start;
    }
    .subtime {
        justify-self: end;
        font-size: 14px;
        line-height: 21px;
        color: var(--ink2);
    }
    .subtime.booked {
        color: var(--accent-text);
        font-weight: var(--bold);
    }
    .subname {
        font-weight: var(--bold);
    }
    .subline {
        grid-column: 2;
        margin-left: var(--note-shift);
    }
    .more {
        font-size: 14px;
        line-height: 21px;
        color: var(--ink2);
        text-box: trim-both cap alphabetic;
    }
    .more .v {
        color: var(--ink);
    }
    .more .link {
        color: var(--accent-text);
    }
    .backup {
        display: flex;
        flex-direction: column;
        gap: 0;
        padding: var(--sub-pad);
        background: var(--fill);
    }
    .backup.a {
        gap: 15px;
    }
    .bkname {
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    .bknote {
        margin-left: var(--note-shift);
        font-size: 14px;
        line-height: 21px;
        color: var(--ink2);
        text-box: trim-both cap alphabetic;
    }
    /* 沒有子行程、備案時：灰色虛線框，提示可以拖進來 */
    .drop {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 44px;
        box-sizing: border-box;
        border-radius: 12px;
        border: 2px dashed var(--sep);
        font-size: 14px;
        color: var(--ink2);
    }
    .irow {
        position: relative;
        display: grid;
        grid-template-columns: 18px minmax(0, 1fr);
        gap: 10px;
        align-items: start;
        padding: var(--row-pad);
        background: var(--fill);
    }
    .ico {
        display: flex;
        margin-top: 3px;
        color: var(--ink2);
    }
    .tip {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: var(--sub-pad);
        background: var(--fill);
    }
    .tiptext {
        min-width: 0;
        text-box: trim-both cap alphabetic;
    }
    /* 電腦：滑過時右邊出現編輯和刪除（和注意事項一樣只亮圖示，不疊色）；按下時疊一層淡色（手機沒有） */
    .detail:not(.phone) .row:active:not(:has(:global(.ra:active)))::after {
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
    .row:has(:focus-visible) .act,
    .irow:has(:focus-visible) .act,
    .tip:has(:focus-visible) .act {
        opacity: 1;
    }
    @media (hover: hover) {
        .row:hover .act,
        .irow:hover .act,
        .tip:hover .act {
            opacity: 1;
        }
    }
    /* 資訊、注意事項：滑鼠在這個區塊裡，標題旁才出現「＋」（RowActions，只亮圖示）；
       按鈕 44px 比標題列（32px）高，上下各收 6px，標題列的高度不變；右邊和每一列的編輯、刪除對齊 */
    .add {
        display: flex;
        margin: -6px 2px -6px 0;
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
