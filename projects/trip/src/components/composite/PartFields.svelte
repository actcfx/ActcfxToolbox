<script lang="ts">
    import { IconButton, SelectField, TextField, type SelectOption } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { MAX_HOUR } from "../../design/clock.svelte";
    import type { ItemForm } from "../../design/itemForm.svelte";
    import { catTag } from "../../design/tags";

    // 一個子行程或備案的欄位：編輯時原地取代行程卡。頂列左側是分類、右側是收起與刪除，下方依序是名稱、時間／停留、備註與集合／預約
    let {
        form,
        part,
        id,
        phone = false,
        keepPrefix,
        what = "",
        onclose,
        ondelete,
    }: {
        form: ItemForm;
        part: "subs" | "backups";
        id: number;
        phone?: boolean;
        keepPrefix?: string;
        what?: string;
        onclose?: () => void;
        ondelete?: () => void;
    } = $props();

    const sub = $derived(part === "subs" ? form.subs.find((x) => x._id === id) : undefined);
    const row = $derived(sub ?? form.backups.find((x) => x._id === id));
    const cats: SelectOption[] = [{ value: "", label: "無" }, ...Object.entries(catTag).map(([label, bg]) => ({ value: label, label, bg }))];
</script>

{#if row}
    <div class="part" class:phone>
        <div class="parthead">
            <div class="cat" data-keep={keepPrefix ? keepPrefix + ":cat" : undefined} data-after={keepPrefix ? "" : undefined}>
                <SelectField {phone} short bind:value={() => row.category ?? "", (v) => (row.category = v)} options={cats} placeholder="分類" label="分類" />
            </div>
            {#if onclose || ondelete}
                <div class="partacts bare-ib" data-keep={keepPrefix ? keepPrefix + ":acts" : undefined} data-after={keepPrefix ? "" : undefined}>
                    {#if onclose}<IconButton icon={ic.chev} turn={-90} label="收起" size={phone ? "md" : "sm"} onclick={onclose} />{/if}
                    {#if ondelete}<IconButton icon={ic.trash} label={"刪除" + (what || "")} size={phone ? "md" : "sm"} onclick={ondelete} />{/if}
                </div>
            {/if}
        </div>
        <div class="cell">
            <span class="lbl" data-keep={keepPrefix ? keepPrefix + ":label-name" : undefined} data-after={keepPrefix ? "" : undefined}>名稱</span>
            <div data-keep={keepPrefix ? keepPrefix + ":name" : undefined} data-text={keepPrefix ? "" : undefined}>
                <TextField {phone} keep wrap bind:value={row.name} label="名稱" placeholder="名稱" />
            </div>
        </div>
        {#if sub}
            <div class="pair">
                <div class="cell">
                    <span class="lbl" data-keep={keepPrefix ? keepPrefix + ":label-time" : undefined} data-after={keepPrefix && sub.time ? "" : undefined}>時間</span>
                    <div data-keep={keepPrefix ? keepPrefix + ":time" : undefined} data-text={keepPrefix ? "" : undefined}>
                        <TextField {phone} keep type="time" maxHour={MAX_HOUR} bind:value={() => sub._time ?? sub.time, (v) => form.setTime(sub, v)} label="時間" clearable />
                    </div>
                </div>
                <div class="cell" data-keep={keepPrefix ? keepPrefix + ":stay" : undefined}>
                    <span class="lbl">停留時間</span>
                    <TextField {phone} keep type="number" min={0} unit="分" align="right" bind:value={() => row._stay ?? (row.stay ? String(row.stay) : ""), (v) => form.setStay(row, v)} label="停留時間" placeholder="停留" />
                </div>
            </div>
        {:else}
            <div class="cell" data-keep={keepPrefix ? keepPrefix + ":stay" : undefined}>
                <span class="lbl">停留時間</span>
                <TextField {phone} keep type="number" min={0} unit="分" align="right" bind:value={() => row._stay ?? (row.stay ? String(row.stay) : ""), (v) => form.setStay(row, v)} label="停留時間" placeholder="停留" />
            </div>
        {/if}
        <div class="cell" data-keep={keepPrefix ? keepPrefix + ":note" : undefined}>
            <span class="lbl">備註</span>
            <TextField {phone} keep autogrow bind:value={row.note} label="備註" placeholder="備註" />
        </div>
        {#if sub}
            <div class="pair" data-keep={keepPrefix ? keepPrefix + ":extra" : undefined}>
                <div class="cell">
                    <span class="lbl">集合地點</span>
                    <TextField {phone} keep wrap bind:value={sub.meet} label="集合地點" placeholder="集合地點" />
                </div>
                <div class="cell">
                    <span class="lbl">預約方式</span>
                    <TextField {phone} keep wrap bind:value={sub.via} label="預約方式" placeholder="預約方式" />
                </div>
            </div>
        {/if}
    </div>
{/if}

<style>
    .part {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-m);
        background: var(--fill);
        box-shadow: var(--card-shadow);
    }
    /* 電腦深色模式的 --fill 和 --sub 同色，卡片內欄位改用 --chip-on 保持對比 */
    .part:not(.phone) {
        --field-bg: var(--if-light, var(--sub)) var(--if-dark, var(--chip-on));
        --field-bg-hover: var(--if-light, var(--sub-hover)) var(--if-dark, var(--chip-on-hover));
        --field-bg-focus: var(--if-light, var(--sub-hover)) var(--if-dark, var(--chip-on-hover));
    }
    .parthead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .cat {
        min-width: 0;
    }
    .partacts {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        flex: none;
    }
    .cell {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .lbl {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
    }
</style>
