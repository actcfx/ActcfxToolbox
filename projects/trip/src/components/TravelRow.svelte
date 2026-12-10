<script lang="ts">
    import { useTrip } from "../lib/context";
    import { setTravel } from "../lib/ops";
    import { MODE_LABEL, TravelMode, type Travel } from "../lib/schema";
    import { formatDuration, formatTime } from "../lib/time";
    import { directionsUrl } from "../lib/links";
    import { isEstimate } from "../lib/routes";
    import type { TimedSlot } from "../lib/timeline";

    let { slot, date }: { slot: TimedSlot; date: string } = $props();
    const store = useTrip();
    const t = $derived(slot.item.travel);
    const mode = $derived(t?.mode ?? "transit");
    const icon: Record<string, string> = { walk: "🚶", transit: "🚃", drive: "🚗", bicycle: "🚲", flight: "✈️", other: "➜" };
    let open = $state(false);
    let minutes = $state(0);

    function save(next: Travel) {
        store.run(setTravel, date, slot.item.id, next, `修改到「${slot.label}」的交通`);
    }
</script>

<div class="travel small">
    <button class="linkish line" onclick={() => { minutes = t?.minutes ?? slot.travel; open = !open; }} aria-expanded={open} disabled={store.readonly}>
        <span aria-hidden="true">{icon[mode]}</span>
        {MODE_LABEL[mode]} {slot.travel ? formatDuration(slot.travel) : "—"}
        {#if isEstimate(t)}<span class="faint">（估計）</span>{/if}
        {#if slot.travel}<span class="faint">・{formatTime(slot.depart)} 出發</span>{/if}
    </button>
    {#if slot.place && slot.from}
        <a class="faint" href={directionsUrl(slot.from, slot.place, mode)} target="_blank" rel="noopener" title="Google Maps 導航">導航 ↗</a>
    {/if}
</div>
{#if open && !store.readonly}
    <div class="edit">
        <div class="seg modes">
            {#each TravelMode.options as m}
                <button aria-pressed={mode === m} onclick={() => save({ ...t, mode: m, auto: t?.auto ?? true, key: undefined, minutes: t?.auto === false ? t.minutes : undefined })} title={MODE_LABEL[m]}>{icon[m]}</button>
            {/each}
        </div>
        <div class="row">
            <label class="inline small">分鐘 <input type="number" min="0" inputmode="numeric" bind:value={minutes} style="width: 6em" /></label>
            <button class="mini" onclick={() => { save({ ...t, mode, minutes: Number(minutes) || 0, auto: false }); open = false; }}>手動設定</button>
            <button class="mini" onclick={() => { save({ mode, auto: true }); open = false; }}>自動計算</button>
        </div>
        <p class="tiny faint">自動計算：共用的行程會用 Google 路線規劃；其他情況依直線距離估計。</p>
    </div>
{/if}

<style>
    .travel {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 2px 0 2px 58px;
        color: var(--ink2);
        position: relative;
    }
    .travel::before {
        content: "";
        position: absolute;
        left: 30px;
        top: 0;
        bottom: 0;
        border-left: 2px dotted var(--sep);
    }
    .line {
        color: var(--ink2);
        text-align: left;
        white-space: normal;
    }
    .travel a {
        text-decoration: none;
        white-space: nowrap;
    }
    .edit {
        margin: 2px 0 6px 58px;
        padding: 8px;
        background: var(--sub);
        border-radius: 10px;
        display: grid;
        gap: 6px;
    }
    .modes button {
        font-size: 1rem;
    }
    .mini {
        font-size: 0.8rem;
        min-height: 32px;
        padding: 2px 8px;
    }
    input {
        min-height: 32px;
        padding: 2px 6px;
    }
</style>
