// 跟著手指的動畫（往左滑、底部面板往下拉）：放開手指後，用 spring 從手指的速度接著動，不會先停一下再開始。
// 曲線和 tokens.css 的 --ease 一樣：Apple 的 spring（duration 0.35、bounce 0，也就是臨界阻尼）。
//   x(t) = to + (A + (v0 + ωA)·t)·e^(−ωt)，A = from − to，ω = 2π / duration
// 系統設定「減少動態效果」時，直接到終點。

const DURATION = 0.35;

export function springTo(from: number, to: number, v0: number, onFrame: (x: number) => void, onDone?: () => void) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        onFrame(to);
        onDone?.();
        return () => {};
    }
    const w = (2 * Math.PI) / DURATION;
    const A = from - to;
    const B = v0 + w * A;
    const t0 = performance.now();
    let id = 0;
    const step = (now: number) => {
        const t = (now - t0) / 1000;
        const e = Math.exp(-w * t);
        const x = to + (A + B * t) * e;
        const v = (B - w * (A + B * t)) * e;
        if (Math.abs(x - to) < 0.5 && Math.abs(v) < 20) {
            onFrame(to);
            onDone?.();
            return;
        }
        onFrame(x);
        id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
}

// 手指的速度（px/s）：用最近 80ms 內的移動
export function tracker() {
    const pts: { t: number; x: number }[] = [];
    return {
        add(x: number) {
            const t = performance.now();
            pts.push({ t, x });
            while (pts.length > 2 && t - pts[0].t > 80) pts.shift();
        },
        velocity() {
            if (pts.length < 2) return 0;
            const a = pts[0], b = pts[pts.length - 1];
            return b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0;
        },
        reset() {
            pts.length = 0;
        },
    };
}

// 同一條曲線寫成 0～1 的函式（給 Svelte 的 in/out 動畫用）：p 是經過的時間比例（0～1），回傳走了多少（0～1）
// T = 0.47 秒是 spring 停下來的時間（tokens.css 的 --ease-time）
export function springEase(p: number) {
    const T = 0.47;
    const w = (2 * Math.PI) / DURATION;
    const x = (t: number) => 1 - (1 + w * t) * Math.exp(-w * t);
    return x(p * T) / x(T);
}
// Svelte 的 out 動畫：t 從 1 走到 0，曲線直接用 springEase（Svelte 會反過來套用），退出時就是「一開始快、最後慢慢停」
export const springOut = springEase;
// 動畫的時間（tokens.css 的 --ease-time）
export const easeTime = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ease-time")) * 1000 || 470;
