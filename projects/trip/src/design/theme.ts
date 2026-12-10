// 主題：淺色和深色之間切換，記在這台裝置（和舊版同一個 localStorage key）。
// 動畫：新的顏色從按下的按鈕往外擴散成一個圓，蓋滿整個頁面（View Transitions API）。
// 不支援的瀏覽器、或系統設定「減少動態效果」時，直接切換。
export function toggleTheme(e?: MouseEvent) {
    const root = document.documentElement;
    const apply = () => {
        const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
        root.dataset.theme = dark ? "light" : "dark";
        try {
            localStorage.setItem("theme", root.dataset.theme);
        } catch {
            // 私密瀏覽等情況不能存，只影響這一次
        }
    };
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduce) {
        apply();
        return;
    }
    // 圓心：按鈕的中心（用鍵盤按時沒有滑鼠位置，也用按鈕）；沒有按鈕時用右上角
    const btn = e?.currentTarget instanceof Element ? e.currentTarget.getBoundingClientRect() : null;
    const x = btn ? btn.left + btn.width / 2 : innerWidth;
    const y = btn ? btn.top + btn.height / 2 : 0;
    // 半徑：圓心到最遠的角落，才會蓋滿整個頁面
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    // 速度曲線：tokens.css 的 --ease（所有動畫同一條：Apple 預設的 spring）；舊的瀏覽器不支援 linear() 時用 ease-out
    const css = getComputedStyle(root);
    const spring = css.getPropertyValue("--ease").trim();
    const easing = spring && CSS.supports("transition-timing-function", spring) ? spring : "cubic-bezier(0.2, 0, 0, 1)";
    const duration = parseFloat(css.getPropertyValue("--ease-time")) * 1000 || 470;
    const t = document.startViewTransition(apply);
    t.ready.then(() => {
        root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
            { duration, easing, pseudoElement: "::view-transition-new(root)" },
        );
    });
}
