<script lang="ts">
    import Icon from "./Icon.svelte";
    import { glide } from "./glide";

    // 手機的分頁列（iOS 新版的懸浮式）：浮在底部上方的圓角膠囊，半透明、模糊下面的內容；電腦用 NavBar。
    // 每個分頁是圓角膠囊形的按鈕；選中：淡色的底、實心圖示、黑字粗體；沒選：灰色。按下時疊一層淡色
    let { items }: { items: { label: string; icon: string; iconOn?: string; on: boolean; pick: () => void; shift?: boolean }[] } = $props();
</script>

<!-- 切換時，選中的淡色膠囊從舊的分頁滑到新的分頁（glide） -->
<nav class="tabbar" aria-label="分頁" use:glide={undefined} style:grid-template-columns="repeat({items.length}, minmax(0, 1fr))">
    {#each items as t (t.label)}
        <button class:on={t.on} aria-label={t.label} aria-current={t.on ? "page" : undefined} onclick={t.pick}>
            <span class="tabicon" class:shift={t.shift}><Icon d={t.on ? (t.iconOn ?? t.icon) : t.icon} size={24} /></span>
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
    .tabbar {
        height: 62px;
        box-sizing: border-box;
        padding: 4px;
        display: grid;
        gap: 2px;
        border-radius: 31px;
        position: relative;
        --glide-bg: var(--tab-on);
        background: var(--glass);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);
        box-shadow:
            0 6px 24px rgba(var(--shadow-rgb), 0.16),
            0 0 0 0.5px var(--glass-edge);
    }
    button {
        height: 54px;
        border: 0;
        border-radius: 27px;
        background: transparent;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        font-size: 10px;
        line-height: 1.5;
        color: var(--ink2);
        font-weight: var(--regular);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        position: relative;
        transition:
            color 0.25s var(--ease),
            font-weight 0.25s var(--ease),
            background-color 0.15s var(--ease);
    }
    /* 選中：淡色的底是滑塊（glide），按鈕本身透明 */
    button.on {
        color: var(--ink);
        font-weight: var(--bold);
    }
    /* 按下：按鈕自己的底色（和行程卡按下一樣深，不疊遮罩） */
    button:active {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), transparent);
    }
    button:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
    .tabicon {
        display: flex;
    }
    /* 景點的圖示（定位點）在 viewBox 裡偏左上，移回中間 */
    .tabicon.shift :global(path) {
        transform: translate(11px, 4px);
    }
</style>
