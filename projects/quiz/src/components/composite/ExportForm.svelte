<script lang="ts">
    import { Button, Segmented } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import type { Answers } from "../../lib/answers";
    import { copyText } from "@toolbox/shared/ui/copy";
    import { exportMarkdown } from "../../lib/export";
    import { needsCheck } from "../../lib/grade";
    import type { Quiz } from "../../lib/quiz";

    // 匯出：把題目、作答和給 AI 的說明複製起來，或下載成 .md 檔。批改後可以只匯出需要 AI 檢查的題目。
    let { quiz, title, answers, graded = false, phone = false }: { quiz: Quiz; title: string; answers: Answers; graded?: boolean; phone?: boolean } = $props();
    const check = $derived(quiz.questions.filter((q) => needsCheck(q, answers[q.id])).length);
    // svelte-ignore state_referenced_locally 每次打開都是新的元件
    let only = $state(graded && check > 0);
    let result = $state("");
    const text = () => exportMarkdown(quiz, answers, { graded, only });
    async function copy() {
        result = (await copyText(text())) ? "已複製" : "無法複製";
    }
    function download() {
        const url = URL.createObjectURL(new Blob([text()], { type: "text/markdown" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `${title.replace(/[\\/:*?"<>|]+/g, " ").trim()} 作答.md`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
</script>

<div class="form">
    {#if graded && check}
        <Segmented options={[{ label: `需要檢查的 ${check} 題`, on: only, pick: () => (only = true) }, { label: `全部 ${quiz.questions.length} 題`, on: !only, pick: () => (only = false) }]} />
    {/if}
    <div class="end">
        <Button label="下載 .md 檔" variant="soft" size={phone ? "lg" : "md"} onclick={download} />
        <Button label={result || "複製"} icon={ic.copy} size={phone ? "lg" : "md"} onclick={copy} />
    </div>
</div>

<style>
    .form {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-3);
    }
    .end {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--space-2);
    }
</style>
