<script lang="ts">
    // 圖示（viewBox 56）。stroke > 0 時加上同色描邊，讓圖示跟著旁邊的粗體一起變粗；
    // shift：部分圖示（如定位點 ic.pin / ic.pinFill）在 viewBox 內偏左上，往右下移回中心
    let { d, size = 16, stroke = 0, shift = false, label = "", style = "" }: { d: string; size?: number; stroke?: number; shift?: boolean; label?: string; style?: string } = $props();
</script>

<svg
    width={size}
    height={size}
    viewBox="0 0 56 56"
    fill="currentColor"
    stroke={stroke ? "currentColor" : undefined}
    stroke-width={stroke || undefined}
    stroke-linejoin="round"
    role={label ? "img" : undefined}
    aria-label={label || undefined}
    aria-hidden={label ? undefined : "true"}
    {style}
><path {d} transform={shift ? "translate(11 4)" : undefined} /></svg>

<style>
    svg {
        flex: none;
    }
</style>
