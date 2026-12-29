<script lang="ts" module>
    export type FieldName =
        | "category"
        | "priority"
        | "name"
        | "transitMode"
        | "transitLine"
        | "transitTrainType"
        | "transitNo"
        | "transitCar"
        | "transitSeat"
        | "transitFrom"
        | "transitFromTerminal"
        | "transitTo"
        | "transitToTerminal"
        | "departDate"
        | "departTime"
        | "arriveDate"
        | "arriveTime"
        | "start"
        | "hotelStart"
        | "end"
        | "duration"
        | "queue"
        | "hold"
        | "clearMin"
        | "lead"
        | "day";
</script>

<script lang="ts">
    import { untrack } from "svelte";
    import { ListRow, SelectField, TextField, type SelectOption } from "@toolbox/shared/ui";
    import { minutesOk } from "@toolbox/shared/ui/numberInput";
    import { parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
    import { fieldTime, MAX_HOUR } from "../../design/clock.svelte";
    import type { ItemForm } from "../../design/itemForm.svelte";
    import { createPlaceLookup } from "../../design/placeLookup.svelte";
    import { catTag, priorityTag } from "../../design/tags";
    import { exclusiveField } from "../../design/ui/exclusiveField";
    import { airportByCode, isValidIataInput, normalizeFlightNumber, normalizeIata, searchAirports } from "../../lib/airports";
    import type { PlaceCandidate, PlaceSearchResponse } from "../../lib/mapsApi";
    import type { TransitMode } from "../../lib/schema";
    import { shortMonthDay, TRANSIT_META, TRANSIT_MODE_ORDER } from "../../lib/transit";

    // 編輯行程時的一個欄位：在詳細頁原本的文字的位置。全部用同一種大小的框
    let {
        form,
        name,
        days = [],
        phone = false,
        onPlaceSearch,
        onPlaceResolve,
        onchangeMode,
    }: {
        form: ItemForm;
        name: FieldName;
        days?: { n: string; label: string; date?: string }[];
        phone?: boolean;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
        onchangeMode?: (next: TransitMode) => void;
    } = $props();

    const tagged = (map: Record<string, string>): SelectOption[] => [
        { value: "", label: "無" },
        ...Object.entries(map).map(([label, bg]) => ({ value: label, label, bg })),
    ];
    const modeOptions: SelectOption[] = TRANSIT_MODE_ORDER.map((m) => ({ value: m, label: TRANSIT_META[m].label }));
    const meta = $derived(TRANSIT_META[form.transitMode]);
    const time = $derived({ phone, keep: true, type: "time", maxHour: MAX_HOUR, clearable: true } as const);
    const exclusive = exclusiveField();

    const isStopField = $derived(name === "transitFrom" || name === "transitTo");
    const isAirportField = $derived(isStopField && form.transitMode === "flight");
    const hasLookup = $derived(
        (name === "name" || (isStopField && form.transitMode !== "flight")) && !!(onPlaceSearch || onPlaceResolve),
    );
    let airportOpen = $state(false);
    let airportFocused = $state(false);
    const stopVal = $derived(name === "transitFrom" ? form.transitFrom : name === "transitTo" ? form.transitTo : "");
    const airportSugs = $derived(isAirportField && airportOpen ? searchAirports(stopVal) : []);
    const airportMatch = $derived(
        isAirportField && !airportOpen && stopVal.trim() && isValidIataInput(stopVal) ? airportByCode(stopVal) : undefined,
    );

    const lookup = createPlaceLookup({
        onApply: (cand) => {
            if (name === "transitFrom") form.applyFromPlace(cand);
            else if (name === "transitTo") form.applyToPlace(cand);
            else form.applyPlace(cand);
        },
        onClearPlace: () => {
            if (name === "transitFrom") {
                form.fromPlaceData = undefined;
                form.transitFromPlace = "";
            } else if (name === "transitTo") {
                form.toPlaceData = undefined;
                form.transitToPlace = "";
            } else {
                form.place = undefined;
            }
        },
        getValue: () => (name === "transitFrom" ? form.transitFrom : name === "transitTo" ? form.transitTo : form.name),
        enabled: () => hasLookup,
        onSearch: untrack(() => onPlaceSearch) ? (query) => onPlaceSearch!(query) : undefined,
        onResolve: untrack(() => onPlaceResolve) ? (input) => onPlaceResolve!(input) : undefined,
    });

    $effect(() => {
        if (!hasLookup) return;
        const targetForm = form;
        const slot = name;
        targetForm.setPendingLookup(
            {
                has: () => lookup.hasPending,
                wait: () => lookup.waitPending(),
            },
            slot,
        );
        return () => targetForm.setPendingLookup(null, slot);
    });
    $effect(() => () => lookup.destroy());

    function handleNameInput(v: string) {
        if (form.place && v.trim() !== form.place.name.trim()) form.place = undefined;
        lookup.handleInput(v);
    }

    function handleStopInput(field: "transitFrom" | "transitTo", v: string) {
        if (form.transitMode === "flight") {
            airportOpen = !!v.trim();
        } else if (hasLookup) {
            lookup.handleInput(v);
        }
    }

    function pickAirport(field: "transitFrom" | "transitTo", code: string) {
        form[field] = code;
        airportOpen = false;
    }

    function handleAirportFocusOut(e: FocusEvent) {
        const next = e.relatedTarget as Node | null;
        if (next && (e.currentTarget as HTMLElement).contains(next)) return;
        airportFocused = false;
        airportOpen = false;
    }

    function handleAirportChange(field: "transitFrom" | "transitTo", v: string) {
        if (form.transitMode === "flight" && isValidIataInput(v) && v.trim()) {
            form[field] = normalizeIata(v);
        }
    }

    function addDaysIso(iso: string, delta: number): string {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
        if (!m) return "";
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
        const y = d.getUTCFullYear();
        const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
        const da = String(d.getUTCDate()).padStart(2, "0");
        return `${y}-${mo}-${da}`;
    }

    function dateOptions(which: "departDate" | "arriveDate"): SelectOption[] {
        const out: SelectOption[] = days
            .filter((d) => !!d.date)
            .map((d) => ({ value: d.date!, label: `${d.n} ${d.label.replace(/（.*/, "")}` }));
        const seen = new Set(out.map((o) => o.value));
        if (which === "arriveDate" && form.transitShow === "both" && form.departDate) {
            const nextIso = addDaysIso(form.departDate, 1);
            if (nextIso && !seen.has(nextIso)) {
                out.push({ value: nextIso, label: `${shortMonthDay(nextIso)}（+1 天）` });
                seen.add(nextIso);
            }
        }
        const cur = form[which];
        if (cur && !seen.has(cur)) {
            out.push({ value: cur, label: shortMonthDay(cur) });
        }
        return out;
    }

    const minuteLabel = $derived(
        name === "duration"
            ? "停留時間"
            : name === "queue"
              ? "等候時間"
              : name === "hold"
                ? "保留時間"
                : name === "clearMin"
                  ? (meta.clearLabel ?? "抵達後緩衝")
                  : meta.leadLabel,
    );
    const minutePlaceholder = $derived(
        name === "duration"
            ? form.minAuto || "0"
            : name === "hold"
              ? "10"
              : name === "clearMin"
                ? (meta.clearPlaceholder ?? "0")
                : name === "lead"
                  ? meta.leadPlaceholder
                  : "0",
    );
</script>

{#if name === "category"}
    <SelectField {phone} bind:value={form.category} options={tagged(catTag)} placeholder="分類" label="分類" />
{:else if name === "priority"}
    <SelectField {phone} bind:value={form.priority} options={tagged(priorityTag)} placeholder="優先度" label="優先度" />
{:else if name === "transitMode"}
    <SelectField
        {phone}
        value={form.transitMode}
        options={modeOptions}
        label="運具"
        onchange={(v) => {
            const next = v as TransitMode;
            if (onchangeMode) onchangeMode(next);
            else form.setTransitMode(next);
        }}
    />
{:else if name === "transitLine"}
    <TextField
        {phone}
        keep
        bind:value={form.transitLine}
        label={meta.lineLabel ?? "路線"}
        placeholder={meta.linePlaceholder ?? ""}
    />
{:else if name === "transitTrainType"}
    <TextField
        {phone}
        keep
        bind:value={form.transitTrainType}
        label={meta.typeLabel ?? "車種"}
        placeholder={meta.typePlaceholder ?? ""}
    />
{:else if name === "transitNo"}
    <TextField
        {phone}
        keep
        bind:value={form.transitNo}
        label={meta.numberLabel}
        placeholder={meta.numberPlaceholder}
        onchange={(v) => {
            if (form.transitMode === "flight") form.transitNo = normalizeFlightNumber(v);
        }}
    />
{:else if name === "transitCar"}
    <TextField {phone} keep bind:value={form.transitCar} label="車廂" placeholder="例如：7" />
{:else if name === "transitSeat"}
    <TextField
        {phone}
        keep
        bind:value={form.transitSeat}
        label="座位"
        placeholder={form.transitMode === "flight" ? "例如：12A" : "例如：12E"}
    />
{:else if name === "transitFromTerminal"}
    <TextField {phone} keep bind:value={form.transitFromTerminal} label={meta.fromSubLabel} placeholder={meta.fromSubPlaceholder} />
{:else if name === "transitToTerminal"}
    <TextField {phone} keep bind:value={form.transitToTerminal} label={meta.toSubLabel} placeholder={meta.toSubPlaceholder} />
{:else if name === "transitFrom" || name === "transitTo"}
    {@const stopField = name}
    {@const stopMissing = (stopField === "transitFrom" ? form.transitFromMissing : form.transitToMissing) && form.attention > 0}
    {@const stopFormatBad = (stopField === "transitFrom" ? form.transitFromFormatInvalid : form.transitToFormatInvalid) && (!airportFocused || form.attention > 0)}
    {@const stopInvalid = stopMissing || stopFormatBad}
    {@const stopText = stopField === "transitFrom" ? form.transitFrom : form.transitTo}
    {@const stopLabel = stopField === "transitFrom" ? meta.fromLabel : meta.toLabel}
    {@const stopPlaceholder = stopField === "transitFrom" ? meta.fromPlaceholder : meta.toPlaceholder}
    {@const stopHint = stopInvalid
        ? form.transitMode === "flight"
            ? stopText.trim()
                ? "請輸入 3 碼機場代碼或從清單選擇"
                : "請輸入機場代碼"
            : `請輸入${stopLabel}`
        : ""}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="namewrap" onfocusin={() => { if (isAirportField) airportFocused = true; }} onfocusout={handleAirportFocusOut}>
        <TextField
            {phone}
            keep
            bind:value={form[stopField]}
            label={stopLabel}
            placeholder={stopPlaceholder}
            invalid={stopInvalid}
            hint={stopHint}
            oninput={(v) => handleStopInput(stopField, v)}
            onchange={(v) => handleAirportChange(stopField, v)}
        />
        {#if isAirportField}
            {#if airportSugs.length > 0}
                <div class="suglist nest" role="listbox" aria-label="機場建議" tabindex="-1" onmousedown={(e) => e.preventDefault()}>
                    {#each airportSugs as a (a.code)}
                        <ListRow variant="result" option title={`${a.code} ${a.name}`} sub={a.city} onclick={() => pickAirport(stopField, a.code)} />
                    {/each}
                </div>
            {:else if airportMatch}
                <p class="placehint" role="status">{airportMatch.name}</p>
            {/if}
        {:else if hasLookup}
            {#if lookup.hint}
                <p class="placehint" class:err={lookup.hintTone === "error"} role={lookup.hintTone === "error" ? "alert" : "status"}>{lookup.hint}</p>
            {/if}
            {#if lookup.suggestions.length > 0 && !lookup.busy}
                <div class="suglist nest" role="listbox" aria-label="地點搜尋建議">
                    {#each lookup.suggestions as s (s.googlePlaceId)}
                        <ListRow variant="result" option title={s.name} sub={s.address} onclick={() => void lookup.pickSuggestion(s)} />
                    {/each}
                </div>
            {/if}
        {/if}
    </div>
{:else if name === "departDate" || name === "arriveDate"}
    <SelectField
        {phone}
        value={form[name]}
        options={dateOptions(name)}
        label={name === "departDate" ? "出發日期" : "抵達日期"}
        onchange={(v) => (form[name] = v)}
    />
{:else if name === "departTime"}
    <TextField
        {...time}
        clearable={false}
        bind:value={form.departTime}
        placeholder="HH:MM"
        tone="accent"
        invalid={form.departTimeInvalid}
        hint={form.departTimeInvalid && !form.departTime ? "請輸入時間" : ""}
        label={meta.departTimeLabel}
    />
{:else if name === "arriveTime"}
    <TextField
        {...time}
        clearable={false}
        bind:value={form.arriveTime}
        placeholder="HH:MM"
        tone="accent"
        invalid={form.arriveTimeInvalid}
        hint={form.arriveTimeNegative ? `不可早於${meta.departTimeLabel}` : form.arriveTimeInvalid && !form.arriveTime ? "請輸入時間" : ""}
        label={meta.arriveTimeLabel}
    />
{:else if name === "name"}
    {@const isHotelField = form.isHotel || form.isStayItem}
    {@const what = form.isPool ? "地點" : isHotelField ? "飯店名稱" : "行程"}
    {@const fieldLabel = isHotelField ? "飯店名稱" : "行程名稱"}
    {@const placeholder = hasLookup
        ? isHotelField
            ? "輸入飯店名稱或貼上 Google 地圖網址"
            : `輸入${what}名稱或貼上 Google 地圖網址`
        : what}
    {@const nameHint = form.nameInvalid ? (isHotelField ? "請輸入飯店名稱" : `請輸入${what}`) : ""}
    {#if hasLookup}
        <div class="namewrap">
            <TextField {phone} keep wrap bind:value={form.name} label={fieldLabel} {placeholder} invalid={form.nameInvalid} hint={nameHint} oninput={handleNameInput} />
            {#if lookup.hint}
                <p class="placehint" class:err={lookup.hintTone === "error"} role={lookup.hintTone === "error" ? "alert" : "status"}>{lookup.hint}</p>
            {/if}
            {#if lookup.suggestions.length > 0 && !lookup.busy}
                <div class="suglist nest" role="listbox" aria-label="地點搜尋建議">
                    {#each lookup.suggestions as s (s.googlePlaceId)}
                        <ListRow variant="result" option title={s.name} sub={s.address} onclick={() => void lookup.pickSuggestion(s)} />
                    {/each}
                </div>
            {/if}
        </div>
    {:else}
        <TextField {phone} keep wrap bind:value={form.name} label={fieldLabel} {placeholder} invalid={form.nameInvalid} hint={nameHint} oninput={handleNameInput} />
    {/if}
{:else if name === "hotelStart"}
    <TextField
        {phone}
        keep
        type="time"
        maxHour={23}
        clearable={false}
        bind:value={form.start}
        placeholder="HH:MM"
        tone="accent"
        invalid={form.hotelStartInvalid}
        hint={form.hotelStartInvalid && !form.start ? "請輸入時間" : ""}
        label={form.checkout ? "退房時間" : "出發時間"}
    />
{:else if name === "start"}
    <TextField {...time} bind:value={form.start} placeholder={fieldTime(form.autoStart) || "HH:MM"} tone={form.start ? "accent" : "default"} label="開始時間" />
{:else if name === "end"}
    <TextField
        {...time}
        bind:value={form.end}
        placeholder={fieldTime(form.endAuto) || "HH:MM"}
        tone={form.end ? "accent" : "default"}
        invalid={form.endInvalid}
        hint={form.endInvalid ? "不可早於開始時間" : ""}
        label="結束時間"
        oninput={(v) => (form.duration = exclusive(form.duration, parseTimeMin(v) !== null))}
        onchange={(v) => {
            form.duration = exclusive(form.duration, parseTimeMin(v) !== null, true);
            form.end = rollPastMidnight(form.effStart, v);
        }}
    />
{:else if name === "day"}
    <SelectField
        {phone}
        value={String(form.dayIndex)}
        options={days.map((d, i) => ({ value: String(i), label: `${d.n} ${d.label.replace(/（.*/, "")}` }))}
        label="日期"
        onchange={(v) => (form.dayIndex = Number(v))}
    />
{:else}
    <TextField
        {phone}
        keep
        bind:value={form[name]}
        type="number"
        min={0}
        unit="分"
        align="right"
        placeholder={minutePlaceholder}
        label={minuteLabel}
        oninput={(v) => {
            if (name === "duration") form.end = exclusive(form.end, !!v && minutesOk(v));
        }}
        onchange={(v) => {
            if (name === "duration") form.end = exclusive(form.end, !!v && minutesOk(v), true);
        }}
    />
{/if}

<style>
    .namewrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        min-width: 0;
    }
    .placehint {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .placehint.err {
        color: var(--warn);
    }
    .suglist {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        background: var(--card);
        box-shadow: var(--pop-shadow);
    }
</style>
