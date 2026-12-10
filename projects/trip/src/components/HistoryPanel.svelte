<script lang="ts">
    import { useTrip } from "../lib/context";
    import { diffDocs, type DiffLine } from "../lib/yaml";
    import { importPlain } from "../lib/ydoc";
    import { commit, syncStayItems } from "../lib/ops";
    import type { TripDoc } from "../lib/schema";

    const store = useTrip();
    const data = $derived(store.data!);
    const log = $derived([...store.log].reverse());
    let limit = $state(50);
    let snaps = $state<{ id: number; at: number; size: number; summary: string }[]>([]);
    let loading = $state(false);
    let preview = $state<{ id: number; at: number; doc: TripDoc; diff: DiffLine[] } | undefined>();
    let err = $state("");

    const fmt = (t: string | number) =>
        new Intl.DateTimeFormat("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));

    async function loadSnaps() {
        loading = true;
        err = "";
        try {
            snaps = await store.snapshots();
            if (!snaps.length) err = "還沒有快照。共用的行程每 10 分鐘（有修改時）會存一次。";
        } catch {
            err = "讀取失敗，請確認網路連線。";
        } finally {
            loading = false;
        }
    }

    async function open(s: { id: number; at: number }) {
        const doc = await store.snapshotDoc(s.id);
        if (!doc) return;
        preview = { id: s.id, at: s.at, doc, diff: diffDocs(data, doc) };
    }

    function restore() {
        if (!preview || store.readonly) return;
        if (!confirm(`把行程還原成 ${fmt(preview.at)} 的版本？\n這會變成一次新的修改，之後仍然可以再還原回來。`)) return;
        store.requestSnapshot();
        const doc = preview.doc;
        commit(store.doc, store.who, `還原成 ${fmt(preview.at)} 的版本`, () => importPlain(store.doc, doc));
        store.run(syncStayItems);
        preview = undefined;
    }
</script>

<div class="stack">
    <div class="section-title">變更紀錄</div>
    {#if log.length}
        <ul class="list log">
            {#each log.slice(0, limit) as l, i (i)}
                <li class="small"><span class="faint nowrap">{fmt(l.at)}</span> <strong>{l.who}</strong> {l.summary}</li>
            {/each}
        </ul>
        {#if log.length > limit}<button onclick={() => (limit += 100)}>顯示更多</button>{/if}
    {:else}
        <p class="empty">還沒有紀錄。</p>
    {/if}

    <div class="section-title">版本快照</div>
    {#if store.shared}
        <button onclick={loadSnaps} disabled={loading}>{loading ? "讀取中…" : snaps.length ? "重新整理" : "查看快照"}</button>
        {#if err}<p class="tiny faint">{err}</p>{/if}
        <ul class="list log">
            {#each snaps as s (s.id)}
                <li class="spread small">
                    <span><span class="nowrap">{fmt(s.at)}</span> <span class="faint">{s.summary}</span></span>
                    <button class="mini" onclick={() => open(s)}>預覽</button>
                </li>
            {/each}
        </ul>
        {#if preview}
            <div class="card box stack">
                <div class="spread">
                    <strong>{fmt(preview.at)} 的版本</strong>
                    <button class="ghost icon" aria-label="關閉" onclick={() => (preview = undefined)}>✕</button>
                </div>
                {#if preview.diff.length}
                    <p class="tiny muted">和目前相比（還原後會變成這樣）：</p>
                    <ul class="list">
                        {#each preview.diff as d}
                            <li class="small">{d.kind === "add" ? "＋ 加回" : d.kind === "remove" ? "－ 移除" : "～ 改回"} {d.label}</li>
                        {/each}
                    </ul>
                    {#if !store.readonly}<button class="primary" onclick={restore}>還原成這個版本</button>{/if}
                {:else}
                    <p class="small">和目前的行程相同。</p>
                {/if}
            </div>
        {/if}
    {:else}
        <p class="tiny faint">共用之後，伺服器會定時保存快照，可以預覽和還原。只在本機的行程可以用上方的「復原」。</p>
    {/if}
</div>

<style>
    .log {
        display: grid;
        gap: 4px;
        max-height: 40dvh;
        overflow: auto;
    }
    .box {
        padding: 10px;
    }
    .mini {
        font-size: 0.8rem;
        min-height: 30px;
        padding: 2px 8px;
    }
</style>
