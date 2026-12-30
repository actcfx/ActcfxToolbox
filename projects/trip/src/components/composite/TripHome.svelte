<script lang="ts">
    import { Button, IconButton, ListRow, TopBar } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { channelBadge, type AppVersionInfo } from "@toolbox/shared/appVersion";
    import { formatDateRange } from "../../lib/time";
    import type { TripEntry } from "../../lib/trips";
    import FloatingActions from "./FloatingActions.svelte";

    // 旅攜歸的首頁：這台裝置上的旅程，最近打開的在最前面。點一份就打開，也可以建立或從這台裝置移除（不影響雲端）。
    // 建立旅程的表單由外層打開（onNew），內容是 TripForm。
    let {
        phone = false,
        covered = false,
        entries,
        channel,
        versionTag,
        onOpen,
        onNew,
        onSample,
        onDelete,
    }: {
        phone?: boolean;
        /** 建立旅程的表單蓋住頁面：黃色按鈕變成灰色 */
        covered?: boolean;
        entries: TripEntry[];
        channel?: AppVersionInfo["channel"];
        versionTag?: string;
        onOpen: (localId: string) => Promise<void>;
        onNew: () => void;
        onSample: () => Promise<void>;
        onDelete: (localId: string) => Promise<void>;
    } = $props();

    let busy = $state(false);
    let confirmId = $state("");

    const nameOf = (e: TripEntry) => e.title || "未命名旅程";

    function tagOf(e: TripEntry) {
        if (!e.key) return { label: "本機", bg: "var(--tag-other)" };
        return e.role === "view" ? { label: "唯讀", bg: "var(--tag-other)" } : { label: "雲端共用", bg: "var(--tag-booked)" };
    }

    // 一次只做一件事：做完之前，其他操作沒有反應
    async function run(action: () => Promise<void>) {
        if (busy) return;
        busy = true;
        try {
            await action();
        } finally {
            busy = false;
        }
    }

    function remove(localId: string) {
        confirmId = "";
        return run(() => onDelete(localId));
    }
</script>

<div class="home" class:phone class:covered>
    <TopBar title="旅攜歸" {phone} badge={channel ? channelBadge(channel) : ""} badgeTitle={versionTag}>
        {#snippet leading()}
            <IconButton icon={ic.back} label="回到工具箱首頁" size={phone ? "lg" : "md"} href="/" />
        {/snippet}
    </TopBar>

    <main>
        <div class="content">
            {#if entries.length}
                <div class="head">
                    <h2>旅程</h2>
                    {#if !phone}<Button size="sm" label="＋ 新旅程" onclick={onNew} />{/if}
                </div>
                <ul class="cards">
                    {#each entries as e (e.localId)}
                        <li>
                            <ListRow title={nameOf(e)} sub={formatDateRange(e.start, e.end) || "未設定日期"} tags={[tagOf(e)]} onclick={() => void run(() => onOpen(e.localId))}>
                                {#snippet actions()}
                                    <IconButton
                                        icon={ic.trash}
                                        label="移除 {nameOf(e)}"
                                        size={phone ? "lg" : "md"}
                                        onclick={() => (confirmId = confirmId === e.localId ? "" : e.localId)}
                                    />
                                {/snippet}
                                {#if confirmId === e.localId}
                                    <div class="ask">
                                        <span>
                                            {e.key ? "只從這台裝置移除，雲端資料還在。要再打開，需要共用連結。" : "這份旅程只存在這台裝置，移除後無法復原。"}
                                        </span>
                                        <div class="buttons end">
                                            <Button variant="plain" size={phone ? "md" : "sm"} label="取消" onclick={() => (confirmId = "")} />
                                            <Button variant="soft" tone="warn" size={phone ? "md" : "sm"} label="移除旅程" disabled={busy} onclick={() => void remove(e.localId)} />
                                        </div>
                                    </div>
                                {/if}
                            </ListRow>
                        </li>
                    {/each}
                </ul>
                {#if phone}
                    <FloatingActions tabbar={false}><Button variant="floating" size="lg" label="＋ 新旅程" onclick={onNew} /></FloatingActions>
                {/if}
            {:else}
                <div class="empty">
                    <h2>還沒有旅程</h2>
                    <div class="buttons">
                        <Button variant="soft" size={phone ? "lg" : "md"} label="範例" disabled={busy} onclick={() => void run(onSample)} />
                        <Button size={phone ? "lg" : "md"} label="建立" disabled={busy} onclick={onNew} />
                    </div>
                </div>
            {/if}
        </div>
    </main>
</div>

<style>
    .home {
        height: 100%;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: calc(var(--space-3) + env(safe-area-inset-top)) var(--space-3) var(--space-3);
        overflow: hidden;
        background: var(--bg);
        color: var(--ink);
    }
    /* 和 Phone.svelte、Desktop.svelte 一樣：蓋住時頁面上的黃色按鈕變成灰色 */
    .home.covered :global(:is(.btn.primary, .btn.floating)) {
        background: var(--sub-hover);
        color: var(--ink);
    }
    .phone {
        gap: 0;
        padding: env(safe-area-inset-top) 0 0;
    }
    main {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
    }
    .content {
        width: 100%;
        max-width: 640px;
        min-height: 100%;
        margin: 0 auto;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: var(--space-6) 0;
    }
    .phone .content {
        padding: var(--space-4) var(--space-4) calc(var(--space-6) + env(safe-area-inset-bottom));
    }
    .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
    }
    h2 {
        margin: 0;
        font-size: var(--text-h2);
        line-height: var(--line-h2);
        font-weight: var(--bold);
    }
    /* 每份旅程是一張獨立的卡片：ListRow 各自放在 li 裡，四個角才都是大圓角 */
    .cards {
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .ask {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .buttons {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: var(--space-2);
    }
    .buttons.end {
        justify-content: flex-end;
    }
    .empty {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-4);
    }
</style>
