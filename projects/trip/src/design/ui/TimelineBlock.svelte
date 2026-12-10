<script lang="ts">
    import Icon from "./Icon.svelte";
    import RowActions from "./RowActions.svelte";
    import { ic } from "../icons";
    import TimelineRow from "./TimelineRow.svelte";
    import { untrack } from "svelte";
    import { swipe } from "./swipe.svelte";
    import { springTo, tracker } from "./spring";
    import type { Block, Row } from "../timeline";

    // 行程表的一張卡片：上方的交通列 + 同一地點的幾列（共用元件 TimelineRow；沒有框線，每列一段填色，中間留 2px）
    // 同一個行程的列放成一組（例如排隊和行程本身、彈性時間和前一個行程）：畫面上分開方便看，但滑過、按下、編輯和刪除都是一整組
    //   電腦：滑過一組時整組疊淡色，右邊出現編輯和刪除
    //   手機：一組可以用手指往左滑，右邊露出編輯（灰）和刪除（紅）；飯店只有編輯
    //         一直往左滑到底（超過寬度的 60%）就是刪除：刪除按鈕撐滿整列，放開後整列滑出去、高度收起來，再呼叫 ondelete
    let {
        block,
        phone = false,
        travelOpen = false,
        onTravel,
        ondelete,
    }: { block: Block; phone?: boolean; travelOpen?: boolean; onTravel?: () => void; ondelete?: (id: string) => void } = $props();

    const travel = $derived(block.travel);
    const legs = $derived(travel?.legs ?? []);
    const multi = $derived(legs.length > 1);
    const open = $derived(legs.length > 0 && travelOpen);
    const canToggle = $derived(legs.length > 0 && !block.travelLocked);

    function toggleTravel() {
        if (canToggle) onTravel?.();
    }

    // 連續、同一個 id 的列放成一組；有編輯和刪除的是主列（飯店只能編輯）
    const groups = $derived.by(() => {
        const out: { id: string; rows: Row[] }[] = [];
        for (const r of block.rows) {
            const last = out[out.length - 1];
            if (last && last.id === r.id) last.rows.push(r);
            else out.push({ id: r.id, rows: [r] });
        }
        return out.map((g) => {
            const main = g.rows.find((r) => r.actions);
            return { ...g, key: block.place + ":" + g.id, main, actions: !!main, canDelete: !!main && !main.editOnly, anchor: main?.kind === "anchor" };
        });
    });

    // 手機往左滑（像 iOS 的郵件、提醒事項）：
    //   - 按鈕固定在卡片後面，卡片移開就露出來（不用 clip-path，不必每一格重畫）
    //   - 拖動和放開後的動畫都直接改卡片的 transform（每一格一次，不經過 Svelte 重新整理），瀏覽器只要移動圖層，所以順
    //   - 放開手指：從手指的位置和速度接著動（spring.ts，和其他動畫同一條曲線）
    //   - 拖超過一半（或往左甩）就打開，不然收回；打開時點任何一列先收回；往左滑到底是刪除
    const btnW = 72;
    // 往左滑到底：超過整列寬度的這個比例就是刪除
    const FULL = 0.6;
    // 正在刪除的那一組（整列滑出去、收起來）；rowW 是那一列的寬度
    let deleting = $state("");
    let rowW = $state(0);
    // 拖到超過刪除的位置（刪除按鈕撐滿整列）
    let fullKey = $state("");
    // 正在拖或正在動的那一組（只用來加 class，拖動中不會一直改）
    let movingKey = $state("");
    const finger = tracker();

    // 每一組目前的位置、正在跑的動畫；卡片和按鈕的元素（直接改 style）
    const pos: Record<string, number> = {};
    const running: Record<string, { to: number; stop: () => void }> = {};
    const slides = new Map<string, HTMLElement>();
    const acts = new Map<string, HTMLElement>();

    function width(g: { canDelete: boolean }) {
        return g.canDelete ? btnW * 2 : btnW;
    }
    // 停下來的位置：刪除中滑出去、打開、收回
    function base(g: { key: string; canDelete: boolean }) {
        return deleting === g.key ? -rowW : swipe.key === g.key ? -width(g) : 0;
    }
    function paint(key: string, x: number) {
        pos[key] = x;
        const el = slides.get(key);
        if (el) el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
        // 往左滑到底時，刪除的字跟著卡片的右邊
        acts.get(key)?.style.setProperty("--edge", Math.max(0, rowW + x) + "px");
    }
    function animate(key: string, to: number, v: number, done?: () => void) {
        running[key]?.stop();
        const from = pos[key] ?? 0;
        movingKey = key;
        const stop = springTo(from, to, v, (x) => paint(key, x), () => {
            if (running[key]?.stop === stop) delete running[key];
            if (movingKey === key && !drag) movingKey = "";
            done?.();
        });
        running[key] = { to, stop };
    }
    // 不是手指造成的改變（例如打開另一組、點一列收回）：從目前的位置動到新的位置
    $effect(() => {
        for (const g of groups) {
            const t = base(g);
            untrack(() => {
                if (drag?.key === g.key || running[g.key]?.to === t || (pos[g.key] ?? 0) === t) return;
                animate(g.key, t, 0);
            });
        }
    });

    // 把卡片和按鈕的元素記下來
    function reg(node: HTMLElement, arg: { key: string; kind: "slide" | "act" }) {
        const map = arg.kind === "slide" ? slides : acts;
        map.set(arg.key, node);
        if (arg.kind === "slide" && pos[arg.key]) paint(arg.key, pos[arg.key]);
        return { destroy: () => map.get(arg.key) === node && map.delete(arg.key) };
    }

    // 整張卡片（往右滑沒有動作時一起移動，放開後彈回）
    let rowsEl: HTMLDivElement | undefined = $state();
    let band = 0;
    let bandStop = () => {};
    function paintBand(x: number) {
        band = x;
        if (rowsEl) rowsEl.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
    }
    // iOS 的橡皮筋：拉越遠越難拉（c = 0.55）
    const rubber = (x: number, d: number) => (1 - 1 / ((Math.abs(x) * 0.55) / d + 1)) * d * Math.sign(x);

    type G = { key: string; actions: boolean; canDelete: boolean; main?: Row };
    let drag: { key: string; x0: number; y0: number; start: number; on: boolean; dead: boolean; moved: boolean; w: number; min: number; el: HTMLElement } | null = null;

    function startDrag(x: number, y: number, el: HTMLElement, g: G) {
        if (!phone || !g.actions || deleting) return;
        const w = el.clientWidth;
        rowW = w;
        // 動畫還沒停時又按下去：從目前的位置接著拖
        running[g.key]?.stop();
        delete running[g.key];
        bandStop();
        finger.reset();
        // 可以刪除的：可以一直拖到底；只能編輯的（飯店）：打開的位置再過去就有阻力
        const min = g.canDelete ? -w : -width(g);
        drag = { key: g.key, x0: x, y0: y, start: (pos[g.key] ?? 0) + band, on: false, dead: false, moved: false, w, min, el };
    }

    let frame = 0;
    let pendX = 0;
    let pendBand = 0;
    // 回傳 true：這是往左右滑（要擋掉頁面的捲動）
    function moveDrag(x: number, y: number, g: G) {
        if (!drag || drag.key !== g.key || drag.dead) return false;
        const dx = x - drag.x0;
        const dy = y - drag.y0;
        // 先判斷方向：橫向比直向多才是往左右滑；直向就整個交給頁面捲動，這次不再理會
        if (!drag.on) {
            if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return false;
            if (Math.abs(dx) <= Math.abs(dy)) {
                drag.dead = true;
                return false;
            }
            drag.on = true;
            movingKey = g.key;
        }
        finger.add(x);
        drag.moved = true;
        const raw = drag.start + dx;
        // 往右超過收起的位置：整張卡片一起移動（橡皮筋）；往左超過最遠的位置：這一組再過去有阻力
        if (raw > 0) {
            pendX = 0;
            pendBand = rubber(raw, drag.w);
        } else {
            pendBand = 0;
            pendX = raw < drag.min ? drag.min + rubber(raw - drag.min, drag.w) : raw;
        }
        // 一格畫一次
        if (!frame) {
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (drag) {
                    paint(drag.key, pendX);
                    paintBand(pendBand);
                }
            });
        }
        // 超過刪除的位置時，刪除按鈕撐滿整列（Android 會輕輕震動一下）
        const full = g.canDelete && pendX < -drag.w * FULL;
        if (full !== (fullKey === g.key)) {
            fullKey = full ? g.key : "";
            if (full) navigator.vibrate?.(10);
        }
        return true;
    }

    function endDrag(g: G) {
        if (!drag || drag.key !== g.key) return;
        const d = drag;
        drag = null;
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
            paint(g.key, pendX);
            paintBand(pendBand);
        }
        if (d.on) {
            const from = pos[g.key] ?? 0;
            const v = finger.velocity();
            // 整張卡片彈回原位
            if (band) bandStop = springTo(band, 0, v, paintBand);
            if (fullKey === g.key && g.main) {
                // 往左滑到底：整列滑出去，再收起來刪掉（先開始動畫，再改狀態，避免畫面跳一下）
                const id = g.main.id;
                animate(g.key, -rowW, v, () => collapse(d.el, id));
                deleting = g.key;
                if (swipe.key === g.key) swipe.key = "";
            } else {
                // 打開還是收回：快速往左甩就打開、往右甩就收回；慢慢拖看位置有沒有超過一半
                const open = v < -300 ? true : v > 300 ? false : from < -width(g) / 2;
                animate(g.key, open ? -width(g) : 0, band ? 0 : v);
                fullKey = "";
                swipe.key = open ? g.key : swipe.key === g.key ? "" : swipe.key;
            }
        } else if (movingKey === g.key && !running[g.key]) movingKey = "";
        if (d.moved) suppress = true;
    }

    // 滑鼠（電腦上用 ?layout=phone 測試）：pointer events
    function down(e: PointerEvent, g: G) {
        if (e.pointerType === "touch") return;
        startDrag(e.clientX, e.clientY, e.currentTarget as HTMLElement, g);
    }
    function move(e: PointerEvent, g: G) {
        if (e.pointerType === "touch" || !drag) return;
        const wasOn = drag.on;
        if (moveDrag(e.clientX, e.clientY, g) && !wasOn) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    function up(e: PointerEvent, g: G) {
        if (e.pointerType === "touch") return;
        endDrag(g);
    }
    // 手指：touch events。判斷是往左右滑之後，擋掉頁面的捲動（pointer events 擋不掉，斜斜地滑就會被頁面捲走）
    function touchSwipe(node: HTMLElement, g: G) {
        let cur = g;
        const ts = (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            startDrag(e.touches[0].clientX, e.touches[0].clientY, node, cur);
        };
        const tm = (e: TouchEvent) => {
            if (moveDrag(e.touches[0].clientX, e.touches[0].clientY, cur) && e.cancelable) e.preventDefault();
        };
        const te = () => endDrag(cur);
        node.addEventListener("touchstart", ts, { passive: true });
        node.addEventListener("touchmove", tm, { passive: false });
        node.addEventListener("touchend", te);
        node.addEventListener("touchcancel", te);
        return {
            update(next: G) {
                cur = next;
            },
            destroy() {
                node.removeEventListener("touchstart", ts);
                node.removeEventListener("touchmove", tm);
                node.removeEventListener("touchend", te);
                node.removeEventListener("touchcancel", te);
            },
        };
    }

    // 刪除：整列滑出去後，高度收起來（同一條曲線），最後才真的刪掉
    function collapse(slide: HTMLElement, id: string) {
        const group = slide.closest<HTMLElement>(".group");
        const done = () => {
            deleting = "";
            fullKey = "";
            ondelete?.(id);
        };
        if (!group || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
        const css = getComputedStyle(document.documentElement);
        const ms = (parseFloat(css.getPropertyValue("--ease-time")) * 1000 || 470) * 0.6;
        const h = group.offsetHeight;
        const a = group.animate(
            [
                { height: h + "px", marginBottom: "0px" },
                { height: "0px", marginBottom: "-2px" },
            ],
            { duration: ms, easing: css.getPropertyValue("--ease").trim() || "ease-out", fill: "forwards" },
        );
        a.onfinish = done;
    }

    // 拖完放開時會再觸發一次點擊；滑開時點一列也只收回，不打開詳情
    let suppress = false;
    function clickCapture(e: MouseEvent) {
        if (suppress || (phone && swipe.key)) {
            e.stopPropagation();
            e.preventDefault();
            if (!suppress) swipe.key = "";
            suppress = false;
        }
    }
</script>

<div class="block" class:phone style:opacity={block.op}>
    {#if travel}
        <!-- 交通：精簡是交通工具的圖示加總時間；點一下全部的交通一起展開每一段，再點一下全部收起；電腦滑過時字後面出現編輯 -->
        <!-- 打開行程資訊時交通不能點：整行當作空白（data-blank），點了就關掉行程資訊（由頁面的 closeOnBlank 處理） -->
        <div class="travelrow" data-blank={block.travelLocked ? "" : undefined}>
            {#if canToggle}
                <button class="travel can" class:open style:opacity={block.travelOp} title={open ? "點一下收起全部的交通" : "點一下展開全部的交通"} onclick={toggleTravel}>
                    {@render travelBody()}
                </button>
            {:else}
                <div class="travel" class:open style:opacity={block.travelOp}>{@render travelBody()}</div>
            {/if}
            {#if !phone && !block.travelLocked}<span class="travelact"><RowActions what="交通" editOnly size="sm" /></span>{/if}
        </div>
    {/if}

    <div class="rows" bind:this={rowsEl}>
        {#each groups as g (g.key)}
            <div class="group">
                <!-- 按鈕固定在卡片後面，卡片移開就露出來；卡片的底色（.slide）蓋住列和列之間的空隙，收起時看不到按鈕 -->
                {#if phone && g.actions}
                    <div
                        class="swipeact"
                        class:full={fullKey === g.key || deleting === g.key}
                        class:dragging={movingKey === g.key}
                        style:width="{fullKey === g.key || deleting === g.key ? rowW : width(g)}px"
                        aria-hidden={swipe.key !== g.key}
                        use:reg={{ key: g.key, kind: "act" }}
                    >
                        <button class="sw edit" aria-label="編輯行程" tabindex={swipe.key === g.key ? 0 : -1}><Icon d={ic.edit} size={22} /><span class="t">編輯</span></button>
                        {#if g.canDelete}<button class="sw del" aria-label="刪除行程" tabindex={swipe.key === g.key ? 0 : -1}><Icon d={ic.trash} size={22} /><span class="t">刪除</span></button>{/if}
                    </div>
                {/if}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                    class="slide"
                    class:dragging={movingKey === g.key}
                    use:reg={{ key: g.key, kind: "slide" }}
                    use:touchSwipe={g}
                    onpointerdown={(e) => down(e, g)}
                    onpointermove={(e) => move(e, g)}
                    onpointerup={(e) => up(e, g)}
                    onpointercancel={(e) => up(e, g)}
                    onclickcapture={clickCapture}
                >
                    {#each g.rows as r (r.id + r.kind + r.name)}
                        <!-- 電腦：編輯和刪除放在主行程那一列（有附屬行程時也一樣），滑過這一組才出現 -->
                        <!-- 打開行程資訊時，只有選中的那一組有編輯和刪除；其他的是半啟用（可以點來切換、可以拖，但不顯示） -->
                        {#if !phone && r === g.main && (!block.selId || g.rows.some((x) => x.id === block.selId))}
                            <TimelineRow row={r} {phone}>
                                {#snippet actions()}<span class="act"><RowActions what="行程" editOnly={!g.canDelete} /></span>{/snippet}
                            </TimelineRow>
                        {:else}
                            <TimelineRow row={r} {phone} />
                        {/if}
                    {/each}
                </div>
            </div>
        {/each}
    </div>
</div>

{#snippet travelBody()}
    {#if open}
        {#each legs as lg, i (i)}
            <span class="leg"><Icon d={lg.icon} size={14} /><span class="t">{lg.text}</span></span>
        {/each}
    {:else}
        <span class="compact">
            {#if multi}
                {#each legs as lg, i (i)}{#if i}<span class="t sep" aria-hidden="true">›</span>{/if}<Icon d={lg.icon} size={14} />{/each}
            {:else}
                <Icon d={travel?.icon ?? ""} size={14} />
            {/if}
            <span class="t total">{travel?.text}</span>
        </span>
    {/if}
{/snippet}

<style>
    .block {
        display: flex;
        flex-direction: column;
        color: var(--ink);
        font-size: 16px;
        line-height: 24px;
    }

    /* 交通列 */
    .travel {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 4px;
        /* 編輯按鈕沒有外框，所以維持原本的高度 */
        min-height: 30px;
        box-sizing: border-box;
        margin: 0 0 0 30px;
        padding: 0 0 0 18px;
        border: 0;
        border-left: 2px dotted var(--sep);
        background: transparent;
        font-size: 14px;
        line-height: 21px;
        color: var(--ink2);
        text-align: left;
    }
    .travel.open {
        padding: 6px 0 6px 18px;
    }
    .travel.can {
        cursor: pointer;
    }
    .compact,
    .leg {
        display: flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
    }
    .leg {
        gap: 5px;
        white-space: normal;
    }
    .sep {
        opacity: 0.6;
    }
    .total {
        margin-left: 1px;
    }

    /* 交通列：電腦滑過時，字後面出現編輯（沒有底色方框）；可以點的交通滑過加底線、按下變淡 */
    .travelrow {
        display: flex;
        align-items: center;
    }
    .travelact {
        display: flex;
        opacity: 0;
    }
    .travelrow:has(:focus-visible) .travelact {
        opacity: 1;
    }
    @media (hover: hover) {
        .travelrow:hover .travelact {
            opacity: 1;
        }
    }
    /* 點一下會一起展開（收起）全部的交通，所以滑到任何一個交通，全部的交通都一起出現底線 */
    @media (hover: hover) {
        :global(html:has(.travel.can:hover)) .travel.can .total,
        :global(html:has(.travel.can:hover)) .travel.can .leg .t {
            text-decoration: underline;
            text-underline-offset: 3px;
        }
    }
    .travel.can:active {
        opacity: 0.6 !important;
    }

    /* 卡片裡的列 */
    /* 行程卡可以拖動，所以有陰影 */
    .rows {
        display: flex;
        flex-direction: column;
        gap: 2px;
        border-radius: 12px;
        overflow: hidden;
        box-shadow: var(--card-shadow);
        transition: box-shadow 0.25s var(--ease);
    }
    /* 電腦：卡片可以拖動，滑鼠移上去時陰影變大（像被拿起來） */
    @media (hover: hover) {
        .block:not(.phone) .rows:hover {
            box-shadow: var(--card-lift);
        }
    }
    /* 選了行程時，其他卡片和交通淡出、淡入 */
    .block,
    .travel {
        transition: opacity 0.25s var(--ease);
    }
    .group {
        position: relative;
        overflow: hidden;
        display: flex;
        flex-direction: column;
    }
    .slide {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 2px;
        /* 位置由程式直接改 transform（拖動和 spring 動畫），不用 CSS transition */
        touch-action: pan-y;
    }
    /* 手機：卡片的底色和頁面一樣，蓋住列和列之間 2px 的空隙，後面的按鈕才不會露出來；
       will-change 讓卡片自己一個圖層，移動時不用重畫 */
    .block.phone .slide {
        background: var(--bg);
        will-change: transform;
    }
    /* 電腦：滑過一組時不疊色，只出現主行程右邊的編輯和刪除（和注意事項一樣只亮圖示）；按下時疊一層淡色 */
    /* 按的是編輯和刪除（安全區）或 +N、勉強這類文字按鈕時不疊，那些按鈕有自己的效果 */
    .group:active:not(:has(:global(.ra:active), :global(button:active))) :global(.row)::after {
        opacity: 1;
    }
    /* 編輯和刪除：TimelineRow 外面那一層（安全區，有底色，會蓋住字）和裡面的按鈕都一起藏起來，
       只有滑鼠在這一組上面（或用鍵盤選到）才出現；不然右邊的字會被底色蓋住 */
    .act {
        display: flex;
    }
    .group :global(.act) {
        opacity: 0;
    }
    .group:has(:focus-visible) :global(.act) {
        opacity: 1;
    }
    @media (hover: hover) {
        .group:hover :global(.act) {
            opacity: 1;
        }
    }
    /* 手機：往左滑開後露出的按鈕（iOS 郵件、提醒事項的做法） */
    .swipeact {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        display: flex;
    }
    .sw {
        width: 72px;
        border: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        color: #ffffff;
        font-size: 13px;
        font-weight: var(--bold);
        cursor: pointer;
    }
    .sw.edit {
        background: var(--swipe-edit);
    }
    .sw.del {
        background: var(--warn);
    }
    /* 往左滑到底：編輯收起來，刪除撐滿整列；刪除的字跟著卡片的右邊（--edge）移動 */
    .sw {
        transition:
            width var(--ease-time) var(--ease),
            padding var(--ease-time) var(--ease);
        overflow: hidden;
        flex: none;
    }
    .swipeact.full .sw.edit {
        width: 0;
    }
    .swipeact.full .sw.del {
        flex: 1;
        width: auto;
        align-items: flex-start;
        padding-left: calc(var(--edge) + 24px);
    }
    .swipeact.dragging .sw {
        transition:
            width var(--ease-time) var(--ease),
            padding 0s;
    }
</style>
