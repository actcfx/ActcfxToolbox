<script lang="ts" module>
    // 讀出這台裝置上次的比例（頁面在建立 Splitter 之前就要知道寬度）
    export function loadRatio(k: string, fallback: number) {
        try {
            const n = Number(localStorage.getItem("trip.ratio." + k));
            return n > 0 && n < 1 ? n : fallback;
        } catch {
            return fallback;
        }
    }
</script>

<script lang="ts">
    // 拖動邊界調整大小（電腦）：放在兩個區塊之間，或某個區塊的邊上。
    // 記的是比例（ratio = 這一塊的寬度 ÷ total），不是 px：視窗變大變小、瀏覽器縮放時，各區塊照比例跟著變，不會跑版。
    // 往右拖時這一塊變寬（dir = 1，例如左邊的景點池）或變窄（dir = -1，例如右邊的地圖）；寬度限制在 min 到 max（px）之間。
    // 滑過時出現一條細線，游標變成左右箭頭；按兩下回到預設比例。鍵盤：選到後用左右鍵調整。
    // 比例記在這台裝置（key），下次打開一樣。
    let {
        ratio = $bindable(),
        total,
        min,
        max,
        dir = 1,
        initial,
        key,
        label,
        inset = 12,
    }: { ratio: number; total: number; min: number; max: number; dir?: 1 | -1; initial: number; key: string; label: string; inset?: number } = $props();
    // inset：滑過時那條線上下留多少空間。在兩個圓角區塊之間留 12px；在面板的邊框上（地圖和行程資訊的左邊）用 0，線填滿整條

    let start: { x: number; px: number } | null = $state(null);
    const clampPx = (v: number) => Math.min(Math.max(min, max), Math.max(min, v));
    const px = $derived(clampPx(ratio * total));
    function set(v: number) {
        if (total > 0) ratio = clampPx(v) / total;
    }
    function save() {
        try {
            localStorage.setItem("trip.ratio." + key, String(ratio));
        } catch {
            // 私密瀏覽等情況不能存，只影響這一次
        }
    }
    function down(e: PointerEvent) {
        start = { x: e.clientX, px };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        e.preventDefault();
    }
    function move(e: PointerEvent) {
        if (start) set(start.px + dir * (e.clientX - start.x));
    }
    function up() {
        if (!start) return;
        start = null;
        save();
    }
    function onKey(e: KeyboardEvent) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        set(px + (e.key === "ArrowRight" ? 1 : -1) * dir * 16);
        save();
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
    class="split"
    class:on={!!start}
    style:--inset="{inset}px"
    role="separator"
    aria-orientation="vertical"
    aria-label={label}
    aria-valuenow={Math.round(px)}
    aria-valuemin={min}
    aria-valuemax={max}
    tabindex="0"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    ondblclick={() => ((ratio = initial), save())}
    onkeydown={onKey}
></div>

<style>
    /* 拖動的範圍比線寬（12px），線在中間 */
    .split {
        position: relative;
        flex: none;
        width: 12px;
        align-self: stretch;
        cursor: col-resize;
        touch-action: none;
        outline: none;
    }
    .split::after {
        content: "";
        position: absolute;
        top: var(--inset);
        bottom: var(--inset);
        left: calc(50% - 1px);
        width: 2px;
        border-radius: 1px;
        background: var(--accent);
        opacity: 0;
        transition: opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .split:hover::after {
            opacity: 1;
        }
    }
    .split.on::after,
    .split:focus-visible::after {
        opacity: 1;
    }
</style>
