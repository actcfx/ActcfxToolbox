<script lang="ts">
    // 元件從入口檔引入：共用的在 ./ui，電腦版的在 ./ui/desktop
    import { Button, ChoiceChip, Icon, IconButton, ItemDetail, MapView, MetaLine, PlaceCard, Segmented, TimelineBlock } from "./ui";
    import { DateStrip, Splitter, TopBar, loadSize } from "./ui/desktop";
    import { ic, type IconName } from "./icons";
    import { days, members, pool, poolFilters, trip } from "./sample";
    import { applySelection, buildDay, detailOf, pinsOf, poolCards, statsOf, stopsOf, type Pin } from "./timeline";

    let { onTheme }: { onTheme: (e?: MouseEvent) => void } = $props();

    // 畫面狀態（沒有功能的模板：只在這台裝置的記憶體裡）
    let tab = $state("trip");
    let view = $state<"day" | "overview">("day");
    let day = $state(0);
    let item = $state("");
    let filter = $state(0);
    let ovMode = $state<"list" | "map">("list");
    let mapDay = $state(-1);
    let travelAll = $state(false);
    let late = $state<Record<string, boolean>>({});
    // 可以拖動邊界調整的寬度（記在這台裝置）：景點池、右邊的地圖和行程資訊、總覽的浮窗
    let poolW = $state(loadSize("pool", 300));
    let paneW = $state(loadSize("pane", 440));
    let popW = $state(loadSize("popover", 440));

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
    const cur = $derived(days[day]);

    // 單日檢視：點行程打開詳情，再點一次回到整張地圖
    const pickItem = (id: string) => () => (item = item === id ? "" : id);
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
        days.map((d, di) => {
            const b = buildDay(d, (id) => () => (day === di && item === id ? (item = "") : ((day = di), (item = id))), dayState, di === days.length - 1);
            return { d, di, stats: statsOf(d, late), blocks: applySelection(b.blocks, (x) => day === di && x.ids.includes(item), item) };
        }),
    );

    // 地圖上的點（示意位置）
    const pinsFull = $derived(pinsOf(cur, [[130, 430], [200, 190], [330, 240], [400, 470]], item, 36, 28));
    const pinsSmall = $derived(pinsOf(cur, [[130, 140], [210, 46], [330, 60], [400, 150]], item, 34, 26));
    const clusters: [number, number][] = [[300, 400], [640, 170], [860, 360], [460, 520]];
    const offs: [number, number][] = [[0, 0], [46, -34], [80, 12], [36, 48], [-30, 40]];
    const ovPins = $derived(
        days.flatMap((d, di) =>
            stopsOf(d).map((_, i): Pin => {
                const on = mapDay === -1 || mapDay === di;
                return { n: mapDay === di ? String(i + 1) : mapDay === -1 ? String(di + 1) : "", x: clusters[di % 4][0] + offs[i % 5][0], y: clusters[di % 4][1] + offs[i % 5][1], size: mapDay === di ? 28 : on ? 24 : 14, on };
            }),
        ),
    );
    const ovRoute = $derived(mapDay === -1 ? { left: 260, top: 120, w: 700, h: 480 } : { left: clusters[mapDay][0] - 20, top: clusters[mapDay][1] - 50, w: 140, h: 120 });

    // 頂欄的導航（換頁）：選中用實心圖示
    const tabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
    const cards = poolCards(pool);
    const total = days.reduce((n, d) => n + d.items.length, 0);

</script>

<div class="app">
    <!-- 頂欄（電腦）：ui/desktop/TopBar -->
    <TopBar title={trip.title} {members} tabs={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => (tab = id) }))} {onTheme} />

    {#if tab === "trip"}
        <div class="main">
            <aside class="pool" aria-label="景點池" style:width="{poolW}px">
                <div class="poolhead">
                    <h2>景點池 <span class="count">10</span></h2>
                    <Button size="sm" label="＋ 新增地點" />
                </div>
                <div class="search" role="search">
                    <Icon d={ic.search} size={16} />
                    <input aria-label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                </div>
                <div class="filters">
                    {#each poolFilters as f, i (f)}<ChoiceChip label={f} on={filter === i} size="sm" onclick={() => (filter = i)} />{/each}
                </div>
                {#each cards as p (p.name)}<PlaceCard place={p} />{/each}
            </aside>
            <Splitter bind:value={poolW} min={240} max={480} initial={300} key="pool" label="調整景點池的寬度" />

            <section class="trip" aria-label="行程">
                <!-- 日期列（電腦）：ui/desktop/DateStrip -->
                <DateStrip {days} overviewOn={view === "overview"} dayOn={day} onOverview={() => ((view = "overview"), (item = ""))} onDay={(i) => ((view = "day"), (day = i), (item = ""))} />

                {#key pageKey}
                {#if view === "day"}
                    <div class="daygrid page-in" style:--page-from="{pageFrom}px" style:grid-template-columns="minmax(0, 1fr) 0px {paneW}px">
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
                                <div class="col" onclick={closeOnBlank}>
                                    {#each blocks as b, i (i)}<TimelineBlock block={b} travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} />{/each}
                                </div>
                            </div>
                        </div>
                        <div class="gridsplit"><Splitter bind:value={paneW} min={320} max={760} initial={440} dir={-1} key="pane" label="調整地圖和行程資訊的寬度" /></div>
                        <div class="pane" aria-label="地圖和行程資訊">
                            {#if sel}
                                <MapView height="220px" pins={pinsSmall} route={{ left: 110, top: 44, w: 300, h: 130 }} />
                                <div class="detailscroll"><ItemDetail {sel} onclose={() => (item = "")} /></div>
                            {:else}
                                <MapView pins={pinsFull} route={{ left: 120, top: 200, w: 300, h: 300 }} />
                            {/if}
                        </div>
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
                            <div class="ovbody">
                                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                <div class="scroll" onclick={closeOnBlank}>
                                    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                    <div class="columns" style:grid-template-columns="repeat({days.length}, minmax(260px, 1fr))" onclick={closeOnBlank}>
                                        {#each columns as col (col.d.n)}
                                            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                            <section class="column" onclick={closeOnBlank}>
                                                <button class="colhead" title="打開這一天" onclick={() => ((view = "day"), (day = col.di), (item = ""))}>
                                                    <span class="title"><span class="dx small">{col.d.n}</span><span class="label">{col.d.label}</span></span>
                                                    <MetaLine items={col.stats} size={12} gap={10} />
                                                </button>
                                                {#each col.blocks as b, i (i)}<TimelineBlock block={b} travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} />{/each}
                                            </section>
                                        {/each}
                                    </div>
                                </div>
                                {#if sel}
                                    <div class="popover" role="dialog" aria-label="行程資訊" style:width="{popW}px">
                                        <div class="popsplit"><Splitter bind:value={popW} min={340} max={760} initial={440} dir={-1} key="popover" label="調整行程資訊的寬度" /></div>
                                        <MapView height="200px" pins={pinsSmall} route={{ left: 110, top: 44, w: 300, h: 130 }} />
                                        <div class="detailscroll"><ItemDetail {sel} onclose={() => (item = "")} /></div>
                                    </div>
                                {/if}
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
    .scroll {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: 0 24px 24px;
    }
    .col {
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
    /* 總覽點行程：資訊從左側滑進來（和其他動畫同一條曲線） */
    @keyframes pop-in {
        from {
            transform: translateX(-32px);
            opacity: 0;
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
