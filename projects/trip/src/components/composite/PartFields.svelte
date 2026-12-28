<script lang="ts">
    import { SelectField, TextField, type SelectOption } from "@toolbox/shared/ui";
    import { MAX_HOUR } from "../../design/clock.svelte";
    import type { ItemForm } from "../../design/itemForm.svelte";
    import { catTag } from "../../design/tags";

    // 一個子行程或備案的欄位：在它的行程卡下面打開。順序和行程卡相同（類別、時間、名稱、停留、備註、預約）
    let { form, part, id, phone = false }: { form: ItemForm; part: "subs" | "backups"; id: number; phone?: boolean } = $props();

    const sub = $derived(part === "subs" ? form.subs.find((x) => x._id === id) : undefined);
    const row = $derived(sub ?? form.backups.find((x) => x._id === id));
    const cats: SelectOption[] = [{ value: "", label: "無" }, ...Object.entries(catTag).map(([label, bg]) => ({ value: label, label, bg }))];
</script>

{#if row}
    <div class="part" class:phone>
        <div class="wide"><TextField {phone} keep wrap bind:value={row.name} label="名稱" placeholder="名稱" /></div>
        {#if sub}<TextField {phone} keep type="time" maxHour={MAX_HOUR} bind:value={() => sub._time ?? sub.time, (v) => form.setTime(sub, v)} label="時間" clearable />{/if}
        <TextField {phone} keep type="number" min={0} unit="分" align="right" bind:value={() => row._stay ?? (row.stay ? String(row.stay) : ""), (v) => form.setStay(row, v)} label="停留時間" placeholder="停留" />
        <SelectField {phone} bind:value={() => row.category ?? "", (v) => (row.category = v)} options={cats} placeholder="分類" label="分類" />
        <div class="wide"><TextField {phone} keep autogrow bind:value={row.note} label="備註" placeholder="備註" /></div>
        {#if sub}
            <div class="pair">
                <TextField {phone} keep wrap bind:value={sub.meet} label="集合地點" placeholder="集合地點" />
                <TextField {phone} keep wrap bind:value={sub.via} label="預約方式" placeholder="預約方式" />
            </div>
        {/if}
    </div>
{/if}

<style>
    .part {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: var(--space-2);
    }
    .part > :global(*) {
        grid-column: span 2;
    }
    .part > .wide,
    .part > .pair {
        grid-column: 1 / -1;
    }
    .pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
    }
</style>
