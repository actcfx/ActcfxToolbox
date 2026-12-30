<script lang="ts">
    import { tick, untrack } from "svelte";
    import { Button, ChoiceChip, IconButton, ListRow, SelectField, TextField } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import DetailTools from "./DetailTools.svelte";
    import type { PlaceCandidate, PlaceSearchResponse } from "../../lib/mapsApi";
    import { stayWarnings } from "../../lib/stays";
    import { askDelete } from "../../design/confirmDelete.svelte";
    import { INFO_OPTIONS, NOTE_OPTIONS } from "../../design/partOptions";
    import { createPlaceLookup } from "../../design/placeLookup.svelte";
    import { StayForm } from "../../design/stayForm.svelte";
    import {
        stayDateOptions,
        type StayDayOption,
        type StayEditorDraft,
        type StayEditorResult,
    } from "../../design/stayPatch";
    import { focusInvalid } from "../../design/ui/focusInvalid";

    // 飯店住宿編輯與新增表單：支援外部傳入 StayForm（獨立於 .formbar 下）或 draft（嵌入 StaySheet／元件列表，自帶 sticky .head 與 DetailTools）。手機的「取消」和「儲存／加入」都浮在底部面板的右下角。
    let {
        form: formProp,
        draft,
        days,
        phone = false,
        onsave,
        oncancel,
        ondelete,
        onPlaceSearch,
        onPlaceResolve,
    }: {
        form?: StayForm;
        draft?: StayEditorDraft;
        days: StayDayOption[];
        phone?: boolean;
        onsave?: (res: StayEditorResult) => void;
        oncancel?: () => void;
        ondelete?: () => void;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
    } = $props();

    const embedded = untrack(() => !formProp);
    const internalForm = untrack(() => (formProp ? null : draft ? new StayForm(draft) : null));
    const f = $derived(formProp ?? internalForm!);
    let root: HTMLDivElement | undefined = $state();

    const hasLookup = $derived(!!(onPlaceSearch || onPlaceResolve));
    const lookup = createPlaceLookup({
        onApply: (cand) => f.applyPlace(cand),
        onClearPlace: () => {
            f.place = undefined;
        },
        getValue: () => f.name,
        enabled: () => hasLookup,
        onSearch: untrack(() => onPlaceSearch) ? (query) => onPlaceSearch!(query) : undefined,
        onResolve: untrack(() => onPlaceResolve) ? (input) => onPlaceResolve!(input) : undefined,
    });

    $effect(() => {
        if (!hasLookup) return;
        const targetForm = f;
        targetForm.setPendingLookup(
            {
                has: () => lookup.hasPending,
                wait: () => lookup.waitPending(),
            },
            "name",
        );
        return () => targetForm.setPendingLookup(null, "name");
    });
    $effect(() => () => lookup.destroy());

    // 離開或送出時內容有錯：游標移到第一個有錯的欄位
    $effect(() => {
        if (!f.attention) return;
        untrack(() => {
            void focusInvalid(root);
        });
    });

    const dateOpts = $derived(stayDateOptions(days, f.checkInDate, f.checkOutDate));
    // 只顯示錯誤；提醒在儲存後用通知顯示（stayNotice.ts）
    const dateErrors = $derived(
        stayWarnings({
            id: f.stayId || "preview",
            place: f.placeId || "preview",
            checkIn: { date: f.checkInDate, time: f.checkInTime || "15:00" },
            checkOut: { date: f.checkOutDate, time: f.checkOutTime || "11:00" },
        }).filter((w) => w.kind === "dates"),
    );

    function handleNameInput(v: string) {
        if (f.place && v.trim() !== f.place.name.trim()) f.place = undefined;
        lookup.handleInput(v);
    }

    async function add(part: "info" | "notes") {
        const key = `${part}:${f.add(part)}`;
        await tick();
        root?.querySelector<HTMLElement>(`[data-edit-part="${key}"] textarea`)?.focus();
    }

    async function finishSubmit() {
        if (!f.valid) {
            f.attention++;
            return;
        }
        onsave?.(f.result());
    }

    function submit() {
        if (!embedded) {
            onsave?.(f.result());
            return;
        }
        if (!f.hasPendingLookup()) {
            void finishSubmit();
            return;
        }
        void f.waitPendingLookup().then(() => finishSubmit());
    }

    function onkeydown(e: KeyboardEvent) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) submit();
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="detail editing stayform" class:phone class:embedded bind:this={root} {onkeydown}>
    {#if embedded}
        <div class="head">
            <h2>{f.isCreate ? "新增飯店" : "編輯飯店"}</h2>
            {#if !phone}<DetailTools form={f} onsave={submit} {oncancel} />{/if}
        </div>
    {/if}

    <div class="cell">
        <span class="lbl">飯店名稱</span>
        <div class="namewrap">
            <TextField
                {phone}
                keep
                wrap
                bind:value={f.name}
                label="飯店名稱"
                placeholder="輸入飯店名稱或貼上 Google 地圖網址"
                invalid={f.nameInvalid}
                hint={f.nameInvalid ? "請輸入飯店名稱" : ""}
                oninput={handleNameInput}
            />
            {#if lookup.hint}
                <p class="placehint" class:err={lookup.hintTone === "error"} role={lookup.hintTone === "error" ? "alert" : "status"}>{lookup.hint}</p>
            {/if}
            {#if lookup.suggestions.length > 0 && !lookup.busy}
                <div class="suglist nest" role="listbox" aria-label="地點搜尋建議" tabindex="-1">
                    {#each lookup.suggestions as s (s.googlePlaceId)}
                        <ListRow variant="result" option title={s.name} sub={s.address} onclick={() => void lookup.pickSuggestion(s)} />
                    {/each}
                </div>
            {/if}
        </div>
    </div>

    <section>
        <h3>入住與退房</h3>
        <div class="cells two">
            <div class="cell">
                <span class="lbl">入住日期</span>
                <SelectField
                    {phone}
                    value={f.checkInDate}
                    options={dateOpts.checkIn}
                    label="入住日期"
                    onchange={(v) => f.setCheckInDate(v, dateOpts.checkOut)}
                />
            </div>
            <div class="cell">
                <span class="lbl">入住時間</span>
                <TextField
                    {phone}
                    keep
                    bind:value={f.checkInTime}
                    type="time"
                    placeholder="15:00"
                    invalid={!f.checkInTimeValid}
                    label="入住時間"
                />
            </div>
        </div>
        <div class="cells two">
            <div class="cell">
                <span class="lbl">退房日期</span>
                <SelectField
                    {phone}
                    bind:value={f.checkOutDate}
                    options={dateOpts.checkOut}
                    label="退房日期"
                />
            </div>
            <div class="cell">
                <span class="lbl">退房時間</span>
                <TextField
                    {phone}
                    keep
                    bind:value={f.checkOutTime}
                    type="time"
                    placeholder="11:00"
                    invalid={!f.checkOutTimeValid}
                    label="退房時間"
                />
            </div>
        </div>
        <div class="cells two">
            <div class="cell">
                <span class="lbl">預計入住時間</span>
                <TextField
                    {phone}
                    keep
                    bind:value={f.plannedCheckIn}
                    type="time"
                    clearable
                    placeholder={f.checkInTime || "15:00"}
                    invalid={!f.plannedInValid || f.plannedInEarly}
                    label="預計入住時間"
                />
            </div>
            <div class="cell">
                <span class="lbl">預計退房時間</span>
                <TextField
                    {phone}
                    keep
                    bind:value={f.plannedCheckOut}
                    type="time"
                    clearable
                    placeholder={f.checkOutTime || "11:00"}
                    invalid={!f.plannedOutValid}
                    label="預計退房時間"
                />
            </div>
        </div>
        {#each dateErrors as w (w.kind)}
            <p class="warnline" role="alert">{w.message}</p>
        {/each}
        {#if f.plannedInEarly}
            <p class="warnline" role="alert">預計入住時間不能早於入住時間</p>
        {/if}
    </section>

    <section>
        <h3>寄放行李</h3>
        <div class="chips">
            <ChoiceChip
                label="入住前可寄放"
                tone="accent"
                size={phone ? "md" : "sm"}
                touch
                on={f.luggageBefore}
                onclick={() => (f.luggageBefore = !f.luggageBefore)}
            />
            <ChoiceChip
                label="退房後可寄放"
                tone="accent"
                size={phone ? "md" : "sm"}
                touch
                on={f.luggageAfter}
                onclick={() => (f.luggageAfter = !f.luggageAfter)}
            />
        </div>
    </section>

    <section>
        <div class="sechead">
            <h3>資訊</h3>
            <Button variant="soft" size={phone ? "md" : "sm"} label="＋ 新增" onclick={() => add("info")} />
        </div>
        {#each f.info as x (x._id)}
            <div class="line" data-edit-part={"info:" + x._id}>
                <SelectField {phone} short bind:value={x.k} options={INFO_OPTIONS(x.k)} label="資訊項目" />
                <div class="fill"><TextField {phone} keep textSize="body" wrap bind:value={x.v} label="資訊內容" placeholder="內容" /></div>
                <span class="del"><IconButton icon={ic.trash} label="刪除資訊" size={phone ? "md" : "sm"} onclick={() => f.remove("info", x._id)} /></span>
            </div>
        {/each}
    </section>

    <section>
        <div class="sechead">
            <h3>注意事項</h3>
            <Button variant="soft" size={phone ? "md" : "sm"} label="＋ 新增" onclick={() => add("notes")} />
        </div>
        {#each f.notes as x (x._id)}
            <div class="line" data-edit-part={"notes:" + x._id}>
                <SelectField {phone} short bind:value={x.kind} options={NOTE_OPTIONS} label="注意事項類別" />
                <div class="fill"><TextField {phone} keep textSize="body" wrap bind:value={x.text} label="注意事項內容" placeholder="內容" /></div>
                <span class="del"><IconButton icon={ic.trash} label="刪除注意事項" size={phone ? "md" : "sm"} onclick={() => f.remove("notes", x._id)} /></span>
            </div>
        {/each}
    </section>

    {#if !f.isCreate && ondelete}
        <div class="footer end">
            <Button variant="soft" tone="warn" size={phone ? "md" : "sm"} label="刪除飯店" onclick={() => void askDelete(draft?.name || f.name, () => ondelete?.())} />
        </div>
    {/if}
</div>
{#if phone}<DetailTools phone form={f} onsave={submit} {oncancel} />{/if}

<style>
    .detail :global(.tf) {
        scroll-margin: var(--space-4) 0;
    }
    .detail {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        color: var(--ink);
        font-size: var(--text-m);
        line-height: var(--line-m);
        --gap: var(--space-2);
        --box: var(--control-m);
    }
    .phone {
        --box: var(--control-l);
    }
    .embedded :global(.tf) {
        scroll-margin-top: calc(var(--control-l) + var(--space-8));
    }
    /* 手機的按鈕在右下角，標題跟著內容捲動 */
    .phone :global(.tf) {
        scroll-margin: var(--space-4) 0;
    }
    .phone .head {
        position: static;
        background: none;
    }
    .head {
        position: sticky;
        top: 0;
        z-index: 2;
        margin: calc(var(--space-1) * -1) 0 0;
        padding: var(--space-1) 0 var(--space-2);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        background: var(--editor-bg, var(--panel));
    }
    h2 {
        margin: 0;
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
    }
    section {
        display: flex;
        flex-direction: column;
        gap: var(--gap);
    }
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: var(--control-s);
    }
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .cells {
        display: grid;
        gap: var(--gap);
    }
    .two {
        grid-template-columns: repeat(2, minmax(0, 1fr));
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
    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
    }
    .warnline {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--warn);
    }
    .line {
        display: flex;
        align-items: flex-start;
        gap: var(--gap);
    }
    .fill {
        flex: 1;
        min-width: 0;
    }
    .del {
        flex: none;
        width: var(--control-s);
        height: var(--box);
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .phone .del {
        width: var(--box);
    }
    .footer {
        display: flex;
        justify-content: space-between;
    }
    .footer.end {
        justify-content: flex-end;
    }
</style>
