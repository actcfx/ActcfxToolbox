<script lang="ts">
    import {
        Button,
        ChoiceChip,
        Icon,
        IconButton,
        Segmented,
        SelectField,
        TextField,
        type SelectOption,
    } from "@toolbox/shared/ui";
    import { calcDurationMin, calcEndTime, normalizeTime, parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
    import { clockText, fieldTime, MAX_HOUR } from "../../design/clock.svelte";
    import { ic } from "@toolbox/shared/icons";
    import { buildGoogleMapsDirectionsUrl } from "../../lib/mapsApi";
    import type { TravelStep } from "../../design/types";
    import { durText } from "../../design/timeline";
    import {
        allowedLinkKinds,
        calcStepsTotalMinutes,
        draftToStep,
        isScheduledStepMode,
        nextTrainToDraft,
        rollStepTimes,
        STEP_MODE_TO_ICON,
        stepToDraft,
        TRANSIT_STEP_MODES,
        TRAVEL_MODES,
        travelSourceText,
        type NextTrainDraft,
        type TravelEditorDraft,
        type TravelEditorResult,
        type TravelMode,
        type TravelStepDraft,
    } from "../../design/travelPatch";

    // 交通編輯表單：由 Segmented、SelectField、TextField、ChoiceChip、Button、IconButton 與 Icon 組成，
    // 支援切換頂層交通分類（大眾運輸／步行／開車／飛機），並於同一層直接編輯多段大眾運輸路線、段間轉乘／直通運轉與自動加總時間。
    let {
        draft,
        phone = false,
        onsave,
        oncancel,
        onreset,
        onAutoCalc,
    }: {
        draft: TravelEditorDraft;
        phone?: boolean;
        onsave: (res: TravelEditorResult) => void;
        oncancel: () => void;
        onreset?: () => void;
        onAutoCalc?: (mode: Exclude<TravelMode, "飛機">) => void;
    } = $props();

    let mode = $state<TravelMode>(draft.mode);
    let minutes = $state(draft.minutes);
    let depart = $state(draft.depart);
    let arrive = $state(draft.arrive);
    let manualEdited = $state(draft.pinned);

    let stepUid = 0;
    let nextTrainUid = 0;
    type NextTrainRow = NextTrainDraft & { _id: number };
    type StepRow = Omit<TravelStepDraft, "nextTrains"> & { _id: number; nextTrains: NextTrainRow[] };
    function cloneDraftSteps(): StepRow[] {
        return draft.steps.map((s) => ({
            ...s,
            link: { ...s.link },
            nextTrains: s.nextTrains.map((nt) => ({ ...nt, _id: ++nextTrainUid })),
            _id: ++stepUid,
        }));
    }
    let steps = $state<StepRow[]>(cloneDraftSteps());

    function evalTimeFields(departRaw: string, arriveRaw: string, minutesRaw: string) {
        const effDepart = departRaw && parseTimeMin(departRaw) !== null ? departRaw : "";
        const arriveAuto = arriveRaw ? "" : calcEndTime(effDepart, minutesRaw);
        const minCalc = arriveRaw ? calcDurationMin(effDepart, arriveRaw) : null;
        const minAuto = minutesRaw ? "" : arriveRaw ? (minCalc !== null ? String(minCalc) : "？") : "0";
        const arriveInvalid =
            !!arriveRaw &&
            parseTimeMin(arriveRaw) !== null &&
            parseTimeMin(effDepart) !== null &&
            minCalc === null;
        const departValid = !departRaw || normalizeTime(departRaw, MAX_HOUR).valid;
        const arriveValid = !arriveRaw || (normalizeTime(arriveRaw, MAX_HOUR).valid && !arriveInvalid);
        const effMinutes =
            minutesRaw.trim() !== ""
                ? Number.isFinite(Number(minutesRaw)) && Number(minutesRaw) >= 0
                    ? Math.round(Number(minutesRaw))
                    : null
                : minCalc !== null && minCalc >= 0
                  ? minCalc
                  : null;
        return { effDepart, arriveAuto, minCalc, minAuto, arriveInvalid, departValid, arriveValid, effMinutes };
    }

    function evalNextTrainTime(departRaw: string, arriveRaw: string) {
        const effDepart = departRaw && parseTimeMin(departRaw) !== null ? departRaw : "";
        const departValid = !departRaw || normalizeTime(departRaw, MAX_HOUR).valid;
        const arriveEarlier =
            !!arriveRaw &&
            parseTimeMin(arriveRaw) !== null &&
            parseTimeMin(effDepart) !== null &&
            calcDurationMin(effDepart, arriveRaw) === null;
        const arriveValid = !arriveRaw || (normalizeTime(arriveRaw, MAX_HOUR).valid && !arriveEarlier);
        return { departValid, arriveValid, arriveEarlier };
    }

    const hasSteps = $derived(mode === "大眾運輸" && steps.length > 0);
    // 跨過半夜的分段：凌晨的時間當成隔天
    const rolled = $derived(rollStepTimes(steps));
    const stepsTotalMin = $derived(hasSteps ? calcStepsTotalMinutes(rolled) : 0);
    const stepTimes = $derived(rolled.map((s) => evalTimeFields(s.depart, s.arrive, s.minutes)));
    const nextTrainTimes = $derived(
        rolled.map((s) => s.nextTrains.map((nt) => evalNextTrainTime(nt.depart, nt.arrive))),
    );
    const overallSpan = $derived.by(() => {
        if (!hasSteps) return "";
        const firstDep = stepTimes[0]?.effDepart || "";
        if (!firstDep) return "";
        const last = rolled[rolled.length - 1];
        const explicitLastArr = last?.arrive && parseTimeMin(last.arrive) !== null ? last.arrive : "";
        const computedLastArr =
            explicitLastArr || (stepsTotalMin > 0 ? calcEndTime(firstDep, String(stepsTotalMin)) : "");
        return clockText(computedLastArr ? `${firstDep}–${computedLastArr}` : `${firstDep} 出發`);
    });

    const canAutoMode = $derived(mode !== "飛機");
    const liveMapsUrl = $derived(
        buildGoogleMapsDirectionsUrl(
            draft.originPoint ?? (draft.from ? { name: draft.from } : undefined),
            draft.destPoint ?? (draft.to ? { name: draft.to } : undefined),
            mode,
        ),
    );
    const sourceNote = $derived(!draft.pinned && mode === draft.mode ? travelSourceText(draft.source, mode) : "");
    const unavailReason = $derived(!draft.pinned && mode === draft.mode ? draft.reason || "" : "");
    const isAutoSubmit = $derived(
        canAutoMode &&
            !hasSteps &&
            ((!manualEdited && mode !== draft.mode) || (minutes.trim() === "" && depart.trim() === "" && arrive.trim() === "")),
    );
    const mainTime = $derived(evalTimeFields(depart, rollPastMidnight(depart, arrive), minutes));
    const canSave = $derived(
        hasSteps
            ? stepTimes.length > 0 &&
              stepTimes.every(
                  (st, i) =>
                      st.departValid &&
                      st.arriveValid &&
                      st.effMinutes !== null &&
                      (!isScheduledStepMode(steps[i].mode) ||
                          nextTrainTimes[i].every((nt) => nt.departValid && nt.arriveValid)),
              )
            : mainTime.departValid && mainTime.arriveValid && (mainTime.effMinutes !== null || isAutoSubmit),
    );

    const stepModeOptions: SelectOption[] = TRANSIT_STEP_MODES.map((m) => ({ value: m, label: m }));

    function switchMode(next: TravelMode) {
        if (!manualEdited && next !== "飛機") {
            if (next !== draft.mode) {
                minutes = "";
                depart = "";
                arrive = "";
                steps = [];
            } else {
                minutes = draft.minutes;
                depart = draft.depart;
                arrive = draft.arrive;
                steps = cloneDraftSteps();
            }
        } else if (next !== "大眾運輸" && hasSteps && !minutes.trim() && !arrive.trim() && stepsTotalMin > 0) {
            minutes = String(stepsTotalMin);
        }
        mode = next;
    }

    function addStep() {
        manualEdited = true;
        steps = [...steps, { ...stepToDraft(null), nextTrains: [], _id: ++stepUid }];
    }

    function removeStep(id: number) {
        manualEdited = true;
        steps = steps.filter((s) => s._id !== id);
    }

    function addNextTrain(stepId: number) {
        steps = steps.map((s) =>
            s._id === stepId
                ? { ...s, nextTrains: [...s.nextTrains, { ...nextTrainToDraft(null), _id: ++nextTrainUid }] }
                : s,
        );
    }

    function removeNextTrain(stepId: number, ntId: number) {
        steps = steps.map((s) =>
            s._id === stepId ? { ...s, nextTrains: s.nextTrains.filter((nt) => nt._id !== ntId) } : s,
        );
    }

    function setLinkKind(id: number, kind: "transfer" | "direct") {
        steps = steps.map((s) => (s._id === id ? { ...s, link: { ...s.link, kind } } : s));
    }

    // 離開時間欄位後：凌晨的時間換成 24:00–29:59，看得出來是隔天
    function applyRolled() {
        rolled.forEach((r, i) => {
            const s = steps[i];
            s.depart = r.depart;
            s.arrive = r.arrive;
            r.nextTrains.forEach((nt, j) => {
                s.nextTrains[j].depart = nt.depart;
                s.nextTrains[j].arrive = nt.arrive;
            });
        });
    }

    function submit() {
        if (!canSave) return;
        if (hasSteps) {
            const builtSteps: TravelStep[] = rolled.map((s, i) => draftToStep(s, i > 0 ? steps[i - 1].mode : null));
            onsave({
                mode: "大眾運輸",
                minutes: calcStepsTotalMinutes(builtSteps),
                depart: "",
                arrive: "",
                steps: builtSteps,
            });
            return;
        }
        if (isAutoSubmit) {
            onsave({
                mode,
                minutes: 0,
                depart: "",
                arrive: "",
                steps: [],
                auto: true,
            });
            return;
        }
        if (mainTime.effMinutes === null) return;
        const depRes = depart.trim() ? normalizeTime(depart, MAX_HOUR) : { value: "", valid: true };
        const arrRes = arrive.trim() ? normalizeTime(rollPastMidnight(depart, arrive), MAX_HOUR) : { value: "", valid: true };
        if (!depRes.valid || !arrRes.valid) return;
        onsave({
            mode,
            minutes: Math.max(0, mainTime.effMinutes),
            depart: depRes.value,
            arrive: arrRes.value,
            steps: [],
        });
    }
</script>

<div class="editor" class:phone>
    <div class="head">
        <div class="headtitle">
            <h2>編輯交通</h2>
        </div>
        <div class="headacts">
            <Button variant="plain" size={phone ? "md" : "sm"} label="取消" onclick={oncancel} />
            <Button
                variant="primary"
                size={phone ? "md" : "sm"}
                label="儲存"
                disabled={!canSave}
                onclick={submit}
            />
        </div>
    </div>

    {#if draft.from || draft.to}
        <div class="route">
            <span class="stop">{draft.from || "出發"}</span>
            <span class="arrow" aria-hidden="true"><Icon d={ic.next} size={12} /></span>
            <span class="stop">{draft.to || "目的地"}</span>
        </div>
    {/if}

    <section>
        <div class="col">
            <span class="lbl">交通方式</span>
            <Segmented
                tone="chip"
                size={phone ? "md" : "sm"}
                options={TRAVEL_MODES.map((m) => ({
                    label: m,
                    on: mode === m,
                    pick: () => switchMode(m),
                }))}
            />
        </div>

        {#if hasSteps}
            <div class="totalline">
                <span class="lbl">總交通時間</span>
                <div class="totright">
                    {#if overallSpan}<span class="totspan">{overallSpan}</span>{/if}
                    <span class="totval">{stepsTotalMin > 0 ? durText(stepsTotalMin) : "0 分"}</span>
                </div>
            </div>
        {:else}
            <div class="row3">
                <div class="col">
                    <span class="lbl">出發時間</span>
                    <TextField
                        {phone}
                        bind:value={depart}
                        type="time"
                        maxHour={MAX_HOUR}
                        clearable
                        tone={depart ? "accent" : "default"}
                        label="出發時間"
                        oninput={() => (manualEdited = true)}
                        onchange={() => (manualEdited = true)}
                    />
                </div>
                <div class="col">
                    <span class="lbl">抵達時間</span>
                    <TextField
                        {phone}
                        bind:value={arrive}
                        type="time"
                        maxHour={MAX_HOUR}
                        clearable
                        placeholder={fieldTime(mainTime.arriveAuto) || "HH:MM"}
                        tone={arrive ? "accent" : "default"}
                        invalid={mainTime.arriveInvalid}
                        hint={mainTime.arriveInvalid ? "不可早於出發時間" : ""}
                        label="抵達時間"
                        oninput={(v) => {
                            manualEdited = true;
                            if (v) minutes = "";
                        }}
                        onchange={(v) => {
                            manualEdited = true;
                            if (v) minutes = "";
                            arrive = rollPastMidnight(depart, v);
                        }}
                    />
                </div>
                <div class="col">
                    <span class="lbl">交通時間</span>
                    <TextField
                        {phone}
                        bind:value={minutes}
                        type="number"
                        min={0}
                        unit="分"
                        align="right"
                        placeholder={mainTime.minAuto && mainTime.minAuto !== "0" ? mainTime.minAuto : canAutoMode ? "自動" : "0"}
                        tone={minutes ? "accent" : "default"}
                        label="交通時間"
                        oninput={(v) => {
                            manualEdited = true;
                            if (v) arrive = "";
                        }}
                        onchange={(v) => {
                            manualEdited = true;
                            if (v) arrive = "";
                        }}
                    />
                </div>
            </div>
        {/if}

        {#if draft.pinned && draft.autoText}
            <span class="autonote">自動估算：{draft.autoText}</span>
        {/if}
    </section>

    {#if mode === "大眾運輸"}
        <section>
            <div class="sechead">
                <h3>路線</h3>
                <Button variant="soft" size="sm" label="＋ 新增" onclick={addStep} />
            </div>
            {#if steps.length}
                <div class="steplist">
                    {#each steps as s, i (s._id)}
                        {@const st = stepTimes[i]}
                        {@const hasNext = i < steps.length - 1}
                        {@const nextHasLink = hasNext && allowedLinkKinds(s.mode, steps[i + 1].mode).transfer}
                        {@const allowed = i > 0 ? allowedLinkKinds(steps[i - 1].mode, s.mode) : { transfer: false, direct: false }}
                        {@const effKind = allowed.direct && s.link.kind === "direct" ? "direct" : "transfer"}
                        {#if allowed.transfer}
                            <div class="linkbar" class:is-direct={effKind === "direct"}>
                                <div class="rail" aria-hidden="true">
                                    <span class="linktop"></span>
                                    <span class="linkic">
                                        <Icon
                                            d={effKind === "direct" ? ic.direct : ic.swap}
                                            size={15}
                                            label={effKind === "direct" ? "直通運轉" : "轉乘"}
                                        />
                                    </span>
                                    <span class="linkbot"></span>
                                </div>
                                <div class="linkbody">
                                    <div class="linkrow" class:has-direct={allowed.direct} class:is-direct={effKind === "direct"}>
                                        {#if allowed.direct}
                                            <div class="linkchipwrap">
                                                <ChoiceChip
                                                    label="直通運轉"
                                                    tone="accent"
                                                    size="sm"
                                                    on={effKind === "direct"}
                                                    onclick={() => setLinkKind(s._id, effKind === "direct" ? "transfer" : "direct")}
                                                />
                                            </div>
                                        {/if}
                                        {#if effKind === "transfer"}
                                            <TextField
                                                {phone}
                                                wrap
                                                clearable
                                                bind:value={s.link.station}
                                                label="轉乘站"
                                                placeholder="轉乘站（如：淺草站）"
                                            />
                                            <TextField
                                                {phone}
                                                bind:value={s.link.minutes}
                                                type="number"
                                                min={0}
                                                unit="分"
                                                align="right"
                                                label="轉乘時間"
                                                placeholder="0"
                                            />
                                        {:else}
                                            <TextField
                                                {phone}
                                                wrap
                                                clearable
                                                bind:value={s.link.station}
                                                label="直通站名"
                                                placeholder="交界站（如：押上站）"
                                            />
                                        {/if}
                                    </div>
                                </div>
                            </div>
                        {/if}

                        <div class="step" class:has-next={hasNext} class:before-link={nextHasLink}>
                            <div class="rail" aria-hidden="true">
                                <span class="railtop" class:on={i > 0}></span>
                                <span class="stepic">
                                    <Icon d={ic[STEP_MODE_TO_ICON[s.mode]]} size={16} />
                                </span>
                                {#if hasNext}<span class="railbot"></span>{/if}
                            </div>
                            <div class="stepbody">
                                <div class="stephead">
                                    <div class="stepmode">
                                        <SelectField {phone} bind:value={s.mode} options={stepModeOptions} label="交通工具" />
                                    </div>
                                    <IconButton
                                        icon={ic.trash}
                                        label="刪除分段"
                                        size={phone ? "md" : "sm"}
                                        onclick={() => removeStep(s._id)}
                                    />
                                </div>

                                <div class="row3">
                                    <div class="col">
                                        <span class="lbl">出發時間</span>
                                        <TextField
                                            {phone}
                                            bind:value={s.depart}
                                            type="time"
                                            maxHour={MAX_HOUR}
                                            clearable
                                            tone={s.depart ? "accent" : "default"}
                                            label="出發時間"
                                            onchange={applyRolled}
                                        />
                                    </div>
                                    <div class="col">
                                        <span class="lbl">抵達時間</span>
                                        <TextField
                                            {phone}
                                            bind:value={s.arrive}
                                            type="time"
                                            maxHour={MAX_HOUR}
                                            clearable
                                            placeholder={fieldTime(st.arriveAuto) || "HH:MM"}
                                            tone={s.arrive ? "accent" : "default"}
                                            invalid={st.arriveInvalid}
                                            hint={st.arriveInvalid ? "不可早於出發時間" : ""}
                                            label="抵達時間"
                                            oninput={(v) => {
                                                if (v) s.minutes = "";
                                            }}
                                            onchange={(v) => {
                                                if (v) s.minutes = "";
                                                applyRolled();
                                            }}
                                        />
                                    </div>
                                    <div class="col">
                                        <span class="lbl">交通時間</span>
                                        <TextField
                                            {phone}
                                            bind:value={s.minutes}
                                            type="number"
                                            min={0}
                                            unit="分"
                                            align="right"
                                            placeholder={st.minAuto || "0"}
                                            tone={s.minutes ? "accent" : "default"}
                                            label="交通時間"
                                            oninput={(v) => {
                                                if (v) s.arrive = "";
                                            }}
                                            onchange={(v) => {
                                                if (v) s.arrive = "";
                                            }}
                                        />
                                    </div>
                                </div>

                                {#if isScheduledStepMode(s.mode)}
                                    <div class="col">
                                        <span class="lbl">路線</span>
                                        <TextField
                                            {phone}
                                            wrap
                                            clearable
                                            bind:value={s.line}
                                            label="路線"
                                            placeholder="例如：東武晴空塔線、都營淺草線、東海道新幹線"
                                        />
                                    </div>
                                    <div class="row2">
                                        <div class="col">
                                            <span class="lbl">車種</span>
                                            <TextField
                                                {phone}
                                                wrap
                                                clearable
                                                bind:value={s.trainType}
                                                label="車種"
                                                placeholder="例如：特急、快速、普通、のぞみ"
                                            />
                                        </div>
                                        <div class="col">
                                            <span class="lbl">車次</span>
                                            <TextField
                                                {phone}
                                                wrap
                                                clearable
                                                bind:value={s.trainNo}
                                                label="車次"
                                                placeholder="例如：25 號、1304K"
                                            />
                                        </div>
                                    </div>
                                {/if}

                                <div class="row2">
                                    <div class="col">
                                        <span class="lbl">起點</span>
                                        <TextField
                                            {phone}
                                            wrap
                                            clearable
                                            bind:value={s.from}
                                            label="起點"
                                            placeholder={isScheduledStepMode(s.mode) ? "例如：淺草站" : "例如：淺草寺"}
                                        />
                                    </div>
                                    <div class="col">
                                        <span class="lbl">終點</span>
                                        <TextField
                                            {phone}
                                            wrap
                                            clearable
                                            bind:value={s.to}
                                            label="終點"
                                            placeholder={isScheduledStepMode(s.mode) ? "例如：押上站" : "例如：晴空塔"}
                                        />
                                    </div>
                                </div>

                                <div class="col">
                                    <span class="lbl">備註</span>
                                    <TextField
                                        {phone}
                                        wrap
                                        clearable
                                        bind:value={s.note}
                                        label="備註"
                                        placeholder="例如：走東口通道、第 3 月台"
                                    />
                                </div>

                                {#if isScheduledStepMode(s.mode)}
                                    <div class="nextsec">
                                        <div class="nexthead">
                                            <span class="lbl">下班車</span>
                                            <Button variant="soft" size="sm" label="＋ 新增" onclick={() => addNextTrain(s._id)} />
                                        </div>
                                        {#if s.nextTrains.length}
                                            <div class="nextlist">
                                                {#each s.nextTrains as nt, ni (nt._id)}
                                                    {@const ntt = nextTrainTimes[i]?.[ni] ?? { departValid: true, arriveValid: true, arriveEarlier: false }}
                                                    <div class="nextitem">
                                                        <div class="nexttop">
                                                            <div class="col">
                                                                <span class="lbl">出發時間</span>
                                                                <TextField
                                                                    {phone}
                                                                    bind:value={nt.depart}
                                                                    type="time"
                                                                    maxHour={MAX_HOUR}
                                                                    clearable
                                                                    tone={nt.depart ? "accent" : "default"}
                                                                    label="下班車出發時間"
                                                                    onchange={applyRolled}
                                                                />
                                                            </div>
                                                            <div class="col">
                                                                <span class="lbl">抵達時間</span>
                                                                <TextField
                                                                    {phone}
                                                                    bind:value={nt.arrive}
                                                                    type="time"
                                                                    maxHour={MAX_HOUR}
                                                                    clearable
                                                                    placeholder="HH:MM"
                                                                    tone={nt.arrive ? "accent" : "default"}
                                                                    invalid={ntt.arriveEarlier}
                                                                    hint={ntt.arriveEarlier ? "不可早於出發時間" : ""}
                                                                    label="下班車抵達時間"
                                                                    onchange={applyRolled}
                                                                />
                                                            </div>
                                                            <div class="col nextdel">
                                                                <span class="lbl" aria-hidden="true">&nbsp;</span>
                                                                <div class="delwrap">
                                                                    <IconButton
                                                                        icon={ic.trash}
                                                                        label="刪除下班車"
                                                                        size={phone ? "md" : "sm"}
                                                                        onclick={() => removeNextTrain(s._id, nt._id)}
                                                                    />
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div class="row2">
                                                            <div class="col">
                                                                <span class="lbl">車種</span>
                                                                <TextField
                                                                    {phone}
                                                                    wrap
                                                                    clearable
                                                                    bind:value={nt.trainType}
                                                                    label="下班車車種"
                                                                    placeholder="例如：特急、快速、のぞみ"
                                                                />
                                                            </div>
                                                            <div class="col">
                                                                <span class="lbl">車次</span>
                                                                <TextField
                                                                    {phone}
                                                                    wrap
                                                                    clearable
                                                                    bind:value={nt.trainNo}
                                                                    label="下班車車次"
                                                                    placeholder="例如：27 號、1306K"
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                {/each}
                                            </div>
                                        {/if}
                                    </div>
                                {/if}
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        </section>
    {/if}

    {#if unavailReason}
        <p class="unavailnote" role="status">{unavailReason}</p>
    {/if}

    {#if sourceNote}
        <p class="sourcenote" role="status">{sourceNote}</p>
    {/if}

    {#if (draft.pinned && onreset) || (canAutoMode && onAutoCalc) || liveMapsUrl}
        <div class="footer">
            {#if canAutoMode && onAutoCalc}
                <Button
                    variant="soft"
                    size={phone ? "md" : "sm"}
                    label={`依「${mode}」自動計算`}
                    onclick={() => onAutoCalc(mode as Exclude<TravelMode, "飛機">)}
                />
            {/if}
            {#if draft.pinned && onreset}
                <Button variant="soft" size={phone ? "md" : "sm"} label="恢復自動計算" onclick={onreset} />
            {/if}
            {#if liveMapsUrl}
                <Button
                    variant="soft"
                    size={phone ? "md" : "sm"}
                    icon={ic.map}
                    label="在 Google 地圖查看路線"
                    href={liveMapsUrl}
                    external
                />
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
    .route {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--space-1);
        color: var(--ink2);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .stop {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .arrow {
        flex: none;
        display: inline-flex;
        align-items: center;
        opacity: 0.7;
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
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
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
    .phone .row3 {
        gap: var(--space-1);
    }
    .row2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
    }
    .totalline {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-2);
        padding: var(--space-1) 0 0;
    }
    .totright {
        display: flex;
        align-items: baseline;
        gap: var(--space-2);
    }
    .totspan {
        font-size: var(--text-xs);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .totval {
        font-size: var(--text-m);
        font-weight: var(--bold);
        color: var(--sec-text);
        font-variant-numeric: tabular-nums;
    }
    .autonote {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .steplist {
        display: flex;
        flex-direction: column;
        gap: 0;
    }
    .step,
    .linkbar {
        display: grid;
        grid-template-columns: 20px minmax(0, 1fr);
        column-gap: var(--space-2);
    }
    .phone .step,
    .phone .linkbar {
        grid-template-columns: 16px minmax(0, 1fr);
        column-gap: var(--space-2);
    }
    .rail {
        display: flex;
        flex-direction: column;
        align-items: center;
    }
    .railtop {
        flex: none;
        height: 4px;
        width: 0;
    }
    .phone .railtop {
        height: 8px;
    }
    .railtop.on,
    .railbot,
    .linktop,
    .linkbot {
        width: 0;
        border-left: 2px dotted var(--sep);
    }
    .railbot,
    .linkbot {
        flex: 1;
    }
    .linktop {
        flex: none;
        height: 16px;
    }
    .phone .linktop {
        height: 20px;
    }
    .stepbody {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        min-width: 0;
    }
    .step.has-next:not(.before-link) .stepbody {
        padding-bottom: var(--space-4);
        border-bottom: 1px solid var(--sep);
        margin-bottom: var(--space-4);
    }
    .step.has-next.before-link .stepbody {
        padding-bottom: var(--space-3);
        border-bottom: 1px solid var(--sep);
    }
    .stephead {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .stepic,
    .linkic {
        flex: none;
        width: 100%;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
    }
    .stepmode {
        flex: 1;
        min-width: 0;
    }
    .nextsec {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .nexthead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .nextlist {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .nextitem {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding-left: var(--space-2);
        border-left: 2px solid var(--sep);
    }
    .nexttop {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
        gap: var(--space-2);
        align-items: start;
    }
    .phone .nexttop {
        gap: var(--space-1);
    }
    .delwrap {
        height: var(--control-m);
        display: flex;
        align-items: center;
    }
    .phone .delwrap {
        height: var(--control-l);
    }
    .linkbody {
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding: var(--space-3) 0;
        border-bottom: 1px solid var(--sep);
        margin-bottom: var(--space-3);
    }
    .linkrow {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 80px;
        gap: var(--space-2);
        align-items: start;
    }
    .phone .linkrow {
        grid-template-columns: minmax(0, 1fr) 84px;
        gap: var(--space-1);
    }
    .linkrow.has-direct {
        grid-template-columns: auto minmax(0, 1fr) 76px;
    }
    .phone .linkrow.has-direct {
        grid-template-columns: auto minmax(0, 1fr) 80px;
    }
    .linkrow.has-direct.is-direct {
        grid-template-columns: auto minmax(0, 1fr);
    }
    .linkchipwrap {
        height: var(--control-m);
        display: flex;
        align-items: center;
    }
    .phone .linkchipwrap {
        height: var(--control-l);
    }
    .unavailnote {
        margin: 0;
        padding: var(--space-2) var(--space-2);
        border-radius: var(--radius-s);
        background: var(--sub);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .sourcenote {
        margin: 0;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .footer {
        padding-top: var(--space-1);
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
</style>
