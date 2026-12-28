<script lang="ts">
    import GlassSurface from "../base/GlassSurface.svelte";
    import Icon from "../base/Icon.svelte";
    import { glide } from "../../ui/glide";

    // 導航與分頁列：切換主要頁面（行程、景點、地圖、分帳、更多）。
    // 分段控制（Segmented）只用來切換同一份內容的顯示方式；換頁用 NavBar。
    //   電腦（預設）：.nav.nest 圓角底軌（外框留白 4px、圓角 12px），選中為白底滑塊（glide）與實心圖示。flushPhone 只給章節連結在手機（760px 以下）使用。
    //   手機（phone = true）：獨立固定在畫面底部，不和頂欄放在一起。以 GlassSurface 包裝的懸浮毛玻璃膠囊（nav.tabbar），選中為淡色膠囊與 24px 圖示。膠囊平常由分頁自己畫，滑塊只在切換時出現（glide 的 mask）。
    //     位置由元件自己決定，頁面不用再包一層；頁面內容的底部留 120px 加安全區。底部面板開著時傳 behind，暫停背景模糊。
    type Item = {
        label: string;
        icon?: string;
        iconOn?: string;
        on: boolean;
        shift?: boolean;
    } & ({ href: string; pick?: never } | { href?: never; pick: () => void });

    let {
        items,
        label = "分頁",
        phone = false,
        flushPhone = false,
        behind = false,
    }: {
        items: Item[];
        label?: string;
        phone?: boolean;
        flushPhone?: boolean;
        behind?: boolean;
    } = $props();
    const sections = $derived(items.length > 0 && items.every(item => item.href?.startsWith("#")));
    let hash = $state("");
    // 換頁的連結：點了馬上選中，不等下一頁載入；下一頁給新的 items 之後，以 items 的 on 為準
    let picked = $state("");
    $effect(() => {
        void items;
        picked = "";
    });
    function pick(e: MouseEvent, href: string) {
        if (sections || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        picked = href;
    }
    let barNode: HTMLElement;

    // 章節連結保留原生錨點和瀏覽紀錄。使用者直接捲動時，也更新滑塊。
    $effect(() => {
        if (!sections) return;
        const links = items.map(item => item.href!);
        let frame = 0;
        function sync() {
            frame = 0;
            const bottom = barNode.getBoundingClientRect().bottom;
            // 捲動終點由章節標題的 scroll-margin-top 決定，容許次像素捨入。
            const first = document.getElementById(links[0].slice(1));
            const margin = first ? parseFloat(getComputedStyle(first).scrollMarginTop) : 0;
            const limit = Math.max(bottom, margin || 0) + 1;
            let current = links[0];
            for (const link of links) {
                const heading = document.getElementById(link.slice(1));
                if (heading && heading.getBoundingClientRect().top <= limit) current = link;
            }
            if (current === hash) return;
            hash = current;
            const tab = barNode.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(current)}"]`);
            if (tab && barNode.scrollWidth > barNode.clientWidth) {
                const left = tab.offsetLeft;
                const right = left + tab.offsetWidth;
                if (left < barNode.scrollLeft) barNode.scrollLeft = left;
                if (right > barNode.scrollLeft + barNode.clientWidth) barNode.scrollLeft = right - barNode.clientWidth;
            }
        }
        function schedule() {
            if (!frame) frame = requestAnimationFrame(sync);
        }
        schedule();
        window.addEventListener("scroll", schedule);
        window.addEventListener("resize", schedule);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
        };
    });
</script>

{#snippet bar()}
    <!-- 切換時，選中的底塊從舊的一頁滑到新的一頁（glide） -->
    <nav
        class={phone ? "tabbar" : "nav nest"}
        bind:this={barNode}
        class:sections
        class:flush-phone={flushPhone && !phone}
        aria-label={label}
        use:glide={phone ? { mask: true } : undefined}
        style:grid-template-columns={phone ? `repeat(${items.length}, minmax(0, 1fr))` : undefined}
    >
        {#each items as t (t.label)}
            {@const active = sections && hash ? t.href === hash : picked ? t.href === picked : t.on}
            {#snippet content()}
                {#if t.icon}
                    <Icon d={active ? (t.iconOn ?? t.icon) : t.icon} size={phone ? 24 : 16} shift={phone && t.shift} />
                {/if}
                <span class="w" data-text={t.label}><span class="t">{t.label}</span></span>
            {/snippet}
            {#if t.href !== undefined}
                <a
                    href={t.href}
                    data-astro-reload={sections ? "" : undefined}
                    class="item"
                    class:on={active}
                    aria-current={active ? (sections ? "location" : "page") : undefined}
                    onclick={(e) => pick(e, t.href)}
                >
                    {@render content()}
                </a>
            {:else}
                <button type="button" class="item" class:on={t.on} aria-label={phone ? t.label : undefined} aria-current={t.on ? "page" : undefined} onclick={t.pick}>
                    {@render content()}
                </button>
            {/if}
        {/each}
    </nav>
{/snippet}

{#if phone}
    <div class="tabwrap" class:behind>
        <GlassSurface shadow="bar" radius="var(--radius-full)">
            {@render bar()}
        </GlassSurface>
    </div>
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
    a.item {
        text-decoration: none;
    }
    a.item:hover {
        text-decoration: none;
    }
    @media (max-width: 760px) {
        .nav a.item {
            height: var(--control-l);
            padding: 0 var(--space-1);
        }
    }
    .nav.sections:has(a.item) {
        scrollbar-width: thin;
    }
    @media (max-width: 760px) {
        .nav.sections .item {
            padding-inline: var(--space-2);
        }
    }
    .item {
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        background: transparent;
        line-height: var(--line-s);
        font-weight: var(--regular);
        color: var(--ink2);
        cursor: pointer;
        position: relative;
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 選中：底塊是滑塊（glide），按鈕本身透明；字變深有動畫 */
    .item.on {
        color: var(--ink);
        font-weight: var(--bold);
    }
    /* 剛選中時，按下的底色和滑塊用同一條曲線、同樣的時間（FAST_MS）淡出，滑塊抵達時剛好接手，中間不會空掉、閃一下 */
    .item.on {
        transition:
            background-color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .item:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }

    /* 電腦變體（頂欄內嵌底軌）：放不下時橫向捲動，文字不換行 */
    .nav {
        display: flex;
        width: fit-content;
        max-width: 100%;
        overflow-x: auto;
        scrollbar-width: none;
        gap: var(--space-row);
        box-sizing: border-box;
        background: var(--sub);
        position: relative;
        --glide-bg: var(--chip-on);
        --glide-shadow: 0 1px 3px rgba(var(--shadow-rgb), 0.14);
    }
    .nav .item {
        flex: none;
        white-space: nowrap;
        gap: var(--space-1);
        height: var(--control-s);
        padding: 0 var(--space-3);
        border-radius: var(--radius-inner);
        font-size: var(--text-s);
    }
    /* 分頁比外框矮：看不見的範圍往上下多出外框的留白，整條外框的高度都按得到。不超出外框，所以不會出現捲軸 */
    .nav .item::before {
        content: "";
        position: absolute;
        inset: calc(var(--nest-gap) * -1) 0;
    }
    /* 日語動詞新頁面在手機（760px 以下）的章節列：底軌和分頁一樣高，外圍留白由頂欄設定（觸控範圍 48px） */
    @media (max-width: 760px) {
        .nav.flush-phone {
            --nest-gap: var(--nav-edge);
            --nest-radius: calc(var(--radius-s) + var(--nest-gap) * var(--corner-scale));
            background-clip: content-box;
        }
        .nav.flush-phone .item {
            height: var(--nav-item-height);
            padding-inline: var(--space-3);
        }
    }
    @media (hover: hover) {
        .nav .item:hover {
            background: var(--sub-hover);
            color: var(--ink);
        }
        .nav .item.on:hover {
            background: transparent;
        }
        .nav:has(.item.on:hover) {
            --glide-bg: var(--chip-on-hover);
        }
    }
    .nav .item:active {
        background: var(--sub-press);
        color: var(--ink);
    }
    .nav .item.on:active {
        background: transparent;
    }
    .nav:has(.item.on:active) {
        --glide-bg: var(--chip-on-press);
    }

    /* 手機變體（外層由 GlassSurface 畫毛玻璃與陰影）：左右各留 16px，離底部 12px 加上 iPhone 的 Home 指示條 */
    .tabwrap {
        z-index: 10;
        position: fixed;
        left: 16px;
        right: 16px;
        bottom: calc(var(--tabbar-gap) + env(safe-area-inset-bottom));
    }
    /* 底部面板開啟與滑動期間暫停毛玻璃模糊，避免手機 WebKit 每格重算背景模糊造成卡頓；
       底色是毛玻璃的半透明色疊在頁面底色上，和有模糊時看起來一樣，切換時不會變色 */
    .tabwrap.behind :global(.glass) {
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        background: linear-gradient(var(--glass), var(--glass)) var(--bg);
    }
    .tabbar {
        height: var(--tabbar-height);
        box-sizing: border-box;
        padding: var(--space-1);
        display: grid;
        gap: var(--space-row);
        border-radius: var(--radius-full);
        corner-shape: round;
        position: relative;
        --glide-bg: var(--tab-on);
    }
    .tabbar .item {
        height: 56px;
        border-radius: var(--radius-full);
        corner-shape: round;
        flex-direction: column;
        gap: var(--space-1);
        font-size: var(--text-xs);
        -webkit-tap-highlight-color: transparent;
    }
    /* 按下：按鈕自己的底色（和行程卡按下一樣深，不疊遮罩） */
    .tabbar .item:active {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), transparent);
    }
    /* 選中：沒有滑動時由分頁自己畫淡色膠囊；按下時混進一樣多的顏色 */
    .tabbar .item.on {
        background: var(--tab-on);
    }
    .tabbar .item.on:active {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), var(--tab-on));
    }
    /* 滑動時（data-glide 由 glide 設定）：底色直接換，不播放漸變。滑塊抵達之前，剛選中的分頁沒有底色，按下的顏色也不留下來 */
    .tabbar:global([data-glide]) .item {
        transition: color calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .tabbar:global([data-glide="run"]) .item.on {
        background: transparent;
    }
</style>
