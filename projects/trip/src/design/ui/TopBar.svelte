<script lang="ts">
    import { Avatar, Button, IconButton, NavBar, Tag } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { channelBadge, type AppVersionInfo } from "@toolbox/shared/appVersion";
    import type { SyncStatus } from "../../lib/store.svelte";

    // 頂欄：左邊返回、行程名稱、同步點和頭像（唯讀模式另顯示「唯讀」標籤）；右邊復原、重做、共用。
    //   電腦（預設）：三欄圓角面板（56px），中間放換頁導航欄（NavBar），右邊加主題切換（180 度旋轉）與文字共用按鈕。
    //   手機（phone = true）：精簡高度（52px），大圖示按鈕（lg）與純圖示黃底共用（右留 18px 與左邊對齊），換頁在下方膠囊。
    let {
        title,
        members,
        tabs = [],
        onTheme,
        canUndo = true,
        canRedo = true,
        onUndo,
        onRedo,
        syncStatus,
        readonly = false,
        onBack,
        onShare,
        channel,
        versionTag,
        phone = false,
    }: {
        title: string;
        members: { id?: string | number; name: string; color: string; title?: string }[];
        tabs?: { label: string; icon: string; iconOn?: string; on: boolean; pick: () => void }[];
        onTheme?: (e?: MouseEvent) => void;
        canUndo?: boolean;
        canRedo?: boolean;
        onUndo?: () => void;
        onRedo?: () => void;
        syncStatus?: SyncStatus;
        readonly?: boolean;
        onBack?: () => void;
        onShare?: () => void;
        channel?: AppVersionInfo["channel"];
        versionTag?: string;
        phone?: boolean;
    } = $props();
    let themeTurn = $state(0);
    const chBadge = $derived(channel ? channelBadge(channel) : "");
</script>

{#if phone}
    <header class="bar" aria-label="頂欄">
        <IconButton icon={ic.back} label="回到行程清單" size="lg" onclick={onBack} />
        <h1>{title}</h1>
        {#if onShare}
            <button type="button" class="presencebtn" aria-label="同步狀態與共用設定" onclick={onShare}>
                <Avatar {members} status={syncStatus} synced={syncStatus === undefined} phone />
            </button>
        {:else}
            <Avatar {members} status={syncStatus} synced={syncStatus === undefined} phone />
        {/if}
        {#if readonly}<Tag label="唯讀" bg="var(--tag-other)" size="sm" />{/if}
        <span class="grow"></span>
        {#if !readonly}
            <IconButton icon={ic.undo} label="復原" size="lg" disabled={onUndo ? !canUndo : false} onclick={onUndo} />
            <IconButton icon={ic.redo} label="重做" size="lg" disabled={onRedo ? !canRedo : false} onclick={onRedo} />
        {/if}
        <IconButton icon={ic.share} label="共用" size="lg" tone="primary" onclick={onShare} />
    </header>
{:else}
    <header class="top">
        <div class="left">
            <IconButton icon={ic.back} label="回到行程清單" onclick={onBack} />
            <h1>{title}</h1>
            {#if chBadge}
                <span class="chmark" title={versionTag} aria-label={versionTag}>{chBadge}</span>
            {/if}
            {#if onShare}
                <button type="button" class="presencebtn" aria-label="同步狀態與共用設定" onclick={onShare}>
                    <Avatar {members} status={syncStatus} synced={syncStatus === undefined} />
                </button>
            {:else}
                <Avatar {members} status={syncStatus} synced={syncStatus === undefined} />
            {/if}
            {#if readonly}<Tag label="唯讀" bg="var(--tag-other)" size="sm" />{/if}
        </div>
        <NavBar items={tabs} />
        <div class="right">
            {#if !readonly}
                <IconButton icon={ic.undo} label="復原" disabled={onUndo ? !canUndo : false} onclick={onUndo} />
                <IconButton icon={ic.redo} label="重做" disabled={onRedo ? !canRedo : false} onclick={onRedo} />
            {/if}
            <!-- 深淺切換：每按一次圖示往右轉 180 度（和擴散的動畫一起） -->
            <IconButton icon={ic.theme} label="切換主題" turn={themeTurn} onclick={(e) => ((themeTurn += 180), onTheme?.(e))} />
            <span class="gap"></span>
            <Button label="共用" icon={ic.share} onclick={onShare} />
        </div>
    </header>
{/if}

<style>
    .top {
        height: 56px;
        flex: none;
        box-sizing: border-box;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
        align-items: center;
        gap: 16px;
        padding: 0 12px 0 6px;
        border-radius: 14px;
        background: var(--panel);
    }
    .bar {
        height: 52px;
        flex: none;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 0 18px 0 6px;
    }
    .left,
    .right {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
    }
    .right {
        justify-content: flex-end;
    }
    .presencebtn {
        display: inline-flex;
        align-items: center;
        border: 0;
        padding: 4px 6px;
        border-radius: 999px;
        background: transparent;
        cursor: pointer;
        flex: none;
        transition: background-color 0.15s var(--ease);
    }
    @media (hover: hover) {
        .presencebtn:hover {
            background: var(--sub);
        }
    }
    .presencebtn:active {
        background: var(--sub-press);
    }
    h1 {
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 17px;
        font-weight: var(--bold);
        line-height: 1.3;
    }
    .top h1 {
        margin: 0 4px 0 0;
    }
    .chmark {
        flex: none;
        font-size: 17px;
        font-weight: var(--bold);
        line-height: 1;
        color: var(--ink2);
        user-select: none;
        margin: 0 4px 0 0;
    }
    .bar h1 {
        margin: 0;
        flex: 0 1 auto;
    }
    .bar :global(.presence) {
        margin-left: 2px;
    }
    .gap {
        width: 8px;
    }
    .grow {
        flex: 1;
    }
</style>
