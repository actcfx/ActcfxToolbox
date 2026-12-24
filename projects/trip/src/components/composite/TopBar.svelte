<script lang="ts">
    import { Avatar, Button, IconButton, TopBar, Tag } from "@toolbox/shared/ui";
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

<TopBar {title} {phone} tabs={phone ? [] : tabs} badge={chBadge} badgeTitle={versionTag}>
    {#snippet leading()}
        <IconButton icon={ic.back} label="回到旅程清單" size={phone ? "lg" : "md"} onclick={onBack} />
    {/snippet}
    {#snippet status()}
        {#if onShare}
            <button type="button" class="presencebtn" aria-label="同步狀態與共用設定" onclick={onShare}>
                <Avatar {members} status={syncStatus} synced={syncStatus === undefined} {phone} />
            </button>
        {:else}
            <Avatar {members} status={syncStatus} synced={syncStatus === undefined} {phone} />
        {/if}
        {#if readonly}<Tag label="唯讀" bg="var(--tag-other)" size="sm" />{/if}
    {/snippet}
    {#snippet actions()}
        {#if !readonly}
            <IconButton icon={ic.undo} label="復原" size={phone ? "lg" : "md"} disabled={onUndo ? !canUndo : false} onclick={onUndo} />
            <IconButton icon={ic.redo} label="重做" size={phone ? "lg" : "md"} disabled={onRedo ? !canRedo : false} onclick={onRedo} />
        {/if}
        {#if phone}
            <IconButton icon={ic.share} label="共用" size="lg" tone="primary" onclick={onShare} />
        {:else}
            <IconButton icon={ic.theme} label="切換主題" turn={themeTurn} onclick={(e) => ((themeTurn += 180), onTheme?.(e))} />
            <span class="gap"></span>
            <Button label="共用" icon={ic.share} onclick={onShare} />
        {/if}
    {/snippet}
</TopBar>

<style>
    .presencebtn {
        display: inline-flex;
        align-items: center;
        border: 0;
        padding: var(--space-1) var(--space-1);
        border-radius: var(--radius-full);
        corner-shape: round;
        background: transparent;
        cursor: pointer;
        flex: none;
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .presencebtn:hover {
            background: var(--ghost-hover);
        }
    }
    .presencebtn:active {
        background: var(--ghost-press);
    }
    .gap {
        width: 8px;
    }
</style>
