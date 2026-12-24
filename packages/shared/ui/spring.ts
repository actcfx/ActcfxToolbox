// 跟著手指的動畫（往左滑、底部面板往下拉）：放開手指後，用 spring 從手指的速度接著動，不會先停一下再開始。
// 曲線是 Apple 的 spring（duration 0.35、bounce 0，也就是臨界阻尼）。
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

// spring 從靜止開始、停下來（誤差 < 0.2%）的時間（毫秒）：手勢動畫最長的時間
export const SETTLE_MS = 470;
