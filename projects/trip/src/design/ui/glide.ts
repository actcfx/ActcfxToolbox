// 切換的動畫（日期列、導航欄、分頁列、分段控制共用）：
// 選中的底色不畫在按鈕上，而是一塊「滑塊」，切換時從舊的位置滑到新的位置（iOS 分段控制的做法）。
//
// 用法：<nav use:glide={{ clip: ".scroller" }}>…</nav>
//   - 選中的按鈕要有 aria-current="page" 或 aria-pressed="true"
//   - 外層要 position: relative；按鈕要 position: relative（才會疊在滑塊上面），選中時底色透明
//   - 滑塊的顏色、陰影由外層的 CSS 變數決定：--glide-bg、--glide-shadow；選中的按鈕滑過、按下時，外層用 :has() 改 --glide-bg
//   - clip：選中的按鈕在可以左右捲的區塊裡時，滑塊只顯示在那個區塊看得到的範圍（捲出去的部分不會蓋到旁邊）
// 系統設定「減少動態效果」時，直接換位置，沒有動畫。

type Opts = { clip?: string } | undefined;

// 速度曲線：tokens.css 的 --ease（所有動畫同一條：Apple 預設的 spring）
const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function glide(node: HTMLElement, opts: Opts) {
    let clipSel = opts?.clip;
    const pill = document.createElement("span");
    pill.setAttribute("aria-hidden", "true");
    Object.assign(pill.style, {
        position: "absolute",
        left: "0",
        top: "0",
        pointerEvents: "none",
        background: "var(--glide-bg, var(--chip-on))",
        boxShadow: "var(--glide-shadow, none)",
        transition: "none",
        opacity: "0",
    });
    // 疊放順序：外層可以用 --glide-z 把滑塊放在按鈕的底色上面（例如日期列每個選項都有自己的灰底）
    pill.style.setProperty("z-index", "var(--glide-z, auto)");
    node.prepend(pill);

    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let placed = false;
    let animate = false;
    // 滑動進行到什麼時候：這段時間內，大小改變（例如字變粗、按鈕變寬）也要接著滑，不能直接跳過去
    let slidingUntil = 0;
    const EASE = css("--ease", "cubic-bezier(0.2, 0, 0, 1)");
    const MS = parseFloat(css("--ease-time", "0.47s")) * 1000;

    function selected() {
        return node.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');
    }

    function place() {
        const el = selected();
        if (!el) {
            pill.style.opacity = "0";
            placed = false;
            return;
        }
        const box = node.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const now = performance.now();
        if (animate && placed && !reduce.matches) slidingUntil = now + MS;
        const slide = now < slidingUntil;
        pill.style.transition = slide
            ? `transform ${MS}ms ${EASE}, width ${MS}ms ${EASE}, height ${MS}ms ${EASE}, clip-path ${MS}ms ${EASE}, background-color 0.15s var(--ease)`
            : "background-color 0.15s var(--ease)";
        // 外層的邊框寬度要扣掉（absolute 是從 padding box 算起）
        const x = r.left - box.left - node.clientLeft;
        const y = r.top - box.top - node.clientTop;
        pill.style.transform = `translate(${x}px, ${y}px)`;
        pill.style.width = r.width + "px";
        pill.style.height = r.height + "px";
        pill.style.borderRadius = getComputedStyle(el).borderRadius;
        // 在可以捲的區塊裡：只顯示看得到的部分
        const area = clipSel ? el.closest<HTMLElement>(clipSel) : null;
        if (area) {
            const a = area.getBoundingClientRect();
            const left = Math.max(0, a.left - r.left);
            const right = Math.max(0, r.right - a.right);
            pill.style.clipPath = `inset(0 ${right}px 0 ${left}px round ${pill.style.borderRadius})`;
        } else {
            pill.style.clipPath = "inset(0 0 0 0 round " + pill.style.borderRadius + ")";
        }
        pill.style.opacity = "1";
        placed = true;
        animate = false;
    }

    // 選中的按鈕換了：滑過去
    const mo = new MutationObserver(() => {
        animate = true;
        observeButtons();
        place();
    });
    mo.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-current", "aria-pressed"] });

    // 大小改變（視窗寬度、粗體的字比較寬）：跟著移，不做動畫
    const ro = new ResizeObserver(() => place());
    function observeButtons() {
        ro.disconnect();
        ro.observe(node);
        node.querySelectorAll("button").forEach((b) => ro.observe(b));
    }
    observeButtons();

    // 左右捲動：跟著移，不做動畫
    const onScroll = () => place();
    node.addEventListener("scroll", onScroll, { capture: true, passive: true });

    place();

    return {
        update(next: Opts) {
            clipSel = next?.clip;
            place();
        },
        destroy() {
            mo.disconnect();
            ro.disconnect();
            node.removeEventListener("scroll", onScroll, { capture: true });
            pill.remove();
        },
    };
}
