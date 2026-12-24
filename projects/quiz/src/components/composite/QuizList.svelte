<script lang="ts">
    import { Button, IconButton, ListRow, ThemeToggle, TopBar } from "@toolbox/shared/ui";
    import { ModalDialog } from "@toolbox/shared/ui/desktop";
    import { BottomSheet } from "@toolbox/shared/ui/phone";
    import { ic } from "@toolbox/shared/icons";
    import { reflow } from "@toolbox/shared/ui/motion";
    import ImportForm from "./ImportForm.svelte";
    import ShareForm from "./ShareForm.svelte";

    // 題目清單：每一份題目一列，右邊是作答進度。沒有題目時，直接顯示匯入表單。
    export type Item = { id: string; title: string; source: string; added: string; done: number; total: number };
    let { items, phone, onopen, onadd, ondelete, onsample, share }: { items: Item[]; phone: boolean; onopen: (id: string) => void; onadd: (title: string, source: string) => boolean; ondelete: (id: string) => void; onsample: () => void; share?: (source: string) => Promise<string> } = $props();
    let importing = $state(false);
    let asking = $state("");
    let sharing = $state<Item | null>(null);
    const day = (iso: string) => new Date(iso).toLocaleDateString("zh-TW", { year: "numeric", month: "numeric", day: "numeric" });
    const sources = $derived(items.map((q) => q.source));
</script>

<div class="head">
    <TopBar title="題目練習" {phone}>
        {#snippet leading()}<IconButton icon={ic.home} label="回到首頁" href="/" size={phone ? "lg" : "md"} />{/snippet}
        {#snippet actions()}
            <ThemeToggle size={phone ? "lg" : "sm"} />
            {#if items.length}
                {#if phone}
                    <IconButton icon={ic.plus} label="匯入題目" size="lg" tone="primary" onclick={() => (importing = true)} />
                {:else}
                    <Button label="匯入題目" icon={ic.plus} size="sm" onclick={() => (importing = true)} />
                {/if}
            {/if}
        {/snippet}
    </TopBar>
</div>
<div class="content page-in">
    {#if items.length}
        <div class="rows">
            {#each items as q (q.id)}
                <div class="item" animate:reflow>
                    {#snippet confirm()}
                        <div class="ask">
                            <span>題目和作答都會刪除，不能復原。</span>
                            <span class="btns">
                                <Button label="取消" variant="soft" size={phone ? "lg" : "sm"} onclick={() => (asking = "")} />
                                <Button label="刪除題目" variant="soft" tone="warn" size={phone ? "lg" : "sm"} onclick={() => ondelete(q.id)} />
                            </span>
                        </div>
                    {/snippet}
                    <ListRow title={q.title} sub={day(q.added)} value="{q.done} / {q.total}" onclick={() => onopen(q.id)} children={asking === q.id ? confirm : undefined}>
                        {#snippet actions()}<IconButton icon={ic.share} label="分享「{q.title}」" size={phone ? "lg" : "sm"} onclick={() => (sharing = q)} /><IconButton icon={ic.trash} label="刪除「{q.title}」" size={phone ? "lg" : "sm"} onclick={() => (asking = asking === q.id ? "" : q.id)} />{/snippet}
                    </ListRow>
                </div>
            {/each}
        </div>
    {:else}
        <section class="empty">
            <h2>匯入題目</h2>
            <ImportForm {phone} {onadd} {onsample} />
        </section>
    {/if}
</div>

{#if importing}
    {#if phone}
        <BottomSheet label="匯入題目" onclose={() => (importing = false)}>
            <div class="sheet"><h2>匯入題目</h2><ImportForm phone {sources} {onadd} /></div>
        </BottomSheet>
    {:else}
        <ModalDialog title="匯入題目" width="600px" onclose={() => (importing = false)}><ImportForm {sources} {onadd} /></ModalDialog>
    {/if}
{/if}
{#if sharing}
    {#if phone}
        <BottomSheet label="分享題目" onclose={() => (sharing = null)}>
            <div class="sheet"><h2>分享題目</h2><ShareForm phone title={sharing.title} source={sharing.source} {share} /></div>
        </BottomSheet>
    {:else}
        <ModalDialog title="分享題目" onclose={() => (sharing = null)}><ShareForm title={sharing.title} source={sharing.source} {share} /></ModalDialog>
    {/if}
{/if}

<style>
    .head {
        position: sticky;
        top: 0;
        z-index: 10;
        box-sizing: border-box;
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) 0;
        background: var(--bg);
    }
    .content {
        box-sizing: border-box;
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) var(--space-16);
    }
    .rows {
        --row-bg: var(--fill);
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-row);
        padding: var(--space-3);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    /* reflow 要包一層；第一列和最後一列的大圓角改由這裡決定 */
    .item:not(:first-child) :global(.lr) {
        border-top-left-radius: var(--radius-xs);
        border-top-right-radius: var(--radius-xs);
    }
    .item:not(:last-child) :global(.lr) {
        border-bottom-left-radius: var(--radius-xs);
        border-bottom-right-radius: var(--radius-xs);
    }
    .ask {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        color: var(--warn);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .btns {
        display: flex;
        gap: var(--space-2);
    }
    .empty {
        padding: var(--space-5);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    h2 {
        margin: 0 0 var(--space-3);
        font-size: var(--text-l);
        line-height: var(--line-l);
        font-weight: var(--bold);
    }
    .sheet {
        padding: var(--space-1) var(--space-4) var(--space-4);
    }
    :global(.phone) .head {
        padding: 0;
    }
    :global(.phone) .content {
        padding: var(--space-2) var(--space-4) var(--space-16);
    }
    :global(.phone) .rows {
        padding: 0;
        border-radius: 0;
        background: transparent;
    }
    :global(.phone) .empty {
        padding: var(--space-4);
    }
</style>
