<script lang="ts">
    // 對話框：桌面是置中的視窗，手機是從下方滑出的 sheet。按 Esc 或點背景關閉。
    import type { Snippet } from "svelte";
    import { layout } from "../lib/layout.svelte";

    let {
        title,
        onclose,
        children,
        footer,
        wide = false,
    }: { title: string; onclose: () => void; children: Snippet; footer?: Snippet; wide?: boolean } = $props();

    let box: HTMLElement;
    $effect(() => {
        const prev = document.activeElement as HTMLElement | null;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onclose();
        };
        document.addEventListener("keydown", onKey);
        box?.querySelector<HTMLElement>("input, select, textarea")?.focus({ preventScroll: true });
        // 背景不能捲動
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
            prev?.focus?.({ preventScroll: true });
        };
    });
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
    <div class="sheet" class:phone={layout.phone} class:wide role="dialog" aria-modal="true" aria-label={title} bind:this={box}>
        <header class="spread">
            <h2>{title}</h2>
            <button class="ghost icon" aria-label="關閉" onclick={onclose}>✕</button>
        </header>
        <div class="body scroll">
            {@render children()}
        </div>
        {#if footer}
            <footer>{@render footer()}</footer>
        {/if}
    </div>
</div>

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 50;
        background: rgb(0 0 0 / 35%);
        display: grid;
        place-items: center;
        padding: 16px;
        animation: fade 0.15s ease-out;
    }
    .sheet {
        background: var(--panel);
        border-radius: 16px;
        box-shadow: var(--shadow);
        width: min(560px, 100%);
        max-height: min(88dvh, 900px);
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .sheet.wide {
        width: min(860px, 100%);
    }
    .sheet.phone {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        width: 100%;
        max-height: calc(100dvh - var(--safe-top) - 24px);
        border-radius: 16px 16px 0 0;
        animation: up 0.2s ease-out;
    }
    header {
        padding: 12px 12px 8px 16px;
        border-bottom: 1px solid var(--sep2);
    }
    h2 {
        font-size: 1.05rem;
    }
    .body {
        padding: 14px 16px 16px;
        flex: 1;
    }
    footer {
        padding: 10px 16px calc(10px + var(--safe-bottom));
        border-top: 1px solid var(--sep2);
        display: flex;
        gap: 8px;
        justify-content: flex-end;
        flex-wrap: wrap;
    }
    .sheet:not(.phone) footer {
        padding-bottom: 12px;
    }
    @keyframes fade {
        from {
            opacity: 0;
        }
    }
    @keyframes up {
        from {
            transform: translateY(40px);
            opacity: 0.5;
        }
    }
</style>
