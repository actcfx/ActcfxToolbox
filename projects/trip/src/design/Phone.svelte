<script lang="ts">
    // 元件從入口檔引入：共用的在 ./ui，手機版的在 ./ui/phone
    import { Button, ChoiceChip, Icon, ItemDetail, MapView, MetaLine, PlaceCard, TimelineBlock } from "./ui";
    import { BottomSheet, DateStrip, TabBar, TopBar } from "./ui/phone";
    import { swipe } from "./ui/swipe.svelte";
    import { ic, type IconName } from "./icons";
    import { days, members, pool, poolFilters, trip } from "./sample";
    import { buildDay, detailOf, pinsOf, poolCards, statsOf } from "./timeline";

    // 手機（和電腦更像，但符合手機的操作）：
    //   頂欄（返回、行程名稱、同步、頭像；復原、重做、共用）→ 日期列（總覽固定在最左邊，日期可以左右滑）
    //   總覽：一天一段排出全部的行程；單日：標題列 + 行程表
    //   點行程：底部面板（往下拉或點暗處關閉）；行程往左滑：編輯、刪除
    //   分頁列懸浮在底部上方
    let tab = $state("trip");
    // view：overview 總覽、day 單日；sheet：底部面板打開的行程
    let view = $state<"overview" | "day">("day");
    let day = $state(0);
    let sheet = $state("");
    let filter = $state(0);
    let travelAll = $state(false);
    let late = $state<Record<string, boolean>>({});

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });
    const last = days.length - 1;
    // 點行程：打開那一天的底部面板（滑開的列由 TimelineBlock 先收回）
    const openItem = (di: number) => (id: string) => () => {
        day = di;
        sheet = id;
    };
    // 往左滑到底刪掉的行程（模板：只存在這台裝置的記憶體）；key 是「D1:id」
    let removed = $state<string[]>([]);
    const shown = $derived(days.map((d) => ({ ...d, items: d.items.filter((it) => !removed.includes(d.n + ":" + it.id)) })));
    const del = (n: string) => (id: string) => (removed = [...removed, n + ":" + id]);
    const dayBlocks = $derived(buildDay(shown[day], openItem(day), dayState, day === last));
    const overview = $derived(shown.map((d, di) => ({ d, stats: statsOf(d, late), blocks: buildDay(d, openItem(di), dayState, di === last).blocks })));
    const sel = $derived(sheet ? detailOf(shown[day], dayBlocks.extra, sheet) : null);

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

    const cards = poolCards(pool);

    const tabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["pool", "景點", "pin", "pinFill"],
        ["map", "地圖", "map", "mapFill"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];

    function pickDay(i: number) {
        view = "day";
        day = i;
        swipe.key = "";
        // 換一天：回到最上面
        window.scrollTo({ top: 0 });
    }
</script>

<div class="phone app">
    {#if tab === "trip"}
        <div class="page">
            <!-- 頂欄和日期列固定在畫面最上面（sticky）；整頁用瀏覽器本身捲動，往上滑時 Safari 會收起網址列 -->
            <div class="head">
                <!-- 頂欄（手機）：ui/phone/TopBar -->
                <TopBar title={trip.title} {members} />
                <!-- 日期列（手機）：ui/phone/DateStrip -->
                <DateStrip {days} overviewOn={view === "overview"} dayOn={day} onOverview={() => ((view = "overview"), (swipe.key = ""))} onDay={pickDay} />
            </div>

            <div class="scroll content">
                {#key pageKey}
                <div class="page-in" style:--page-from="{pageFrom}px">
                {#if view === "overview"}
                    <!-- 總覽：上面已經有日期列，所以不放分天的按鈕，直接一天一段排出全部的行程；不同天之間有一條細線 -->
                    {#each overview as o, di (o.d.n)}
                        <section class="dayblock" class:sep={di > 0} aria-label="{o.d.n} {o.d.label}">
                            <div class="dayhead">
                                <div class="titlecol">
                                    <div class="title"><span class="dx">{o.d.n}</span><h2>{o.d.label}</h2></div>
                                    <MetaLine items={o.stats} gap={12} />
                                </div>
                                <!-- 總覽也可以加入行程（加到這一天） -->
                                <Button size="md" label="＋ 加入行程" />
                            </div>
                            {#each o.blocks as b, i (i)}<TimelineBlock block={b} phone travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} ondelete={del(o.d.n)} />{/each}
                        </section>
                    {/each}
                {:else}
                    <!-- 單日：標題列和電腦一樣（左邊兩行字、右邊加入行程，置中） -->
                    <div class="dayhead">
                        <div class="titlecol">
                            <div class="title"><span class="dx">{days[day].n}</span><h2>{days[day].label}</h2></div>
                            <MetaLine items={statsOf(days[day], late)} gap={12} />
                        </div>
                        <Button size="md" label="＋ 加入行程" />
                    </div>
                    {#each dayBlocks.blocks as b, i (i)}<TimelineBlock block={b} phone travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} ondelete={del(days[day].n)} />{/each}
                {/if}
                </div>
                {/key}
            </div>
        </div>
    {:else if tab === "pool"}
        <div class="page">
            <div class="scroll content poolpage">
                <!-- 住宿沒有單獨的頁面（住在哪裡直接在行程表的飯店卡片上改） -->
                    <div class="poolhead">
                        <h2>景點池 <span class="count">10</span></h2>
                        <Button label="＋ 新增地點" />
                    </div>
                    <div class="search" role="search">
                        <Icon d={ic.search} size={18} />
                        <input aria-label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                    </div>
                    <div class="filters">
                        {#each poolFilters as f, i (f)}<ChoiceChip label={f} on={filter === i} size="sm" onclick={() => (filter = i)} />{/each}
                    </div>
                    {#each cards as p (p.name)}<PlaceCard place={p} phone />{/each}
            </div>
        </div>
    {:else if tab === "map"}
        <div class="page map"><MapView pins={pinsOf(days[day], [[60, 440], [130, 170], [260, 220], [290, 470]], "", 34, 26)} route={{ left: 70, top: 180, w: 240, h: 300 }} /></div>
    {:else}
        <div class="page"><div class="scroll content"><div class="todo">{tab === "money" ? "分帳" : "更多（設定、共用、匯入匯出、紀錄、主題）"}（之後的部分再設計內容）</div></div></div>
    {/if}

    <!-- 分頁列：懸浮在底部上方，內容延伸到它下面 -->
    <div class="tabwrap">
        <TabBar items={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => ((tab = id), (sheet = "")), shift: id === "pool" }))} />
    </div>

    <!-- 行程詳情：底部面板。原本的畫面不換頁，上面蓋一層暗色；點暗色或把面板往下拉就關閉 -->
    {#if sel && tab === "trip"}
        <!-- 底部面板（手機）：ui/phone/BottomSheet -->
        <BottomSheet label="行程資訊" onclose={() => (sheet = "")}>
            <div class="minimap"><MapView height="160px" pins={pinsOf(days[day], [[90, 110], [150, 36], [250, 50], [300, 110]], sheet, 34, 26)} route={{ left: 90, top: 40, w: 220, h: 90 }} /></div>
            <ItemDetail {sel} phone closable={false} />
        </BottomSheet>
    {/if}
</div>

<style>
    /* 整頁用瀏覽器本身捲動（不是頁面裡面的捲動區域），往上滑時 Safari 才會收起網址列 */
    .app {
        position: relative;
        min-height: 100dvh;
        background: var(--bg);
        color: var(--ink);
        font-size: 15px;
        line-height: 1.5;
        -webkit-tap-highlight-color: transparent;
    }
    .page {
        min-height: 100dvh;
        box-sizing: border-box;
        padding-top: env(safe-area-inset-top);
        display: flex;
        flex-direction: column;
    }
    .page:has(.head) {
        padding-top: 0;
    }
    /* 頂欄和日期列：捲動時固定在最上面，底色蓋住下面捲過去的內容 */
    .head {
        position: sticky;
        top: 0;
        z-index: 5;
        padding-top: env(safe-area-inset-top);
        background: var(--bg);
    }
    .scroll {
        flex: 1;
    }
    /* 捲動區域底部多留空間，最後一張卡片不會被懸浮的分頁列擋住 */
    .content {
        padding: 0 16px calc(120px + env(safe-area-inset-bottom));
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
    .map {
        height: 100dvh;
        padding-top: 0;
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
