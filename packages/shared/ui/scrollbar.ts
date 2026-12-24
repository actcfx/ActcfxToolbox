// 捲軸平常隱藏，捲動時才出現（搭配 tokens.css 的 .inset-scroll）：<div class="inset-scroll" use:scrollHide>
//   捲動中，或滑鼠靠近捲軸的位置時，元素加上 data-scrollbar；停下來 HIDE_MS 後拿掉。淡入淡出由 CSS 處理
const HIDE_MS = 800;
// 滑鼠離邊緣多近算是在捲軸上（捲軸寬 10px，多留一點比較好找）
const EDGE = 16;

export function scrollHide(node: HTMLElement) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let near = false;
    const show = () => {
        node.dataset.scrollbar = "";
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!near) delete node.dataset.scrollbar;
        }, HIDE_MS);
    };
    const onMove = (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        const r = node.getBoundingClientRect();
        const was = near;
        near =
            (node.scrollHeight > node.clientHeight && e.clientX >= r.right - EDGE) ||
            (node.scrollWidth > node.clientWidth && e.clientY >= r.bottom - EDGE);
        if (near !== was) show();
    };
    const onLeave = () => {
        if (!near) return;
        near = false;
        show();
    };
    node.addEventListener("scroll", show, { passive: true });
    node.addEventListener("pointermove", onMove, { passive: true });
    node.addEventListener("pointerleave", onLeave);
    return {
        destroy() {
            clearTimeout(timer);
            node.removeEventListener("scroll", show);
            node.removeEventListener("pointermove", onMove);
            node.removeEventListener("pointerleave", onLeave);
        },
    };
}
