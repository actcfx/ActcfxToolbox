// 切換的動畫（日期列、導航欄、分頁列、分段控制共用）：
// 選中的底色不畫在按鈕上，而是一塊「滑塊」，切換時從舊的位置滑到新的位置（iOS 分段控制的做法）。
//
// 用法：<nav use:glide={{ clip: ".scroller" }}>…</nav>
//   - 選中的按鈕要有 aria-current="page" 或 aria-pressed="true"
//   - 外層要 position: relative；按鈕要 position: relative（才會疊在滑塊上面），選中時底色透明
//   - 滑塊的顏色、陰影由外層的 CSS 變數決定：--glide-bg、--glide-shadow；選中的按鈕滑過、按下時，外層用 :has() 改 --glide-bg
//   - clip：可以左右捲的區塊；選中的按鈕在裡面時，滑塊放進那個區塊，跟著捲動一起移動（不用程式追，不會抖），捲出去的部分也被區塊裁掉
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
    let settle = 0;
    const EASE = css("--ease", "cubic-bezier(0.2, 0, 0, 1)");
    const MS = parseFloat(css("--ease-time", "0.47s")) * 1000;

    function selected() {
        return node.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');
    }

    // 滑塊放在哪裡：選中的按鈕在可以捲的區塊（clip）裡，就放進那個區塊，捲動時瀏覽器直接一起移動（不用每一格用程式追，所以不會抖）；
    // 不然放在外層。換到另一個區塊時，先放在原本看到的位置，再滑到新的位置
    function homeOf(el: HTMLElement) {
        const area = clipSel ? el.closest<HTMLElement>(clipSel) : null;
        return area && node.contains(area) ? area : node;
    }

    function place() {
        const el = selected();
        if (!el) {
            pill.style.opacity = "0";
            placed = false;
            return;
        }
        const home = homeOf(el);
        const now = performance.now();
        if (animate && placed && !reduce.matches) slidingUntil = now + MS;
        const slide = now < slidingUntil;
        // 換區塊（例如從「總覽」到某一天）時，滑動中先放在整列上：捲動區塊會裁掉外面的部分，放進去的話一開始會被遮住；
        // 滑完再放進捲動區塊（位置不變、沒有動畫）
        const holder = slide && placed && pill.parentElement !== home ? node : home;
        const at = (box: DOMRect, r: DOMRect) => ({
            // absolute 是從 padding box 算起：扣掉邊框，加上已經捲動的距離
            x: r.left - box.left - holder.clientLeft + holder.scrollLeft,
            y: r.top - box.top - holder.clientTop + holder.scrollTop,
        });
        if (pill.parentElement !== holder) {
            // 換地方：先放到原本看到的位置（沒有動畫），下一步再滑過去
            const old = pill.getBoundingClientRect();
            if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
            holder.prepend(pill);
            if (placed) {
                const p = at(holder.getBoundingClientRect(), old);
                pill.style.transition = "none";
                pill.style.transform = `translate(${p.x}px, ${p.y}px)`;
                pill.style.width = old.width + "px";
                void pill.offsetWidth;
            }
        }
        if (holder !== home) {
            clearTimeout(settle);
            settle = window.setTimeout(place, slidingUntil - now + 30);
        }
        pill.style.transition = slide
            ? `transform ${MS}ms ${EASE}, width ${MS}ms ${EASE}, height ${MS}ms ${EASE}, background-color 0.15s var(--ease)`
            : "background-color 0.15s var(--ease)";
        const r = el.getBoundingClientRect();
        const p = at(holder.getBoundingClientRect(), r);
        pill.style.transform = `translate(${p.x}px, ${p.y}px)`;
        pill.style.width = r.width + "px";
        pill.style.height = r.height + "px";
        pill.style.borderRadius = getComputedStyle(el).borderRadius;
        pill.style.opacity = "1";
        placed = true;
        animate = false;
    }

    // 選中的按鈕換了：滑過去
    const mo = new MutationObserver((list) => {
        // 只是滑塊自己換了區塊：不用理會
        if (list.every((m) => m.type === "childList" && [...m.addedNodes, ...m.removedNodes].every((n) => n === pill))) return;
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

    place();

    return {
        update(next: Opts) {
            clipSel = next?.clip;
            place();
        },
        destroy() {
            clearTimeout(settle);
            mo.disconnect();
            ro.disconnect();
            pill.remove();
        },
    };
}
