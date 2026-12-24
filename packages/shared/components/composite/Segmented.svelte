<script lang="ts">
    import { glide } from "../../ui/glide";
    // 分段控制：中性色；選中的一段白底黑字、粗體（目前顯示的頁面）
    // tone="chip"：選中的顏色和選項（ChoiceChip）一樣（--chip-on），例如總覽地圖上切換「全部、D1、D2…」
    let {
        options,
        width = "100%",
        size = "sm",
        tone = "card",
    }: { options: { label: string; on: boolean; pick: () => void }[]; width?: string; size?: "sm" | "md"; tone?: "card" | "chip" } = $props();
</script>

<!-- 切換時，選中的白底從舊的一段滑到新的一段（glide） -->
<div class="seg" class:md={size === "md"} class:chip={tone === "chip"} role="group" use:glide={undefined} style:width style:grid-template-columns="repeat({options.length}, minmax(0, 1fr))">
    {#each options as o (o.label)}
        <button class:on={o.on} aria-pressed={o.on} onclick={o.pick}><span class="w" data-text={o.label}><span class="t">{o.label}</span></span></button>
    {/each}
</div>

<style>
    /* 字變粗時寬度不變：先用看不見的粗體字撐出寬度（::after，高 0），切換時按鈕不會變寬、後面的選項不會移動，
       滑塊往左、往右的動畫才會一樣 */
    .w {
        display: inline-grid;
        justify-items: center;
    }
    .w::after {
        content: attr(data-text);
        font-weight: var(--bold);
        height: 0;
        overflow: hidden;
        visibility: hidden;
    }
    .seg {
        display: grid;
        gap: var(--space-row);
        padding: var(--space-1);
        box-sizing: border-box;
        border-radius: var(--radius-m);
        background: var(--sub);
        position: relative;
        --glide-bg: var(--card);
        --glide-shadow: 0 1px 3px rgba(var(--shadow-rgb), 0.14);
    }
    .seg.chip {
        --glide-bg: var(--chip-on);
    }
    button {
        height: var(--control-s);
        border: 0;
        border-radius: var(--radius-s);
        font-size: var(--text-s);
        font-weight: var(--regular);
        cursor: pointer;
        background: transparent;
        color: var(--ink2);
        position: relative;
    }
    .md button {
        height: var(--control-m);
        font-size: var(--text-s);
    }
    /* 選中：白底是滑塊（glide），按鈕本身透明 */
    button.on {
        color: var(--ink);
        font-weight: var(--bold);
    }
    /* 滑過、按下：沒選的出現深一階的灰底、字變深；選中的白底變淺灰 */
    button {
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        button:hover {
            background: var(--sub-hover);
            color: var(--ink);
        }
    }
    button:active {
        background: var(--sub-press);
        color: var(--ink);
    }
    /* 剛選中時，按下的底色和滑塊用同一條曲線、同樣的時間（FAST_MS）淡出，滑塊抵達時剛好接手，中間不會空掉、閃一下 */
    button.on {
        transition:
            background-color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    button.on:active {
        background: transparent;
    }
    @media (hover: hover) {
        button.on:hover {
            background: transparent;
        }
    }
    /* 滑塊是 --card（和日期的 --chip-on 不一樣），滑過、按下也從 --card 加深，顏色才連得起來 */
    @media (hover: hover) {
        .seg:has(button.on:hover) {
            --glide-bg: color-mix(in srgb, var(--card), var(--ink) 4%);
        }
        .seg.chip:has(button.on:hover) {
            --glide-bg: var(--chip-on-hover);
        }
    }
    .seg:has(button.on:active) {
        --glide-bg: color-mix(in srgb, var(--card), var(--ink) 9%);
    }
    .seg.chip:has(button.on:active) {
        --glide-bg: var(--chip-on-press);
    }
    button:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
</style>
