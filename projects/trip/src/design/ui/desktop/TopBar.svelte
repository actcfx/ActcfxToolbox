<script lang="ts">
    import Button from "../Button.svelte";
    import IconButton from "../IconButton.svelte";
    import NavBar from "../NavBar.svelte";
    import { ic } from "../../icons";

    // 電腦的頂欄：左邊返回、行程名稱、同步點和頭像；中間換頁（NavBar）；右邊復原、重做、主題、共用
    let {
        title,
        members,
        tabs,
        onTheme,
    }: {
        title: string;
        members: { name: string; color: string }[];
        tabs: { label: string; icon: string; iconOn?: string; on: boolean; pick: () => void }[];
        onTheme?: (e?: MouseEvent) => void;
    } = $props();
    let themeTurn = $state(0);
</script>

<header class="top">
    <div class="left">
        <IconButton icon={ic.back} label="回到行程清單" />
        <h1>{title}</h1>
        <div class="presence" aria-label="同步狀態和成員">
            <span class="dot" role="img" aria-label="已同步" title="已同步"></span>
            {#each members as m (m.name)}<span class="avatar" style:background={m.color}><span class="t">{m.name}</span></span>{/each}
        </div>
    </div>
    <NavBar items={tabs} />
    <div class="right">
        <IconButton icon={ic.undo} label="復原" />
        <IconButton icon={ic.redo} label="重做" />
        <!-- 深淺切換：每按一次圖示往右轉 180 度（和擴散的動畫一起） -->
        <IconButton icon={ic.theme} label="切換主題" turn={themeTurn} onclick={(e) => ((themeTurn += 180), onTheme?.(e))} />
        <span class="gap"></span>
        <Button label="共用" icon={ic.share} />
    </div>
</header>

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
    h1 {
        margin: 0 8px 0 0;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 17px;
        font-weight: var(--bold);
        line-height: 1.3;
    }
    .presence {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
    }
    .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--ok);
    }
    /* 人頭的字不能選取 */
    .avatar {
        -webkit-user-select: none;
        user-select: none;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        color: #ffffff;
        font-size: 11px;
        font-weight: var(--bold);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .gap {
        width: 8px;
    }
</style>
