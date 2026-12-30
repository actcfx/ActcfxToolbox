<script lang="ts" module>
    // 打開的是哪一張卡片。from、to 也用來寫標題
    export type SplitView =
        | { kind: "transfer"; currency: string; from: string; to: string }
        | { kind: "member"; currency: string; member: string }
        | { kind: "record"; key: string; from: string; to: string };
</script>

<script lang="ts">
    import { Button, ChoiceChip, IconButton } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import type { PaymentView } from "../../lib/payment";
    import { PayMethod, type Expense, type Transfer, type TripDoc } from "../../lib/schema";
    import { formatMoney, memberAccount, memberName, PAY_METHOD_LABEL, settle, type MemberAccount } from "../../lib/split";
    import { formatDate, localDate } from "../../lib/time";
    import { clockText } from "../../design/clock.svelte";
    import { askDelete } from "../../design/confirmDelete.svelte";
    import { accountLines, compareExpenseTime, expenseMeta, joinMeta, moneyFit, recordKey } from "../../design/splitView";
    import { splitPayment, type PaymentParts } from "../../design/paymentText";
    import { copyText } from "../../design/ui/copyText";
    import FloatingActions from "./FloatingActions.svelte";
    import Money from "./Money.svelte";
    import PaymentField from "./PaymentField.svelte";
    import Person from "./Person.svelte";
    import ReceiptFoot from "./ReceiptFoot.svelte";

    // 結算的卡片打開後的內容，放在對話框（電腦）或底部面板（手機）裡。標題由外層顯示。
    //   transfer（欠錢還錢）：金額、收款人的收款方式、還錢方式（可以不選）、金額怎麼算出來的、「還錢」
    //   member（每個人的花費）：分攤和付款的帳目、還錢、欠的金額
    //   record（還錢紀錄）：金額、日期、還錢方式（選了馬上儲存；唯讀時只有文字）、「取消還錢」
    //   內容都不能點，所以沒有圓角。金額的算法是最後的一塊鋸齒邊灰底（ReceiptFoot），全部的金額上下對齊。資料不在了（例如還錢之後）就自動關閉。
    let {
        phone = false,
        doc,
        readonly,
        view,
        payments = {},
        onSetPayment,
        onRecordTransfer,
        onDeleteTransfer,
        onChangeMethod,
        onclose,
    }: {
        phone?: boolean;
        doc: TripDoc;
        readonly: boolean;
        view: SplitView;
        /** 成員 id → 收款方式 */
        payments?: Record<string, PaymentView>;
        onSetPayment: (id: string, text: string) => void;
        onRecordTransfer: (t: Omit<Transfer, "id">) => void;
        onDeleteTransfer: (id: string) => void;
        onChangeMethod: (key: string, method: PayMethod | null) => void;
        onclose: () => void;
    } = $props();

    interface Shown {
        amount: string;
        /** 這個人的帳；還錢紀錄沒有 */
        account?: MemberAccount;
        currency: string;
        transfer?: { from: string; to: string; amount: number };
        /** 要還給不只一個人：欠的總額和給這個人的部分不同 */
        part?: boolean;
        record?: Transfer;
    }

    const live = $derived.by((): Shown | undefined => {
        if (view.kind === "record") {
            const record = doc.settlement.paid.find((t, i) => recordKey(t, i) === view.key);
            return record && { amount: formatMoney(record.amount, record.currency), currency: record.currency, record };
        }
        const { currency } = view;
        const group = settle(doc).groups.find((g) => g.currency === currency);
        const account = memberAccount(doc, currency, view.kind === "member" ? view.member : view.from);
        if (view.kind === "member") {
            if (!group?.balances.some((b) => b.member === view.member)) return undefined;
            return { amount: `${account.owes < 0 ? "應收" : "欠"} ${formatMoney(Math.abs(account.owes), currency)}`, account, currency };
        }
        const transfer = group?.transfers.find((t) => t.from === view.from && t.to === view.to);
        return transfer && { amount: formatMoney(transfer.amount, currency), account, currency, transfer, part: transfer.amount !== account.owes };
    });
    // 關閉的動畫期間，維持最後的內容
    let last: Shown | undefined;
    const shown = $derived.by(() => (live ? (last = live) : last));
    $effect(() => {
        if (!live) onclose();
    });

    const uid = $props.id();
    // 還錢紀錄的日期。唯讀時沒有選項，還錢方式寫在日期後面
    const note = $derived(joinMeta([shown?.record?.date && formatDate(shown.record.date), readonly && shown?.record?.method && PAY_METHOD_LABEL[shown.record.method]]));

    const payee = $derived(view.kind === "transfer" ? doc.members.find((m) => m.id === view.to) : undefined);
    const saved = $derived(payee && payments[payee.id]);
    const payment = $derived(saved?.text ?? "");
    const unreadable = $derived(saved?.state === "failed" || saved?.state === "locked");
    // 打開時沒有內容才顯示欄位；填好以後不會突然換成文字
    // svelte-ignore state_referenced_locally
    const filling = !readonly && !saved;
    // 銀行代號和帳戶分開複製，沒有內容的不列出
    const parts = $derived(splitPayment(payment));
    const rows = $derived(([["bank", "銀行代號"], ["account", "帳戶"]] as [keyof PaymentParts, string][]).map(([key, label]) => ({ key, label, text: parts[key] })).filter((r) => r.text));
    const copied = $state({ bank: false, account: false });
    async function copy(key: keyof PaymentParts) {
        await copyText(parts[key]);
        copied[key] = true;
        window.setTimeout(() => (copied[key] = false), 1800);
    }

    // 花費、已付……最後的粗體是欠的或會收到的金額
    const sums = $derived.by((): { label: string; amount: number; strong?: boolean }[] => {
        if (!shown?.account) return [];
        const { account, transfer, part } = shown;
        const lines = accountLines(account, shown.currency);
        if (transfer && !part) return [...lines, { label: "欠", amount: transfer.amount, strong: true }];
        const rest = { label: account.owes < 0 ? "應收" : "欠", amount: Math.abs(account.owes), strong: true };
        return [...lines, rest, ...(transfer ? [{ label: `其中給${memberName(doc.members, transfer.to)}`, amount: transfer.amount, strong: true }] : [])];
    });
    const byDay = $derived(
        [...(shown?.account?.expenses ?? [])].sort(
            (a, b) => (a.expense.day ?? "~").localeCompare(b.expense.day ?? "~") || compareExpenseTime(a.expense, b.expense),
        ),
    );
    const entryMeta = (e: Expense) => joinMeta([e.day && formatDate(e.day), expenseMeta(e, clockText)]);
    const cash = $derived([...(shown?.account?.given ?? []), ...(shown?.account?.received ?? [])]);

    // 整個面板的金額一起對齊
    const fit = $derived(moneyFit([...sums.map((l) => l.amount), ...(view.kind === "member" ? [...byDay.flatMap((e) => [e.spent, e.paid].filter(Boolean)), ...cash.map((c) => c.amount)] : [])].map((amount) => ({ amount, currency: shown?.currency ?? "" }))));

    // 還錢方式：按「還錢」前先記在這裡；已經有紀錄時，選了馬上儲存。再選一次是清除
    let chosen = $state<PayMethod>();
    const method = $derived(shown?.record ? shown.record.method : chosen);
    function choose(m: PayMethod) {
        const next = m === method ? undefined : m;
        if (view.kind === "record") onChangeMethod(view.key, next ?? null);
        else chosen = next;
    }

    const pay = () => shown?.transfer && onRecordTransfer({ ...shown.transfer, currency: shown.currency, date: localDate(), ...(chosen ? { method: chosen } : {}) });
    const cancel = (t: Transfer) => void askDelete(`${memberName(doc.members, t.from)} → ${memberName(doc.members, t.to)}`, () => onDeleteTransfer(t.id!));

    let root: HTMLDivElement | undefined = $state();
    $effect(() => root?.focus({ preventScroll: true }));
</script>

{#snippet money(amount: number, strong = false)}
    <span class="num"><Money {amount} currency={shown?.currency ?? ""} {fit} {strong} /></span>
{/snippet}

{#snippet line(label: string, amount: number, strong = false)}
    <div class="line" class:strong><span>{label}</span>{@render money(amount, strong)}</div>
{/snippet}

{#snippet entries(label: string, list: { title: string; meta?: string; amount: number }[])}
    {#if list.length}
        <section>
            <h3>{label}</h3>
            {#each list as e, i (i)}
                <div class="line"><span class="entry"><span>{e.title}</span>{#if e.meta}<span class="day">{e.meta}</span>{/if}</span>{@render money(e.amount)}</div>
            {/each}
        </section>
    {/if}
{/snippet}

{#if shown}
    <div class="detail" class:phone bind:this={root} tabindex="-1">
        <p class="amount">{shown.amount}</p>

        {#if note}<p class="note">{note}</p>{/if}

        {#if payee && (saved || filling)}
            <section>
                <h3>{payee.name}的收款方式{saved?.sealed ? " · 加密儲存" : ""}</h3>
                {#if unreadable}
                    <p class="unreadable">無法讀取收款方式</p>
                {:else if filling}
                    <PaymentField {phone} id={payee.id} name={payee.name} value={payment} onsave={onSetPayment} />
                {:else}
                    <div class="payment">
                        {#each rows as r (r.key)}
                            {@const verb = copied[r.key] ? "已複製" : "複製"}
                            <span class="what">{r.label}</span>
                            <span class="text">{r.text}</span>
                            <Button variant="soft" size={phone ? "md" : "sm"} label={verb} ariaLabel={verb + r.label} onclick={() => void copy(r.key)} />
                        {/each}
                    </div>
                {/if}
            </section>
        {/if}

        {#if (shown.transfer || shown.record) && !readonly}
            <section>
                <h3 id="{uid}-method">還錢方式</h3>
                <div class="methods" role="group" aria-labelledby="{uid}-method">
                    {#each PayMethod.options as m (m)}<ChoiceChip label={PAY_METHOD_LABEL[m]} touch={phone} on={method === m} onclick={() => choose(m)} />{/each}
                </div>
            </section>
        {/if}

        {#if shown.account}
            {#if view.kind === "member"}
                {@render entries("分攤的帳目", byDay.filter((e) => e.spent).map((e) => ({ title: e.expense.title, meta: entryMeta(e.expense), amount: e.spent })))}
                {@render entries("付款的帳目", byDay.filter((e) => e.paid).map((e) => ({ title: e.expense.title, meta: entryMeta(e.expense), amount: e.paid })))}
                {#if cash.length}
                    <section>
                        <h3>還錢</h3>
                        {#each cash as { transfer: t, amount }, i (i)}
                            <div class="line">
                                <span class="entry"><span class="pair"><Person members={doc.members} id={t.from} /><span>→</span><Person members={doc.members} id={t.to} /></span>{#if t.date}<span class="day">{formatDate(t.date)}</span>{/if}</span>
                                {@render money(amount)}
                            </div>
                        {/each}
                    </section>
                {/if}
            {/if}
            <ReceiptFoot>
                {#each sums as l (l.label)}{@render line(l.label, l.amount, l.strong)}{/each}
                {#if shown.transfer && !readonly && !phone}<div class="acts"><Button label="還錢" onclick={pay} /></div>{/if}
            </ReceiptFoot>
        {/if}

        {#if shown.record?.id && !readonly}
            {@const record = shown.record}
            <div class="acts"><Button variant="soft" tone="warn" label="取消還錢" onclick={() => cancel(record)} /></div>
        {/if}
    </div>
{/if}
{#if phone}
    <FloatingActions sheet>
        <IconButton icon={ic.close} label="關閉" size="lg" onclick={onclose} />
        {#if shown?.transfer && !readonly}<Button variant="floating" size="lg" label="還錢" onclick={pay} />{/if}
    </FloatingActions>
{/if}

<style>
    .detail {
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
        color: var(--ink);
        font-size: var(--text-s);
        line-height: var(--line-s);
        outline: 0;
    }
    section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    h3,
    p {
        margin: 0;
    }
    h3 {
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .amount {
        font-size: var(--text-h2);
        line-height: var(--line-h2);
        font-weight: var(--bold);
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
    }
    .note {
        margin-top: calc(var(--space-4) * -1);
        color: var(--ink2);
    }
    .methods {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
    }
    .payment {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--space-2) var(--space-3);
        /* 兩列的高度。還在解密時先留著 */
        --row: var(--control-s);
        min-height: calc(var(--row) * 2 + var(--space-2));
        align-content: start;
    }
    .phone .payment {
        --row: var(--control-m);
    }
    .what {
        color: var(--ink2);
    }
    .text {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-variant-numeric: tabular-nums;
        user-select: text;
    }
    .unreadable {
        color: var(--warn);
    }
    .line {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-4);
    }
    .line > :first-child {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .num {
        flex: none;
    }
    .strong {
        font-weight: var(--bold);
    }
    .entry {
        display: flex;
        flex-direction: column;
    }
    .day {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .pair {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1) var(--space-2);
    }
    .acts {
        display: flex;
        justify-content: flex-end;
    }
</style>
