<script lang="ts">
    import { dragHandle } from "svelte-dnd-action";
    import { useTrip, useUI } from "../lib/context";
    import { swapAlternative, updateItem } from "../lib/ops";
    import { formatDuration, formatTime, epochToZoned, DAY_MIN } from "../lib/time";
    import { CATEGORY_LABEL, TIP_LABEL } from "../lib/schema";
    import { mapsPlaceUrl } from "../lib/links";
    import { expenseTotal, formatMoney } from "../lib/split";
    import { clock } from "../lib/now.svelte";
    import type { TimedSlot } from "../lib/timeline";

    let { slot, date, current = false }: { slot: TimedSlot; date: string; current?: boolean } = $props();
    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    const item = $derived(slot.item);
    const place = $derived(slot.place);
    const places = $derived(new Map(data.places.map((p) => [p.id, p])));
    const alts = $derived((item.alternatives ?? []).map((id) => places.get(id)).filter((p) => !!p));
    const tips = $derived(place?.tips ?? []);
    const editors = $derived(store.peers.filter((p) => p.item === item.id));
    const spent = $derived(data.expenses.filter((e) => e.item === item.id));
    const icon: Record<string, string> = { sight: "🏛", food: "🍜", shop: "🛍", hotel: "🏨", transport: "🚉", other: "📌" };
    const kindIcon = $derived(item.kind === "checkin" ? "🛎" : item.kind === "checkout" ? "🧳" : icon[place?.category ?? "other"]);
    let showAlts = $state(false);
    let showTips = $state(false);

    function done() {
        const z = epochToZoned(clock.now, slot.timezone);
        let m = Math.round(z.minutes);
        if (z.date > date) m += DAY_MIN;
        const hh = formatTime(m, false);
        store.run(updateItem, date, item.id, { actualEnd: hh }, `「${slot.label}」${hh} 結束`);
        // 比預定早結束：打開加碼選項
        if (m < slot.end - 5) ui.early = { date, id: item.id };
    }
</script>

<article class="item card" class:current class:skipped={slot.skipped} class:conflict={slot.conflicts.length} style:--peer={editors[0]?.color}>
    <div class="time" class:fixed={slot.fixed}>
        <span class="t1">{formatTime(slot.begin)}</span>
        <span class="t2">{formatTime(slot.end)}</span>
        {#if slot.fixed}<span class="pin" title="固定時間">📌</span>{/if}
    </div>
    <div class="main">
        <div class="spread top">
            <button class="name linkish" onclick={() => (ui.editItem = { date, id: item.id })} title="編輯">
                <span aria-hidden="true">{kindIcon}</span>
                {slot.label}
            </button>
            {#if !store.readonly}
                <span class="handle" use:dragHandle aria-label={`拖曳 ${slot.label}`} title="拖曳排序">⠿</span>
            {/if}
        </div>
        <div class="chips">
            {#if slot.leadTime && !slot.skipped}<span class="chip accent">{formatTime(slot.arrive)} 抵達（提前 {formatDuration(slot.leadTime)}）</span>{/if}
            {#if slot.queue && !slot.fixed && !slot.skipped}<span class="chip">排隊 {formatDuration(slot.queue)}</span>{/if}
            {#if !slot.skipped && slot.duration && !item.end}<span class="chip">停留 {formatDuration(slot.end - slot.begin)}</span>{/if}
            {#if item.actualEnd}<span class="chip ok">✓ {item.actualEnd} 結束</span>{/if}
            {#if slot.skipped}<span class="chip">已跳過</span>{/if}
            {#if place && !item.kind}<span class="chip">{CATEGORY_LABEL[place.category]}</span>{/if}
            {#each spent as e (e.id)}<span class="chip">💰 {formatMoney(expenseTotal(e), e.currency)}</span>{/each}
            {#each editors as p (p.clientId)}<span class="chip" style:color={p.color}>✎ {p.name}</span>{/each}
        </div>
        {#each slot.conflicts as c}
            <div class="warn-line">⚠ {c.message}</div>
        {/each}
        {#if item.notes}<div class="notes small">{item.notes}</div>{/if}
        <div class="actions row">
            {#if alts.length}
                <button class="mini" onclick={() => (showAlts = !showAlts)} aria-expanded={showAlts}>備案 {alts.length}</button>
            {/if}
            {#if item.ifEarly?.length}
                <button class="mini" onclick={() => (ui.early = { date, id: item.id })}>提早結束可去 {item.ifEarly.length}</button>
            {/if}
            {#if tips.length}
                <button class="mini" onclick={() => (showTips = !showTips)} aria-expanded={showTips}>注意事項 {tips.length}</button>
            {/if}
            {#if place}
                <a class="mini btn" href={mapsPlaceUrl(place)} target="_blank" rel="noopener">地圖 ↗</a>
            {/if}
            {#if current && !store.readonly && !item.actualEnd}
                <button class="mini primary" onclick={done}>已完成</button>
            {/if}
        </div>
        {#if showAlts}
            <ul class="list sub">
                {#each alts as a (a!.id)}
                    <li class="spread">
                        <span>{a!.name}</span>
                        {#if !store.readonly}<button class="mini" onclick={() => store.run(swapAlternative, date, item.id, a!.id)}>換成這個</button>{/if}
                    </li>
                {/each}
            </ul>
        {/if}
        {#if showTips}
            <ul class="list sub">
                {#each tips as t}
                    <li class="small"><span class="chip" class:bad={t.kind === "pitfall"} class:ok={t.kind === "food"}>{TIP_LABEL[t.kind]}</span> {t.text}{#if t.source} <a href={t.source} target="_blank" rel="noopener">來源</a>{/if}</li>
                {/each}
            </ul>
        {/if}
    </div>
</article>

<style>
    .item {
        display: grid;
        grid-template-columns: 50px minmax(0, 1fr);
        gap: 8px;
        padding: 8px 8px 8px 6px;
        margin: 2px 0;
        border-left: 3px solid var(--peer, transparent);
        container-type: inline-size;
    }
    .item.current {
        border-color: var(--now);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--now) 30%, transparent);
    }
    .item.conflict {
        border-left-color: var(--bad);
    }
    .item.skipped {
        opacity: 0.55;
    }
    .item.skipped .name {
        text-decoration: line-through;
    }
    .time {
        display: grid;
        align-content: start;
        justify-items: end;
        font-variant-numeric: tabular-nums;
        line-height: 1.25;
    }
    .t1 {
        font-weight: 700;
        font-size: 0.95rem;
    }
    .t2 {
        font-size: 0.78rem;
        color: var(--ink3);
    }
    .time.fixed .t1 {
        color: var(--accent);
    }
    .pin {
        font-size: 0.7rem;
    }
    .main {
        min-width: 0;
        display: grid;
        gap: 4px;
    }
    .top {
        align-items: flex-start;
    }
    .name {
        color: var(--ink);
        font-weight: 700;
        text-align: left;
        white-space: normal;
        line-height: 1.35;
        display: inline;
    }
    .handle {
        cursor: grab;
        color: var(--ink3);
        padding: 2px 6px;
        font-size: 1.1rem;
        line-height: 1;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
    }
    @media (pointer: coarse) {
        .handle {
            padding: 8px 10px;
            margin: -8px -6px 0 0;
        }
    }
    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .warn-line {
        color: var(--bad);
        font-size: 0.82rem;
    }
    .notes {
        color: var(--ink2);
        white-space: pre-wrap;
    }
    .actions {
        gap: 4px;
    }
    .mini {
        font-size: 0.78rem;
        min-height: 28px;
        padding: 2px 8px;
        border-radius: 8px;
    }
    @media (pointer: coarse) {
        .mini {
            min-height: 36px;
        }
    }
    .sub {
        display: grid;
        gap: 4px;
        padding: 6px 8px;
        background: var(--sub);
        border-radius: 8px;
    }
    /* 欄寬很窄時（例如一次放很多天），時間改放在名稱上面 */
    @container (max-width: 240px) {
        .actions .mini:not(.primary) {
            display: none;
        }
    }
</style>
