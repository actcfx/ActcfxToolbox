<script lang="ts">
    import { untrack } from "svelte";
    import { Button, Segmented } from "@toolbox/shared/ui";
    import { formatSnapshotError, type SnapshotMeta, type SyncStatus } from "../../lib/store.svelte";
    import type { DiffLine } from "../../lib/yaml";
    import type { LogEntry } from "../../lib/ydoc";

    // 快照歷史與操作紀錄面板：可切換查看雲端快照清單（點選後預覽差異並還原）與本機操作紀錄。唯讀時不顯示任何紀錄或快照。
    let {
        phone = false,
        shared,
        readonly,
        status,
        log,
        onLoadSnapshots,
        onSaveSnapshot,
        onPreviewDiff,
        onRestore,
        onOpenShare,
    }: {
        phone?: boolean;
        shared: boolean;
        readonly: boolean;
        status: SyncStatus;
        log: LogEntry[];
        onLoadSnapshots: () => Promise<SnapshotMeta[]>;
        onSaveSnapshot: () => Promise<boolean>;
        onPreviewDiff: (id: number) => Promise<{ diff: DiffLine[] } | null>;
        onRestore: (id: number) => Promise<boolean>;
        onOpenShare?: () => void;
    } = $props();

    // 打開時的預設分頁：有共用就先看雲端快照。之後由使用者切換，shared 改變時不跟著換（所以用 untrack 只讀一次）
    let mode = $state<"snapshots" | "log">(untrack(() => shared) ? "snapshots" : "log");
    const view = $derived(readonly ? "log" : mode);
    let snapshots = $state<SnapshotMeta[]>([]);
    let loadingList = $state(false);
    let saving = $state(false);
    let selectedId = $state<number | null>(null);
    let loadingDiff = $state(false);
    let preview = $state<DiffLine[] | null>(null);
    let listErr = $state("");
    let itemErr = $state("");
    let listLoaded = $state(false);
    let confirmId = $state<number | null>(null);
    let restoring = $state(false);
    let notice = $state("");
    let loadedOnce = false;

    async function refreshSnapshots() {
        if (!shared) return;
        loadingList = true;
        listErr = "";
        try {
            snapshots = await onLoadSnapshots();
            listLoaded = true;
        } catch (e) {
            listErr = formatSnapshotError("list", e);
        } finally {
            loadingList = false;
        }
    }

    $effect(() => {
        if (shared && view === "snapshots" && !loadedOnce) {
            loadedOnce = true;
            void refreshSnapshots();
        }
        if (!shared) {
            loadedOnce = false;
            listLoaded = false;
        }
    });

    async function handleSaveNow() {
        if (saving || readonly) return;
        saving = true;
        notice = "";
        listErr = "";
        try {
            const ok = await onSaveSnapshot();
            if (ok) await refreshSnapshots();
            else listErr = "目前離線或同步尚未完成，連線恢復後再建立快照。";
        } catch {
            listErr = "建立快照失敗，請檢查連線後再試。";
        } finally {
            saving = false;
        }
    }

    async function selectSnapshot(id: number) {
        if (selectedId === id) {
            selectedId = null;
            preview = null;
            confirmId = null;
            itemErr = "";
            return;
        }
        selectedId = id;
        confirmId = null;
        preview = null;
        itemErr = "";
        loadingDiff = true;
        try {
            const res = await onPreviewDiff(id);
            if (!res) itemErr = "找不到這份快照，請重新整理清單。";
            else preview = res.diff;
        } catch (e) {
            itemErr = formatSnapshotError("diff", e);
        } finally {
            loadingDiff = false;
        }
    }

    async function handleRestore(id: number) {
        if (restoring || readonly) return;
        restoring = true;
        notice = "";
        itemErr = "";
        try {
            const ok = await onRestore(id);
            confirmId = null;
            if (ok) {
                notice = `已還原至快照 #${id}（可用復原回復）`;
                preview = [];
                await refreshSnapshots();
            } else {
                itemErr = "無法還原快照，請重新整理清單後再試。";
            }
        } catch (e) {
            itemErr = formatSnapshotError("restore", e);
        } finally {
            restoring = false;
        }
    }

    function formatTime(msOrIso: number | string): string {
        const d = new Date(msOrIso);
        if (Number.isNaN(d.getTime())) return String(msOrIso);
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    function formatBytes(n: number): string {
        if (n < 1024) return `${n} B`;
        return `${(n / 1024).toFixed(1)} KB`;
    }

    const revLog = $derived(readonly ? [] : [...log].reverse());
</script>

<div class="history" class:phone>
    {#if readonly}
        <div class="emptycard"><p>唯讀連結無法檢視變更紀錄與快照還原</p></div>
    {:else}
        <Segmented
            size={phone ? "md" : "sm"}
            options={[
                { label: "雲端快照", on: mode === "snapshots", pick: () => (mode = "snapshots") },
                { label: `操作紀錄（${log.length}）`, on: mode === "log", pick: () => (mode = "log") },
            ]}
        />

        {#if view === "snapshots"}
            {#if !shared}
                <div class="emptycard">
                    <p>雲端快照會在開啟共用與同步後自動建立（每 10 分鐘保留一份，還原前也會自動備份）。</p>
                    {#if onOpenShare}
                        <Button variant="primary" size={phone ? "lg" : "md"} label="前往開啟共用與同步" onclick={onOpenShare} />
                    {/if}
                </div>
            {:else}
                <div class="toolbar">
                    <Button size="sm" variant="soft" label={loadingList ? "載入中…" : "重新整理"} disabled={loadingList} onclick={refreshSnapshots} />
                    {#if status === "connected"}
                        <Button size="sm" variant="soft" label={saving ? "建立中…" : "立即建立快照"} disabled={saving} onclick={handleSaveNow} />
                    {/if}
                </div>
                {#if notice}<p class="notice" role="status">{notice}</p>{/if}
                {#if listErr}<p class="err" role="alert">{listErr}</p>{/if}

                {#if listLoaded && !listErr && snapshots.length === 0 && !loadingList}
                    <div class="emptycard">
                        <p>目前還沒有伺服器快照。每次編輯後約 2 秒會自動儲存並建立第一份快照。</p>
                    </div>
                {:else}
                    <div class="snaplist">
                        {#each snapshots as s (s.id)}
                            {@const isSel = selectedId === s.id}
                            <div class="snapcard" class:selected={isSel}>
                                <button type="button" class="snapbtn" onclick={() => selectSnapshot(s.id)}>
                                    <span class="snaptop">
                                        <strong>#{s.id} · {formatTime(s.at)}</strong>
                                        <span class="size">{formatBytes(s.size)}</span>
                                    </span>
                                    <span class="summary">{s.summary || "定期快照"}</span>
                                </button>

                                {#if isSel}
                                    <div class="diffbox">
                                        {#if loadingDiff}
                                            <span class="muted">正在計算與目前版本的差異…</span>
                                        {:else if preview}
                                            {#if preview.length === 0}
                                                <span class="muted">這個快照與目前的行程內容完全相同</span>
                                            {:else}
                                                <div class="difflist">
                                                    {#each preview as line, i (`${i}:${line.path}:${line.kind}`)}
                                                        <div class="diffline {line.kind}">
                                                            <span class="sym">{line.kind === "add" ? "+" : line.kind === "remove" ? "-" : "~"}</span>
                                                            <span class="lbl">{line.label}</span>
                                                        </div>
                                                    {/each}
                                                </div>
                                            {/if}
                                        {/if}

                                        {#if itemErr}<p class="err" role="alert">{itemErr}</p>{/if}

                                        {#if confirmId === s.id}
                                            <div class="confirmrestore">
                                                <span class="muted">還原前會先為目前版本保存一份安全快照，確定要套用這個版本嗎？</span>
                                                <div class="confirmbtns">
                                                    <Button
                                                        size="sm"
                                                        variant="soft"
                                                        label="取消"
                                                        onclick={() => {
                                                            confirmId = null;
                                                            itemErr = "";
                                                        }}
                                                    />
                                                    <Button size="sm" variant="primary" label={restoring ? "還原中…" : "還原快照"} disabled={restoring} onclick={() => handleRestore(s.id)} />
                                                </div>
                                            </div>
                                        {:else}
                                            <div class="restoreact">
                                                <Button size="sm" variant="primary" label="還原這個版本" disabled={restoring || loadingDiff} onclick={() => (confirmId = s.id)} />
                                            </div>
                                        {/if}
                                    </div>
                                {/if}
                            </div>
                        {/each}
                    </div>
                {/if}
            {/if}
        {:else if revLog.length === 0}
            <div class="emptycard"><p>目前還沒有任何修改紀錄</p></div>
        {:else}
            <div class="loglist">
                {#each revLog as l, i (`${i}:${l.at}:${l.summary}`)}
                    <div class="logrow">
                        <span class="logsum">{l.summary}</span>
                        <span class="logmeta">{l.who} · {formatTime(l.at)}</span>
                    </div>
                {/each}
            </div>
        {/if}
    {/if}
</div>

<style>
    .history {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        color: var(--ink);
    }
    .toolbar {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .notice {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--accent-text);
    }
    .err {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--warn);
    }
    .emptycard {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2);
        padding: var(--space-4);
        border-radius: var(--radius-m);
        background: var(--card);
        text-align: center;
    }
    .emptycard p {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .snaplist,
    .loglist {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .snapcard {
        display: flex;
        flex-direction: column;
        padding: var(--space-3) var(--space-3);
        border-radius: var(--radius-m);
        background: var(--card);
        border: 1.5px solid transparent;
    }
    .snapcard.selected {
        border-color: var(--accent);
    }
    .snapbtn {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
    }
    .snaptop {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        font-size: var(--text-xs);
    }
    .size,
    .summary,
    .muted {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .diffbox {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        margin-top: var(--space-2);
        padding-top: var(--space-2);
        border-top: 1px solid var(--sep);
    }
    .difflist {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        max-height: 220px;
        overflow-y: auto;
    }
    .diffline {
        display: flex;
        align-items: baseline;
        gap: var(--space-1);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .diffline .sym {
        font-weight: var(--bold);
        width: 12px;
        text-align: center;
        flex: none;
    }
    .diffline.add .sym {
        color: var(--ok);
    }
    .diffline.remove .sym {
        color: var(--warn);
    }
    .diffline.change .sym {
        color: var(--accent-text);
    }
    .restoreact,
    .confirmbtns {
        display: flex;
        gap: var(--space-2);
        justify-content: flex-end;
    }
    .confirmrestore {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .logrow {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-s);
        background: var(--card);
    }
    .logsum {
        font-size: var(--text-s);
    }
    .logmeta {
        font-size: var(--text-xs);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
</style>
