<script lang="ts">
    // 元件從入口檔引入：共用的在 ./ui，電腦版的在 ./ui/desktop
    import { Button, ChoiceChip, Icon, IconButton, ItemDetail, MapView, MetaLine, Segmented, TimelineBlock, TripCard } from "./ui";
    import { DateStrip, Splitter, TopBar, loadRatio } from "./ui/desktop";
    import { ic, type IconName } from "./icons";
    import { shared } from "./shared.svelte";
    import { easeTime, springOut } from "./ui/spring";
    import { days, members, poolFilters, trip } from "./sample";
    import { addPlace, duplicateItem, duplicatePlace, movePlace, moveItem, moveToDay, keepItem, removeItem, removePlace, dragging, endDragPreview, poolRowOf, previewDrop, withoutItem, shownDays, shownPlaces, toPool, travelHint } from "./order.svelte";
    import { reorder, type Slot } from "./ui/reorder";
    import { deleteWithMerge, reflow } from "./ui/motion";
    import { applySelection, buildDay, slotted, detailOf, homesOn, hotelsOf, pinsOf, statsOf, stopsOf, type Pin } from "./timeline";

    let { onTheme }: { onTheme: (e?: MouseEvent) => void } = $props();

    // 畫面狀態（沒有功能的模板：只在這台裝置的記憶體裡）
    // 一開始接著用共用的狀態（從手機版換過來時，打開的資訊、哪一天都留著），之後改了也寫回去
    let tab = $state(["trip", "money", "more"].includes(shared.tab) ? shared.tab : "trip");
    let view = $state<"day" | "overview">(shared.view);
    let day = $state(shared.day);
    let item = $state(shared.item);
    let filter = $state(shared.filter);
    let ovMode = $state<"list" | "map">("list");
    let mapDay = $state(-1);
    let travelAll = $state(shared.travelAll);
    let late = $state<Record<string, boolean>>(shared.late);
    $effect(() => {
        Object.assign(shared, { tab, view, day, item, filter, travelAll, late });
    });
    // 可以拖動邊界調整的寬度（記在這台裝置）：景點池、右邊的地圖和行程資訊、總覽的浮窗
    // 可以拖動邊界調整的大小：記比例（記在這台裝置），視窗變大變小、瀏覽器縮放時照比例跟著變
    //   景點池 ÷ 整個下半部、地圖和行程資訊 ÷ 行程區、浮窗 ÷ 它所在的區塊
    // 行程資訊的浮窗關掉時往右滑出去（和滑進來相反）；滑出中不擋點擊
    function popOut(node: HTMLElement) {
        const w = node.offsetWidth + 16;
        return { duration: easeTime(), easing: springOut, css: (t: number) => `pointer-events: none; transform: translateX(${(1 - t) * w}px)` };
    }

    let poolR = $state(loadRatio("pool", 0.19));
    let paneR = $state(loadRatio("pane", 0.35));
    let popR = $state(loadRatio("popover", 0.35));
    // 每一區的最小、最大寬度（px）；放不下時先收起右邊的地圖（點行程時資訊改成浮窗）
    const POOL_MIN = 240, POOL_MAX = 480, TL_MIN = 360, PANE_MIN = 320, PANE_MAX = 760, POP_MIN = 340, POP_MAX = 760, SPLIT = 12;
    let mainW = $state(0);
    let tripW = $state(0);
    let ovW = $state(0);
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
    const poolMax = $derived(Math.min(POOL_MAX, mainW - SPLIT - TL_MIN));
    const poolW = $derived(clamp(poolR * mainW, POOL_MIN, poolMax));
    const paneShown = $derived(tripW >= TL_MIN + PANE_MIN);
    const paneMax = $derived(Math.min(PANE_MAX, tripW - TL_MIN));
    const paneW = $derived(clamp(paneR * tripW, PANE_MIN, paneMax));
    // 浮窗：總覽放在總覽的區塊裡；單日收起地圖時放在行程區裡
    const popBox = $derived(view === "overview" ? ovW : tripW);
    const popMax = $derived(Math.min(POP_MAX, popBox - 32));
    const popW = $derived(clamp(popR * popBox, POP_MIN, popMax));

    // 換日期的動畫方向：總覽在最前面（-1），然後是 D1、D2…；往後換從右邊滑進來，往前換從左邊滑進來
    const order = $derived(view === "overview" ? -1 : day);
    let lastOrder = -2;
    const pageFrom = $derived.by(() => {
        const o = order;
        const from = lastOrder === -2 || o === lastOrder ? 0 : o > lastOrder ? 40 : -40;
        lastOrder = o;
        return from;
    });
    const pageKey = $derived(view === "overview" ? "overview" : "day" + day);

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });
    // 拖移後的順序（電腦和手機共用，order.svelte.ts）
    // 拖起行程表裡的行程時（dragging.lift），那一天先畫成拿掉它的樣子
    const shown = $derived(shownDays().map((d, di) => (dragging.lift && dragging.lift.day === di ? withoutItem(di, dragging.lift.id) : d)));
    const cur = $derived(shown[day]);

    // 單日檢視：點行程打開詳情，再點一次回到整張地圖
    const pickItem = (id: string) => () => (item = item === id ? "" : id);
    const delItem = (di: number, n: string) => (id: string) =>
        deleteWithMerge(di, id, () => {
            if (item === id) item = "";
            removeItem(n)(id);
        });
    // 只有直接點在空白上（不是點到裡面的卡片）才關掉行程資訊
    // 交通那一行在打開行程資訊時不能點，也當作空白（TimelineBlock 標上 data-blank）
    function closeOnBlank(e: MouseEvent) {
        const blank = e.target === e.currentTarget || !!(e.target as Element).closest?.("[data-blank]");
        if (blank && item) item = "";
    }
    // 最後一天：早上的出發自動顯示成退房
    const built = $derived(buildDay(cur, pickItem, dayState, day === days.length - 1));
    const blocks = $derived(applySelection(built.blocks, (b) => b.ids.includes(item), item));
    const sel = $derived(item ? detailOf(cur, built.extra, item) : null);

    // 總覽：一天一欄；點行程在右邊浮出詳情，不跳到那一天
    const columns = $derived(
        shown.map((d, di) => {
            const b = buildDay(d, (id) => () => (day === di && item === id ? (item = "") : ((day = di), (item = id))), dayState, di === days.length - 1);
            return { d, di, stats: statsOf(d, late), blocks: applySelection(b.blocks, (x) => day === di && x.ids.includes(item), item) };
        }),
    );

    // 地圖上的點（示意位置）
    // 地圖的路線（示意）；飯店（0）放在路線上
    const routeFull = { left: 120, top: 200, w: 300, h: 300 };
    const routeSmall = { left: 110, top: 44, w: 300, h: 130 };
    // 拖移中：地圖照放下去以後的那一天畫，拖著的行程是選中的（大的點）
    const dragDay = $derived(dragging.preview && dragging.day === day ? dragging.preview : cur);
    const mapSel = $derived(dragging.preview && dragging.day === day ? dragging.id : item);
    // 拖移中：拖著的行程用主題色，其他的點變灰
    const mapHot = $derived(!!dragging.preview && dragging.day === day);
    const pinsFull = $derived(pinsOf(dragDay, [[130, 430], [200, 190], [330, 240], [400, 470]], mapSel, 36, 28, routeFull, mapHot));
    const pinsSmall = $derived(pinsOf(dragDay, [[130, 140], [210, 46], [330, 60], [400, 150]], mapSel, 34, 26, routeSmall, mapHot));
    const clusters: [number, number][] = [[300, 400], [640, 170], [860, 360], [460, 520]];
    const offs: [number, number][] = [[0, 0], [46, -34], [80, 12], [36, 48], [-30, 40]];
    // 總覽地圖：每天的飯店（0）和地點（1、2…）；看全部時標天數，看某一天時標順序
    const ovPins = $derived(
        days.flatMap((d, di) => {
            const on = mapDay === -1 || mapDay === di;
            const label = (n: string) => (mapDay === di ? n : mapDay === -1 ? String(di + 1) : "");
            const size = mapDay === di ? 28 : on ? 24 : 14;
            const c = clusters[di % 4];
            // 飯店放在這一天的路線（看某一天時的虛線框）上，點的中心在虛線上
            const home = homesOn({ left: c[0] - 20, top: c[1] - 50, w: 140, h: 120 });
            const hotels = hotelsOf(d).map((_, hi): Pin => ({ n: label("0"), x: home[hi % 2][0] - size / 2 - 2, y: home[hi % 2][1] - size / 2 - 2, size, on }));
            const stops = stopsOf(d).map((_, i): Pin => ({ n: label(String(i + 1)), x: c[0] + offs[i % 5][0], y: c[1] + offs[i % 5][1], size, on }));
            return [...hotels, ...stops];
        }),
    );
    const ovRoute = $derived(mapDay === -1 ? { left: 260, top: 120, w: 700, h: 480 } : { left: clusters[mapDay][0] - 20, top: clusters[mapDay][1] - 50, w: 140, h: 120 });

    // 頂欄的導航（換頁）：選中用實心圖示
    const tabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
    const cards = $derived(shownPlaces());
    // 拖移時景點池的放的位置（ui/reorder.ts 告訴這裡）：放在第幾個，被拖的那一張先藏起來
    let poolSlot = $state<Slot>(null);
    // 拖移時行程表的放的位置（ui/reorder.ts 告訴這裡）：哪一天、放在第幾個
    let tlSlot = $state<{ di: number; s: NonNullable<Slot> } | null>(null);
    const setTl = (di: number) => (s: Slot) => {
        if (s) tlSlot = { di, s };
        else if (tlSlot?.di === di) tlSlot = null;
    };
    // 拖起來的景點池卡片：拖移中先拿掉（和行程表一樣）
    let poolHide = $state("");
    // 拖的是打開資訊的那個行程：放下後要再打開的 id
    let reopen = "";
    const poolView = $derived.by(() => {
        const list: { key: string; row?: (typeof cards)[number]; slot?: NonNullable<Slot> }[] = cards.filter((c) => c.id !== poolHide && (!poolSlot || c.id !== poolSlot.hide)).map((c) => ({ key: c.id, row: c }));
        if (poolSlot) list.splice(poolSlot.index, 0, { key: "__slot", slot: poolSlot });
        return list;
    });
    // 拖行程卡（reorder 的 transfer）：景點池和行程表的行程卡都一樣（src 是從哪裡拖起來的：景點池或第幾天）。
    // 滑鼠在哪一個列表上面（景點池、這一天的行程表、總覽的某一天）就放進那裡：
    //   景點 → 行程是加進去；行程 → 別天是移過去；行程 → 景點池是拿掉（放回景點池）。時間和交通由 arrange 重新計算
    // 可以放進去的列表：景點池、這一天的行程表、總覽的每一天
    const lists = ".placelist, .col[data-day], .column[data-day]";
    const cardMove = (src: number | "pool") => ({
        target: (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>(lists) ?? null,
        // 虛線框裡寫放下去會怎樣（「+」下面寫會砍掉哪些行程、哪個固定行程會晚到）；也讓地圖顯示拖著的行程在哪裡
        preview: (id: string, to: number, list: HTMLElement) => previewDrop(src, id, list.dataset.day === undefined ? "pool" : Number(list.dataset.day), to),
        // 放開：回傳新的卡片的 id（浮起來的卡片要滑進那一張）
        // 移完以後行程不見了（不應該發生）：復原，回到原本的位置（keepItem）
        drop: (id: string, to: number, list: HTMLElement) => {
            if (list.dataset.day === undefined) {
                if (src === "pool") {
                    movePlace(id, to);
                    return id;
                }
                return keepItem(() => toPool(src, id, to), id, true);
            }
            const dst = Number(list.dataset.day);
            // 放進行程表：打開的行程資訊收起（拖的是別的行程；拖它自己的話，end 會再打開）
            if (item !== id) item = "";
            if (src === "pool") {
                // 從景點池移到行程：景點池裡拿掉
                const nid = addPlace(dst, id, to);
                removePlace(id);
                return nid;
            }
            if (dst === src) return keepItem(() => moveItem(src)(id, to), id);
            return keepItem(() => moveToDay(src, id, dst, to), id);
        },
        end: () => {
            endDragPreview();
            poolHide = "";
            // 拖的是打開資訊的那個行程：放下後還在行程表裡（同一天、別天、放回原位都算），就在它現在那一天再打開資訊
            if (reopen) {
                const di = shownDays().findIndex((d) => d.items.some((x) => x.id === reopen));
                if (di !== -1) {
                    day = di;
                    item = reopen;
                }
                reopen = "";
            }
        },
        // 拖起行程表裡的行程：浮起來的卡片縮成景點池變種（沒有時間）
        ghostRow: (id: string) => (src === "pool" ? null : poolRowOf(src, id)),
        // 拖起行程表裡的行程：那一天先畫成拿掉它的樣子
        // 景點池的卡片也一樣：拖起來就先從景點池拿掉（poolHide），放進行程就是移過去
        // 打開行程資訊時拖它自己：資訊先收起，放下後還在行程表裡就再打開（end）
        lift: (id: string) => {
            if (src === "pool") poolHide = id;
            else {
                dragging.lift = { day: src, id };
                if (item === id) {
                    reopen = id;
                    item = "";
                }
            }
        },
    });
    const total = days.reduce((n, d) => n + d.items.length, 0);

</script>

<div class="app">
    <!-- 頂欄（電腦）：ui/desktop/TopBar -->
    <TopBar title={trip.title} {members} tabs={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => (tab = id) }))} {onTheme} />

    {#if tab === "trip"}
        <div class="main" bind:clientWidth={mainW}>
            <aside class="pool" aria-label="景點池" style:width="{poolW}px">
                <div class="poolhead">
                    <h2>景點池 <span class="count">{cards.length}</span></h2>
                    <Button size="sm" label="＋ 新增地點" />
                </div>
                <div class="search" role="search">
                    <Icon d={ic.search} size={16} />
                    <input aria-label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                </div>
                <div class="filters">
                    {#each poolFilters as f, i (f)}<ChoiceChip label={f} on={filter === i} size="sm" onclick={() => (filter = i)} />{/each}
                </div>
                <!-- 拖移改變順序（滑鼠按住拖）；放的位置是列表裡的一項（poolSlot，資料驅動），其他卡片用 animate:reflow 滑開 -->
                <div class="placelist" use:reorder={{ onMove: movePlace, transfer: cardMove("pool"), slot: (s) => (poolSlot = s) }}>
                    {#each poolView as p (p.key)}
                        <div class="pi" animate:reflow>
                            {#if p.slot}
                                <div class="slotwrap" style:height="{p.slot.height}px"><TripCard key="pool-slot" placeholder slotMode={p.slot.mode} slotLabel={p.slot.label} /></div>
                            {:else if p.row}
                                <TripCard key={p.row.id} what="景點" dragId={p.row.id} shell row={p.row} oncopy={() => duplicatePlace(p.row!.id)} ondelete={() => removePlace(p.row!.id)} />
                            {/if}
                        </div>
                    {/each}
                </div>
            </aside>
            <Splitter bind:ratio={poolR} total={mainW} min={POOL_MIN} max={poolMax} initial={0.19} key="pool" label="調整景點池的寬度" />

            <section class="trip" aria-label="行程" bind:clientWidth={tripW}>
                <!-- 日期列（電腦）：ui/desktop/DateStrip -->
                <DateStrip {days} overviewOn={view === "overview"} dayOn={day} onOverview={() => ((view = "overview"), (item = ""))} onDay={(i) => ((view = "day"), (day = i), (item = ""))} />

                {#key pageKey}
                {#if view === "day"}
                    <div class="daygrid page-in" style:--page-from="{pageFrom}px" style:grid-template-columns={paneShown ? `minmax(0, 1fr) 0px ${paneW}px` : "minmax(0, 1fr)"}>
                        <div class="timeline" aria-label="行程表">
                            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                            <div class="dayhead" onclick={closeOnBlank}>
                                <div class="titlecol">
                                    <div class="title"><span class="dx">{cur.n}</span><h2>{cur.label}</h2></div>
                                    <MetaLine items={statsOf(cur, late)} gap={12} />
                                </div>
                                <Button size="sm" label="＋ 加入行程" />
                            </div>
                            <!-- 打開行程資訊時，點行程表的空白處（卡片之間、兩旁、標題列）就關掉；點到卡片或交通不會關 -->
                            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                            <div class="scroll" onclick={closeOnBlank}>
                                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                <div class="col" data-day={day} onclick={closeOnBlank} use:reorder={{ onMove: (id, to) => ((item = item === id ? id : ""), keepItem(() => moveItem(day)(id, to), id)), transfer: cardMove(day), slot: setTl(day) }}>
                                    <!-- 放的位置是列表裡的一項（slotted），其他卡片用 animate:reflow 滑開 -->
                                    {#each slotted(blocks, tlSlot && tlSlot.di === day ? tlSlot.s : null) as v (v.key)}
                                        <div animate:reflow><TimelineBlock block={v.block} slot={v.slot} pending={v.pending} hidden={v.hidden} travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} onTravelHint={travelHint} oncopy={(id) => duplicateItem(day, id)} ondelete={delItem(day, cur.n)} /></div>
                                    {/each}
                                </div>
                            </div>
                        </div>
                        {#if paneShown}
                            <div class="gridsplit"><Splitter bind:ratio={paneR} total={tripW} min={PANE_MIN} max={paneMax} initial={0.35} dir={-1} key="pane" label="調整地圖和行程資訊的寬度" inset={0} /></div>
                            <div class="pane" aria-label="地圖和行程資訊">
                                {#if sel}
                                    <MapView height="220px" pins={pinsSmall} route={routeSmall} />
                                    <div class="detailscroll"><ItemDetail {sel} onclose={() => (item = "")} /></div>
                                {:else}
                                    <MapView pins={pinsFull} route={routeFull} />
                                {/if}
                            </div>
                        {:else if sel}
                            <!-- 畫面太窄，地圖收起來了：行程資訊改成浮窗（和總覽一樣） -->
                            {@render popover()}
                        {/if}
                    </div>
                {:else}
                    <div class="overview page-in" style:--page-from="{pageFrom}px" aria-label="總覽">
                        <!-- 和單日一樣：打開行程資訊時，點空白處（標題列、欄和欄之間、卡片之間）就關掉；點其他行程就換成那個行程 -->
                        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                        <div class="dayhead" onclick={closeOnBlank}>
                            <div class="titlecol">
                                <h2>總覽</h2>
                                <MetaLine gap={12} items={[{ icon: ic.cal, text: trip.range, label: "日期" }, { icon: ic.list, text: String(total), label: "行程數" }]} />
                            </div>
                            <!-- 總覽也可以加入行程 -->
                            <div class="ovtools">
                                <Button size="sm" label="＋ 加入行程" />
                                <Segmented width="160px" options={[{ label: "行程", on: ovMode === "list", pick: () => (ovMode = "list") }, { label: "地圖", on: ovMode === "map", pick: () => (ovMode = "map") }]} />
                            </div>
                        </div>
                        {#if ovMode === "list"}
                            <div class="ovbody" bind:clientWidth={ovW}>
                                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                <div class="scroll" onclick={closeOnBlank}>
                                    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                    <div class="columns" style:grid-template-columns="repeat({days.length}, minmax(260px, 1fr))" onclick={closeOnBlank}>
                                        {#each columns as col (col.d.n)}
                                            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                            <section class="column" data-day={col.di} onclick={closeOnBlank} use:reorder={{ onMove: (id, to) => ((item = item === id ? id : ""), keepItem(() => moveItem(col.di)(id, to), id)), transfer: cardMove(col.di), slot: setTl(col.di) }}>
                                                <button class="colhead" title="打開這一天" onclick={() => ((view = "day"), (day = col.di), (item = ""))}>
                                                    <span class="title"><span class="dx small">{col.d.n}</span><span class="label">{col.d.label}</span></span>
                                                    <MetaLine items={col.stats} size={12} gap={10} />
                                                </button>
                                                {#each slotted(col.blocks, tlSlot && tlSlot.di === col.di ? tlSlot.s : null) as v (v.key)}
                                                    <div animate:reflow><TimelineBlock block={v.block} slot={v.slot} pending={v.pending} hidden={v.hidden} travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} onTravelHint={travelHint} oncopy={(id) => duplicateItem(col.di, id)} ondelete={delItem(col.di, col.d.n)} /></div>
                                                {/each}
                                            </section>
                                        {/each}
                                    </div>
                                </div>
                                {#if sel}{@render popover()}{/if}
                            </div>
                        {:else}
                            <div class="ovmap">
                                <!-- 下方已經有天數的選項，左上角不再顯示日期 -->
                                <MapView pins={ovPins} route={ovRoute} nav={mapDay !== -1} />
                                <!-- 地圖顯示哪幾天：和「行程／地圖」一樣用分段控制（滑塊會滑過去），顏色用選項的顏色 -->
                                <div class="mapchips" aria-label="地圖顯示">
                                    <Segmented tone="chip" width="{56 * (days.length + 1)}px" options={[{ label: "全部", on: mapDay === -1, pick: () => (mapDay = -1) }, ...days.map((d, di) => ({ label: d.n, on: mapDay === di, pick: () => (mapDay = di) }))]} />
                                </div>
                            </div>
                        {/if}
                    </div>
                {/if}
                {/key}
            </section>
        </div>
    {:else}
        <div class="placeholder"><p>{tabs.find(([id]) => id === tab)?.[1]}（之後的部分再設計內容）</p></div>
    {/if}
</div>

<!-- 行程資訊的浮窗（總覽，或單日畫面太窄、地圖收起來時） -->
{#snippet popover()}
    <div class="popover" role="dialog" aria-label="行程資訊" style:width="{popW}px" out:popOut>
        <div class="popsplit"><Splitter bind:ratio={popR} total={popBox} min={POP_MIN} max={popMax} initial={0.35} dir={-1} key="popover" label="調整行程資訊的寬度" /></div>
        <MapView height="200px" pins={pinsSmall} route={routeSmall} />
        <div class="detailscroll"><ItemDetail {sel} onclose={() => (item = "")} /></div>
    </div>
{/snippet}

<style>
    .app {
        height: 100dvh;
        box-sizing: border-box;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        overflow: hidden;
        background: var(--bg);
        color: var(--ink);
        font-size: 14px;
        line-height: 1.5;
    }

    /* 景點池和行程之間不用 gap，改放拖動邊界的 Splitter（寬 12px，剛好是原本的間距） */
    .main {
        flex: 1;
        min-height: 0;
        display: flex;
    }

    /* 景點池 */
    .pool {
        flex: none;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px 12px;
        border-radius: 14px;
        background: var(--panel);
        overflow-y: auto;
    }
    /* 景點池的行程卡：和景點池裡其他東西一樣的間距 */
    .placelist {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    /* 放的位置：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotwrap {
        display: grid;
    }
    .poolhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }
    .poolhead h2 {
        margin: 0;
        font-size: 16px;
        font-weight: var(--bold);
    }
    .count {
        font-size: 14px;
        color: var(--ink2);
    }
    .search {
        height: 36px;
        flex: none;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 0 10px;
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
        font-size: 14px;
        caret-color: var(--ink);
    }
    /* 點了搜尋列：不顯示藍色外框，直接出現游標，提示文字消失 */
    .search input:focus::placeholder {
        color: transparent;
    }
    .search input::placeholder {
        color: var(--ink2);
        transition: color 0.15s var(--ease);
    }
    .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }

    /* 行程區塊 */
    .trip {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        border-radius: 14px;
        background: var(--panel);
        overflow: hidden;
    }

    .daygrid {
        position: relative;
        flex: 1;
        min-height: 0;
        display: grid;
    }
    /* 地圖和行程資訊左邊的邊界：放在寬 0 的那一欄，往兩邊各伸出 6px，線剛好在邊框上 */
    .gridsplit {
        position: relative;
        z-index: 2;
        display: flex;
        margin: 0 -6px;
    }
    /* 浮窗左邊的邊界 */
    .popsplit {
        position: absolute;
        z-index: 2;
        top: 0;
        bottom: 0;
        left: -6px;
        display: flex;
    }
    .timeline,
    .overview {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }
    .overview {
        flex: 1;
    }
    /* 每天（和總覽）的標題列：左邊兩行字（標題、摘要）的文字框都切到字的大小，右邊的按鈕和這兩行置中 */
    .dayhead {
        padding: 22px 24px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }
    .titlecol {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .title {
        display: flex;
        align-items: baseline;
        gap: 8px;
    }
    .dx {
        font-size: 22px;
        font-weight: var(--bold);
        color: var(--accent-text);
        text-box: trim-both cap alphabetic;
    }
    .dx.small,
    .label {
        font-size: 17px;
        font-weight: var(--bold);
    }
    .dayhead h2 {
        margin: 0;
        font-size: 22px;
        font-weight: var(--bold);
        text-box: trim-both cap alphabetic;
    }
    /* 上面留 10px：最上面的卡片滑過時往上浮，才不會被捲動區塊切掉 */
    .scroll {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: 10px 24px 24px;
    }
    .col {
        position: relative;
        width: 100%;
        max-width: 620px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
    }
    .pane {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        border-left: 1px solid var(--sep);
    }
    .pane > :global(.map:only-child) {
        flex: 1;
    }
    .detailscroll {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        box-sizing: border-box;
        padding: 16px 18px 24px;
        border-top: 1px solid var(--sep);
    }

    /* 總覽 */
    .ovbody {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }
    .columns {
        display: grid;
        gap: 16px;
        align-items: start;
    }
    .column {
        position: relative;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .colhead {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 0 2px 4px;
        border: 0;
        background: transparent;
        text-align: left;
        cursor: pointer;
        color: var(--ink);
    }
    /* 行程資訊的浮窗：從右邊（畫面外）整個滑進來，像抽屜 */
    @keyframes pop-in {
        from {
            transform: translateX(calc(100% + 16px));
        }
    }
    .popover {
        animation: pop-in var(--ease-time) var(--ease) backwards;
        position: absolute;
        top: 0;
        right: 16px;
        bottom: 16px;
        max-width: calc(100% - 32px);
        display: flex;
        flex-direction: column;
        border-radius: 14px;
        overflow: hidden;
        background: var(--panel);
        box-shadow: var(--pop-shadow);
    }
    .ovmap {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        margin: 0 24px 24px;
        border-radius: 12px;
        overflow: hidden;
    }
    .mapchips {
        position: absolute;
        left: 50%;
        bottom: 16px;
        transform: translateX(-50%);
        display: flex;
        border-radius: 10px;
        box-shadow: 0 2px 8px rgba(var(--shadow-rgb), 0.15);
    }

    .placeholder {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 14px;
        background: var(--panel);
    }
    .placeholder p {
        margin: 0;
        padding: 40px 60px;
        border-radius: 14px;
        border: 1px dashed var(--sep);
        color: var(--ink2);
    }
    .ovtools {
        display: flex;
        align-items: center;
        gap: 12px;
    }
</style>
