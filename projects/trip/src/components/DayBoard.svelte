<script lang="ts">
    import { useTrip, useUI } from "../lib/context";
    import { daysThatFit, layout } from "../lib/layout.svelte";
    import { formatDate } from "../lib/time";
    import { refreshTravel } from "../lib/routes";
    import type { NowState, TimedDay } from "../lib/timeline";
    import DayColumn from "./DayColumn.svelte";
    import MapPanel from "./MapPanel.svelte";

    let { timeline, now }: { timeline: TimedDay[]; now?: NowState } = $props();
    const store = useTrip();
    const ui = useUI();

    let width = $state(800);
    const dates = $derived(timeline.map((d) => d.schedule.date));
    const count = $derived(layout.phone ? 1 : daysThatFit(width - 16, dates.length));
    const startIndex = $derived(Math.max(0, Math.min(dates.indexOf(ui.day ?? dates[0]), dates.length - count)));
    const visible = $derived(timeline.slice(startIndex, startIndex + count));
    const data = $derived(store.data!);
    const outside = $derived(dates.filter((d) => d < data.trip.start || d > data.trip.end));

    // 交通時間：資料改變後稍等一下再計算（避免拖曳時一直呼叫）
    $effect(() => {
        const d = store.data;
        if (!d || store.readonly) return;
        const t = setTimeout(() => refreshTravel(store, d), 600);
        return () => clearTimeout(t);
    });

    function go(delta: number) {
        const i = Math.max(0, Math.min(dates.length - 1, dates.indexOf(ui.day ?? dates[0]) + delta));
        ui.pickDay(dates[i]);
    }

    // 手機：左右滑動切換日期（只在明顯是水平滑動時）
    let sx = 0;
    let sy = 0;
    function touchStart(e: TouchEvent) {
        sx = e.touches[0].clientX;
        sy = e.touches[0].clientY;
    }
    function touchEnd(e: TouchEvent) {
        if ((e.target as HTMLElement).closest("[data-no-swipe]")) return;
        const dx = e.changedTouches[0].clientX - sx;
        const dy = e.changedTouches[0].clientY - sy;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8) go(dx < 0 ? 1 : -1);
    }

    let chips: HTMLElement;
    $effect(() => {
        ui.day;
        chips?.querySelector<HTMLElement>("[aria-current='date']")?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    });
</script>

<div class="board" bind:clientWidth={width}>
    <nav class="days" aria-label="日期">
        <button class="ghost icon" onclick={() => go(-count)} disabled={startIndex === 0} aria-label="前一天">‹</button>
        <div class="chips scroll" bind:this={chips}>
            {#each dates as d, i (d)}
                <button
                    class="day-chip"
                    class:in-view={i >= startIndex && i < startIndex + count}
                    class:today={now?.inTrip && now.today === d}
                    aria-current={d === ui.day ? "date" : undefined}
                    onclick={() => ui.pickDay(d)}>
                    <span class="n">D{i + 1}</span>
                    <span>{formatDate(d)}</span>
                </button>
            {/each}
        </div>
        <button class="ghost icon" onclick={() => go(count)} disabled={startIndex + count >= dates.length} aria-label="後一天">›</button>
        {#if now?.inTrip && ui.day !== now.today}
            <button class="now-btn" onclick={() => { ui.manualAt = 0; ui.day = now!.today; }}>回到現在</button>
        {/if}
    </nav>
    {#if outside.length}
        <p class="note warn small out">{outside.join("、")} 不在行程日期內（{data.trip.start} ～ {data.trip.end}）。可以在「更多 → 行程設定」調整日期，或刪除這些天。</p>
    {/if}
    <div class="cols" class:land={layout.mode === "phone-land"} ontouchstart={touchStart} ontouchend={touchEnd} style:--count={count}>
        {#if layout.mode === "phone-land"}
            <div class="land-map"><MapPanel {timeline} /></div>
        {/if}
        {#each visible as day (day.schedule.date)}
            <DayColumn {day} index={dates.indexOf(day.schedule.date)} {now} />
        {/each}
    </div>
</div>

<style>
    .board {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }
    .days {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 6px calc(8px + var(--safe-right)) 6px calc(8px + var(--safe-left));
        border-bottom: 1px solid var(--sep2);
        flex: none;
    }
    .chips {
        display: flex;
        gap: 6px;
        flex: 1;
        overflow-x: auto;
        scrollbar-width: none;
        padding: 2px;
    }
    .chips::-webkit-scrollbar {
        display: none;
    }
    .day-chip {
        flex: none;
        display: grid;
        gap: 0;
        line-height: 1.2;
        font-size: 0.8rem;
        padding: 4px 10px;
        min-height: 40px;
        border-radius: 10px;
        background: transparent;
        border-color: transparent;
        color: var(--ink2);
    }
    .day-chip .n {
        font-weight: 700;
        font-size: 0.72rem;
        color: var(--ink3);
    }
    .day-chip.in-view {
        background: var(--sub);
        color: var(--ink);
    }
    .day-chip[aria-current="date"] {
        background: var(--accent-soft);
        color: var(--accent);
        border-color: var(--accent);
    }
    .day-chip.today .n {
        color: var(--now);
    }
    .now-btn {
        font-size: 0.8rem;
        color: var(--now);
        border-color: var(--now);
    }
    .out {
        margin: 8px 12px 0;
    }
    .cols {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: repeat(var(--count), minmax(0, 1fr));
        gap: 0;
    }
    .cols.land {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .land-map {
        min-height: 0;
        display: flex;
        border-right: 1px solid var(--sep2);
    }
</style>
