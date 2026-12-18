import { revealCircle } from "./ui/motion";

// 主題：淺色和深色之間切換，記在這台裝置（和舊版同一個 localStorage key）。
// 動畫由 ui/motion.ts 的 revealCircle 從按鈕往外擴散；不支援或減少動態時直接切換。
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
    revealCircle(e?.currentTarget instanceof Element ? e.currentTarget : null, apply);
}
