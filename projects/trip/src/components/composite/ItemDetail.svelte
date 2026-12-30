<script lang="ts">
    import { tick, untrack } from "svelte";
    import { Button, ChoiceChip, Icon, IconButton, Segmented, SelectField, Tag, TextField } from "@toolbox/shared/ui";
    import { settle } from "@toolbox/shared/ui/motion";
    import { calcDurationMin } from "@toolbox/shared/ui/timeInput";
    import DetailTools from "./DetailTools.svelte";
    import ItemField, { type FieldName } from "./ItemField.svelte";
    import PartFields from "./PartFields.svelte";
    import TimelineRow from "./TimelineRow.svelte";
    import TripCard from "./TripCard.svelte";
    import { ic } from "@toolbox/shared/icons";
    import {
        shortMonthDay,
        TRANSIT_META,
        transitCodeText,
        transitHasArrive,
        transitHasDepart,
        transitRouteParts,
        transitSeatText,
    } from "../../lib/transit";
    import type { PlaceCandidate, PlaceSearchResponse } from "../../lib/mapsApi";
    import { clockText } from "../../design/clock.svelte";
    import { askDelete } from "../../design/confirmDelete.svelte";
    import type { ItemForm, PartName } from "../../design/itemForm.svelte";
    import { INFO_OPTIONS, NOTE_OPTIONS } from "../../design/partOptions";
    import { catTag, priorityTag } from "../../design/tags";
    import { detailRows, durText, type Row, type Sel } from "../../design/timeline";
    import { focusInvalid } from "../../design/ui/focusInvalid";
    import { reveal, shift } from "../../design/ui/motion";
    import { dropList, type Slot } from "../../design/ui/reorder";

    // 行程詳情：檢視和編輯是同一頁
    //   檢視：標籤、名稱、時間和有內容的區塊，都不能直接修改；電腦且非唯讀時，景點池的卡片可以拖進子行程、備案（data-part）
    //   編輯（有 form）：每一段文字原地變成欄位，另外出現等候時間、日期等欄位、空的區塊、「移回景點池」和「刪除行程」
    //   「編輯、取消、儲存、關閉」（DetailTools）：電腦放在地圖下方的內容頂端（既有行程才顯示），手機浮在底部面板的右下角；所有時間軸項目（含交通班次、飯店、入住與退房）皆在原地編輯
    let {
        sel: selProp = null,
        form: target = null,
        days = [],
        phone = false,
        droppable = false,
        onedit,
        onsave,
        oncancel,
        onclose,
        ondelete,
        ontoPool,
        onPlaceSearch,
        onPlaceResolve,
    }: {
        sel?: Sel | null;
        // 正在編輯的內容（editFlow 的 form）；null 是檢視
        form?: ItemForm | null;
        days?: { n: string; label: string; date?: string }[];
        phone?: boolean;
        // 電腦版且非唯讀、不在編輯時：允許從景點池拖入子行程與備案
        droppable?: boolean;
        onedit?: () => void;
        onsave?: () => void;
        oncancel?: () => void;
        onclose?: () => void;
        ondelete?: () => void;
        ontoPool?: () => void;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
    } = $props();

    let root: HTMLDivElement | undefined = $state();
    let toolsBar: HTMLDivElement | undefined = $state();
    let toolsGlass = $state(false);
    let settling = false;
    const change = (fn: () => void) => {
        settling = true;
        try {
            settle(root, fn);
        } finally {
            settling = false;
        }
    };
    // 切換由外面的按鈕控制：先記下目前的位置，畫面更新之後再移動
    let form = $state.raw(untrack(() => target));
    const sel = $derived<Sel>(
        selProp ?? {
            name: "",
            start: "",
            end: "",
            fixed: false,
            tags: [],
            places: !form?.isPool && !form?.isTransit,
            subs: [],
            backups: [],
            info: [],
            notes: [],
        },
    );
    const sectionPrefix = $derived(selProp ? sel.name : (form?.mode ?? "standalone"));
    // 打開欄位的子行程或備案："subs:編號"、"backups:編號"
    let opened = $state("");
    $effect(() => {
        const next = target;
        untrack(() => {
            if (next !== form) {
                queueMicrotask(() => {
                    if (target === next && next !== form) change(() => ((form = next), (opened = ""), (holdOpen = isBooked(next))));
                });
            }
        });
    });

    const canDrop = $derived(droppable && !phone && !form);
    // 拖移時的放的位置（ui/reorder.ts 告訴這裡）：在哪一個區塊、多高、提示
    let slot = $state.raw<{ kind: "sub" | "backup"; s: NonNullable<Slot> } | null>(null);
    const setSlot = (kind: "sub" | "backup") => (s: Slot) => {
        if (s) slot = { kind, s };
        else if (slot?.kind === kind) slot = null;
    };
    const slotOf = (kind: "sub" | "backup") => (canDrop && slot?.kind === kind ? slot.s : undefined);
    // 編輯期間與 settle() 切換期間關閉區塊位移，避免和 settle 的動畫及捲動錨點衝突
    const maybeShift = (node: Element, rects: { from: DOMRect; to: DOMRect }) => (form || settling ? { duration: 0 } : shift(node, rects));

    const shown = $derived(form ? form.cards(sel) : sel);
    const rows = $derived(detailRows(shown));
    const stay = $derived(sel.places && sel.start && sel.end ? calcDurationMin(sel.start, sel.end) : null);
    const transitMeta = $derived(sel.transit ? TRANSIT_META[sel.transit.mode] : null);
    const transitHead = $derived.by(() => {
        if (!sel.transit) return "";
        return [transitCodeText(sel.transit), transitSeatText(sel.transit)].filter(Boolean).join(" · ");
    });
    const transitRoute = $derived(sel.transit ? transitRouteParts(sel.transit) : { fromLabel: "", toLabel: "" });
    const hasTransitMeta = $derived(!!(transitHead || transitRoute.fromLabel || transitRoute.toLabel));
    // 檢視時的標籤和編輯時的欄位是同一個東西，切換時才會一起移動
    const tagKey = (label: string) => (catTag[label] ? "category" : priorityTag[label] ? "priority" : "booked");

    const TIMES: [FieldName, string][] = [["start", "開始時間"], ["end", "結束時間"], ["duration", "停留時間"]];
    const MORE: [FieldName, string][] = [["day", "日期"], ["queue", "等候時間"]];
    // 預約要有固定的開始時間
    const isBooked = (f: ItemForm | null) => !!f?.start && f.booked;
    const booked = $derived(isBooked(form));
    // 保留時間的欄位：按「預約」或清除開始時間時，下面的內容滑到新的位置
    let holdOpen = $state(untrack(() => isBooked(form)));
    $effect(() => {
        const next = booked;
        untrack(() => {
            if (next !== holdOpen) {
                queueMicrotask(() => {
                    if (booked === next && next !== holdOpen) change(() => (holdOpen = next));
                });
            }
        });
    });

    type PartSection = { key: "subs" | "backups"; what: string; kind: "sub" | "backup"; empty: string; slot?: NonNullable<Slot> };
    const sections = $derived.by(() => {
        const list: (PartSection | { key: "info" | "notes"; what: string })[] = [];
        if (sel.places && !form?.isPool && !form?.isTransit && !form?.isHotel && !form?.isStayItem) {
            if (form || canDrop || shown.subs.length) list.push({ key: "subs", what: "子行程", kind: "sub", empty: "從景點池拖地點或美食到這裡", slot: slotOf("sub") });
            if (form || canDrop || shown.backups.length) list.push({ key: "backups", what: "備案", kind: "backup", empty: "從景點池拖備案到這裡", slot: slotOf("backup") });
        }
        if (form || sel.info.length) list.push({ key: "info", what: "資訊" });
        if (form || sel.notes.length) list.push({ key: "notes", what: "注意事項" });
        return list;
    });

    // 離開或儲存時內容有錯：打開有錯的子行程或備案，游標移到第一個有錯的欄位
    $effect(() => {
        const f = form;
        if (!f?.attention) return;
        untrack(async () => {
            const at = f.badPart;
            // 不用動畫：動畫進行中，捲動的位置會算錯
            if (at) opened = at;
            await tick();
            focusInvalid(root);
        });
    });

    async function add(part: PartName) {
        if (!form) return;
        const f = form;
        let key = "";
        change(() => {
            key = part + ":" + f.add(part);
            if (part === "subs" || part === "backups") opened = key;
        });
        await tick();
        root?.querySelector<HTMLElement>(`[data-edit-part="${key}"] textarea`)?.focus();
    }
    const toggle = (key: string) => change(() => (opened = opened === key ? "" : key));
    const drop = (part: PartName, id: number) => change(() => form?.remove(part, id));
    // 子行程、備案：先確認，整列都空白時直接刪除
    function dropPart(part: "subs" | "backups", what: string, id: number) {
        const name = form?.askName(part, id);
        if (name === undefined) drop(part, id);
        else void askDelete(name, () => drop(part, id), what);
    }
    // 下方有內容捲到工具按鈕後面時，才顯示毛玻璃膠囊底
    $effect(() => {
        const rEl = root;
        const bar = toolsBar;
        const isEdit = !!form;
        void opened;
        void sel;
        if (!rEl || !bar) {
            toolsGlass = false;
            return;
        }
        let scroller = rEl.parentElement;
        while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        const selector = isEdit
            ? ":scope > .title > .cells, :scope > .title > .cell, :scope > section > .sechead, :scope > section > .cards, :scope > section > .line, :scope > .footer"
            : ":scope > .title > .flightmeta, :scope > .title > .range > span, :scope > section > .sechead, :scope > section > .cards, :scope > section > .list, :scope > section > .drop, :scope > .footer";
        const checkUnder = () => {
            const tools = bar.querySelector<HTMLElement>(".tools");
            if (!tools) {
                toolsGlass = false;
                return;
            }
            const b = tools.getBoundingClientRect();
            if (b.width <= 0 || b.height <= 0) {
                toolsGlass = false;
                return;
            }
            let hit = false;
            for (const el of rEl.querySelectorAll<HTMLElement>(selector)) {
                const r = el.getBoundingClientRect();
                if (r.height > 0 && r.width > 0 && r.bottom > b.top + 1 && r.top < b.bottom - 1 && r.right > b.left + 1 && r.left < b.right - 1) {
                    hit = true;
                    break;
                }
            }
            toolsGlass = hit;
        };
        let raf = 0;
        const schedule = () => {
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                checkUnder();
            });
        };
        checkUnder();
        schedule();
        scroller?.addEventListener("scroll", schedule, { passive: true });
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
        ro?.observe(rEl);
        if (scroller) ro?.observe(scroller);
        return () => {
            if (raf) cancelAnimationFrame(raf);
            scroller?.removeEventListener("scroll", schedule);
            ro?.disconnect();
        };
    });

    function onkeydown(e: KeyboardEvent) {
        if (form && e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) onsave?.();
    }
</script>

{#snippet field(name: FieldName, form: ItemForm)}
    <div data-keep={name} data-text><ItemField {form} {name} {days} {phone} onPlaceSearch={name === "name" ? onPlaceSearch : undefined} onPlaceResolve={name === "name" ? onPlaceResolve : undefined} /></div>
{/snippet}

{#snippet transitField(name: FieldName, form: ItemForm)}
    {@const lookupEnabled = name === "transitFrom" || name === "transitTo"}
    <ItemField {form} {name} {days} {phone} onPlaceSearch={lookupEnabled ? onPlaceSearch : undefined} onPlaceResolve={lookupEnabled ? onPlaceResolve : undefined} onchangeMode={name === "transitMode" ? (next) => change(() => form.setTransitMode(next)) : undefined} />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
    class="detail"
    class:phone
    class:editing={!!form}
    class:has-bar={!phone && !!form && !!selProp && !!(onsave || oncancel)}
    class:has-edit={!phone && !form && !!selProp && !!onedit}
    class:has-close={!phone && !form && !!selProp && !!onclose}
    bind:this={root}
    {onkeydown}
>
    {#if !phone && form && selProp && (onsave || oncancel)}
        <div class="editbar" bind:this={toolsBar}>
            <DetailTools {form} glass={toolsGlass} {onsave} {oncancel} />
        </div>
    {:else if !phone && !form && selProp && (onedit || onclose)}
        <div class="closebar" bind:this={toolsBar}>
            <DetailTools glass={toolsGlass} {onedit} {onclose} />
        </div>
    {/if}
    <div class="title">
        {#if form}
            {@const f = form}
            {#if f.isTransit}
                {@const tMeta = TRANSIT_META[f.transitMode]}
                <div class="cell" data-keep="transit-mode">
                    <span class="lbl">運具</span>
                    {@render transitField("transitMode", f)}
                </div>
                <div class="cell" data-keep="transit-show">
                    <Segmented
                        tone="chip"
                        size={phone ? "md" : "sm"}
                        options={[
                            { label: "出發", on: f.transitShow === "depart", pick: () => change(() => f.setTransitShow("depart")) },
                            { label: "抵達", on: f.transitShow === "arrive", pick: () => change(() => f.setTransitShow("arrive")) },
                            { label: "都顯示", on: f.transitShow === "both", pick: () => change(() => f.setTransitShow("both")) },
                        ]}
                    />
                </div>
                {#if tMeta.hasRailFields}
                    <div class="tgroup" data-keep="transit-rail">
                        <div class="cell">
                            <span class="lbl">{tMeta.lineLabel ?? "路線"}</span>
                            {@render transitField("transitLine", f)}
                        </div>
                        <div class="cells two">
                            <div class="cell">
                                <span class="lbl">{tMeta.typeLabel ?? "車種"}</span>
                                {@render transitField("transitTrainType", f)}
                            </div>
                            <div class="cell">
                                <span class="lbl">{tMeta.numberLabel}</span>
                                {@render transitField("transitNo", f)}
                            </div>
                        </div>
                        <div class="cells two">
                            <div class="cell">
                                <span class="lbl">車廂</span>
                                {@render transitField("transitCar", f)}
                            </div>
                            <div class="cell">
                                <span class="lbl">座位</span>
                                {@render transitField("transitSeat", f)}
                            </div>
                        </div>
                    </div>
                {:else}
                    <div class="cells two" data-keep="transit-simple">
                        <div class="cell">
                            <span class="lbl">{tMeta.numberLabel}</span>
                            {@render transitField("transitNo", f)}
                        </div>
                        <div class="cell">
                            <span class="lbl">座位</span>
                            {@render transitField("transitSeat", f)}
                        </div>
                    </div>
                {/if}
                <div class="cells airport" data-keep="transit-from">
                    <div class="cell">
                        <span class="lbl">{tMeta.fromLabel}</span>
                        {@render transitField("transitFrom", f)}
                    </div>
                    <div class="cell">
                        <span class="lbl">{tMeta.fromSubLabel}</span>
                        {@render transitField("transitFromTerminal", f)}
                    </div>
                </div>
                <div class="cells airport" data-keep="transit-to">
                    <div class="cell">
                        <span class="lbl">{tMeta.toLabel}</span>
                        {@render transitField("transitTo", f)}
                    </div>
                    <div class="cell">
                        <span class="lbl">{tMeta.toSubLabel}</span>
                        {@render transitField("transitToTerminal", f)}
                    </div>
                </div>
                {#if transitHasDepart({ show: f.transitShow })}
                    <div class="tgroup" data-keep="transit-depart">
                        {#if days.length > 1}
                            <div class="cell">
                                <span class="lbl">出發日期</span>
                                {@render transitField("departDate", f)}
                            </div>
                        {/if}
                        <div class="cells two">
                            <div class="cell">
                                <span class="lbl">{tMeta.departTimeLabel}</span>
                                {@render transitField("departTime", f)}
                            </div>
                            <div class="cell">
                                <span class="lbl">{tMeta.leadLabel}</span>
                                {@render transitField("lead", f)}
                            </div>
                        </div>
                    </div>
                {/if}
                {#if transitHasArrive({ show: f.transitShow })}
                    <div class="tgroup" data-keep="transit-arrive">
                        {#if days.length > 1 || f.transitShow === "both"}
                            <div class="cell">
                                <span class="lbl">抵達日期</span>
                                {@render transitField("arriveDate", f)}
                            </div>
                        {/if}
                        {#if tMeta.hasClear}
                            <div class="cells two">
                                <div class="cell">
                                    <span class="lbl">{tMeta.arriveTimeLabel}</span>
                                    {@render transitField("arriveTime", f)}
                                </div>
                                <div class="cell">
                                    <span class="lbl">{tMeta.clearLabel ?? "抵達後緩衝"}</span>
                                    {@render transitField("clearMin", f)}
                                </div>
                            </div>
                        {:else}
                            <div class="cell">
                                <span class="lbl">{tMeta.arriveTimeLabel}</span>
                                {@render transitField("arriveTime", f)}
                            </div>
                        {/if}
                    </div>
                {/if}
            {:else if f.isHotel}
                <div class="cell">
                    <span class="lbl" data-keep="label-name">飯店名稱</span>
                    {@render field("name", f)}
                </div>
                {#if f.isHotelAm}
                    <div class="cell">
                        <span class="lbl" data-keep="label-start">{f.checkout ? "退房時間" : "出發時間"}</span>
                        <div data-keep="start" data-text><ItemField form={f} name="hotelStart" {phone} /></div>
                    </div>
                {:else}
                    <div class="cell" data-keep="hotel-pm-time">
                        <span class="lbl">抵達時間</span>
                        <TextField
                            {phone}
                            keep
                            value={f.autoStart ? `${clockText(f.autoStart)}（依最後行程自動計算）` : "依最後行程自動計算"}
                            label="飯店抵達時間"
                            disabled
                        />
                    </div>
                {/if}
            {:else if f.isStayItem}
                <div class="cell">
                    <span class="lbl" data-keep="label-name">飯店名稱</span>
                    {@render field("name", f)}
                </div>
                <div class="cells">
                    {#each TIMES as [name, label] (name)}
                        <div class="cell">
                            <span class="lbl" data-keep={"label-" + name}>{label}</span>
                            {@render field(name, f)}
                        </div>
                    {/each}
                </div>
                {#if days.length > 1}
                    <div class="cell" data-keep="stay-day">
                        <span class="lbl">日期</span>
                        <ItemField form={f} name="day" {days} {phone} />
                    </div>
                {/if}
            {:else}
                <div class="cells two">
                    {@render field("category", f)}
                    {@render field("priority", f)}
                </div>
                <div class="cell">
                    <span class="lbl" data-keep="label-name">{f.isPool ? "地點" : "行程"}</span>
                    {@render field("name", f)}
                </div>
                {#if f.isPool}
                    <div class="cells two">
                        <div class="cell">
                            <span class="lbl">停留時間</span>
                            {@render field("duration", f)}
                        </div>
                        <div class="cell">
                            <span class="lbl">等候時間</span>
                            {@render field("queue", f)}
                        </div>
                    </div>
                {:else}
                    <div class="cells">
                        {#each TIMES as [name, label] (name)}
                            <div class="cell">
                                <span class="lbl" data-keep={"label-" + name}>{label}</span>
                                {@render field(name, f)}
                            </div>
                        {/each}
                    </div>
                    <div class="cells two" data-keep="more">
                        {#each MORE as [name, label] (name)}
                            <div class="cell"><span class="lbl">{label}</span><ItemField form={f} {name} {days} {phone} /></div>
                        {/each}
                        <!-- 預約：和編輯交通的「直通運轉」相同，按了才在同一列出現保留時間，占滿按鈕右邊的寬度；按鈕對齊輸入框 -->
                        {#if sel.places}
                            <div class="bookrow">
                                <div class="book" data-keep="book"><ChoiceChip label="預約" tone="accent" size={phone ? "md" : "sm"} touch on={booked} onclick={() => f.setBooked(!booked)} /></div>
                                {#if holdOpen}<div class="cell hold" data-keep="hold"><span class="lbl">保留時間</span><ItemField form={f} name="hold" {phone} /></div>{/if}
                            </div>
                        {/if}
                    </div>
                {/if}
            {/if}
        {:else}
            {#if sel.tags.length}
                <div class="tags">
                    {#each sel.tags as t (t.label)}<div data-keep={tagKey(t.label)} data-text><Tag label={t.label} bg={t.bg} size="md" /></div>{/each}
                </div>
            {/if}
            <h2 data-keep="name" data-text>{sel.name}</h2>
            {#if hasTransitMeta}
                <div class="flightmeta" data-keep="flight-meta" data-text>
                    {#if transitHead}<span class="endpoint">{transitHead}</span>{/if}
                    {#if transitHead && (transitRoute.fromLabel || transitRoute.toLabel)}<span class="sep" aria-hidden="true">·</span>{/if}
                    {#if transitRoute.fromLabel && transitRoute.toLabel}
                        <span class="endpoint">{transitRoute.fromLabel}</span><span class="arrow" aria-hidden="true">→</span><span class="endpoint">{transitRoute.toLabel}</span>
                    {:else if transitRoute.fromLabel}
                        <span class="endpoint">{transitRoute.fromLabel} 出發</span>
                    {:else if transitRoute.toLabel}
                        <span class="endpoint">前往 {transitRoute.toLabel}</span>
                    {/if}
                </div>
            {/if}
            {#if sel.transit?.show === "both" && sel.departTime && sel.arriveTime}
                {@const isCrossDay = !!(sel.transit.departDate && sel.transit.arriveDate && sel.transit.departDate !== sel.transit.arriveDate)}
                <div class="range">
                    <span data-keep="start" data-text><span class:fixed={sel.fixed} class:old={!!sel.delayed}>{#if isCrossDay}{shortMonthDay(sel.transit.departDate)}{" "}{/if}{clockText(sel.departTime)}</span>{#if sel.delayed}<span class="late">{clockText(sel.delayed)}</span>{/if}</span>
                    <span data-keep="dash" data-after>→</span>
                    <span data-keep="end" data-text>{#if isCrossDay}{shortMonthDay(sel.transit.arriveDate)}{" "}{/if}{clockText(sel.arriveTime)}</span>
                    {#if sel.transitDurationMin && sel.transitDurationMin > 0 && transitMeta}<span class="stay" data-keep="duration" data-text><span class="what">{transitMeta.durationWord}</span>{durText(sel.transitDurationMin)}</span>{/if}
                    {#if !isCrossDay && sel.crossDayNote}<span class="stay" data-keep="cross-day" data-text>{sel.crossDayNote}</span>{/if}
                </div>
            {:else if sel.start}
                <div class="range">
                    <span data-keep="start" data-text><span class:fixed={sel.fixed} class:old={!!sel.delayed}>{clockText(sel.start)}</span>{#if sel.delayed}<span class="late">{clockText(sel.delayed)}</span>{/if}</span>
                    {#if sel.end}<span data-keep="dash" data-after>–</span><span data-keep="end" data-text>{clockText(sel.end)}</span>{/if}
                    {#if stay}<span class="stay" data-keep="duration" data-text><span class="what">停留</span>{durText(stay)}</span>{/if}
                    {#if sel.hold}<span class="stay" data-keep="hold-text" data-text><span class="what">保留</span>{sel.hold}<span class="unit">分</span></span>{/if}
                    {#if sel.crossDayNote}<span class="stay" data-keep="cross-day" data-text>{sel.crossDayNote}</span>{/if}
                </div>
            {:else if sel.stayMin || sel.queueMin}
                <div class="range">
                    {#if sel.stayMin}<span class="stay" data-keep="duration" data-text><span class="what">停留</span>{durText(sel.stayMin)}</span>{/if}
                    {#if sel.queueMin}<span class="stay" data-keep="queue" data-text><span class="what">等候</span>{durText(sel.queueMin)}</span>{/if}
                </div>
            {/if}
        {/if}
    </div>

    {#each sections as s (sectionPrefix + ":" + s.key)}
        {@const dropKind = canDrop && "kind" in s ? s.kind : undefined}
        <section data-keep={s.key} data-part={dropKind} use:dropList={dropKind ? setSlot(dropKind) : undefined} animate:maybeShift>
            {#if "kind" in s}
                {@render sechead(s.key, s.what)}
                {#if shown[s.key].length || s.slot}
                    <div class="cards">
                        {#each rows[s.key] as r, i (r.id)}
                            {@render card(s.key, s.kind, s.what, r, s.key === "subs" ? shown.subs[i].at : (form?.backups[i]._id ?? i))}
                        {/each}
                        {#if s.slot}<div class="slotwrap" style:height="{s.slot.height}px" use:reveal><TripCard key="part-slot" placeholder slotMode={s.slot.mode} slotLabel={s.slot.label} /></div>{/if}
                    </div>
                {:else if canDrop}
                    <div class="drop">{s.empty}</div>
                {/if}
            {:else if s.key === "info"}
                {@render sechead("info", "資訊")}
                {#if form}
                    {#each form.info as x (x._id)}
                        <div class="line" data-keep={"info:" + x._id} data-edit-part={"info:" + x._id}>
                            <div data-keep={"info-kind:" + x._id} data-text><SelectField {phone} short bind:value={x.k} options={INFO_OPTIONS(x.k)} label="資訊項目" /></div>
                            <div class="fill" data-keep={"info-text:" + x._id} data-text><TextField {phone} keep textSize="body" wrap bind:value={x.v} label="資訊內容" placeholder="內容" /></div>
                            {@render del("info", "資訊", x._id)}
                        </div>
                    {/each}
                {:else}
                    <div class="list">
                        {#each sel.info as x, i (i)}
                            <div class="irow" data-keep={"info:" + i}>
                                <span class="ico" data-keep={"info-kind:" + i} data-text><Icon d={x.icon} size={16} label={x.k} /></span><span data-keep={"info-text:" + i} data-text>{x.v}</span>
                            </div>
                        {/each}
                    </div>
                {/if}
            {:else}
                {@render sechead("notes", "注意事項")}
                {#if form}
                    {#each form.notes as x (x._id)}
                        <div class="line" data-keep={"notes:" + x._id} data-edit-part={"notes:" + x._id}>
                            <div data-keep={"notes-kind:" + x._id} data-text><SelectField {phone} short bind:value={x.kind} options={NOTE_OPTIONS} label="注意事項類別" /></div>
                            <div class="fill" data-keep={"notes-text:" + x._id} data-text><TextField {phone} keep textSize="body" wrap bind:value={x.text} label="注意事項內容" placeholder="內容" /></div>
                            {@render del("notes", "注意事項", x._id)}
                        </div>
                    {/each}
                {:else}
                    <div class="list">
                        {#each sel.notes as x, i (i)}
                            <!-- 標籤和文字置中：文字框切到字的大小，再用 align-items: center -->
                            <div class="tip" data-keep={"notes:" + i}>
                                <div data-keep={"notes-kind:" + i} data-text><Tag label={x.kind} bg={x.bg} size="md" /></div><span class="tiptext" data-keep={"notes-text:" + i} data-text>{x.text}</span>
                            </div>
                        {/each}
                    </div>
                {/if}
            {/if}
        </section>
    {/each}

    {#if form && ((ontoPool && !form.isTransit && !form.isHotel && !form.isStayItem) || (ondelete && !form.isHotel))}
        <div class="footer" class:end={!ontoPool || form.isTransit || form.isHotel || form.isStayItem} data-keep="footer">
            {#if ontoPool && !form.isTransit && !form.isHotel && !form.isStayItem}<Button variant="soft" size={phone ? "md" : "sm"} label="移回景點池" onclick={ontoPool} />{/if}
            {#if ondelete && !form.isHotel}<Button variant="soft" tone="warn" size={phone ? "md" : "sm"} label={form.mode === "pool-edit" ? "刪除地點" : "刪除行程"} onclick={() => void askDelete(selProp?.name || form.name, () => ondelete?.())} />{/if}
        </div>
    {/if}
</div>
{#if phone}<DetailTools phone {form} {onedit} {onsave} {oncancel} {onclose} />{/if}

{#snippet sechead(part: PartName, what: string)}
    <div class="sechead">
        <h3>{what}</h3>
        {#if form}<div data-keep={"add-" + part}><Button variant="soft" size={phone ? "md" : "sm"} label="＋ 新增" onclick={() => add(part)} /></div>{/if}
    </div>
{/snippet}

<!-- 刪除一列：排在輸入框外面；位置一直留著，寬度不變 -->
{#snippet del(part: PartName, what: string, id: number)}
    <span class="del"><IconButton icon={ic.trash} label={"刪除" + what} size={phone ? "md" : "sm"} onclick={() => drop(part, id)} /></span>
{/snippet}

<!-- 子行程、備案：檢視時不能點，所以只有文字、沒有卡片；編輯時是可以點的卡片，點一下原地變形為輸入框區，按「完成」變回卡片。電腦和手機一樣 -->
{#snippet card(part: "subs" | "backups", kind: "sub" | "backup", what: string, r: Row, id: number)}
    {@const key = part + ":" + id}
    <div class="partbox" class:open={opened === key} data-keep={key} data-band data-edit-part={form ? key : undefined} data-land-id={canDrop ? `part-${kind}-${id}` : undefined}>
        {#if form && opened === key}
            <PartFields
                {form}
                {part}
                {id}
                {phone}
                {what}
                keepPrefix={key}
                onclose={() => toggle(key)}
                ondelete={() => dropPart(part, what, id)}
            />
        {:else if !form}
            <TimelineRow row={r} {phone} plain keepPrefix={key} />
        {:else}
            <TripCard
                key={part + ":" + sel.name + ":" + r.id}
                {phone}
                {what}
                shell
                shadow={false}
                cover="none"
                clickEdit
                keepPrefix={key}
                actions={phone}
                row={{ ...r, onPick: () => toggle(key) }}
                onedit={() => toggle(key)}
                askName={form.askName(part, id)}
                ondelete={() => drop(part, id)}
            />
        {/if}
    </div>
{/snippet}

<style>
    .detail :global(.tf) {
        scroll-margin: var(--space-4) 0;
    }
    .detail {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
        --row-pad: var(--space-2) var(--space-3);
        --sub-pad: var(--space-4) var(--space-3);
        --note-shift: 1px;
        --part-bg: var(--fill);
        --tw: 44px;
        /* 欄位和欄位之間，左右和上下都用這個距離 */
        --gap: var(--space-2);
        --box: var(--control-m);
        /* 捲動位置由 settle 處理；--stuck 是留在上面的按鈕的高度 */
        overflow-anchor: none;
        scroll-margin-top: var(--stuck, 0);
    }
    .phone {
        --row-pad: var(--space-3) var(--space-3);
        --note-shift: 1.5px;
        --part-bg: var(--if-light, var(--bg)) var(--if-dark, var(--sub));
        --box: var(--control-l);
    }
    .has-bar,
    .has-edit,
    .has-close {
        --stuck: calc(var(--space-2) + var(--control-s) + var(--space-2));
    }
    .has-bar :global(:is(input, textarea, .tf)) {
        scroll-margin-top: calc(var(--stuck) + var(--space-4));
    }
    .closebar {
        position: sticky;
        top: calc(var(--space-2) - var(--space-4));
        z-index: 4;
        height: 0;
        margin-bottom: calc(var(--space-4) * -1);
        display: flex;
        align-items: flex-start;
        justify-content: flex-end;
        pointer-events: none;
    }
    .editbar {
        position: sticky;
        top: calc(var(--space-2) - var(--space-4));
        z-index: 4;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        margin-bottom: calc(var(--space-2) * -1);
        pointer-events: none;
    }
    .has-edit .tags,
    .has-edit h2,
    .has-close .tags,
    .has-close h2 {
        padding-right: calc(var(--control-s) + var(--space-3));
    }
    .has-edit.has-close .tags,
    .has-edit.has-close h2 {
        padding-right: calc(var(--control-s) * 2 + var(--space-1) + var(--space-3));
    }
    /* 標籤、名稱、時間之間看起來一樣遠：文字的框切到剛好是字的大小，再用同一個間距 */
    .title {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        min-width: 0;
    }
    .editing .title {
        gap: var(--gap);
    }
    .tags {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1);
    }
    h2 {
        margin: 0;
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    /* 上面沒有標籤時，補回切掉的空白 */
    h2:first-child {
        margin-top: calc((var(--line-h3) - 1cap) / 2);
    }
    .phone h2 {
        font-size: var(--text-h2);
        line-height: var(--line-h2);
    }
    .flightmeta {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--space-1);
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink2);
    }
    .endpoint {
        white-space: nowrap;
        text-box: trim-both cap alphabetic;
    }
    .flightmeta .sep,
    .flightmeta .arrow {
        color: var(--ink2);
    }
    /* 時間：橫線兩邊的距離相同，停留時間再遠一點 */
    .range {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: var(--space-2) var(--space-1);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-variant-numeric: tabular-nums;
    }
    .range > span {
        white-space: nowrap;
        text-box: trim-both cap alphabetic;
    }
    .stay {
        margin-left: var(--space-2);
    }
    /* 沒有時間時（景點池），停留時間在最前面 */
    .stay:first-child {
        margin-left: 0;
    }
    .unit {
        margin-left: var(--space-1);
        color: var(--ink2);
    }
    .what {
        margin-right: var(--space-1);
        color: var(--ink2);
    }
    .fixed {
        color: var(--accent-text);
        font-weight: var(--bold);
    }
    /* 班機延誤：和行程列一樣，原定的時間畫掉，後面是延誤後的時間 */
    .old {
        font-weight: var(--regular);
        color: var(--ink2);
        text-decoration: line-through;
    }
    .late {
        margin-left: var(--space-1);
        font-weight: var(--bold);
        color: var(--warn);
    }
    /* 開始、結束、停留：三欄，每個框一樣大 */
    .cells {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--gap);
    }
    .cell {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .tgroup {
        display: flex;
        flex-direction: column;
        gap: var(--gap);
        min-width: 0;
    }
    /* 預約自己一列：保留時間占滿按鈕右邊的寬度；預留保留時間的高度並垂直置中，切換時下方不跳動 */
    .bookrow {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        min-height: calc(var(--line-xs) + var(--space-1) + var(--box));
        gap: var(--gap);
    }
    .book {
        display: flex;
        align-items: center;
        flex: none;
    }
    .hold {
        flex: 1;
    }
    /* 分類和優先度、日期和等候時間：各占一半 */
    .two {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    /* 機場代碼／名稱和航廈／月台：右邊固定寬度，左邊留夠空間避免提示文字換行 */
    .airport {
        grid-template-columns: minmax(0, 1fr) 104px;
    }
    .lbl {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    section {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .editing section {
        gap: var(--gap);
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
    /* 子行程、備案：檢視時是一般的清單，編輯時是一張一張分開的行程卡（TripCard） */
    .cards,
    .partbox {
        display: flex;
        flex-direction: column;
        gap: var(--gap);
    }
    /* 卡片底色由外框畫：切換檢視、編輯和打開欄位時底色淡入淡出，文字的左右位置不變。
       手機的面板是白色，卡片用頁面的灰底，裡面的欄位再換一階（PartFields） */
    .partbox {
        border-radius: var(--radius-m);
        transition: background-color calc(0.35s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .editing .partbox {
        background: var(--part-bg);
    }
    .editing .partbox :global(:is(.row, .pen)) {
        background: color-mix(in srgb, transparent, var(--tint-ink) var(--tint, 0%));
    }
    @media (prefers-reduced-motion: reduce) {
        .partbox {
            transition: none;
        }
    }
    /* 檢視時卡片不能點，也沒有滑過和按下的樣子 */
    .detail:not(.editing) .cards {
        pointer-events: none;
    }
    /* 放的位置：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotwrap {
        display: grid;
    }
    /* 拖移時捲到放的位置或新的卡片：和捲動區塊的邊留一點距離 */
    .cards > .slotwrap,
    .cards > .partbox {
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
    /* 檢視時的資訊、注意事項：不能點，所以沒有底色和圓角 */
    .list {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
    }
    .irow {
        display: grid;
        grid-template-columns: 16px minmax(0, 1fr);
        gap: var(--space-2);
        align-items: start;
        padding: var(--row-pad);
    }
    .ico {
        display: flex;
        margin-top: var(--space-1);
        color: var(--ink2);
    }
    .tip {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: var(--sub-pad);
    }
    .tiptext {
        min-width: 0;
        text-box: trim-both cap alphabetic;
    }
    /* 編輯時的資訊、注意事項：左邊是種類，中間是內容，刪除按鈕排在輸入框外面；位置一直留著，寬度不變 */
    .line {
        display: flex;
        align-items: flex-start;
        gap: var(--gap);
    }
    .fill {
        flex: 1;
        min-width: 0;
    }
    .del {
        flex: none;
        width: var(--control-s);
        height: var(--box);
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .phone .del {
        width: var(--box);
    }
    .footer {
        display: flex;
        justify-content: space-between;
    }
    .footer.end {
        justify-content: flex-end;
    }
</style>
