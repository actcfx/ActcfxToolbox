<script lang="ts">
    import { Button, IconButton, IndexRail, ThemeToggle, TopBar } from "@toolbox/shared/ui";
    import { ModalDialog } from "@toolbox/shared/ui/desktop";
    import { BottomSheet } from "@toolbox/shared/ui/phone";
    import { ic } from "@toolbox/shared/icons";
    import { parseQuiz, type Question } from "../../lib/quiz";
    import { isAnswered, type Answer, type Answers } from "../../lib/answers";
    import { TYPE_NAME } from "../../lib/export";
    import { grade, summary, type Mark } from "../../lib/grade";
    import ExportForm from "./ExportForm.svelte";
    import QuestionBlock from "./QuestionBlock.svelte";
    import { createRenderer } from "../../lib/render";
    import { loadAnswers, saveAnswers } from "../../lib/storage";

    // 作答畫面：頂欄（標題、進度、批改）、題目和右側的題目索引。題目附有答案時可以批改，沒有附就直接匯出。
    //   source 是題目的 Markdown，quizId 用來分開保存每一份題目的答案。
    let { title, source, quizId, phone, onback }: { title: string; source: string; quizId: string; phone: boolean; onback: () => void } = $props();
    const quiz = $derived(parseQuiz(source));
    // svelte-ignore state_referenced_locally 換另一份題目時整個元件會重建
    let answers = $state<Answers>(loadAnswers(quizId));
    let saved = $state(true);
    let graded = $state(false);
    let exporting = $state(false);
    const done = $derived(quiz.questions.filter((q) => isAnswered(q, answers[q.id])).length);
    const total = $derived(quiz.questions.length);
    const rail = $derived([
        { id: "q-1", label: "題目", items: quiz.questions.map((q, i) => ({ id: `q-${i + 1}`, label: `第 ${i + 1} 題`, sub: `${TYPE_NAME[q.type]} · ${resultOf(q)}` })) },
    ]);
    function save(id: string, answer: Answer) {
        answers[id] = answer;
        saved = saveAnswers(quizId, answers);
    }
    const gradable = $derived(quiz.questions.some((q) => q.key));
    const RESULT: [Mark, string][] = [
        ["right", "答對"],
        ["differs", "和參考解答不同"],
        ["wrong", "錯誤"],
        ["none", "未作答"],
    ];
    const sum = $derived(summary(quiz.questions, answers));
    const resultOf = (q: Question) => {
        const marks = graded ? grade(q, answers[q.id]) : [];
        // 有好幾格時，顯示最需要注意的結果
        const worst = (["wrong", "none", "differs", "right"] as const).find((m) => marks.includes(m));
        if (worst) return RESULT.find(([m]) => m === worst)![1];
        return isAnswered(q, answers[q.id]) ? "已作答" : "還沒答完";
    };
    function check() {
        graded = true;
        scrollTo(0, 0);
    }
</script>

{#snippet act(label: string, icon: string, onclick: () => void, soft = false)}
    {#if phone}<IconButton {icon} {label} size="lg" tone={soft ? "default" : "primary"} {onclick} />
    {:else}<Button {label} {icon} size="sm" variant={soft ? "soft" : "primary"} {onclick} />{/if}
{/snippet}

<div class="head">
    <TopBar {title} {phone}>
        {#snippet leading()}<IconButton icon={ic.back} label="回到題目清單" onclick={onback} size={phone ? "lg" : "md"} />{/snippet}
        {#snippet status()}<span class="count" role="status" aria-label="已作答 {done} 題，共 {total} 題">{done} / {total}</span>{/snippet}
        {#snippet actions()}
            <ThemeToggle size={phone ? "lg" : "sm"} />
            {#if !gradable}
                {@render act("匯出", ic.share, () => (exporting = true))}
            {:else if graded}
                {@render act("繼續作答", ic.edit, () => (graded = false), true)}
            {:else}
                {@render act("批改", ic.check, check)}
            {/if}
        {/snippet}
    </TopBar>
</div>
<div class="content page-in">
    {#if !saved}<p class="warn" role="alert">這個瀏覽器不能儲存答案，關閉頁面前請先匯出。</p>{/if}
    {#if graded}
        <section class="score" aria-label="批改結果">
            <p class="nums" role="status">
                <span class="label">得分</span>
                {#each RESULT as [mark, label], i (mark)}{#if i}<span aria-hidden="true">/</span>{/if}<b class={mark} role="img" aria-label="{label} {sum[mark]}">{sum[mark]}</b>{/each}
            </p>
            <div class="bar" aria-hidden="true">{#each RESULT as [mark] (mark)}<span class={mark} style:flex-grow={sum[mark]}></span>{/each}</div>
            <div class="go"><Button label="匯出給 AI 檢查" icon={ic.share} size={phone ? "lg" : "md"} onclick={() => (exporting = true)} /></div>
        </section>
    {/if}
    {#if quiz.intro}<div class="intro quiz-md">{@html createRenderer().block(quiz.intro)}</div>{/if}
    {#each quiz.questions as q, i (q.id)}
        <QuestionBlock {q} n={i + 1} answer={answers[q.id]} {phone} {graded} onchange={(a) => save(q.id, a)} />
    {/each}
    {#if gradable && !graded}
        <div class="end">
            <Button label="匯出" icon={ic.share} variant="soft" size={phone ? "lg" : "md"} onclick={() => (exporting = true)} />
            <Button label="批改" icon={ic.check} size={phone ? "lg" : "md"} onclick={check} />
        </div>
    {/if}
</div>
<IndexRail groups={rail} label="題目索引" />
{#if exporting}
    {#if phone}
        <BottomSheet label="匯出作答" onclose={() => (exporting = false)}>
            <div class="sheet"><h2>匯出作答</h2><ExportForm {quiz} {title} {answers} {graded} phone /></div>
        </BottomSheet>
    {:else}
        <ModalDialog title="匯出作答" onclose={() => (exporting = false)}><ExportForm {quiz} {title} {answers} {graded} /></ModalDialog>
    {/if}
{/if}

<style>
    .head {
        position: sticky;
        top: 0;
        z-index: 10;
        box-sizing: border-box;
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) 0;
        background: var(--bg);
    }
    .content {
        box-sizing: border-box;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-3);
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) var(--space-16);
    }
    .intro {
        padding: var(--space-2) var(--space-5);
        color: var(--ink2);
    }
    .score {
        display: grid;
        gap: var(--space-1);
        padding: var(--space-5);
        border-radius: var(--radius-l);
        background: var(--panel);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }
    /* 顏色和順序都和比例條一樣；淺色模式的綠色和黃色要加深，文字才看得清楚 */
    .nums {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
        margin: 0;
        color: var(--ink2);
        font-size: var(--text-h2);
        line-height: var(--line-h2);
        font-variant-numeric: tabular-nums;
    }
    .nums .label {
        color: var(--ink);
        font-size: var(--text-l);
        font-weight: var(--bold);
    }
    .nums b {
        color: var(--num, var(--part));
        font-weight: var(--bold);
    }
    .score .right {
        --part: var(--ok);
        --num: color-mix(in srgb, var(--ok) var(--if-light, 48%) var(--if-dark, 100%), var(--ink));
    }
    .score .differs {
        --part: var(--accent-text);
    }
    .score .wrong {
        --part: var(--warn);
    }
    .score .none {
        --part: var(--accent);
        --num: color-mix(in srgb, var(--accent) var(--if-light, 46%) var(--if-dark, 100%), var(--ink));
    }
    .bar {
        display: flex;
        height: 12px;
        margin-block: var(--space-2);
        border-radius: var(--radius-full);
        corner-shape: round;
        overflow: hidden;
    }
    .bar span {
        background: var(--part);
    }
    .score .go {
        margin-top: var(--space-3);
    }
    .end {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
    }
    .sheet {
        padding: var(--space-1) var(--space-4) var(--space-4);
    }
    .sheet h2 {
        margin: 0 0 var(--space-3);
        font-size: var(--text-l);
        line-height: var(--line-l);
        font-weight: var(--bold);
    }
    .warn {
        margin: 0;
        color: var(--warn);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-weight: var(--bold);
    }
    .count {
        flex: none;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    :global(.phone) .head {
        padding: 0;
    }
    :global(.phone) .content {
        gap: var(--space-10);
        padding: var(--space-2) var(--space-4) calc(var(--space-16) + env(safe-area-inset-bottom));
    }
    :global(.phone) .intro {
        padding: 0;
        margin-bottom: calc(var(--space-4) * -1);
    }
    :global(.phone) .score {
        padding: var(--space-4);
    }
</style>
