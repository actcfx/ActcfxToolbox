<script lang="ts">
    import Spec from "@toolbox/shared/Spec.svelte";
    import type { Answers } from "../../lib/answers";
    import { TYPE_NAME } from "../../lib/export";
    import { parseQuiz } from "../../lib/quiz";
    import demo from "../../data/catalog.md?raw";
    import ExportForm from "./ExportForm.svelte";
    import ImportForm from "./ImportForm.svelte";
    import QuestionBlock from "./QuestionBlock.svelte";
    import QuizList from "./QuizList.svelte";
    import ShareForm from "./ShareForm.svelte";

    // 題目練習的元件總覽（/components/quiz/）：每種題型各一題，都可以作答，答案不會儲存
    const quiz = parseQuiz(demo);
    const { questions } = quiz;
    const demos = [0, 1, 2, 3].map((i) => questions[i]);
    // 批改後：答對、選錯和漏選、沒有寫、和參考解答不同
    const graded: Answers = {
        [demos[0].id]: { picked: [0] },
        [demos[1].id]: { picked: [0, 1] },
        [demos[2].id]: { blanks: ["2", ""] },
        [demos[3].id]: { text: "Let $G = \\langle g \\rangle$. Then $g^i g^j = g^j g^i$." },
    };
    let answers = $state<Answers>({
        [demos[0].id]: { picked: [0] },
        [demos[1].id]: { picked: [0, 2] },
        [demos[2].id]: { blanks: ["4", ""] },
        [demos[3].id]: { text: "Let $G = \\langle g \\rangle$." },
    });
    const seed = [
        { id: "a", title: "Group theory 小考", source: demo, added: "2026-12-24T10:00:00", done: 3, total: 8 },
        { id: "b", title: "作業系統：process 與 thread", source: "", added: "2026-12-22T10:00:00", done: 0, total: 3 },
    ];
    let list = $state(seed);
    // 示範用的連結，不會把題目傳到伺服器
    const share = async () => "https://tool.actcfx.net/s/k7m2xq";
</script>

<section>
    <h2>一題 QuestionBlock</h2>
    <p class="catalog-file"><code>projects/quiz/src/components/composite/QuestionBlock.svelte</code></p>
    <p>依題型顯示選項、題目裡的空格或答案欄。電腦是一個區塊，手機直接排在頁面上。</p>
    {#each demos as q, i (q.id)}
        <Spec name="QuestionBlock" variant={i ? `q.type="${q.type}"` : ""} note={TYPE_NAME[q.type]} wide>
            <div class="stage"><QuestionBlock {q} n={i + 1} answer={answers[q.id]} onchange={(a) => (answers[q.id] = a)} /></div>
        </Spec>
    {/each}
    {#each demos as q, i (q.id)}
        <Spec name="QuestionBlock" variant="graded" note={TYPE_NAME[q.type]} wide>
            <div class="stage"><QuestionBlock {q} n={i + 11} graded answer={graded[q.id]} onchange={() => {}} /></div>
        </Spec>
    {/each}
    <Spec name="QuestionBlock" variant="phone" note="外層要有 .phone" wide>
        <div class="phone stage frame"><QuestionBlock q={demos[2]} n={5} phone answer={answers[demos[2].id]} onchange={(a) => (answers[demos[2].id] = a)} /></div>
    </Spec>
</section>
<section>
    <h2>題目清單 QuizList</h2>
    <p class="catalog-file"><code>projects/quiz/src/components/composite/QuizList.svelte</code></p>
    <p>每一份題目一列，顯示題數、加入日期和作答進度。沒有題目時，直接顯示匯入表單。</p>
    <Spec name="QuizList" note="刪除前要再確認一次" wide>
        <div class="stage"><QuizList {share} items={list} phone={false} onopen={() => {}} onadd={() => true} ondelete={(id) => (list = list.filter((q) => q.id !== id))} onsample={() => (list = seed)} /></div>
    </Spec>
    <Spec name="QuizList" variant="phone" note="外層要有 .phone" wide>
        <div class="phone stage frame flush"><QuizList {share} items={seed} phone onopen={() => {}} onadd={() => true} ondelete={() => {}} onsample={() => {}} /></div>
    </Spec>
</section>
<section>
    <h2>匯入表單 ImportForm</h2>
    <p class="catalog-file"><code>projects/quiz/src/components/composite/ImportForm.svelte</code></p>
    <p>貼上文字或選擇檔案後，馬上顯示題數、題型和提醒。電腦放在對話框，手機放在底部面板。</p>
    <Spec name="ImportForm" wide><div class="stage panel"><ImportForm onadd={() => true} /></div></Spec>
    <Spec name="ImportForm" variant="phone" note="外層要有 .phone" wide>
        <div class="phone stage frame"><ImportForm phone onadd={() => true} onsample={() => {}} /></div>
    </Spec>
</section>

<section>
    <h2>分享表單 ShareForm</h2>
    <p class="catalog-file"><code>projects/quiz/src/components/composite/ShareForm.svelte</code></p>
    <p>建立短網址並複製，或下載題目。電腦放在對話框，手機放在底部面板。</p>
    <Spec name="ShareForm" wide><div class="stage panel"><ShareForm {share} title="Group theory 小考" source={demo} /></div></Spec>
    <Spec name="ShareForm" variant="phone" note="外層要有 .phone" wide>
        <div class="phone stage frame"><ShareForm phone {share} title="Group theory 小考" source={demo} /></div>
    </Spec>
</section>

<section>
    <h2>匯出表單 ExportForm</h2>
    <p class="catalog-file"><code>projects/quiz/src/components/composite/ExportForm.svelte</code></p>
    <p>複製或下載題目和作答。批改後可以只匯出需要 AI 檢查的題目。電腦放在對話框，手機放在底部面板。</p>
    <Spec name="ExportForm" wide><div class="stage panel"><ExportForm {quiz} title="Group theory 小考" answers={graded} /></div></Spec>
    <Spec name="ExportForm" variant="graded" wide><div class="stage panel"><ExportForm {quiz} title="Group theory 小考" answers={graded} graded /></div></Spec>
    <Spec name="ExportForm" variant="phone" note="外層要有 .phone" wide>
        <div class="phone stage frame"><ExportForm {quiz} title="Group theory 小考" answers={graded} graded phone /></div>
    </Spec>
</section>

<style>
    section {
        margin-top: var(--space-8);
        padding: var(--space-5);
        border-radius: var(--radius-m);
        background: var(--panel);
    }
    section > :global(.spec) {
        margin-top: var(--space-6);
    }
    h2 {
        margin: 0 0 var(--space-2);
        font-size: var(--text-h3);
        line-height: var(--line-h3);
    }
    p {
        margin: 0 0 var(--space-2);
    }
    .stage {
        max-width: 760px;
        box-sizing: border-box;
        padding: var(--space-3);
        border-radius: var(--radius-l);
        background: var(--bg);
        color: var(--ink);
    }
    .panel {
        padding: var(--space-5);
        background: var(--panel);
    }
    .frame {
        max-width: 402px;
        padding: var(--space-4);
    }
    .flush {
        padding: 0;
    }
</style>
