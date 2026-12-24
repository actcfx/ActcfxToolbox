<script lang="ts">
    import { Button, TextField } from "@toolbox/shared/ui";
    import { localDate } from "../../lib/time";

    // 建立旅程的表單：放在對話框（電腦）或底部面板（手機）裡，從旅攜歸的首頁打開。
    let {
        phone = false,
        onCreate,
        onSample,
    }: {
        phone?: boolean;
        onCreate: (opts: { title: string; start: string; end: string }) => Promise<void>;
        onSample: () => Promise<void>;
    } = $props();

    let title = $state("");
    let start = $state(localDate(0));
    let end = $state(localDate(3));
    let busy = $state(false);

    const endEarly = $derived(!!start && !!end && end < start);
    const valid = $derived(!!start && !!end && !endEarly);

    async function run(action: () => Promise<void>) {
        if (busy) return;
        busy = true;
        try {
            await action();
        } finally {
            busy = false;
        }
    }
</script>

<div class="form" class:phone>
    <div class="field">
        <span class="lbl">旅程名稱</span>
        <TextField {phone} bind:value={title} label="旅程名稱" placeholder="例如：京阪五日遊" />
    </div>
    <div class="dates">
        <div class="field">
            <span class="lbl">出發日期</span>
            <TextField {phone} type="date" bind:value={start} label="出發日期" />
        </div>
        <div class="field">
            <span class="lbl">結束日期</span>
            <TextField {phone} type="date" bind:value={end} label="結束日期" invalid={endEarly} hint={endEarly ? "不可早於出發日期" : ""} />
        </div>
    </div>
    <div class="buttons">
        <Button variant="soft" size={phone ? "lg" : "md"} label="建立東京範例" disabled={busy} onclick={() => void run(onSample)} />
        <Button size={phone ? "lg" : "md"} label="建立空白旅程" disabled={busy || !valid} onclick={() => void run(() => onCreate({ title, start, end }))} />
    </div>
</div>

<style>
    .form {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        color: var(--ink);
    }
    .field {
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
    .dates {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-3);
        align-items: start;
    }
    /* 手機放不下兩個並排的日期（日期、星期和按鈕），改成上下排 */
    .phone .dates {
        grid-template-columns: minmax(0, 1fr);
    }
    .buttons {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
        margin-top: var(--space-1);
    }
</style>
