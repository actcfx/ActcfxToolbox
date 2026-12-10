<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import { useTrip, useUI } from "../lib/context";
    import { addPlace, removePlace, updatePlace } from "../lib/ops";
    import { CATEGORY_LABEL, PRIORITY_LABEL, TIP_LABEL, Category, Priority, TipKind, type Place, type Tip } from "../lib/schema";
    import { appleMapsUrl, mapsPlaceUrl, parseMapsUrl } from "../lib/links";
    import { hasMapsKey, searchNearby, searchText, toTripPlace, type FoundPlace, type NearbyKind } from "../lib/gmaps";
    import { formatDate } from "../lib/time";

    let { id, draft, onclose }: { id?: string; draft?: Partial<Place>; onclose: () => void } = $props();
    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    const ro = store.readonly;
    const src: Partial<Place> = (id ? data.places.find((p) => p.id === id) : draft) ?? {};
    const isNew = !id;

    let f = $state({
        name: src.name ?? "",
        category: src.category ?? "sight",
        priority: src.priority ?? "",
        address: src.address ?? "",
        lat: src.lat?.toString() ?? "",
        lng: src.lng?.toString() ?? "",
        googlePlaceId: src.googlePlaceId ?? "",
        duration: src.duration?.toString() ?? "",
        leadTime: src.leadTime?.toString() ?? "",
        queue: src.queue?.toString() ?? "",
        openHours: src.openHours ?? "",
        url: src.url ?? "",
        notes: src.notes ?? "",
        tips: (src.tips ?? []).map((t) => ({ ...t })) as Tip[],
    });
    let mapsLink = $state("");
    let linkMsg = $state("");

    const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
    const current = $derived<Place>({
        id: id ?? "new",
        name: f.name || "（未命名）",
        category: f.category as Place["category"],
        lat: num(f.lat),
        lng: num(f.lng),
        address: f.address || undefined,
        googlePlaceId: f.googlePlaceId || undefined,
    });
    const usedOn = $derived(id ? data.days.filter((d) => d.items.some((i) => i.place === id)).map((d) => d.date) : []);
    const stays = $derived(id ? data.stays.filter((s) => s.place === id) : []);

    function fromLink() {
        const r = parseMapsUrl(mapsLink);
        if (!r) {
            linkMsg = "讀不出座標。短網址（maps.app.goo.gl）請先在瀏覽器打開，再複製完整網址。";
            return;
        }
        if (r.lat !== undefined) {
            f.lat = String(r.lat);
            f.lng = String(r.lng);
        }
        if (r.name && !f.name) f.name = r.name;
        linkMsg = `已讀取${r.lat !== undefined ? `座標 ${r.lat}, ${r.lng}` : ""}${r.name ? ` 名稱「${r.name}」` : ""}`;
    }

    // Google 地點搜尋
    let query = $state(src.name ?? "");
    let results = $state<FoundPlace[]>([]);
    let searching = $state(false);
    let searchErr = $state("");
    const center = $derived.by(() => {
        const withCoords = data.places.find((p) => p.lat !== undefined);
        return withCoords ? { lat: withCoords.lat!, lng: withCoords.lng! } : undefined;
    });
    async function search() {
        searching = true;
        searchErr = "";
        try {
            results = await searchText(query, center);
            if (!results.length) searchErr = "找不到。";
        } catch (e) {
            searchErr = `搜尋失敗：${(e as Error).message}`;
        } finally {
            searching = false;
        }
    }
    function useResult(r: FoundPlace) {
        const t = toTripPlace(r);
        f.name = f.name || t.name;
        f.address = t.address ?? "";
        f.lat = t.lat?.toString() ?? "";
        f.lng = t.lng?.toString() ?? "";
        f.googlePlaceId = t.googlePlaceId ?? "";
        if (isNew) f.category = t.category;
        if (t.leadTime && !f.leadTime) f.leadTime = String(t.leadTime);
        results = [];
    }

    // 附近景點、美食
    let nearby = $state<FoundPlace[]>([]);
    let nearKind = $state<NearbyKind>("sight");
    let nearErr = $state("");
    async function findNearby(kind: NearbyKind) {
        nearKind = kind;
        nearErr = "";
        const lat = num(f.lat);
        const lng = num(f.lng);
        if (lat === undefined || lng === undefined) {
            nearErr = "這個地點還沒有座標。";
            return;
        }
        try {
            nearby = await searchNearby({ lat, lng }, kind);
            if (!nearby.length) nearErr = "附近找不到。";
        } catch (e) {
            nearErr = `搜尋失敗：${(e as Error).message}`;
        }
    }
    const known = $derived(new Set(data.places.map((p) => p.googlePlaceId).filter(Boolean)));

    function save() {
        if (!f.name.trim()) return;
        const place = {
            name: f.name.trim(),
            category: f.category as Place["category"],
            priority: (f.priority || undefined) as Place["priority"],
            address: f.address.trim() || undefined,
            lat: num(f.lat),
            lng: num(f.lng),
            googlePlaceId: f.googlePlaceId || undefined,
            duration: num(f.duration),
            leadTime: num(f.leadTime),
            queue: num(f.queue),
            openHours: f.openHours.trim() || undefined,
            url: f.url.trim() || undefined,
            notes: f.notes.trim() || undefined,
            tips: f.tips.filter((t) => t.text.trim()).length ? f.tips.filter((t) => t.text.trim()) : undefined,
        };
        if (isNew) store.run(addPlace, place);
        else {
            const patch = Object.fromEntries(Object.entries(place).map(([k, v]) => [k, v ?? null]));
            store.run(updatePlace, id!, patch);
        }
        onclose();
    }

    function remove() {
        const msg = usedOn.length || stays.length ? `「${f.name}」已經用在行程或住宿裡。刪除後，行程裡的項目會保留名稱但沒有地點資料。確定刪除？` : `刪除「${f.name}」？`;
        if (!confirm(msg)) return;
        store.run(removePlace, id!);
        onclose();
    }
</script>

<Sheet title={isNew ? "新增地點" : f.name || "地點"} {onclose}>
    <fieldset class="stack" disabled={ro}>
        {#if hasMapsKey && !ro}
            <div class="search">
                <form class="row" onsubmit={(e) => { e.preventDefault(); search(); }}>
                    <input class="grow" placeholder="用 Google 搜尋地點" bind:value={query} />
                    <button type="submit" disabled={searching || !query.trim()}>{searching ? "搜尋中…" : "搜尋"}</button>
                </form>
                {#if searchErr}<p class="tiny faint">{searchErr}</p>{/if}
                {#if results.length}
                    <ul class="list results">
                        {#each results as r (r.googlePlaceId)}
                            <li><button class="pick" onclick={() => useResult(r)}><strong>{r.name}</strong><span class="tiny muted">{r.address}</span></button></li>
                        {/each}
                    </ul>
                {/if}
            </div>
        {/if}

        <label>名稱 <input bind:value={f.name} required /></label>
        <div class="field-row">
            <label
                >類別
                <select bind:value={f.category}>
                    {#each Category.options as c}<option value={c}>{CATEGORY_LABEL[c]}</option>{/each}
                </select>
            </label>
            <label
                >優先度
                <select bind:value={f.priority}>
                    <option value="">（不設定）</option>
                    {#each Priority.options as p}<option value={p}>{PRIORITY_LABEL[p]}</option>{/each}
                </select>
            </label>
        </div>

        <details open={!f.lat}>
            <summary>位置 {f.lat ? `（${f.lat}, ${f.lng}）` : "（還沒有座標）"}</summary>
            <div class="stack">
                <div class="row">
                    <input class="grow" placeholder="貼上 Google Maps 網址，自動讀取座標" bind:value={mapsLink} />
                    <button onclick={fromLink} disabled={!mapsLink.trim()}>讀取</button>
                </div>
                {#if linkMsg}<p class="tiny muted">{linkMsg}</p>{/if}
                <label>地址 <input bind:value={f.address} /></label>
                <div class="field-row">
                    <label>緯度 <input inputmode="decimal" bind:value={f.lat} /></label>
                    <label>經度 <input inputmode="decimal" bind:value={f.lng} /></label>
                </div>
            </div>
        </details>

        <div class="field-row">
            <label>停留（分） <input type="number" min="0" inputmode="numeric" bind:value={f.duration} placeholder="60" /></label>
            <label>提前抵達（分） <input type="number" min="0" inputmode="numeric" bind:value={f.leadTime} placeholder="0" /></label>
            <label>排隊（分） <input type="number" min="0" inputmode="numeric" bind:value={f.queue} placeholder="0" /></label>
        </div>
        {#if f.category === "transport"}
            <div class="row small">
                提前抵達：
                <button class="mini" onclick={() => (f.leadTime = "150")}>國際線 150</button>
                <button class="mini" onclick={() => (f.leadTime = "60")}>國內線 60</button>
                <button class="mini" onclick={() => (f.leadTime = "15")}>火車 15</button>
            </div>
        {/if}
        <label>營業時間 <input bind:value={f.openHours} placeholder="09:00-17:00 或 11:00-14:00,17:00-22:00" /></label>
        <label>網站 <input type="url" bind:value={f.url} placeholder="https://" /></label>
        <label>筆記 <textarea bind:value={f.notes} rows="3"></textarea></label>

        <div class="stack">
            <div class="section-title">提醒、美食、踩雷</div>
            {#each f.tips as t, i}
                <div class="tip">
                    <select bind:value={t.kind} style="width: 6.5em">
                        {#each TipKind.options as k}<option value={k}>{TIP_LABEL[k]}</option>{/each}
                    </select>
                    <input class="grow" bind:value={t.text} placeholder="內容" />
                    <button class="ghost icon" aria-label="刪除" onclick={() => f.tips.splice(i, 1)}>✕</button>
                    <input class="src" bind:value={t.source} placeholder="來源網址（選填）" />
                </div>
            {/each}
            <button onclick={() => f.tips.push({ kind: "pitfall", text: "" })}>＋ 新增一則</button>
        </div>

        {#if hasMapsKey && f.lat}
            <div class="stack">
                <div class="section-title">附近</div>
                <div class="seg">
                    <button aria-pressed={nearKind === "sight" && nearby.length > 0} onclick={() => findNearby("sight")}>景點</button>
                    <button aria-pressed={nearKind === "food" && nearby.length > 0} onclick={() => findNearby("food")}>美食</button>
                    <button aria-pressed={nearKind === "shop" && nearby.length > 0} onclick={() => findNearby("shop")}>購物</button>
                </div>
                {#if nearErr}<p class="tiny faint">{nearErr}</p>{/if}
                <ul class="list results">
                    {#each nearby as r (r.googlePlaceId)}
                        <li class="spread">
                            <span class="grow"><strong>{r.name}</strong> <span class="tiny muted">{CATEGORY_LABEL[r.category]}</span></span>
                            {#if known.has(r.googlePlaceId)}
                                <span class="chip ok">已在景點池</span>
                            {:else if !ro}
                                <button class="mini" onclick={() => store.run(addPlace, toTripPlace(r))}>＋ 景點池</button>
                            {/if}
                        </li>
                    {/each}
                </ul>
            </div>
        {/if}

        {#if usedOn.length || stays.length}
            <p class="tiny muted">
                {#if usedOn.length}已排入：{usedOn.map((d) => formatDate(d)).join("、")}。{/if}
                {#if stays.length}住宿：{stays.map((s) => `${formatDate(s.checkIn.date, false)} ～ ${formatDate(s.checkOut.date, false)}`).join("、")}。{/if}
            </p>
        {/if}
        <div class="row small">
            <a href={mapsPlaceUrl(current)} target="_blank" rel="noopener">在 Google Maps 開啟 ↗</a>
            <a href={appleMapsUrl(current)} target="_blank" rel="noopener">Apple 地圖 ↗</a>
            {#if !isNew}<button class="linkish" onclick={() => { ui.focusPlace = id; onclose(); if (ui.tab !== "days") ui.tab = "map"; }}>在地圖上看</button>{/if}
        </div>
    </fieldset>
    {#snippet footer()}
        {#if !ro && !isNew}<button class="danger" onclick={remove}>刪除</button>{/if}
        <span class="grow"></span>
        <button onclick={onclose}>{ro ? "關閉" : "取消"}</button>
        {#if !ro}<button class="primary" onclick={save} disabled={!f.name.trim()}>{isNew ? "加入景點池" : "儲存"}</button>{/if}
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
    .results {
        display: grid;
        gap: 4px;
        max-height: 260px;
        overflow: auto;
    }
    .pick {
        width: 100%;
        display: grid;
        justify-items: start;
        text-align: left;
        white-space: normal;
    }
    .tip {
        display: grid;
        grid-template-columns: auto 1fr auto;
        gap: 6px;
        align-items: center;
    }
    .tip .src {
        grid-column: 1 / -1;
    }
    .mini {
        font-size: 0.8rem;
        min-height: 30px;
        padding: 2px 8px;
    }
    .search {
        display: grid;
        gap: 6px;
        padding: 10px;
        background: var(--sub);
        border-radius: 12px;
    }
</style>
