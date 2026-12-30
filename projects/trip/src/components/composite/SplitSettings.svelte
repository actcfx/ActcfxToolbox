<script lang="ts">
    import { tick } from "svelte";
    import { Button, ChoiceChip, IconButton, ListRow, Segmented, SelectField, TextField } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { searchCurrencies } from "../../lib/currency";
    import type { UpdateSettlementResult } from "../../lib/ops";
    import type { PaymentView } from "../../lib/payment";
    import type { TripDoc } from "../../lib/schema";
    import { formatTimestampDate } from "../../lib/time";
    import { askDelete } from "../../design/confirmDelete.svelte";
    import { moneyMark, rateLabel, rateName, rateText, usedCurrencies } from "../../design/splitView";
    import PaymentField from "./PaymentField.svelte";
    import Person from "./Person.svelte";

    // 分帳設定：結算幣別、結算方式、匯率和成員。放在對話框（電腦）或底部面板（手機）裡，修改後馬上生效，所以沒有儲存按鈕。
    //   missing：缺少匯率的幣別，欄位顯示成有錯；從分帳頁的提醒打開時，游標直接放在第一個。
    //   更換結算幣別時缺少新幣別的匯率（pending）：先不更換，在匯率裡多一列讓使用者填；填好或更新匯率取得後才更換。改選其他幣別或關閉就取消。
    //   成員是一排頭像標籤：點一個就在下面修改名稱、收款方式或刪除，點「＋」新增。
    //   唯讀時只列出目前的設定。
    let {
        phone = false,
        doc,
        readonly = false,
        missing = [],
        focusRate = false,
        payments = {},
        onAddMember,
        onRemoveMember,
        onRenameMember,
        onSetPayment,
        onUpdateSettlement,
        onUpdateRate,
        onRefreshRates,
    }: {
        phone?: boolean;
        doc: TripDoc;
        readonly?: boolean;
        missing?: string[];
        focusRate?: boolean;
        /** 成員 id → 收款方式 */
        payments?: Record<string, PaymentView>;
        onAddMember: (name: string) => void;
        onRemoveMember: (id: string) => void;
        onRenameMember: (id: string, name: string) => void;
        onSetPayment: (id: string, text: string) => void;
        onUpdateSettlement: (patch: { currency?: string; byCurrency?: boolean }) => UpdateSettlementResult | undefined;
        onUpdateRate: (currency: string, rate: number | null) => void;
        onRefreshRates: (extra?: string[]) => Promise<{ ok: boolean; updated?: string; error?: string }>;
    } = $props();

    const base = $derived(doc.settlement.currency || "TWD");
    const byCurrency = $derived(doc.settlement.byCurrency);
    const codes = $derived(usedCurrencies(doc));
    const updated = $derived(formatTimestampDate(doc.trip.ratesUpdated));
    const size = $derived(phone ? "md" : "sm");

    const foreign = $derived.by(() => {
        const set = new Set([doc.trip.currency, ...doc.expenses.map((e) => e.currency), ...doc.settlement.paid.map((t) => t.currency), ...Object.keys(doc.trip.rates)]);
        set.delete(base);
        return [...set].filter((c) => /^[A-Z]{3}$/.test(c)).sort();
    });

    // 等待匯率的新結算幣別
    let picked = $state("");
    const pending = $derived(picked && picked !== base && !(doc.trip.rates[picked] > 0) ? picked : "");
    // 各幣別分開時不用匯率，只列出等待中的那一個
    const rows = $derived([...new Set([...(byCurrency ? [] : foreign), ...(pending ? [pending] : [])])].sort());

    $effect(() => () => void (picked = ""));

    function setBase(code: string) {
        picked = "";
        if (code === base) return;
        const res = onUpdateSettlement({ currency: code });
        if (!res || res.ok) return;
        picked = code;
        void tick().then(() => rateList?.querySelector<HTMLElement>(`[aria-label="${rateName(code, base)}"]`)?.focus());
    }

    // 欄位裡的文字；其他地方改了匯率時（更新匯率、同行的人修改）跟著換
    let rates = $state<Record<string, string>>({});
    $effect(() => {
        rates = Object.fromEntries(foreign.map((c) => [c, rateText(doc.trip.rates[c])]));
    });

    // 欄位顯示的是四捨五入後的數字：沒有修改時不寫回去
    //   更換完成後，新幣別的欄位會消失並再通知一次，所以略過結算幣別自己
    function commitRate(code: string, raw: string) {
        if (code === base) return;
        const text = raw.trim();
        if (text === rateText(doc.trip.rates[code])) return;
        const n = Number(text);
        const waiting = code === pending ? code : "";
        if (!text) onUpdateRate(code, null);
        else if (Number.isFinite(n) && n > 0) {
            onUpdateRate(code, n);
            if (waiting) setBase(waiting);
        }
    }

    let busy = $state(false);
    let rateError = $state("");
    async function refresh() {
        if (busy) return;
        busy = true;
        rateError = "";
        try {
            const waiting = pending;
            const res = await onRefreshRates(waiting ? [waiting] : []);
            if (!res.ok) rateError = res.error ?? "無法取得最新匯率";
            else if (waiting && waiting === picked && doc.trip.rates[waiting] > 0) setBase(waiting);
        } finally {
            busy = false;
        }
    }

    // 打開編輯列的成員；"new" 是新增
    let opened = $state("");
    let name = $state("");
    // 不能刪除的成員：原因顯示在編輯列下面
    let refused = $state(false);
    const member = $derived(doc.members.find((m) => m.id === opened));
    let row: HTMLDivElement | undefined = $state();

    function used(id: string): boolean {
        return (
            doc.expenses.some((e) => id in (e.paidBy ?? {}) || ("members" in e.split ? e.split.members.includes(id) : id in e.split.amounts)) ||
            doc.settlement.paid.some((t) => t.from === id || t.to === id)
        );
    }
    function pick(id: string) {
        opened = opened === id ? "" : id;
        name = doc.members.find((m) => m.id === opened)?.name ?? "";
        refused = false;
        if (opened) void tick().then(() => row?.querySelector("input")?.focus());
    }
    // 離開欄位時就改名，和這裡的其他設定一樣馬上生效；清空時不改
    function rename(next: string) {
        if (member && next.trim()) onRenameMember(member.id, next.trim());
    }
    function finish() {
        if (!name.trim()) return;
        if (member) rename(name);
        else onAddMember(name.trim());
        opened = "";
    }
    function remove() {
        if (!member) return;
        const { id } = member;
        refused = used(id);
        if (refused) return;
        void askDelete(member.name, () => {
            opened = "";
            onRemoveMember(id);
        });
    }
    // 正在改名的成員被同行的人刪除：收起編輯列
    $effect(() => {
        if (opened && opened !== "new" && !member) opened = "";
    });

    let rateList: HTMLDivElement | undefined = $state();
    $effect(() => {
        if (focusRate) rateList?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus({ preventScroll: phone });
    });
</script>

<div class="settings" class:phone>
    {#if readonly}
        <div class="rows plain">
            <ListRow title="結算幣別" value={base} />
            <ListRow title="結算方式" value={byCurrency ? "各幣別分開" : "合併換算"} />
        </div>
    {:else}
        <section>
            <div class="cell">
                <span class="lbl">結算幣別</span>
                <SelectField {phone} label="結算幣別" search={(text) => searchCurrencies(text, codes)} bind:value={() => base, setBase} />
            </div>
            <div class="cell">
                <span class="lbl">結算方式</span>
                <Segmented
                    {size}
                    options={[
                        { label: "合併換算", on: !byCurrency, pick: () => onUpdateSettlement({ byCurrency: false }) },
                        { label: "各幣別分開", on: byCurrency, pick: () => onUpdateSettlement({ byCurrency: true }) },
                    ]}
                />
            </div>
        </section>
    {/if}

    {#if rows.length}
        <section>
            <div class="sechead">
                <h3>匯率{updated ? ` ${updated}` : ""}</h3>
                {#if !readonly}<Button variant="soft" {size} label={busy ? "更新中…" : "更新匯率"} disabled={busy} onclick={() => void refresh()} />{/if}
            </div>
            {#if rateError}<p class="err" role="alert">{rateError}</p>{/if}
            {#if readonly}
                <div class="rows plain">
                    {#each foreign as code (code)}<ListRow title={rateLabel(code, base, doc.trip.rates[code] ?? "未設定")} />{/each}
                </div>
            {:else}
                <div class="rates" bind:this={rateList}>
                    {#each rows as code (code)}
                        <span class="code">{moneyMark(code)}1 <span>=</span></span>
                        <TextField
                            {phone}
                            type="number"
                            inputmode="decimal"
                            step={0.0001}
                            min={0}
                            align="right"
                            label={rateName(code, base)}
                            prefix={moneyMark(base).trim()}
                            placeholder="未設定"
                            clearable
                            invalid={missing.includes(code) || code === pending}
                            bind:value={() => rates[code] ?? "", (v) => (rates[code] = v)}
                            onchange={(v) => commitRate(code, v)}
                        />
                        {#if code === pending}<p class="err wide" role="alert">更換前要先填 {code} 的匯率</p>{/if}
                    {/each}
                </div>
            {/if}
        </section>
    {/if}

    <section>
        <h3>成員</h3>
        <div class="members" role="group" aria-label="成員">
            {#each doc.members as m (m.id)}
                {#snippet face()}<Person members={doc.members} id={m.id} face />{/snippet}
                {#if readonly}
                    <span class="who"><Person members={doc.members} id={m.id} /></span>
                {:else}
                    <ChoiceChip label={m.name} touch={phone} on={opened === m.id} lead={face} onclick={() => pick(m.id)} />
                {/if}
            {/each}
            {#if !readonly}<IconButton icon={ic.plus} label="新增成員" size="sm" filled onclick={() => pick("new")} />{/if}
        </div>
        {#if opened && !readonly}
            <div class="edit" class:member bind:this={row}>
                <TextField
                    {phone}
                    label={member ? "成員名稱" : "新成員名稱"}
                    placeholder="名稱"
                    bind:value={name}
                    onchange={rename}
                    onkeydown={(e) => e.key === "Enter" && !e.isComposing && finish()}
                />
                {#if member}
                    {@const { id, name: who } = member}
                    {@const { text, state } = payments[id] ?? { text: "" }}
                    {#key id}
                        {#if state === "locked"}
                            <p class="err">無法讀取收款方式</p>
                        {:else}
                            <PaymentField {phone} {id} name={who} value={text} unreadable={state === "failed"} onsave={onSetPayment} />
                        {/if}
                    {/key}
                {/if}
                <div class="acts">
                    {#if member}<Button variant="soft" tone="warn" size={phone ? "lg" : "md"} label="刪除" onclick={remove} />{/if}
                    <Button variant="soft" size={phone ? "lg" : "md"} label={member ? "完成" : "新增"} disabled={!name.trim()} onclick={finish} />
                </div>
            </div>
            {#if refused}<p class="err" role="alert">已有帳目或還錢紀錄，無法刪除</p>{/if}
        {/if}
    </section>
</div>

<style>
    .settings {
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
        color: var(--ink);
        font-size: var(--text-s);
        line-height: var(--line-s);
        --row-bg: var(--fill);
    }
    /* 底部面板是白色的，列用灰底才看得出來 */
    .phone {
        --row-bg: var(--sub);
    }
    section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .rows {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
    }
    /* 不能點，所以沒有底色，文字和其他內容對齊 */
    .plain {
        --row-bg: transparent;
        margin-inline: calc(var(--space-4) * -1);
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
    .sechead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    h3,
    p {
        margin: 0;
    }
    h3 {
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .rates {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: var(--space-2) var(--space-3);
    }
    .wide {
        grid-column: 1 / -1;
    }
    /* 幣別的長度不同時，等號也對齊 */
    .code {
        display: flex;
        justify-content: space-between;
        gap: var(--space-1);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    .members {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
    }
    /* 一個很長的名稱不佔滿整列 */
    .members :global(.chip),
    .who {
        max-width: 12em;
    }
    .who {
        display: inline-flex;
        min-width: 0;
        height: var(--control-s);
        padding-right: var(--space-2);
    }
    .edit,
    .acts {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    /* 修改成員：名稱、收款方式、按鈕各一行 */
    .edit.member {
        flex-direction: column;
        align-items: stretch;
    }
    .member .acts {
        justify-content: flex-end;
    }
    .err {
        color: var(--warn);
    }
</style>
