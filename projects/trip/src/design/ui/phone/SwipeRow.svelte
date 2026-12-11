<script lang="ts">
    import type { Snippet } from "svelte";
    import { untrack } from "svelte";
    import Icon from "../Icon.svelte";
    import { ic } from "../../icons";
    import { swipe } from "../swipe.svelte";
    import { springTo, tracker } from "../spring";

    // 手機的往左滑（共用元件，像 iOS 的郵件、提醒事項）：行程卡（行程表的每一組、景點池）都用這一個，改這裡就全部一起改。
    //   - 往左滑：右邊露出複製（藍）、編輯（灰）和刪除（紅）；只能編輯的（飯店）只有編輯；超過按鈕寬度時按鈕會拉長，不會露出卡片底色
    //   - 往左滑到底（超過寬度的 60%／三個按鈕為 70%）是刪除：刪除按鈕撐滿目前露出的整段寬度，放開後整列滑出去、高度收起來，再呼叫 ondelete
    //   - 往右滑沒有動作：整張卡片跟著手指移動（越拉越難拉，iOS 的橡皮筋），放開後彈回；onband 有給時由外層移動（例如行程卡片整張一起動）
    //   - 按鈕固定在卡片後面，卡片移開就露出來；拖動和放開後的動畫都直接改 transform（每一格一次），所以順
    //   - 放開手指：從手指的位置和速度接著動（spring.ts，和其他動畫同一條曲線）；快速往左甩就打開、往右甩就收回
    //   - 手指用 touch events：判斷是往左右滑之後擋掉頁面的捲動；直向比較多就交給頁面捲動
    //   - 同一時間只能滑開一個（swipe.key）；滑開時點一下只收回，不打開詳情
    let {
        key,
        enabled = true,
        canDelete = true,
        what = "",
        dragId,
        cover = "var(--bg)",
        gap = 0,
        radius = 0,
        shadow = false,
        collapse: canCollapse = true,
        onband,
        oncopy,
        onedit,
        ondelete,
        children,
    }: {
        key: string;
        enabled?: boolean;
        canDelete?: boolean;
        what?: string;
        dragId?: string;
        cover?: string;
        gap?: number;
        radius?: number;
        shadow?: boolean;
        collapse?: boolean;
        onband?: (x: number) => void;
        oncopy?: () => void;
        onedit?: () => void;
        ondelete?: () => void;
        children: Snippet;
    } = $props();

    const count = $derived(1 + (canDelete ? 1 : 0) + (oncopy ? 1 : 0));
    const btnW = $derived(count === 3 ? 64 : 72);
    const FULL = $derived(count === 3 ? 0.7 : 0.6);
    const width = $derived(btnW * count);

    let wrap: HTMLDivElement | undefined = $state();
    let slide: HTMLDivElement | undefined = $state();
    let acts: HTMLDivElement | undefined = $state();
    let rowW = $state(0);
    let deleting = $state(false);
    let full = $state(false);
    let moving = $state(false);
    // 按鈕要不要建立：卡片往左移了才建立
    let shown = $state(false);
    const openPx = (x: number) => Math.max(width, Math.ceil(-x) + 1) + "px";
    // 按鈕剛建立（或按鈕總寬改變）時，先把目前露出的寬度設好，避免卡片與按鈕間露出底色
    $effect(() => {
        if (acts) acts.style.setProperty("--open", openPx(pos));
    });
    const finger = tracker();

    let pos = 0;
    let band = 0;
    let running: { to: number; stop: () => void } | null = null;
    let bandStop = () => {};

    function paint(x: number) {
        pos = x;
        const t = x + (onband ? 0 : band);
        if (slide) slide.style.transform = t ? `translate3d(${t}px, 0, 0)` : "";
        // 按鈕寬度至少覆蓋目前露出的距離（多 1px 藏在卡片後面，避免高解析度螢幕出現細縫），超過按鈕寬度或橡皮筋拉過頭都不會露出底色
        acts?.style.setProperty("--open", openPx(x));
        // 卡片沒有往左移時，按鈕根本不建立（不是用遮罩蓋住）：收起時後面什麼都沒有，圓角邊緣不會透出紅色、灰色
        if ((x < 0) !== shown) shown = x < 0;
    }
    function paintBand(x: number) {
        band = x;
        if (onband) onband(x);
        else paint(pos);
    }
    function animate(to: number, v: number, done?: () => void) {
        running?.stop();
        moving = true;
        const stop = springTo(pos, to, v, paint, () => {
            if (running?.stop === stop) running = null;
            if (!drag) moving = false;
            done?.();
        });
        running = { to, stop };
    }
    // 停下來的位置：刪除中滑出去、打開、收回
    const base = $derived(deleting ? -rowW : swipe.key === key ? -width : 0);
    // 不是手指造成的改變（例如打開另一個、點一下收回）：從目前的位置動到新的位置
    $effect(() => {
        const t = base;
        untrack(() => {
            if (drag || running?.to === t || pos === t) return;
            animate(t, 0);
        });
    });

    // iOS 的橡皮筋：拉越遠越難拉（c = 0.55）
    const rubber = (x: number, d: number) => (1 - 1 / ((Math.abs(x) * 0.55) / d + 1)) * d * Math.sign(x);

    let drag: { x0: number; y0: number; start: number; on: boolean; dead: boolean; moved: boolean; w: number; min: number } | null = null;
    let frame = 0;
    let pendX = 0;
    let pendBand = 0;

    function startDrag(x: number, y: number) {
        // 用手指滑完不會有那一下點擊，所以「擋掉放開後的點擊」在下一次按下時就清掉，不然下一次點一下會被擋掉
        suppress = false;
        if (!enabled || deleting || !slide) return;
        const w = slide.clientWidth;
        rowW = w;
        // 動畫還沒停時又按下去：從目前的位置接著拖
        running?.stop();
        running = null;
        bandStop();
        finger.reset();
        // 可以刪除的：可以一直拖到底；只能編輯的：打開的位置再過去就有阻力
        const min = canDelete ? -w : -width;
        drag = { x0: x, y0: y, start: pos + band, on: false, dead: false, moved: false, w, min };
    }
    // 回傳 true：這是往左右滑（要擋掉頁面的捲動）
    function moveDrag(x: number, y: number) {
        if (!drag || drag.dead) return false;
        // 長按浮起來在拖移順序（reorder.ts）：這次不是往左滑
        if (swipe.reorder) {
            drag.dead = true;
            return false;
        }
        const dx = x - drag.x0;
        const dy = y - drag.y0;
        if (!drag.on) {
            if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return false;
            if (Math.abs(dx) <= Math.abs(dy)) {
                drag.dead = true;
                return false;
            }
            drag.on = true;
            moving = true;
        }
        finger.add(x);
        drag.moved = true;
        const raw = drag.start + dx;
        if (raw > 0) {
            pendX = 0;
            pendBand = rubber(raw, drag.w);
        } else {
            pendBand = 0;
            pendX = raw < drag.min ? drag.min + rubber(raw - drag.min, drag.w) : raw;
        }
        if (!frame) {
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (drag) {
                    paint(pendX);
                    paintBand(pendBand);
                }
            });
        }
        // 超過刪除的位置時，刪除按鈕撐滿整列（Android 會輕輕震動一下）
        const f = canDelete && pendX < -drag.w * FULL;
        if (f !== full) {
            full = f;
            if (f) navigator.vibrate?.(10);
        }
        return true;
    }
    function endDrag() {
        if (!drag) return;
        const d = drag;
        drag = null;
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
            paint(pendX);
            paintBand(pendBand);
        }
        if (d.on) {
            const v = finger.velocity();
            if (band) bandStop = springTo(band, 0, v, paintBand);
            if (full) {
                // 往左滑到底：整列滑出去，再收起來刪掉（先開始動畫，再改狀態，避免畫面跳一下）
                animate(-rowW, v, collapse);
                deleting = true;
                if (swipe.key === key) swipe.key = "";
            } else {
                const open = v < -300 ? true : v > 300 ? false : pos < -width / 2;
                animate(open ? -width : 0, band ? 0 : v);
                swipe.key = open ? key : swipe.key === key ? "" : swipe.key;
            }
        } else if (!running) moving = false;
        if (d.moved) suppress = true;
    }

    // 刪除：整列滑出去後，高度收起來（同一條曲線），最後才真的刪掉
    function collapse() {
        const done = () => {
            ondelete?.();
            deleting = false;
            full = false;
        };
        if (!canCollapse || !wrap || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
        const css = getComputedStyle(document.documentElement);
        const ms = (parseFloat(css.getPropertyValue("--ease-time")) * 1000 || 470) * 0.6;
        const h = wrap.offsetHeight;
        const a = wrap.animate(
            [
                { height: h + "px", marginBottom: "0px" },
                { height: "0px", marginBottom: `-${Math.max(gap, 2)}px` },
            ],
            { duration: ms, easing: css.getPropertyValue("--ease").trim() || "ease-out", fill: "forwards" },
        );
        a.onfinish = done;
    }

    function del() {
        const w = rowW || slide?.clientWidth || 360;
        rowW = w;
        animate(-w, 0, collapse);
        full = true;
        deleting = true;
        swipe.key = "";
    }

    // 拖完放開時會再觸發一次點擊；滑開時點一下也只收回，不打開詳情
    let suppress = false;
    function clickCapture(e: MouseEvent) {
        if (!enabled) return;
        if (suppress || swipe.key) {
            e.stopPropagation();
            e.preventDefault();
            if (!suppress) swipe.key = "";
            suppress = false;
        }
    }

    // 滑鼠（電腦上用 ?layout=phone 測試）：pointer events
    function down(e: PointerEvent) {
        if (e.pointerType !== "touch") startDrag(e.clientX, e.clientY);
    }
    function move(e: PointerEvent) {
        if (e.pointerType === "touch" || !drag) return;
        const wasOn = drag.on;
        if (moveDrag(e.clientX, e.clientY) && !wasOn) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    function up(e: PointerEvent) {
        if (e.pointerType !== "touch") endDrag();
    }
    // 手指：touch events（pointer events 擋不掉頁面的捲動，斜斜地滑就會被頁面捲走）
    $effect(() => {
        const el = slide;
        if (!el) return;
        const ts = (e: TouchEvent) => e.touches.length === 1 && startDrag(e.touches[0].clientX, e.touches[0].clientY);
        const tm = (e: TouchEvent) => {
            if (moveDrag(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
        };
        const te = () => endDrag();
        el.addEventListener("touchstart", ts, { passive: true });
        el.addEventListener("touchmove", tm, { passive: false });
        el.addEventListener("touchend", te);
        el.addEventListener("touchcancel", te);
        return () => {
            el.removeEventListener("touchstart", ts);
            el.removeEventListener("touchmove", tm);
            el.removeEventListener("touchend", te);
            el.removeEventListener("touchcancel", te);
        };
    });
</script>

<div class="sr" class:shadow bind:this={wrap} style:border-radius="{radius}px">
    {#if enabled && shown}
        <!-- 按鈕放在卡片後面、和卡片同一個格子（grid 的同一格），所以高度、位置和卡片完全一樣；卡片往左移了才建立 -->
        <div class="acts" class:full={full || deleting} style:--w="{width}px" aria-hidden={swipe.key !== key} bind:this={acts}>
            {#if oncopy}<button class="sw copy" aria-label={"複製" + what} tabindex={swipe.key === key ? 0 : -1} onclick={() => ((swipe.key = ""), oncopy?.())}><span class="swi"><Icon d={ic.copy} size={22} /><span class="t">複製</span></span></button>{/if}
            <button class="sw edit" aria-label={"編輯" + what} tabindex={swipe.key === key ? 0 : -1} onclick={onedit}><span class="swi"><Icon d={ic.edit} size={22} /><span class="t">編輯</span></span></button>
            {#if canDelete}<button class="sw del" aria-label={"刪除" + what} tabindex={swipe.key === key ? 0 : -1} onclick={del}><span class="swi"><Icon d={ic.trash} size={22} /><span class="t">刪除</span></span></button>{/if}
        </div>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="slide"
        class:on={enabled}
        class:moving
        bind:this={slide}
        style:background={enabled ? cover : undefined}
        style:gap="{gap}px"
        data-drag-id={dragId}
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
        onclickcapture={clickCapture}
    >
        {@render children()}
    </div>
</div>

<style>
    /* 按鈕和卡片放在 grid 的同一格：兩個的上下邊一定對齊，不會差半個像素露出來 */
    .sr {
        position: relative;
        overflow: hidden;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
    }
    .sr.shadow {
        box-shadow: var(--card-shadow);
    }
    .slide {
        grid-area: 1 / 1;
        z-index: 1;
        min-width: 0;
        position: relative;
        display: flex;
        flex-direction: column;
        touch-action: pan-y;
    }
    /* 長按是拖移順序，不要跳出 iOS 的選單、不要選取文字 */
    .slide.on {
        -webkit-touch-callout: none;
        -webkit-user-select: none;
        user-select: none;
    }
    /* 只在拖動、動畫中讓卡片自己一個圖層（移動時不用重畫）。不能一直開著：
       每張卡片都一個圖層時，iOS Safari 雙指放大要用放大後的解析度重畫每一個圖層，記憶體不夠就把圖層丟掉，卡片變成黑的 */
    .slide.moving {
        will-change: transform;
    }
    .acts {
        grid-area: 1 / 1;
        justify-self: end;
        align-self: stretch;
        display: flex;
        width: var(--open, var(--w));
        max-width: 100%;
    }
    .sw {
        flex: 1 0 0;
        min-width: 0;
        box-sizing: border-box;
        border: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        font-size: 13px;
        font-weight: var(--bold);
        white-space: nowrap;
        cursor: pointer;
        overflow: hidden;
        transition: flex-grow var(--ease-time) var(--ease);
    }
    .swi {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
    }
    .sw.copy {
        background: var(--swipe-copy);
    }
    .sw.edit {
        background: var(--swipe-edit);
    }
    .sw.del {
        background: var(--warn);
    }
    /* 往左滑到底：複製和編輯收起來，刪除撐滿目前露出的整段寬度；刪除的字固定離卡片右邊 24px */
    .acts.full .sw.copy,
    .acts.full .sw.edit {
        flex-grow: 0;
    }
    .acts.full .sw.del {
        align-items: flex-start;
        padding-left: 24px;
    }
</style>
