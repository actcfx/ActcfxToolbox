<script lang="ts">
    import { untrack } from "svelte";
    import { ChoiceRow, Icon, Segmented, Tag, TextField } from "@toolbox/shared/ui";
    import type { Question } from "../../lib/quiz";
    import type { Answer } from "../../lib/answers";
    import { ic } from "@toolbox/shared/icons";
    import { grade } from "../../lib/grade";
    import { TYPE_NAME } from "../../lib/export";
    import { createRenderer } from "../../lib/render";
    import "katex/dist/katex.min.css";
    import "../../styles/markdown.css";

    // 一題：題號和題型、題目，以及依題型顯示的作答區。電腦是一個區塊，手機（外層有 .phone）直接排在頁面上。
    //   答案由外面保存：onchange 送出這一題的新答案。填空直接寫在題目裡的空格。
    //   graded：已經批改，不能修改，顯示結果和正確答案：綠色是答對，紅色是錯誤，黃色是未作答，藍色是問答和參考解答不同。
    let { q, n, answer = {}, phone = false, graded = false, onchange }: { q: Question; n: number; answer?: Answer; phone?: boolean; graded?: boolean; onchange: (a: Answer) => void } = $props();
    let preview = $state(false);
    let gaps: HTMLElement;
    const marks = $derived(graded ? grade(q, answer) : []);
    // 題目先、內文後：填空的編號才會接續
    const view = $derived.by(() => {
        const label = `第 ${n} 題`;
        const r = graded
            ? createRenderer({ values: answer.blanks, marks, keys: q.key?.blanks })
            : createRenderer({ values: untrack(() => answer.blanks), label }); // 打字時不重畫，輸入欄位才不會失去焦點
        return { title: r.inline(q.title), body: q.body ? r.block(q.body) : "" };
    });
    const picked = $derived(answer.picked ?? []);

    // 填空的寬度跟著內容變長。scrollWidth 只有文字的寬度，要加上左右留白
    function fit(el: HTMLInputElement) {
        el.style.width = "0";
        el.style.width = `${el.offsetWidth - el.clientWidth + el.scrollWidth}px`;
    }
    $effect(() => {
        void view;
        const all = () => gaps.querySelectorAll<HTMLInputElement>("input.gap").forEach(fit);
        all();
        document.fonts.addEventListener("loadingdone", all);
        return () => document.fonts.removeEventListener("loadingdone", all);
    });
    $effect(() => {
        const type = (e: Event) => {
            const el = e.target as HTMLInputElement;
            if (!el.matches("input.gap")) return;
            fit(el);
            fill(Number(el.dataset.gap), el.value);
        };
        // Enter 跳到下一格。輸入法選字時的 Enter 不算
        const next = (e: KeyboardEvent) => {
            const el = e.target as HTMLInputElement;
            if (e.key !== "Enter" || e.isComposing || !el.matches("input.gap")) return;
            const all = [...document.querySelectorAll<HTMLInputElement>("input.gap")];
            all[all.indexOf(el) + 1]?.focus();
        };
        gaps.addEventListener("input", type);
        gaps.addEventListener("keydown", next);
        return () => {
            gaps.removeEventListener("input", type);
            gaps.removeEventListener("keydown", next);
        };
    });
    function pick(i: number) {
        const has = picked.includes(i);
        onchange({ picked: q.type === "single" ? (has ? [] : [i]) : has ? picked.filter((x) => x !== i) : [...picked, i].sort((a, b) => a - b) });
    }
    function fill(i: number, value: string) {
        onchange({ blanks: Array.from({ length: q.blanks }, (_, j) => (j === i ? value : (answer.blanks?.[j] ?? ""))) });
    }
</script>

<section class="q" id="q-{n}" aria-labelledby="t-{n}">
    <div class="meta">
        <span>第 {n} 題</span>
        {#if q.type === "multiple"}<Tag label={TYPE_NAME.multiple} bg="var(--tag-booked)" size="md" />{/if}
    </div>
    <div bind:this={gaps}>
        <h2 class="quiz-md" id="t-{n}">{@html view.title}</h2>
        {#if view.body}<div class="quiz-md body">{@html view.body}</div>{/if}
    </div>

    {#if q.options.length}
        <div class="options" role={q.type === "single" ? "radiogroup" : "group"} aria-labelledby="t-{n}">
            {#each q.options as option, i (i)}
                {@const correct = q.key?.picked?.includes(i)}
                {@const mine = picked.includes(i)}
                <ChoiceRow type={q.type === "single" ? "radio" : "checkbox"} name="q-{n}" checked={mine} result={!graded ? undefined : !q.key?.picked ? "none" : correct ? (mine ? "right" : "missed") : mine ? "wrong" : "none"} onpick={() => pick(i)}>
                    <div class="choice" class:off={graded && mine && !correct && !!q.key?.picked}>
                        <div class="quiz-md">{@html createRenderer().block(option)}</div>
                        {#if graded && q.key?.picked && (correct || mine)}<span class="why" role="img" aria-label={correct ? "正確答案" : "選錯"}><Icon d={correct ? ic.check : ic.close} size={20} /></span>{/if}
                    </div>
                </ChoiceRow>
            {/each}
        </div>
    {:else if q.type === "text"}
        <div class="write">
            {#if !graded}<div class="mode"><Segmented options={[{ label: "編輯", on: !preview, pick: () => (preview = false) }, { label: "預覽", on: preview, pick: () => (preview = true) }]} width="144px" /></div>{/if}
            {#if graded ? answer.text?.trim() : preview}
                <div class="paper quiz-md" class:same={marks[0] === "right"} class:differs={marks[0] === "differs"}>{#if answer.text?.trim()}{@html createRenderer().block(answer.text)}{:else}<p class="none">還沒有內容</p>{/if}</div>
            {:else if !graded}
                <div class="area"><TextField id="a-{n}" type="textarea" autogrow label="第 {n} 題的答案" placeholder="可以用 Markdown 和 $數學式$" value={answer.text ?? ""} {phone} oninput={(text) => onchange({ text })} /></div>
            {/if}
            {#if graded && q.key?.text}
                <h3>參考解答</h3>
                <div class="paper quiz-md" class:missed={!answer.text?.trim()}>{@html createRenderer().block(q.key.text)}</div>
            {/if}
        </div>
    {/if}
</section>

<style>
    .q {
        --row-bg: var(--fill);
        --field-bg: var(--fill);
        --missed: color-mix(in srgb, var(--accent) var(--if-light, 48%) var(--if-dark, 36%), var(--fill));
        scroll-margin-top: calc(var(--space-16) + var(--space-4));
        padding: var(--space-5);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    :global(.phone) .q {
        padding: 0;
        border-radius: 0;
        background: transparent;
    }
    .meta {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    h2 {
        margin: var(--space-2) 0 0;
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
        text-wrap: pretty;
    }
    .body {
        margin-top: var(--space-3);
    }
    .options {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-row);
        margin-top: var(--space-4);
    }
    .choice {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-1) var(--space-3);
    }
    h3 {
        margin: var(--space-3) 0 var(--space-2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-weight: var(--bold);
    }
    /* 選錯的選項劃掉 */
    .off .quiz-md {
        text-decoration: line-through;
    }
    .why {
        display: flex;
    }
    /* 問答：和參考解答一樣是綠色，不一樣是藍色 */
    .paper:is(.same, .differs) {
        color: var(--tag-ink);
    }
    .paper.same {
        background: var(--tag-info);
    }
    .paper.differs {
        background: var(--tag-booked);
    }
    /* 沒有寫的問答：參考解答用黃色 */
    .paper.missed {
        background: var(--missed);
    }
    .write {
        margin-top: var(--space-4);
    }
    .mode {
        margin-bottom: var(--space-2);
    }
    .write .area :global(.tf .field textarea) {
        min-height: 128px;
    }
    .paper {
        min-height: var(--control-l);
        box-sizing: border-box;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-s);
        background: var(--fill);
    }
    .none {
        color: var(--ink2);
    }
</style>
