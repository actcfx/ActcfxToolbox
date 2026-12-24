<script lang="ts">
    import type { Snippet } from "svelte";
    import { tick, untrack } from "svelte";
    import Icon from "../base/Icon.svelte";
    import { ic } from "../../icons";
    import { swipe } from "../../ui/swipe.svelte";
    import { springTo, tracker } from "../../ui/spring";
    import { SMOOTH_OUT, reducedMotion, scaleMs } from "../../ui/motion";

    // 手機的左右滑（共用元件，像 iOS 的郵件、提醒事項）：行程卡（行程表的每一組、景點池）都用這一個，改這裡就全部一起改。
    //   - 按鈕並排在卡片右側外面（left: 100%），和卡片同步做純 transform 平移，絕不疊在卡片背後，避免高解析度螢幕出現上下細縫露色
    //   - 往左滑：右邊拉出複製（藍）、編輯（灰）和刪除（紅）；只能編輯的（飯店）只有編輯；超過按鈕寬度時最右側按鈕的延伸底條補滿空隙
    //   - 往左滑到底（超過寬度的 60%／三個按鈕為 70%）是刪除：刪除按鈕（含延伸底條）純靠 transform 滑到最左側蓋住複製和編輯，放開後整列滑出去、高度收起來，再呼叫 ondelete
    //   - 往右滑（有給 ondelay 時）：左邊拉出延誤（棕）；往左、往右各自停在自己的位置，同一次滑動不會從一邊直接滑到另一邊
    //   - 往右滑到底（和刪除同一個門檻）：放開後卡片彈回原位並直接呼叫 ondelay。超過按鈕寬度時圖示和文字先留在左邊，過了門檻滑到卡片旁邊，表示放開就會觸發
    //   - 往右滑沒有動作時：整張卡片跟著手指移動（越拉越難拉，iOS 的橡皮筋），放開後彈回；onband 有給時由外層移動（例如行程卡片整張一起動）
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
        radius = "0",
        shadow = false,
        collapse: canCollapse = true,
        onband,
        oncopy,
        ondelay,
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
        radius?: string;
        shadow?: boolean;
        collapse?: boolean;
        onband?: (x: number) => void;
        oncopy?: () => void;
        ondelay?: () => void;
        onedit?: () => void;
        ondelete?: () => void;
        children: Snippet;
    } = $props();

    const count = $derived(1 + (canDelete ? 1 : 0) + (oncopy ? 1 : 0));
    const btnW = $derived(count === 3 ? 64 : 72);
    const FULL = $derived(count === 3 ? 0.7 : 0.6);
    const width = $derived(btnW * count);
    // 往右滑開的「延誤」：寬度和打開時的 key（swipe.key 同時只有一個，左右不會同時打開）
    const LEAD_W = 72;
    const leadKey = $derived(key + ":lead");

    let wrap: HTMLDivElement | undefined = $state();
    let slide: HTMLDivElement | undefined = $state();
    let acts: HTMLDivElement | undefined = $state();
    let lead: HTMLDivElement | undefined = $state();
    let rowW = $state(0);
    let deleting = $state(false);
    let full = $state(false);
    let leadFull = $state(false);
    let moving = $state(false);
    const finger = tracker();

    let pos = 0;
    let band = 0;
    // 延誤的圖示和文字在哪裡：0 是留在螢幕左邊，100 是貼在卡片旁邊
    let dock = 0;
    let dockStop = () => {};
    let running: { to: number; stop: () => void } | null = null;
    let bandStop = () => {};
    let collapseAnim: Animation | null = null;
    let alive = true;

    $effect(() => () => {
        alive = false;
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
        running?.stop();
        running = null;
        bandStop();
        dockStop();
        collapseAnim?.cancel();
        collapseAnim = null;
    });

    const snap = (v: number) => {
        const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
        return Math.round(v * dpr) / dpr;
    };

    function paint(x: number) {
        pos = x;
        const t = x + (onband ? 0 : band);
        const r = t ? snap(t) : 0;
        const tr = r ? `translate3d(${r}px, 0, 0)` : "";
        if (slide) slide.style.transform = tr;
        if (acts) {
            // 只有卡片往左移時按鈕區才跟著移進畫面並顯示；收起或往右橡皮筋拉動時保持在右側畫面外並隱藏
            const show = r < 0;
            acts.style.transform = show ? tr : "";
            acts.style.visibility = show ? "visible" : "hidden";
        }
        if (lead) {
            const show = x > 0;
            lead.style.transform = show ? tr : "";
            lead.style.visibility = show ? "visible" : "hidden";
            const label = lead.querySelector<HTMLElement>(".swi");
            const off = snap(Math.max(0, x - LEAD_W) * (1 - dock / 100));
            if (label) label.style.transform = off ? `translate3d(${-off}px, 0, 0)` : "";
        }
    }
    function setLeadFull(on: boolean) {
        if (on === leadFull) return;
        leadFull = on;
        dockStop();
        dockStop = springTo(dock, on ? 100 : 0, 0, (v) => {
            dock = v;
            paint(pos);
        });
        if (on) navigator.vibrate?.(10);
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
    const base = $derived(deleting ? -rowW : swipe.key === key ? -width : ondelay && swipe.key === leadKey ? LEAD_W : 0);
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

    let drag: { x0: number; y0: number; start: number; on: boolean; dead: boolean; moved: boolean; w: number; min: number; max: number } | null = null;
    let frame = 0;
    let pendX = 0;
    let pendBand = 0;

    function startDrag(x: number, y: number) {
        // 用手指滑完不會有那一下點擊，所以「擋掉放開後的點擊」在下一次按下時就清掉，不然下一次點一下會被擋掉
        suppress = false;
        if (!enabled || deleting || !slide) return;
        collapseAnim?.cancel();
        collapseAnim = null;
        const w = slide.clientWidth;
        rowW = w;
        // 動畫還沒停時又按下去：從目前的位置接著拖
        running?.stop();
        running = null;
        bandStop();
        finger.reset();
        // 可以刪除的、往右有延誤的：可以一直拖到底；只能編輯的：打開的位置再過去就有阻力
        // 從打開的位置開始滑：只能收回，不會直接滑到另一邊
        const min = swipe.key === leadKey ? 0 : canDelete ? -w : -width;
        const max = ondelay && swipe.key !== key ? w : 0;
        drag = { x0: x, y0: y, start: pos + band, on: false, dead: false, moved: false, w, min, max };
    }
    // 回傳 true：這是往左右滑（要擋掉頁面的捲動）
    function moveDrag(x: number, y: number) {
        if (!drag || drag.dead) return false;
        // 長按浮起來在拖移順序（reorder.ts）：這次不是往左滑
        if (swipe.reorder) {
            drag.dead = true;
            drag.on = false;
            if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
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
        if (raw > 0 && drag.max) {
            pendBand = 0;
            pendX = raw > drag.max ? drag.max + rubber(raw - drag.max, drag.w) : raw;
        } else if (raw > 0) {
            pendX = 0;
            pendBand = rubber(raw, drag.w);
        } else if (!drag.min) {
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
        setLeadFull(drag.max > 0 && pendX > drag.w * FULL);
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
            } else if (leadFull) {
                // 往右滑到底：卡片彈回原位，直接打開延誤。圖示和文字跟著卡片一起出去
                dockStop();
                dock = 100;
                leadFull = false;
                animate(0, v, () => (dock = 0));
                if (swipe.key === leadKey) swipe.key = "";
                ondelay?.();
            } else {
                const right = pos > 0;
                const open = right ? (v > 300 ? true : v < -300 ? false : pos > LEAD_W / 2) : d.min < 0 && (v < -300 ? true : v > 300 ? false : pos < -width / 2);
                const mine = right ? leadKey : key;
                animate(open ? (right ? LEAD_W : -width) : 0, band ? 0 : v);
                swipe.key = open ? mine : swipe.key === key || swipe.key === leadKey ? "" : swipe.key;
            }
        } else {
            if (band) bandStop = springTo(band, 0, 0, paintBand);
            if (pos !== base) animate(base, 0);
            else if (!running) moving = false;
        }
        if (d.moved) suppress = true;
    }

    async function finishDelete(a: Animation | null, h: number, m: number, ms: number) {
        if (!alive) {
            a?.cancel();
            return;
        }
        ondelete?.();
        await tick();
        if (!alive || !wrap || !wrap.isConnected) {
            a?.cancel();
            if (collapseAnim === a) collapseAnim = null;
            return;
        }
        a?.cancel();
        if (collapseAnim === a) collapseAnim = null;
        deleting = false;
        full = false;
        if (a && !reducedMotion()) {
            const restore = wrap.animate(
                [
                    { height: "0px", marginBottom: `-${m}px` },
                    { height: h + "px", marginBottom: "0px" },
                ],
                { duration: ms, easing: SMOOTH_OUT },
            );
            collapseAnim = restore;
            const clear = () => {
                if (collapseAnim === restore) collapseAnim = null;
            };
            restore.onfinish = clear;
            restore.oncancel = clear;
        }
    }

    // 刪除：整列滑出去後，高度收起來（同一條曲線），最後才真的刪掉
    function collapse() {
        const m = Math.max(gap, 2);
        if (!canCollapse || !wrap || reducedMotion()) {
            void finishDelete(null, 0, m, 0);
            return;
        }
        collapseAnim?.cancel();
        // transitions.dev 的列表列離開：收起高度 200ms（再乘上 MOTION_SCALE）
        const ms = scaleMs(200);
        const h = wrap.offsetHeight;
        const a = wrap.animate(
            [
                { height: h + "px", marginBottom: "0px" },
                { height: "0px", marginBottom: `-${m}px` },
            ],
            { duration: ms, easing: SMOOTH_OUT, fill: "forwards" },
        );
        collapseAnim = a;
        a.onfinish = () => void finishDelete(a, h, m, ms);
    }

    function del() {
        if (deleting) return;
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

<div class="sr" class:shadow bind:this={wrap} style:border-radius={radius}>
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
    {#if enabled}
        <!-- 按鈕並排在卡片右側外面（left: 100%），和卡片同步做純 transform 平移，絕不疊在卡片背後 -->
        <div
            class="acts"
            class:moving
            class:full={full || deleting}
            style:--w="{width}px"
            style:--bw="{btnW}px"
            style:--del-shift="{-(count - 1) * btnW}px"
            aria-hidden={swipe.key !== key}
            bind:this={acts}
        >
            {#if oncopy}<button class="sw copy" aria-label={"複製" + what} tabindex={swipe.key === key ? 0 : -1} onclick={() => ((swipe.key = ""), oncopy?.())}><span class="swi"><Icon d={ic.copy} size={20} /><span class="t">複製</span></span></button>{/if}
            <button class="sw edit" aria-label={"編輯" + what} tabindex={swipe.key === key ? 0 : -1} onclick={() => ((swipe.key = ""), onedit?.())}><span class="swi"><Icon d={ic.edit} size={20} /><span class="t">編輯</span></span>{#if !canDelete}<span class="tail" aria-hidden="true"></span>{/if}</button>
            {#if canDelete}<button class="sw del" aria-label={"刪除" + what} tabindex={swipe.key === key ? 0 : -1} onclick={del}><span class="swi"><Icon d={ic.trash} size={20} /><span class="t">刪除</span></span><span class="tail" aria-hidden="true"></span></button>{/if}
        </div>
        {#if ondelay}
            <!-- 並排在卡片左側外面（right: 100%），和右側的按鈕一樣只做平移 -->
            <div class="acts lead" class:moving style:--w="{LEAD_W}px" style:--bw="{LEAD_W}px" aria-hidden={swipe.key !== leadKey} bind:this={lead}>
                <button class="sw delay" aria-label={"延誤" + what} tabindex={swipe.key === leadKey ? 0 : -1} onclick={() => ((swipe.key = ""), ondelay?.())}><span class="swi"><Icon d={ic.clock} size={20} /><span class="t">延誤</span></span><span class="tail" aria-hidden="true"></span></button>
            </div>
        {/if}
    {/if}
</div>

<style>
    .sr {
        position: relative;
        overflow: hidden;
        isolation: isolate;
    }
    .sr.shadow {
        box-shadow: var(--card-shadow);
    }
    .slide {
        position: relative;
        z-index: 1;
        min-width: 0;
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
    /* 只在拖動、動畫中建立獨立合成圖層，避免 iOS Safari 雙指放大時圖層過多造成記憶體不足 */
    .slide.moving,
    .acts.moving {
        will-change: transform;
    }
    /* 並排在卡片右側外，靠純 transform 與 .slide 同步平移；收起時隱藏在畫面外 */
    .acts {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 100%;
        width: var(--w);
        z-index: 2;
        display: flex;
        overflow: visible;
        visibility: hidden;
    }
    .acts.lead {
        left: auto;
        right: 100%;
    }
    .sw {
        position: relative;
        z-index: 1;
        flex: 0 0 var(--bw);
        width: var(--bw);
        min-width: 0;
        box-sizing: border-box;
        border: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        white-space: nowrap;
        cursor: pointer;
        overflow: visible;
    }
    .swi {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-1);
    }
    /* 圖示和文字留在左邊時，要在底條上面 */
    .lead .swi {
        position: relative;
        z-index: 1;
    }
    .sw.copy {
        background: var(--swipe-copy);
    }
    .sw.edit {
        background: var(--swipe-edit);
    }
    .sw.delay {
        background: var(--swipe-delay);
    }
    .sw.del {
        z-index: 2;
        background: var(--warn);
        transition: transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    /* 最右側按鈕向右延伸的同色底條：超過按鈕寬度拉動或全滑刪除時補滿到卡片右緣，不改任何寬度 */
    .tail {
        position: absolute;
        top: 0;
        bottom: 0;
        left: calc(100% - 1px);
        width: 100vw;
        background: inherit;
        pointer-events: none;
    }
    /* 往右拉超過按鈕寬度時，底條往左補滿 */
    .lead .tail {
        left: auto;
        right: calc(100% - 1px);
    }
    /* 往左滑到底：刪除按鈕（連同右側延伸底條）純靠 transform 滑到最左側蓋過複製與編輯 */
    .acts.full .sw.copy,
    .acts.full .sw.edit {
        pointer-events: none;
    }
    .acts.full .sw.del {
        transform: translate3d(var(--del-shift), 0, 0);
    }
</style>
