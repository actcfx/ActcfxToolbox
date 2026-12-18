<script lang="ts">
    import GlassSurface from "./GlassSurface.svelte";
    import Icon from "./Icon.svelte";
    import { glide } from "./glide";

    // 導航與分頁列：切換主要頁面（行程、景點、地圖、分帳、更多）。
    // 分段控制（Segmented）只用來切換同一份內容的顯示方式；換頁用 NavBar。
    //   電腦（預設）：放在頂欄中間的圓角底軌，選中為白底滑塊（glide）與實心圖示。
    //   手機（phone = true）：以 GlassSurface 包裝的懸浮毛玻璃膠囊（nav.tabbar），選中為淡色膠囊滑塊與 24px 圖示。
    let {
        items,
        phone = false,
    }: {
        items: { label: string; icon: string; iconOn?: string; on: boolean; pick: () => void; shift?: boolean }[];
        phone?: boolean;
    } = $props();
</script>

{#snippet bar()}
    <!-- 切換時，選中的底塊從舊的一頁滑到新的一頁（glide） -->
    <nav
        class={phone ? "tabbar" : "nav"}
        aria-label="分頁"
        use:glide={undefined}
        style:grid-template-columns={phone ? `repeat(${items.length}, minmax(0, 1fr))` : undefined}
    >
        {#each items as t (t.label)}
            <button
                class:on={t.on}
                aria-label={phone ? t.label : undefined}
                aria-current={t.on ? "page" : undefined}
                onclick={t.pick}
            >
                <Icon d={t.on ? (t.iconOn ?? t.icon) : t.icon} size={phone ? 24 : 15} shift={phone && t.shift} />
                <span class="w" data-text={t.label}><span class="t">{t.label}</span></span>
            </button>
        {/each}
    </nav>
{/snippet}

{#if phone}
    <GlassSurface shadow="bar" radius="31px">
        {@render bar()}
    </GlassSurface>
{:else}
    {@render bar()}
{/if}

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
    button {
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        background: transparent;
        line-height: 1.5;
        font-weight: var(--regular);
        color: var(--ink2);
        cursor: pointer;
        position: relative;
        transition:
            background-color 0.15s var(--ease),
            color 0.25s var(--ease);
    }
    /* 選中：底塊是滑塊（glide），按鈕本身透明；字變深有動畫 */
    button.on {
        color: var(--ink);
        font-weight: var(--bold);
    }
    button:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }

    /* 電腦變體（頂欄內嵌底軌） */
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
    .nav button {
        gap: 6px;
        height: 30px;
        padding: 0 16px;
        border-radius: 8px;
        font-size: 13px;
    }
    @media (hover: hover) {
        .nav button:hover {
            background: var(--sub-hover);
            color: var(--ink);
        }
        .nav button.on:hover {
            background: transparent;
        }
        .nav:has(button.on:hover) {
            --glide-bg: var(--chip-on-hover);
        }
    }
    .nav button:active {
        background: var(--sub-press);
        color: var(--ink);
    }
    .nav button.on:active {
        background: transparent;
    }
    .nav:has(button.on:active) {
        --glide-bg: var(--chip-on-press);
    }

    /* 手機變體（外層由 GlassSurface 畫毛玻璃與陰影） */
    .tabbar {
        height: 62px;
        box-sizing: border-box;
        padding: 4px;
        display: grid;
        gap: 2px;
        border-radius: 31px;
        position: relative;
        --glide-bg: var(--tab-on);
    }
    .tabbar button {
        height: 54px;
        border-radius: 27px;
        flex-direction: column;
        gap: 3px;
        font-size: 10px;
        -webkit-tap-highlight-color: transparent;
    }
    /* 按下：按鈕自己的底色（和行程卡按下一樣深，不疊遮罩） */
    .tabbar button:active {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), transparent);
    }
</style>
