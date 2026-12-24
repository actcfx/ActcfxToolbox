<script lang="ts">
    // 成員頭像與同步狀態點：可顯示單一成員或含同步狀態點的成員清單。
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
            <span class="avatar" style:background={m.color} title={m.title ?? m.name}><span class="t">{m.name}</span></span>
        {/each}
    </div>
{:else}
    <span class="presence single">
        {@render statusDot()}
        <span class="avatar" style:background={color} title={name}><span class="t">{name}</span></span>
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
        width: 20px;
        height: 20px;
        border-radius: 50%;
        corner-shape: round;
        color: #ffffff;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
</style>
