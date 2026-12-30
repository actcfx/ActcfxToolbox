<script lang="ts">
    import { glide } from "../../ui/glide";
    import { reducedMotion } from "../../ui/motion";
    // 分段控制：中性色；選中的一段白底黑字、粗體（目前顯示的頁面）
    // tone="chip"：選中的顏色和選項（ChoiceChip）一樣（--chip-on），例如總覽地圖上切換「全部、D1、D2…」
    //   寬度不超過外層。每一段至少 48px，放不下時整列可以左右滑動，選中的一段自動捲到看得到的地方
    let {
        options,
        width = "100%",
        size = "sm",
        tone = "card",
    }: { options: { label: string; on: boolean; pick: () => void }[]; width?: string; size?: "sm" | "md"; tone?: "card" | "chip" } = $props();

    // chip：每一段至少這麼寬
    const MIN_W = 48;
    let seg: HTMLDivElement | undefined = $state();
    let row: HTMLDivElement | undefined = $state();
    // 放不下時每一段的寬度；0 是放得下，平均分配寬度
    let cell = $state(0);
    const picked = $derived(options.findIndex((o) => o.on));
    const columns = $derived(`repeat(${options.length}, ${cell ? `${cell}px` : "minmax(0, 1fr)"})`);
    const px = (value: string) => parseFloat(value) || 0;

    // 把一段捲到中間，只捲這一列。已經完整露出、旁邊也看得到一部分時不動。
    // 兩邊都停在一段的四分之三，不會剛好切在兩段之間
    function show(el: HTMLElement | null | undefined, smooth: boolean) {
        if (!row || !el || !cell) return;
        const step = cell + px(getComputedStyle(row).columnGap);
        const left = el.getBoundingClientRect().left - row.getBoundingClientRect().left;
        const before = Math.min(step / 4, row.scrollLeft);
        const after = Math.min(step / 4, row.scrollWidth - row.clientWidth - row.scrollLeft);
        // 上一次的捲動還沒結束時，停在目前的位置，才不會又捲走
        if (left >= before && left + cell <= row.clientWidth - after) return row.scrollTo({ left: row.scrollLeft, behavior: "instant" });
        const center = row.scrollLeft + left + cell / 2 - row.clientWidth / 2;
        row.scrollTo({ left: (Math.round(center / step - 0.25) + 0.25) * step, behavior: smooth && !reducedMotion() ? "smooth" : "instant" });
    }

    // 剛顯示、寬度或選項的數量改變時直接到位；切換時平滑地捲過去。
    // 放在量寬度的 $effect 前面：cell 改變後，畫面更新完才會再執行一次，這時才量得到新的位置
    let shown = "";
    $effect(() => {
        const layout = `${cell} ${options.length}`;
        show(row?.querySelectorAll("button")[picked], shown === layout);
        shown = layout;
    });

    $effect(() => {
        const node = seg;
        const n = options.length;
        if (tone !== "chip" || !node) return;
        const measure = () => {
            const css = getComputedStyle(node);
            const gap = px(css.columnGap);
            const room = node.clientWidth - px(css.paddingLeft);
            if (!node.clientWidth || n * (MIN_W + gap) - gap <= room - px(css.paddingRight)) cell = 0;
            // 捲到最前面或最後面時，另一邊剛好露出半段，看得出來還可以滑
            else cell = room / (Math.max(1, Math.floor(room / (MIN_W + gap) - 0.5)) + 0.5) - gap;
        };
        const ro = new ResizeObserver(measure);
        ro.observe(node);
        measure();
        return () => ro.disconnect();
    });

    // 用鍵盤移到看不到的一段時也捲出來，焦點框才不會被裁掉。Safari 在 focusin 之後才自己捲，會取代這裡的捲動，所以等到下一個影格
    function onfocusin(e: FocusEvent) {
        const el = e.target as HTMLElement;
        if (el.matches(":focus-visible")) requestAnimationFrame(() => show(el, true));
    }
</script>

<!-- 切換時，選中的白底從舊的一段滑到新的一段（glide） -->
<div class="seg nest" class:md={size === "md"} class:chip={tone === "chip"} class:scroll={cell > 0} role="group" bind:this={seg} {onfocusin} use:glide={{ clip: cell ? ".row" : undefined }} style:width style:grid-template-columns={columns}>
    <div class="row" bind:this={row} style:grid-template-columns={columns}>
        {#each options as o (o.label)}
            <button class:on={o.on} aria-pressed={o.on} onclick={o.pick}><span class="w" data-text={o.label}><span class="t">{o.label}</span></span></button>
        {/each}
    </div>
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
        box-sizing: border-box;
        background: var(--sub);
        position: relative;
        --glide-bg: var(--card);
        --glide-shadow: 0 1px 3px rgba(var(--shadow-rgb), 0.14);
    }
    .seg.chip {
        --glide-bg: var(--chip-on);
        max-width: 100%;
    }
    /* 放得下：每一段直接排在外框裡 */
    .row {
        display: contents;
    }
    /* 放不下：外框的灰底不動，裡面整列左右滑動，滑塊跟著一起移動 */
    .seg.scroll {
        display: block;
    }
    /* 比外框上下各多 4px，手指的觸控範圍才有 48px。圓角在每一段的高度剛好和外框的圓角重疊，所以內容不會超出外框 */
    .scroll .row {
        --over: calc(var(--nest-gap) + var(--space-1));
        display: grid;
        gap: inherit;
        margin: calc(var(--over) * -1) calc(var(--nest-gap) * -1);
        padding: var(--over) var(--nest-gap);
        border-radius: calc(var(--nest-radius) * 1.5);
        position: relative;
        overflow: auto hidden;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
    }
    .scroll .row::-webkit-scrollbar {
        display: none;
    }
    /* 觸控範圍只往上下加大。每一段已經夠寬，往左右加大會多出可以捲的空白 */
    .scroll button::before {
        inset: calc(var(--over) * -1) 0;
    }
    button {
        height: var(--control-s);
        border: 0;
        border-radius: var(--radius-inner);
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
