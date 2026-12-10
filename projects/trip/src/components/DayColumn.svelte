<script lang="ts">
    import { dragHandleZone, TRIGGERS, type DndEvent } from "svelte-dnd-action";
    import { flip } from "svelte/animate";
    import { useTrip, useUI } from "../lib/context";
    import { addItem, moveItem, reorderDay, updateDay, setUnscheduled } from "../lib/ops";
    import { nightStay } from "../lib/stays";
    import { formatDate, formatTime, formatDuration, parseTime } from "../lib/time";
    import { dayRouteUrl } from "../lib/links";
    import type { NowState, TimedDay, TimedSlot } from "../lib/timeline";
    import ItemCard from "./ItemCard.svelte";
    import TravelRow from "./TravelRow.svelte";

    let { day, index, now }: { day: TimedDay; index: number; now?: NowState } = $props();
    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    const date = $derived(day.schedule.date);
    const dayData = $derived(data.days.find((d) => d.date === date)!);
    const places = $derived(new Map(data.places.map((p) => [p.id, p])));
    const stay = $derived(nightStay(data, date));
    const stayPlace = $derived(stay ? places.get(stay.place) : undefined);
    const lastDay = $derived(date >= data.trip.end);
    const isToday = $derived(!!now?.inTrip && now.today === date);

    type Row = { id: string; slot?: TimedSlot; poolPlace?: string };
    let rows = $state<Row[]>([]);
    let dragging = $state(false);
    $effect(() => {
        const next = day.slots.map((s) => ({ id: s.item.id, slot: s }));
        if (!dragging) rows = next;
    });

    function consider(e: CustomEvent<DndEvent<Row>>) {
        dragging = true;
        rows = e.detail.items;
    }
    function finalize(e: CustomEvent<DndEvent<Row>>) {
        rows = e.detail.items;
        dragging = false;
        const { trigger, id } = e.detail.info;
        if (trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
        const ids = rows.map((r) => r.id);
        const pos = ids.indexOf(id);
        if (id.startsWith("pool:")) {
            store.run(addItem, date, { place: id.slice(5) }, pos);
            return;
        }
        const mine = dayData.items.some((i) => i.id === id);
        if (mine) store.run(reorderDay, date, ids.filter((x) => !x.startsWith("pool:")));
        else {
            const from = data.days.find((d) => d.items.some((i) => i.id === id));
            if (from) store.run(moveItem, from.date, id, date, pos);
        }
    }

    // 「現在」線的位置：插在第一個還沒開始的項目前面
    const nowIndex = $derived.by(() => {
        if (!isToday || !now) return -1;
        const i = day.slots.findIndex((s) => !s.skipped && s.endAt > now.now);
        return i < 0 ? day.slots.length : i;
    });
    const nowCurrent = $derived(isToday && now?.current?.date === date ? now.current : undefined);

    const routeUrl = $derived.by(() => {
        const stops = [day.schedule.startPlace, ...day.slots.filter((s) => !s.skipped).map((s) => s.place)].filter((p) => !!p);
        return dayRouteUrl(stops as never);
    });

    const unscheduled = $derived((dayData.unscheduled ?? []).map((id) => places.get(id)).filter((p) => !!p));
    const totalTravel = $derived(day.slots.reduce((a, s) => a + (s.skipped ? 0 : s.travel), 0));
    const conflicts = $derived(day.slots.reduce((a, s) => a + s.conflicts.length, 0));

    let editingStart = $state(false);
    let listEl: HTMLElement;
    $effect(() => {
        // 旅途中自動捲到目前的項目
        if (!isToday || Date.now() - ui.manualAt < 3 * 60_000) return;
        const target = listEl?.querySelector<HTMLElement>(".now-line, .current");
        target?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
</script>

<section class="col" aria-label={`第 ${index + 1} 天 ${date}`}>
    <header class="head">
        <div class="spread">
            <h2>
                <span class="dn">Day {index + 1}</span>
                {formatDate(date)}
                {#if isToday}<span class="chip bad">今天</span>{/if}
            </h2>
            <div class="row">
                {#if routeUrl}<a class="btn ghost small" href={routeUrl} target="_blank" rel="noopener" title="在 Google Maps 開啟這天的路線">路線 ↗</a>{/if}
            </div>
        </div>
        {#if dayData.title}<div class="small">{dayData.title}</div>{/if}
        <div class="meta row small muted">
            {#if editingStart && !store.readonly}
                <input
                    type="time"
                    class="start-input"
                    value={dayData.startTime ?? data.trip.dayStart}
                    onchange={(e) => {
                        store.run(updateDay, date, { startTime: (e.target as HTMLInputElement).value || null });
                        editingStart = false;
                    }}
                    onblur={() => (editingStart = false)}
                />
            {:else}
                <button class="linkish" onclick={() => (editingStart = true)} disabled={store.readonly} title="這天的出門時間">出門 {dayData.startTime ?? data.trip.dayStart}</button>
            {/if}
            {#if totalTravel}<span>・交通 {formatDuration(totalTravel)}</span>{/if}
            {#if day.slots.length}<span>・結束 {formatTime(day.schedule.end)}</span>{/if}
            {#if conflicts}<span class="chip bad">{conflicts} 個衝突</span>{/if}
        </div>
        {#if day.schedule.startPlace}
            <div class="tiny faint">從 {day.schedule.startPlace.name} 出發</div>
        {/if}
    </header>

    <div class="body scroll" bind:this={listEl} data-no-swipe-y>
        <ol
            class="list items"
            use:dragHandleZone={{ items: rows, type: "items", flipDurationMs: 150, dropTargetStyle: { outline: "2px dashed var(--accent)", outlineOffset: "-4px", borderRadius: "12px" }, dragDisabled: store.readonly }}
            onconsider={consider}
            onfinalize={finalize}
        >
            {#each rows as row, i (row.id)}
                <li animate:flip={{ duration: 150 }} class="li">
                    {#if i === nowIndex && !dragging}
                        <div class="now-line"><span>現在 {formatTime(now?.minutes)}</span></div>
                    {/if}
                    {#if row.slot}
                        {#if row.slot.travel || row.slot.from}
                            <TravelRow slot={row.slot} {date} />
                        {/if}
                        {#if row.slot.fixed && row.slot.gap > 0 && i > 0}
                            <div class="gap small">空檔 {formatDuration(row.slot.gap)}</div>
                        {/if}
                        <ItemCard slot={row.slot} {date} current={nowCurrent?.item.id === row.id} />
                    {:else}
                        <div class="card pool-ghost">加入這裡</div>
                    {/if}
                </li>
            {/each}
        </ol>
        {#if nowIndex === day.slots.length && day.slots.length}
            <div class="now-line"><span>現在 {formatTime(now?.minutes)}・今天的行程結束了</span></div>
        {/if}
        {#if !day.slots.length}
            <p class="empty">這天還沒有行程。<br />{store.readonly ? "" : "從景點池拖過來，或按下面的按鈕加入。"}</p>
        {/if}

        {#if !store.readonly}
            <div class="add row">
                <button class="grow" onclick={() => (ui.addTo = { date })}>＋ 加入行程</button>
            </div>
        {/if}

        {#if unscheduled.length || !store.readonly}
            <div class="unsched">
                <div class="section-title">想去但還沒排時間</div>
                <div class="row">
                    {#each unscheduled as p (p!.id)}
                        <span class="chip">
                            <button class="linkish" disabled={store.readonly} onclick={() => store.run(addItem, date, { place: p!.id })} title="排入這天">{p!.name} ＋</button>
                            {#if !store.readonly}
                                <button class="linkish x" aria-label={`移除 ${p!.name}`} onclick={() => store.run(setUnscheduled, date, (dayData.unscheduled ?? []).filter((x) => x !== p!.id))}>✕</button>
                            {/if}
                        </span>
                    {/each}
                    {#if !unscheduled.length}<span class="tiny faint">在景點池按「這天想去」加入。</span>{/if}
                </div>
            </div>
        {/if}

        <div class="night small">
            {#if stayPlace}
                🏨 今晚住 <button class="linkish" onclick={() => (ui.editPlace = stayPlace!.id)}>{stayPlace.name}</button>
            {:else if !lastDay}
                <span class="chip warn">今晚還沒有安排住宿</span>
            {/if}
        </div>

        {#if dayData.notes}
            <div class="note small notes">{dayData.notes}</div>
        {/if}
    </div>
</section>

<style>
    .col {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        border-right: 1px solid var(--sep2);
    }
    .col:last-child {
        border-right: none;
    }
    .head {
        padding: 10px 12px 8px;
        border-bottom: 1px solid var(--sep2);
        background: var(--panel);
        flex: none;
    }
    h2 {
        font-size: 1rem;
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .dn {
        color: var(--ink3);
        font-size: 0.8rem;
    }
    .meta {
        gap: 4px;
        margin-top: 2px;
    }
    .start-input {
        width: auto;
        min-height: 32px;
        padding: 2px 6px;
    }
    .body {
        flex: 1;
        padding: 8px 10px calc(24px + var(--safe-bottom));
    }
    .items {
        display: grid;
        gap: 0;
        min-height: 40px;
        padding-bottom: 4px;
    }
    .li {
        display: grid;
        gap: 0;
    }
    .gap {
        color: var(--ok);
        padding: 2px 0 2px 58px;
    }
    .now-line {
        position: relative;
        height: 22px;
        display: flex;
        align-items: center;
    }
    .now-line::before {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        top: 50%;
        border-top: 2px solid var(--now);
    }
    .now-line span {
        position: relative;
        background: var(--now);
        color: #fff;
        font-size: 0.72rem;
        font-weight: 700;
        padding: 1px 8px;
        border-radius: 999px;
        margin-left: 4px;
    }
    .add {
        margin: 8px 0 4px;
    }
    .unsched {
        margin-top: 12px;
    }
    .night {
        margin-top: 12px;
        color: var(--ink2);
    }
    .notes {
        margin-top: 10px;
        white-space: pre-wrap;
    }
    .pool-ghost {
        padding: 12px;
        text-align: center;
        color: var(--accent);
    }
    :global(.linkish) {
        border: none;
        background: none;
        padding: 0;
        min-height: 0;
        color: var(--accent);
        font: inherit;
        cursor: pointer;
    }
    :global(.linkish:disabled) {
        color: inherit;
        opacity: 1;
        cursor: default;
    }
    .x {
        color: var(--ink3);
        margin-left: 2px;
    }
</style>
