<script lang="ts">
    import { TextField } from "@toolbox/shared/ui";
    import { cleanPayment, joinPayment, paymentProblem, splitPayment } from "../../design/paymentText";

    // 成員的收款方式：銀行代號和帳戶。兩個欄位存成一個值，離開這一組欄位或關閉面板時才儲存；從代號移到帳戶、切換到其他 App 時不儲存。
    //   都清空就是刪除。只填一個欄位或內容不對時不儲存，保留原本的收款方式，並顯示缺少什麼。
    //   原本的內容不是「代號-帳戶」時，整段顯示在帳戶。
    //   unreadable：原本的內容讀不到。欄位是空的，填了新的內容才會蓋掉。
    let {
        phone = false,
        id,
        name,
        value,
        unreadable = false,
        onsave,
    }: { phone?: boolean; id: string; name: string; value: string; unreadable?: boolean; onsave: (id: string, text: string) => void } = $props();

    // 其他地方改了內容時跟著換
    const saved = $derived(splitPayment(value));
    let bank = $derived(saved.bank);
    let account = $derived(saved.account);
    const changed = $derived(bank !== saved.bank || account !== saved.account);
    // 離開這一組欄位以後才檢查，還沒填完時不顯示錯誤
    let left = $state(false);
    const problem = $derived(left && changed ? paymentProblem({ bank, account }) : undefined);
    const lost = $derived(unreadable && !bank && !account);

    // 關閉時 props 可能已經換掉，所以用最後一次的內容。text 是 undefined 時不能存
    let latest: { id: string; text: string | undefined; value: string; save: (id: string, text: string) => void } | undefined;
    // 離開欄位和關閉面板會連續發生，同樣的內容只送出一次。加密需要時間，不能只和 value 比較
    let sent: string | undefined;
    $effect(() => {
        void value;
        sent = undefined;
    });
    $effect(() => {
        latest = { id, text: changed ? joinPayment({ bank, account }) : value, value, save: onsave };
    });
    function commit(now = latest) {
        if (!now || now.text === undefined || now.text === now.value || now.text === sent) return;
        sent = now.text;
        now.save(now.id, now.text);
    }
    $effect(() => () => commit());

    function leave(e: FocusEvent) {
        const box = e.currentTarget as HTMLElement;
        // 切換到其他視窗或 App 時，游標還在欄位裡
        if (box.contains(e.relatedTarget as Node | null) || box.contains(document.activeElement)) return;
        left = true;
        if (!changed) return;
        const text = joinPayment({ bank, account });
        if (text !== undefined) ({ bank, account } = cleanPayment({ bank, account }));
        commit({ id, text, value, save: onsave });
    }
</script>

<div class="pay" role="group" aria-label="{name}的收款方式" onfocusout={leave}>
    <div class="cell"><span class="lbl" aria-hidden="true">銀行代號</span><TextField {phone} inputmode="numeric" label="{name}的銀行代號" invalid={lost || problem?.field === "bank"} bind:value={bank} /></div>
    <div class="cell"><span class="lbl" aria-hidden="true">帳戶</span><TextField {phone} inputmode="numeric" label="{name}的帳戶" invalid={lost || problem?.field === "account"} bind:value={account} /></div>
    {#if lost || problem}<p role="alert">{problem?.message ?? "無法讀取收款方式"}</p>{/if}
</div>

<style>
    .pay {
        display: grid;
        grid-template-columns: 96px minmax(0, 1fr);
        gap: var(--space-2);
    }
    .cell {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .lbl {
        color: var(--ink2);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    p {
        grid-column: 1 / -1;
        margin: 0;
        color: var(--warn);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
</style>
