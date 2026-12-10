<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import { useTrip, useUI } from "../lib/context";
    import { addBooking, addPlace, addStay, removeBooking, removeStay, updateBooking, updateStay } from "../lib/ops";
    import { missingNights, overlappingStays, stayWarnings } from "../lib/stays";
    import { formatDate, daysBetween } from "../lib/time";
    import { formatMoney } from "../lib/split";
    import type { Booking, Stay } from "../lib/schema";

    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    const ro = store.readonly;
    const places = $derived(new Map(data.places.map((p) => [p.id, p])));
    const hotels = $derived(data.places.filter((p) => p.category === "hotel"));
    const stays = $derived([...data.stays].sort((a, b) => a.checkIn.date.localeCompare(b.checkIn.date)));
    const missing = $derived(missingNights(data));
    const overlaps = $derived(overlappingStays(data));
    const bookings = $derived(new Map(data.bookings.map((b) => [b.id, b])));

    // 住宿表單
    let editing = $state<string | "new" | undefined>();
    let f = $state(blank());
    function blank() {
        return {
            place: "",
            newHotel: "",
            inDate: data?.trip.start ?? "",
            inTime: "15:00",
            outDate: data?.trip.end ?? "",
            outTime: "11:00",
            plannedIn: "",
            plannedOut: "",
            before: false,
            after: false,
            booking: "",
            notes: "",
        };
    }
    function edit(s?: Stay) {
        f = blank();
        if (s) {
            Object.assign(f, {
                place: s.place,
                inDate: s.checkIn.date,
                inTime: s.checkIn.time,
                outDate: s.checkOut.date,
                outTime: s.checkOut.time,
                plannedIn: s.plannedCheckIn ?? "",
                plannedOut: s.plannedCheckOut ?? "",
                before: !!s.luggage?.before,
                after: !!s.luggage?.after,
                booking: s.booking ?? "",
                notes: s.notes ?? "",
            });
        } else if (missing.length) {
            f.inDate = missing[0];
            f.outDate = data.trip.end;
        }
        editing = s?.id ?? "new";
    }
    function saveStay() {
        let place = f.place;
        if (!place && f.newHotel.trim()) place = store.run(addPlace, { name: f.newHotel.trim(), category: "hotel" }) ?? "";
        if (!place) return;
        const stay: Omit<Stay, "id"> = {
            place,
            checkIn: { date: f.inDate, time: f.inTime },
            checkOut: { date: f.outDate, time: f.outTime },
            ...(f.plannedIn ? { plannedCheckIn: f.plannedIn } : {}),
            ...(f.plannedOut ? { plannedCheckOut: f.plannedOut } : {}),
            ...(f.before || f.after ? { luggage: { before: f.before, after: f.after } } : {}),
            ...(f.booking ? { booking: f.booking } : {}),
            ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
        };
        if (editing === "new") store.run(addStay, stay);
        else
            store.run(updateStay, editing!, {
                ...stay,
                plannedCheckIn: stay.plannedCheckIn ?? null,
                plannedCheckOut: stay.plannedCheckOut ?? null,
                luggage: stay.luggage ?? null,
                booking: stay.booking ?? null,
                notes: stay.notes ?? null,
            });
        editing = undefined;
    }
    const preview = $derived(
        stayWarnings({
            id: "x",
            place: "x",
            checkIn: { date: f.inDate, time: f.inTime },
            checkOut: { date: f.outDate, time: f.outTime },
            plannedCheckIn: f.plannedIn || undefined,
            plannedCheckOut: f.plannedOut || undefined,
        }),
    );

    // 訂單表單
    let bEditing = $state<string | "new" | undefined>();
    let b = $state({ provider: "trip.com", orderNo: "", url: "", price: "", currency: "", notes: "" });
    function editBooking(x?: Booking) {
        b = { provider: x?.provider ?? "trip.com", orderNo: x?.orderNo ?? "", url: x?.url ?? "", price: x?.price?.toString() ?? "", currency: x?.currency ?? data.trip.currency, notes: x?.notes ?? "" };
        bEditing = x?.id ?? "new";
    }
    function saveBooking() {
        const v = {
            provider: b.provider.trim() || undefined,
            orderNo: b.orderNo.trim() || undefined,
            url: b.url.trim() || undefined,
            price: b.price ? Number(b.price) : undefined,
            currency: b.currency.trim().toUpperCase() || undefined,
            notes: b.notes.trim() || undefined,
        };
        if (bEditing === "new") {
            const id = store.run(addBooking, v);
            if (editing && id) f.booking = id;
        } else store.run(updateBooking, bEditing!, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x ?? null])));
        bEditing = undefined;
    }
</script>

<div class="stack">
    <div class="spread">
        <h2 class="h">住宿</h2>
        {#if !ro}<button class="primary" onclick={() => edit()}>＋ 新增住宿</button>{/if}
    </div>

    {#if missing.length}
        <p class="note warn small">還沒有安排住宿的晚上：{missing.map((d) => formatDate(d)).join("、")}</p>
    {/if}
    {#each overlaps as [a, c]}
        <p class="note bad small">{places.get(a.place)?.name} 和 {places.get(c.place)?.name} 的日期重疊</p>
    {/each}

    <ul class="list stays">
        {#each stays as s (s.id)}
            {@const p = places.get(s.place)}
            {@const bk = s.booking ? bookings.get(s.booking) : undefined}
            <li class="card stay">
                <div class="spread">
                    <button class="linkish name" onclick={() => (ui.editPlace = s.place)}>🏨 {p?.name ?? "（找不到飯店）"}</button>
                    <span class="chip">{daysBetween(s.checkIn.date, s.checkOut.date)} 晚</span>
                </div>
                <div class="small">
                    入住 {formatDate(s.checkIn.date)} {s.plannedCheckIn ?? s.checkIn.time}
                    {#if s.plannedCheckIn}<span class="faint">（規定 {s.checkIn.time} 後）</span>{/if}
                </div>
                <div class="small">
                    退房 {formatDate(s.checkOut.date)} {s.plannedCheckOut ?? s.checkOut.time}
                    {#if s.plannedCheckOut}<span class="faint">（規定 {s.checkOut.time} 前）</span>{/if}
                </div>
                {#if s.luggage?.before || s.luggage?.after}
                    <div class="tiny muted">🧳 寄放行李：{[s.luggage.before ? "入住前" : "", s.luggage.after ? "退房後" : ""].filter(Boolean).join("、")}</div>
                {/if}
                {#each stayWarnings(s) as w}<div class="note warn tiny">{w.message}</div>{/each}
                {#if bk}
                    <div class="tiny muted">
                        訂單：{bk.provider ?? ""} {bk.orderNo ?? ""}
                        {#if bk.price}・{formatMoney(bk.price, bk.currency ?? data.trip.currency)}{/if}
                        {#if bk.url}・<a href={bk.url} target="_blank" rel="noopener">查看訂單 ↗</a>{/if}
                    </div>
                {/if}
                {#if s.notes}<div class="tiny muted pre">{s.notes}</div>{/if}
                {#if !ro}
                    <div class="row">
                        <button class="mini" onclick={() => edit(s)}>編輯</button>
                        <button class="mini danger" onclick={() => confirm(`刪除 ${p?.name} 的住宿？行程裡的入住、退房項目也會一起刪除。`) && store.run(removeStay, s.id)}>刪除</button>
                    </div>
                {/if}
            </li>
        {:else}
            <li class="empty">還沒有住宿。新增後，入住和退房會自動排進行程。</li>
        {/each}
    </ul>

    <div class="spread">
        <h2 class="h">訂單</h2>
        {#if !ro}<button onclick={() => editBooking()}>＋ 新增訂單</button>{/if}
    </div>
    <p class="tiny faint">Trip.com 沒有提供一般使用者讀取訂單的 API，請手動填寫，或把確認信交給 AI 轉成 YAML 再匯入。</p>
    <ul class="list stays">
        {#each data.bookings as bk (bk.id)}
            <li class="card stay small">
                <div class="spread">
                    <strong>{bk.provider ?? "訂單"} {bk.orderNo ?? ""}</strong>
                    {#if bk.price}<span>{formatMoney(bk.price, bk.currency ?? data.trip.currency)}</span>{/if}
                </div>
                {#if bk.url}<a href={bk.url} target="_blank" rel="noopener">查看訂單 ↗</a>{/if}
                {#if bk.notes}<div class="muted pre">{bk.notes}</div>{/if}
                {#if !ro}
                    <div class="row">
                        <button class="mini" onclick={() => editBooking(bk)}>編輯</button>
                        <button class="mini danger" onclick={() => confirm("刪除這筆訂單？") && store.run(removeBooking, bk.id)}>刪除</button>
                    </div>
                {/if}
            </li>
        {/each}
    </ul>
</div>

{#if editing}
    <Sheet title={editing === "new" ? "新增住宿" : "編輯住宿"} onclose={() => (editing = undefined)}>
        <div class="stack">
            <label
                >飯店
                <select bind:value={f.place}>
                    <option value="">（新增一間飯店）</option>
                    {#each hotels as h (h.id)}<option value={h.id}>{h.name}</option>{/each}
                </select>
            </label>
            {#if !f.place}<label>飯店名稱 <input bind:value={f.newHotel} placeholder="例如：淺草站前飯店" /></label>{/if}
            <div class="field-row">
                <label>入住日期 <input type="date" bind:value={f.inDate} /></label>
                <label>最早入住時間 <input type="time" bind:value={f.inTime} /></label>
            </div>
            <div class="field-row">
                <label>退房日期 <input type="date" bind:value={f.outDate} min={f.inDate} /></label>
                <label>最晚退房時間 <input type="time" bind:value={f.outTime} /></label>
            </div>
            <div class="field-row">
                <label>預計抵達飯店（選填） <input type="time" bind:value={f.plannedIn} /></label>
                <label>預計退房（選填） <input type="time" bind:value={f.plannedOut} /></label>
            </div>
            {#each preview as w}<p class="note warn small">{w.message}</p>{/each}
            <div class="row">
                <label class="inline"><input type="checkbox" bind:checked={f.before} /> 入住前寄放行李</label>
                <label class="inline"><input type="checkbox" bind:checked={f.after} /> 退房後寄放行李</label>
            </div>
            <label
                >訂單
                <span class="row">
                    <select class="grow" bind:value={f.booking}>
                        <option value="">（沒有）</option>
                        {#each data.bookings as bk (bk.id)}<option value={bk.id}>{bk.provider} {bk.orderNo}</option>{/each}
                    </select>
                    <button onclick={() => editBooking()}>＋ 新訂單</button>
                </span>
            </label>
            <label>筆記 <textarea bind:value={f.notes} rows="2"></textarea></label>
            <p class="tiny faint">儲存後，入住和退房會自動排進當天的行程。</p>
        </div>
        {#snippet footer()}
            <button onclick={() => (editing = undefined)}>取消</button>
            <button class="primary" onclick={saveStay} disabled={!f.place && !f.newHotel.trim()}>儲存</button>
        {/snippet}
    </Sheet>
{/if}

{#if bEditing}
    <Sheet title={bEditing === "new" ? "新增訂單" : "編輯訂單"} onclose={() => (bEditing = undefined)}>
        <div class="stack">
            <div class="field-row">
                <label>平台 <input bind:value={b.provider} list="providers" /></label>
                <label>訂單編號 <input bind:value={b.orderNo} /></label>
            </div>
            <datalist id="providers"><option value="trip.com"></option><option value="booking.com"></option><option value="agoda"></option><option value="官網"></option></datalist>
            <label>訂單網址 <input type="url" bind:value={b.url} placeholder="https://" /></label>
            <div class="field-row">
                <label>金額 <input type="number" inputmode="decimal" bind:value={b.price} /></label>
                <label>幣別 <input bind:value={b.currency} maxlength="3" /></label>
            </div>
            <label>筆記 <textarea bind:value={b.notes} rows="2"></textarea></label>
        </div>
        {#snippet footer()}
            <button onclick={() => (bEditing = undefined)}>取消</button>
            <button class="primary" onclick={saveBooking}>儲存</button>
        {/snippet}
    </Sheet>
{/if}

<style>
    .h {
        font-size: 1.05rem;
    }
    .stays {
        display: grid;
        gap: 6px;
    }
    .stay {
        padding: 10px;
        display: grid;
        gap: 4px;
    }
    .name {
        color: var(--ink);
        font-weight: 700;
        text-align: left;
        white-space: normal;
    }
    .mini {
        font-size: 0.8rem;
        min-height: 30px;
        padding: 2px 8px;
    }
    .pre {
        white-space: pre-wrap;
    }
</style>
