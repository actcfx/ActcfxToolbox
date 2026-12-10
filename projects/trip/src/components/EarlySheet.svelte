<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import { useTrip } from "../lib/context";
    import { addItem, updateItem } from "../lib/ops";
    import { earlyOptions } from "../lib/schedule";
    import { epochToZoned, formatDuration, formatTime, parseTime, DAY_MIN } from "../lib/time";
    import type { TimedDay } from "../lib/timeline";

    let { date, id, timeline, now, onclose }: { date: string; id: string; timeline: TimedDay[]; now: number; onclose: () => void } = $props();
    const store = useTrip();
    const data = $derived(store.data!);
    const day = $derived(timeline.find((d) => d.schedule.date === date));
    const index = $derived(day?.slots.findIndex((s) => s.item.id === id) ?? -1);
    const slot = $derived(day?.slots[index]);

    // 預設的實際結束時間：已經記錄的 actualEnd，否則是現在（如果是今天），否則是預定結束前 30 分
    const z = epochToZoned(now, day?.schedule.timezone ?? data.trip.timezone);
    let endText = $state(
        slot?.item.actualEnd ?? (z.date === date ? formatTime(Math.round(z.minutes), false) : formatTime((slot?.end ?? 600) - 30, false)),
    );
    const endMin = $derived.by(() => {
        let m = parseTime(endText) ?? slot?.end ?? 0;
        if (slot && m < slot.begin - DAY_MIN / 2) m += DAY_MIN;
        return m;
    });
    const result = $derived(day && index >= 0 ? earlyOptions(data, day.schedule, index, endMin) : undefined);

    function pick(placeId: string, duration: number) {
        if (!slot) return;
        if (!slot.item.actualEnd) store.run(updateItem, date, id, { actualEnd: endText }, `「${slot.label}」${endText} 結束`);
        store.run(addItem, date, { place: placeId, duration }, index + 1, `提早結束，加碼「${data.places.find((p) => p.id === placeId)?.name}」`);
        onclose();
    }
</script>

<Sheet title={`提早結束：${slot?.label ?? ""}`} {onclose}>
    {#if !slot || !result}
        <p class="empty">找不到這個項目。</p>
    {:else}
        <div class="stack">
            <label class="inline">實際結束時間 <input type="time" bind:value={endText} style="width: 8em" /></label>
            <p class="note" class:ok={result.available > 0}>
                {#if result.available === Infinity}
                    後面沒有其他行程，時間很充裕。
                {:else if result.available > 0}
                    到{result.next ? `下一站「${result.next.label}」` : "今天結束"}之前多出 <strong>{formatDuration(result.available)}</strong>。
                {:else}
                    沒有多出時間（比預定晚 {formatDuration(-result.available)}）。
                {/if}
            </p>
            {#if result.options.length}
                <div class="section-title">{result.options[0]?.fromPool ? "景點池裡附近的地點" : "提早結束可以去"}</div>
                <ul class="list opts">
                    {#each result.options as o (o.place.id)}
                        <li class="card opt" class:no={!o.fits}>
                            <div class="grow">
                                <div class="name">{o.place.name}</div>
                                <div class="tiny muted">停留 {formatDuration(o.duration)}・加上來回交通共需 {formatDuration(o.need)}（估計）</div>
                            </div>
                            {#if o.fits}<span class="chip ok">來得及</span>{:else}<span class="chip warn">時間不夠</span>{/if}
                            {#if !store.readonly}<button onclick={() => pick(o.place.id, o.duration)}>加入</button>{/if}
                        </li>
                    {/each}
                </ul>
            {:else}
                <p class="empty">沒有可以推薦的地點。可以在項目的「提早結束可以去」加入候選地點。</p>
            {/if}
            <p class="tiny faint">交通時間依直線距離估計，實際以導航為準。</p>
        </div>
    {/if}
</Sheet>

<style>
    .opts {
        display: grid;
        gap: 6px;
    }
    .opt {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
    }
    .opt.no {
        opacity: 0.7;
    }
    .name {
        font-weight: 600;
    }
</style>
