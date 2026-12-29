import { FAST_MS, reducedMotion, SMOOTH_OUT } from "./motion";

// 切換的動畫（日期列、導航欄、分頁列、分段控制共用）：
// 選中的底色不畫在按鈕上，而是一塊「滑塊」，切換時從舊的位置滑到新的位置（iOS 分段控制的做法）。
//
// 用法：<nav use:glide={{ clip: ".scroller" }}>…</nav>
//   - 選中的按鈕要有 aria-current="page" 或 aria-pressed="true"
//   - 外層要 position: relative；按鈕要 position: relative（才會疊在滑塊上面），選中時底色透明
//   - 滑塊的顏色、陰影由外層的 CSS 變數決定：--glide-bg、--glide-shadow；選中的按鈕滑過、按下時，外層用 :has() 改 --glide-bg
//   - mask：滑塊只在滑動時出現，像一塊蒙版；沒有滑動時，由選中的按鈕自己畫底色。順序是：
//       滑塊蓋上舊的按鈕 → 舊的按鈕換回平常的底色 → 滑塊滑到新的按鈕 → 新的按鈕換成選中的底色 → 滑塊消失
//     外層的 data-glide 是目前的階段，元件的 CSS 依它換底色：
//       "run"：滑動中，剛選中的按鈕維持平常的底色（按下的顏色也不留）；"end"：滑完的瞬間；沒有 data-glide：沒有滑動
//     有 data-glide 時，按鈕的底色不能有 transition，滑塊蓋上和離開時才不會變色
//   - clip：可以左右捲的區塊；選中的按鈕在裡面時，滑塊放進那個區塊，跟著捲動一起移動（不用程式追，不會抖），捲出去的部分也被區塊裁掉
// 系統設定「減少動態效果」時，直接換位置，沒有動畫。

type Opts = { clip?: string; mask?: boolean } | undefined;

// 對齊螢幕的像素。剛好在半個像素時，小數誤差會讓 14.5 變成 14.4999，比瀏覽器畫的按鈕少一個像素（例如縮放 125%），所以先加一點點再進位
const snap = (v: number) => {
    const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
    return Math.round(v * dpr + 0.001) / dpr;
};

export function glide(node: HTMLElement, opts: Opts) {
    let clipSel = opts?.clip;
    const mask = opts?.mask ?? false;
    // mask：瀏覽器畫按鈕時，每一邊各自對齊螢幕的像素。滑塊也先對齊再相減，換成按鈕自己的底色時才不會差一個像素
    const edge = (v: number) => (mask ? snap(v) : v);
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

    let placed = false;
    let animate = false;
    // 滑動進行到什麼時候：這段時間內，大小改變（例如按鈕寬度不同）也要接著滑，不能直接跳過去
    let slidingUntil = 0;
    let settle = 0;
    let curW = 0;
    let curH = 0;
    let scrollHost: HTMLElement | null = null;

    function detachScroll() {
        if (!scrollHost) return;
        scrollHost.removeEventListener("scroll", onClipScroll);
        scrollHost = null;
    }

    function onClipScroll() {
        slidingUntil = 0;
        detachScroll();
        place();
    }

    function selected() {
        return node.querySelector<HTMLElement>('[aria-current="page"], [aria-current="location"], [aria-pressed="true"]');
    }

    // 滑塊放在哪裡：選中的按鈕在可以捲的區塊（clip）裡，就放進那個區塊，捲動時瀏覽器直接一起移動（不用每一格用程式追，所以不會抖）；
    // 不然放在外層。換到另一個區塊時，先放在原本看到的位置，再滑到新的位置
    function homeOf(el: HTMLElement) {
        const area = clipSel ? el.closest<HTMLElement>(clipSel) : null;
        return area && node.contains(area) ? area : node;
    }

    // mask：滑塊蓋上，按鈕換回平常的底色。兩件事在同一個影格
    function cover() {
        node.dataset.glide = "run";
        pill.style.opacity = "1";
    }

    // mask：選中的按鈕換成自己的底色，滑塊消失。先讓瀏覽器在沒有 transition 的狀態算好底色，再拿掉 data-glide，底色才不會淡入
    function uncover() {
        node.dataset.glide = "end";
        pill.style.opacity = "0";
        void node.offsetWidth;
        delete node.dataset.glide;
    }

    function place() {
        const el = selected();
        if (!el) {
            delete node.dataset.glide;
            pill.style.opacity = "0";
            pill.style.willChange = "";
            placed = false;
            detachScroll();
            clearTimeout(settle);
            return;
        }
        const home = homeOf(el);
        const now = performance.now();
        const ms = FAST_MS;
        const EASE = SMOOTH_OUT;
        if (animate && placed && !reducedMotion()) slidingUntil = now + ms;
        const slide = now < slidingUntil;
        // 量位置會讓瀏覽器先算一次樣式，所以在量之前就蓋上
        if (mask && slide) cover();
        // 換區塊（例如從「總覽」到某一天）時，滑動中先放在整列上：捲動區塊會裁掉外面的部分，放進去的話一開始會被遮住；
        // 滑完再放進捲動區塊（位置不變、沒有動畫）
        const holder = slide && placed && pill.parentElement !== home ? node : home;
        const num = (v: string | undefined) => parseFloat(v || "") || 0;
        const scaleOf = (el: HTMLElement, rect: DOMRect) => {
            const cw = el.clientWidth;
            const ch = el.clientHeight;
            if (!cw || !ch) return { sx: 1, sy: 1 };
            const cs = getComputedStyle(el);
            const uw = cw + num(cs.borderLeftWidth) + num(cs.borderRightWidth);
            const uh = ch + num(cs.borderTopWidth) + num(cs.borderBottomWidth);
            const sx = uw > 0 && Math.abs(rect.width - uw) > 0.5 && Math.abs(rect.width / uw - 1) > 0.005 ? rect.width / uw : 1;
            const sy = uh > 0 && Math.abs(rect.height - uh) > 0.5 && Math.abs(rect.height / uh - 1) > 0.005 ? rect.height / uh : 1;
            return { sx, sy };
        };
        const at = (box: DOMRect, r: DOMRect) => {
            const { sx, sy } = scaleOf(holder, box);
            // absolute 是從 padding box 算起：扣掉邊框，加上已經捲動的距離；外層有 CSS scale 時還原成未縮放座標
            return {
                x: (edge(r.left) - edge(box.left)) / sx - holder.clientLeft + holder.scrollLeft,
                y: (edge(r.top) - edge(box.top)) / sy - holder.clientTop + holder.scrollTop,
                sx,
                sy,
            };
        };
        if (pill.parentElement !== holder) {
            // 換地方：先放到原本看到的位置（沒有動畫），下一步再滑過去
            const old = pill.getBoundingClientRect();
            if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
            holder.prepend(pill);
            if (placed) {
                const p = at(holder.getBoundingClientRect(), old);
                const ow = snap(old.width / p.sx);
                const oh = snap(old.height / p.sy);
                pill.style.transition = "none";
                pill.style.transform = `translate3d(${snap(p.x)}px, ${snap(p.y)}px, 0)`;
                pill.style.width = `${ow}px`;
                pill.style.height = `${oh}px`;
                curW = ow;
                curH = oh;
                void pill.offsetWidth;
            }
        }
        const r = el.getBoundingClientRect();
        const p = at(holder.getBoundingClientRect(), r);
        const x = snap(p.x);
        const y = snap(p.y);
        const w = snap((edge(r.left + r.width) - edge(r.left)) / p.sx);
        const h = snap((edge(r.top + r.height) - edge(r.top)) / p.sy);
        if (slide) {
            // 只有尺寸確實改變時才附加 width/height 過渡，其餘保持純 transform 合成移動
            const tr = [`transform ${ms}ms ${EASE}`];
            if (w !== curW) tr.push(`width ${ms}ms ${EASE}`);
            if (h !== curH) tr.push(`height ${ms}ms ${EASE}`);
            tr.push("background-color 0.15s var(--ease-smooth-out)");
            pill.style.transition = tr.join(", ");
            pill.style.willChange = "transform";
        } else {
            pill.style.transition = "background-color 0.15s var(--ease-smooth-out)";
            pill.style.willChange = "";
        }
        pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        pill.style.width = `${w}px`;
        pill.style.height = `${h}px`;
        const shape = getComputedStyle(el);
        pill.style.borderRadius = shape.borderRadius;
        pill.style.setProperty("corner-shape", shape.getPropertyValue("corner-shape"));
        if (!mask) pill.style.opacity = "1";
        // 滑完了，或是不播動畫就換了按鈕（減少動態效果）
        else if (!slide && (animate || node.dataset.glide)) uncover();
        curW = w;
        curH = h;
        placed = true;
        animate = false;
        clearTimeout(settle);
        if (holder !== home) {
            if (scrollHost !== home) {
                detachScroll();
                scrollHost = home;
                home.addEventListener("scroll", onClipScroll, { passive: true });
            }
            settle = window.setTimeout(place, Math.max(0, slidingUntil - now) + 30);
        } else {
            detachScroll();
            if (slide)
                settle = window.setTimeout(() => {
                    pill.style.willChange = "";
                    if (mask) uncover();
                }, Math.max(0, slidingUntil - now) + 30);
        }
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
        node.querySelectorAll("button, a[href]").forEach((b) => ro.observe(b));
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
            detachScroll();
            mo.disconnect();
            ro.disconnect();
            delete node.dataset.glide;
            pill.remove();
        },
    };
}
