<script lang="ts">
    import IconButton from "../IconButton.svelte";
    import { ic } from "../../icons";

    // 手機的頂欄：返回、行程名稱、同步點和頭像；右邊復原、重做、共用（換頁在下方的 TabBar）
    // 右邊留 18px：左邊「<」的圖示離邊緣 6 + 12 = 18px，右邊共用是整塊黃底，兩邊看起來才一樣
    let { title, members }: { title: string; members: { name: string; color: string }[] } = $props();
</script>

<header class="bar" aria-label="頂欄">
    <IconButton icon={ic.back} label="回到行程清單" size="lg" />
    <h1>{title}</h1>
    <div class="who" aria-label="同步狀態和成員">
        <span class="dot" role="img" aria-label="已同步" title="已同步"></span>
        {#each members as m (m.name)}<span class="avatar" style:background={m.color}><span class="t">{m.name}</span></span>{/each}
    </div>
    <span class="grow"></span>
    <IconButton icon={ic.undo} label="復原" size="lg" />
    <IconButton icon={ic.redo} label="重做" size="lg" />
    <IconButton icon={ic.share} label="共用" size="lg" tone="primary" />
</header>

<style>
    .bar {
        height: 52px;
        flex: none;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 2px;
        padding: 0 18px 0 6px;
    }
    h1 {
        margin: 0;
        min-width: 0;
        flex: 0 1 auto;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 17px;
        line-height: 1.3;
        font-weight: var(--bold);
    }
    .who {
        flex: none;
        display: flex;
        align-items: center;
        gap: 5px;
        margin-left: 6px;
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
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        font-size: 11px;
        font-weight: var(--bold);
    }
    .grow {
        flex: 1;
    }
</style>
