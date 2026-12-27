<script lang="ts">
    import { Avatar, Button, ChoiceChip, IconButton, Segmented, SelectField, Tag, TextField } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { COMMON_CURRENCIES } from "../../lib/options";
    import type { Expense, Transfer, TripDoc } from "../../lib/schema";
    import { expenseTotal, formatMoney, memberName, settle, SPLIT_LABEL } from "../../lib/split";
    import { formatTimestampDate, localDate } from "../../lib/time";
    import {
        draftToExpense,
        emptyExpenseDraft,
        EXPENSE_CATEGORIES,
        expenseToDraft,
        type ExpenseDraft,
        type SplitMode,
    } from "../../design/splitForm";

    // 分帳與結算面板：管理成員、結算幣別與匯率、花費明細（全部均分／部分均分／AA／指定金額）、淨額結算與還款紀錄。
    let {
        phone = false,
        doc,
        readonly,
        me,
        onAddMember,
        onRemoveMember,
        onSaveExpense,
        onDeleteExpense,
        onUpdateSettlement,
        onRecordTransfer,
        onDeleteTransfer,
        onUpdateRate,
        onRefreshRates,
    }: {
        phone?: boolean;
        doc: TripDoc;
        readonly: boolean;
        me?: string;
        onAddMember: (name: string) => void;
        onRemoveMember: (id: string) => void;
        onSaveExpense: (exp: Omit<Expense, "id"> & { id?: string }) => void;
        onDeleteExpense: (id: string) => void;
        onUpdateSettlement: (patch: { currency?: string; byCurrency?: boolean }) => void;
        onRecordTransfer: (t: Omit<Transfer, "id">) => void;
        onDeleteTransfer: (id: string) => void;
        onUpdateRate: (currency: string, rate: number | null) => void;
        onRefreshRates: () => Promise<{ ok: boolean; updated?: string; error?: string }>;
    } = $props();

    const report = $derived(settle(doc));
    const baseCurrency = $derived(doc.settlement.currency || "TWD");
    const byCurrency = $derived(doc.settlement.byCurrency);

    const currencyOptions = $derived.by(() => {
        const set = new Set<string>([
            ...COMMON_CURRENCIES,
            doc.trip.currency,
            baseCurrency,
            ...doc.expenses.map((e) => e.currency),
        ]);
        return [...set].filter(Boolean).map((c) => ({ value: c, label: c }));
    });

    const foreignCurrencies = $derived.by(() => {
        const set = new Set<string>([
            doc.trip.currency,
            ...doc.expenses.map((e) => e.currency),
            ...doc.settlement.paid.map((t) => t.currency),
            ...Object.keys(doc.trip.rates),
        ]);
        set.delete(baseCurrency);
        return [...set].filter((c) => /^[A-Z]{3}$/.test(c)).sort();
    });

    const dayOptions = $derived([
        { value: "", label: "不指定" },
        ...doc.days.map((d, i) => ({ value: d.date, label: `D${i + 1} ${d.date}` })),
    ]);

    const categoryOptions = $derived([
        { value: "", label: "未分類" },
        ...EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c })),
    ]);

    let newMemberName = $state("");
    let memberNotice = $state("");
    let rateDrafts = $state<Record<string, string>>({});
    let rateBusy = $state(false);
    let rateMsg = $state("");
    let rateErr = $state("");

    let formOpen = $state(false);
    let draft = $state<ExpenseDraft | null>(null);
    let formErr = $state("");

    $effect(() => {
        const next: Record<string, string> = {};
        for (const c of foreignCurrencies) {
            const v = doc.trip.rates[c];
            next[c] = v !== undefined ? String(v) : "";
        }
        rateDrafts = next;
    });

    function memberUsedInExpensesOrPaid(id: string): boolean {
        for (const e of doc.expenses) {
            if (e.paidBy && id in e.paidBy) return true;
            if ((e.split.mode === "all" || e.split.mode === "some") && e.split.members.includes(id)) return true;
            if ((e.split.mode === "aa" || e.split.mode === "exact") && id in e.split.amounts) return true;
        }
        for (const t of doc.settlement.paid) {
            if (t.from === id || t.to === id) return true;
        }
        return false;
    }

    function submitMember() {
        const name = newMemberName.trim();
        if (!name || readonly) return;
        onAddMember(name);
        newMemberName = "";
        memberNotice = "";
    }

    function tryRemoveMember(id: string) {
        if (readonly) return;
        if (memberUsedInExpensesOrPaid(id)) {
            memberNotice = `「${memberName(doc.members, id)}」已有帳目或還款紀錄，無法移除。`;
            return;
        }
        memberNotice = "";
        onRemoveMember(id);
    }

    function commitRate(code: string, submitted?: string) {
        if (readonly) return;
        const raw = (submitted ?? rateDrafts[code] ?? "").trim();
        if (!raw) {
            onUpdateRate(code, null);
            return;
        }
        const n = Number(raw);
        if (Number.isFinite(n) && n > 0) {
            onUpdateRate(code, n);
        }
    }

    async function handleRefreshRates() {
        if (rateBusy || readonly) return;
        rateBusy = true;
        rateMsg = "";
        rateErr = "";
        try {
            const res = await onRefreshRates();
            if (res.ok) {
                const label = formatTimestampDate(res.updated);
                rateMsg = label ? `已更新匯率（${label}）` : "已更新匯率";
            } else {
                rateErr = res.error ?? "無法取得最新匯率";
            }
        } finally {
            rateBusy = false;
        }
    }

    function openNewExpense() {
        if (readonly) return;
        const pref = me && doc.members.some((m) => m.id === me) ? me : doc.members[0]?.id;
        draft = emptyExpenseDraft(doc, pref);
        formErr = "";
        formOpen = true;
    }

    function openEditExpense(e: Expense) {
        if (readonly) return;
        draft = expenseToDraft(e, doc.members);
        formErr = "";
        formOpen = true;
    }

    function closeForm() {
        formOpen = false;
        draft = null;
        formErr = "";
    }

    function submitExpense() {
        if (!draft || readonly) return;
        const res = draftToExpense(draft, doc.members);
        if (!res.ok) {
            formErr = res.error;
            return;
        }
        onSaveExpense(res.expense);
        closeForm();
    }

    function removeEditingExpense() {
        if (!draft?.id || readonly) return;
        onDeleteExpense(draft.id);
        closeForm();
    }

    function setSplitMode(mode: SplitMode) {
        if (!draft) return;
        draft = {
            ...draft,
            mode,
            members: draft.members.length ? draft.members : doc.members.map((m) => m.id),
        };
    }

    function toggleSomeMember(id: string) {
        if (!draft) return;
        const has = draft.members.includes(id);
        const next = has ? draft.members.filter((x) => x !== id) : [...draft.members, id];
        draft = { ...draft, members: next };
    }

    function markPaid(from: string, to: string, amount: number, currency: string) {
        if (readonly) return;
        const todayIso = localDate();
        onRecordTransfer({ from, to, amount, currency, date: todayIso });
    }

    function payerSummary(e: Expense): string {
        if (e.split.mode === "aa") return "各付各的";
        const entries = Object.entries(e.paidBy ?? {});
        if (!entries.length) return "未填付款人";
        return entries.map(([id]) => memberName(doc.members, id)).join("、");
    }

    const aaSum = $derived.by(() => {
        if (!draft || draft.mode !== "aa") return 0;
        return Object.values(draft.amounts).reduce((sum, raw) => {
            const n = Number(raw);
            return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    });
</script>

<div class="splitwrap" class:phone>
    <section class="card">
        <div class="cardhead">
            <div>
                <h2>分帳總覽與設定</h2>
                <p class="sub">
                    {#if byCurrency}
                        共 {doc.expenses.length} 筆帳目（各幣別分開結算）
                    {:else}
                        總花費 <strong>{formatMoney(report.total, baseCurrency)}</strong>・共 {doc.expenses.length} 筆帳目
                    {/if}
                </p>
            </div>
        </div>

        <div class="settinggrid">
            <div class="fieldblock">
                <span class="flabel">結算幣別</span>
                <SelectField
                    {phone}
                    label="結算幣別"
                    disabled={readonly}
                    value={baseCurrency}
                    options={currencyOptions}
                    onchange={(v) => onUpdateSettlement({ currency: v })}
                />
            </div>
            <div class="fieldblock">
                <span class="flabel">結算方式</span>
                <Segmented
                    width="100%"
                    options={[
                        { label: "合併換算", on: !byCurrency, pick: () => !readonly && onUpdateSettlement({ byCurrency: false }) },
                        { label: "各幣別分開", on: byCurrency, pick: () => !readonly && onUpdateSettlement({ byCurrency: true }) },
                    ]}
                />
            </div>
        </div>

        {#if !byCurrency}
            <div class="subsection">
                <div class="subhead">
                    <h3>匯率換算（換算成 {baseCurrency}）</h3>
                    {#if !readonly}
                        <Button variant="soft" size="sm" label={rateBusy ? "更新中…" : "更新匯率"} disabled={rateBusy} onclick={() => void handleRefreshRates()} />
                    {/if}
                </div>
                {#if rateMsg}<p class="okmsg">{rateMsg}</p>{/if}
                {#if rateErr}<p class="errmsg">{rateErr}</p>{/if}
                {#if foreignCurrencies.length === 0}
                    <p class="hint">目前沒有需要換算的外幣。</p>
                {:else}
                    <div class="rategrid">
                        {#each foreignCurrencies as code (code)}
                            <div class="raterow">
                                <span class="ratecode">1 {code} =</span>
                                <div class="rateinput">
                                    <TextField
                                        {phone}
                                        type="number"
                                        inputmode="decimal"
                                        step={0.0001}
                                        min={0}
                                        disabled={readonly}
                                        label="{code} 匯率"
                                        unit={baseCurrency}
                                        placeholder="未設定"
                                        clearable={!readonly}
                                        value={rateDrafts[code] ?? ""}
                                        oninput={(v) => {
                                            rateDrafts = { ...rateDrafts, [code]: v };
                                        }}
                                        onchange={(v) => commitRate(code, v)}
                                    />
                                </div>
                            </div>
                        {/each}
                    </div>
                {/if}
                {@const ratesDate = formatTimestampDate(doc.trip.ratesUpdated)}
                {#if ratesDate}
                    <p class="hint">最後更新：{ratesDate}</p>
                {/if}
            </div>
        {/if}

        <div class="subsection">
            <h3>成員（{doc.members.length}）</h3>
            <div class="memberchips">
                {#each doc.members as m (m.id)}
                    <span class="mchip">
                        <Avatar name={[...m.name][0] || "人"} color={m.color || "#6aa7c9"} />
                        <span>{m.name}</span>
                        {#if !readonly}
                            <button
                                type="button"
                                class="mremove"
                                aria-label="移除成員 {m.name}"
                                onclick={() => tryRemoveMember(m.id)}
                            >×</button>
                        {/if}
                    </span>
                {/each}
            </div>
            {#if memberNotice}<p class="errmsg">{memberNotice}</p>{/if}
            {#if !readonly}
                <div class="memberadd">
                    <div class="flex1">
                        <TextField
                            {phone}
                            label="新成員名稱"
                            placeholder="輸入成員名稱"
                            bind:value={newMemberName}
                            onkeydown={(e) => {
                                if (e.key === "Enter" && !e.isComposing) submitMember();
                            }}
                        />
                    </div>
                    <Button variant="soft" size={phone ? "md" : "sm"} label="新增" onclick={submitMember} />
                </div>
            {/if}
        </div>
    </section>

    <section class="card">
        <div class="cardhead">
            <h2>結算與轉帳</h2>
        </div>

        {#if report.warnings.length > 0}
            <div class="warnbox">
                {#each report.warnings as w, i (i)}
                    <p>{w.message}</p>
                {/each}
            </div>
        {/if}

        {#each report.groups as g (g.currency)}
            <div class="groupblock">
                <div class="subhead">
                    <h3>{g.currency} 結算</h3>
                </div>
                <div class="balancelist">
                    {#each g.balances as b (b.member)}
                        <div class="balancerow">
                            <span class="bname">{memberName(doc.members, b.member)}</span>
                            <span class="bmeta">已付 {formatMoney(b.paid, g.currency)}・應付 {formatMoney(b.spent, g.currency)}</span>
                            <span class="bnet" class:pos={b.net > 0} class:neg={b.net < 0}>
                                {#if b.net > 0}
                                    應收 {formatMoney(b.net, g.currency)}
                                {:else if b.net < 0}
                                    應付 {formatMoney(-b.net, g.currency)}
                                {:else}
                                    已結清
                                {/if}
                            </span>
                        </div>
                    {/each}
                </div>

                {#if g.transfers.length > 0}
                    <div class="transferlist">
                        {#each g.transfers as t, i (i + ":" + t.from + ":" + t.to)}
                            <div class="transferrow">
                                <span class="ttext">
                                    <strong>{memberName(doc.members, t.from)}</strong> → <strong>{memberName(doc.members, t.to)}</strong>
                                    <span class="tamt">{formatMoney(t.amount, g.currency)}</span>
                                </span>
                                {#if !readonly}
                                    <Button
                                        variant="soft"
                                        size="sm"
                                        label="標記已還"
                                        onclick={() => markPaid(t.from, t.to, t.amount, g.currency)}
                                    />
                                {/if}
                            </div>
                        {/each}
                    </div>
                {:else}
                    <p class="hint">目前沒有需要轉帳的項目。</p>
                {/if}
            </div>
        {/each}

        {#if doc.settlement.paid.length > 0}
            <div class="subsection">
                <h3>已還款紀錄</h3>
                <div class="transferlist">
                    {#each doc.settlement.paid as t, i (t.id ?? i)}
                        <div class="transferrow paid">
                            <span class="ttext">
                                {memberName(doc.members, t.from)} → {memberName(doc.members, t.to)}
                                <strong>{formatMoney(t.amount, t.currency)}</strong>
                                {#if t.date}<span class="tdate">{t.date}</span>{/if}
                            </span>
                            {#if !readonly && t.id}
                                <Button variant="plain" size="sm" label="取消" onclick={() => onDeleteTransfer(t.id!)} />
                            {/if}
                        </div>
                    {/each}
                </div>
            </div>
        {/if}
    </section>

    <section class="card">
        <div class="cardhead">
            <h2>花費明細（{doc.expenses.length}）</h2>
            {#if !readonly && !formOpen}
                <Button variant="primary" size={phone ? "md" : "sm"} label="＋ 新增帳目" onclick={openNewExpense} />
            {/if}
        </div>

        {#if formOpen && draft}
            <div class="formcard" role="form" aria-label={draft.id ? "編輯帳目" : "新增帳目"}>
                <div class="formrow2">
                    <div class="flex2">
                        <span class="flabel">名稱</span>
                        <TextField {phone} label="帳目名稱" placeholder="例如：淺草寺午餐" bind:value={draft.title} />
                    </div>
                    <div class="flex1">
                        <span class="flabel">幣別</span>
                        <SelectField {phone} label="帳目幣別" bind:value={draft.currency} options={currencyOptions} />
                    </div>
                </div>

                {#if draft.mode !== "aa"}
                    <div class="fieldblock">
                        <span class="flabel">金額</span>
                        <TextField
                            {phone}
                            type="number"
                            inputmode="decimal"
                            step={0.01}
                            min={0}
                            label="帳目金額"
                            unit={draft.currency}
                            placeholder="0"
                            bind:value={draft.amount}
                        />
                    </div>
                {/if}

                <div class="fieldblock">
                    <span class="flabel">分攤方式</span>
                    <div class="chiprow">
                        {#each ["all", "some", "aa", "exact"] as const as mode (mode)}
                            <ChoiceChip
                                label={mode === "aa" ? "AA" : SPLIT_LABEL[mode]}
                                on={draft.mode === mode}
                                onclick={() => setSplitMode(mode)}
                            />
                        {/each}
                    </div>
                </div>

                {#if draft.mode !== "aa"}
                    <div class="fieldblock">
                        <div class="subhead">
                            <span class="flabel">付款人</span>
                            <Button
                                variant="plain"
                                size="sm"
                                label={draft.multiPayer ? "改回單人付款" : "多人付款"}
                                onclick={() => {
                                    if (!draft) return;
                                    draft = { ...draft, multiPayer: !draft.multiPayer };
                                }}
                            />
                        </div>
                        {#if !draft.multiPayer}
                            <div class="chiprow">
                                {#each doc.members as m (m.id)}
                                    <ChoiceChip
                                        label={m.name}
                                        on={draft.payerId === m.id}
                                        onclick={() => {
                                            if (!draft) return;
                                            draft = { ...draft, payerId: m.id };
                                        }}
                                    />
                                {/each}
                            </div>
                        {:else}
                            <div class="memberamounts">
                                {#each doc.members as m (m.id)}
                                    <div class="marow">
                                        <span class="mname">{m.name}</span>
                                        <div class="flex1">
                                            <TextField
                                                {phone}
                                                type="number"
                                                inputmode="decimal"
                                                step={0.01}
                                                min={0}
                                                label="{m.name} 付款金額"
                                                unit={draft.currency}
                                                placeholder="0"
                                                value={draft.paidBy[m.id] ?? ""}
                                                oninput={(v) => {
                                                    if (!draft) return;
                                                    draft = { ...draft, paidBy: { ...draft.paidBy, [m.id]: v } };
                                                }}
                                            />
                                        </div>
                                    </div>
                                {/each}
                            </div>
                        {/if}
                    </div>
                {/if}

                {#if draft.mode === "some"}
                    <div class="fieldblock">
                        <span class="flabel">分攤成員</span>
                        <div class="chiprow">
                            {#each doc.members as m (m.id)}
                                <ChoiceChip
                                    label={m.name}
                                    on={draft.members.includes(m.id)}
                                    onclick={() => toggleSomeMember(m.id)}
                                />
                            {/each}
                        </div>
                    </div>
                {:else if draft.mode === "aa" || draft.mode === "exact"}
                    <div class="fieldblock">
                        <div class="subhead">
                            <span class="flabel">{draft.mode === "aa" ? `各人金額（合計 ${formatMoney(aaSum, draft.currency)}）` : "各人指定金額"}</span>
                            {#if draft.mode === "exact"}
                                <Segmented
                                    width="148px"
                                    options={[
                                        { label: "按比例", on: draft.rest === "proportional", pick: () => draft && (draft = { ...draft, rest: "proportional" }) },
                                        { label: "平分", on: draft.rest === "equal", pick: () => draft && (draft = { ...draft, rest: "equal" }) },
                                    ]}
                                />
                            {/if}
                        </div>
                        <div class="memberamounts">
                            {#each doc.members as m (m.id)}
                                <div class="marow">
                                    <span class="mname">{m.name}</span>
                                    <div class="flex1">
                                        <TextField
                                            {phone}
                                            type="number"
                                            inputmode="decimal"
                                            step={0.01}
                                            min={0}
                                            label="{m.name} 金額"
                                            unit={draft.currency}
                                            placeholder="0"
                                            value={draft.amounts[m.id] ?? ""}
                                            oninput={(v) => {
                                                if (!draft) return;
                                                draft = { ...draft, amounts: { ...draft.amounts, [m.id]: v } };
                                            }}
                                        />
                                    </div>
                                </div>
                            {/each}
                        </div>
                    </div>
                {/if}

                <div class="formrow2">
                    <div class="flex1">
                        <span class="flabel">日期</span>
                        <SelectField {phone} label="帳目日期" bind:value={draft.day} options={dayOptions} />
                    </div>
                    <div class="flex1">
                        <span class="flabel">分類</span>
                        <SelectField {phone} label="帳目分類" bind:value={draft.category} options={categoryOptions} />
                    </div>
                </div>

                {#if draft.currency !== baseCurrency}
                    <div class="formrow2">
                        <div class="flex1">
                            <span class="flabel">自訂匯率（選填）</span>
                            <TextField
                                {phone}
                                type="number"
                                inputmode="decimal"
                                step={0.0001}
                                min={0}
                                label="自訂匯率"
                                unit={baseCurrency}
                                placeholder="使用預設匯率"
                                bind:value={draft.rate}
                            />
                        </div>
                        <div class="flex1">
                            <span class="flabel">實扣金額（選填）</span>
                            <TextField
                                {phone}
                                type="number"
                                inputmode="decimal"
                                step={0.01}
                                min={0}
                                label="實扣金額"
                                unit={baseCurrency}
                                placeholder="信用卡帳單"
                                bind:value={draft.settledAmount}
                            />
                        </div>
                    </div>
                {/if}

                <div class="fieldblock">
                    <span class="flabel">備註（選填）</span>
                    <TextField {phone} label="帳目備註" placeholder="補充說明" bind:value={draft.notes} />
                </div>

                {#if formErr}<p class="errmsg">{formErr}</p>{/if}

                <div class="formactions">
                    {#if draft.id}
                        <Button variant="soft" tone="warn" size={phone ? "md" : "sm"} label="刪除" onclick={removeEditingExpense} />
                    {/if}
                    <span class="spacer"></span>
                    <Button variant="soft" size={phone ? "md" : "sm"} label="取消" onclick={closeForm} />
                    <Button variant="primary" size={phone ? "md" : "sm"} label="儲存" onclick={submitExpense} />
                </div>
            </div>
        {/if}

        {#if doc.expenses.length === 0}
            <p class="hint">尚無帳目紀錄。</p>
        {:else}
            <div class="expenselist">
                {#each doc.expenses as e (e.id)}
                    <div class="exprow">
                        {#if !readonly}
                            <button type="button" class="expmain" onclick={() => openEditExpense(e)}>
                                <span class="exptitle">
                                    <strong>{e.title}</strong>
                                    <Tag label={e.split.mode === "aa" ? "AA" : SPLIT_LABEL[e.split.mode]} bg="var(--tag-other)" size="sm" />
                                </span>
                                <span class="expmeta">
                                    {payerSummary(e)}{e.day ? `・${e.day}` : ""}{e.category ? `・${e.category}` : ""}
                                </span>
                            </button>
                        {:else}
                            <div class="expmain static">
                                <span class="exptitle">
                                    <strong>{e.title}</strong>
                                    <Tag label={e.split.mode === "aa" ? "AA" : SPLIT_LABEL[e.split.mode]} bg="var(--tag-other)" size="sm" />
                                </span>
                                <span class="expmeta">
                                    {payerSummary(e)}{e.day ? `・${e.day}` : ""}{e.category ? `・${e.category}` : ""}
                                </span>
                            </div>
                        {/if}
                        <div class="expright bare-ib">
                            <span class="expamt">{formatMoney(expenseTotal(e), e.currency)}</span>
                            {#if !readonly}
                                <IconButton
                                    icon={ic.trash}
                                    label="刪除 {e.title}"
                                    size="sm"
                                    onclick={() => onDeleteExpense(e.id)}
                                />
                            {/if}
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </section>
</div>

<style>
    .splitwrap {
        width: 100%;
        max-width: 760px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        box-sizing: border-box;
    }
    .card {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: var(--space-4);
        border-radius: var(--radius-m);
        background: var(--panel);
        box-shadow: var(--card-shadow);
        box-sizing: border-box;
    }
    .splitwrap:not(.phone) .card {
        background: var(--chip);
        box-shadow: none;
    }
    .cardhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        flex-wrap: wrap;
    }
    .cardhead h2 {
        margin: 0;
        font-size: var(--text-m);
        font-weight: var(--bold);
    }
    .sub {
        margin: var(--space-row) 0 0;
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .subhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    h3 {
        margin: 0;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        color: var(--ink2);
    }
    .settinggrid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
    }
    .phone .settinggrid {
        grid-template-columns: 1fr;
    }
    .subsection {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding-top: var(--space-2);
        border-top: 1px solid var(--sep);
    }
    .fieldblock {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .flabel {
        font-size: var(--text-xs);
        font-weight: var(--bold);
        color: var(--ink2);
    }
    .rategrid {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .raterow {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .ratecode {
        flex: none;
        width: 72px;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        font-variant-numeric: tabular-nums;
    }
    .rateinput {
        flex: 1;
        min-width: 0;
    }
    .memberchips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
    }
    .mchip {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        padding: var(--space-1) var(--space-2) var(--space-1) var(--space-1);
        border-radius: var(--radius-full);
        corner-shape: round;
        background: var(--panel);
        font-size: var(--text-xs);
        font-weight: var(--bold);
    }
    .phone .mchip {
        background: var(--chip);
    }
    .mremove {
        border: 0;
        background: transparent;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        padding: 0 var(--space-1);
        cursor: pointer;
    }
    .mremove:hover {
        color: var(--warn);
    }
    .memberadd {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .flex1 {
        flex: 1;
        min-width: 0;
    }
    .flex2 {
        flex: 2;
        min-width: 0;
    }
    .warnbox {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-s);
        background: var(--warn-bg, rgba(229, 72, 77, 0.12));
        color: var(--warn);
        font-size: var(--text-xs);
    }
    .warnbox p {
        margin: 0;
    }
    .groupblock {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .groupblock + .groupblock {
        padding-top: var(--space-2);
        border-top: 1px solid var(--sep);
    }
    .balancelist {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .balancerow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
        padding: var(--space-2) var(--space-2);
        border-radius: var(--radius-s);
        background: var(--panel);
        font-size: var(--text-xs);
    }
    .phone .balancerow {
        background: var(--chip);
    }
    .bname {
        font-weight: var(--bold);
    }
    .bmeta {
        color: var(--ink2);
        font-size: var(--text-xs);
        flex: 1;
        min-width: 140px;
    }
    .bnet {
        font-weight: var(--bold);
        font-variant-numeric: tabular-nums;
        color: var(--ink2);
    }
    .bnet.pos {
        color: var(--sec);
    }
    .bnet.neg {
        color: var(--warn);
    }
    .transferlist {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .transferrow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        padding: var(--space-2) var(--space-2);
        border-radius: var(--radius-s);
        background: var(--panel);
        font-size: var(--text-xs);
    }
    .phone .transferrow {
        background: var(--chip);
    }
    .transferrow.paid {
        opacity: 0.78;
    }
    .ttext {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        flex-wrap: wrap;
    }
    .tamt {
        font-weight: var(--bold);
        font-variant-numeric: tabular-nums;
        color: var(--sec);
    }
    .tdate {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .formcard {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-m);
        background: var(--panel);
        box-shadow: var(--card-shadow);
    }
    .formrow2 {
        display: flex;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .chiprow {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
    }
    .memberamounts {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .marow {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .mname {
        flex: none;
        width: 72px;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .formactions {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding-top: var(--space-1);
    }
    .spacer {
        flex: 1;
    }
    .expenselist {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .exprow {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-s);
        background: var(--panel);
    }
    .phone .exprow {
        background: var(--chip);
    }
    .expmain {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        border: 0;
        background: transparent;
        color: var(--ink);
        text-align: left;
        padding: 0;
        cursor: pointer;
    }
    .expmain.static {
        cursor: default;
    }
    .exptitle {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        flex-wrap: wrap;
        font-size: var(--text-s);
    }
    .expmeta {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .expright {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--space-1);
    }
    .expamt {
        font-size: var(--text-s);
        font-weight: var(--bold);
        font-variant-numeric: tabular-nums;
    }
    .hint {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .okmsg {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--sec);
    }
    .errmsg {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--warn);
    }
</style>
