import { afterEach, describe, expect, it, vi } from "vitest";
import { isAnswered } from "../src/lib/answers";
import { exportMarkdown } from "../src/lib/export";
import { grade, needsCheck, summary } from "../src/lib/grade";
import { createMarkdown } from "../src/lib/markdown";
import { parseQuiz } from "../src/lib/quiz";
import { createRenderer } from "../src/lib/render";
import { WRITE_GUIDE } from "../src/lib/guide";
import { addQuiz, loadAnswers, loadQuizzes, removeQuiz, saveAnswers } from "../src/lib/storage";
import CATALOG from "../src/data/catalog.md?raw";
import DEMO from "../src/data/sample.md?raw";

const SAMPLE = String.raw`# Group theory 小考

每題都要說明理由。

## 1. 下列哪個 group 是 cyclic group？
- ( ) $\mathbb{Z}_6$
- ( ) $S_3$

---

## 2. 下列哪些是 abelian group？

- [ ] $\mathbb{Z}_4$
- [ ] $D_4$
- [ ] $V_4$

## $\mathbb{Z}_{12}$ 有 ____ 個 generator。

最小的正 generator 是 ____。

## 證明每個 cyclic group 都是 abelian group。
`;

const one = (md: string) => parseQuiz(`## ${md}`).questions[0];

describe("parseQuiz", () => {
    const quiz = parseQuiz(SAMPLE);

    it("reads the title, intro and the four question types", () => {
        expect(quiz).toMatchObject({ title: "Group theory 小考", intro: "每題都要說明理由。", warnings: [] });
        expect(quiz.questions).toMatchObject([
            { type: "single", title: "下列哪個 group 是 cyclic group？", body: "", options: ["$\\mathbb{Z}_6$", "$S_3$"], blanks: 0 },
            { type: "multiple", body: "", options: ["$\\mathbb{Z}_4$", "$D_4$", "$V_4$"] },
            { type: "blank", body: "最小的正 generator 是 ____。", options: [], blanks: 2 },
            { type: "text", title: "證明每個 cyclic group 都是 abelian group。", options: [], blanks: 0 },
        ]);
    });

    it("strips question numbers but not decimals or times", () => {
        const title = (t: string) => one(t).title;
        expect(["1. a", "2) a", "3、a", "Q4: a", "第 5 題 a", "第6題：a"].map(title)).toEqual(Array(6).fill("a"));
        expect(["3.14 是什麼", "10:30 出發", "第 2 題的答案是什麼", "2 的平方"].map(title)).toEqual(["3.14 是什麼", "10:30 出發", "第 2 題的答案是什麼", "2 的平方"]);
    });

    it("ignores headings, options and blanks inside code and math", () => {
        const quiz = parseQuiz("## 輸出是什麼？\n\n```py\n## comment\n- [ ] x\n____\n```\n\n$$\na\n=\n\\_\\_\\_\n$$\n\n## 下一題\n");
        expect(quiz.questions.map((q) => q.type)).toEqual(["text", "text"]);
        expect(quiz.questions[0].body).toContain("## comment");
    });

    it("keeps ordinary lists in the question and multi-line options together", () => {
        const q = one("題目\n\n- 條件一\n- 條件二\n\n請選擇：\n\n1. ( ) 程式碼：\n\n   ```js\n   if (a)\n       b();\n   ```\n2. ( ) 無\n\n補充");
        expect(q.type).toBe("single");
        expect(q.options).toEqual(["程式碼：\n\n```js\nif (a)\n    b();\n```", "無"]);
        expect(q.body).toContain("- 條件二");
        expect(q.body).toMatch(/補充$/);
    });

    it("keeps the answers apart from the question", () => {
        const quiz = parseQuiz("## a\n- (x) 1\n- ( ) 2\n\n## b\n- [X] 1\n- [ ] 2\n- [x] 3\n\n## c ____ ____\n\n### 答案\n1. して / やって\n2. に ／ へ\n\n---\n\n## d ____\n### 解答：\n1/2\n\n## e\n說明\n### Answer\n第一段\n\n- [ ] 第二段");
        expect(quiz.questions.map((q) => q.key)).toEqual([{ picked: [0] }, { picked: [0, 2] }, { blanks: [["して", "やって"], ["に", "へ"]] }, { blanks: [["1/2"]] }, { text: "第一段\n\n- [ ] 第二段" }]);
        expect(quiz.questions.map((q) => q.type)).toEqual(["single", "multiple", "blank", "blank", "text"]);
        expect(quiz.questions.map((q) => q.body)).toEqual(["", "", "", "", "說明"]);
        expect(quiz.warnings).toEqual([]);
        expect(one("答案\n- ( ) 1").key).toBeUndefined();
    });

    it("warns about answers that cannot be used", () => {
        const quiz = parseQuiz("## a ____ ____\n### 答案\n1. x\n\n## b\n- (x) 1\n- (x) 2");
        expect(quiz.questions[0].key).toBeUndefined();
        expect(quiz.warnings).toEqual([expect.stringContaining("第 1 題有 2 格"), expect.stringContaining("第 2 題是單選")]);
    });

    it("accepts output wrapped in a markdown fence, CRLF, full-width markers and a blank on its own line", () => {
        expect(parseQuiz("```md\n# T\n\n## a\n```js\n1\n```\n```").questions).toHaveLength(1);
        expect(parseQuiz("# T\r\n\r\n## a\r\n- （ ） 1\r\n").questions[0]).toMatchObject({ type: "single", options: ["1"] });
        expect(one("答案：\n____")).toMatchObject({ type: "blank", blanks: 1 });
        expect(one("a\n說明文字\n---\n")).toMatchObject({ type: "text", body: "說明文字" });
    });

    it("keeps ids when questions move or get an answer key, and changes them when the text changes", () => {
        const [a, b] = parseQuiz("## 1. a\n- ( ) 1\n\n## 2. b").questions;
        const [b2, a2] = parseQuiz("## 1. b\n\n## 2. a\n- (x) 1").questions;
        expect([a2.id, b2.id]).toEqual([a.id, b.id]);
        expect(one("b\n### 答案\nx").id).toBe(b.id);
        expect(one("a！").id).not.toBe(a.id);
        const same = parseQuiz("## a\n\n## a").questions;
        expect(same[0].id).not.toBe(same[1].id);
    });

    it("stays fast on very long lines of spaces", () => {
        const start = performance.now();
        expect(parseQuiz("## a\n" + " ".repeat(50000) + "x\n").questions).toHaveLength(1);
        expect(performance.now() - start).toBeLessThan(500);
    });

    it("warns when there is nothing to answer", () => {
        for (const text of ["", "只有文字", "# 標題\n\n### 1. 題目"]) expect(parseQuiz(text).warnings.join()).toContain("找不到題目");
    });
});

describe("markdown", () => {
    const md = createMarkdown();

    it("does not run HTML or unsafe links from questions", () => {
        const html = md.render('<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) $\\href{javascript:alert(1)}{x}$');
        expect(html).not.toMatch(/<img|href="javascript/);
    });

    it("renders dollar and bracket math, and marks blanks", () => {
        expect(md.render("$x$ 和 \\(y\\)").match(/class="katex"/g)).toHaveLength(2);
        expect(md.render("答 ____")).toContain("data-blank");
    });
});

describe("answers and export", () => {
    const quiz = parseQuiz(SAMPLE);
    const [single, multiple, blank, text] = quiz.questions;

    it("counts a question as answered only when it is complete", () => {
        expect(isAnswered(single, { picked: [] })).toBe(false);
        expect(isAnswered(single, { picked: [0] })).toBe(true);
        expect(isAnswered(blank, { blanks: ["4"] })).toBe(false);
        expect(isAnswered(blank, { blanks: ["4", "1"] })).toBe(true);
        expect(isAnswered(text, { text: "  " })).toBe(false);
    });

    it("exports the questions with the answers", () => {
        const out = exportMarkdown(quiz, { [single.id]: { picked: [0] }, [multiple.id]: { picked: [0, 2] }, [blank.id]: { blanks: ["4"] }, [text.id]: { text: "## Proof\n\nLet $G$ be cyclic." } }, { guide: "" });
        expect(out).toMatchSnapshot();
    });

    it("starts with the instructions for the AI and marks unanswered questions", () => {
        const out = exportMarkdown(quiz, {});
        expect(out).toMatch(/^請檢查我的作答/);
        expect(out.match(/（沒有作答）/g)).toHaveLength(4);
    });
});

describe("grading", () => {
    const quiz = parseQuiz("# T\n\n## a\n- (x) 1\n- ( ) 2\n\n## b\n- [x] 1\n- [x] 2\n- [ ] 3\n\n## c ____ ____ ____\n### 答案\n1. II / 2\n2. 食べて / たべて\n3. に\n\n## d\n### 答案\n今、雨が 降って いますか。\n\n## e");
    const [a, b, c, d, e] = quiz.questions;

    it("compares choices and blanks with the answers", () => {
        expect([grade(a, { picked: [0] }), grade(a, { picked: [1] }), grade(a, { picked: [] })]).toEqual([["right"], ["wrong"], ["none"]]);
        expect([grade(b, { picked: [0, 1] }), grade(b, { picked: [0] }), grade(b, undefined)]).toEqual([["right"], ["wrong"], ["none"]]);
        expect(grade(c, { blanks: [" ２ ", "たべ て。", ""] })).toEqual(["right", "right", "none"]);
        expect(grade(c, { blanks: ["Ⅱ", "食べって", "へ"] })).toEqual(["right", "wrong", "wrong"]);
    });

    it("marks written answers as the same or different, never wrong", () => {
        expect([grade(d, { text: "今、雨が降っていますか" }), grade(d, { text: "雨ですか。" }), grade(d, { text: " " })]).toEqual([["right"], ["differs"], ["none"]]);
        expect(grade(e, { text: "x" })).toEqual([]);
    });

    const answers = { [a.id]: { picked: [1] }, [c.id]: { blanks: ["2", "x", ""] }, [d.id]: { text: "雨ですか。" }, [e.id]: { text: "x" } };

    it("counts every result and finds what the AI should check", () => {
        expect(summary(quiz.questions, answers)).toEqual({ right: 1, differs: 1, wrong: 2, none: 2 });
        expect(quiz.questions.filter((q) => needsCheck(q, answers[q.id])).map((q) => q.title[0])).toEqual(["a", "c", "d", "e"]);
    });

    it("exports the results and answers only after grading", () => {
        expect(exportMarkdown(quiz, answers)).not.toMatch(/參考解答|食べて/);
        expect(exportMarkdown(quiz, answers, { guide: "", graded: true })).toMatchSnapshot();
        const only = exportMarkdown(quiz, answers, { graded: true, only: true });
        expect(only.match(/^## 第 \d 題/gm)).toEqual(["## 第 1 題", "## 第 3 題", "## 第 4 題", "## 第 5 題"]);
        expect(only).toContain("沒有作答的題目當成答錯");
    });
});

describe("render", () => {
    it("turns blanks into inputs, and shows the results after grading", () => {
        const text = "____ ____ ____";
        const input = createRenderer({ values: ['a"><b>'], label: "第 1 題" }).inline(text);
        expect(input.match(/<input /g)).toHaveLength(3);
        expect(input).toContain('value="a&quot;&gt;&lt;b&gt;"');
        expect(input).toContain('aria-label="第 1 題第 3 格"');
        const html = createRenderer({ values: ["1", "<i>"], marks: ["right", "wrong", "none"], keys: [["1"], ["2", "二"], ["$x$"]] }).inline(text);
        expect(html).toMatch(/gap right.*gap wrong.*<s>&lt;i&gt;<\/s><span>2<\/span>.*gap missed.*class="katex"/);
        expect(html).not.toContain("二");
    });


    it("numbers blanks across the title and the body, and shows escaped answers", () => {
        const r = createRenderer({ values: ["<b>4</b>", " "] });
        expect(r.inline("有 ____ 個")).toContain('<span class="gap filled">&lt;b&gt;4&lt;/b&gt;</span>');
        expect(r.block("最小的是 ____，最大的是 ____")).toMatch(/<span class="gap">2<\/span>.*<span class="gap">3<\/span>/);
        expect(r.block("| a |\n|---|\n| b |")).toMatch(/^<div class="scroll"><table>[\s\S]*<\/table><\/div>$/);
    });

    it("parses the built-in quizzes without warnings", () => {
        const quiz = parseQuiz(CATALOG);
        expect(quiz.questions.map((q) => q.type)).toEqual(["single", "multiple", "blank", "text", "single", "blank", "multiple", "text"]);
        const sample = parseQuiz(DEMO);
        expect([sample.title, sample.questions.length]).toEqual(["L14–15 総合テスト", 21]);
        expect(sample.questions.map((q) => q.blanks)).toEqual([2, 2, 2, 2, 3, 2, 2, 2, 2, 2, 3, 0, 0, 0, 0, 0, 8, 10, 10, 10, 0]);
        expect([...quiz.warnings, ...sample.warnings]).toEqual([]);
        expect([...quiz.questions, ...sample.questions].every((q) => q.key)).toBe(true);
    });

    it("gives the AI an example that this site can read", () => {
        const example = /````md\n([\s\S]*?)\n````/.exec(WRITE_GUIDE)![1];
        const quiz = parseQuiz(example);
        expect(quiz.questions.map((q) => q.type)).toEqual(["single", "multiple", "blank", "text"]);
        expect(quiz.questions.map((q) => q.key)).toEqual([{ picked: [0] }, { picked: [0, 1] }, { blanks: [["2"], ["に", "ニ"]] }, { text: "參考答案" }]);
        expect(quiz.warnings).toEqual([]);
    });
});

describe("storage", () => {
    afterEach(() => vi.unstubAllGlobals());
    const stub = (data: Record<string, string>, full = false) =>
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => data[k] ?? null,
            setItem: (k: string, v: string) => {
                if (full) throw new Error("quota");
                data[k] = v;
            },
            removeItem: (k: string) => delete data[k],
        });

    it("keeps answers of each quiz apart", () => {
        stub({});
        expect(saveAnswers("a", { q: { picked: [1] } })).toBe(true);
        expect([loadAnswers("a"), loadAnswers("b")]).toEqual([{ q: { picked: [1] } }, {}]);
    });

    it("adds quizzes with the newest first, and removes one with its answers", () => {
        const data: Record<string, string> = {};
        stub(data);
        const a = addQuiz("A", "## a")!;
        const b = addQuiz("B", "## b")!;
        saveAnswers(a.id, { q: { text: "x" } });
        expect(loadQuizzes()).toEqual([b, a]);
        removeQuiz(a.id);
        expect([loadQuizzes(), Object.keys(data)]).toEqual([[b], ["quiz:list"]]);
    });

    it("ignores broken quizzes and reports a full storage", () => {
        stub({ "quiz:list": '[1, null, {"id": "a"}]' }, true);
        expect([loadQuizzes(), addQuiz("A", "## a")]).toEqual([[], null]);
        stub({ "quiz:list": "{oops" });
        expect(loadQuizzes()).toEqual([]);
    });

    it("survives broken data and a full or blocked storage", () => {
        stub({ "quiz:answers:a": "{oops", "quiz:answers:b": "[]" }, true);
        expect([loadAnswers("a"), loadAnswers("b"), saveAnswers("a", {})]).toEqual([{}, {}, false]);
    });
});
