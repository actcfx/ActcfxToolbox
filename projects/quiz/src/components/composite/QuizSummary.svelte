<script lang="ts">
    import { TYPE_NAME } from "../../lib/export";
    import { canGrade } from "../../lib/grade";
    import type { QuestionType, Quiz } from "../../lib/quiz";

    // 一份題目的摘要：名稱、每種題型的題數、可以自動批改的題數。匯入和打開分享連結時使用。
    let { quiz }: { quiz: Quiz } = $props();
    const counts = $derived((Object.keys(TYPE_NAME) as QuestionType[]).map((t) => [TYPE_NAME[t], quiz.questions.filter((q) => q.type === t).length] as const).filter(([, n]) => n));
    const gradable = $derived(quiz.questions.filter(canGrade).length);
</script>

<p class="name">{quiz.title || "未命名題目"}</p>
<p class="sum">共 {quiz.questions.length} 題：{counts.map(([name, n]) => `${name} ${n}`).join("、")}</p>
<p class="sum">{gradable ? `可以自動批改 ${gradable} 題` : "沒有附答案，不能自動批改"}</p>

<style>
    p {
        margin: 0;
        overflow-wrap: anywhere;
    }
    .name {
        font-size: var(--name-size, var(--text-m));
        line-height: var(--name-line, var(--line-m));
        font-weight: var(--bold);
    }
    .sum {
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
</style>
