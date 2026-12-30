<script lang="ts">
    import { underWhite } from "../../ui/contrast";
    import { initial } from "../../ui/initial";

    // 成員頭像與同步狀態點：可顯示單一成員或含同步狀態點的成員清單。
    // name 給完整的名稱，圓圈裡只顯示第一個字；滑鼠停留時顯示完整的名稱。
    // color 是成員存的顏色；白字的對比不夠時，圓圈的底色顯示得比較深。
    type Status = "local" | "connecting" | "connected" | "offline" | "denied";

    interface MemberItem {
        id?: string | number;
        name: string;
        color: string;
        title?: string;
    }

    let {
        name = "",
        color = "",
        members,
        synced = false,
        status,
        phone = false,
    }: {
        name?: string;
        color?: string;
        members?: MemberItem[];
        synced?: boolean;
        status?: Status;
        phone?: boolean;
    } = $props();

    const STATUS_LABEL: Record<Status, string> = {
        local: "僅儲存在這台裝置",
        connecting: "連線同步中",
        connected: "已同步",
        offline: "離線，變更暫存於本機",
        denied: "連結權限無效",
    };

    const dotStatus = $derived<Status | undefined>(status ?? (synced ? "connected" : undefined));
    const dotLabel = $derived(dotStatus ? STATUS_LABEL[dotStatus] : "");
</script>

{#snippet statusDot()}
    {#if dotStatus}
        <span class="dot {dotStatus}" role="img" aria-label={dotLabel} title={dotLabel}></span>
    {/if}
{/snippet}

{#if members}
    <div class="presence" class:phone aria-label="同步狀態和成員">
        {@render statusDot()}
        {#each members as m, i (m.id ?? `${i}:${m.name}`)}
            <span class="avatar" style:background={underWhite(m.color)} title={m.title ?? m.name}><span class="face">{initial(m.name)}</span></span>
        {/each}
    </div>
{:else}
    <span class="presence single">
        {@render statusDot()}
        <span class="avatar" style:background={underWhite(color)} title={name}><span class="face">{initial(name)}</span></span>
    </span>
{/if}

<style>
    .presence {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        flex: none;
    }
    .presence.phone {
        gap: var(--space-1);
    }
    .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        corner-shape: round;
        flex: none;
        background: var(--ok);
    }
    .dot.local {
        background: var(--sep);
    }
    .dot.connecting {
        background: var(--accent);
        animation: dot-pulse 1.2s ease-in-out infinite;
    }
    .dot.offline {
        background: var(--ink2);
    }
    .dot.denied {
        background: var(--warn);
    }
    @keyframes dot-pulse {
        0%, 100% {
            opacity: 1;
        }
        50% {
            opacity: 0.4;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .dot.connecting {
            animation: none;
        }
    }
    /* 人頭的字不能選取 */
    .avatar {
        -webkit-user-select: none;
        user-select: none;
        --size: 20px;
        position: relative;
        flex: none;
        width: var(--size);
        height: var(--size);
        border-radius: 50%;
        corner-shape: round;
        color: #ffffff;
        font-size: calc(var(--size) / 2);
        font-weight: var(--bold);
    }
    /* 字置中：字的框切到字的大小，先把基準線放在圓心（整數的位置），再往下移一半的高度。
       用 flex 置中時，基準線會落在 13.65px，Chromium 會進位成 14px，字就偏下 */
    .face {
        position: absolute;
        left: 50%;
        bottom: 50%;
        transform: translate(-50%, 50%);
        white-space: nowrap;
        text-box: trim-both cap alphabetic;
    }
</style>
