<script lang="ts">
    import { hot } from "./hover.svelte";
    import Icon from "./Icon.svelte";
    import MetaLine from "./MetaLine.svelte";
    import type { Snippet } from "svelte";
    import type { Row } from "../timeline";

    // 行程卡片裡的一列（共用元件）：一般、固定時間、排隊、飯店／機場、會晚到（+15）、晚到、來不及都是這一個元件，只換資料。
    // 每段文字的框都切到 cap 和基線之間（框 ≈ 字），再只用 align-self 對齊，不手動位移：
    //   a 有小字：開始時間和名稱靠上；結束時間和小字一樣大，都在第二行置中，所以底部對齊
    //   沒有小字、只有開始時間：時間和名稱置中
    //   c 有結束時間、沒有小字：兩個時間上下排，名稱跨兩列置中
    // 列高和兩行之間的距離由 padding 和 row-gap 決定，不靠行高
    // actions：右邊的編輯和刪除（由外層放進來，只放在一組的主行程那一列）
    let { row: r, phone = false, actions }: { row: Row; phone?: boolean; actions?: Snippet } = $props();

    // 小字那行：標籤（類別、必去／想去）＋小字
    const hasLine = $derived(r.meta.length > 0 || (r.tags?.length ?? 0) > 0);

    function warnText() {
        return r.delayed ? r.newTime : r.missed ? "來不及" : r.tight ? "勉強" : r.warn;
    }

    function warnTitle() {
        if (r.delayed) return "點一下換回原本的時間";
        if (r.missed) return `延後後會晚 ${r.missBy} 分鐘到，超過預定的保留時間，點一下換回原本的時間`;
        if (r.tight) return `延後後會晚 ${r.missBy} 分鐘到，還在預定的保留時間內，點一下換回原本的時間`;
        return "會晚到（分鐘），點一下看延後的時間";
    }

    function onWarn(e: Event) {
        e.stopPropagation();
        r.onWarn?.();
    }

    function onKey(e: KeyboardEvent) {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            r.onPick();
        }
    }
</script>

<div
    class="row {r.kind}"
    class:phone
    class:a={hasLine}
    class:c={!hasLine && !!r.end}
    class:fixed={r.fixed}
    class:delayed={r.delayed}
    style:opacity={r.op}
    role="button"
    tabindex="0"
    onclick={r.onPick}
    onkeydown={onKey}
>
    <!-- 彈性時間被吃光：名稱和時間都畫掉 -->
    <span class="time" class:strike={r.strike}>
        {#if r.icon && !r.time}
            <!-- 沒有時間：用看不見的「00:00」撐出時間的寬度，圖示放在正中間 -->
            <span class="slot"><span aria-hidden="true" class="ghost">00:00</span><span class="mid"><Icon d={r.icon} size={14} /></span></span>
        {/if}{r.time}
    </span>
    <!-- 還沒延後的「+N」：兩行的列放在開始和結束兩個時間的中間；來不及、勉強、延後的時間在開始時間旁邊 -->
    <span class="warncol w1" class:span2={!!r.warn && !r.delayed && !r.missed && !r.tight && (hasLine || !!r.end)}>
        {#if r.warn || r.delayed || r.missed || r.tight}
            <button class="warn" class:big={r.delayed} class:hot={!!r.lateKey && hot.late === r.lateKey} title={warnTitle()} onclick={onWarn} onmouseenter={() => (hot.late = r.lateKey ?? "")} onmouseleave={() => (hot.late = "")}>{warnText()}</button>
        {/if}
    </span>
    <span class="name" class:iconed={!!(r.icon && r.time)}>
        {#if r.icon && r.time}<span class="nicon" class:small={!!r.gap}><Icon d={r.icon} size={r.gap ? 16 : 19.5} /></span>{/if}<span class="ntext" class:strike={r.strike}>{r.name}</span>{#if r.nameAfter}<span class="after">{r.nameAfter}</span>{/if}
    </span>
    <span class="end">{r.end}</span>
    <span class="warncol w2">
        {#if r.delayed && r.newEnd}<button class="warn big" class:hot={!!r.lateKey && hot.late === r.lateKey} onclick={onWarn} onmouseenter={() => (hot.late = r.lateKey ?? "")} onmouseleave={() => (hot.late = "")}>{r.newEnd}</button>{/if}
    </span>
    <span class="meta">{#if hasLine}<MetaLine tags={r.tags ?? []} items={r.meta.map((text) => ({ text }))} gap={8} fit />{/if}</span>
    {#if actions}<span class="act">{@render actions()}</span>{/if}
</div>

<style>
    .row {
        position: relative;
        display: grid;
        grid-template-columns: 44px auto minmax(0, 1fr);
        column-gap: 0;
        row-gap: 0;
        padding: 16px 12px 16px 10px;
        background: var(--fill);
        color: var(--ink);
        font-size: 16px;
        line-height: 24px;
        cursor: pointer;
        transition: opacity 0.25s var(--ease);
        --meta-gap: 9px;
    }
    /* 按下時的淡色：疊在整列（包括右邊的編輯和刪除）上面的一層，用透明度做動畫（background-image 不能做動畫）；
       什麼時候出現由外層決定（例如 TimelineBlock 的 .group:active） */
    .row::after {
        content: "";
        position: absolute;
        inset: 0;
        background: var(--veil-press);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.15s var(--ease);
    }
    /* 電腦：卡片可以拖動，游標是手掌；手機用長按 */
    .row:not(.phone) {
        cursor: grab;
    }
    .phone {
        grid-template-columns: 46px auto minmax(0, 1fr);
        padding: 16px 12px;
        --meta-gap: 9.5px;
    }
    /* 只有兩行的列（a 有小字、c 有結束時間）才有行距；一行的列第二列是空的，不留空間 */
    .a,
    .c {
        row-gap: 15px;
    }
    .time,
    .end,
    .name,
    .ntext,
    .slot,
    .warn {
        text-box: trim-both cap alphabetic;
    }

    /* 第一列：開始時間、+15、名稱；第二列：結束時間、延後的結束時間、小字 */
    .time,
    .end,
    .warncol {
        font-size: 14px;
        line-height: 21px;
        white-space: nowrap;
    }
    .time,
    .end {
        justify-self: end;
        font-weight: var(--regular);
        color: var(--ink);
    }
    .time {
        grid-column: 1;
        grid-row: 1;
        align-self: center;
    }
    .w1 {
        grid-column: 2;
        grid-row: 1;
        align-self: center;
    }
    .name {
        grid-column: 3;
        grid-row: 1;
        align-self: center;
        min-width: 0;
        margin-left: 8px;
        font-weight: var(--bold);
    }
    /* 第二行：結束時間和小字一樣大，都在第二行置中，所以底部對齊（小字那行有標籤、比較高時也一樣） */
    .end {
        grid-column: 1;
        grid-row: 2;
        align-self: center;
    }
    .w2 {
        grid-column: 2;
        grid-row: 2;
        align-self: center;
    }
    .meta {
        grid-column: 3;
        grid-row: 2;
        align-self: center;
        min-width: 0;
        margin-left: var(--meta-gap);
    }
    .a .time,
    .a .w1,
    .a .name,
    .c .time,
    .c .w1 {
        align-self: start;
    }
    .w1.span2 {
        grid-row: 1 / span 2;
        align-self: center;
    }
    .c .name {
        grid-row: 1 / span 2;
    }
    .fixed .time,
    .fixed .end {
        color: var(--accent-text);
        font-weight: var(--bold);
    }

    /* 飯店、機場：淺藍底，圖示放在時間欄 */
    .anchor {
        background: var(--sec-soft);
    }
    .anchor .time {
        font-weight: var(--bold);
        color: var(--sec-text);
    }
    .slot {
        position: relative;
        display: block;
    }
    .ghost {
        visibility: hidden;
    }
    .mid {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    /* 排隊：灰字、一般粗細；沙漏不佔高度（高 0），用 align-items 和字的中心對齊 */
    .wait .time,
    .wait .name {
        color: var(--ink2);
        font-weight: var(--regular);
    }
    .name.iconed {
        display: flex;
        align-items: center;
    }
    .iconed .ntext {
        min-width: 0;
    }
    /* 飯店的床、班機的飛機：不往左貼，右邊留 6px（太近會黏在字上）；排隊的沙漏往左貼齊文字、右邊 2px；彈性時間的時鐘小一點 */
    .anchor .nicon {
        margin-left: 0 !important;
        margin-right: 6px !important;
        color: var(--sec-text);
    }
    .nicon.small {
        margin-left: 0 !important;
        margin-right: 4px !important;
    }
    /* 彈性時間被吃光：原本的時間畫掉，後面接「沒有了」（不畫掉） */
    .strike {
        text-decoration: line-through;
    }
    .after {
        margin-left: 6px;
        text-box: trim-both cap alphabetic;
    }
    .nicon {
        display: flex;
        align-items: center;
        height: 0;
        flex: none;
        margin-left: -0.28em;
        margin-right: 2px;
    }

    /* 晚到：+15、延後的時間、來不及 */
    .warn {
        display: block;
        margin: 0 0 0 4px;
        padding: 0;
        border: 0;
        background: transparent;
        font-size: 14px;
        line-height: inherit;
        font-weight: var(--bold);
        color: var(--warn);
        cursor: pointer;
    }
    .warn.big {
        margin-left: 5px;
    }
    /* 誤點的時間（+N、延後的時間、來不及、勉強）：滑過加底線、按下變淡；
       按一下會一起切換同一組的每一列，所以滑到其中一個時，同一組的都一起出現底線（.hot） */
    @media (hover: hover) {
        .warn:hover,
        .warn.hot {
            text-decoration: underline;
            text-underline-offset: 3px;
        }
    }
    .warn:active {
        opacity: 0.6;
    }
    /* 右邊的編輯和刪除：疊在這一列的右邊，底色和這一列一樣（蓋住下面的字）；什麼時候出現由外層決定 */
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
    }
    .delayed .time,
    .delayed .end {
        font-weight: var(--regular);
        color: var(--ink2);
        text-decoration: line-through;
    }
</style>
