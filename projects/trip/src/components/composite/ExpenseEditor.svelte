<script lang="ts">
    import { untrack } from "svelte";
    import { Button, ChoiceChip, ListRow, Segmented, SelectField, TextField } from "@toolbox/shared/ui";
    import { scrollHide } from "@toolbox/shared/ui/scrollbar";
    import { normalizeTime } from "@toolbox/shared/ui/timeInput";
    import { searchCurrencies } from "../../lib/currency";
    import type { Expense, TripDoc } from "../../lib/schema";
    import { formatMoney, SPLIT_LABEL } from "../../lib/split";
    import { formatDate } from "../../lib/time";
    import { MAX_HOUR } from "../../design/clock.svelte";
    import { draftToExpense, emptyExpenseDraft, EXPENSE_CATEGORIES, expenseToDraft, shopCandidates, type SplitMode } from "../../design/splitForm";
    import { askDelete } from "../../design/confirmDelete.svelte";
    import { moneyMark, rateName, rateText, usedCurrencies } from "../../design/splitView";
    import { focusInvalid } from "../../design/ui/focusInvalid";
    import FloatingActions from "./FloatingActions.svelte";
    import Person from "./Person.svelte";

    // 新增和編輯帳目的表單，放在對話框（電腦）或底部面板（手機）裡。欄位的排法和編輯行程相同。
    //   常用的欄位在前面：名稱、金額和幣別、付款人、分攤。匯率、實扣金額和備註在最下面，匯率和實扣金額只有外幣才有。
    //   「各付各的」（aa）是付款人的一個選項：沒有付款人和分攤，改成填每個人自己付的金額，總額是加總。改選一個人就回到原本的分攤方式。
    //   電腦的標題由對話框顯示，按鈕固定在下面；手機的標題固定在最上面，按鈕浮在右下角。
    //   asking：有修改時點暗處或往下拉，外層不關閉面板，改成設定 asking，按鈕換成「捨棄修改」和「儲存帳目」；繼續修改就換回來。
    let {
        phone = false,
        doc,
        expense,
        payer,
        asking = $bindable(false),
        dirty = $bindable(false),
        onsave,
        oncancel,
        ondelete,
    }: {
        phone?: boolean;
        doc: TripDoc;
        /** 沒有給就是新增 */
        expense?: Expense;
        /** 新增時預設的付款人 */
        payer?: string;
        asking?: boolean;
        dirty?: boolean;
        onsave: (exp: Omit<Expense, "id"> & { id?: string }) => void;
        oncancel: () => void;
        ondelete?: () => void;
    } = $props();

    const MODES: SplitMode[] = ["all", "some", "exact"];
    const members = $derived(doc.members);
    const base = $derived(doc.settlement.currency || "TWD");
    const used = $derived(usedCurrencies(doc));

    // 打開後以表單的內容為準，其他人同時修改時不會蓋掉正在輸入的內容
    let draft = $state(untrack(() => (expense ? expenseToDraft(expense, doc.members) : emptyExpenseDraft(doc, payer))));
    const before = untrack(() => JSON.stringify(draft));
    $effect(() => {
        dirty = JSON.stringify(draft) !== before;
        asking = false;
    });

    const foreign = $derived(draft.currency !== base);
    // 寫在金額欄位裡，數字的前面（JPY ¥、TWD $）
    const mark = $derived(moneyMark(draft.currency).trim());
    const baseMark = $derived(moneyMark(base).trim());

    const check = $derived(draftToExpense(draft, members));
    // 按過「儲存」以後才顯示錯誤，改好就消失
    let tried = $state(false);
    const error = $derived(tried && !check.ok ? check.error : "");
    const nameInvalid = $derived(tried && !draft.title.trim() && !draft.shop.trim());
    const amountInvalid = $derived(tried && !(Number(draft.amount) > 0));
    const timeInvalid = $derived(tried && !!draft.time.trim() && !normalizeTime(draft.time, MAX_HOUR).valid);

    // 店名建議清單：聚焦或輸入時展開，可以從旅程地點選擇，也可以直接輸入文字
    let shopOpen = $state(false);
    let shopHi = $state(-1);
    let shopListEl: HTMLDivElement | undefined = $state();
    const shopList = $derived(shopOpen ? shopCandidates(doc, draft.day, draft.shop) : []);

    function pickShop(name: string) {
        draft.shop = name;
        shopOpen = false;
        shopHi = -1;
    }

    function handleShopFocusOut(e: FocusEvent) {
        const next = e.relatedTarget as Node | null;
        if (next && (e.currentTarget as HTMLElement).contains(next)) return;
        shopOpen = false;
        shopHi = -1;
    }

    function handleShopKeydown(e: KeyboardEvent) {
        if (e.isComposing) return;
        if (e.key === "Escape") {
            if (shopOpen && shopList.length > 0) {
                shopOpen = false;
                shopHi = -1;
                e.preventDefault();
                e.stopPropagation();
            }
            return;
        }
        if (e.key === "ArrowDown") {
            if (!shopOpen) {
                shopOpen = true;
                shopHi = 0;
            } else if (shopList.length > 0) {
                shopHi = shopHi < shopList.length - 1 ? shopHi + 1 : 0;
            }
            e.preventDefault();
            requestAnimationFrame(() => shopListEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
            return;
        }
        if (e.key === "ArrowUp") {
            if (!shopOpen) {
                shopOpen = true;
                shopHi = Math.max(0, shopCandidates(doc, draft.day, draft.shop).length - 1);
            } else if (shopList.length > 0) {
                shopHi = shopHi > 0 ? shopHi - 1 : shopList.length - 1;
            }
            e.preventDefault();
            requestAnimationFrame(() => shopListEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
            return;
        }
        if (e.key === "Enter" && shopOpen && shopHi >= 0 && shopList[shopHi]) {
            e.preventDefault();
            e.stopPropagation();
            pickShop(shopList[shopHi].name);
        }
    }

    const total = (record: Record<string, string>) => members.reduce((a, m) => a + (Number(record[m.id]) > 0 ? Number(record[m.id]) : 0), 0);
    const rest = $derived(Number(draft.amount) > 0 ? Number(draft.amount) - total(draft.amounts) : 0);

    const dayOptions = $derived([{ value: "", label: "未指定" }, ...doc.days.map((d, i) => ({ value: d.date, label: `D${i + 1} ${formatDate(d.date, false)}` }))]);
    // 帳目的日期不在旅程裡時（例如旅程改短了），保留原本的日期
    const days = $derived(draft.day && !dayOptions.some((d) => d.value === draft.day) ? [...dayOptions, { value: draft.day, label: formatDate(draft.day, false) }] : dayOptions);
    const categories = $derived([...new Set(["", ...EXPENSE_CATEGORIES, draft.category])].map((c) => ({ value: c, label: c || "未分類" })));

    let root: HTMLDivElement | undefined = $state();
    $effect(() => {
        if (!phone && !expense) root?.querySelector("input")?.focus();
    });

    // 選「各付各的」以前的分攤方式
    let split = untrack(() => (draft.mode === "aa" ? "all" : draft.mode));
    function setMode(mode: SplitMode) {
        if (draft.mode !== "aa") split = draft.mode;
        draft.mode = mode;
        if (!draft.members.length) draft.members = members.map((m) => m.id);
    }

    function pickPayer(id: string) {
        draft.payerId = id;
        if (draft.mode === "aa") setMode(split);
    }

    function toggleMember(id: string) {
        draft.members = draft.members.includes(id) ? draft.members.filter((x) => x !== id) : [...draft.members, id];
    }

    export function tryLeave(): { ok: true; expense?: Omit<Expense, "id"> & { id?: string } } | { ok: false } {
        if (!dirty) return { ok: true };
        if (!check.ok) {
            tried = true;
            void focusInvalid(root);
            return { ok: false };
        }
        return { ok: true, expense: check.expense };
    }

    function submit() {
        tried = true;
        if (check.ok) return onsave(check.expense);
        void focusInvalid(root);
    }

    const remove = () => void askDelete(expense?.title ?? (draft.title.trim() || draft.shop.trim()), () => ondelete?.());

    // 讓外層檢查目前是否仍有未儲存且不合法的修改
    export const isDirty = () => dirty;
    export const isValid = () => check.ok;

    function onkeydown(e: KeyboardEvent) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) submit();
    }
</script>

{#snippet money(label: string, get: () => string, set: (v: string) => void, prefix: string, opts: { placeholder?: string; step?: number; invalid?: boolean } = {})}
    <TextField
        {phone}
        type="number"
        inputmode="decimal"
        step={opts.step ?? 0.01}
        min={0}
        align="right"
        {label}
        {prefix}
        placeholder={opts.placeholder ?? "0"}
        invalid={opts.invalid ?? false}
        bind:value={get, set}
    />
{/snippet}

<!-- 每個人一列：人在左邊，金額在右邊 -->
{#snippet amounts(record: Record<string, string>, what: string)}
    <div class="people">
        {#each members as m (m.id)}
            <Person {members} id={m.id} />
            {@render money(`${m.name} ${what}`, () => record[m.id] ?? "", (v) => (record[m.id] = v), mark)}
        {/each}
    </div>
{/snippet}

{#snippet person(id: string, name: string, on: boolean, pick: () => void)}
    {#snippet face()}<Person {members} {id} face />{/snippet}
    <ChoiceChip label={name} touch={phone} {on} lead={face} onclick={pick} />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="editor" class:phone bind:this={root} {onkeydown}>
    {#if phone}
        <div class="bar top">
            <h2>{asking ? "還沒有儲存" : expense ? "編輯帳目" : "新增帳目"}</h2>
            {#if error}<p class="err" role="alert">{error}</p>{/if}
        </div>
    {/if}

    <section>
        <div class="cell">
            <span class="lbl">名稱</span>
            <TextField {phone} label="帳目名稱" placeholder={draft.shop.trim() || "例如：淺草寺午餐"} invalid={nameInvalid} bind:value={draft.title} />
        </div>
        <div class="cell">
            <span class="lbl">店名</span>
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
            <div
                class="shopwrap"
                onfocusin={() => {
                    shopOpen = true;
                    shopHi = -1;
                }}
                onfocusout={handleShopFocusOut}
                onclick={(e) => {
                    if ((e.target as Element).tagName === "INPUT" && !shopOpen) {
                        shopOpen = true;
                        shopHi = -1;
                    }
                }}
            >
                <TextField
                    {phone}
                    label="店名"
                    placeholder="輸入店名或從旅程地點選擇"
                    clearable
                    invalid={nameInvalid}
                    bind:value={draft.shop}
                    oninput={() => {
                        shopOpen = true;
                        shopHi = -1;
                    }}
                    onkeydown={handleShopKeydown}
                />
                {#if shopList.length > 0}
                    <div
                        class="suglist nest inset-scroll"
                        bind:this={shopListEl}
                        use:scrollHide
                        role="listbox"
                        aria-label="旅程地點建議"
                        tabindex="-1"
                        onmousedown={(e) => e.preventDefault()}
                    >
                        {#each shopList as p, i (p.name)}
                            <ListRow
                                variant="result"
                                option
                                title={p.name}
                                sub={p.address}
                                selected={i === shopHi}
                                onclick={() => pickShop(p.name)}
                            />
                        {/each}
                    </div>
                {/if}
            </div>
        </div>
        <div class="two">
            {#if draft.mode !== "aa"}
                <div class="cell">
                    <span class="lbl">金額</span>
                    {@render money("帳目金額", () => draft.amount, (v) => (draft.amount = v), mark, { invalid: amountInvalid })}
                </div>
            {/if}
            <div class="cell">
                <span class="lbl">幣別</span>
                <SelectField {phone} label="帳目幣別" bind:value={draft.currency} search={(text) => searchCurrencies(text, used)} />
            </div>
        </div>
    </section>

    <section>
        <div class="sechead">
            <h3>付款人</h3>
            {#if draft.mode !== "aa"}<Button variant="soft" size={phone ? "md" : "sm"} label={draft.multiPayer ? "單人付款" : "多人付款"} onclick={() => (draft.multiPayer = !draft.multiPayer)} />{/if}
        </div>
        {#if draft.multiPayer && draft.mode !== "aa"}
            {@render amounts(draft.paidBy, "付款金額")}
        {:else}
            <div class="payers" role="group" aria-label="付款人">
                <div class="chips">
                    {#each members as m (m.id)}
                        {@render person(m.id, m.name, draft.mode !== "aa" && draft.payerId === m.id, () => pickPayer(m.id))}
                    {/each}
                </div>
                <ChoiceChip label={SPLIT_LABEL.aa} touch={phone} on={draft.mode === "aa"} onclick={() => setMode("aa")} />
            </div>
        {/if}
        {#if draft.mode === "aa"}
            {@render amounts(draft.own, "金額")}
            <p class="sum">合計 {formatMoney(total(draft.own), draft.currency)}</p>
        {/if}
    </section>

    {#if draft.mode !== "aa"}
        <section>
            <h3>分攤</h3>
            <Segmented size={phone ? "md" : "sm"} options={MODES.map((mode) => ({ label: SPLIT_LABEL[mode], on: draft.mode === mode, pick: () => setMode(mode) }))} />
            {#if draft.mode === "some"}
                <div class="chips" role="group" aria-label="分攤成員">
                    {#each members as m (m.id)}
                        {@render person(m.id, m.name, draft.members.includes(m.id), () => toggleMember(m.id))}
                    {/each}
                </div>
            {:else if draft.mode === "exact"}
                {@render amounts(draft.amounts, "金額")}
                <div class="cell">
                    <span class="lbl">差額{rest ? ` ${formatMoney(rest, draft.currency)}` : ""}</span>
                    <Segmented
                        size={phone ? "md" : "sm"}
                        options={[
                            { label: "按比例", on: draft.rest === "proportional", pick: () => (draft.rest = "proportional") },
                            { label: "平分", on: draft.rest === "equal", pick: () => (draft.rest = "equal") },
                        ]}
                    />
                </div>
            {/if}
        </section>
    {/if}

    <section>
        <div class="two">
            <div class="cell">
                <span class="lbl">日期</span>
                <SelectField {phone} label="帳目日期" bind:value={draft.day} options={days} />
            </div>
            <div class="cell">
                <span class="lbl">時間</span>
                <TextField {phone} type="time" maxHour={MAX_HOUR} clearable label="帳目時間" placeholder="HH:MM" invalid={timeInvalid} bind:value={draft.time} />
            </div>
        </div>
        <div class="cell">
            <span class="lbl">分類</span>
            <SelectField {phone} label="帳目分類" bind:value={draft.category} options={categories} />
        </div>
    </section>

    <section>
        <h3>{foreign ? "匯率與備註" : "備註"}</h3>
        {#if foreign}
            <div class="cell">
                <span class="lbl">自訂匯率</span>
                <div class="rate">
                    <span class="from">{moneyMark(draft.currency)}1 =</span>
                    {@render money(`自訂匯率（${rateName(draft.currency, base)}）`, () => draft.rate, (v) => (draft.rate = v), baseMark, { placeholder: rateText(doc.trip.rates[draft.currency]), step: 0.0001 })}
                </div>
            </div>
            <div class="cell">
                <span class="lbl">實扣金額</span>
                {@render money("實扣金額", () => draft.settledAmount, (v) => (draft.settledAmount = v), baseMark, { placeholder: "" })}
            </div>
        {/if}
        <TextField {phone} label="帳目備註" autogrow placeholder="備註" bind:value={draft.notes} />
    </section>

    {#if phone}
        {#if ondelete}
            <div class="acts end"><Button variant="soft" tone="warn" label="刪除帳目" onclick={remove} /></div>
        {/if}
        <FloatingActions sheet>
            {#if asking}
                <Button variant="soft" tone="warn" size="lg" label="捨棄修改" onclick={oncancel} />
            {:else}
                <Button variant="soft" size="lg" label="取消" onclick={oncancel} />
            {/if}
            <Button variant="floating" size="lg" label="儲存帳目" onclick={submit} />
        </FloatingActions>
    {:else}
        <div class="bar bottom">
            {#if error}<p class="err" role="alert">{error}</p>{/if}
            <div class="acts">
                {#if asking}
                    <span class="ask">還沒有儲存</span>
                    <Button variant="soft" tone="warn" size="sm" label="捨棄修改" onclick={oncancel} />
                    <Button size="sm" label="儲存帳目" onclick={submit} />
                {:else}
                    {#if ondelete}<Button variant="soft" tone="warn" label="刪除帳目" onclick={remove} />{/if}
                    <span class="gap"></span>
                    <Button variant="soft" label="取消" onclick={oncancel} />
                    <Button label="儲存帳目" onclick={submit} />
                {/if}
            </div>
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
    section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .two {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
        align-items: start;
    }
    .cell {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .shopwrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        min-width: 0;
    }
    .suglist {
        max-height: 220px;
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        background: var(--card);
        box-shadow: var(--pop-shadow);
    }
    .lbl {
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .rate {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: var(--space-3);
    }
    .from {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    /* 名稱最多佔一半，欄位從同一個位置開始 */
    .people {
        display: grid;
        grid-template-columns: fit-content(45%) minmax(0, 1fr);
        align-items: center;
        gap: var(--space-2) var(--space-3);
    }
    .sechead {
        min-height: var(--control-s);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .phone .sechead {
        min-height: var(--control-m);
    }
    h2,
    h3,
    p {
        margin: 0;
    }
    h2 {
        flex: 1;
        min-width: 0;
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
    }
    h3 {
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .chips,
    .payers {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
    }
    /* 「各付各的」不是人，離成員遠一點 */
    .payers {
        column-gap: var(--space-5);
    }
    .chips {
        min-width: 0;
    }
    .chips :global(.chip) {
        max-width: 12em;
    }
    .sum {
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
    .err {
        color: var(--warn);
    }
    .acts {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .end {
        justify-content: flex-end;
    }
    .gap,
    .ask {
        flex: 1;
    }
    /* 內容很長時，按鈕留在看得到的地方。底色蓋住捲過去的內容，外距補回面板的留白 */
    .bar {
        position: sticky;
        z-index: 2;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        background: var(--panel);
    }
    .top {
        top: 0;
        margin: 0 calc(var(--space-4) * -1) calc(var(--space-2) * -1);
        padding: var(--space-2) var(--space-4);
    }
    .bottom {
        bottom: calc(var(--body-b, var(--space-5)) * -1);
        margin-bottom: calc(var(--body-b, var(--space-5)) * -1);
        padding: var(--space-3) 0 var(--body-b, var(--space-5));
    }
    /* 捲動到有錯的欄位時，不被固定的按鈕蓋住 */
    .editor :global(.tf) {
        scroll-margin-block: calc(var(--control-l) + var(--space-8));
    }
</style>
