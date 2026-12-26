<script lang="ts">
    import { Button, ChoiceChip, IconButton, ListRow, Segmented, SelectField, TextField, type SelectOption } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { minutesOk } from "@toolbox/shared/ui/numberInput";
    import { calcDurationMin, calcEndTime, normalizeTime, parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
    import { clockText, fieldTime, MAX_HOUR } from "../../design/clock.svelte";
    import { isGoogleMapsUrl, type PlaceCandidate, type PlaceSearchResponse } from "../../lib/mapsApi";
    import { CAT_TO_ZH } from "../../design/docAdapter";
    import ItemEditor from "./ItemEditor.svelte";
    import TripCard from "./TripCard.svelte";
    import { catTag, priorityTag, remindTag, tipTag } from "../../design/tags";
    import { durText, type Row, type RowKind } from "../../design/timeline";
    import { exclusiveField } from "../../design/ui/exclusiveField";
    import { focusInvalid } from "../../design/ui/focusInvalid";
    import {
        backupToDraft,
        resultToBackupDraft,
        resultToSubDraft,
        shownMinutes,
        subToDraft,
        type BackupDraft,
        type ItemEditorDraft,
        type ItemEditorResult,
        type NoteKind,
        type SubDraft,
    } from "../../design/itemPatch";

    // 行程編輯與新增表單：由 TextField、SelectField、ChoiceChip、Button、IconButton、Segmented 與 TripCard 組成，
    // 支援一般行程、預約、子行程、備案、班機與飯店變種，以及資訊與備註／注意事項編輯。
    let {
        draft,
        days,
        phone = false,
        onsave,
        oncancel,
        ondelete,
        ontoPool,
        onPlaceSearch,
        onPlaceResolve,
    }: {
        draft: ItemEditorDraft;
        days: { n: string; label: string }[];
        phone?: boolean;
        onsave: (res: ItemEditorResult) => void;
        oncancel: () => void;
        ondelete?: () => void;
        ontoPool?: () => void;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
    } = $props();

    let name = $state(draft.name);
    let dayIndex = $state(draft.dayIndex);
    let start = $state(draft.start);
    let booked = $state(draft.booked);
    let hold = $state(draft.hold);
    let end = $state(draft.end);
    let duration = $state(draft.duration);
    let queue = $state(draft.queue);
    let lead = $state(draft.lead);
    let clearName = $state(draft.clearName);
    let clearMin = $state(draft.clearMin);
    let category = $state(draft.category);
    let priority = $state(draft.priority);
    let note = $state(draft.note || "");
    let meet = $state(draft.meet || "");
    let via = $state(draft.via || "");
    let flight = $state<"arrive" | "depart" | undefined>(draft.flight);
    let triedSave = $state(false);

    let rowUid = 0;
    type SubRow = SubDraft & { _id: number };
    type BackupRow = BackupDraft & { _id: number };
    type InfoRow = { _id: number; k: string; v: string };
    type NoteRow = { _id: number; kind: NoteKind; text: string };

    let subs = $state<SubRow[]>(draft.subs.map((s) => ({ ...s, _id: ++rowUid })));
    let backups = $state<BackupRow[]>(draft.backups.map((b) => ({ ...b, _id: ++rowUid })));
    let infoItems = $state<InfoRow[]>(draft.info.map((f) => ({ ...f, _id: ++rowUid })));
    let noteItems = $state<NoteRow[]>(draft.notes.map((n) => ({ ...n, _id: ++rowUid })));

    type ChildEdit =
        | { kind: "sub"; id: number | null; draft: ItemEditorDraft }
        | { kind: "backup"; id: number | null; draft: ItemEditorDraft }
        | null;
    let childEdit = $state<ChildEdit>(null);
    let childKey = $state(0);
    let navFrom = $state(0);
    let rootEl: HTMLDivElement | undefined = $state();
    let savedScroll = 0;

    let resolvedPlace = $state<PlaceCandidate | null>(null);
    let suggestions = $state<PlaceCandidate[]>([]);
    let placeBusy = $state(false);
    let placeHint = $state("");
    let placeHintTone = $state<"muted" | "error">("muted");
    let searchDisabled = $state(false);
    let searchTimer = 0;
    let placeReqSeq = 0;

    $effect(() => () => clearTimeout(searchTimer));

    const isFlight = $derived(draft.mode === "flight" || draft.mode === "flight-create");
    const isHotelAm = $derived(draft.mode === "hotel-am");
    const isHotelPm = $derived(draft.mode === "hotel-pm");
    const isRegular = $derived(draft.mode === "create" || draft.mode === "edit");
    const isPool = $derived(draft.mode === "pool-create" || draft.mode === "pool-edit");
    const isSub = $derived(draft.mode === "sub-create" || draft.mode === "sub-edit");
    const isBackup = $derived(draft.mode === "backup-create" || draft.mode === "backup-edit");
    const isChild = $derived(isSub || isBackup);
    const isCreate = $derived(
        draft.mode === "create" ||
            draft.mode === "flight-create" ||
            draft.mode === "sub-create" ||
            draft.mode === "backup-create" ||
            draft.mode === "pool-create",
    );

    const effStart = $derived(start ? (parseTimeMin(start) !== null ? start : "") : draft.autoStart);
    const endAuto = $derived(end ? "" : calcEndTime(effStart, duration));
    // 結束時間是凌晨、比開始時間早：當成隔天（22:00 → 01:00 是 25:00）
    const effEnd = $derived(rollPastMidnight(effStart, end));
    const minCalc = $derived(end ? calcDurationMin(effStart, effEnd) : null);
    const minAuto = $derived(duration ? "" : end ? (minCalc !== null ? String(minCalc) : "？") : "0");
    const endInvalid = $derived(!!end && parseTimeMin(end) !== null && parseTimeMin(effStart) !== null && minCalc === null);

    const startValid = $derived(!start || normalizeTime(start, isHotelAm ? 23 : MAX_HOUR).valid);
    const endValid = $derived(!end || (normalizeTime(end, MAX_HOUR).valid && !endInvalid));
    const flightTimeValid = $derived(!isFlight || (parseTimeMin(start) !== null && normalizeTime(start, MAX_HOUR).valid));
    const hotelTimeValid = $derived(!isHotelAm || (parseTimeMin(start) !== null && normalizeTime(start).valid));
    const nameInvalid = $derived(triedSave && !name.trim());
    const minutesValid = $derived(shownMinutes({ mode: draft.mode, flight, start, booked, duration, queue, lead, hold, clearMin }).every(minutesOk));
    // 每個欄位的內容都正確；名稱空白另外檢查
    const fieldsValid = $derived(startValid && endValid && flightTimeValid && hotelTimeValid && minutesValid);
    const canSave = $derived(!!name.trim() && fieldsValid);

    const heading = $derived(
        draft.mode === "create"
            ? "新增行程"
            : draft.mode === "flight-create"
              ? "新增班機"
              : draft.mode === "pool-create"
                ? "新增地點"
                : draft.mode === "pool-edit"
                  ? "編輯地點"
                  : draft.mode === "sub-create"
                    ? "新增子行程"
                    : draft.mode === "sub-edit"
                      ? "編輯子行程"
                      : draft.mode === "backup-create"
                        ? "新增備案"
                        : draft.mode === "backup-edit"
                          ? "編輯備案"
                          : draft.mode === "flight"
                            ? "編輯班機"
                            : draft.mode === "hotel-am"
                              ? draft.checkout
                                  ? "退房飯店"
                                  : "出發飯店"
                              : draft.mode === "hotel-pm"
                                ? "返回飯店"
                                : "編輯行程",
    );

    const categoryOptions: SelectOption[] = [
        { value: "", label: "無" },
        { value: "景點", label: "景點", bg: catTag["景點"] },
        { value: "美食", label: "美食", bg: catTag["美食"] },
        { value: "購物", label: "購物", bg: catTag["購物"] },
        { value: "其他", label: "其他", bg: catTag["其他"] },
    ];
    const priorityOptions: SelectOption[] = [
        { value: "", label: "無" },
        { value: "必去", label: "必去", bg: priorityTag["必去"] },
        { value: "想去", label: "想去", bg: priorityTag["想去"] },
    ];
    const noteKindOptions: SelectOption[] = [
        { value: "info", label: tipTag.info[0], bg: tipTag.info[1] },
        { value: "pitfall", label: tipTag.pitfall[0], bg: tipTag.pitfall[1] },
        { value: "food", label: tipTag.food[0], bg: tipTag.food[1] },
        { value: "remind", label: "提醒", bg: remindTag },
    ];
    const baseInfoKeys = ["營業時間", "地址", "門票", "集合地點", "預約方式", "訂單", "航班", "入住", "退房", "交通", "其他"];
    const infoOptionsFor = (cur: string): SelectOption[] => {
        const keys = cur && !baseInfoKeys.includes(cur) ? [cur, ...baseInfoKeys] : baseInfoKeys;
        return keys.map((k) => ({ value: k, label: k }));
    };
    const dayOptions = $derived<SelectOption[]>(days.map((d, i) => ({ value: String(i), label: `${d.n} ${d.label}` })));

    const posInt = (raw: string): number | undefined => {
        if (raw.trim() === "") return undefined;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
    };

    // 結束時間和停留時間只留一個
    const exclusive = exclusiveField();
    function onEnd(v: string, done = false) {
        duration = exclusive(duration, parseTimeMin(v) !== null, done);
        if (done) end = rollPastMidnight(effStart, v);
    }
    function onDuration(v: string, done = false) {
        end = exclusive(end, !!v && minutesOk(v), done);
    }

    const anySubTime = $derived(subs.some((s) => !!s.time));

    function findScroller(): HTMLElement | null {
        let p = rootEl?.parentElement ?? null;
        while (p && p !== document.documentElement) {
            const ov = getComputedStyle(p).overflowY;
            if (ov === "auto" || ov === "scroll") return p;
            p = p.parentElement;
        }
        return null;
    }

    function openChild(kind: "sub" | "backup", id: number | null, d: ItemEditorDraft) {
        const scroller = findScroller();
        savedScroll = scroller?.scrollTop ?? 0;
        navFrom = 24;
        childKey += 1;
        childEdit = { kind, id, draft: d };
        requestAnimationFrame(() => {
            const s = findScroller();
            if (s) s.scrollTop = 0;
        });
    }

    function closeChild() {
        navFrom = -24;
        childEdit = null;
        requestAnimationFrame(() => {
            const s = findScroller();
            if (s) s.scrollTop = savedScroll;
        });
    }

    function openCreateSub() {
        openChild("sub", null, subToDraft(null));
    }
    function openEditSub(id: number) {
        const target = subs.find((s) => s._id === id);
        if (!target) return;
        openChild("sub", id, subToDraft(target));
    }
    function removeSub(id: number) {
        subs = subs.filter((s) => s._id !== id);
    }
    function openCreateBackup() {
        openChild("backup", null, backupToDraft(null));
    }
    function openEditBackup(id: number) {
        const target = backups.find((b) => b._id === id);
        if (!target) return;
        openChild("backup", id, backupToDraft(target));
    }
    function removeBackup(id: number) {
        backups = backups.filter((b) => b._id !== id);
    }

    function saveChild(res: ItemEditorResult) {
        if (!childEdit) return;
        if (childEdit.kind === "sub") {
            const next = resultToSubDraft(res);
            if (childEdit.id === null) {
                subs = [...subs, { ...next, _id: ++rowUid }];
            } else {
                subs = subs.map((s) => (s._id === childEdit!.id ? { ...next, _id: s._id } : s));
            }
        } else {
            const next = resultToBackupDraft(res);
            if (childEdit.id === null) {
                backups = [...backups, { ...next, _id: ++rowUid }];
            } else {
                backups = backups.map((b) => (b._id === childEdit!.id ? { ...next, _id: b._id } : b));
            }
        }
        closeChild();
    }

    function deleteChild() {
        if (!childEdit || childEdit.id === null) {
            closeChild();
            return;
        }
        if (childEdit.kind === "sub") removeSub(childEdit.id);
        else removeBackup(childEdit.id);
        closeChild();
    }

    function subRowOf(s: SubRow): Row {
        return {
            id: "ed-sub-" + s._id,
            kind: "plain" as RowKind,
            place: s.name,
            time: s.time,
            end: "",
            name: s.name,
            fixed: !!(s.meet || s.via),
            keepTime: anySubTime,
            tags: s.category && catTag[s.category] ? [{ label: s.category, bg: catTag[s.category] }] : [],
            meta: [s.stay ? "停留 " + durText(s.stay) : "", s.note].filter(Boolean),
            lines: [...(s.meet ? [{ k: "集合地點", v: s.meet }] : []), ...(s.via ? [{ k: "預約方式", v: s.via, link: true }] : [])],
            actions: true,
            onPick: () => openEditSub(s._id),
            op: 1,
        };
    }

    function backupRowOf(b: BackupRow): Row {
        return {
            id: "ed-bk-" + b._id,
            kind: "plain" as RowKind,
            place: b.name,
            time: "",
            end: "",
            name: b.name,
            fixed: false,
            tags: b.category && catTag[b.category] ? [{ label: b.category, bg: catTag[b.category] }] : [],
            meta: [b.stay ? "停留 " + durText(b.stay) : "", b.note].filter(Boolean),
            actions: true,
            onPick: () => openEditBackup(b._id),
            op: 1,
        };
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
        if (cand.category && !isHotelAm && !isHotelPm && !isFlight) {
            const zh = CAT_TO_ZH[cand.category];
            if ((zh === "景點" || zh === "美食" || zh === "購物" || zh === "其他") && (isCreate || !category)) {
                category = zh;
            }
        }
        if (cand.address) upsertInfoRow("地址", cand.address);
        if (cand.openHours) upsertInfoRow("營業時間", cand.openHours);
    }

    function handleNameInput(v: string) {
        clearTimeout(searchTimer);
        if (resolvedPlace && v.trim() !== resolvedPlace.name) {
            resolvedPlace = null;
        }
        suggestions = [];
        if (isChild) return;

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
        const defaultKey = isFlight ? (infoItems.some((f) => f.k === "航班") ? "訂單" : "航班") : "營業時間";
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
        if (!canSave) return void focusInvalid(rootEl);
        onsave({
            dayIndex,
            name: name.trim(),
            start: isPool ? "" : start,
            booked: isPool ? false : isSub ? !!(meet.trim() || via.trim()) : start ? booked : false,
            hold: start && booked && isRegular ? (posInt(hold) ?? 10) : undefined,
            end: isPool ? "" : effEnd,
            duration: !isPool && end ? undefined : posInt(duration),
            queue: posInt(queue),
            lead: posInt(lead),
            clearName: clearName.trim(),
            clearMin: posInt(clearMin),
            category,
            priority,
            subs: isRegular
                ? subs.map(({ time, name: sName, stay, note: sNote, category: sCat, meet: sMeet, via: sVia }) => ({
                      time,
                      name: sName,
                      stay,
                      note: sNote,
                      category: sCat,
                      meet: sMeet,
                      via: sVia,
                  }))
                : [],
            backups: isRegular ? backups.map(({ name: bName, note: bNote, category: bCat, stay: bStay }) => ({ name: bName, note: bNote, category: bCat, stay: bStay })) : [],
            info: !isChild ? infoItems.map(({ k, v }) => ({ k, v })) : [],
            notes: !isChild ? noteItems.map(({ kind, text }) => ({ kind, text })) : [],
            note: isChild ? note.trim() : undefined,
            meet: isSub ? meet.trim() : undefined,
            via: isSub ? via.trim() : undefined,
            flight,
            ...(resolvedPlace && !isChild ? { place: resolvedPlace } : {}),
        });
    }
    function backOrSave() {
        if (canSave || !fieldsValid) submit();
        else oncancel();
    }
</script>

<div class="editor-host" bind:this={rootEl}>
    {#if childEdit}
        <div class="page-in" style:--page-from="{navFrom}px">
            {#key childKey}
                <ItemEditor
                    {phone}
                    draft={childEdit.draft}
                    days={[]}
                    onsave={saveChild}
                    oncancel={closeChild}
                    ondelete={childEdit.id !== null ? deleteChild : undefined}
                />
            {/key}
        </div>
    {:else}
        <div class="editor" class:phone class:page-in={navFrom !== 0} style:--page-from="{navFrom}px">
            <div class="head">
                <div class="headtitle">
                    {#if isChild}
                        <IconButton icon={ic.back} label="返回" size={phone ? "md" : "sm"} onclick={backOrSave} />
                    {/if}
                    <h2>{heading}</h2>
                </div>
                <div class="headacts">
                    {#if !isChild}
                        <Button variant="plain" size={phone ? "md" : "sm"} label="取消" onclick={oncancel} />
                    {/if}
                    <Button
                        variant="primary"
                        size={phone ? "md" : "sm"}
                        label={isCreate ? "加入" : "儲存"}
                        disabled={!canSave && fieldsValid}
                        onclick={submit}
                    />
                </div>
            </div>

    <section>
        <h3>{isFlight ? "機場或航廈" : isHotelAm || isHotelPm ? "飯店名稱" : "名稱"}</h3>
        <TextField
            {phone}
            wrap
            bind:value={name}
            label={isFlight ? "機場名稱" : isHotelAm || isHotelPm ? "飯店名稱" : "行程名稱"}
            placeholder={isFlight ? "例如：成田機場第 2 航廈（可搜尋或貼上地圖網址）" : isHotelAm || isHotelPm ? "輸入飯店名稱" : "輸入地點名稱或貼上 Google 地圖網址"}
            invalid={nameInvalid}
            clearable
            oninput={handleNameInput}
        />
        {#if placeHint}
            <p class="placehint" class:err={placeHintTone === "error"} role={placeHintTone === "error" ? "alert" : "status"}>{placeHint}</p>
        {/if}
        {#if suggestions.length > 0 && !placeBusy}
            <div class="suglist nest" role="listbox" aria-label="地點搜尋建議">
                {#each suggestions as s (s.googlePlaceId)}
                    <ListRow variant="result" option title={s.name} sub={s.address} onclick={() => void pickSuggestion(s)} />
                {/each}
            </div>
        {/if}
    </section>

    {#if isRegular}
        <section>
            {#if days.length > 1}
                <div class="col">
                    <span class="lbl">日期</span>
                    <SelectField
                        {phone}
                        value={String(dayIndex)}
                        options={dayOptions}
                        label="日期"
                        onchange={(v) => (dayIndex = Number(v))}
                    />
                </div>
            {/if}
            <div class="row3">
                <div class="col">
                    <span class="lbl">開始時間</span>
                    <TextField
                        {phone}
                        bind:value={start}
                        type="time"
                        maxHour={MAX_HOUR}
                        clearable
                        placeholder={fieldTime(draft.autoStart) || "HH:MM"}
                        tone={start ? "accent" : "default"}
                        label="開始時間"
                    />
                </div>
                <div class="col">
                    <span class="lbl">結束時間</span>
                    <TextField
                        {phone}
                        bind:value={end}
                        type="time"
                        maxHour={MAX_HOUR}
                        clearable
                        placeholder={fieldTime(endAuto) || "HH:MM"}
                        tone={end ? "accent" : "default"}
                        invalid={endInvalid}
                        hint={endInvalid ? "不可早於開始時間" : ""}
                        label="結束時間"
                        oninput={(v) => onEnd(v)}
                        onchange={(v) => onEnd(v, true)}
                    />
                </div>
                <div class="col">
                    <span class="lbl">停留時間</span>
                    <TextField
                        {phone}
                        bind:value={duration}
                        type="number"
                        min={0}
                        unit="分"
                        align="right"
                        placeholder={minAuto || "0"}
                        label="停留時間"
                        oninput={(v) => onDuration(v)}
                        onchange={(v) => onDuration(v, true)}
                    />
                </div>
            </div>
            {#if start}
                <div class="bookrow" class:booked>
                    <div class="bookbtn">
                        <ChoiceChip label="預約" tone="accent" size={phone ? "md" : "sm"} on={booked} onclick={() => (booked = !booked)} />
                    </div>
                    {#if booked}
                        <span class="lbl holdlbl">保留時間</span>
                        <div class="holdfield">
                            <TextField
                                {phone}
                                bind:value={hold}
                                type="number"
                                min={0}
                                unit="分"
                                align="right"
                                placeholder="10"
                                label="保留時間"
                            />
                        </div>
                    {/if}
                </div>
            {/if}
        </section>

        <section>
            <div class="row2">
                <div class="col">
                    <span class="lbl">排隊時間</span>
                    <TextField {phone} bind:value={queue} type="number" min={0} unit="分" align="right" placeholder="0" label="排隊時間" />
                </div>
                <div class="col">
                    <span class="lbl">提前抵達</span>
                    <TextField {phone} bind:value={lead} type="number" min={0} unit="分" align="right" placeholder="0" label="提前抵達" />
                </div>
            </div>
        </section>

        <section>
            <div class="row2">
                <div class="col">
                    <span class="lbl">結束後行程</span>
                    <TextField {phone} wrap bind:value={clearName} placeholder="例如：逛藥妝" label="結束後行程" clearable />
                </div>
                <div class="col">
                    <span class="lbl">結束後行程時間</span>
                    <TextField {phone} bind:value={clearMin} type="number" min={0} unit="分" align="right" placeholder="0" label="結束後行程時間" />
                </div>
            </div>
        </section>

        <section>
            <div class="row2">
                <div class="col">
                    <span class="lbl">分類</span>
                    <SelectField {phone} bind:value={category} options={categoryOptions} label="分類" />
                </div>
                <div class="col">
                    <span class="lbl">優先度</span>
                    <SelectField {phone} bind:value={priority} options={priorityOptions} label="優先度" />
                </div>
            </div>
        </section>

        <section>
            <div class="sechead">
                <h3>子行程</h3>
                <Button variant="soft" size="sm" label="＋ 新增" onclick={openCreateSub} />
            </div>
            {#if subs.length}
                <div class="cards">
                    {#each subs as s (s._id)}
                        <TripCard
                            key={"ed-sub:" + s._id}
                            {phone}
                            what="子行程"
                            shell
                            clickEdit
                            cover="var(--panel)"
                            row={subRowOf(s)}
                            onedit={() => openEditSub(s._id)}
                            ondelete={() => removeSub(s._id)}
                        />
                    {/each}
                </div>
            {/if}
        </section>

        <section>
            <div class="sechead">
                <h3>備案</h3>
                <Button variant="soft" size="sm" label="＋ 新增" onclick={openCreateBackup} />
            </div>
            {#if backups.length}
                <div class="cards">
                    {#each backups as b (b._id)}
                        <TripCard
                            key={"ed-bk:" + b._id}
                            {phone}
                            what="備案"
                            shell
                            clickEdit
                            cover="var(--panel)"
                            row={backupRowOf(b)}
                            onedit={() => openEditBackup(b._id)}
                            ondelete={() => removeBackup(b._id)}
                        />
                    {/each}
                </div>
            {/if}
        </section>
    {:else if isPool}
        <section>
            <div class="row3">
                <div class="col">
                    <span class="lbl">停留時間</span>
                    <TextField {phone} bind:value={duration} type="number" min={0} unit="分" align="right" placeholder="0" label="停留時間" />
                </div>
                <div class="col">
                    <span class="lbl">排隊時間</span>
                    <TextField {phone} bind:value={queue} type="number" min={0} unit="分" align="right" placeholder="0" label="排隊時間" />
                </div>
                <div class="col">
                    <span class="lbl">提前抵達</span>
                    <TextField {phone} bind:value={lead} type="number" min={0} unit="分" align="right" placeholder="0" label="提前抵達" />
                </div>
            </div>
            <div class="row2">
                <div class="col">
                    <span class="lbl">分類</span>
                    <SelectField {phone} bind:value={category} options={categoryOptions} label="分類" />
                </div>
                <div class="col">
                    <span class="lbl">優先度</span>
                    <SelectField {phone} bind:value={priority} options={priorityOptions} label="優先度" />
                </div>
            </div>
        </section>
    {:else if isSub}
        <section>
            <div class="row3">
                <div class="col">
                    <span class="lbl">開始時間</span>
                    <TextField
                        {phone}
                        bind:value={start}
                        type="time"
                        maxHour={MAX_HOUR}
                        clearable
                        placeholder="HH:MM"
                        tone={start ? "accent" : "default"}
                        label="開始時間"
                    />
                </div>
                <div class="col">
                    <span class="lbl">結束時間</span>
                    <TextField
                        {phone}
                        bind:value={end}
                        type="time"
                        maxHour={MAX_HOUR}
                        clearable
                        placeholder={fieldTime(endAuto) || "HH:MM"}
                        tone={end ? "accent" : "default"}
                        invalid={endInvalid}
                        hint={endInvalid ? "不可早於開始時間" : ""}
                        label="結束時間"
                        oninput={(v) => onEnd(v)}
                        onchange={(v) => onEnd(v, true)}
                    />
                </div>
                <div class="col">
                    <span class="lbl">停留時間</span>
                    <TextField
                        {phone}
                        bind:value={duration}
                        type="number"
                        min={0}
                        unit="分"
                        align="right"
                        placeholder={minAuto || "0"}
                        label="停留時間"
                        oninput={(v) => onDuration(v)}
                        onchange={(v) => onDuration(v, true)}
                    />
                </div>
            </div>
            <div class="row2">
                <div class="col">
                    <span class="lbl">集合地點</span>
                    <TextField {phone} wrap bind:value={meet} label="集合地點" placeholder="例如：4F 售票處" clearable />
                </div>
                <div class="col">
                    <span class="lbl">預約方式</span>
                    <TextField {phone} wrap bind:value={via} label="預約方式" placeholder="例如：官網" clearable />
                </div>
            </div>
        </section>

        <section>
            <div class="col">
                <span class="lbl">分類</span>
                <SelectField {phone} bind:value={category} options={categoryOptions} label="分類" />
            </div>
        </section>

        <section>
            <h3>說明</h3>
            <TextField {phone} bind:value={note} autogrow label="說明" placeholder="輸入說明、重點或備註" />
        </section>
    {:else if isBackup}
        <section>
            <div class="col">
                <span class="lbl">停留時間</span>
                <TextField
                    {phone}
                    bind:value={duration}
                    type="number"
                    min={0}
                    unit="分"
                    align="right"
                    placeholder="0"
                    label="停留時間"
                />
            </div>
        </section>

        <section>
            <div class="col">
                <span class="lbl">分類</span>
                <SelectField {phone} bind:value={category} options={categoryOptions} label="分類" />
            </div>
        </section>

        <section>
            <h3>說明</h3>
            <TextField {phone} bind:value={note} autogrow label="說明" placeholder="例如：下雨時、提早結束時" />
        </section>
    {:else if isFlight}
        <section>
            {#if days.length > 1}
                <div class="col">
                    <span class="lbl">日期</span>
                    <SelectField
                        {phone}
                        value={String(dayIndex)}
                        options={dayOptions}
                        label="日期"
                        onchange={(v) => (dayIndex = Number(v))}
                    />
                </div>
            {/if}
            <Segmented
                tone="chip"
                size={phone ? "md" : "sm"}
                options={[
                    {
                        label: "降落",
                        on: flight === "arrive",
                        pick: () => {
                            if (draft.mode === "flight-create" && flight !== "arrive" && start === "18:00") {
                                start = "12:00";
                            }
                            flight = "arrive";
                        },
                    },
                    {
                        label: "起飛",
                        on: flight === "depart",
                        pick: () => {
                            if (draft.mode === "flight-create" && flight !== "depart" && start === "12:00") {
                                start = "18:00";
                            }
                            flight = "depart";
                        },
                    },
                ]}
            />
            <div class="row2">
                <div class="col">
                    <span class="lbl">{flight === "arrive" ? "降落時間" : "起飛時間"}</span>
                    <TextField
                        {phone}
                        bind:value={start}
                        type="time"
                        maxHour={MAX_HOUR}
                        tone="accent"
                        invalid={!flightTimeValid}
                        label={flight === "arrive" ? "降落時間" : "起飛時間"}
                    />
                </div>
                {#if flight === "arrive"}
                    <div class="col">
                        <span class="lbl">入關時間</span>
                        <TextField {phone} bind:value={clearMin} type="number" min={0} unit="分" align="right" placeholder="60" label="入關時間" />
                    </div>
                {:else}
                    <div class="col">
                        <span class="lbl">提前到機場</span>
                        <TextField {phone} bind:value={lead} type="number" min={0} unit="分" align="right" placeholder="150" label="提前到機場" />
                    </div>
                {/if}
            </div>
        </section>
    {:else if isHotelAm}
        <section>
            <h3>{draft.checkout ? "退房時間" : "出發時間"}</h3>
            <TextField
                {phone}
                bind:value={start}
                type="time"
                invalid={!hotelTimeValid}
                label={draft.checkout ? "退房時間" : "出發時間"}
            />
        </section>
    {:else if isHotelPm}
        <section>
            <h3>抵達時間</h3>
            <TextField
                {phone}
                value={draft.autoStart ? `${clockText(draft.autoStart)}（依最後行程自動計算）` : "依最後行程自動計算"}
                label="飯店抵達時間"
                disabled
            />
        </section>
    {/if}

    {#if !isChild}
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
    {/if}

    {#if (draft.mode === "edit" || draft.mode === "pool-edit" || isFlight || draft.mode === "sub-edit" || draft.mode === "backup-edit") && (ontoPool || ondelete)}
        <div class="footer" class:end={!ontoPool}>
            {#if ontoPool}
                <Button variant="soft" size={phone ? "md" : "sm"} label="移回景點池" onclick={ontoPool} />
            {/if}
            {#if ondelete}
                <Button
                    variant="soft"
                    tone="warn"
                    size={phone ? "md" : "sm"}
                    label={draft.mode === "pool-edit"
                        ? "刪除地點"
                        : draft.mode === "sub-edit"
                          ? "刪除子行程"
                          : draft.mode === "backup-edit"
                            ? "刪除備案"
                            : "刪除行程"}
                    onclick={ondelete}
                />
            {/if}
        </div>
    {/if}
        </div>
    {/if}
</div>

<style>
    .editor {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        color: var(--ink);
        font-size: var(--text-s);
        line-height: var(--line-s);
        --row-pad: var(--space-2) var(--space-3);
        --sub-pad: var(--space-4) var(--space-3);
        --note-shift: 1px;
        --tw: 44px;
    }
    .editor.phone {
        --row-pad: var(--space-3) var(--space-3);
        --sub-pad: var(--space-4) var(--space-3);
        --note-shift: 1.5px;
        --tw: 44px;
    }
    /* 捲動到有錯的欄位時，固定在上面的標題列不蓋住欄位和它的名稱 */
    .editor :global(.tf) {
        scroll-margin-top: calc(var(--control-l) + var(--space-8));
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
    .phone h2 {
        font-size: var(--text-h3);
    }
    .headtitle {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        min-width: 0;
    }
    .headacts {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        flex: none;
    }
    section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .lbl {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .row3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-2);
    }
    .row2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
    }
    .phone .row3 {
        gap: var(--space-1);
    }
    .bookrow {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        column-gap: var(--space-2);
        row-gap: var(--space-1);
        align-items: start;
    }
    .bookbtn {
        grid-column: 1;
        grid-row: 1;
        display: flex;
        align-items: center;
    }
    .bookrow.booked .bookbtn {
        grid-row: 2;
        height: var(--control-m);
    }
    .phone .bookrow.booked .bookbtn {
        height: var(--control-l);
    }
    .holdlbl {
        grid-column: 2;
        grid-row: 1;
    }
    .holdfield {
        grid-column: 2;
        grid-row: 2;
        min-width: 0;
    }
    .footer {
        padding-top: var(--space-1);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .footer.end {
        justify-content: flex-end;
    }
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .cards {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .editrow {
        display: flex;
        align-items: center;
        gap: var(--space-1);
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
        width: 96px;
    }
    .grow {
        flex: 1;
        min-width: 0;
    }
    .delwrap {
        flex: none;
        height: var(--control-m);
        display: flex;
        align-items: center;
    }
    .phone .delwrap {
        height: var(--control-l);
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
