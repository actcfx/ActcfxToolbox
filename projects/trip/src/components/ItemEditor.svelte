<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import { useTrip, useUI } from "../lib/context";
    import { moveItem, removeItem, updateItem } from "../lib/ops";
    import type { Item, Reminder } from "../lib/schema";
    import { formatDate, formatDuration, formatTime } from "../lib/time";
    import { allTimezones } from "../lib/options";
    import type { TimedDay } from "../lib/timeline";

    let { date, id, timeline, onclose }: { date: string; id: string; timeline: TimedDay[]; onclose: () => void } = $props();
    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    const original = $derived(data.days.find((d) => d.date === date)?.items.find((i) => i.id === id));
    const slot = $derived(timeline.find((d) => d.schedule.date === date)?.slots.find((s) => s.item.id === id));
    const ro = store.readonly;

    // 表單用的副本；數字欄位空白代表「用地點的預設值」
    const src = data.days.find((d) => d.date === date)?.items.find((i) => i.id === id);
    let f = $state({
        place: src?.place ?? "",
        title: src?.title ?? "",
        fixed: !!src?.start,
        start: src?.start ?? slot?.begin !== undefined ? formatTime(slot?.begin ?? 540, false) : "09:00",
        end: src?.end ?? "",
        endTimezone: src?.endTimezone ?? "",
        duration: src?.duration?.toString() ?? "",
        leadTime: src?.leadTime?.toString() ?? "",
        queue: src?.queue?.toString() ?? "",
        earliest: src?.window?.earliest ?? "",
        latest: src?.window?.latest ?? "",
        alternatives: [...(src?.alternatives ?? [])],
        ifEarly: (src?.ifEarly ?? []).map((o) => ({ ...o })),
        reminders: (src?.reminders ?? []).map((r) => ({ ...r })) as Reminder[],
        notes: src?.notes ?? "",
        skipped: !!src?.skipped,
        actualEnd: src?.actualEnd ?? "",
        moveTo: date,
    });
    if (src?.start) f.start = src.start;

    const place = $derived(data.places.find((p) => p.id === f.place));
    const isStay = !!src?.kind;
    const num = (s: string) => (s.trim() === "" ? null : Math.max(0, Math.round(Number(s))));
    const pool = $derived(data.places.filter((p) => p.id !== f.place));
    const timezones = allTimezones();

    function save() {
        if (!original) return onclose();
        const window = f.earliest || f.latest ? { ...(f.earliest ? { earliest: f.earliest } : {}), ...(f.latest ? { latest: f.latest } : {}) } : null;
        const patch: { [K in keyof Item]?: Item[K] | null } = {
            notes: f.notes.trim() || null,
            reminders: f.reminders.filter((r) => r.text.trim()).length ? f.reminders.filter((r) => r.text.trim()) : null,
            actualEnd: f.actualEnd || null,
        };
        if (!isStay) {
            Object.assign(patch, {
                place: f.place || null,
                title: f.title.trim() || null,
                start: f.fixed ? f.start : null,
                end: f.end || null,
                endTimezone: f.end && f.endTimezone ? f.endTimezone : null,
                duration: num(f.duration),
                leadTime: num(f.leadTime),
                queue: num(f.queue),
                window,
                alternatives: f.alternatives.length ? f.alternatives : null,
                ifEarly: f.ifEarly.length ? f.ifEarly : null,
                skipped: f.skipped || null,
            });
            if (!f.place && !f.title.trim()) patch.title = "（未命名）";
        }
        store.run(updateItem, date, id, patch);
        if (f.moveTo !== date) store.run(moveItem, date, id, f.moveTo, 999);
        onclose();
    }

    function remove() {
        if (!confirm(`刪除「${slot?.label ?? "這個項目"}」？`)) return;
        store.run(removeItem, date, id);
        onclose();
    }

    function toggle(list: string[], v: string) {
        const i = list.indexOf(v);
        if (i >= 0) list.splice(i, 1);
        else list.push(v);
    }
</script>

<Sheet title={slot?.label ?? "項目"} {onclose}>
    {#if !original}
        <p class="empty">這個項目已經被刪除或移走了。</p>
    {:else}
        <fieldset class="stack" disabled={ro}>
            {#if slot}
                <div class="note small summary">
                    {formatDate(date)}・{#if slot.travel}{formatTime(slot.depart)} 出發，{/if}{formatTime(slot.arrive)} 抵達{#if slot.queue && !slot.fixed}，排隊 {formatDuration(slot.queue)}{/if}，{formatTime(slot.begin)} ～ {formatTime(slot.end)}
                </div>
            {/if}
            {#if isStay}
                <p class="note small">這是依住宿設定自動產生的{src?.kind === "checkin" ? "入住" : "退房"}項目。時間和飯店請到「住宿」修改。</p>
            {:else}
                <div class="field-row">
                    <label
                        >地點
                        <select bind:value={f.place}>
                            <option value="">（不指定地點）</option>
                            {#each data.places as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
                        </select>
                    </label>
                    <label>標題（選填） <input bind:value={f.title} placeholder={place?.name ?? "例如：午餐"} /></label>
                </div>
                {#if place}
                    <button class="linkish small" onclick={() => (ui.editPlace = place!.id)}>編輯地點「{place.name}」（停留時間、營業時間、注意事項）</button>
                {/if}

                <label class="inline"><input type="checkbox" bind:checked={f.fixed} /> 固定時間（例如訂位、班機、門票場次）</label>
                {#if f.fixed}
                    <div class="field-row">
                        <label>開始 <input type="time" bind:value={f.start} /></label>
                        <label>結束（選填） <input type="time" bind:value={f.end} /></label>
                    </div>
                    {#if f.end}
                        <label
                            >結束時間的時區（跨時區的班機才需要）
                            <input list="tz-edit" bind:value={f.endTimezone} placeholder={data.trip.timezone} />
                            <datalist id="tz-edit">{#each timezones as tz}<option value={tz}></option>{/each}</datalist>
                        </label>
                    {/if}
                {:else}
                    <p class="tiny faint">彈性項目：依前一個項目結束時間加上交通時間自動排。</p>
                    <div class="field-row">
                        <label>最早開始 <input type="time" bind:value={f.earliest} /></label>
                        <label>最晚開始 <input type="time" bind:value={f.latest} /></label>
                    </div>
                {/if}

                <div class="field-row">
                    <label>停留（分） <input type="number" min="0" inputmode="numeric" bind:value={f.duration} placeholder={String(place?.duration ?? 60)} /></label>
                    <label>提前抵達（分） <input type="number" min="0" inputmode="numeric" bind:value={f.leadTime} placeholder={String(place?.leadTime ?? 0)} /></label>
                    <label>排隊（分） <input type="number" min="0" inputmode="numeric" bind:value={f.queue} placeholder={String(place?.queue ?? 0)} /></label>
                </div>
                <p class="tiny faint">空白表示使用地點的預設值。提前抵達：例如國際線班機 150 分鐘。</p>

                <details>
                    <summary>備案（{f.alternatives.length}）</summary>
                    <p class="tiny faint">下雨或臨時有狀況時可以一鍵換成備案。</p>
                    <div class="picks">
                        {#each pool as p (p.id)}
                            <label class="inline small"><input type="checkbox" checked={f.alternatives.includes(p.id)} onchange={() => toggle(f.alternatives, p.id)} /> {p.name}</label>
                        {/each}
                    </div>
                </details>
                <details>
                    <summary>提早結束可以去（{f.ifEarly.length}）</summary>
                    <p class="tiny faint">這一項提早結束時，App 會列出時間來得及的選項。</p>
                    <div class="picks">
                        {#each pool as p (p.id)}
                            <label class="inline small">
                                <input
                                    type="checkbox"
                                    checked={f.ifEarly.some((o) => o.place === p.id)}
                                    onchange={() => {
                                        const i = f.ifEarly.findIndex((o) => o.place === p.id);
                                        if (i >= 0) f.ifEarly.splice(i, 1);
                                        else f.ifEarly.push({ place: p.id });
                                    }}
                                />
                                {p.name}
                            </label>
                        {/each}
                    </div>
                </details>
            {/if}

            <details open={f.reminders.length > 0}>
                <summary>提醒（{f.reminders.length}）</summary>
                <div class="stack">
                    {#each f.reminders as r, i}
                        <div class="row">
                            <select bind:value={r.at} style="width: 7.5em">
                                <option value="-60m">1 小時前</option>
                                <option value="-30m">30 分前</option>
                                <option value="-10m">10 分前</option>
                                <option value="0m">開始時</option>
                                <option value="30m">開始後 30 分</option>
                            </select>
                            <input class="grow" bind:value={r.text} placeholder="例如：帶零錢、先上廁所" />
                            <button class="ghost icon" aria-label="刪除提醒" onclick={() => f.reminders.splice(i, 1)}>✕</button>
                        </div>
                    {/each}
                    <button onclick={() => f.reminders.push({ text: "", at: "-30m" })}>＋ 新增提醒</button>
                </div>
            </details>

            <label>筆記 <textarea bind:value={f.notes} rows="3" placeholder="訂位資訊、要買的東西…"></textarea></label>

            {#if !isStay}
                <div class="field-row">
                    <label
                        >移到
                        <select bind:value={f.moveTo}>
                            {#each data.days as d (d.date)}<option value={d.date}>{formatDate(d.date)}</option>{/each}
                        </select>
                    </label>
                    <label>實際結束時間 <input type="time" bind:value={f.actualEnd} /></label>
                </div>
                <label class="inline"><input type="checkbox" bind:checked={f.skipped} /> 跳過這一項（保留在行程上，但不佔時間）</label>
            {/if}
        </fieldset>
    {/if}
    {#snippet footer()}
        {#if !ro && original && !isStay}<button class="danger" onclick={remove}>刪除</button>{/if}
        <span class="grow"></span>
        <button onclick={onclose}>{ro ? "關閉" : "取消"}</button>
        {#if !ro && original}<button class="primary" onclick={save}>儲存</button>{/if}
    {/snippet}
</Sheet>

<style>
    fieldset {
        border: none;
        padding: 0;
        margin: 0;
        min-width: 0;
    }
    summary {
        cursor: pointer;
        font-weight: 600;
        padding: 4px 0;
    }
    .picks {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
        gap: 4px 12px;
        max-height: 220px;
        overflow: auto;
        padding: 4px 0;
    }
    .summary {
        font-variant-numeric: tabular-nums;
    }
</style>
