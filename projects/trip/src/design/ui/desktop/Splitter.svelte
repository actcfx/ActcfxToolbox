<script lang="ts" module>
    // 讀出這台裝置上次的大小（頁面在建立 Splitter 之前就要知道寬度）
    export function loadSize(k: string, fallback: number) {
        try {
            const n = Number(localStorage.getItem("trip.size." + k));
            return n > 0 ? n : fallback;
        } catch {
            return fallback;
        }
    }
</script>

<script lang="ts">
    // 拖動邊界調整大小（電腦）：放在兩個區塊之間，或某個區塊的邊上。
    // 往右拖時 value 變大（dir = 1，例如左邊的景點池）或變小（dir = -1，例如右邊的地圖）；限制在 min 到 max 之間。
    // 滑過時出現一條細線，游標變成左右箭頭；按兩下回到預設值。鍵盤：選到後用左右鍵調整。
    // 大小記在這台裝置（key），下次打開一樣。
    let {
        value = $bindable(),
        min,
        max,
        dir = 1,
        initial,
        key,
        label,
    }: { value: number; min: number; max: number; dir?: 1 | -1; initial: number; key: string; label: string } = $props();

    let start: { x: number; v: number } | null = $state(null);
    const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
    function save() {
        try {
            localStorage.setItem("trip.size." + key, String(value));
        } catch {
            // 私密瀏覽等情況不能存，只影響這一次
        }
    }
    function down(e: PointerEvent) {
        start = { x: e.clientX, v: value };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        e.preventDefault();
    }
    function move(e: PointerEvent) {
        if (start) value = clamp(start.v + dir * (e.clientX - start.x));
    }
    function up() {
        if (!start) return;
        start = null;
        save();
    }
    function key_(e: KeyboardEvent) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        value = clamp(value + (e.key === "ArrowRight" ? 1 : -1) * dir * 16);
        save();
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
    class="split"
    class:on={!!start}
    role="separator"
    aria-orientation="vertical"
    aria-label={label}
    aria-valuenow={value}
    aria-valuemin={min}
    aria-valuemax={max}
    tabindex="0"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    ondblclick={() => ((value = clamp(initial)), save())}
    onkeydown={key_}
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
        top: 12px;
        bottom: 12px;
        left: 5px;
        width: 2px;
        border-radius: 1px;
        background: var(--accent);
        opacity: 0;
        transition: opacity 0.15s var(--ease);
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
