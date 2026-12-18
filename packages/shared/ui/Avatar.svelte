<script lang="ts">
    // 成員頭像與同步狀態點：可顯示單一成員或含已同步綠點的成員清單。
    let {
        name = "",
        color = "",
        members,
        synced = false,
        phone = false,
    }: {
        name?: string;
        color?: string;
        members?: { name: string; color: string }[];
        synced?: boolean;
        phone?: boolean;
    } = $props();
</script>

{#if members}
    <div class="presence" class:phone aria-label="同步狀態和成員">
        {#if synced}<span class="dot" role="img" aria-label="已同步" title="已同步"></span>{/if}
        {#each members as m (m.name)}<span class="avatar" style:background={m.color}><span class="t">{m.name}</span></span>{/each}
    </div>
{:else}
    <span class="presence single">
        {#if synced}<span class="dot" role="img" aria-label="已同步" title="已同步"></span>{/if}
        <span class="avatar" style:background={color}><span class="t">{name}</span></span>
    </span>
{/if}

<style>
    .presence {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: none;
    }
    .presence.phone {
        gap: 5px;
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
</style>
