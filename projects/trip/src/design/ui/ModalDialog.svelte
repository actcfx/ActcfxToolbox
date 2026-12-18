<script lang="ts">
    import type { Snippet } from "svelte";
    import { fade } from "svelte/transition";
    import { IconButton } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";

    // 桌面版置中對話框容器：點擊暗處遮罩或按 Escape 關閉；手機版對應改用 @toolbox/shared/ui/phone 的 BottomSheet。
    let {
        title,
        width = "480px",
        onclose,
        children,
    }: {
        title: string;
        width?: string;
        onclose: () => void;
        children: Snippet;
    } = $props();

    $effect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                onclose();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" transition:fade={{ duration: 160 }} onclick={(e) => e.target === e.currentTarget && onclose()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-label={title} data-modal="true" style:width>
        <div class="head">
            <h2>{title}</h2>
            <IconButton icon={ic.close} label="關閉" size="sm" filled onclick={onclose} />
        </div>
        <div class="body">
            {@render children()}
        </div>
    </div>
</div>

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 30;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: var(--scrim);
    }
    .dialog {
        max-width: 100%;
        max-height: calc(100dvh - 48px);
        display: flex;
        flex-direction: column;
        border-radius: 16px;
        background: var(--panel);
        color: var(--ink);
        box-shadow: var(--pop-shadow);
        overflow: hidden;
        animation: modal-in 0.24s var(--ease);
    }
    @keyframes modal-in {
        from {
            opacity: 0;
            transform: scale(0.96) translateY(8px);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .dialog {
            animation: none;
        }
    }
    .head {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 18px 12px 20px;
    }
    .head h2 {
        margin: 0;
        font-size: 18px;
        font-weight: var(--bold);
    }
    .body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 4px 20px 20px;
    }
</style>
