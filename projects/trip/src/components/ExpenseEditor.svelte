<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import { useTrip } from "../lib/context";
    import { addExpense, removeExpense, replaceExpense } from "../lib/ops";
    import { SPLIT_LABEL, expenseShares, formatMoney, fractionDigits } from "../lib/split";
    import { COMMON_CURRENCIES } from "../lib/options";
    import { formatDate } from "../lib/time";
    import { itemLabel } from "../lib/schedule";
    import type { Expense, Split } from "../lib/schema";

    let { expense, onclose }: { expense?: Expense; onclose: () => void } = $props();
    const store = useTrip();
    const data = $derived(store.data!);
    const ro = store.readonly;
    const members = data.members;
    const me = store.me ?? members[0]?.id;
    const src = expense;

    type Mode = Split["mode"];
    const amountsOf = (s?: Split) => (s && "amounts" in s ? Object.fromEntries(Object.entries(s.amounts).map(([k, v]) => [k, String(v)])) : {});
    let f = $state({
        title: src?.title ?? "",
        amount: src?.amount?.toString() ?? "",
        currency: src?.currency ?? data.trip.currency,
        mode: (src?.split.mode ?? "all") as Mode,
        selected: src && "members" in src.split ? [...src.split.members] : members.map((m) => m.id),
        amounts: amountsOf(src?.split) as Record<string, string>,
        rest: src?.split.mode === "exact" ? src.split.rest : "proportional",
        multiPay: !!src?.paidBy && Object.keys(src.paidBy).length > 1,
        payer: src?.paidBy ? Object.keys(src.paidBy)[0] : me,
        pays: Object.fromEntries(Object.entries(src?.paidBy ?? {}).map(([k, v]) => [k, String(v)])) as Record<string, string>,
        rate: src?.rate?.toString() ?? "",
        settled: src?.settledAmount?.toString() ?? "",
        day: src?.day ?? "",
        item: src?.item ?? "",
        notes: src?.notes ?? "",
        same: "",
    });

    const n = (s: string | undefined) => (s && s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : undefined);
    const dayItems = $derived(data.days.find((d) => d.date === f.day)?.items ?? []);
    const places = $derived(new Map(data.places.map((p) => [p.id, p])));

    function build(): Expense | undefined {
        const amounts = Object.fromEntries(Object.entries(f.amounts).filter(([, v]) => n(v) !== undefined).map(([k, v]) => [k, n(v)!]));
        let split: Split;
        if (f.mode === "all") split = { mode: "all", members: members.map((m) => m.id) };
        else if (f.mode === "some") split = { mode: "some", members: f.selected };
        else if (f.mode === "aa") split = { mode: "aa", amounts };
        else split = { mode: "exact", amounts, rest: f.rest as "proportional" | "equal" };
        const amount = n(f.amount);
        let paidBy: Record<string, number> | undefined;
        if (f.mode !== "aa") {
            if (f.multiPay) paidBy = Object.fromEntries(Object.entries(f.pays).filter(([, v]) => n(v)).map(([k, v]) => [k, n(v)!]));
            else if (f.payer && amount !== undefined) paidBy = { [f.payer]: amount };
        }
        return {
            id: src?.id ?? "new",
            title: f.title.trim() || "未命名",
            ...(amount !== undefined && f.mode !== "aa" ? { amount } : {}),
            ...(f.mode === "aa" && amount !== undefined && f.amount.trim() ? { amount } : {}),
            currency: f.currency.trim().toUpperCase() || data.trip.currency,
            ...(paidBy ? { paidBy } : {}),
            split,
            ...(n(f.rate) ? { rate: n(f.rate) } : {}),
            ...(n(f.settled) !== undefined ? { settledAmount: n(f.settled) } : {}),
            ...(f.day ? { day: f.day } : {}),
            ...(f.item ? { item: f.item } : {}),
            ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
        };
    }

    const preview = $derived.by(() => {
        const e = build();
        if (!e) return undefined;
        try {
            return expenseShares(e);
        } catch {
            return undefined;
        }
    });
    const digits = $derived(fractionDigits(f.currency || "TWD"));
    const fmt = (minor: number) => formatMoney(minor / 10 ** digits, f.currency || "TWD");

    function save() {
        const e = build();
        if (!e) return;
        if (src) store.run(replaceExpense, e);
        else {
            const { id: _id, ...rest } = e;
            store.run(addExpense, rest);
        }
        onclose();
    }
    function applySame() {
        const v = f.same;
        for (const m of members) if (f.mode !== "aa" || f.selected.includes(m.id)) f.amounts[m.id] = v;
    }
</script>

<Sheet title={src ? "編輯帳目" : "記一筆"} {onclose}>
    <fieldset class="stack" disabled={ro}>
        <label>項目 <input bind:value={f.title} placeholder="例如：晚餐、計程車、門票" /></label>
        <div class="field-row">
            <label>{f.mode === "aa" ? "總額（選填，自動加總）" : "總額"} <input type="number" step="any" inputmode="decimal" bind:value={f.amount} /></label>
            <label>幣別 <input list="cur-exp" bind:value={f.currency} maxlength="3" /></label>
            <datalist id="cur-exp">{#each COMMON_CURRENCIES as c}<option value={c}></option>{/each}</datalist>
        </div>

        <div class="seg modes">
            {#each ["all", "some", "aa", "exact"] as const as m}
                <button aria-pressed={f.mode === m} onclick={() => (f.mode = m)}>{SPLIT_LABEL[m]}</button>
            {/each}
        </div>
        <p class="tiny faint">
            {#if f.mode === "all"}所有成員平分（現在的 {members.length} 位）。
            {:else if f.mode === "some"}只有勾選的人平分。
            {:else if f.mode === "aa"}各付各的：每個人付自己的部分，不會產生欠款，只算進個人花費。
            {:else}一個人先付，其他人依自己點的金額還；差額（服務費、稅）依設定分攤。{/if}
        </p>

        {#if f.mode === "some"}
            <div class="row">
                {#each members as m (m.id)}
                    <label class="inline"><input type="checkbox" checked={f.selected.includes(m.id)} onchange={() => (f.selected = f.selected.includes(m.id) ? f.selected.filter((x) => x !== m.id) : [...f.selected, m.id])} /> {m.name}</label>
                {/each}
            </div>
        {:else if f.mode === "aa" || f.mode === "exact"}
            <div class="per">
                {#each members as m (m.id)}
                    <label class="inline">
                        <span class="who">{m.name}</span>
                        <input type="number" step="any" inputmode="decimal" bind:value={f.amounts[m.id]} placeholder={f.mode === "aa" ? "沒參加就留空" : "0"} />
                    </label>
                {/each}
                <div class="row">
                    <input type="number" step="any" inputmode="decimal" bind:value={f.same} placeholder="同一個金額" style="width: 9em" />
                    <button onclick={applySame}>套用到每個人</button>
                </div>
            </div>
            {#if f.mode === "exact"}
                <div class="row small">
                    差額
                    <div class="seg" style="flex: 1">
                        <button aria-pressed={f.rest === "proportional"} onclick={() => (f.rest = "proportional")}>依比例</button>
                        <button aria-pressed={f.rest === "equal"} onclick={() => (f.rest = "equal")}>平分</button>
                    </div>
                </div>
            {/if}
        {/if}

        {#if f.mode !== "aa"}
            <div class="stack">
                <div class="spread">
                    <span class="section-title">誰付的</span>
                    <label class="inline small"><input type="checkbox" bind:checked={f.multiPay} /> 多人一起付</label>
                </div>
                {#if f.multiPay}
                    <div class="per">
                        {#each members as m (m.id)}
                            <label class="inline"><span class="who">{m.name}</span><input type="number" step="any" inputmode="decimal" bind:value={f.pays[m.id]} /></label>
                        {/each}
                    </div>
                {:else}
                    <select bind:value={f.payer}>
                        {#each members as m (m.id)}<option value={m.id}>{m.name}{m.id === store.me ? "（我）" : ""}</option>{/each}
                    </select>
                {/if}
            </div>
        {/if}

        {#if preview}
            <div class="note small">
                {#each Object.entries(preview.owed) as [m, v]}
                    <span class="nowrap">{members.find((x) => x.id === m)?.name ?? m}：{fmt(v)}</span>{" "}
                {/each}
                {#each preview.warnings as w}<div class="warn-t">⚠ {w}</div>{/each}
            </div>
        {/if}

        {#if f.currency.toUpperCase() !== data.settlement.currency}
            <details>
                <summary>匯率和刷卡金額</summary>
                <div class="field-row pad">
                    <label>這筆的匯率（選填） <input type="number" step="any" bind:value={f.rate} placeholder={String(data.trip.rates[f.currency.toUpperCase()] ?? "")} /></label>
                    <label>實際扣款（{data.settlement.currency}，選填） <input type="number" step="any" bind:value={f.settled} /></label>
                </div>
            </details>
        {/if}

        <div class="field-row">
            <label
                >日期
                <select bind:value={f.day}>
                    <option value="">（不指定）</option>
                    {#each data.days as d (d.date)}<option value={d.date}>{formatDate(d.date)}</option>{/each}
                </select>
            </label>
            {#if f.day}
                <label
                    >行程項目
                    <select bind:value={f.item}>
                        <option value="">（不指定）</option>
                        {#each dayItems as it (it.id)}<option value={it.id}>{itemLabel(it, it.place ? places.get(it.place) : undefined)}</option>{/each}
                    </select>
                </label>
            {/if}
        </div>
        <label>筆記 <textarea rows="2" bind:value={f.notes}></textarea></label>
    </fieldset>
    {#snippet footer()}
        {#if src && !ro}<button class="danger" onclick={() => { if (confirm(`刪除「${src.title}」？`)) { store.run(removeExpense, src.id); onclose(); } }}>刪除</button>{/if}
        <span class="grow"></span>
        <button onclick={onclose}>{ro ? "關閉" : "取消"}</button>
        {#if !ro}<button class="primary" onclick={save} disabled={!f.title.trim()}>儲存</button>{/if}
    {/snippet}
</Sheet>

<style>
    fieldset {
        border: none;
        padding: 0;
        margin: 0;
        min-width: 0;
    }
    .modes button {
        font-size: 0.82rem;
    }
    .per {
        display: grid;
        gap: 6px;
    }
    .who {
        width: 5em;
        flex: none;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    summary {
        cursor: pointer;
        font-weight: 600;
    }
    .pad {
        padding-top: 8px;
    }
    .warn-t {
        color: var(--warn);
    }
</style>
