// 底部面板裡的刪除按鈕：整顆都看得到時才有作用。被浮動的按鈕、固定的標題列或鍵盤蓋住一部分時，點了只把它捲到看得到的地方。
import { reducedMotion } from "./motion";

/** 整個元素都看得到，沒有被別的元素、畫面邊緣或鍵盤蓋住。點的當下才量，不會用到舊的位置 */
function whole(el: HTMLElement, panel: HTMLElement): boolean {
    const r = el.getBoundingClientRect();
    const vv = window.visualViewport;
    if (vv && (r.top < vv.offsetTop || r.bottom > vv.offsetTop + vv.height)) return false;
    // 浮動的按鈕連同它的玻璃底
    for (const plate of panel.querySelectorAll("[data-floating] > *")) {
        const p = plate.getBoundingClientRect();
        if (p.left < r.right && p.right > r.left && p.top < r.bottom && p.bottom > r.top) return false;
    }
    // 固定的標題列、面板的邊緣：看四邊的中間是不是自己。圓角的外面不算
    const points = [[0.3, 0], [0.7, 0], [0.3, 1], [0.7, 1], [0, 0.5], [1, 0.5]];
    return points.every(([x, y]) => {
        const hit = document.elementFromPoint(r.left + (x === 0 ? 1 : x === 1 ? r.width - 1 : r.width * x), r.top + (y === 0 ? 1 : y === 1 ? r.height - 1 : r.height * y));
        return !!hit && el.contains(hit);
    });
}

const danger = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-danger]") : null);

/** 放在面板的捲動區塊上。刪除按鈕（data-danger）由 Button、IconButton 和 SwipeRow 標記 */
export function guardDanger(panel: HTMLElement) {
    const show = (el: HTMLElement) => el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "instant" : "smooth" });
    const onclick = (e: MouseEvent) => {
        const el = danger(e);
        if (!el || el.closest("[data-floating]") || whole(el, panel)) return;
        e.preventDefault();
        e.stopPropagation();
        show(el);
    };
    // 用鍵盤移到按鈕時也捲出來
    const onfocus = (e: FocusEvent) => {
        const el = danger(e);
        if (el?.matches(":focus-visible") && !el.closest("[data-floating]") && !whole(el, panel)) show(el);
    };
    panel.addEventListener("click", onclick, true);
    panel.addEventListener("focusin", onfocus);
    return {
        destroy() {
            panel.removeEventListener("click", onclick, true);
            panel.removeEventListener("focusin", onfocus);
        },
    };
}
