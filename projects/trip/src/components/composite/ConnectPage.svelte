<script lang="ts">
    import { onMount } from "svelte";
    import { Button, ChoiceRow, Icon, Segmented, Tag, TextField, TopBar } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { appVersion, channelBadge } from "@toolbox/shared/appVersion";
    import { loadEntries } from "../../lib/trips";
    import { formatDateRange } from "../../lib/time";
    import {
        MAX_CONSENT_TRIPS,
        consentErrorMessage,
        fetchConsentInfo,
        isSafeRedirect,
        lookupTripByKey,
        parseTripKeyInput,
        submitConsentDecision,
        tripGrantErrorMessage,
        type ConsentInfo,
        type ConsentTripPerm,
    } from "../../lib/connect";

    interface ConsentTripItem {
        id: string;
        key: string;
        title: string;
        start?: string;
        end?: string;
        role: "edit" | "view";
        pasted: boolean;
    }

    // 寬度 760px 以下用手機版；網址加 ?layout=phone 或 ?layout=desktop 可以強制指定（方便測試）
    const forced = typeof location !== "undefined" ? new URLSearchParams(location.search).get("layout") : null;
    const mq = typeof matchMedia !== "undefined" ? matchMedia("(max-width: 760px)") : null;
    let narrow = $state(mq?.matches ?? false);
    $effect(() => {
        if (!mq) return;
        const on = () => (narrow = mq.matches);
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    });
    const phone = $derived(forced ? forced === "phone" : narrow);

    let phase = $state<"direct" | "loading" | "ready" | "error">("loading");
    let info = $state<ConsentInfo | null>(null);
    let fatalErr = $state("");
    let fatalRedirect = $state("");
    let formErr = $state("");
    let tripErrors = $state<Record<string, string>>({});

    let trips = $state<ConsentTripItem[]>([]);
    let localOnlyCount = $state(0);
    let selectedIds = $state<string[]>([]);
    let tripPerms = $state<Record<string, ConsentTripPerm>>({});

    let manualInput = $state("");
    let manualErr = $state("");
    let addingManual = $state(false);
    let actionKind = $state<"" | "approve" | "deny">("");
    let redirecting = $state(false);

    const submitting = $derived(actionKind === "approve");
    const busy = $derived(actionKind !== "" || redirecting);
    const allowsWrite = $derived(info?.scope.includes("trip:write") ?? false);
    const selectedCount = $derived(selectedIds.length);
    const allowLabel = $derived(
        submitting
            ? "授權中…"
            : selectedCount > 0
              ? `允許連接（${selectedCount} 個行程）`
              : "允許連接",
    );

    function loadDeviceTrips() {
        const seen = new Set<string>();
        const list: ConsentTripItem[] = [];
        let localCount = 0;
        for (const entry of loadEntries()) {
            if (!entry.key) {
                localCount += 1;
                continue;
            }
            const parsed = parseTripKeyInput(entry.key);
            if (!parsed || seen.has(parsed.id)) continue;
            seen.add(parsed.id);
            list.push({
                id: parsed.id,
                key: parsed.key,
                title: entry.title || "",
                start: entry.start,
                end: entry.end,
                role: entry.role === "view" ? "view" : "edit",
                pasted: false,
            });
        }
        trips = list;
        localOnlyCount = localCount;
    }

    onMount(() => {
        const search = location.search;
        if (!search) {
            phase = "direct";
            return;
        }
        loadDeviceTrips();
        void (async () => {
            const res = await fetchConsentInfo(search);
            if (res.ok) {
                info = res.info;
                phase = "ready";
            } else {
                fatalErr = res.error;
                fatalRedirect = res.redirect && isSafeRedirect(res.redirect) ? res.redirect : "";
                phase = "error";
            }
        })();
    });

    function toggleTrip(id: string) {
        if (busy) return;
        if (selectedIds.includes(id)) {
            selectedIds = selectedIds.filter((item) => item !== id);
        } else if (selectedIds.length < MAX_CONSENT_TRIPS) {
            selectedIds = [...selectedIds, id];
        }
    }

    function setTripPerm(id: string, perm: ConsentTripPerm) {
        if (busy) return;
        tripPerms = { ...tripPerms, [id]: perm };
    }

    async function addManual() {
        if (busy || addingManual) return;
        manualErr = "";
        addingManual = true;
        const res = await lookupTripByKey(manualInput);
        addingManual = false;
        if (!res.ok) {
            manualErr = res.error;
            return;
        }
        const item: ConsentTripItem = { ...res.trip, pasted: true };
        const existingIndex = trips.findIndex((t) => t.id === item.id);
        if (existingIndex >= 0) {
            trips = trips.map((t, i) => (i === existingIndex ? item : t));
            if (tripErrors[item.id]) {
                const rest = { ...tripErrors };
                delete rest[item.id];
                tripErrors = rest;
                if (Object.keys(rest).length === 0) formErr = "";
            }
        } else {
            trips = [...trips, item];
        }
        if (!selectedIds.includes(item.id) && selectedIds.length < MAX_CONSENT_TRIPS) {
            selectedIds = [...selectedIds, item.id];
        }
        manualInput = "";
    }

    function finishRedirect(url: string) {
        if (!isSafeRedirect(url)) {
            actionKind = "";
            fatalErr = "server_error";
            fatalRedirect = "";
            phase = "error";
            return;
        }
        redirecting = true;
        window.location.assign(url);
    }

    async function approve() {
        if (!info || busy || selectedIds.length === 0) return;
        const decisionTrips = trips
            .filter((t) => selectedIds.includes(t.id))
            .map((t) => ({
                key: t.key,
                perm: (allowsWrite && t.role === "edit" && tripPerms[t.id] === "write" ? "write" : "read") as ConsentTripPerm,
            }));
        if (decisionTrips.length === 0) return;
        formErr = "";
        tripErrors = {};
        actionKind = "approve";
        const res = await submitConsentDecision({ handle: info.handle, approve: true, trips: decisionTrips });
        if (res.ok) {
            finishRedirect(res.redirect);
            return;
        }
        actionKind = "";
        if (res.retry) {
            info = { handle: res.handle, client: res.client, redirect: res.redirect, scope: res.scope };
            const nextErrors: Record<string, string> = {};
            for (const id of res.trips) {
                nextErrors[id] = tripGrantErrorMessage(res.error);
            }
            tripErrors = nextErrors;
            formErr = consentErrorMessage(res.error);
            return;
        }
        fatalErr = res.error;
        fatalRedirect = res.redirect && isSafeRedirect(res.redirect) ? res.redirect : "";
        phase = "error";
    }

    async function deny() {
        if (!info || busy) return;
        actionKind = "deny";
        const res = await submitConsentDecision({ handle: info.handle, approve: false });
        if (res.ok) {
            finishRedirect(res.redirect);
            return;
        }
        actionKind = "";
        fatalErr = res.error;
        fatalRedirect = res.redirect && isSafeRedirect(res.redirect) ? res.redirect : "";
        phase = "error";
    }
</script>

<div class="page" class:phone>
    <TopBar title="連接 AI 應用程式" {phone} badge={channelBadge(appVersion.channel)} badgeTitle={appVersion.tag} />

    <main class="stage-body">
        {#if phase === "direct"}
            <section class="card">
                <h2 class="page-h2">連接 AI 應用程式</h2>
                <p class="muted">這個頁面會在 AI 應用程式請求連接旅攜歸時開啟。請從支援 MCP 的 AI 應用程式發起連接，或前往旅攜歸整理你的行程。</p>
                <div class="action-bar single">
                    <Button variant="primary" size={phone ? "lg" : "md"} label="前往旅攜歸" href="/trip/" />
                </div>
            </section>
        {:else if phase === "loading"}
            <section class="card">
                <p class="muted" role="status">正在確認應用程式資訊…</p>
            </section>
        {:else if phase === "error"}
            <section class="card">
                <div class="warn-bar" role="alert">
                    <span class="bar-ico"><Icon d={ic.warn} size={16} /></span>
                    <span>{consentErrorMessage(fatalErr)}</span>
                </div>
                <p class="muted">請回到原本的 AI 應用程式重新發起連接，或先返回旅攜歸查看行程。</p>
                <div class="action-bar" class:single={!fatalRedirect}>
                    <Button variant="soft" size={phone ? "lg" : "md"} label="返回旅攜歸首頁" href="/trip/" />
                    {#if fatalRedirect}
                        <Button variant="primary" size={phone ? "lg" : "md"} label="返回應用程式" href={fatalRedirect} />
                    {/if}
                </div>
            </section>
        {:else if info}
            {#if formErr}
                <div class="warn-bar" role="alert">
                    <span class="bar-ico"><Icon d={ic.warn} size={16} /></span>
                    <span>{formErr}</span>
                </div>
            {/if}

            <section class="card">
                <h2 class="page-h2">{info.client.name} {allowsWrite ? "要求連接行程" : "要求讀取行程"}</h2>
                <div class="client-meta">
                    <span class="domain-strong t">{info.client.domain}</span>
                    <span class="meta-xs t">驗證過的應用程式網域</span>
                    {#if info.redirect.local}
                        <Tag label="本機程式" bg="var(--tag-info)" size="md" />
                    {/if}
                </div>
                <div class="info-bar">
                    <span>
                        {#if allowsWrite}
                            預設為只能讀取（不含變更紀錄、快照與已刪除的項目）。如需讓它修改，請在下方已勾選的可編輯行程切換為「可以修改」（每次修改前會自動建立快照）。授權後可隨時在「更多」的「開發者選項」撤銷。
                        {:else}
                            只開放讀取目前的行程內容，不會提供變更紀錄、快照與已刪除的項目。授權後可隨時在「更多」的「開發者選項」撤銷。
                        {/if}
                    </span>
                </div>
                <p class="meta-xs">
                    同意後將返回：<strong>{info.redirect.host}</strong>{info.redirect.local ? "（這台電腦上的程式）" : ""}
                </p>
            </section>

            <section class="list-section">
                <div class="section-head">
                    <h3 class="section-title">選擇要開放的雲端行程</h3>
                    <span class="meta-xs">已選 {selectedCount} 份（最多 {MAX_CONSENT_TRIPS} 份）</span>
                </div>
                {#if trips.length > 0}
                    <div class="row-group" role="group" aria-label="選擇要開放的雲端行程">
                        {#each trips as t (t.id)}
                            {@const isSelected = selectedIds.includes(t.id)}
                            {@const showPerm = allowsWrite && isSelected && t.role === "edit"}
                            {@const perm = tripPerms[t.id] ?? "read"}
                            <div class="trip-slot" class:has-perm={showPerm}>
                                <ChoiceRow
                                    type="checkbox"
                                    name="consent-trips"
                                    checked={isSelected}
                                    disabled={busy || (!isSelected && selectedCount >= MAX_CONSENT_TRIPS)}
                                    onpick={() => toggleTrip(t.id)}
                                >
                                    <span class="cr-body">
                                        <span class="cr-head">
                                            <span class="cr-name t">{t.title || "未命名旅程"}</span>
                                            <Tag
                                                label={t.role === "edit" ? "可編輯" : "唯讀"}
                                                bg={t.role === "edit" ? "var(--tag-booked)" : "var(--tag-other)"}
                                                size="sm"
                                            />
                                            {#if t.pasted}
                                                <Tag label="本次貼上" bg="var(--tag-info)" size="sm" />
                                            {/if}
                                        </span>
                                        <span class="meta-xs">{formatDateRange(t.start, t.end) || "未設定日期"}</span>
                                        {#if tripErrors[t.id]}
                                            <span class="cr-err">{tripErrors[t.id]}</span>
                                        {/if}
                                    </span>
                                </ChoiceRow>
                                {#if showPerm}
                                    <div class="perm-bar" class:busy role="group" aria-label="{t.title || '未命名旅程'} 的權限">
                                        <span class="perm-label t">權限</span>
                                        <Segmented
                                            size="sm"
                                            width={phone ? "100%" : "188px"}
                                            options={[
                                                { label: "只能讀取", on: perm === "read", pick: () => setTripPerm(t.id, "read") },
                                                { label: "可以修改", on: perm === "write", pick: () => setTripPerm(t.id, "write") },
                                            ]}
                                        />
                                    </div>
                                {/if}
                            </div>
                        {/each}
                    </div>
                {:else}
                    <div class="empty-box">這台裝置目前沒有雲端共用的行程，可在下方貼上共用連結加入。</div>
                {/if}
                {#if localOnlyCount > 0}
                    <p class="meta-xs">這台裝置還有 {localOnlyCount} 份僅存本機的行程，開啟雲端共用後才會出現在這裡。</p>
                {/if}
            </section>

            <section class="card card-compact">
                <label class="field-label" for="manual-key-input">貼上共用連結或行程金鑰（不會存到這台裝置）</label>
                <div class="input-row">
                    <TextField
                        id="manual-key-input"
                        {phone}
                        bind:value={manualInput}
                        label="貼上共用連結或行程金鑰（不會存到這台裝置）"
                        placeholder="https://tool.actcfx.net/trip/#/k/..."
                        invalid={!!manualErr}
                        hint={manualErr}
                        disabled={busy || addingManual}
                        oninput={() => (manualErr = "")}
                        onkeydown={(e) => {
                            if (e.key === "Enter" && !e.isComposing) {
                                e.preventDefault();
                                void addManual();
                            }
                        }}
                    />
                    <Button
                        variant="soft"
                        size={phone ? "lg" : "md"}
                        label={addingManual ? "驗證中…" : "加入"}
                        disabled={busy || addingManual}
                        onclick={() => void addManual()}
                    />
                </div>
            </section>

            <div class="action-bar">
                <Button variant="soft" size={phone ? "lg" : "md"} label="拒絕" disabled={busy} onclick={() => void deny()} />
                <Button
                    variant="primary"
                    size={phone ? "lg" : "md"}
                    label={allowLabel}
                    disabled={busy || selectedCount === 0}
                    onclick={() => void approve()}
                />
            </div>
        {/if}
    </main>
</div>

<style>
    .page {
        min-height: 100%;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: var(--space-3);
        background: var(--bg);
        color: var(--ink);
    }
    .page.phone {
        gap: 0;
        padding: 0;
    }
    .stage-body {
        width: 100%;
        max-width: 560px;
        margin: 0 auto;
        box-sizing: border-box;
        padding: var(--space-6) 0 var(--space-4);
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
    }
    .phone .stage-body {
        max-width: none;
        padding: var(--space-4) var(--space-4) calc(var(--space-6) + env(safe-area-inset-bottom));
        gap: var(--space-3);
    }
    .card {
        box-sizing: border-box;
        background: var(--card);
        border-radius: var(--radius-m);
        padding: var(--space-4);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .card-compact {
        padding: var(--space-3);
        gap: var(--space-2);
    }
    .page-h2 {
        margin: 0;
        font-size: var(--text-h2);
        line-height: var(--line-h2);
        font-weight: var(--bold);
        color: var(--ink);
        overflow-wrap: anywhere;
    }
    .phone .page-h2 {
        font-size: var(--text-h3);
        line-height: var(--line-h3);
    }
    .list-section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .section-title {
        margin: 0;
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-weight: var(--bold);
        color: var(--ink);
    }
    .muted {
        margin: 0;
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink2);
    }
    .meta-xs {
        margin: 0;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .client-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
    }
    .domain-strong {
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-weight: var(--bold);
        color: var(--ink);
        overflow-wrap: anywhere;
    }
    .info-bar {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-s);
        background: var(--sec-soft);
        color: var(--sec-text);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .warn-bar {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-s);
        background: color-mix(in srgb, var(--tag-pitfall) 55%, var(--card));
        color: var(--warn);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .bar-ico {
        flex: none;
        display: flex;
        align-items: center;
        height: var(--line-s);
    }
    .row-group {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
    }
    .trip-slot {
        display: flex;
        flex-direction: column;
        gap: 0;
    }
    .trip-slot > :global(.row) {
        border-radius: var(--radius-xs);
    }
    .trip-slot:first-child > :global(.row) {
        border-top-left-radius: var(--radius-m);
        border-top-right-radius: var(--radius-m);
    }
    .trip-slot:last-child:not(.has-perm) > :global(.row) {
        border-bottom-left-radius: var(--radius-m);
        border-bottom-right-radius: var(--radius-m);
    }
    .trip-slot.has-perm > :global(.row) {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
    }
    .perm-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: var(--space-2) var(--space-4) var(--space-3) calc(var(--space-4) + var(--space-5) + var(--space-3));
        border-top: 1px solid var(--sep);
        border-radius: 0 0 var(--radius-xs) var(--radius-xs);
        background: var(--card);
    }
    .trip-slot:last-child > .perm-bar {
        border-bottom-left-radius: var(--radius-m);
        border-bottom-right-radius: var(--radius-m);
    }
    .phone .perm-bar {
        flex-direction: column;
        align-items: stretch;
        gap: var(--space-2);
        padding: var(--space-2) var(--space-4) var(--space-3);
    }
    .perm-bar.busy {
        opacity: 0.6;
        pointer-events: none;
    }
    .perm-label {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        font-weight: var(--bold);
        color: var(--ink2);
    }
    .cr-body {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .cr-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1) var(--space-2);
        min-height: var(--line-m);
    }
    .cr-name {
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-weight: var(--bold);
        color: var(--ink);
        overflow-wrap: anywhere;
    }
    .cr-err {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--warn);
        font-weight: var(--bold);
    }
    .empty-box {
        padding: var(--space-3);
        border-radius: var(--radius-s);
        background: var(--sub);
        text-align: center;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .field-label {
        display: block;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .input-row {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
    }
    .action-bar {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-2);
    }
    .phone .action-bar {
        display: grid;
        grid-template-columns: 1fr 1.6fr;
        gap: var(--space-2);
    }
    .phone .action-bar.single {
        grid-template-columns: 1fr;
    }
</style>
