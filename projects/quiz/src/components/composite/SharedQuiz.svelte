<script lang="ts">
    import { untrack } from "svelte";
    import { Button, IconButton, ThemeToggle, TopBar } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { parseQuiz } from "../../lib/quiz";
    import { loadShared } from "../../lib/share";
    import QuizSummary from "./QuizSummary.svelte";

    // 打開分享連結：先看題目的摘要，按「加入並作答」才存進這台裝置。已經有同一份題目時，直接打開（onfound）。
    let { code, phone, onadd, onfound, onback }: { code: string; phone: boolean; onadd: (title: string, source: string) => boolean; onfound: (source: string) => boolean; onback: () => void } = $props();
    let source = $state<string | null>();
    let full = $state(false);
    let failed = $state(false);
    const quiz = $derived(source ? parseQuiz(source) : null);
    async function load() {
        failed = false;
        try {
            const text = await loadShared(code);
            if (!text || !onfound(text)) source = text;
        } catch {
            failed = true;
        }
    }
    $effect(() => {
        void code;
        untrack(load);
    });
</script>

<div class="head">
    <TopBar title="題目練習" {phone}>
        {#snippet leading()}<IconButton icon={ic.back} label="回到題目清單" onclick={onback} size={phone ? "lg" : "md"} />{/snippet}
        {#snippet actions()}<ThemeToggle size={phone ? "lg" : "sm"} />{/snippet}
    </TopBar>
</div>
{#if source !== undefined || failed}
    <div class="content page-in">
        <section>
            {#if quiz}
                <QuizSummary {quiz} />
                {#if full}<p class="warn" role="alert">這個瀏覽器的儲存空間不夠，不能加入題目。</p>{/if}
                <div class="end"><Button label="加入並作答" size={phone ? "lg" : "md"} onclick={() => (full = !onadd(quiz.title || "未命名題目", source!))} /></div>
            {:else if failed}
                <p class="gone">無法讀取題目</p>
                <div class="end"><Button label="再試一次" size={phone ? "lg" : "md"} onclick={load} /></div>
            {:else}
                <p class="gone">這個連結已經失效</p>
                <div class="end"><Button label="回到題目清單" variant="soft" size={phone ? "lg" : "md"} onclick={onback} /></div>
            {/if}
        </section>
    </div>
{/if}

<style>
    .head {
        box-sizing: border-box;
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) 0;
    }
    .content {
        box-sizing: border-box;
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) var(--space-16);
    }
    section {
        --name-size: var(--text-l);
        --name-line: var(--line-l);
        display: grid;
        gap: var(--space-1);
        padding: var(--space-5);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    p {
        margin: 0;
    }
    .gone {
        font-size: var(--text-l);
        line-height: var(--line-l);
        font-weight: var(--bold);
    }
    .warn {
        color: var(--warn);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-weight: var(--bold);
    }
    .end {
        display: flex;
        justify-content: flex-end;
        margin-top: var(--space-3);
    }
    :global(.phone) .head {
        padding: 0;
    }
    :global(.phone) .content {
        padding: var(--space-2) var(--space-4) var(--space-16);
    }
    :global(.phone) section {
        padding: var(--space-4);
    }
</style>
