// 日語動詞整理（新版）的展開和收起。動詞表是建置時產生的 HTML，這裡用事件委派處理按鈕。
//   每組的箭頭（.disc）和收起時的「N 個對照」（.more）：切換這一組。
//   課次標題旁的箭頭（.lfold）：本課有任何一組展開時全部收起，否則全部展開。
//   頂欄的「收起全部對照」：送來 jv:foldall，全部收起或展開。
// 收起的對照詞加上 inert，鍵盤和螢幕閱讀器不會進到看不見的列。

const groups = () => [...document.querySelectorAll<HTMLElement>(".group.parent")];

function setGroup(g: HTMLElement, closed: boolean) {
    g.classList.toggle("closed", closed);
    g.querySelector<HTMLElement>(".kids")?.toggleAttribute("inert", closed);
    g.querySelector(".disc button")?.setAttribute("aria-expanded", String(!closed));
}

function syncLesson(lesson: Element | null) {
    if (!lesson) return;
    const all = [...lesson.querySelectorAll(".group.parent")];
    lesson.classList.toggle("closed", all.length > 0 && all.every((g) => g.classList.contains("closed")));
}

function syncTop() {
    const all = groups();
    const closed = all.filter((g) => g.classList.contains("closed")).length;
    // 只有全部收起或全部展開時才改頂欄按鈕；混合時保留原來的文字
    if (closed === all.length) dispatchEvent(new CustomEvent("jv:foldstate", { detail: true }));
    else if (closed === 0) dispatchEvent(new CustomEvent("jv:foldstate", { detail: false }));
}

for (const g of groups()) setGroup(g, false);

document.addEventListener("click", (e) => {
    const t = e.target as Element;
    const own = t.closest(".disc button, .more button");
    if (own) {
        const g = own.closest<HTMLElement>(".group")!;
        setGroup(g, !g.classList.contains("closed"));
        syncLesson(g.closest(".lesson"));
        syncTop();
        return;
    }
    const lf = t.closest(".lfold button");
    if (lf) {
        const lesson = lf.closest(".lesson")!;
        const close = !lesson.classList.contains("closed");
        lesson.querySelectorAll<HTMLElement>(".group.parent").forEach((g) => setGroup(g, close));
        syncLesson(lesson);
        syncTop();
    }
});

addEventListener("jv:foldall", (e) => {
    const close = (e as CustomEvent<boolean>).detail;
    for (const g of groups()) setGroup(g, close);
    document.querySelectorAll(".lesson").forEach(syncLesson);
});
