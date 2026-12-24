<script lang="ts">
    import { isAnswered } from "../../lib/answers";
    import { parseQuiz } from "../../lib/quiz";
    import { addQuiz, loadAnswers, loadQuizzes, removeQuiz } from "../../lib/storage";
    import sample from "../../data/sample.md?raw";
    import QuizAnswer from "./QuizAnswer.svelte";
    import QuizList from "./QuizList.svelte";
    import SharedQuiz from "./SharedQuiz.svelte";

    // 題目練習的入口：沒有 hash 時是題目清單，#/<編號> 是作答畫面，#/s/<代碼> 是打開分享的題目，所以瀏覽器的上一頁可以回到清單。
    const route = () => location.hash.replace(/^#\/?/, "");
    let saved = $state.raw(loadQuizzes());
    let open = $state(route());
    // 從清單打開的題目，回去時用瀏覽器的上一頁，歷史紀錄才不會一直增加
    let fromList = false;
    const narrow = matchMedia("(max-width: 760px)");
    let phone = $state(narrow.matches);
    const code = $derived(open.startsWith("s/") ? open.slice(2) : "");
    const current = $derived(saved.find((q) => q.id === open));
    const items = $derived(
        saved.map((q) => {
            const { questions } = parseQuiz(q.source);
            const answers = loadAnswers(q.id);
            return { ...q, total: questions.length, done: questions.filter((x) => isAnswered(x, answers[x.id])).length };
        }),
    );

    $effect(() => {
        const refresh = () => (saved = loadQuizzes());
        const go = () => {
            open = route();
            refresh(); // 回到清單時重新計算進度
            scrollTo(0, 0);
        };
        const sync = () => (phone = narrow.matches);
        window.addEventListener("hashchange", go);
        window.addEventListener("storage", refresh); // 另一個分頁修改了題目或作答
        narrow.addEventListener("change", sync);
        return () => {
            window.removeEventListener("hashchange", go);
            window.removeEventListener("storage", refresh);
            narrow.removeEventListener("change", sync);
        };
    });
    $effect(() => {
        document.documentElement.classList.toggle("phone", phone);
    });

    function show(id: string) {
        fromList = true;
        location.hash = `/${id}`;
    }
    function back() {
        if (fromList) history.back();
        else location.hash = "";
        fromList = false;
    }
    function add(title: string, source: string) {
        const quiz = addQuiz(title, source);
        if (quiz) show(quiz.id);
        return !!quiz;
    }
    // 從分享連結打開題目：取代目前的紀錄，按上一頁不會回到分享的畫面
    function enter(id: string) {
        location.replace(`#/${id}`);
    }
    function addShared(title: string, source: string) {
        const quiz = addQuiz(title, source);
        if (quiz) enter(quiz.id);
        return !!quiz;
    }
    function find(source: string) {
        const quiz = saved.find((q) => q.source === source);
        if (quiz) enter(quiz.id);
        return !!quiz;
    }
    function remove(id: string) {
        removeQuiz(id);
        saved = loadQuizzes();
    }
</script>

<main>
    {#if current}
        {#key current.id}<QuizAnswer title={current.title} source={current.source} quizId={current.id} {phone} onback={back} />{/key}
    {:else if code}
        {#key code}<SharedQuiz {code} {phone} onadd={addShared} onfound={find} onback={back} />{/key}
    {:else}
        <QuizList {items} {phone} onopen={show} onadd={add} ondelete={remove} onsample={() => add(parseQuiz(sample).title, sample)} />
    {/if}
</main>
