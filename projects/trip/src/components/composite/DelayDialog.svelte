<script lang="ts">
    import { Button, TextField } from "@toolbox/shared/ui";
    import { ModalDialog } from "@toolbox/shared/ui/desktop";
    import { addMin } from "../../design/timeline";

    // 延誤的彈窗（電腦和手機都是置中的對話框）：班機和時間不固定的行程共用。只改延誤的分鐘數，不動行程的其他內容
    let {
        name,
        time,
        minutes,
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
        phone?: boolean;
        // 打開時游標直接放在欄位裡；元件目錄不用（頁面會跳到這裡）
        autofocus?: boolean;
        onsave: (minutes: number) => void;
        onclose: () => void;
    } = $props();

    // svelte-ignore state_referenced_locally
    let value = $state(minutes ? String(minutes) : "");
    const next = $derived(Math.max(0, Math.round(Number(value) || 0)));
    const size = $derived(phone ? "md" : "sm");

    let form: HTMLFormElement | undefined = $state();
    $effect(() => {
        if (autofocus) form?.querySelector("input")?.focus();
    });

    function submit(e?: SubmitEvent) {
        e?.preventDefault();
        onsave(next);
    }
</script>

<ModalDialog title="延誤" width="360px" {onclose}>
    <form bind:this={form} onsubmit={submit}>
        <div class="what">
            <span class="name">{name}</span>
            {#if time}
                <span class="time"><span class:old={next > 0}>{time}</span>{#if next}<span class="new">{addMin(time, next)}</span>{/if}</span>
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
