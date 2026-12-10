<script lang="ts">
    // 圖示（viewBox 56）。stroke > 0 時加上同色描邊，讓圖示跟著旁邊的粗體一起變粗
    let { d, size = 14, stroke = 0, label = "", style = "" }: { d: string; size?: number; stroke?: number; label?: string; style?: string } = $props();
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
><path {d} /></svg>

<style>
    svg {
        flex: none;
    }
</style>
