<script lang="ts">
    import { Button, IconButton, Tag, TextField } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import type { TripEntry } from "../../../projects/trip/src/lib/trips";

    // 本機行程清單與新建面板：切換這台裝置儲存的行程、建立空白或東京範例行程，或從本機清單移除（不影響雲端）。
    let {
        phone = false,
        entries,
        activeLocalId,
        onSwitch,
        onCreate,
        onDelete,
    }: {
        phone?: boolean;
        entries: TripEntry[];
        activeLocalId: string;
        onSwitch: (localId: string) => Promise<void>;
        onCreate: (opts: { title: string; start: string; end: string; template: "blank" | "sample" }) => Promise<void>;
        onDelete: (localId: string) => Promise<void>;
    } = $props();

    function isoOffset(days: number): string {
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d.toISOString().slice(0, 10);
    }

    let title = $state("");
    let start = $state(isoOffset(0));
    let end = $state(isoOffset(3));
    let busy = $state(false);
    let confirmId = $state("");

    const dateInvalid = $derived(!start || !end || end < start);

    function formatRange(e: TripEntry): string {
        if (e.start && e.end) return `${e.start} – ${e.end}`;
        if (e.start) return e.start;
        return "未設定日期";
    }

    async function handleSwitch(localId: string) {
        if (busy) return;
        busy = true;
        try {
            await onSwitch(localId);
        } finally {
            busy = false;
        }
    }

    async function handleCreate(template: "blank" | "sample") {
        if (busy) return;
        if (template === "blank" && dateInvalid) return;
        busy = true;
        try {
            await onCreate({ title, start, end, template });
        } finally {
            busy = false;
        }
    }

    async function handleDelete(localId: string) {
        if (busy) return;
        busy = true;
        try {
            confirmId = "";
            await onDelete(localId);
        } finally {
            busy = false;
        }
    }
</script>

<div class="listsheet" class:phone>
    <section class="sec">
        <h3>這台裝置的行程（{entries.length}）</h3>
        <div class="items">
            {#each entries as e (e.localId)}
                {@const isCur = e.localId === activeLocalId}
                <div class="itemcard" class:active={isCur}>
                    <div class="itemrow">
                        <button type="button" class="pickbtn" disabled={busy} onclick={() => handleSwitch(e.localId)}>
                            <span class="titleline">
                                <strong>{e.title || "未命名行程"}</strong>
                                {#if isCur}<Tag label="目前" bg="var(--tag-info)" size="sm" />{/if}
                                {#if e.key}
                                    <Tag
                                        label={e.role === "view" ? "唯讀" : "雲端共用"}
                                        bg={e.role === "view" ? "var(--tag-other)" : "var(--tag-booked)"}
                                        size="sm"
                                    />
                                {:else}
                                    <Tag label="本機" bg="var(--tag-other)" size="sm" />
                                {/if}
                            </span>
                            <span class="dates">{formatRange(e)}</span>
                        </button>
                        <IconButton
                            icon={ic.trash}
                            label={`移除 ${e.title || "行程"}`}
                            size={phone ? "md" : "sm"}
                            onclick={() => (confirmId = confirmId === e.localId ? "" : e.localId)}
                        />
                    </div>
                    {#if confirmId === e.localId}
                        <div class="confirmrow">
                            <span class="warnmsg">
                                {e.key ? "只會從這台裝置移除，不會影響雲端資料。" : "確定從這台裝置刪除這份行程？"}
                            </span>
                            <div class="confirmbtns">
                                <Button size="sm" variant="soft" label="取消" onclick={() => (confirmId = "")} />
                                <Button size="sm" variant="soft" tone="warn" label="確定移除" disabled={busy} onclick={() => handleDelete(e.localId)} />
                            </div>
                        </div>
                    {/if}
                </div>
            {/each}
        </div>
    </section>

    <section class="sec createcard">
        <h3>建立新行程</h3>
        <div class="fieldblock">
            <span class="flabel">行程名稱</span>
            <TextField {phone} bind:value={title} label="行程名稱" placeholder="例如：京阪五日遊" />
        </div>
        <div class="dategrid">
            <label class="fieldblock">
                <span class="flabel">出發日期</span>
                <input class="dateinput" type="date" aria-label="出發日期" bind:value={start} />
            </label>
            <label class="fieldblock">
                <span class="flabel">結束日期</span>
                <input class="dateinput" type="date" aria-label="結束日期" bind:value={end} />
            </label>
        </div>
        {#if dateInvalid}
            <p class="err">結束日期不能早於出發日期</p>
        {/if}
        <div class="actions">
            <Button
                variant="primary"
                size={phone ? "lg" : "md"}
                label="建立空白行程"
                disabled={busy || dateInvalid}
                onclick={() => handleCreate("blank")}
            />
            <Button
                variant="soft"
                size={phone ? "lg" : "md"}
                label="建立東京範例行程"
                disabled={busy}
                onclick={() => handleCreate("sample")}
            />
        </div>
    </section>
</div>

<style>
    .listsheet {
        display: flex;
        flex-direction: column;
        gap: 16px;
        color: var(--ink);
    }
    .sec {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    h3 {
        margin: 0;
        font-size: 14px;
        font-weight: var(--bold);
    }
    .items {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .itemcard {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px 8px 8px 12px;
        border-radius: 12px;
        background: var(--card);
        border: 1.5px solid transparent;
    }
    .itemcard.active {
        border-color: var(--accent);
    }
    .itemrow {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .pickbtn {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
    }
    .titleline {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
    }
    .titleline strong {
        font-size: 14px;
    }
    .dates {
        font-size: 12px;
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .confirmrow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding-top: 8px;
        border-top: 1px solid var(--sep);
    }
    .warnmsg {
        font-size: 12px;
        color: var(--warn);
    }
    .confirmbtns {
        display: flex;
        gap: 4px;
    }
    .createcard {
        padding: 12px;
        border-radius: 12px;
        background: var(--card);
        gap: 8px;
    }
    .fieldblock {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
    }
    .flabel {
        font-size: 12px;
        color: var(--ink2);
    }
    .dategrid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
    }
    .dateinput {
        height: 36px;
        padding: 0 8px;
        border: 0;
        border-radius: 8px;
        background: var(--sub);
        color: var(--ink);
        font-size: 14px;
        font-variant-numeric: tabular-nums;
        box-sizing: border-box;
        width: 100%;
    }
    .phone .dateinput {
        height: 44px;
        font-size: 16px;
    }
    .err {
        margin: 0;
        font-size: 12px;
        color: var(--warn);
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 4px;
    }
</style>
