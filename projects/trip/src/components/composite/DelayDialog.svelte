<script lang="ts">
    import { Button, TextField } from "@toolbox/shared/ui";
    import { ModalDialog } from "@toolbox/shared/ui/desktop";
    import { minutesOk } from "@toolbox/shared/ui/numberInput";
    import { addMin } from "../../design/timeline";
    import { clockText } from "../../design/clock.svelte";
    import { focusInvalid } from "../../design/ui/focusInvalid";

    // 延誤的彈窗（電腦和手機都是置中的對話框）：班機和時間不固定的行程共用。只改延誤的分鐘數，不動行程的其他內容
    let {
        name,
        time,
        minutes,
        applied = true,
        ontoggle,
        phone = false,
        autofocus = true,
        onsave,
        onclose,
    }: {
        name: string;
        // 原定的時間；還在計算時是空字串
        time: string;
        // 目前延誤幾分鐘；0 是沒有延誤
        minutes: number;
        // 時間的顯示方式和時間軸上的卡片一樣：true 是畫掉原定時間、後面接新的時間；false 是原定時間加上「+20」
        applied?: boolean;
        // 點時間切換顯示方式，卡片會一起切換；沒有給時（班機、還沒有延誤）不能切換
        ontoggle?: () => void;
        phone?: boolean;
        // 還沒有延誤時，打開後游標直接放在欄位裡；已經有延誤時不放，因為欄位取得游標會先清空，看不到目前的分鐘數。元件目錄不用（頁面會跳到這裡）
        autofocus?: boolean;
        onsave: (minutes: number) => void;
        onclose: () => void;
    } = $props();

    // svelte-ignore state_referenced_locally
    let value = $state(minutes ? String(minutes) : "");
    // 輸入錯誤時，上面的時間維持原本的延誤
    const next = $derived(minutesOk(value) ? Number(value) : minutes);
    const size = $derived(phone ? "md" : "sm");

    let form: HTMLFormElement | undefined = $state();
    $effect(() => {
        if (autofocus && !minutes) form?.querySelector("input")?.focus();
    });

    function submit(e?: SubmitEvent) {
        e?.preventDefault();
        if (!minutesOk(value)) return void focusInvalid(form);
        onsave(next);
    }
</script>

<ModalDialog title="延誤" width="360px" {onclose}>
    <form bind:this={form} onsubmit={submit}>
        <div class="what">
            <span class="name">{name}</span>
            {#if time}
                <span class="time">
                    <span class:old={applied && next > 0}>{clockText(time)}</span>
                    {#if next}
                        {@const text = applied ? clockText(addMin(time, next)) : "+" + next}
                        {#if ontoggle}
                            <button type="button" class="new" class:phone title={applied ? "點一下換回原本的時間" : "點一下看延後的時間"} onclick={ontoggle}>{text}</button>
                        {:else}
                            <span class="new">{text}</span>
                        {/if}
                    {/if}
                </span>
            {/if}
        </div>
        <TextField {phone} bind:value type="number" min={0} unit="分" align="right" placeholder="0" label="延誤時間" />
        <div class="foot">
            {#if minutes}<Button variant="soft" tone="warn" {size} label="清除延誤" onclick={() => onsave(0)} />{/if}
            <span class="gap"></span>
            <Button variant="plain" {size} label="取消" onclick={onclose} />
            <Button {size} label="儲存" onclick={() => submit()} />
        </div>
    </form>
</ModalDialog>

<style>
    form {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .what {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-3);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }
    .name {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .time {
        flex: none;
        display: flex;
        gap: var(--space-2);
        font-variant-numeric: tabular-nums;
    }
    .old {
        color: var(--ink2);
        text-decoration: line-through;
    }
    .new {
        color: var(--warn);
        font-weight: var(--bold);
    }
    button.new {
        padding: 0;
        border: 0;
        background: transparent;
        font: inherit;
        font-weight: var(--bold);
        cursor: pointer;
    }
    @media (hover: hover) {
        button.new:hover {
            text-decoration: underline;
            text-underline-offset: 4px;
        }
    }
    /* 手機沒有滑過，底線一直顯示（和時間軸一樣） */
    button.new.phone {
        text-decoration: underline;
        text-underline-offset: 4px;
    }
    button.new:active {
        opacity: 0.6;
    }
    .foot {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin-top: var(--space-1);
    }
    .gap {
        flex: 1;
    }
</style>
