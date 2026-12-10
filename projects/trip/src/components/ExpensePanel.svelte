<script lang="ts">
    import ExpenseEditor from "./ExpenseEditor.svelte";
    import { useTrip } from "../lib/context";
    import { addTransfer, removeTransfer, updateSettlement, updateTrip } from "../lib/ops";
    import { SPLIT_LABEL, expenseTotal, formatMoney, memberName, settle } from "../lib/split";
    import { formatDate } from "../lib/time";
    import { apiBase } from "../lib/store.svelte";
    import type { Expense } from "../lib/schema";

    const store = useTrip();
    const data = $derived(store.data!);
    const ro = store.readonly;
    const report = $derived(settle(data));
    const name = (id: string) => memberName(data.members, id);

    let editing = $state<Expense | "new" | undefined>();
    let fDay = $state("");
    let fMember = $state("");
    let fCur = $state("");
    const currencies = $derived([...new Set(data.expenses.map((e) => e.currency))]);
    const foreign = $derived(currencies.filter((c) => c !== data.settlement.currency));
    const list = $derived(
        data.expenses
            .filter((e) => !fDay || e.day === fDay)
            .filter((e) => !fCur || e.currency === fCur)
            .filter((e) => {
                if (!fMember) return true;
                const s = e.split;
                const inSplit = "members" in s ? s.members.includes(fMember) : fMember in s.amounts;
                return inSplit || fMember in (e.paidBy ?? {});
            })
            .slice()
            .reverse(),
    );

    let rateMsg = $state("");
    async function fetchRates() {
        rateMsg = "更新中…";
        try {
            const r = await fetch(`${apiBase}/rates?base=${data.settlement.currency}`);
            if (!r.ok) throw new Error(String(r.status));
            const j = (await r.json()) as { rates: Record<string, number>; updated: string };
            const want = [...new Set([...foreign, data.trip.currency])].filter((c) => c !== data.settlement.currency);
            const rates = { ...data.trip.rates };
            for (const c of want) if (j.rates[c]) rates[c] = Number(j.rates[c].toPrecision(6));
            store.run(updateTrip, { rates, ratesUpdated: new Date().toISOString().slice(0, 10) }, `更新匯率（${want.join("、")}）`);
            rateMsg = `已更新（資料時間 ${j.updated}，來源 ExchangeRate-API）`;
        } catch {
            rateMsg = "更新失敗。共用之後才能使用（需要伺服器），或手動輸入匯率。";
        }
    }

    function setRate(c: string, v: string) {
        const n = Number(v);
        const rates = { ...data.trip.rates };
        if (n > 0) rates[c] = n;
        else delete rates[c];
        store.run(updateTrip, { rates }, `修改 ${c} 匯率`);
    }

    function markPaid(t: { from: string; to: string; amount: number }, currency: string) {
        if (!confirm(`記錄：${name(t.from)} 已經付給 ${name(t.to)} ${formatMoney(t.amount, currency)}？`)) return;
        store.run(addTransfer, { ...t, currency, date: new Date().toISOString().slice(0, 10) }, `${name(t.from)} 還給 ${name(t.to)} ${formatMoney(t.amount, currency)}`);
    }
</script>

<div class="stack">
    <div class="spread">
        <h2 class="h">分帳</h2>
        {#if !ro}<button class="primary" onclick={() => (editing = "new")}>＋ 記一筆</button>{/if}
    </div>

    <section class="card box stack">
        <div class="spread">
            <div>
                <div class="tiny muted">總花費{data.settlement.byCurrency ? "" : `（${data.settlement.currency}）`}</div>
                {#if !data.settlement.byCurrency}<div class="big">{formatMoney(report.total, data.settlement.currency)}</div>{/if}
            </div>
            <div class="seg" style="width: 12em">
                <button aria-pressed={!data.settlement.byCurrency} disabled={ro} onclick={() => store.run(updateSettlement, { byCurrency: false })}>換算</button>
                <button aria-pressed={data.settlement.byCurrency} disabled={ro} onclick={() => store.run(updateSettlement, { byCurrency: true })}>分幣別</button>
            </div>
        </div>
        {#each report.groups as g (g.currency)}
            {#if report.groups.length > 1}<div class="section-title">{g.currency}</div>{/if}
            <table class="bal small">
                <thead><tr><th>成員</th><th>花費</th><th>付出</th><th>淨額</th></tr></thead>
                <tbody>
                    {#each g.balances as b (b.member)}
                        <tr>
                            <td>{name(b.member)}{#if b.member === store.me}<span class="faint">（我）</span>{/if}</td>
                            <td>{formatMoney(b.spent, g.currency)}</td>
                            <td>{formatMoney(b.paid, g.currency)}</td>
                            <td class:pos={b.net > 0} class:neg={b.net < 0}>{b.net > 0 ? "+" : ""}{formatMoney(b.net, g.currency)}</td>
                        </tr>
                    {/each}
                </tbody>
            </table>
            {#if g.transfers.length}
                <div class="section-title">怎麼還錢（最少轉帳次數）</div>
                <ul class="list transfers">
                    {#each g.transfers as t}
                        <li class="spread">
                            <span><strong>{name(t.from)}</strong> → <strong>{name(t.to)}</strong> {formatMoney(t.amount, g.currency)}</span>
                            {#if !ro}<button class="mini" onclick={() => markPaid(t, g.currency)}>已還</button>{/if}
                        </li>
                    {/each}
                </ul>
            {:else if data.expenses.length}
                <p class="note ok small">大家都結清了。</p>
            {/if}
        {/each}
        {#each report.warnings as w}<p class="note warn tiny">{w.message}</p>{/each}
    </section>

    <details>
        <summary>結算幣別與匯率</summary>
        <div class="stack pad">
            <label
                >結算幣別
                <input value={data.settlement.currency} maxlength="3" disabled={ro} onchange={(e) => store.run(updateSettlement, { currency: (e.target as HTMLInputElement).value.toUpperCase() })} />
            </label>
            {#each [...new Set([...foreign, data.trip.currency])].filter((c) => c !== data.settlement.currency) as c}
                <label class="inline">1 {c} = <input type="number" step="any" style="width: 9em" value={data.trip.rates[c] ?? ""} disabled={ro} onchange={(e) => setRate(c, (e.target as HTMLInputElement).value)} /> {data.settlement.currency}</label>
            {/each}
            {#if !ro}<button onclick={fetchRates}>更新匯率</button>{/if}
            {#if rateMsg}<p class="tiny muted">{rateMsg}</p>{:else if data.trip.ratesUpdated}<p class="tiny faint">上次更新：{data.trip.ratesUpdated}</p>{/if}
            <p class="tiny faint">匯率存在行程裡，不會自動變動，所以大家看到的金額一樣。刷卡的帳目可以填「實際扣款金額」，會優先使用。</p>
        </div>
    </details>

    {#if data.settlement.paid.length}
        <details>
            <summary>已還的錢（{data.settlement.paid.length}）</summary>
            <ul class="list transfers pad">
                {#each data.settlement.paid as t (t.id)}
                    <li class="spread small">
                        <span>{t.date ?? ""} {name(t.from)} → {name(t.to)} {formatMoney(t.amount, t.currency)}</span>
                        {#if !ro && t.id}<button class="mini" onclick={() => store.run(removeTransfer, t.id!)}>取消</button>{/if}
                    </li>
                {/each}
            </ul>
        </details>
    {/if}

    <div class="filters">
        <select bind:value={fDay} aria-label="依日期篩選">
            <option value="">全部日期</option>
            {#each data.days as d (d.date)}<option value={d.date}>{formatDate(d.date)}</option>{/each}
        </select>
        <select bind:value={fMember} aria-label="依成員篩選">
            <option value="">全部成員</option>
            {#each data.members as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
        </select>
        {#if currencies.length > 1}
            <select bind:value={fCur} aria-label="依幣別篩選">
                <option value="">全部幣別</option>
                {#each currencies as c}<option value={c}>{c}</option>{/each}
            </select>
        {/if}
    </div>

    <ul class="list exps">
        {#each list as e (e.id)}
            <li>
                <button class="card exp" onclick={() => (editing = e)}>
                    <span class="grow left">
                        <strong>{e.title}</strong>
                        <span class="tiny muted">
                            {SPLIT_LABEL[e.split.mode]}
                            {#if e.paidBy && e.split.mode !== "aa"}・{Object.keys(e.paidBy).map(name).join("、")} 付{/if}
                            {#if e.day}・{formatDate(e.day, false)}{/if}
                        </span>
                    </span>
                    <span class="amt">{formatMoney(expenseTotal(e), e.currency)}</span>
                </button>
            </li>
        {:else}
            <li class="empty">{data.expenses.length ? "沒有符合的帳目。" : "還沒有帳目。"}</li>
        {/each}
    </ul>
</div>

{#if editing}
    <ExpenseEditor expense={editing === "new" ? undefined : editing} onclose={() => (editing = undefined)} />
{/if}

<style>
    .h {
        font-size: 1.05rem;
    }
    .box {
        padding: 12px;
    }
    .big {
        font-size: 1.5rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
    }
    .bal {
        width: 100%;
        border-collapse: collapse;
        font-variant-numeric: tabular-nums;
    }
    .bal th {
        text-align: right;
        font-weight: 600;
        color: var(--ink3);
        font-size: 0.75rem;
    }
    .bal td {
        text-align: right;
        padding: 3px 0;
        border-top: 1px solid var(--sep2);
    }
    .bal th:first-child,
    .bal td:first-child {
        text-align: left;
    }
    .pos {
        color: var(--ok);
    }
    .neg {
        color: var(--bad);
    }
    .transfers {
        display: grid;
        gap: 4px;
    }
    summary {
        cursor: pointer;
        font-weight: 600;
    }
    .pad {
        padding-top: 8px;
    }
    .filters {
        display: flex;
        gap: 6px;
    }
    .filters select {
        min-height: 36px;
        padding: 2px 6px;
    }
    .exps {
        display: grid;
        gap: 6px;
    }
    .exp {
        width: 100%;
        justify-content: space-between;
        padding: 8px 10px;
        white-space: normal;
    }
    .left {
        display: grid;
        text-align: left;
    }
    .amt {
        font-variant-numeric: tabular-nums;
        font-weight: 600;
    }
    .mini {
        font-size: 0.8rem;
        min-height: 30px;
        padding: 2px 8px;
    }
</style>
