<script lang="ts">
    import { hot } from "../../design/ui/hover.svelte";
    import { Icon, MetaLine } from "@toolbox/shared/ui";
    import type { Snippet } from "svelte";
    import type { Row } from "../../design/timeline";
    import { clockParts } from "../../design/clock.svelte";

    // 行程卡片裡的一列（共用元件）：一般、固定時間、排隊、飯店／機場、會晚到（+15）、晚到、來不及都是這一個元件，只換資料。
    // 每段文字的框都切到 cap 和基線之間（框 ≈ 字），再只用 align-self 對齊，不手動位移：
    //   a 有小字：開始時間和名稱靠上；結束時間和小字一樣大，都在第二行置中，所以底部對齊
    //   沒有小字、只有開始時間：時間和名稱置中
    //   c 有結束時間、沒有小字：兩個時間上下排，名稱跨兩列置中
    // 列高和兩行之間的距離由 padding 和 row-gap 決定，不靠行高
    // actions：右邊的編輯和刪除（由外層放進來，只放在一組的主行程那一列）
    // plain：只能看、不能點的列（手機行程資訊的子行程和備案），沒有底色；左右的留白不變，文字和卡片裡的對齊
    let { row: r, phone = false, plain = false, keepPrefix, actions }: { row: Row; phone?: boolean; plain?: boolean; keepPrefix?: string; actions?: Snippet } = $props();

    // 小字那行：標籤（類別、必去／想去）＋小字；下面多的幾行（lines）也算
    const hasMeta = $derived(r.meta.length > 0 || (r.tags?.length ?? 0) > 0);
    const hasLine = $derived(hasMeta || (r.lines?.length ?? 0) > 0);

    const statusText = $derived(r.missed ? "來不及" : r.tight ? "勉強" : "");
    const start = $derived(clockParts(r.time));
    const end = $derived(clockParts(r.end));
    const newStart = $derived(clockParts(r.newTime ?? ""));
    const newEnd = $derived(clockParts(r.newEnd ?? ""));
    const w1Text = $derived(r.delayed ? newStart.text : statusText || r.warn);
    const w2Text = $derived(r.delayed ? newEnd.text : "");

    function warnTitle() {
        if (r.delayed) return r.onWarn ? "點一下換回原本的時間" : "班機延誤後的時間";
        if (r.missed) return r.onWarn ? `延後後會晚 ${r.missBy} 分鐘到，超過預約的保留時間，點一下切換延後時間` : `會晚 ${r.missBy} 分鐘到，超過預約的保留時間`;
        if (r.tight) return r.onWarn ? `延後後會晚 ${r.missBy} 分鐘到，還在預約的保留時間內，點一下切換延後時間` : `會晚 ${r.missBy} 分鐘到，還在預約的保留時間內`;
        return r.onWarn ? "會晚到（分鐘），點一下看延後的時間" : "超過原本設定的結束時間（分鐘）";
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

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
    class="row {r.kind}"
    class:phone
    class:plain
    class:a={hasLine}
    class:c={!hasLine && !!r.end}
    class:notime={!r.time && !r.end && !r.icon && !r.keepTime && !r.timeLoading}
    class:tload={!!r.timeLoading}
    class:gaprow={!!r.gap}
    class:fixed={r.fixed}
    class:delayed={r.delayed}
    style:opacity={r.op}
    role={plain ? undefined : "button"}
    tabindex={plain ? undefined : 0}
    onclick={plain ? undefined : r.onPick}
    onkeydown={plain ? undefined : onKey}
>
    <!-- 彈性時間被吃光：名稱和時間都畫掉 -->
    <span class="time" class:strike={r.strike} data-keep={keepPrefix && r.time ? keepPrefix + ":time" : undefined} data-text={keepPrefix && r.time ? "" : undefined}>
        {#if r.icon && !r.time}
            <!-- 沒有時間：用看不見的「00:00」撐出時間的寬度，圖示放在正中間 -->
            <span class="slot"><span aria-hidden="true" class="ghost">00:00</span><span class="mid"><Icon d={r.icon} size={12} /></span></span>
        {:else if r.timeLoading && !r.time}
            <span class="tskel" aria-hidden="true"></span>
        {/if}{start.text}
    </span>
    {#snippet warnItem(text: string, big: boolean)}
        {#if r.onWarn}
            <button class="warn" class:big class:hot={!!r.lateKey && hot.late === r.lateKey} title={warnTitle()} onclick={onWarn} onmouseenter={() => (hot.late = r.lateKey ?? "")} onmouseleave={() => (hot.late = "")}>{text}</button>
        {:else}
            <span class="warn static" class:big title={warnTitle()}>{text}</span>
        {/if}
    {/snippet}
    <!-- 還沒延後的「+N」：同時有開始與結束時間時置中在兩行之間，否則與開始時間對齊；來不及、勉強放在開始時間旁，不顯示 +N；延後的時間分別放在上下兩行 -->
    <span class="warncol w1" class:span2={!!r.warn && !r.delayed && !statusText && !!r.time && !!r.end && !start.day && !end.day}>
        {#if !r.delayed && start.day}<span class="nextday">{start.day}</span>{/if}
        {#if w1Text}{@render warnItem(w1Text, !!r.delayed)}{/if}
        {#if r.delayed && newStart.day}<span class="nextday">{newStart.day}</span>{/if}
    </span>
    <span class="name" class:iconed={!!(r.icon && r.time)} data-keep={keepPrefix ? keepPrefix + ":name" : undefined} data-text={keepPrefix ? "" : undefined}>
        {#if r.icon && r.time}<span class="nicon" class:small={!!r.gap}><Icon d={r.icon} size={r.gap ? 16 : 20} /></span>{/if}<span class="ntext" class:strike={r.strike}>{r.name}</span>{#if r.nameAfter}<span class="after">{r.nameAfter}</span>{/if}
    </span>
    <span class="end">{end.text}</span>
    <span class="warncol w2">
        {#if !r.delayed && end.day}<span class="nextday">{end.day}</span>{/if}
        {#if w2Text}{@render warnItem(w2Text, !!r.delayed)}{/if}
        {#if r.delayed && newEnd.day}<span class="nextday">{newEnd.day}</span>{/if}
    </span>
    {#if hasMeta}<span class="meta" data-keep={keepPrefix ? keepPrefix + ":meta" : undefined} data-after={keepPrefix ? "" : undefined}><MetaLine tags={r.tags ?? []} items={r.meta.map((text) => ({ text }))} gap={8} fit /></span>{/if}
    {#each r.lines ?? [] as ln, i (ln.k)}
        <span class="line" data-keep={keepPrefix ? `${keepPrefix}:line:${i}` : undefined} data-after={keepPrefix ? "" : undefined}>{ln.k}　{#if ln.link}<a href="#top" class="v link">{ln.v}</a>{:else}<span class="v">{ln.v}</span>{/if}</span>
    {/each}
    {#if actions}<span class="act">{@render actions()}</span>{/if}
</div>

<style>
    .row {
        position: relative;
        display: grid;
        grid-template-columns: 44px auto minmax(0, 1fr);
        column-gap: 0;
        row-gap: 0;
        /* 四邊看起來都是 16px：時間靠右對齊，時間欄的左邊本來就空 3px，所以左邊寫 12px */
        padding: var(--space-4) var(--space-4) var(--space-4) var(--space-3);
        /* 可以點的提示：外層（TripCard）滑過、按下時給 --tint，底色混進一點 --tint-ink（和按鈕一樣變深） */
        background: color-mix(in srgb, var(--fill), var(--tint-ink) var(--tint, 0%));
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
        cursor: pointer;
        transition:
            opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 電腦：可以拖的卡片（有 drag id）游標是手掌，其他是一般可以點的游標；手機用長按 */
    :global([data-drag-id]) .row:not(.phone) {
        cursor: grab;
    }
    /* 只有兩行的列（a 有小字、c 有結束時間）才有行距；一行的列第二列是空的，不留空間 */
    .a,
    .c {
        row-gap: var(--space-4);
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
        font-size: var(--text-s);
        line-height: var(--line-s);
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
    /* 時間後面的「隔天」：灰色小字，和時間的底部對齊 */
    .warncol {
        display: flex;
        align-items: flex-end;
    }
    .nextday {
        margin-left: var(--space-1);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
        text-box: trim-both cap alphabetic;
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
    /* 小字下面多的幾行（集合地點、預約方式）：灰字的標題，內容是一般的字色，連結是藍色 */
    .line {
        grid-column: 3;
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink2);
        text-box: trim-both cap alphabetic;
    }
    .line .v {
        color: var(--ink);
    }
    .line .link {
        color: var(--accent-text);
    }
    .meta {
        grid-column: 3;
        grid-row: 2;
        align-self: center;
        min-width: 0;
    }
    /* 名稱、標籤那行和下面多的幾行用同一個左緣，只在這裡設定 */
    .name,
    .meta,
    .line {
        margin-left: var(--space-3);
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
    /* 沒有時間的列（景點池：還沒排進行程）：時間欄收起來，名稱和小字靠左 */
    .notime {
        grid-template-columns: 0 0 minmax(0, 1fr);
        /* 景點池很窄，左右維持 12px，小字（停留、排隊）才放得下 */
        padding-inline: var(--space-3);
    }
    .notime .name,
    .notime .meta,
    .notime .line {
        margin-left: 0;
    }
    .plain {
        padding-block: var(--space-3);
        background: none;
        cursor: auto;
    }
    .fixed .time,
    .fixed .end {
        color: var(--accent-text);
        font-weight: var(--bold);
    }

    /* 飯店、機場：淺藍底，圖示放在時間欄 */
    .anchor {
        background: color-mix(in srgb, var(--sec-soft), var(--tint-ink) var(--tint, 0%));
    }
    /* 飯店的出發、抵達時間不是固定時間：和一般的時間一樣（班機是固定時間，照上面的 .fixed） */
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

    /* 附屬行程（提前到、排隊、入關、辦理退房…）和一般行程同樣等級：一樣的字色，一般粗細；
       彈性時間是空出來的時間，不是行程：灰字。沙漏不佔高度（高 0），用 align-items 和字的中心對齊 */
    .wait .time,
    .wait .name {
        color: var(--ink);
        font-weight: var(--regular);
    }
    .wait.gaprow .time,
    .wait.gaprow .name {
        color: var(--ink2);
    }
    .name.iconed {
        display: flex;
        align-items: center;
    }
    .iconed .ntext {
        min-width: 0;
    }
    /* 飯店的床、班機的飛機：不往左貼，右邊留 6px（太近會黏在字上）；排隊的沙漏往左貼齊文字、右邊 4px；彈性時間的時鐘小一點 */
    .anchor .nicon {
        margin-left: 0 !important;
        margin-right: var(--space-1) !important;
        color: var(--sec-text);
    }
    .nicon.small {
        margin-left: 0 !important;
        margin-right: var(--space-1) !important;
    }
    /* 彈性時間被吃光：原本的時間畫掉，後面接「沒有了」（不畫掉） */
    .strike {
        text-decoration: line-through;
    }
    .after {
        margin-left: var(--space-1);
        text-box: trim-both cap alphabetic;
    }
    .nicon {
        display: flex;
        align-items: center;
        height: 0;
        flex: none;
        margin-left: 0;
        margin-right: var(--space-1);
    }
    .wait .nicon {
        margin-left: -0.28em;
        margin-right: var(--space-1);
    }

    /* 晚到：+15、延後的時間、來不及 */
    .warn {
        display: block;
        margin: 0 0 0 var(--space-1);
        padding: 0;
        border: 0;
        background: transparent;
        font-size: var(--text-s);
        line-height: inherit;
        font-weight: var(--bold);
        color: var(--warn);
        cursor: pointer;
    }
    .warn.big {
        margin-left: var(--space-1);
    }
    .warn.static {
        cursor: default;
    }
    /* 誤點的時間（+N、延後的時間、來不及、勉強）：點了會切換顯示方式，所以滑過加底線、按下變淡；手機沒有滑過，底線一直顯示；
       按一下會一起切換同一組的每一列，所以滑到其中一個時，同一組的都一起出現底線（.hot） */
    @media (hover: hover) {
        .warn:not(.static):hover,
        .warn.hot {
            text-decoration: underline;
            text-underline-offset: 4px;
        }
    }
    .phone .warn:not(.static) {
        text-decoration: underline;
        text-underline-offset: 4px;
    }
    .warn:not(.static):active {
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
    /* 前方交通還在查詢時：既有時間柔和脈動；尚未有時間的新增行程顯示骨架條 */
    .tload .time,
    .tload .end {
        color: var(--ink2);
        animation: time-pulse 1.2s ease-in-out infinite;
    }
    .tskel {
        display: block;
        width: 36px;
        height: 12px;
        border-radius: var(--radius-xs);
        background: color-mix(in srgb, var(--ink2) 22%, transparent);
    }
    @keyframes time-pulse {
        0%,
        100% {
            opacity: 0.42;
        }
        50% {
            opacity: 0.8;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .tload .time,
        .tload .end {
            animation: none;
            opacity: 0.65;
        }
    }
</style>
