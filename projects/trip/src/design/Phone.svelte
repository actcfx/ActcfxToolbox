<script lang="ts">
    // 元件從入口檔引入：共用的在 ./ui，手機版的在 ./ui/phone
    import { Button, ChoiceChip, Icon, ItemDetail, MapView, MetaLine, TimelineBlock, TripCard } from "./ui";
    import { BottomSheet, DateStrip, DragDock, TabBar, TopBar } from "./ui/phone";
    import { reorder, retargetDrag, type DockTarget, type Slot } from "./ui/reorder";
    import { deleteWithMerge, reflow, slideAway, slideBack, slideIn, slideOut } from "./ui/motion";
    import { untrack } from "svelte";
    import { swipe } from "./ui/swipe.svelte";
    import { ic, type IconName } from "./icons";
    import { shared } from "./shared.svelte";
    import { addPlace, dragging, duplicateItem, duplicatePlace, endDragPreview, keepItem, movePlace, moveItem, moveToDay, poolRowOf, previewDrop, removeItem, removePlace, shownDays, shownPlaces, toPool, travelHint, withoutItem } from "./order.svelte";
    import { days, members, poolFilters, trip } from "./sample";
    import { buildDay, detailOf, pinsOf, slotted, statsOf, type Block } from "./timeline";

    // 手機（和電腦更像，但符合手機的操作）：
    //   頂欄（返回、行程名稱、同步、頭像；復原、重做、共用）→ 日期列（總覽固定在最左邊，日期可以左右滑）
    //   總覽：一天一段排出全部的行程；單日：標題列 + 行程表
    //   點行程：底部面板（往下拉或點暗處關閉）；行程往左滑：編輯、刪除
    //   分頁列懸浮在底部上方
    // 一開始接著用共用的狀態（從電腦版換過來時，打開的資訊、哪一天都留著），之後改了也寫回去
    let tab = $state(shared.tab);
    // view：overview 總覽、day 單日；sheet：底部面板打開的行程
    let view = $state<"overview" | "day">(shared.view);
    let day = $state(shared.day);
    let sheet = $state(shared.item);
    let filter = $state(shared.filter);
    let travelAll = $state(shared.travelAll);
    let late = $state<Record<string, boolean>>(shared.late);
    $effect(() => {
        Object.assign(shared, { tab, view, day, item: sheet, filter, travelAll, late });
    });

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });
    const last = days.length - 1;
    // 點行程：打開那一天的底部面板（滑開的列由 TimelineBlock 先收回）
    const openItem = (di: number) => (id: string) => () => {
        day = di;
        sheet = id;
    };
    // 拖移後的順序、刪掉的行程和景點：電腦和手機共用（order.svelte.ts）
    // 拖起行程表裡的行程時（dragging.lift），那一天先畫成拿掉它的樣子（時間、交通重新計算）
    const baseShown = $derived(shownDays());
    const shown = $derived(baseShown.map((d, di) => (dragging.lift && dragging.lift.day === di ? withoutItem(di, dragging.lift.id) : d)));
    // 地圖的路線（示意）；飯店（0）放在路線上；拖移中照放下去以後的樣子畫
    const routeMap = { left: 70, top: 180, w: 240, h: 300 };
    const routeMini = { left: 90, top: 40, w: 220, h: 90 };
    const dragDay = $derived(dragging.preview && dragging.day === day ? dragging.preview : shown[day]);
    const mapSel = $derived(dragging.preview && dragging.day === day ? dragging.id : "");
    const mapHot = $derived(!!dragging.preview && dragging.day === day);
    const del = (di: number, n: string) => (id: string) =>
        deleteWithMerge(di, id, () => {
            if (sheet === id) sheet = "";
            removeItem(n)(id);
        });
    const move = moveItem;
    const dayBlocks = $derived(buildDay(shown[day], openItem(day), dayState, day === last));
    const overview = $derived(shown.map((d, di) => ({ d, stats: statsOf(d, late), blocks: buildDay(d, openItem(di), dayState, di === last).blocks })));
    const sel = $derived(sheet ? detailOf(shown[day], dayBlocks.extra, sheet) : null);

    // 換分頁、換日期的水平滑動方向（1 往後、-1 往前、0 不滑）與離開前的捲動位置
    const tabs: [string, string, IconName, IconName][] = [
        ["pool", "景點", "pin", "pinFill"],
        ["trip", "行程", "cal", "cal"],
        ["map", "地圖", "map", "mapFill"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
    const tabOrder = (id: string) => tabs.findIndex(([k]) => k === id);
    let tabDir = $state(0);
    let tabScroll = 0;
    let dayDir = $state(0);
    let dayScroll = 0;
    const pageKey = $derived(view === "overview" ? "overview" : "day" + day);

    // 從景點池或行程表拖移卡片切換到別的分頁時，原本的頁面不能被移除（手指還按著原本的卡片）；滑出後先藏起來，放開後再卸載
    let keepPool = $state(false);
    let poolOff = $state(false);
    let poolAway = false;
    let poolEl = $state<HTMLElement | null>(null);
    let keepTrip = $state(false);
    let tripOff = $state(false);
    let tripAway = false;
    let tripEl = $state<HTMLElement | null>(null);
    $effect(() => {
        if (!swipe.reorder) {
            if (!poolAway || poolOff) keepPool = false;
            if (!tripAway || tripOff) keepTrip = false;
            if (tab === "pool") {
                poolOff = false;
                poolAway = false;
            }
            if (tab === "trip") {
                tripOff = false;
                tripAway = false;
            }
        } else if (tab === "pool") {
            keepPool = true;
            poolOff = false;
            poolAway = false;
        } else if (tab === "trip") {
            keepTrip = true;
            tripOff = false;
            tripAway = false;
        }
    });

    const shownCards = $derived(shownPlaces());
    // 拖移時的放的位置（ui/reorder.ts 告訴這裡）：行程表（哪一天）和景點池；被拖的那一張藏起來，但留在頁面上（手指還按著它）
    let tlSlot = $state<{ di: number; s: NonNullable<Slot> } | null>(null);
    const setTl = (di: number) => (s: Slot) => {
        if (s) tlSlot = { di, s };
        else if (tlSlot?.di === di) tlSlot = null;
    };
    let poolSlot = $state<Slot>(null);
    // 拖起來的景點池卡片：先從清單隱藏（留在 DOM 裡繼續接收觸控事件）
    let poolHide = $state("");
    const poolView = $derived.by(() => {
        const activeSlot = tab === "pool" ? poolSlot : null;
        const list: { key: string; row?: (typeof shownCards)[number]; slot?: NonNullable<Slot>; hidden?: boolean }[] = shownCards.map((c) => ({ key: c.id, row: c, hidden: c.id === poolHide || (!!activeSlot && c.id === activeSlot.hide) }));
        if (activeSlot) {
            // 放在第 index 個沒藏起來的卡片前面
            let n = 0;
            let at = list.length;
            for (let i = 0; i < list.length; i++) {
                if (list[i].hidden) continue;
                if (n === activeSlot.index) {
                    at = i;
                    break;
                }
                n++;
            }
            list.splice(at, 0, { key: "__slot", slot: activeSlot });
        }
        return list;
    });
    // 手機拖起行程表的卡片時，清單已預覽拿掉它（withoutItem），仍把原本的 DOM 節點藏起來留在畫面上（手指還按著它）
    function phoneSlotted(di: number, blocks: Block[], slot: NonNullable<Slot> | null) {
        const views = slotted(blocks, slot, slot ? slot.hide : "");
        if (dragging.lift && dragging.lift.day === di) {
            const lid = dragging.lift.id;
            if (!views.some((v) => v.block?.ids.includes(lid))) {
                const origBlocks = buildDay(baseShown[di], openItem(di), dayState, di === last).blocks;
                const origIdx = origBlocks.findIndex((b) => b.ids.includes(lid));
                const orig = origIdx >= 0 ? origBlocks[origIdx] : undefined;
                if (orig) views.splice(Math.min(origIdx, views.length), 0, { key: "b:" + (orig.ids[0] ?? lid) + ":" + orig.place, block: orig, hidden: true });
            }
        }
        return views;
    }
    // 拖行程卡（reorder 的 transfer）：景點池和行程表的行程卡都一樣（src 是從哪裡拖起來的：景點池或第幾天）
    //   在景點池抓著卡片時，畫面右邊出現行程圖示，移上去展開成所有天數；停 1 秒切換到那一天並繼續拖，馬上放開則加到那一天最後
    //   在行程表抓著卡片時，畫面左邊出現景點池圖示；停 1 秒切換到景點池並繼續拖，馬上放開則加到景點池最後
    //   拖到日期列的按鈕上停一下，就像按了它；也可以用另一隻手指點
    //   放在哪裡：景點頁是景點池；單日是這一天的行程表；總覽是手指下面的那一天
    //   放開：景點 → 行程是加進去；行程 → 別天是移過去；行程 → 景點池是拿掉（放回景點池）。時間和交通由 arrange 重新計算
    let dockExpanded = $state(false);
    let dockHover = $state("");
    let dockDropped = $state<{ side: "left" | "right"; key: string } | null>(null);
    let dockDropTimer = 0;
    let rightDockEl = $state<HTMLElement | null>(null);
    let leftDockEl = $state<HTMLElement | null>(null);
    const dockShowRight = $derived((swipe.reorder && tab === "pool") || dockDropped?.side === "right");
    const dockShowLeft = $derived((swipe.reorder && tab === "trip") || dockDropped?.side === "left");

    function jumpToDay(di: number) {
        sheet = "";
        if (tab !== "trip") {
            dayDir = 0;
            view = "day";
            day = di;
            pickTab("trip");
        } else {
            pickDay(di);
        }
    }

    function dropToDayEnd(src: number | "pool", id: string, di: number) {
        const to = baseShown[di].items.length;
        if (src === "pool") {
            addPlace(di, id, to);
            removePlace(id);
            return;
        }
        if (src === di) {
            keepItem(() => move(src)(id, to), id);
            return;
        }
        keepItem(() => moveToDay(src, id, di, to), id);
    }

    function dropToPoolEnd(src: number | "pool", id: string) {
        const to = shownCards.length;
        if (src === "pool") {
            movePlace(id, to);
            return;
        }
        keepItem(() => toPool(src, id, to), id, true);
    }

    const dockFor = (src: number | "pool") => ({
        hit: (x: number, y: number, isInit: boolean): { target: DockTarget | null; over: boolean } => {
            if (tab === "pool" && rightDockEl) {
                if (!dockExpanded) {
                    const pill = rightDockEl.querySelector<HTMLElement>(".pill");
                    if (!pill) return { target: null, over: false };
                    const r = pill.getBoundingClientRect();
                    const inside = x >= r.left - 14 && y >= r.top - 14 && y <= r.bottom + 14;
                    if (!inside) return { target: null, over: false };
                    if (isInit) return { target: null, over: true };
                    dockExpanded = true;
                }
                const els = [...rightDockEl.querySelectorAll<HTMLElement>("[data-dock-day]")];
                if (!els.length) return { target: null, over: false };
                const first = els[0].getBoundingClientRect();
                const lastR = els[els.length - 1].getBoundingClientRect();
                if (!(x >= first.left - 22 && y >= first.top - 22 && y <= lastR.bottom + 22)) {
                    dockExpanded = false;
                    return { target: null, over: false };
                }
                if (y < first.top - 10 || y > lastR.bottom + 10) return { target: null, over: true };
                let best = els[0];
                let bestRect = first;
                let bestDist = Infinity;
                for (const el of els) {
                    const r = el.getBoundingClientRect();
                    const dist = Math.abs(y - (r.top + r.height / 2));
                    if (dist < bestDist) {
                        best = el;
                        bestRect = r;
                        bestDist = dist;
                    }
                }
                const di = Number(best.dataset.dockDay);
                return {
                    over: true,
                    target: {
                        key: "day:" + di,
                        rect: bestRect,
                        enter: () => jumpToDay(di),
                        drop: (id) => dropToDayEnd(src, id, di),
                    },
                };
            }
            if (tab === "trip" && leftDockEl) {
                const pill = leftDockEl.querySelector<HTMLElement>(".pill");
                if (!pill) return { target: null, over: false };
                const r = pill.getBoundingClientRect();
                const inside = x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14;
                if (!inside) return { target: null, over: false };
                if (isInit) return { target: null, over: true };
                return {
                    over: true,
                    target: {
                        key: "pool",
                        rect: r,
                        enter: () => {
                            sheet = "";
                            pickTab("pool");
                        },
                        drop: (id) => dropToPoolEnd(src, id),
                    },
                };
            }
            return { target: null, over: false };
        },
        hover: (key: string) => {
            dockHover = key;
        },
        reset: (droppedKey?: string) => {
            dockHover = "";
            if (droppedKey) {
                clearTimeout(dockDropTimer);
                const side = droppedKey === "pool" ? "left" : "right";
                dockDropped = { side, key: droppedKey };
                dockDropTimer = window.setTimeout(() => {
                    dockDropped = null;
                    if (!swipe.reorder) dockExpanded = false;
                }, 320);
            } else {
                dockExpanded = false;
            }
        },
    });

    const target = (_x: number, y: number) => {
        if (tab === "pool") return document.querySelector<HTMLElement>(".phone .page:not(.off):not(.leaving) .placelist");
        if (tab !== "trip") return null;
        const list = document.querySelector<HTMLElement>(".phone .page:not(.off):not(.leaving) .day-pane:not(.leaving) .daylist");
        if (list) return list;
        const blocks = [...document.querySelectorAll<HTMLElement>(".phone .page:not(.off):not(.leaving) .day-pane:not(.leaving) .dayblock")];
        return blocks.filter((b) => b.getBoundingClientRect().top <= y).pop() ?? blocks[0] ?? null;
    };
    const cardMove = (src: number | "pool") => ({
        target,
        dock: dockFor(src),
        preview: (id: string, to: number, list: HTMLElement) => previewDrop(src, id, list.dataset.day === undefined ? "pool" : Number(list.dataset.day), to, true),
        drop: (id: string, to: number, list: HTMLElement) => {
            if (list.dataset.day === undefined) {
                if (src === "pool") {
                    movePlace(id, to);
                    return id;
                }
                return keepItem(() => toPool(src, id, to), id, true);
            }
            const dst = Number(list.dataset.day);
            if (src === "pool") {
                const nid = addPlace(dst, id, to);
                removePlace(id);
                return nid;
            }
            if (dst === src) return keepItem(() => move(src)(id, to), id);
            return keepItem(() => moveToDay(src, id, dst, to), id);
        },
        end: () => {
            endDragPreview();
            poolHide = "";
        },
        // 拖起行程表裡的行程：浮起來的卡片縮成景點池變種（沒有時間）
        ghostRow: (id: string) => (src === "pool" ? null : poolRowOf(src, id)),
        // 拖起來時先把原本的行程（或景點池卡片）從預覽清單拿掉
        lift: (id: string) => {
            clearTimeout(dockDropTimer);
            dockDropped = null;
            dockExpanded = false;
            dockHover = "";
            if (src === "pool") poolHide = id;
            else dragging.lift = { day: src, id };
        },
        spring: ".phone nav.dates button",
    });
    // 拖的時候用另一隻手指換頁（點分頁、點日期）：等新的畫面出來，拖移重新對準新的列表，卡片繼續跟著手
    $effect(() => {
        void tab;
        void day;
        void view;
        if (untrack(() => swipe.reorder)) requestAnimationFrame(() => requestAnimationFrame(retargetDrag));
    });

    function pickTab(next: string) {
        if (next === tab) return;
        const dir = tabOrder(next) > tabOrder(tab) ? 1 : -1;
        tabDir = dir;
        tabScroll = window.scrollY;
        if (keepPool && poolEl) {
            if (tab === "pool") {
                poolAway = true;
                slideAway(poolEl, dir, -tabScroll, () => {
                    if (tab !== "pool" && keepPool) {
                        poolOff = true;
                        if (!swipe.reorder) keepPool = false;
                    }
                });
            } else if (next === "pool") {
                poolAway = false;
                poolOff = false;
                poolEl.classList.remove("off");
                slideBack(poolEl, dir);
            }
        } else if (next === "pool") {
            poolAway = false;
            poolOff = false;
        }
        if (keepTrip && tripEl) {
            if (tab === "trip") {
                tripAway = true;
                slideAway(tripEl, dir, -tabScroll, () => {
                    if (tab !== "trip" && keepTrip) {
                        tripOff = true;
                        if (!swipe.reorder) keepTrip = false;
                    }
                });
            } else if (next === "trip") {
                tripAway = false;
                tripOff = false;
                tripEl.classList.remove("off");
                slideBack(tripEl, dir);
            }
        } else if (next === "trip") {
            tripAway = false;
            tripOff = false;
        }
        tab = next;
        sheet = "";
        swipe.key = "";
        window.scrollTo({ top: 0 });
    }

    function pickOverview() {
        if (view === "overview") return;
        dayDir = -1;
        dayScroll = window.scrollY;
        view = "overview";
        swipe.key = "";
        window.scrollTo({ top: 0 });
    }

    function pickDay(i: number) {
        if (view === "day" && i === day) return;
        dayDir = i > (view === "overview" ? -1 : day) ? 1 : -1;
        dayScroll = window.scrollY;
        view = "day";
        day = i;
        swipe.key = "";
        // 換一天：回到最上面
        window.scrollTo({ top: 0 });
    }

    // 在卡片以外的地方左右滑：換日期（順序是總覽、D1、D2…）；往左滑到下一天，往右滑到前一天
    // 卡片上的左右滑是往左滑出編輯和刪除，所以從卡片開始的不算；直向比較多是捲動頁面，也不算
    function swipeDays(node: HTMLElement) {
        let s: { x: number; y: number; t: number } | null = null;
        const ts = (e: TouchEvent) => {
            const t = e.target as Element;
            s = e.touches.length === 1 && !t.closest(".rows, .card, button, a, input") ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() } : null;
        };
        const te = (e: TouchEvent) => {
            if (!s || swipe.reorder) return;
            const p = e.changedTouches[0];
            const dx = p.clientX - s.x;
            const dy = p.clientY - s.y;
            s = null;
            if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            const at = view === "overview" ? -1 : day;
            const next = Math.max(-1, Math.min(days.length - 1, at + (dx < 0 ? 1 : -1)));
            if (next === at) return;
            if (next === -1) pickOverview();
            else pickDay(next);
        };
        node.addEventListener("touchstart", ts, { passive: true });
        node.addEventListener("touchend", te);
        return {
            destroy() {
                node.removeEventListener("touchstart", ts);
                node.removeEventListener("touchend", te);
            },
        };
    }
</script>

<!-- 頂欄固定在畫面最上面（換分頁時不動）；日期列只在行程頁裡跟著分頁一起滑動 -->
<div class="phone app" class:on-map={tab === "map"}>
    <div class="head">
        <!-- 頂欄（手機）：ui/phone/TopBar -->
        <TopBar title={trip.title} {members} />
    </div>

    <div class="tab-stage">
        <!-- 景點頁：拖移中且從景點池開始時（keepPool）也留著，滑出後隱藏——手指還按著景點池的卡片，景點頁不能被移除 -->
        {#if tab === "pool" || keepPool}
            <div class="page" class:off={poolOff} bind:this={poolEl} in:slideIn={tabDir} out:slideOut={{ dir: poolAway ? 0 : tabDir, top: -tabScroll }}>
                <div class="scroll content poolpage">
                    <!-- 住宿沒有單獨的頁面（住在哪裡直接在行程表的飯店卡片上改） -->
                    <div class="poolhead">
                        <h2>景點池 <span class="count">{shownCards.length}</span></h2>
                        <Button label="＋ 新增地點" />
                    </div>
                    <div class="search" role="search">
                        <Icon d={ic.search} size={18} />
                        <input aria-label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                    </div>
                    <div class="filters">
                        {#each poolFilters as f, i (f)}<ChoiceChip label={f} on={filter === i} size="sm" onclick={() => (filter = i)} />{/each}
                    </div>
                    <!-- 長按拖移改變順序；拖到畫面右邊的行程圖示展開並選哪一天（停 1 秒切換過去，馬上放開則加到那一天最後） -->
                    <div class="placelist" use:reorder={{ onMove: movePlace, transfer: cardMove("pool"), slot: (s) => (poolSlot = s) }}>
                        {#each poolView as p (p.key)}
                            <div animate:reflow style:display={p.hidden ? "none" : undefined}>
                                {#if p.slot}
                                    <div class="slotwrap" style:height="{p.slot.height}px"><TripCard key="pool-slot" placeholder slotMode={p.slot.mode} slotLabel={p.slot.label} /></div>
                                {:else if p.row}
                                    <TripCard key={p.row.id} phone what="景點" dragId={p.row.id} shell row={p.row} oncopy={() => duplicatePlace(p.row!.id)} ondelete={() => removePlace(p.row!.id)} />
                                {/if}
                            </div>
                        {/each}
                    </div>
                </div>
            </div>
        {/if}

        <!-- 行程頁：拖移中且從行程表開始時（keepTrip）也留著，滑出後隱藏——手指還按著行程表的卡片，行程頁不能被移除 -->
        {#if tab === "trip" || keepTrip}
            <div class="page" class:off={tripOff} bind:this={tripEl} in:slideIn={tabDir} out:slideOut={{ dir: tripAway ? 0 : tabDir, top: -tabScroll }}>
                <div class="subhead">
                    <!-- 日期列（手機）：ui/phone/DateStrip -->
                    <DateStrip {days} overviewOn={view === "overview"} dayOn={day} onOverview={pickOverview} onDay={pickDay} />
                </div>

                <!-- 在卡片以外的地方左右滑換日期 -->
                <div class="scroll content tripcontent" use:swipeDays>
                    <div class="day-stage">
                        {#key pageKey}
                            <div class="day-pane page-in" in:slideIn={dayDir} out:slideOut={{ dir: dayDir, top: -dayScroll }}>
                                {#if view === "overview"}
                                    <!-- 總覽：上面已經有日期列，所以不放分天的按鈕，直接一天一段排出全部的行程；不同天之間有一條細線 -->
                                    {#each overview as o, di (o.d.n)}
                                        {@const activeSlot = tab === "trip" && view === "overview" && tlSlot && tlSlot.di === di ? tlSlot.s : null}
                                        <!-- 長按拖移改變順序；拖到別天（手指下面的那一天、日期列）就移過去，拖到左邊景點池圖示則移回景點池 -->
                                        <section class="dayblock" class:sep={di > 0} aria-label="{o.d.n} {o.d.label}" data-day={di} use:reorder={{ onMove: (id, to) => keepItem(() => move(di)(id, to), id), transfer: cardMove(di), slot: setTl(di) }}>
                                            <div class="dayhead">
                                                <div class="titlecol">
                                                    <div class="title"><span class="dx">{o.d.n}</span><h2>{o.d.label}</h2></div>
                                                    <MetaLine items={o.stats} gap={12} />
                                                </div>
                                                <!-- 總覽也可以加入行程（加到這一天） -->
                                                <Button size="md" label="＋ 加入行程" />
                                            </div>
                                            {#each phoneSlotted(di, o.blocks, activeSlot) as v (v.key)}
                                                <div animate:reflow><TimelineBlock block={v.block} slot={v.slot} pending={v.pending} hidden={v.hidden} phone travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} onTravelHint={travelHint} oncopy={(id) => duplicateItem(di, id)} ondelete={del(di, o.d.n)} /></div>
                                            {/each}
                                        </section>
                                    {/each}
                                {:else}
                                    {@const activeSlot = tab === "trip" && view === "day" && tlSlot && tlSlot.di === day ? tlSlot.s : null}
                                    <!-- 單日：標題列和電腦一樣（左邊兩行字、右邊加入行程，置中） -->
                                    <div class="dayhead">
                                        <div class="titlecol">
                                            <div class="title"><span class="dx">{days[day].n}</span><h2>{days[day].label}</h2></div>
                                            <MetaLine items={statsOf(shown[day], late)} gap={12} />
                                        </div>
                                        <Button size="md" label="＋ 加入行程" />
                                    </div>
                                    <!-- 長按拖移改變順序；從景點池拖進來時也放進這裡（daylist） -->
                                    <div class="daylist" data-day={day} use:reorder={{ onMove: (id, to) => keepItem(() => move(day)(id, to), id), transfer: cardMove(day), slot: setTl(day) }}>
                                        <!-- 放的位置是列表裡的一項（slotted）；被拖的那一張藏起來但留在頁面上（手指還按著它）；其他卡片用 animate:reflow 滑開 -->
                                        {#each phoneSlotted(day, dayBlocks.blocks, activeSlot) as v (v.key)}
                                            <div animate:reflow><TimelineBlock block={v.block} slot={v.slot} pending={v.pending} hidden={v.hidden} phone travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} onTravelHint={travelHint} oncopy={(id) => duplicateItem(day, id)} ondelete={del(day, days[day].n)} /></div>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        {/key}
                    </div>
                </div>
            </div>
        {/if}

        {#if tab === "map"}
            <div class="page map" in:slideIn={tabDir} out:slideOut={{ dir: tabDir, top: -tabScroll }}>
                <div class="mapfill"><MapView pins={pinsOf(dragDay, [[60, 440], [130, 170], [260, 220], [290, 470]], mapSel, 34, 26, routeMap, mapHot)} route={routeMap} /></div>
            </div>
        {/if}

        {#if tab === "money"}
            <div class="page" in:slideIn={tabDir} out:slideOut={{ dir: tabDir, top: -tabScroll }}>
                <div class="scroll content"><div class="todo">分帳（之後的部分再設計內容）</div></div>
            </div>
        {/if}

        {#if tab === "more"}
            <div class="page" in:slideIn={tabDir} out:slideOut={{ dir: tabDir, top: -tabScroll }}>
                <div class="scroll content"><div class="todo">更多（設定、共用、匯入匯出、紀錄、主題）（之後的部分再設計內容）</div></div>
            </div>
        {/if}
    </div>

    <!-- 分頁列：懸浮在底部上方，內容延伸到它下面 -->
    <div class="tabwrap">
        <TabBar items={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => pickTab(id), shift: id === "pool" }))} />
    </div>

    <!-- 拖移卡片時的側邊捷徑：在景點池顯示行程與天數、在行程表顯示景點池 -->
    {#if dockShowRight}
        <DragDock
            side="right"
            {days}
            expanded={dockExpanded || dockDropped?.side === "right"}
            hoverKey={dockHover}
            droppedKey={dockDropped?.side === "right" ? dockDropped.key : ""}
            bind:el={rightDockEl}
        />
    {/if}
    {#if dockShowLeft}
        <DragDock
            side="left"
            {days}
            expanded={false}
            hoverKey={dockHover}
            droppedKey={dockDropped?.side === "left" ? dockDropped.key : ""}
            bind:el={leftDockEl}
        />
    {/if}

    <!-- 行程詳情：底部面板。原本的畫面不換頁，上面蓋一層暗色；點暗色或把面板往下拉就關閉 -->
    {#if sel && tab === "trip"}
        <!-- 底部面板（手機）：ui/phone/BottomSheet -->
        <BottomSheet label="行程資訊" onclose={() => (sheet = "")}>
            <div class="minimap"><MapView height="160px" pins={pinsOf(shown[day], [[90, 110], [150, 36], [250, 50], [300, 110]], sheet, 34, 26, routeMini)} route={routeMini} /></div>
            <ItemDetail {sel} phone closable={false} />
        </BottomSheet>
    {/if}
</div>

<style>
    /* 整頁用瀏覽器本身捲動（不是頁面裡面的捲動區域），往上滑時 Safari 才會收起網址列 */
    /* overflow-x: clip：換天數的滑入動畫、往右拉卡片時，內容會暫時超出右邊；不裁掉的話頁面會變寬，iPhone Safari 會把整頁縮小或可以左右移動（跑版）。
       用 clip 不用 hidden：hidden 會讓頂欄的 sticky 失效 */
    .app {
        overflow-x: clip;
        position: relative;
        min-height: 100dvh;
        display: flex;
        flex-direction: column;
        background: var(--bg);
        color: var(--ink);
        font-size: 15px;
        line-height: 1.5;
        -webkit-tap-highlight-color: transparent;
    }
    .app.on-map {
        height: 100dvh;
        overflow: clip;
    }
    .tab-stage {
        flex: 1;
        position: relative;
        display: grid;
    }
    .page {
        grid-area: 1 / 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
    }
    /* 沒有選到的分頁：還在頁面上，只是不顯示 */
    .page.off {
        display: none;
    }
    /* 頂欄和日期列：捲動時固定在最上面，底色蓋住下面捲過去的內容 */
    .head {
        position: sticky;
        top: 0;
        z-index: 6;
        padding-top: env(safe-area-inset-top);
        background: var(--bg);
    }
    .subhead {
        position: sticky;
        top: calc(52px + env(safe-area-inset-top));
        z-index: 5;
        background: var(--bg);
    }
    .scroll {
        flex: 1;
    }
    /* 捲動區域底部多留空間，最後一張卡片不會被懸浮的分頁列擋住 */
    .content {
        padding: 0 16px calc(120px + env(safe-area-inset-bottom));
    }
    .tripcontent {
        padding: 0;
    }
    .day-stage {
        position: relative;
        display: grid;
    }
    .day-pane {
        grid-area: 1 / 1;
        min-width: 0;
        box-sizing: border-box;
        padding: 0 16px calc(120px + env(safe-area-inset-bottom));
    }
    /* 手機換日期改用水平左右滑動（slideIn / slideOut），關掉 tokens.css 的 .page-in 淡入 */
    .day-pane.page-in {
        animation: none;
    }
    .tab-stage > :global(.leaving),
    .day-stage > :global(.leaving) {
        position: absolute;
        inset: 0 0 auto 0;
        width: 100%;
        pointer-events: none;
    }



    /* 每天的標題列：左邊兩行字（文字框切到字的大小），右邊的按鈕和這兩行置中 */
    .dayhead {
        padding: 22px 0 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }
    .titlecol {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .title {
        display: flex;
        align-items: baseline;
        gap: 8px;
    }
    .dx,
    .title h2 {
        margin: 0;
        font-size: 22px;
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    .dx {
        color: var(--accent-text);
    }
    .daylist,
    .dayblock {
        position: relative;
    }
    .dayblock.sep {
        margin-top: 24px;
        border-top: 1px solid var(--sep);
    }

    /* 景點池 */
    .poolpage {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding-top: 8px;
    }
    /* 景點池的行程卡：和外面一樣的間距（外面的 .poolpage 是 gap 12px） */
    /* 放的位置：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotwrap {
        display: grid;
    }
    .placelist {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .poolhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }
    .poolhead h2 {
        margin: 0;
        font-size: 22px;
        font-weight: var(--bold);
    }
    .count {
        font-size: 14px;
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .search {
        height: 44px;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 12px;
        border-radius: 10px;
        background: var(--sub);
        color: var(--ink2);
    }
    .search input {
        flex: 1;
        min-width: 0;
        height: 100%;
        padding: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: var(--ink);
        font-size: 16px;
        caret-color: var(--ink);
    }
    /* 和電腦一樣：點了搜尋列，不顯示外框，提示文字消失 */
    .search input::placeholder {
        color: var(--ink2);
        transition: color 0.15s var(--ease);
    }
    .search input:focus::placeholder {
        color: transparent;
    }
    .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }
    .todo {
        margin-top: 16px;
        padding: 24px;
        border-radius: 14px;
        border: 1px dashed var(--sep);
        color: var(--ink2);
        text-align: center;
    }
    /* 地圖頁：頂欄下面整塊都是地圖 */
    .page.map {
        height: calc(100dvh - 52px - env(safe-area-inset-top));
    }
    .mapfill {
        flex: 1;
        min-height: 0;
        display: flex;
    }
    .mapfill > :global(.map) {
        flex: 1;
    }
    .map :global(.map) {
        height: 100% !important;
    }

    /* 懸浮的分頁列：左右各留 16px，離底部 12px 加上 iPhone 的 Home 指示條 */
    .tabwrap {
        z-index: 10;
        position: fixed;
        left: 16px;
        right: 16px;
        bottom: calc(12px + env(safe-area-inset-bottom));
    }

    .minimap {
        border-radius: 12px;
        overflow: hidden;
        margin-bottom: 16px;
    }
</style>
