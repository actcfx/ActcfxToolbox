<script lang="ts">
    import { Button, IconButton, ListRow } from "@toolbox/shared/ui";
    import { tick, type Snippet } from "svelte";
    import { loadRatio, ModalDialog, Splitter } from "@toolbox/shared/ui/desktop";
    import { BottomSheet, SwipeRow } from "@toolbox/shared/ui/phone";
    import { ic } from "@toolbox/shared/icons";
    import { scrollHide } from "@toolbox/shared/ui/scrollbar";
    import type { UpdateSettlementResult } from "../../lib/ops";
    import type { PaymentView } from "../../lib/payment";
    import type { Expense, PayMethod, Transfer, TripDoc } from "../../lib/schema";
    import { expenseTotal, formatMoney, memberName, PAY_METHOD_LABEL, settle, SPLIT_LABEL } from "../../lib/split";
    import { formatDate } from "../../lib/time";
    import { clockText } from "../../design/clock.svelte";
    import { askDelete, confirmDelete } from "../../design/confirmDelete.svelte";
    import { registerEditing } from "../../design/leaveEdit";
    import { categoryCosts, debtTotals, expenseMeta, expenseWarnings, groupExpenses, joinMeta, memberCosts, missingRates, moneyFit, netLines, openDebts, recordKey, totals } from "../../design/splitView";
    import "../../design/columns.css";
    import CategoryRings from "./CategoryRings.svelte";
    import CostFlow from "./CostFlow.svelte";
    import DebtCard from "./DebtCard.svelte";
    import ExpenseEditor from "./ExpenseEditor.svelte";
    import FloatingActions from "./FloatingActions.svelte";
    import Money from "./Money.svelte";
    import Payers from "./Payers.svelte";
    import Person from "./Person.svelte";
    import SplitDetail, { type SplitView } from "./SplitDetail.svelte";
    import SplitSettings from "./SplitSettings.svelte";

    // 分帳頁：結算和花費明細。
    //   電腦：左邊窄欄是花費明細，右邊寬欄是結算，各自捲動，拖動中間的邊界可以調整寬度；「新增帳目」固定在明細的標題列。容器比較窄時（元件總覽）上下排。
    //     結算的最上面是總花費和分帳設定，下面的左半是報表（每個人的花費、分類），右半是欠錢還錢和還錢紀錄；寬度不夠，或右半沒有內容時排成一欄。
    //   手機（phone = true）：一欄，結算在前面（自己的淨額、分帳設定、欠錢還錢、每個人的花費、還錢紀錄），沒有報表；「新增帳目」浮在分頁列上面。
    //   點欠錢還錢、還錢紀錄和每個人的花費看詳細（SplitDetail），「還錢」只在詳細裡。詳細、新增和編輯帳目、分帳設定用對話框（電腦）或底部面板（手機）。panelOpen 告訴外層面板是不是開著；
    //   popups = false 時不打開面板（元件總覽）。
    let {
        phone = false,
        doc,
        readonly,
        me,
        payments = {},
        popups = true,
        panelOpen = $bindable(false),
        onAddMember,
        onRemoveMember,
        onRenameMember,
        onSetPayment,
        onSaveExpense,
        onDeleteExpense,
        onUpdateSettlement,
        onRecordTransfer,
        onDeleteTransfer,
        onChangeMethod,
        onUpdateRate,
        onRefreshRates,
    }: {
        phone?: boolean;
        doc: TripDoc;
        readonly: boolean;
        me?: string;
        /** 成員 id → 收款方式 */
        payments?: Record<string, PaymentView>;
        popups?: boolean;
        panelOpen?: boolean;
        onAddMember: (name: string) => void;
        onRemoveMember: (id: string) => void;
        onRenameMember: (id: string, name: string) => void;
        onSetPayment: (id: string, text: string) => void;
        onSaveExpense: (exp: Omit<Expense, "id"> & { id?: string }) => void;
        onDeleteExpense: (id: string) => void;
        onUpdateSettlement: (patch: { currency?: string; byCurrency?: boolean }) => UpdateSettlementResult | undefined;
        onRecordTransfer: (t: Omit<Transfer, "id">) => void;
        onDeleteTransfer: (id: string) => void;
        /** key 是還錢紀錄的編號（recordKey）；null 是清除 */
        onChangeMethod: (key: string, method: PayMethod | null) => void;
        onUpdateRate: (currency: string, rate: number | null) => void;
        onRefreshRates: (extra?: string[]) => Promise<{ ok: boolean; updated?: string; error?: string }>;
    } = $props();

    const report = $derived(settle(doc));
    const base = $derived(doc.settlement.currency || "TWD");
    const byCurrency = $derived(doc.settlement.byCurrency);
    const mine = $derived(doc.members.find((m) => m.id === me)?.id);
    const nets = $derived(mine ? netLines(report, mine) : []);
    const spent = $derived(totals(doc, report));
    const groups = $derived(groupExpenses(doc));
    const missing = $derived(missingRates(doc, report));
    const warnings = $derived(expenseWarnings(doc, report));
    const owed = $derived(debtTotals(report));
    // 還沒有帳目和還錢時，每個人都是 0，不列出
    const settling = $derived(doc.expenses.length || doc.settlement.paid.length ? report.groups : []);
    // 電腦的報表。沒有花費的幣別不列出分類
    const categories = $derived(phone ? [] : settling.map((g) => ({ currency: g.currency, costs: categoryCosts(doc, g.currency) })).filter((c) => c.costs.length));

    // 電腦：花費明細 ÷ 整頁的比例（記在這台裝置）。最小寬度要放得下金額和刪除按鈕，右邊要放得下欠錢還錢的一列；預設寬度限制在 320 到 400px
    //   左邊圓角面板內延伸的帳目表單（.beside）與景點池共用 key="beside" 寬度比例（total 都用整頁寬度 boxW / mainW）
    const LIST_MIN = 320, LIST_MAX = 640, SETTLE_DEFAULT_MIN = 400, BESIDE_MIN = 300, BESIDE_MAX = 560, BESIDE_SETTLE_MIN = 320, SPLIT = 12;
    let boxW = $state(0);
    const between = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
    const listStart = $derived(boxW ? between(boxW * 0.28, LIST_MIN, 400) / boxW : 0.28);
    let listR = $state(loadRatio("money", 0));
    let besideR = $state(loadRatio("beside", 0.27));

    // 目前打開的面板。expense 沒有 id 時是新增
    let panel = $state<null | { kind: "expense"; id?: string } | { kind: "settings"; focusRate: boolean } | { kind: "detail"; view: SplitView }>(null);
    // 每次打開都是新的內容：關閉的動畫還沒結束就再打開時，不留著上一次的輸入
    let turn = $state(0);
    let opener: Element | null = null;
    let dirty = $state(false);
    let asking = $state(false);
    let editorRef = $state<ExpenseEditor | undefined>();
    const editing = $derived(panel?.kind === "expense" && panel.id ? doc.expenses.find((e) => panel?.kind === "expense" && e.id === panel.id) : undefined);
    const detail = $derived(panel?.kind === "detail" ? panel.view : undefined);
    const besidePanel = $derived(!phone && panel?.kind === "expense");
    const activeExpense = $derived(!phone && panel?.kind === "expense" && panel.id ? panel.id : "");
    const listMax = $derived(Math.min(LIST_MAX, boxW - SPLIT - (besidePanel ? BESIDE_SETTLE_MIN + BESIDE_MIN : SETTLE_DEFAULT_MIN)));
    const listW = $derived(between((listR || listStart) * boxW, LIST_MIN, listMax));
    const besideMax = $derived(Math.min(BESIDE_MAX, Math.max(BESIDE_MIN, boxW - SPLIT - BESIDE_SETTLE_MIN - listW)));
    const besideW = $derived(between(besideR * boxW, BESIDE_MIN, besideMax));
    const title = $derived(
        panel?.kind === "settings" ? "分帳設定" : !detail ? (editing ? "編輯帳目" : "新增帳目") : detail.kind === "member" ? memberName(doc.members, detail.member) : transferName(detail),
    );

    /** 電腦版離開帳目表單時自動儲存合法修改；有錯則留在表單並標示欄位 */
    function leaveEditor(): boolean {
        if (phone || panel?.kind !== "expense" || !editorRef) return true;
        const res = editorRef.tryLeave();
        if (!res.ok) return false;
        if (res.expense) onSaveExpense(res.expense);
        return true;
    }

    export function tryLeave(): boolean {
        return leaveEditor();
    }

    $effect(() => {
        panelOpen = !!panel && !besidePanel;
    });
    $effect(() => {
        if (phone || panel?.kind !== "expense") return;
        return registerEditing({
            leave: leaveEditor,
            blocked: () => !!(editorRef?.isDirty() && !editorRef?.isValid()),
            active: () => panel?.kind === "expense",
        });
    });
    // 編輯到一半，帳目被同行的人刪掉或旅程變成唯讀：關閉表單
    $effect(() => {
        if (panel?.kind === "expense" && (readonly || (panel.id && !editing))) panel = null;
    });

    function open(next: NonNullable<typeof panel>) {
        if (!popups) return;
        // 電腦版從正在編輯的帳目切換到其他項目或分帳設定時，先自動儲存或阻擋無效修改
        if (!phone && panel?.kind === "expense" && !leaveEditor()) return;
        dirty = false;
        asking = false;
        opener = document.activeElement;
        turn++;
        panel = next;
    }
    // 關閉後，游標回到打開面板的卡片或按鈕
    function close() {
        if (!panel) return;
        panel = null;
        const back = opener;
        void tick().then(() => !panel && back instanceof HTMLElement && back.isConnected && back.focus({ preventScroll: true }));
    }
    // 手機點暗處、按 Esc、往下拉時有修改先問；電腦版離開帳目表單時沿用自動儲存
    function dismiss() {
        if (panel?.kind === "expense") {
            if (phone && dirty) {
                asking = true;
                return;
            }
            if (!phone && !leaveEditor()) return;
        }
        close();
    }
    const editExpense = (id?: string) => {
        if (!phone && id && panel?.kind === "expense" && panel.id === id) {
            dismiss();
            return;
        }
        open({ kind: "expense", id });
    };
    const openDetail = (view: SplitView) => open({ kind: "detail", view });
    const openSettings = (focusRate = false) => open({ kind: "settings", focusRate });

    const transferName = (t: { from: string; to: string }) => `${memberName(doc.members, t.from)} → ${memberName(doc.members, t.to)}`;

    // 各付各的已經寫在標籤上，不列出付款人
    const payers = (e: Expense): string[] => (e.split.mode === "aa" ? [] : Object.keys(e.paidBy ?? {}));
    const unpaidBy = (e: Expense) => (e.split.mode === "aa" ? "" : "未填付款人");
    // 同一區的金額上下對齊
    const listFit = $derived(moneyFit(doc.expenses.map((e) => ({ amount: expenseTotal(e), currency: e.currency }))));
    const debtFit = $derived(moneyFit([...settling.flatMap((g) => g.transfers.map((t) => ({ amount: t.amount, currency: g.currency }))), ...doc.settlement.paid]));
    const costFit = $derived(moneyFit(settling.flatMap((g) => memberCosts(g).flatMap((c) => [c.share, c.unpaid].map((amount) => ({ amount, currency: g.currency }))))));
    const expenseRow = (e: Expense) => ({
        variant: "entry" as const,
        title: e.title,
        // 只標出和預設（大家平分）不同的分攤方式
        tags: e.split.mode === "all" ? [] : [{ label: SPLIT_LABEL[e.split.mode], bg: "var(--tag-other)" }],
        strong: true,
        onclick: readonly ? undefined : () => editExpense(e.id),
    });
</script>

{#snippet adjust()}<div class="set"><IconButton icon={ic.adjust} label="分帳設定" size={phone ? "lg" : "sm"} filled onclick={() => openSettings()} /></div>{/snippet}

<!-- 第一個金額的右邊是「分帳設定」 -->
{#snippet amount(text: string, many: boolean, first: boolean)}
    <div class="amount">
        <span class="big" class:many>{text}</span>
        {#if first}{@render adjust()}{/if}
    </div>
{/snippet}

{#snippet hero()}
    <div class="hero">
        {#if !mine || !settling.length}
            <span class="what">總花費</span>
            {#each spent.length ? spent : [formatMoney(0, base)] as s, i (s)}{@render amount(s, spent.length > 1, i === 0)}{/each}
        {:else}
            {#each nets as n, i (n.label)}
                <span class="what">你{n.label}</span>
                {#each n.money as m, j (m)}{@render amount(m, byCurrency, i === 0 && j === 0)}{/each}
            {:else}
                {@render amount("已結清", false, true)}
            {/each}
            {#if spent.length}<span class="what total">總花費 {spent.join(" · ")}</span>{/if}
        {/if}
    </div>
{/snippet}

<!-- 電腦：總花費橫跨整個上面。各幣別分開時，金額並排 -->
{#snippet total()}
    <div class="hero top">
        <span class="what">總花費</span>
        <div class="amount">
            <div class="sums">{#each spent.length ? spent : [formatMoney(0, base)] as s, i (s + i)}<span class="big" class:many={spent.length > 1}>{s}</span>{/each}</div>
            {@render adjust()}
        </div>
    </div>
{/snippet}

{#snippet alerts()}
    {#if missing.length || warnings.length}
        <div class="rows" class:plain={readonly}>
            {#each missing as m (m.currency)}
                <ListRow tone="warn" icon={ic.warn} title="缺少 {m.currency} 匯率" sub="{m.count} 筆沒有算進結算" chevron={!readonly} onclick={readonly ? undefined : () => openSettings(true)} />
            {/each}
            {#each warnings as w, i (i)}
                <ListRow tone="warn" icon={ic.warn} title={w.title} sub={w.message} chevron={!readonly} onclick={readonly ? undefined : () => editExpense(w.expense)} />
            {/each}
        </div>
    {/if}
{/snippet}

<!-- 頭像 美 → 頭像 華 -->
{#snippet pair(t: { from: string; to: string })}
    <span class="pair"><Person members={doc.members} id={t.from} /><span class="t">{" → "}</span><Person members={doc.members} id={t.to} /></span>
{/snippet}

<!-- 結算的卡片。手機左右滑沒有動作，整張卡片跟著手指動一點，和其他卡片一樣 -->
{#snippet card(key: string, row: Snippet)}
    {#if phone}<SwipeRow {key} enabled={false} radius="var(--radius-m)">{@render row()}</SwipeRow>{:else}{@render row()}{/if}
{/snippet}

<!-- 電腦的報表。各幣別分開時，每個幣別一組 -->
{#snippet reports()}
    <section>
        <h3>每個人的花費</h3>
        {#each settling as g (g.currency)}
            {@render currency(g.currency)}
            <CostFlow members={doc.members} group={g} small={settling.length > 1} onopen={(member) => openDetail({ kind: "member", currency: g.currency, member })} />
        {/each}
    </section>
    {#if categories.length}
        <section>
            <h3>分類</h3>
            {#each categories as c (c.currency)}
                {@render currency(c.currency)}
                <CategoryRings costs={c.costs} currency={c.currency} />
            {/each}
        </section>
    {/if}
{/snippet}

{#snippet currency(code: string)}{#if byCurrency}<h4>{code}</h4>{/if}{/snippet}

<!-- 手機。花費是自己分攤的部分；欠是現在還要給別人的錢 -->
{#snippet costs()}
    <section>
        <h3>每個人的花費</h3>
        {#each settling as g (g.currency)}
            {@render currency(g.currency)}
            <div class="sidelist costs">
                {#each memberCosts(g) as c (c.member)}
                    {#snippet row()}
                        <ListRow
                            variant="entry"
                            title={memberName(doc.members, c.member)}
                            strong
                            onclick={() => openDetail({ kind: "member", currency: g.currency, member: c.member })}
                        >
                            {#snippet lead()}<Person members={doc.members} id={c.member} face />{/snippet}
                            {#snippet sub()}花費 <Money amount={c.share} currency={g.currency} fit={costFit} bare />{/snippet}
                            {#snippet value()}<span class:none={!c.unpaid}>欠 <Money amount={c.unpaid} currency={g.currency} fit={costFit} bare /></span>{/snippet}
                        </ListRow>
                    {/snippet}
                    {@render card(`cost:${g.currency}:${c.member}`, row)}
                {/each}
            </div>
        {/each}
    </section>
{/snippet}

{#snippet debts()}
    <section>
        <!-- 右邊是全部還沒還的錢 -->
        <div class="sumhead"><h3>欠錢還錢</h3><span class="owed">{#each owed as m (m.currency)}<Money amount={m.amount} currency={m.currency} />{/each}</span></div>
        <div class="sidelist">
            {#each settling as g (g.currency)}
                {#each openDebts(doc, g) as t (t.from + ":" + t.to)}
                    {#snippet row()}
                        <DebtCard members={doc.members} debt={t} fit={debtFit} onclick={() => openDetail({ kind: "transfer", currency: g.currency, from: t.from, to: t.to })} />
                    {/snippet}
                    {@render card(`transfer:${g.currency}:${t.from}:${t.to}`, row)}
                {/each}
            {/each}
        </div>
    </section>
{/snippet}

{#snippet paid()}
    <section>
        <h3>還錢紀錄</h3>
        <div class="sidelist">
            {#each doc.settlement.paid as t, i (recordKey(t, i))}
                {#snippet row()}
                    <ListRow variant="entry" title={transferName(t)} sub={joinMeta([t.date && formatDate(t.date), t.method && PAY_METHOD_LABEL[t.method]])} strong chevron onclick={() => openDetail({ kind: "record", key: recordKey(t, i), from: t.from, to: t.to })}>
                        {#snippet name()}{@render pair(t)}{/snippet}
                        {#snippet value()}<Money amount={t.amount} currency={t.currency} fit={debtFit} />{/snippet}
                    </ListRow>
                {/snippet}
                {@render card("record:" + recordKey(t, i), row)}
            {/each}
        </div>
    </section>
{/snippet}

{#snippet settlement()}
    {#if phone}
        {@render hero()}
        {@render alerts()}
        {#if owed.length}{@render debts()}{/if}
        {#if settling.length}{@render costs()}{/if}
        {#if doc.settlement.paid.length}{@render paid()}{/if}
    {:else}
        {@render total()}
        {@render alerts()}
        {#if settling.length}
            <div class="cols">
                <div class="col">{@render reports()}</div>
                {#if owed.length || doc.settlement.paid.length}
                    <div class="col">
                        {#if owed.length}{@render debts()}{/if}
                        {#if doc.settlement.paid.length}{@render paid()}{/if}
                    </div>
                {/if}
            </div>
        {/if}
    {/if}
{/snippet}

{#snippet heading()}
    <div class={phone ? "listhead" : "sidehead stay"}>
        <h2>花費明細 <span class="count">{doc.expenses.length}</span></h2>
        {#if !readonly && !phone}<Button size="sm" label="＋ 新增帳目" onclick={() => editExpense()} />{/if}
    </div>
{/snippet}

{#snippet expense(e: Expense, actions?: Snippet)}
    {@const meta = expenseMeta(e, clockText)}
    <ListRow {...expenseRow(e)} {actions}>
        {#snippet sub()}{#if payers(e).length}<Payers members={doc.members} ids={payers(e)} lead={meta} note={e.category} />{:else}{joinMeta([meta, unpaidBy(e), e.category])}{/if}{/snippet}
        {#snippet value()}<Money amount={expenseTotal(e)} currency={e.currency} fit={listFit} />{/snippet}
    </ListRow>
{/snippet}

{#snippet expenses()}
    {#each groups as g (g.day)}
        <section class="day">
            <h3>{#if g.n}<span class="dx">{g.n}</span>{/if}{g.label}</h3>
            <div class="sidelist">
                {#each g.expenses as e (e.id)}
                    {#if phone}
                        <SwipeRow key={"expense:" + e.id} enabled={!readonly} what={e.title} radius="var(--radius-m)" cover="var(--card)" onedit={() => editExpense(e.id)} ondelete={() => onDeleteExpense(e.id)} confirmDelete={() => confirmDelete(e.title)}>
                            {@render expense(e)}
                        </SwipeRow>
                    {:else}
                        {#snippet actions()}
                            {#if !readonly}<IconButton icon={ic.trash} label="刪除 {e.title}" onclick={() => void askDelete(e.title, () => onDeleteExpense(e.id))} />{/if}
                        {/snippet}
                        <div class="expitem" class:dim={!!activeExpense && activeExpense !== e.id}>
                            {@render expense(e, actions)}
                        </div>
                    {/if}
                {/each}
            </div>
        </section>
    {:else}
        <p class="empty">還沒有帳目</p>
    {/each}
{/snippet}

<!-- 詳細的標題：有頭像 -->
{#snippet detailTitle()}
    {#if detail?.kind === "member"}<Person members={doc.members} id={detail.member} />{:else if detail}{@render pair(detail)}{/if}
{/snippet}

{#snippet content()}
    {#key turn}
        {#if panel?.kind === "settings"}
            <SplitSettings
                {phone}
                {doc}
                {readonly}
                missing={missing.map((m) => m.currency)}
                focusRate={panel.focusRate}
                {onAddMember}
                {onRemoveMember}
                {onRenameMember}
                {payments}
                {onSetPayment}
                {onUpdateSettlement}
                {onUpdateRate}
                {onRefreshRates}
            />
        {:else if detail}
            <SplitDetail {phone} {doc} {readonly} view={detail} {payments} {onSetPayment} {onRecordTransfer} {onDeleteTransfer} {onChangeMethod} onclose={close} />
        {:else if panel}
            <ExpenseEditor
                bind:this={editorRef}
                {phone}
                {doc}
                expense={editing}
                payer={mine}
                bind:asking
                bind:dirty
                onsave={(e) => {
                    onSaveExpense(e);
                    close();
                }}
                oncancel={close}
                ondelete={editing
                    ? () => {
                          onDeleteExpense(editing.id);
                          close();
                      }
                    : undefined}
            />
        {/if}
    {/key}
{/snippet}

<!-- 電腦的對話框自己處理 Escape（ModalDialog）；手機底部面板（含設定）與電腦 .beside 帳目表單需要自己處理 Escape -->
<svelte:window
    onkeydown={(e) => {
        if ((!phone && !besidePanel) || !panel || e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        dismiss();
    }}
/>

{#if phone}
    <div class="splitwrap phone">
        <div class="settle">{@render settlement()}</div>
        <div class="list">
            {@render heading()}
            {@render expenses()}
        </div>
        {#if !readonly}<FloatingActions><Button variant="floating" size="lg" label="＋ 新增帳目" onclick={() => editExpense()} /></FloatingActions>{/if}
        {#if panel}
            <BottomSheet label={title} onclose={dismiss}>
                <div data-modal="true">
                    {#if detail}<h2 class="sheettitle">{@render detailTitle()}</h2>{:else if panel.kind === "settings"}<h2 class="sheettitle">{title}</h2>{/if}
                    {@render content()}
                </div>
            </BottomSheet>
        {/if}
    </div>
{:else}
    <!-- 兩個區塊的底色固定不動，換分頁時只有 .slide 滑進來（Desktop.svelte） -->
    <div class="box" bind:clientWidth={boxW}>
        <div class="splitwrap" style:--list-w={boxW ? `${besidePanel ? listW + besideW : listW}px` : undefined}>
            <section class="panel" class:has-beside={besidePanel} aria-label="花費明細" style:--list-col-w={boxW ? `${listW}px` : undefined}>
                <div class="slide sidecol inset-scroll" use:scrollHide>
                    {@render heading()}
                    <div class="days">{@render expenses()}</div>
                </div>
                {#if besidePanel}
                    <div class="beside-split">
                        <Splitter bind:ratio={() => listR || listStart, (v) => (listR = v)} total={boxW} min={LIST_MIN} max={listMax} initial={listStart} key="money" label="調整花費明細的寬度" inset={0} />
                    </div>
                    <div class="beside" data-beside="expense" role="region" aria-label={title}>
                        <div class="beside-head">
                            <h2>{title}</h2>
                            <IconButton icon={ic.close} label="關閉" size="sm" filled onclick={dismiss} />
                        </div>
                        <div class="beside-body inset-scroll" use:scrollHide>
                            {@render content()}
                        </div>
                    </div>
                {/if}
            </section>
            {#if besidePanel}
                <Splitter bind:ratio={besideR} total={boxW} min={BESIDE_MIN} max={besideMax} initial={0.27} dir={1} key="beside" label="調整詳細內容的寬度" />
            {:else}
                <Splitter bind:ratio={() => listR || listStart, (v) => (listR = v)} total={boxW} min={LIST_MIN} max={listMax} initial={listStart} key="money" label="調整花費明細的寬度" />
            {/if}
            <section class="panel wide" aria-label="結算">
                <div class="settle slide maincol inset-scroll" use:scrollHide>{@render settlement()}</div>
            </section>
        </div>
        {#if panel && !besidePanel}
            <ModalDialog {title} heading={detail ? detailTitle : undefined} onclose={dismiss}>{@render content()}</ModalDialog>
        {/if}
    </div>
{/if}

<style>
    .box {
        container-type: inline-size;
        height: 100%;
        min-width: 0;
        --row-bg: var(--fill);
    }
    .splitwrap {
        display: grid;
        /* 中間是拖動邊界的 Splitter（寬 12px，剛好是間距） */
        grid-template-columns: var(--list-w, clamp(320px, 28%, 400px)) auto minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
        height: 100%;
        color: var(--ink);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .splitwrap.phone {
        display: flex;
        flex-direction: column;
        flex: 1;
        gap: var(--space-8);
        height: auto;
        --row-bg: var(--card);
    }
    .panel {
        display: flex;
        flex-direction: column;
        min-height: 0;
        border-radius: var(--radius-m);
        background: var(--panel);
        overflow: hidden;
    }
    .panel.has-beside {
        display: grid;
        grid-template-columns: var(--list-col-w) 0px minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
    }
    /* 結算排成一欄或兩欄，看這個區塊實際的寬度 */
    .wide {
        container: settle / inline-size;
    }
    .settle {
        min-width: 0;
    }
    .settle,
    .list {
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
    }
    .phone > .list {
        margin-bottom: calc(var(--space-4) * -1);
    }
    .phone > .settle {
        gap: var(--space-3);
    }
    .panel > .settle {
        flex: 1;
        min-height: 0;
    }
    .days {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
    }
    .expitem {
        transition: opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .expitem.dim {
        opacity: 0.45;
    }
    @media (hover: hover) {
        .expitem.dim:hover {
            opacity: 1;
        }
    }

    /* 電腦：報表和欠錢還錢。排成一欄時報表在前面 */
    .cols {
        flex: 1 0 auto;
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
    }
    .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        min-width: 0;
    }

    /* 手機：自己的淨額，整頁最大的字 */
    .hero {
        display: flex;
        flex-direction: column;
        font-variant-numeric: tabular-nums;
    }
    .what {
        color: var(--ink2);
    }
    .big {
        font-size: var(--text-h1);
        line-height: var(--line-h1);
        font-weight: var(--bold);
        overflow-wrap: anywhere;
    }
    .big.many {
        font-size: var(--text-h2);
        line-height: var(--line-h2);
    }
    .amount {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
    }
    .amount > .big {
        min-width: 0;
    }
    /* 按鈕比字高時，不撐開這一行 */
    .set {
        flex: none;
        margin-block: calc(var(--space-2) * -1);
    }
    .amount + .what {
        margin-top: var(--space-1);
    }
    .total {
        margin-top: var(--space-1);
    }
    /* 電腦的總花費：整頁最大的字，下面有一條細線 */
    .hero.top {
        padding-bottom: var(--space-5);
        border-bottom: 1px solid var(--sep);
    }
    .sums {
        display: flex;
        flex-wrap: wrap;
        gap: 0 var(--space-6);
        min-width: 0;
    }
    .top .big:not(.many) {
        font-size: calc(var(--text-h1) * 1.25);
        line-height: calc(var(--line-h1) * 1.25);
    }

    section:not(.panel) {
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
    .rows.plain {
        --row-bg: transparent;
        margin-inline: calc(var(--space-4) * -1);
    }
    .pair {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
    }
    /* 沒有要付的金額 */
    .none {
        color: var(--ink2);
    }
    /* 灰底按鈕的底色是後面的底色加深（淺色）或加亮（深色），放在頁面、區塊和電腦的卡片上都看得出來 */
    .set {
        --behind: var(--panel);
        --sub: color-mix(in srgb, var(--behind), var(--tint-ink) var(--if-light, 8%) var(--if-dark, 10%));
        --sub-hover: color-mix(in srgb, var(--behind), var(--tint-ink) var(--if-light, 15%) var(--if-dark, 18%));
        --sub-press: color-mix(in srgb, var(--behind), var(--tint-ink) var(--if-light, 21%) var(--if-dark, 28%));
    }
    .phone .set {
        --behind: var(--bg);
    }
    .listhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    h2,
    h3,
    h4,
    p {
        margin: 0;
    }
    .listhead h2,
    .sheettitle {
        font-size: var(--text-l);
        line-height: var(--line-l);
        font-weight: var(--bold);
    }
    h3 {
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .sumhead {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 0 var(--space-3);
    }
    .owed {
        display: flex;
        flex-wrap: wrap;
        gap: 0 var(--space-4);
        color: var(--ink);
        font-weight: var(--bold);
    }
    /* 幣別 */
    h4 {
        font-size: var(--text-s);
        font-weight: var(--bold);
    }
    * + h4 {
        margin-top: var(--space-2);
    }
    .listhead .count {
        font-size: var(--text-s);
        color: var(--ink2);
    }
    .day h3 {
        font-weight: var(--bold);
        color: var(--ink);
        font-variant-numeric: tabular-nums;
    }
    .dx {
        margin-right: var(--space-2);
        color: var(--accent-text);
    }
    .empty {
        margin: auto;
        padding: var(--space-10) 0;
        color: var(--ink2);
    }
    .sheettitle {
        margin-bottom: var(--space-3);
    }

    /* 寬度夠時左右各半，中間的細線到最下面 */
    @container settle (min-width: 760px) {
        .cols:has(> .col + .col) {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 0;
        }
        .col:not(:last-child) {
            padding-right: var(--space-6);
        }
        .col + .col {
            padding-left: var(--space-6);
            border-left: 1px solid var(--sep);
        }
    }
    /* 元件總覽的窄框：上下排，高度依內容 */
    @container (max-width: 640px) {
        .splitwrap {
            display: flex;
            flex-direction: column;
            gap: var(--space-3);
            height: auto;
        }
        .splitwrap > :global(.split) {
            display: none;
        }
    }
</style>
