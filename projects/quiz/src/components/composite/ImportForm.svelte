<script lang="ts">
    import { Button, Icon, TextField } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { parseQuiz, type QuestionType } from "../../lib/quiz";
    import { canGrade } from "../../lib/grade";
    import { TYPE_NAME } from "../../lib/export";
    import { copyText } from "../../lib/copy";
    import { WRITE_GUIDE } from "../../lib/guide";

    // 匯入題目：貼上文字或選擇 .md 檔，馬上顯示題數和提醒。放在對話框、底部面板，或沒有題目時的頁面上。
    let { phone = false, sources = [], onadd, onsample }: { phone?: boolean; sources?: string[]; onadd: (title: string, source: string) => boolean; onsample?: () => void } = $props();
    const uid = $props.id();
    let text = $state("");
    let copied = $state("");
    let failed = $state("");
    let file: HTMLInputElement;
    let timer = 0;
    const quiz = $derived(text.trim() ? parseQuiz(text) : null);
    const counts = $derived(
        quiz ? (Object.keys(TYPE_NAME) as QuestionType[]).map((t) => [TYPE_NAME[t], quiz.questions.filter((q) => q.type === t).length] as const).filter(([, n]) => n) : [],
    );
    const gradable = $derived(quiz?.questions.filter(canGrade).length ?? 0);
    const warnings = $derived([...(quiz?.warnings ?? []), ...(quiz && sources.includes(text) ? ["清單裡已經有一份相同的題目。"] : [])]);

    async function pickFile() {
        const f = file.files?.[0];
        file.value = "";
        if (!f) return;
        failed = "";
        if (f.size > 1_000_000) failed = "檔案超過 1 MB，請選擇比較小的檔案。";
        else text = await f.text();
    }
    function add() {
        if (quiz) failed = onadd(quiz.title || "未命名題目", text) ? "" : "這個瀏覽器的儲存空間不夠，不能加入題目。";
    }
    async function guide() {
        copied = (await copyText(WRITE_GUIDE)) ? "已複製" : "無法複製";
        clearTimeout(timer);
        timer = window.setTimeout(() => (copied = ""), 2000);
    }
</script>

<div class="form" class:onpanel={!phone}>
    <div class="tools">
        <Button label="選擇 .md 檔" variant="soft" size={phone ? "lg" : "md"} onclick={() => file.click()} />
        <Button label={copied || "複製出題說明"} icon={ic.copy} variant="soft" size={phone ? "lg" : "md"} onclick={guide} />
        <input bind:this={file} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" aria-label="選擇 .md 檔" tabindex="-1" onchange={pickFile} />
    </div>
    <TextField id="{uid}-text" type="textarea" rows={phone ? 7 : 10} label="題目內容" placeholder="貼上 Markdown 題目" {phone} bind:value={text} oninput={() => (failed = "")} />
    {#if quiz || failed}
        <div class="result" role="status">
            {#if quiz?.questions.length}
                <p class="name">{quiz.title || "未命名題目"}</p>
                <p class="sum">共 {quiz.questions.length} 題：{counts.map(([name, n]) => `${name} ${n}`).join("、")}</p>
                <p class="sum">{gradable ? `可以自動批改 ${gradable} 題` : "沒有附答案，不能自動批改"}</p>
            {/if}
            {#each failed ? [failed] : warnings as w, i (i)}
                <p class="warn"><span class="ico"><Icon d={ic.warn} size={16} /></span>{w}</p>
            {/each}
        </div>
    {/if}
    <div class="end">
        {#if onsample}<Button label="使用範例題目" variant="soft" size={phone ? "lg" : "md"} onclick={onsample} />{/if}
        <Button label="加入並作答" size={phone ? "lg" : "md"} disabled={!quiz?.questions.length} onclick={add} />
    </div>
</div>

<style>
    .form {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-3);
    }
    /* 放在區塊或對話框上：欄位用卡片的底色 */
    .onpanel {
        --field-bg: var(--fill);
    }
    .tools,
    .end {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
    }
    .end {
        justify-content: flex-end;
    }
    input {
        display: none;
    }
    .result {
        display: grid;
        gap: var(--space-1);
    }
    p {
        margin: 0;
        overflow-wrap: anywhere;
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .name {
        font-size: var(--text-m);
        line-height: var(--line-m);
        font-weight: var(--bold);
    }
    .sum {
        color: var(--ink2);
    }
    .warn {
        display: flex;
        gap: var(--space-2);
        color: var(--warn);
        font-weight: var(--bold);
    }
    .ico {
        flex: none;
        display: flex;
        align-items: center;
        height: var(--line-s);
    }
</style>
