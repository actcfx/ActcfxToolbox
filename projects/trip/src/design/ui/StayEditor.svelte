<script lang="ts">
    import { Button, ChoiceChip, IconButton, SelectField, TextField, type SelectOption } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { normalizeTime, parseTimeMin } from "@toolbox/shared/ui/timeInput";
    import { isGoogleMapsUrl, type PlaceCandidate, type PlaceSearchResponse } from "../../lib/mapsApi";
    import { stayWarnings } from "../../lib/stays";
    import { tipTag, remindTag } from "../sample";
    import type { NoteKind } from "../itemPatch";
    import {
        stayDateOptions,
        type StayDayOption,
        type StayEditorDraft,
        type StayEditorResult,
    } from "../stayPatch";

    // 飯店住宿編輯與新增表單：支援 Google Places 搜尋與地圖網址解析、入住／退房日期與時間、寄放行李、資訊與備註編輯。
    let {
        draft,
        days,
        phone = false,
        onsave,
        oncancel,
        ondelete,
        onPlaceSearch,
        onPlaceResolve,
    }: {
        draft: StayEditorDraft;
        days: StayDayOption[];
        phone?: boolean;
        onsave: (res: StayEditorResult) => void;
        oncancel: () => void;
        ondelete?: () => void;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
    } = $props();

    let name = $state(draft.name);
    let checkInDate = $state(draft.checkInDate);
    let checkInTime = $state(draft.checkInTime);
    let checkOutDate = $state(draft.checkOutDate);
    let checkOutTime = $state(draft.checkOutTime);
    let plannedCheckIn = $state(draft.plannedCheckIn);
    let plannedCheckOut = $state(draft.plannedCheckOut);
    let luggageBefore = $state(draft.luggageBefore);
    let luggageAfter = $state(draft.luggageAfter);
    let triedSave = $state(false);

    let rowUid = 0;
    type InfoRow = { _id: number; k: string; v: string };
    type NoteRow = { _id: number; kind: NoteKind; text: string };
    let infoItems = $state<InfoRow[]>(draft.info.map((f) => ({ ...f, _id: ++rowUid })));
    let noteItems = $state<NoteRow[]>(draft.notes.map((n) => ({ ...n, _id: ++rowUid })));

    let resolvedPlace = $state<PlaceCandidate | null>(null);
    let suggestions = $state<PlaceCandidate[]>([]);
    let placeBusy = $state(false);
    let placeHint = $state("");
    let placeHintTone = $state<"muted" | "error">("muted");
    let searchDisabled = $state(false);
    let searchTimer = 0;
    let placeReqSeq = 0;

    $effect(() => () => clearTimeout(searchTimer));

    const dateOpts = $derived(stayDateOptions(days, checkInDate, checkOutDate));
    const datesValid = $derived(!!checkInDate && !!checkOutDate && checkOutDate > checkInDate);
    const checkInTimeValid = $derived(!checkInTime || (parseTimeMin(checkInTime) !== null && normalizeTime(checkInTime).valid));
    const checkOutTimeValid = $derived(!checkOutTime || (parseTimeMin(checkOutTime) !== null && normalizeTime(checkOutTime).valid));
    const plannedInValid = $derived(!plannedCheckIn || (parseTimeMin(plannedCheckIn) !== null && normalizeTime(plannedCheckIn).valid));
    const plannedOutValid = $derived(!plannedCheckOut || (parseTimeMin(plannedCheckOut) !== null && normalizeTime(plannedCheckOut).valid));
    const nameInvalid = $derived(triedSave && !name.trim());
    const canSave = $derived(
        !!name.trim() && datesValid && checkInTimeValid && checkOutTimeValid && plannedInValid && plannedOutValid,
    );

    const warnings = $derived(
        stayWarnings({
            id: draft.stayId || "preview",
            place: draft.placeId || "preview",
            checkIn: { date: checkInDate, time: checkInTime || "15:00" },
            checkOut: { date: checkOutDate, time: checkOutTime || "11:00" },
            ...(plannedCheckIn ? { plannedCheckIn } : {}),
            ...(plannedCheckOut ? { plannedCheckOut } : {}),
        }),
    );

    const noteKindOptions: SelectOption[] = [
        { value: "info", label: tipTag.info[0], bg: tipTag.info[1] },
        { value: "pitfall", label: tipTag.pitfall[0], bg: tipTag.pitfall[1] },
        { value: "food", label: tipTag.food[0], bg: tipTag.food[1] },
        { value: "remind", label: "提醒", bg: remindTag },
    ];
    const baseInfoKeys = ["地址", "訂單", "電話", "入住", "退房", "交通", "營業時間", "其他"];
    const infoOptionsFor = (cur: string): SelectOption[] => {
        const keys = cur && !baseInfoKeys.includes(cur) ? [cur, ...baseInfoKeys] : baseInfoKeys;
        return keys.map((k) => ({ value: k, label: k }));
    };

    function handleCheckInDateChange(nextIn: string) {
        checkInDate = nextIn;
        if (checkOutDate <= nextIn) {
            const nextOpt = dateOpts.checkOut.find((o) => o.value > nextIn);
            if (nextOpt) checkOutDate = nextOpt.value;
        }
    }

    function upsertInfoRow(k: string, v: string) {
        if (!v) return;
        const idx = infoItems.findIndex((f) => f.k === k);
        if (idx >= 0) {
            infoItems = infoItems.map((f, i) => (i === idx ? { ...f, v } : f));
        } else {
            infoItems = [...infoItems, { _id: ++rowUid, k, v }];
        }
    }

    function applyResolvedPlace(cand: PlaceCandidate) {
        resolvedPlace = cand;
        name = cand.name;
        if (cand.address) upsertInfoRow("地址", cand.address);
        if (cand.openHours) upsertInfoRow("營業時間", cand.openHours);
    }

    function handleNameInput(v: string) {
        clearTimeout(searchTimer);
        if (resolvedPlace && v.trim() !== resolvedPlace.name) {
            resolvedPlace = null;
        }
        suggestions = [];

        const q = v.trim();
        if (!q) {
            placeBusy = false;
            placeHint = "";
            placeHintTone = "muted";
            return;
        }
        if (isGoogleMapsUrl(q)) {
            if (!onPlaceResolve) return;
            const seq = ++placeReqSeq;
            placeBusy = true;
            placeHintTone = "muted";
            placeHint = "正在解析 Google 地圖連結…";
            searchTimer = window.setTimeout(() => {
                onPlaceResolve({ url: q })
                    .then((cand) => {
                        if (seq !== placeReqSeq) return;
                        placeBusy = false;
                        if (cand) {
                            applyResolvedPlace(cand);
                            placeHintTone = "muted";
                            placeHint = "已從 Google 地圖帶入地點資訊";
                        } else {
                            placeHintTone = "error";
                            placeHint = "無法解析這個地圖連結，可直接手動輸入名稱";
                        }
                    })
                    .catch(() => {
                        if (seq !== placeReqSeq) return;
                        placeBusy = false;
                        placeHintTone = "error";
                        placeHint = "無法解析這個地圖連結，可直接手動輸入名稱";
                    });
            }, 180);
            return;
        }

        placeBusy = false;
        placeHint = "";
        placeHintTone = "muted";
        if (q.length < 2 || !onPlaceSearch || searchDisabled) return;
        const seq = ++placeReqSeq;
        searchTimer = window.setTimeout(() => {
            if (seq !== placeReqSeq || name.trim() !== q) return;
            placeHintTone = "muted";
            placeHint = "正在搜尋 Google 地圖…";
            onPlaceSearch(q)
                .then((raw) => {
                    if (seq !== placeReqSeq || name.trim() !== q) return;
                    const res: PlaceSearchResponse = Array.isArray(raw) ? { status: "ok", places: raw } : raw;
                    if (res.status === "disabled") {
                        searchDisabled = true;
                        suggestions = [];
                        placeHint = "";
                        placeHintTone = "muted";
                        return;
                    }
                    if (res.status === "error") {
                        suggestions = [];
                        placeHintTone = "error";
                        placeHint = res.message || "搜尋失敗，請稍後再試或直接手動輸入";
                        return;
                    }
                    if (res.places.length > 0) {
                        suggestions = res.places;
                        placeHint = "";
                        placeHintTone = "muted";
                    } else {
                        suggestions = [];
                        placeHintTone = "muted";
                        placeHint = "Google 地圖查無相符地點，可直接手動輸入";
                    }
                })
                .catch(() => {
                    if (seq !== placeReqSeq) return;
                    suggestions = [];
                    placeHintTone = "error";
                    placeHint = "搜尋失敗，請稍後再試或直接手動輸入";
                });
        }, 350);
    }

    async function pickSuggestion(cand: PlaceCandidate) {
        suggestions = [];
        applyResolvedPlace(cand);
        placeHintTone = "muted";
        if (!onPlaceResolve) {
            placeHint = "已從 Google 地圖帶入地點資訊";
            return;
        }
        const seq = ++placeReqSeq;
        placeBusy = true;
        placeHint = "正在帶入詳細資訊…";
        try {
            const full = await onPlaceResolve({ placeId: cand.googlePlaceId });
            if (seq !== placeReqSeq) return;
            placeBusy = false;
            if (full) applyResolvedPlace(full);
            placeHint = "已從 Google 地圖帶入地點資訊";
        } catch {
            if (seq !== placeReqSeq) return;
            placeBusy = false;
            placeHint = "已套用基本地點資訊";
        }
    }

    function addInfo() {
        const defaultKey = infoItems.some((f) => f.k === "地址") ? "訂單" : "地址";
        infoItems = [...infoItems, { _id: ++rowUid, k: defaultKey, v: "" }];
    }
    function removeInfo(id: number) {
        infoItems = infoItems.filter((f) => f._id !== id);
    }
    function addNote() {
        noteItems = [...noteItems, { _id: ++rowUid, kind: "info", text: "" }];
    }
    function removeNote(id: number) {
        noteItems = noteItems.filter((n) => n._id !== id);
    }

    function submit() {
        triedSave = true;
        if (!canSave) return;
        onsave({
            name: name.trim(),
            checkInDate,
            checkInTime: checkInTime.trim() || "15:00",
            checkOutDate,
            checkOutTime: checkOutTime.trim() || "11:00",
            plannedCheckIn: plannedCheckIn.trim(),
            plannedCheckOut: plannedCheckOut.trim(),
            luggageBefore,
            luggageAfter,
            info: infoItems.map(({ k, v }) => ({ k, v })),
            notes: noteItems.map(({ kind, text }) => ({ kind, text })),
            ...(resolvedPlace ? { place: resolvedPlace } : {}),
        });
    }
</script>

<div class="editor" class:phone>
    <div class="head">
        <div class="headtitle">
            <h2>{draft.mode === "create" ? "新增飯店" : "編輯飯店"}</h2>
        </div>
        <div class="headacts">
            <Button variant="plain" size={phone ? "md" : "sm"} label="取消" onclick={oncancel} />
            <Button
                variant="primary"
                size={phone ? "md" : "sm"}
                label={draft.mode === "create" ? "加入" : "儲存"}
                disabled={!canSave}
                onclick={submit}
            />
        </div>
    </div>

    <section>
        <h3>飯店名稱</h3>
        <TextField
            {phone}
            wrap
            bind:value={name}
            label="飯店名稱"
            placeholder="輸入飯店名稱或貼上 Google 地圖網址"
            invalid={nameInvalid}
            clearable
            oninput={handleNameInput}
        />
        {#if placeHint}
            <p class="placehint" class:err={placeHintTone === "error"} role={placeHintTone === "error" ? "alert" : "status"}>{placeHint}</p>
        {/if}
        {#if suggestions.length > 0 && !placeBusy}
            <div class="suglist" role="listbox" aria-label="地點搜尋建議">
                {#each suggestions as s (s.googlePlaceId)}
                    <button type="button" class="sugitem" role="option" aria-selected="false" onclick={() => void pickSuggestion(s)}>
                        <span class="sugname">{s.name}</span>
                        {#if s.address}<span class="sugaddr">{s.address}</span>{/if}
                    </button>
                {/each}
            </div>
        {/if}
    </section>

    <section>
        <h3>入住與退房</h3>
        <div class="row2">
            <div class="col">
                <span class="lbl">入住日期</span>
                <SelectField
                    {phone}
                    value={checkInDate}
                    options={dateOpts.checkIn}
                    label="入住日期"
                    onchange={handleCheckInDateChange}
                />
            </div>
            <div class="col">
                <span class="lbl">入住時間</span>
                <TextField
                    {phone}
                    bind:value={checkInTime}
                    type="time"
                    placeholder="15:00"
                    invalid={!checkInTimeValid}
                    label="入住時間"
                />
            </div>
        </div>
        <div class="row2">
            <div class="col">
                <span class="lbl">退房日期</span>
                <SelectField
                    {phone}
                    bind:value={checkOutDate}
                    options={dateOpts.checkOut}
                    label="退房日期"
                />
            </div>
            <div class="col">
                <span class="lbl">退房時間</span>
                <TextField
                    {phone}
                    bind:value={checkOutTime}
                    type="time"
                    placeholder="11:00"
                    invalid={!checkOutTimeValid}
                    label="退房時間"
                />
            </div>
        </div>
        <div class="row2">
            <div class="col">
                <span class="lbl">預計入住時間</span>
                <TextField
                    {phone}
                    bind:value={plannedCheckIn}
                    type="time"
                    clearable
                    placeholder={checkInTime || "15:00"}
                    invalid={!plannedInValid}
                    label="預計入住時間"
                />
            </div>
            <div class="col">
                <span class="lbl">預計退房時間</span>
                <TextField
                    {phone}
                    bind:value={plannedCheckOut}
                    type="time"
                    clearable
                    placeholder={checkOutTime || "11:00"}
                    invalid={!plannedOutValid}
                    label="預計退房時間"
                />
            </div>
        </div>
        {#each warnings as w (w.kind)}
            <p class="warnline" class:err={w.kind === "dates"} role={w.kind === "dates" ? "alert" : "status"}>
                {w.message}
            </p>
        {/each}
    </section>

    <section>
        <h3>寄放行李</h3>
        <div class="chips">
            <ChoiceChip
                label="入住前可寄放"
                tone="accent"
                size={phone ? "md" : "sm"}
                on={luggageBefore}
                onclick={() => (luggageBefore = !luggageBefore)}
            />
            <ChoiceChip
                label="退房後可寄放"
                tone="accent"
                size={phone ? "md" : "sm"}
                on={luggageAfter}
                onclick={() => (luggageAfter = !luggageAfter)}
            />
        </div>
    </section>

    <section>
        <div class="sechead">
            <h3>資訊</h3>
            <Button variant="soft" size="sm" label="＋ 新增" onclick={addInfo} />
        </div>
        {#each infoItems as f (f._id)}
            <div class="editrow top">
                <div class="kind-info">
                    <SelectField {phone} bind:value={f.k} options={infoOptionsFor(f.k)} label="資訊項目" />
                </div>
                <div class="grow">
                    <TextField {phone} wrap bind:value={f.v} label="資訊內容" placeholder="輸入內容" clearable />
                </div>
                <div class="delwrap">
                    <IconButton icon={ic.trash} label="刪除資訊" size={phone ? "md" : "sm"} onclick={() => removeInfo(f._id)} />
                </div>
            </div>
        {/each}
    </section>

    <section>
        <div class="sechead">
            <h3>備註與注意事項</h3>
            <Button variant="soft" size="sm" label="＋ 新增" onclick={addNote} />
        </div>
        {#each noteItems as n (n._id)}
            <div class="editrow top">
                <div class="kind-note">
                    <SelectField {phone} bind:value={n.kind} options={noteKindOptions} label="備註標籤" />
                </div>
                <div class="grow">
                    <TextField {phone} bind:value={n.text} autogrow label="備註內容" placeholder="輸入備註、踩雷提醒或注意事項" />
                </div>
                <div class="delwrap">
                    <IconButton icon={ic.trash} label="刪除備註" size={phone ? "md" : "sm"} onclick={() => removeNote(n._id)} />
                </div>
            </div>
        {/each}
    </section>

    {#if draft.mode === "edit" && ondelete}
        <div class="footer end">
            <Button variant="soft" tone="warn" size={phone ? "lg" : "md"} icon={ic.trash} label="刪除飯店" onclick={ondelete} />
        </div>
    {/if}
</div>

<style>
    .editor {
        display: flex;
        flex-direction: column;
        gap: 16px;
        color: var(--ink);
        font-size: 14px;
        line-height: 1.5;
    }
    .head {
        position: sticky;
        top: 0;
        z-index: 2;
        margin: -4px 0 0;
        padding: 4px 0 8px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        background: var(--editor-bg, var(--panel));
    }
    h2 {
        margin: 0;
        font-size: 20px;
        line-height: 1.3;
        font-weight: var(--bold);
    }
    .phone h2 {
        font-size: 22px;
    }
    .headtitle {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
    }
    .headacts {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
    }
    section {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    h3 {
        margin: 0;
        font-size: 14px;
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .lbl {
        font-size: 12px;
        color: var(--ink2);
    }
    .col {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
    }
    .row2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
    }
    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    .warnline {
        margin: 0;
        font-size: 12px;
        color: var(--warn);
    }
    .footer {
        padding-top: 4px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
    }
    .footer.end {
        justify-content: flex-end;
    }
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .editrow {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .editrow.top {
        align-items: flex-start;
    }
    .kind-info {
        width: 108px;
        flex: none;
    }
    .phone .kind-info {
        width: 120px;
    }
    .kind-note {
        width: 88px;
        flex: none;
    }
    .phone .kind-note {
        width: 98px;
    }
    .grow {
        flex: 1;
        min-width: 0;
    }
    .delwrap {
        flex: none;
        height: 36px;
        display: flex;
        align-items: center;
    }
    .phone .delwrap {
        height: 44px;
    }
    .placehint {
        margin: 0;
        font-size: 12px;
        color: var(--ink2);
    }
    .placehint.err {
        color: var(--warn);
    }
    .suglist {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 4px;
        border-radius: 10px;
        background: var(--card);
        box-shadow: var(--pop-shadow);
    }
    .sugitem {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        padding: 8px 10px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ink);
        text-align: left;
        cursor: pointer;
    }
    @media (hover: hover) {
        .sugitem:hover {
            background: var(--sub);
        }
    }
    .sugitem:active {
        background: var(--sub-press);
    }
    .sugname {
        font-size: 14px;
        font-weight: var(--bold);
    }
    .sugaddr {
        font-size: 12px;
        color: var(--ink2);
    }
</style>
