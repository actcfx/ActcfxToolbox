<script lang="ts">
    import { dragHandleZone, dragHandle, type DndEvent } from "svelte-dnd-action";
    import { useTrip, useUI } from "../lib/context";
    import { addItem, setUnscheduled } from "../lib/ops";
    import { CATEGORY_LABEL, PRIORITY_LABEL, Category, type Place } from "../lib/schema";
    import { formatDate, formatDuration } from "../lib/time";
    import { mapsPlaceUrl } from "../lib/links";

    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    let q = $state("");
    let cat = $state<string>("all");
    let onlyFree = $state(false);

    const usedOn = $derived.by(() => {
        const m = new Map<string, string[]>();
        for (const d of data.days) for (const i of d.items) if (i.place) m.set(i.place, [...(m.get(i.place) ?? []), d.date]);
        return m;
    });
    const order = ["must", "want", "maybe", undefined];
    const list = $derived(
        data.places
            .filter((p) => cat === "all" || p.category === cat)
            .filter((p) => !onlyFree || !usedOn.has(p.id))
            .filter((p) => !q || `${p.name} ${p.address ?? ""} ${p.notes ?? ""}`.toLowerCase().includes(q.toLowerCase()))
            .sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority)),
    );

    type Row = { id: string; place: Place };
    let rows = $state<Row[]>([]);
    let dragging = false;
    $effect(() => {
        const next = list.map((p) => ({ id: `pool:${p.id}`, place: p }));
        if (!dragging) rows = next;
    });

    const counts = $derived(Object.fromEntries(Category.options.map((c) => [c, data.places.filter((p) => p.category === c).length])));
    let addingTo = $state<string | undefined>();
</script>

<div class="pool stack">
    <div class="spread">
        <h2 class="h">景點池 <span class="faint small">{data.places.length}</span></h2>
        {#if !store.readonly}<button class="primary" onclick={() => (ui.newPlace = {})}>＋ 新增地點</button>{/if}
    </div>
    <input placeholder="搜尋名稱、地址、筆記" bind:value={q} aria-label="搜尋景點池" />
    <div class="cats">
        <button class="chip" class:accent={cat === "all"} onclick={() => (cat = "all")}>全部</button>
        {#each Category.options as c}
            {#if counts[c]}<button class="chip" class:accent={cat === c} onclick={() => (cat = c)}>{CATEGORY_LABEL[c]} {counts[c]}</button>{/if}
        {/each}
    </div>
    <label class="inline small"><input type="checkbox" bind:checked={onlyFree} /> 只顯示還沒排入行程的</label>
    {#if !store.readonly}<p class="tiny faint">按住 ⠿ 拖到右邊的某一天就會排入行程。</p>{/if}

    <ul
        class="list cards"
        use:dragHandleZone={{ items: rows, type: "items", flipDurationMs: 150, dropFromOthersDisabled: true, dragDisabled: store.readonly, morphDisabled: true }}
        onconsider={(e: CustomEvent<DndEvent<Row>>) => { dragging = true; rows = e.detail.items; }}
        onfinalize={() => { dragging = false; rows = list.map((p) => ({ id: `pool:${p.id}`, place: p })); }}
    >
        {#each rows as row (row.id)}
            {@const p = row.place}
            <li class="card place" class:focus={ui.focusPlace === p.id}>
                <div class="spread">
                    <button class="linkish name" onclick={() => (ui.editPlace = p.id)}>{p.name}</button>
                    {#if !store.readonly}<span class="handle" use:dragHandle aria-label={`拖曳 ${p.name}`}>⠿</span>{/if}
                </div>
                <div class="row chips">
                    <span class="chip">{CATEGORY_LABEL[p.category]}</span>
                    {#if p.priority}<span class="chip" class:accent={p.priority === "must"}>{PRIORITY_LABEL[p.priority]}</span>{/if}
                    {#if p.duration}<span class="chip">停留 {formatDuration(p.duration)}</span>{/if}
                    {#if p.openHours}<span class="chip">🕘 {p.openHours}</span>{/if}
                    {#if p.tips?.length}<span class="chip warn">注意事項 {p.tips.length}</span>{/if}
                    {#if p.lat === undefined}<span class="chip">沒有座標</span>{/if}
                </div>
                {#if usedOn.get(p.id)}
                    <div class="tiny muted">已排入：{usedOn.get(p.id)!.map((d) => formatDate(d, false)).join("、")}</div>
                {/if}
                <div class="row acts">
                    {#if !store.readonly && p.category !== "hotel"}
                        {#if addingTo === p.id}
                            <select
                                class="small-select"
                                onchange={(e) => {
                                    const v = (e.target as HTMLSelectElement).value;
                                    const [mode, date] = v.split(":");
                                    if (mode === "add") store.run(addItem, date, { place: p.id });
                                    else if (mode === "want") store.run(setUnscheduled, date, [...(data.days.find((d) => d.date === date)?.unscheduled ?? []), p.id], `${date} 想去「${p.name}」`);
                                    addingTo = undefined;
                                }}
                            >
                                <option value="">選擇日期…</option>
                                <optgroup label="排入行程">
                                    {#each data.days as d (d.date)}<option value={`add:${d.date}`}>{formatDate(d.date)}</option>{/each}
                                </optgroup>
                                <optgroup label="這天想去（還沒排時間）">
                                    {#each data.days as d (d.date)}<option value={`want:${d.date}`}>{formatDate(d.date)}</option>{/each}
                                </optgroup>
                            </select>
                        {:else}
                            <button class="mini" onclick={() => (addingTo = p.id)}>加入某天</button>
                        {/if}
                    {/if}
                    <button class="mini" onclick={() => { ui.focusPlace = p.id; if (ui.tab !== "days") ui.tab = "map"; }}>在地圖上看</button>
                    <a class="mini btn" href={mapsPlaceUrl(p)} target="_blank" rel="noopener">Google Maps ↗</a>
                </div>
            </li>
        {:else}
            <li class="empty">{data.places.length ? "沒有符合的地點。" : "景點池是空的。先把想去的地方都加進來，再慢慢排進每一天。"}</li>
        {/each}
    </ul>
</div>

<style>
    .h {
        font-size: 1.05rem;
    }
    .cats {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .cats .chip {
        border: none;
        cursor: pointer;
        min-height: 28px;
    }
    .cards {
        display: grid;
        gap: 6px;
        min-height: 20px;
    }
    .place {
        padding: 8px 10px;
        display: grid;
        gap: 4px;
    }
    .place.focus {
        border-color: var(--accent);
    }
    .name {
        color: var(--ink);
        font-weight: 700;
        text-align: left;
        white-space: normal;
    }
    .handle {
        cursor: grab;
        color: var(--ink3);
        padding: 4px 8px;
        font-size: 1.1rem;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
    }
    .chips {
        gap: 4px;
    }
    .acts {
        gap: 4px;
    }
    .mini {
        font-size: 0.78rem;
        min-height: 30px;
        padding: 2px 8px;
    }
    .small-select {
        width: auto;
        min-height: 32px;
        padding: 2px 6px;
    }
</style>
