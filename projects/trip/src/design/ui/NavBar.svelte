<script lang="ts">
    import Icon from "./Icon.svelte";
    import { glide } from "./glide";

    // 電腦的導航欄：放在頂欄中間，切換「頁面」（行程、住宿、分帳、更多）。
    // 分段控制只用在切換同一份內容的顯示方式；換頁用導航欄。手機用 TabBar。
    // 外觀和原本的分段控制一樣：灰色底軌，選中的一頁是白底、黑字粗體、淡陰影、實心圖示；沒選：灰字、一般粗細
    let { items }: { items: { label: string; icon: string; iconOn?: string; on: boolean; pick: () => void }[] } = $props();
</script>

<!-- 切換時，選中的白底從舊的一頁滑到新的一頁（glide） -->
<nav class="nav" aria-label="分頁" use:glide={undefined}>
    {#each items as t (t.label)}
        <button class:on={t.on} aria-current={t.on ? "page" : undefined} onclick={t.pick}>
            <Icon d={t.on ? (t.iconOn ?? t.icon) : t.icon} size={15} />
            <span class="w" data-text={t.label}><span class="t">{t.label}</span></span>
        </button>
    {/each}
</nav>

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
    .nav {
        display: flex;
        gap: 2px;
        padding: 3px;
        box-sizing: border-box;
        border-radius: 10px;
        background: var(--sub);
        position: relative;
        --glide-bg: var(--chip-on);
        --glide-shadow: 0 1px 3px rgba(var(--shadow-rgb), 0.14);
    }
    button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 30px;
        padding: 0 16px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        font-size: 13px;
        line-height: 1.5;
        font-weight: var(--regular);
        color: var(--ink2);
        cursor: pointer;
        position: relative;
    }
    /* 選中：白底是滑塊（glide），按鈕本身透明；字變黑、變粗有動畫 */
    button.on {
        color: var(--ink);
        font-weight: var(--bold);
    }
    /* 滑過、按下：沒選的出現深一階的灰底、字變深；選中的白底變淺灰 */
    button {
        transition:
            background-color 0.15s var(--ease),
            color 0.25s var(--ease),
            font-weight 0.25s var(--ease);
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
    button.on:active {
        background: transparent;
    }
    @media (hover: hover) {
        button.on:hover {
            background: transparent;
        }
    }
    @media (hover: hover) {
        .nav:has(button.on:hover) {
            --glide-bg: var(--chip-on-hover);
        }
    }
    .nav:has(button.on:active) {
        --glide-bg: var(--chip-on-press);
    }
    button:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
</style>
