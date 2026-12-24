<script lang="ts">
    import { clockText } from "../../design/clock.svelte";
    import { Button, Icon, IconButton, Tag } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { travelSourceText, type TravelDetailData } from "../../design/travelPatch";

    // 交通詳細資訊（與 ItemDetail 同版型語彙）：顯示分類、總時間、路線段落、段間轉乘／直通運轉與下班車，並從頂部進入編輯。
    let {
        detail,
        closable = true,
        phone = false,
        onclose,
        onedit,
    }: {
        detail: TravelDetailData;
        closable?: boolean;
        phone?: boolean;
        onclose?: () => void;
        onedit?: () => void;
    } = $props();

    const sourceNote = $derived(!detail.pinned ? travelSourceText(detail.source, detail.mode) : "");
</script>

<div class="detail" class:phone class:closable class:editable={!!onedit}>
    {#if !phone && (closable || onedit)}
        <div class="closebar">
            {#if onedit}<IconButton icon={ic.edit} label="編輯交通" size="sm" filled onclick={onedit} />{/if}
            {#if closable}<IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled onclick={onclose} />{/if}
        </div>
    {/if}

    <div class="head">
        <div class="title">
            {#if detail.pinned}
                <div class="tags"><Tag label="手動設定" bg="var(--tag-booked)" size="sm" /></div>
            {/if}
            <h2>
                <span class="h2ic" aria-hidden="true"><Icon d={ic[detail.iconName]} size={phone ? 20 : 16} /></span>
                <span>{detail.mode}{detail.duration ? ` ${detail.duration}` : detail.unavailable ? " ？" : ""}</span>
            </h2>
            {#if detail.from || detail.to}
                <div class="route">
                    <span class="stop">{detail.from || "出發"}</span>
                    <span class="arrow" aria-hidden="true"><Icon d={ic.next} size={12} /></span>
                    <span class="stop">{detail.to || "目的地"}</span>
                </div>
            {/if}
            {#if detail.timeSpan}
                <span class="range" class:fixed={detail.pinned}>{clockText(detail.timeSpan)}</span>
            {/if}
        </div>
        {#if phone && onedit}
            <div class="tools">
                <IconButton icon={ic.edit} label="編輯交通" size="md" filled onclick={onedit} />
            </div>
        {/if}
    </div>

    <section>
        <h3>路線</h3>
        {#if detail.unavailable}
            <div class="unavail" role="status">
                <span class="ico warnico"><Icon d={ic.warn} size={16} label="無法計算" /></span>
                <div class="unavailbody">
                    <div class="unavailtitle">無法自動計算交通時間</div>
                    <div class="unavailreason">{detail.reason || "缺少地址或路線查詢沒有結果"}</div>
                </div>
            </div>
        {:else if detail.steps.length > 0}
            <div class="steplist">
                {#each detail.steps as s, i (i)}
                    {@const hasNext = i < detail.steps.length - 1}
                    {@const beforeConn = hasNext && !!detail.steps[i + 1].link}
                    {#if s.link}
                        {@const connHasText = s.link.kind === "direct" || !!s.link.station || !!s.link.duration}
                        <div class="connrow">
                            <div class="rail" aria-hidden="true">
                                <span class="connic">
                                    <Icon
                                        d={s.link.kind === "direct" ? ic.direct : ic.swap}
                                        size={14}
                                        label={s.link.kind === "direct" ? "直通運轉" : "轉乘"}
                                    />
                                </span>
                                <span class="connbot"></span>
                            </div>
                            <div class="conn" class:empty={!connHasText}>
                                {#if s.link.kind === "direct"}
                                    <span class="conntext">{s.link.label}</span>
                                {:else}
                                    {#if s.link.station}<span class="conntext">{s.link.station}</span>{/if}
                                    {#if s.link.duration}<span class="sdur">{s.link.duration}</span>{/if}
                                {/if}
                            </div>
                        </div>
                    {/if}
                    <div class="step" class:has-next={hasNext} class:before-conn={beforeConn}>
                        <div class="rail" aria-hidden="true">
                            <span class="sic"><Icon d={ic[s.iconName]} size={16} /></span>
                            {#if hasNext}<span class="railbot"></span>{/if}
                        </div>
                        <div class="sbody">
                            <div class="shead">
                                <span class="stitle">{s.title}</span>
                                {#if s.duration}
                                    <span class="sdur">{s.duration}</span>
                                {/if}
                            </div>
                            {#if s.route}
                                <div class="sroute">{s.route}</div>
                            {/if}
                            {#if s.timeSpan}
                                <div class="stime">{clockText(s.timeSpan)}</div>
                            {/if}
                            {#if s.note}
                                <div class="snote">{s.note}</div>
                            {/if}
                            {#if s.nextTrains.length > 0}
                                <div class="ntblock">
                                    <span class="ntlbl">下班車</span>
                                    <div class="ntlist">
                                        {#each s.nextTrains as nt, ni (ni)}
                                            <div class="ntrow">
                                                {#if nt.span}<span class="ntspan">{clockText(nt.span)}</span>{/if}
                                                {#if nt.label}<span class="ntlabel">{nt.label}</span>{/if}
                                            </div>
                                        {/each}
                                    </div>
                                </div>
                            {/if}
                        </div>
                    </div>
                {/each}
            </div>
        {:else if detail.legs.length > 1}
            <div class="steplist">
                {#each detail.legs as [k, text], i (i)}
                    {@const hasNext = i < detail.legs.length - 1}
                    <div class="step" class:has-next={hasNext}>
                        <div class="rail" aria-hidden="true">
                            <span class="sic"><Icon d={ic[k]} size={16} /></span>
                            {#if hasNext}<span class="railbot"></span>{/if}
                        </div>
                        <div class="sbody">
                            <span class="legtext">{text}</span>
                        </div>
                    </div>
                {/each}
            </div>
        {:else}
            <div class="list">
                <div class="irow">
                    <span class="ico"><Icon d={ic[detail.iconName]} size={16} label="交通方式" /></span>
                    <span>{detail.mode}{detail.duration ? " " + detail.duration : ""}</span>
                </div>
                {#if detail.timeSpan}
                    <div class="irow">
                        <span class="ico"><Icon d={ic.cal} size={16} label="時間" /></span>
                        <span class="num">{clockText(detail.timeSpan)}</span>
                    </div>
                {/if}
            </div>
        {/if}
    </section>

    {#if sourceNote}
        <p class="sourcenote" role="status">{sourceNote}</p>
    {/if}

    {#if detail.mapsUrl}
        <div class="actions">
            <Button
                variant="soft"
                size={phone ? "md" : "sm"}
                icon={ic.map}
                label="在 Google 地圖查看路線"
                href={detail.mapsUrl}
                external
            />
        </div>
    {/if}

    {#if detail.pinned && detail.autoText}
        <span class="autonote">自動估算：{detail.autoText}</span>
    {/if}
</div>

<style>
    .detail {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }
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
    .tags {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
    }
    h2 {
        margin: 0;
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
    }
    h2 > span,
    .stop,
    .range {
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
    /* 圖示不撐高這一行 */
    .h2ic {
        height: 0;
        flex: none;
        display: inline-flex;
        align-items: center;
        color: var(--ink2);
    }
    .route {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--space-2) var(--space-1);
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .stop {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .arrow {
        flex: none;
        display: inline-flex;
        align-items: center;
        opacity: 0.7;
    }
    .range {
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-variant-numeric: tabular-nums;
    }
    .range.fixed {
        color: var(--accent-text);
        font-weight: var(--bold);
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
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .steplist {
        display: flex;
        flex-direction: column;
        gap: 0;
    }
    .connrow,
    .step {
        display: grid;
        grid-template-columns: 20px minmax(0, 1fr);
        column-gap: var(--space-2);
    }
    .rail {
        display: flex;
        flex-direction: column;
        align-items: center;
    }
    .railbot,
    .connbot {
        flex: 1;
        width: 0;
        border-left: 2px dotted var(--sep);
    }
    .connic {
        flex: none;
        width: 100%;
        height: 20px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
    }
    .conn {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-2);
        padding: 0 0 var(--space-3);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .conn.empty {
        height: 20px;
        padding: 0 0 var(--space-2);
    }
    .conntext {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .sbody {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .step.has-next .sbody {
        padding-bottom: var(--space-4);
    }
    .step.has-next.before-conn .sbody {
        padding-bottom: var(--space-2);
    }
    .shead {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .sic {
        flex: none;
        width: 100%;
        height: 20px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
    }
    .stitle {
        font-size: var(--text-s);
        font-weight: var(--bold);
        line-height: var(--line-s);
        overflow-wrap: anywhere;
    }
    .sdur {
        flex: none;
        font-size: var(--text-xs);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .legtext {
        font-size: var(--text-s);
        line-height: var(--line-s);
        overflow-wrap: anywhere;
    }
    .sroute,
    .stime,
    .snote {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        overflow-wrap: anywhere;
    }
    .stime {
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .snote {
        color: var(--ink2);
    }
    .ntblock {
        margin-top: var(--space-1);
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .ntlbl {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .ntlist {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .ntrow {
        padding-left: var(--space-2);
        border-left: 2px solid var(--sep);
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--space-row) var(--space-2);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .ntspan {
        font-variant-numeric: tabular-nums;
        font-weight: var(--bold);
    }
    .ntlabel {
        color: var(--ink2);
        overflow-wrap: anywhere;
    }
    .list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .irow {
        display: grid;
        grid-template-columns: 20px minmax(0, 1fr);
        column-gap: var(--space-2);
        align-items: start;
        padding: 0;
        background: transparent;
    }
    .ico {
        width: 100%;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
    }
    .num {
        font-variant-numeric: tabular-nums;
    }
    .unavail {
        display: grid;
        grid-template-columns: 20px minmax(0, 1fr);
        column-gap: var(--space-2);
        align-items: start;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-s);
        background: var(--sub);
    }
    .warnico {
        color: var(--warn);
    }
    .unavailbody {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        min-width: 0;
    }
    .unavailtitle {
        font-size: var(--text-s);
        font-weight: var(--bold);
    }
    .unavailreason {
        font-size: var(--text-xs);
        color: var(--ink2);
        overflow-wrap: anywhere;
    }
    .sourcenote {
        margin: 0;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .actions {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .autonote {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
</style>
