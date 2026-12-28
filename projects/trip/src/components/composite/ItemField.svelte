<script lang="ts" module>
    export type FieldName = "category" | "priority" | "name" | "start" | "end" | "duration" | "queue" | "hold" | "day";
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
    import type { PlaceCandidate, PlaceSearchResponse } from "../../lib/mapsApi";

    // 編輯行程時的一個欄位：在詳細頁原本的文字的位置。全部用同一種大小的框
    let {
        form,
        name,
        days = [],
        phone = false,
        onPlaceSearch,
        onPlaceResolve,
    }: {
        form: ItemForm;
        name: FieldName;
        days?: { n: string; label: string }[];
        phone?: boolean;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
    } = $props();

    const tagged = (map: Record<string, string>): SelectOption[] => [
        { value: "", label: "無" },
        ...Object.entries(map).map(([label, bg]) => ({ value: label, label, bg })),
    ];
    const MINUTES = { duration: "停留時間", queue: "等候時間", hold: "保留時間" } as const;
    const time = $derived({ phone, keep: true, type: "time", maxHour: MAX_HOUR, clearable: true } as const);
    const exclusive = exclusiveField();
    const hasLookup = $derived(name === "name" && !!(onPlaceSearch || onPlaceResolve));

    const lookup = createPlaceLookup({
        onApply: (cand) => form.applyPlace(cand),
        onClearPlace: () => {
            form.place = undefined;
        },
        getValue: () => form.name,
        enabled: () => name === "name" && !!(onPlaceSearch || onPlaceResolve),
        onSearch: untrack(() => onPlaceSearch) ? (query) => onPlaceSearch!(query) : undefined,
        onResolve: untrack(() => onPlaceResolve) ? (input) => onPlaceResolve!(input) : undefined,
    });

    $effect(() => {
        if (name !== "name" || (!onPlaceSearch && !onPlaceResolve)) return;
        const targetForm = form;
        targetForm.setPendingLookup({
            has: () => lookup.hasPending,
            wait: () => lookup.waitPending(),
        });
        return () => targetForm.setPendingLookup(null);
    });
    $effect(() => () => lookup.destroy());

    function handleNameInput(v: string) {
        if (form.place && v.trim() !== form.place.name.trim()) form.place = undefined;
        lookup.handleInput(v);
    }
</script>

{#if name === "category"}
    <SelectField {phone} bind:value={form.category} options={tagged(catTag)} placeholder="分類" label="分類" />
{:else if name === "priority"}
    <SelectField {phone} bind:value={form.priority} options={tagged(priorityTag)} placeholder="優先度" label="優先度" />
{:else if name === "name"}
    {@const what = form.isPool ? "地點" : "行程"}
    {#if hasLookup}
        <div class="namewrap">
            <TextField {phone} keep wrap bind:value={form.name} label="行程名稱" placeholder={`輸入${what}名稱或貼上 Google 地圖網址`} invalid={form.nameInvalid} hint={form.nameInvalid ? `請輸入${what}` : ""} oninput={handleNameInput} />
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
        <TextField {phone} keep wrap bind:value={form.name} label="行程名稱" placeholder={what} invalid={form.nameInvalid} hint={form.nameInvalid ? `請輸入${what}` : ""} oninput={handleNameInput} />
    {/if}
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
        placeholder={name === "duration" ? form.minAuto || "0" : name === "hold" ? "10" : "0"}
        label={MINUTES[name]}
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
