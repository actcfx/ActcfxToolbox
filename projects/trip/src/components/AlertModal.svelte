<script lang="ts">
    import type { TripAlert } from "../lib/alerts";

    let { alert, more, ondismiss, onearly }: { alert: TripAlert; more: number; ondismiss: (a: TripAlert) => void; onearly: (a: TripAlert) => void } = $props();
    const icon: Record<string, string> = { ending: "⏳", leave: "🚶", start: "📍", reminder: "🔔", checkout: "🧳", late: "⚠️" };
</script>

<div class="toast card k-{alert.kind}" role="alertdialog" aria-live="assertive" aria-label={alert.title}>
    <div class="head">
        <span class="ic" aria-hidden="true">{icon[alert.kind]}</span>
        <strong class="grow">{alert.title}</strong>
        {#if more > 0}<span class="chip">還有 {more} 則</span>{/if}
    </div>
    {#if alert.body}<p class="body small">{alert.body}</p>{/if}
    <div class="row end">
        {#if alert.offerEarly}<button onclick={() => onearly(alert)}>提早結束？看看加碼</button>{/if}
        <button class="primary" onclick={() => ondismiss(alert)}>知道了</button>
    </div>
</div>

<style>
    .toast {
        position: fixed;
        z-index: 40;
        left: 50%;
        transform: translateX(-50%);
        top: calc(12px + var(--safe-top));
        width: min(440px, calc(100% - 24px));
        padding: 12px 14px;
        box-shadow: var(--shadow);
        background: var(--panel);
        border: 1px solid var(--sep);
        display: grid;
        gap: 6px;
        animation: drop 0.25s ease-out;
    }
    .k-late {
        border-color: var(--bad);
    }
    .k-leave {
        border-color: var(--accent);
    }
    .head {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .ic {
        font-size: 1.3rem;
    }
    .body {
        white-space: pre-line;
        margin: 0;
        color: var(--ink2);
    }
    .end {
        justify-content: flex-end;
    }
    @keyframes drop {
        from {
            transform: translate(-50%, -20px);
            opacity: 0;
        }
    }
</style>
