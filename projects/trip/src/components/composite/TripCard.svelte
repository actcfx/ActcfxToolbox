<script lang="ts">
    import type { Snippet } from "svelte";
    import { IconButton, RowActions } from "@toolbox/shared/ui";
    import { SwipeRow } from "@toolbox/shared/ui/phone";
    import { ic } from "@toolbox/shared/icons";
    import TimelineRow from "./TimelineRow.svelte";
    import { askDelete, confirmDelete } from "../../design/confirmDelete.svelte";
    import type { Row } from "../../design/timeline";

    // 行程卡（共用元件）：行程表的每一組（行程本身和它的附屬行程）、景點池的每一個景點都用這一個，改這裡就全部一起改。
    //   只有一列時可以直接給 row（例如景點池：沒有時間的行程列）；多列時用 children 自己排
    // 裡面放什麼由外層決定（children）；這裡只負責卡片的行為：
    //   電腦：可以拖（游標是手掌、data-drag-id）；滑過時出現編輯和刪除（RowActions，安全區）；按下時疊一層淡色（按編輯、刪除或其他按鈕時不疊）
    //   手機：往左滑出現編輯和刪除、往左滑到底刪除（SwipeRow）；長按拖移（data-drag-id）；按下時疊一層淡色
    //   shell：自己就是一張卡片（圓角、陰影，電腦滑過時陰影變大），例如景點池；行程表的每一組放在同一張卡片（TimelineBlock 的 .rows）裡，所以不用
    // 編輯和刪除放在哪裡由裡面決定：children 會拿到 act，放在要出現的地方（放在主行程那一列）
    let {
        key,
        phone = false,
        what = "",
        actions = true,
        showActions = true,
        canDelete = true,
        dragId,
        keepPrefix,
        shell = false,
        shadow = shell,
        gap = 0,
        cover = "var(--bg)",
        collapse = true,
        oncopy,
        ondelay,
        onedit,
        ondelete,
        askName,
        row,
        placeholder = false,
        slotMode = undefined,
        slotLabel = undefined,
        clickEdit = false,
        children,
    }: {
        key: string;
        phone?: boolean;
        what?: string;
        // 有沒有編輯和刪除（飯店、班機的附屬列沒有；飯店只有編輯：canDelete = false）
        actions?: boolean;
        // 電腦：打開行程資訊時，其他卡片是半啟用（可以點、可以拖，但不顯示編輯和刪除）
        showActions?: boolean;
        canDelete?: boolean;
        dragId?: string;
        // 卡片原地變形為表單時，傳給 TimelineRow 的 data-keep 前綴
        keepPrefix?: string;
        shell?: boolean;
        // 可以拖的卡片才有陰影。只能點的（行程資訊的子行程、備案）沒有，底色由外層畫
        shadow?: boolean;
        gap?: number;
        // 手機：卡片的底色（蓋住列和列之間的空隙）
        cover?: string;
        collapse?: boolean;
        oncopy?: () => void;
        // 只有可以延誤的行程才有（timeline.ts 的 delayable）：電腦在複製左邊，手機往右滑
        ondelay?: () => void;
        onedit?: () => void;
        ondelete?: () => void;
        // 刪除前先確認，對話框寫這個名稱（空白時寫「這個」和 what）；沒有給時直接刪除
        askName?: string;
        row?: Row;
        // 放的位置（拖移時的虛線框）：和行程卡一樣的圓角和大小，只有虛線框和淡淡的底色（ui/reorder.ts 放進來、決定位置和高度）
        placeholder?: boolean;
        // 放的位置放在列表的資料裡時（列表自己畫）：sort 排序（灰色、排序圖示）、add 加入（黃色、「+」）；slotLabel 是下面的提示
        slotMode?: "sort" | "add";
        slotLabel?: string;
        // 點整張卡片即進入編輯頁：右邊固定有筆的按鈕。電腦有 actions 時是滑過才出現的編輯和刪除；滑過和按下卡片時編輯圖示一起變色
        clickEdit?: boolean;
        children?: Snippet<[Snippet]>;
    } = $props();

    const ask = $derived(askName === undefined ? undefined : () => confirmDelete(askName, what));
    const del = () => (askName === undefined ? ondelete?.() : void askDelete(askName, () => ondelete?.(), what));
</script>

{#snippet act()}
    {#if !phone && actions && showActions}<span class="cact"><RowActions {what} editOnly={!canDelete} oncopy={canDelete ? oncopy : undefined} {ondelay} {onedit} ondelete={del} /></span>{/if}
{/snippet}

{#snippet inner()}
    {#if children}
        {@render children(act)}
    {:else if row}
        <!-- 只有一列（景點池）：編輯和刪除放在這一列的右邊 -->
        {#if !phone && actions && showActions}
            <TimelineRow {row} {phone} {keepPrefix}>{#snippet actions()}{@render act()}{/snippet}</TimelineRow>
        {:else if clickEdit}
            <div class="editrow">
                <TimelineRow {row} {phone} {keepPrefix} />
                <span class="pen bare-ib" data-keep={keepPrefix ? keepPrefix + ":edit" : undefined}><IconButton icon={ic.edit} label={`編輯${what}`} size={phone ? "md" : "sm"} onclick={onedit} /></span>
            </div>
        {:else}
            <TimelineRow {row} {phone} {keepPrefix} />
        {/if}
    {/if}
{/snippet}

{#if placeholder}
    <div class="card placeholder" data-drop-slot data-mode={slotMode} data-label={slotLabel} aria-hidden="true"></div>
{:else if phone}
    <div class="card phone" class:shell>
        <SwipeRow {key} enabled={actions} {canDelete} {what} {dragId} {gap} {cover} radius={shell ? "var(--radius-m)" : "0"} {shadow} {collapse} oncopy={canDelete ? oncopy : undefined} {ondelay} {onedit} {ondelete} confirmDelete={ask}>
            {@render inner()}
        </SwipeRow>
    </div>
{:else}
    <div class="card desk" class:shell class:flat={!shadow} class:clickedit={clickEdit} data-drag-id={dragId} style:gap="{gap}px">
        {@render inner()}
    </div>
{/if}

<style>
    .card {
        position: relative;
        display: flex;
        flex-direction: column;
    }
    /* 可以拖的游標是手掌；不能拖的（飯店、打開行程資訊時的其他行程）是一般可以點的游標 */
    .desk {
        cursor: pointer;
    }
    .desk[data-drag-id] {
        cursor: grab;
    }
    /* 自己就是一張卡片：圓角、陰影（可以拖，所以有陰影） */
    /* 放的位置（拖移時的虛線框）：拖進別的列表是黃色、中間一個「+」，下面寫放下去會怎樣；同一個列表裡排序見下面 */
    .placeholder {
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-row);
        padding: 0 var(--space-4);
        border-radius: var(--radius-m);
        border: 2px dashed var(--accent);
        background: color-mix(in srgb, var(--accent) 16%, transparent);
        pointer-events: none;
    }
    /* 同一個列表裡排序：灰色的虛線框，中間是排序的圖示（ui/reorder.ts 標 data-mode="sort"） */
    .placeholder:global([data-mode="sort"]) {
        border-color: color-mix(in srgb, var(--ink) 22%, transparent);
        background: color-mix(in srgb, var(--ink) 5%, transparent);
    }
    /* 排序的圖示（上下兩個箭頭），取代「+」 */
    .placeholder:global([data-mode="sort"])::before {
        content: "";
        width: 20px;
        height: 20px;
        background: color-mix(in srgb, var(--ink) 45%, transparent);
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4'/%3E%3C/svg%3E") center / contain no-repeat;
        mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4'/%3E%3C/svg%3E") center / contain no-repeat;
    }
    .placeholder::before {
        content: "+";
        color: var(--ink);
        font-size: var(--text-h2);
        font-weight: var(--regular);
        line-height: 1;
    }
    /* 當天是否已有相同地點、哪個固定行程會晚到（ui/reorder.ts 寫在 data-label，一件事一行）。
       平常的 .card 沒有 ::after（可以點的提示是每一列自己的底色），這裡用來放字 */
    .card.placeholder::after {
        content: attr(data-label);
        position: static;
        inset: auto;
        opacity: 1;
        background: none;
        color: var(--ink);
        font-size: var(--text-xs);
        font-weight: var(--bold);
        line-height: var(--line-xs);
        text-align: center;
        white-space: pre-line;
    }
    .desk.shell {
        overflow: hidden;
        border-radius: var(--radius-m);
        background: var(--fill);
        box-shadow: var(--card-shadow);
        transition:
            box-shadow calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .desk.shell.flat {
        background: none;
        box-shadow: none;
    }
    .phone.shell {
        border-radius: var(--radius-m);
    }
    /* 電腦：可以拖的滑過時往上浮（拖的提示）；可以點的提示和按鈕一樣，是下面的淡色 */
    @media (hover: hover) {
        /* 可以拖的再往上浮 4px（像可以拿起來）；拖動中其他卡片不浮 */
        /* 滑過停一下才浮起來（0.08 秒），滑鼠只是經過時卡片不會跳；離開時馬上落下 */
        :global(html:not([data-dragging])) .desk.shell[data-drag-id]:hover {
            transform: translate3d(0, -4px, 0);
            box-shadow: var(--card-float);
            transition:
                box-shadow calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out) 0.08s,
                transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out) 0.08s;
        }
    }
    /* 可以點的提示（和按鈕一樣）：卡片裡每一列的底色自己變深一點（TimelineRow 用 --tint 混色，不疊遮罩）。
       滑過 --tint-hover、按下 --tint-press；滑到或按到編輯、刪除（安全區）或其他按鈕（+N、勉強）時不變；手機往左滑的時候也不變 */
    .card {
        --tint: 0%;
    }
    @media (hover: hover) {
        /* 按下時（:active）用下面按下的深淺 */
        :global(html:not([data-dragging])) .card.desk:hover:not(:active):not(:has(:global(.ra:hover), :global(button:hover))) {
            --tint: var(--tint-hover);
        }
    }
    .card:active:not(:has(:global(.ra:active), :global(button:active), :global(.moving))) {
        --tint: var(--tint-press);
    }
    @media (hover: hover) {
        :global(html:not([data-dragging])) .card.desk.clickedit:hover:not(:active):not(:has(:global(.ra button:not(.edit):hover))) {
            --tint: var(--tint-hover);
        }
        :global(html:not([data-dragging])) .card.desk.clickedit:hover:not(:has(:global(.ra button:not(.edit):hover))) {
            --edit-color: var(--ink);
        }
    }
    .card.desk.clickedit:active:not(:has(:global(.ra button:not(.edit):active), :global(.moving))) {
        --tint: var(--tint-press);
        --edit-color: var(--ink);
        --edit-op: 0.6;
    }
    /* 筆放在文字的右邊，不蓋住文字；和這一列用同樣的底色 */
    .editrow {
        display: flex;
    }
    .editrow > :global(.row) {
        flex: 1;
        min-width: 0;
        padding-right: 0;
    }
    .pen {
        flex: none;
        display: flex;
        align-items: center;
        padding-right: var(--space-1);
        background: color-mix(in srgb, var(--fill), var(--tint-ink) var(--tint, 0%));
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .desk .pen :global(.ib) {
        color: var(--edit-color, var(--ink2));
        opacity: var(--edit-op, 1);
    }
    /* 編輯和刪除：放安全區的那一層（TimelineRow 的 .act）和裡面的按鈕，
       只有滑鼠在這張卡片上面（或用鍵盤選到）才出現，拖動中不出現；不然右邊的字會被安全區的底色蓋住 */
    .cact {
        display: flex;
    }
    .card :global(.act) {
        opacity: 0;
    }
    .card:has(:focus-visible) :global(.act) {
        opacity: 1;
    }
    @media (hover: hover) {
        :global(html:not([data-dragging])) .card:hover :global(.act) {
            opacity: 1;
        }
    }
</style>
