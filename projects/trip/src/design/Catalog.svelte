<script lang="ts">
    // 元件頁（/trip/components/）：列出所有元件和它們的變種，和畫布的「元件總覽」看板一樣。
    // 每個元件都是程式裡真正的元件，可以實際滑過、點、滑動。之後的頁面都用這些元件組合，謹慎新增元件。
    import { Button, ChoiceChip, IconButton, RowActions, ItemDetail, MapView, MetaLine, Segmented, Tag, TimelineBlock, TimelineRow, TripCard } from "./ui";
    import * as D from "./ui/desktop";
    import * as M from "./ui/phone";
    import { ic, type IconName } from "./icons";
    import { bookedTag, catTag, days, members, pool, priorityTag, remindTag, tipTag, trip } from "./sample";
    import { toggleTheme } from "./theme";
    import { buildDay, detailOf, detailRows, pinsOf, poolRows, statsOf, type Row } from "./timeline";
    import { reflow } from "./ui/motion";


    // 選項、分段控制：可以實際點
    let chip = $state(0);
    let filter = $state(0);
    let seg = $state("list");
    let nav = $state("trip");
    let tab = $state("trip");
    let dayOn = $state(0);
    let overviewOn = $state(false);
    let late = $state<Record<string, boolean>>({});
    let travelAll = $state(false);
    let sheet = $state(false);

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });
    const noop = () => () => {};
    const built = (di: number) => buildDay(days[di], noop, dayState, di === days.length - 1);

    // 行程列的每一種變化（從範例資料取出來；「只有開始時間」是另外做的一列）
    const rowVariants = $derived.by(() => {
        const all = days.flatMap((_, di) => built(di).rows);
        const find = (f: (r: Row) => boolean) => all.find(f);
        const sensoji = find((r) => r.id === "sensoji" && r.kind === "plain")!;
        const list: [string, Row | undefined][] = [
            ["有小字", sensoji],
            ["只有開始時間", { ...sensoji, end: "", meta: [], tags: [], name: "離開 晴空塔", time: "19:30" }],
            ["有結束時間", find((r) => r.id === "in1")],
            ["預定", { ...find((r) => r.id === "lunch" && r.kind === "plain")!, missed: false, onWarn: undefined }],
            ["附屬行程（前）", find((r) => r.name === "排隊等候")],
            ["附屬行程（後）", find((r) => r.name.startsWith("入關"))],
            ["彈性時間", find((r) => !!r.gap)],
            ["飯店", find((r) => r.id === "hotel-pm")],
            ["班機", find((r) => r.id === "nrt" && r.kind === "anchor")],
            ["會晚到", find((r) => r.id === "ueno")],
            ["來不及", find((r) => !!r.missed)],
        ];
        return list.filter((x): x is [string, Row] => !!x[1]);
    });
    const delayedRow = $derived(buildDay(days[1], noop, { late: { "D2:ueno": true }, toggleLate: () => {} }).rows.find((r) => r.id === "ueno"));

    const cards = poolRows(pool);
    // 動畫 reflow 的示範：打亂順序時每一張卡片滑到新的位置
    let demo = $state(poolRows(pool).slice(0, 4));
    const sel = $derived(detailOf(days[0], built(0).extra, "sensoji")!);
    const route = { left: 90, top: 40, w: 220, h: 90 };
    const pins = pinsOf(days[0], [[90, 110], [150, 36], [250, 50], [300, 110]], "sensoji", 34, 26, route);

    // 所有標籤（「美食」同時是類別和注意事項的種類，只列一次）
    const tagList: [string, string][] = [
        ...Object.entries(catTag),
        ...Object.entries(priorityTag),
        ["預定", bookedTag],
        ...Object.values(tipTag).map(([k, bg]) => [k, bg] as [string, string]),
        ["提醒", remindTag],
    ].filter(([label], i, all) => all.findIndex(([l]) => l === label) === i) as [string, string][];

    const navTabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["stays", "住宿", "bed", "bed"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
    const phoneTabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["pool", "景點", "pin", "pinFill"],
        ["map", "地圖", "map", "mapFill"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
</script>

<div class="page">
    <header class="head">
        <div>
            <h1>元件總覽</h1>
            <p>改這裡列出的元件，用到它的地方都會一起改。</p>
        </div>
        <Button variant="plain" label="切換深色" icon={ic.theme} onclick={toggleTheme} />
    </header>

    <h2>共用</h2>
    <div class="grid">
        <section class="card">
            <h3>按鈕 Button</h3>
            <p>有字的按鈕</p>
            <div class="demo">
                <Button size="sm" label="＋ 加入行程" />
                <Button label="＋ 新增地點" />
                <Button size="lg" label="共用" icon={ic.share} />
                <Button variant="link" size="sm" label="＋ 新增" />
                <Button variant="plain" size="lg" label="行程清單" icon={ic.back} />
            </div>
        </section>

        <section class="card">
            <h3>圖示按鈕 IconButton</h3>
            <p>只有圖示的按鈕</p>
            <div class="vars">
                <div class="var"><IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled /><span>sm 灰底：詳情的 ×、日期列的箭頭</span></div>
                <div class="var"><IconButton icon={ic.undo} label="復原" /><span>md：電腦頂欄</span></div>
                <div class="var"><IconButton icon={ic.undo} label="復原" size="lg" /><span>lg：手機頂欄</span></div>
                <div class="var"><IconButton icon={ic.share} label="共用" size="lg" tone="primary" /><span>lg 黃底：手機的共用</span></div>
            </div>
        </section>

        <section class="card">
            <h3>複製、編輯和刪除 RowActions</h3>
            <p>卡片和每一列右邊的複製、編輯、刪除，和標題旁的新增（電腦，只亮圖示）</p>
            <div class="vars">
                <div class="var"><RowActions what="行程" oncopy={noop} /><span>md 含複製：行程卡、景點池</span></div>
                <div class="var"><RowActions what="行程" /><span>md 編輯和刪除：子行程、備案、資訊、注意事項</span></div>
                <div class="var"><RowActions what="飯店" editOnly /><span>md 只有編輯：飯店、機場</span></div>
                <div class="var"><RowActions what="交通" editOnly size="sm" /><span>sm 只有編輯：交通</span></div>
                <div class="var"><RowActions what="資訊" add /><span>md 新增：資訊、注意事項的標題旁</span></div>
            </div>
        </section>

        <section class="card">
            <h3>選項 ChoiceChip</h3>
            <p>日期、篩選</p>
            <div class="demo">
                {#each ["D1 3/1（一）", "D2 3/2（二）", "D3 3/3（三）"] as l, i (l)}<ChoiceChip label={l} on={chip === i} onclick={() => (chip = i)} />{/each}
            </div>
            <div class="demo">
                {#each ["全部", "景點 4", "美食 2"] as l, i (l)}<ChoiceChip label={l} size="sm" on={filter === i} onclick={() => (filter = i)} />{/each}
            </div>
        </section>

        <section class="card">
            <h3>分段控制 Segmented</h3>
            <p>切換同一份內容的顯示方式</p>
            <div class="demo narrow">
                <Segmented options={[{ label: "行程", on: seg === "list", pick: () => (seg = "list") }, { label: "地圖", on: seg === "map", pick: () => (seg = "map") }]} />
            </div>
        </section>

        <section class="card">
            <h3>標籤 Tag</h3>
            <p>類別、優先度、預定、注意事項</p>
            <div class="demo">
                {#each tagList as [l, bg] (l)}<Tag label={l} {bg} size="md" />{/each}
            </div>
            <div class="demo">
                {#each tagList.slice(0, 4) as [l, bg] (l)}<Tag label={l} {bg} />{/each}
            </div>
        </section>

        <section class="card">
            <h3>一行補充資訊 MetaLine</h3>
            <p>行程的小字、景點池、每天的摘要</p>
            <div class="stack">
                <MetaLine tags={[{ label: "景點", bg: catTag["景點"] }, { label: "必去", bg: priorityTag["必去"] }]} items={[{ text: "停留 1 小時 30 分" }]} gap={8} />
                <MetaLine items={statsOf(days[0], {})} gap={12} />
                <MetaLine items={statsOf(days[1], { "D2:ueno": true })} gap={12} />
            </div>
        </section>

        <section class="card">
            <h3>地圖 MapView</h3>
            <p>整張地圖、小地圖；選中的點變大，其他變灰；拖移中的行程用主題色</p>
            <div class="map"><MapView height="170px" {pins} {route} /></div>
            <div class="map"><MapView height="170px" pins={pinsOf(days[0], [[90, 110], [150, 36], [250, 50], [300, 110]], "sensoji", 34, 26, route, true)} {route} /></div>
        </section>

        <section class="card wide">
            <h3>行程列 TimelineRow</h3>
            <p>行程卡片裡的一列</p>
            <div class="rows">
                {#each rowVariants as [name, r] (name)}
                    <div class="variant"><span class="label">{name}</span><div class="rowbox"><TimelineRow row={r} /></div></div>
                {/each}
                {#if delayedRow}
                    <div class="variant"><span class="label">延後後</span><div class="rowbox"><TimelineRow row={delayedRow} /></div></div>
                {/if}
            </div>
        </section>
    </div>

    <h2>電腦</h2>
    <div class="stack">
        <section class="card">
            <h3>頂欄 TopBar</h3>
            <p>頁面最上面的一列</p>
            <div class="framebg"><D.TopBar title={trip.title} {members} tabs={navTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: nav === id, pick: () => (nav = id) }))} onTheme={toggleTheme} /></div>
        </section>
        <section class="card">
            <h3>日期列 DateStrip</h3>
            <p>切換總覽和每一天</p>
            <div class="panel"><D.DateStrip {days} {overviewOn} {dayOn} onOverview={() => (overviewOn = true)} onDay={(i) => ((overviewOn = false), (dayOn = i))} /></div>
        </section>
        <!-- 行程卡只有一個共用元件（TripCard），行程表、景點池、子行程、備案、放的位置都是它的變種 -->
        <section class="card">
            <h3>行程卡 TripCard（電腦）</h3>
            <p>行程表、景點池、行程資訊的子行程和備案都用這一張卡片，只換資料（TimelineRow）；滑過出現編輯和刪除，可以拖的再往上浮</p>
            <div class="grid two">
                <div>
                    <h4>行程表（有時間）：放在 TimelineBlock 裡（上面是交通）</h4>
                    <div class="panel pad">
                        {#each built(0).blocks.slice(2, 5) as b, i (i)}<TimelineBlock block={b} travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} />{/each}
                    </div>
                </div>
                <div>
                    <h4>景點池（沒有時間）</h4>
                    <div class="panel pad stack">
                        {#each cards.slice(0, 3) as p (p.name)}<TripCard key={"c" + p.name} what="景點" shell row={p} />{/each}
                    </div>
                </div>
                <div>
                    <h4>子行程（沒有時間的也留著時間欄；預定的時間是藍色；下面多的幾行）</h4>
                    <div class="panel pad stack">
                        {#each detailRows(sel).subs.slice(0, 3) as r (r.id)}<TripCard key={"s" + r.id} what="子行程" shell row={r} />{/each}
                    </div>
                </div>
                <div>
                    <h4>備案（沒有時間）</h4>
                    <div class="panel pad stack">
                        {#each detailRows(sel).backups as r (r.id)}<TripCard key={"b" + r.id} what="備案" shell row={r} />{/each}
                    </div>
                </div>
                <div>
                    <h4>放的位置（placeholder）：加入（拖進別的列表）、排序（同一個列表裡）</h4>
                    <div class="panel pad stack">
                        <div class="slotdemo"><TripCard key="slot-add" placeholder slotMode="add" /></div>
                        <div class="slotdemo"><TripCard key="slot-add2" placeholder slotMode="add" slotLabel={"會砍掉 上野公園、阿美橫町"} /></div>
                        <div class="slotdemo tall"><TripCard key="slot-sort" placeholder slotMode="sort" /></div>
                    </div>
                </div>
                <div>
                    <h4>行程表的放的位置（TimelineBlock 的 slot 變種）、交通先藏起時間（pending）與計算中</h4>
                    <p>拖進行程表時，放的位置是列表裡的一項：上面一段虛線（新的交通），下一張的交通先藏起時間；串接地圖服務尚未回傳時顯示交通計算中與時間等待狀態</p>
                    <div class="panel pad">
                        <TimelineBlock block={built(0).blocks[2]} travelOpen={false} />
                        <TimelineBlock slot={{ height: 56, mode: "add", label: "", topLine: true, bottomLine: false }} />
                        <TimelineBlock block={built(0).blocks[3]} pending travelOpen={false} />
                        <TimelineBlock
                            block={{
                                ...built(0).blocks[2],
                                travel: { text: "", icon: "", legs: [], pinned: false, kept: "", loading: true },
                                rows: built(0).blocks[2].rows.map((r) => ({ ...r, timeLoading: true })),
                            }}
                            travelOpen={false}
                        />
                        <TimelineBlock
                            block={{
                                ...built(0).blocks[2],
                                travel: { text: "", icon: "", legs: [], pinned: false, kept: "", loading: true },
                                rows: built(0).blocks[2].rows.map((r) => ({ ...r, time: "", end: "", timeLoading: true })),
                            }}
                            travelOpen={false}
                        />
                    </div>
                </div>
                <div>
                    <h4>動畫的變種（ui/motion.ts，改動畫只改這個檔案）</h4>
                    <p>reflow 排序滑動；shrinkToPool 拖起時變成景點池變種；land 先移過去再沉下去；growIn 放進行程表；returnHome 沒有地方放時回原位；deleteWithMerge 刪除行程時前後交通融合；slideIn / slideOut 手機換頁和換日期左右移動</p>
                </div>
                <div>
                    <h4>動畫：排序 reflow（ui/motion.ts）</h4>
                    <p>列表的順序改變時，每一張卡片從原本的位置滑到新的位置（景點池拖移時用這個）</p>
                    <Button size="sm" label="打亂順序" onclick={() => (demo = [...demo].sort(() => Math.random() - 0.5))} />
                    <div class="panel pad stack top">
                        {#each demo as p (p.name)}<div animate:reflow><TripCard key={"m" + p.name} what="景點" shell row={p} /></div>{/each}
                    </div>
                </div>
            </div>
        </section>
        <section class="card">
            <h3>行程詳情 ItemDetail（電腦）</h3>
            <p>點行程後的詳細資訊</p>
            <div class="panel pad detail"><ItemDetail {sel} /></div>
        </section>
    </div>

    <h2>手機</h2>
    <div class="phones">
        <section class="card">
            <h3>頂欄 TopBar、日期列 DateStrip</h3>
            <p>頁面最上面的一列、切換總覽和每一天</p>
            <div class="phone frame short">
                <M.TopBar title={trip.title} {members} />
                <M.DateStrip {days} {overviewOn} {dayOn} onOverview={() => (overviewOn = true)} onDay={(i) => ((overviewOn = false), (dayOn = i))} />
            </div>
        </section>
        <section class="card">
            <h3>行程卡 TripCard：行程表（手機）</h3>
            <p>放在 TimelineBlock 裡（上面是交通）；往左滑出現編輯和刪除，長按拖移</p>
            <div class="phone frame">
                <div class="scrollpad">{#each built(0).blocks as b, i (i)}<TimelineBlock block={b} phone travelOpen={travelAll} onTravel={() => (travelAll = !travelAll)} />{/each}</div>
            </div>
        </section>
        <section class="card">
            <h3>往左滑 SwipeRow（手機）</h3>
            <p>往左滑出現編輯和刪除、滑到底刪除、往右滑有橡皮筋；行程卡（行程表的每一組、景點池）都用這一個（滑鼠也可以拖）</p>
            <div class="phone frame">
                <div class="scrollpad"><div class="stack">{#each cards.slice(0, 3) as p (p.name)}<TripCard key={"p" + p.name} phone what="景點" shell row={p} />{/each}</div></div>
            </div>
        </section>
        <section class="card">
            <h3>分頁列 TabBar、底部面板 BottomSheet</h3>
            <p>換頁、從下面滑上來的面板</p>
            <div class="phone frame">
                <div class="scrollpad">
                    <Button label="打開底部面板" onclick={() => (sheet = true)} />
                    <div class="stack top">{#each cards.slice(0, 2) as p (p.name)}<TripCard key={"q" + p.name} phone what="景點" shell row={p} />{/each}</div>
                </div>
                <div class="tabwrap"><M.TabBar items={phoneTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => (tab = id), shift: id === "pool" }))} /></div>
                {#if sheet}
                    <M.BottomSheet label="行程資訊" onclose={() => (sheet = false)}>
                        <ItemDetail {sel} phone closable={false} />
                    </M.BottomSheet>
                {/if}
            </div>
        </section>
    </div>
</div>

<style>
    .page {
        box-sizing: border-box;
        max-width: 1360px;
        margin: 0 auto;
        padding: 32px 16px 64px;
        color: var(--ink);
        font-size: 15px;
        line-height: 1.5;
    }
    .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
    }
    h1 {
        margin: 0 0 6px;
        font-size: 28px;
        font-weight: var(--bold);
    }
    p {
        margin: 0;
        color: var(--ink2);
        font-size: 14px;
    }
    h2 {
        margin: 36px 0 14px;
        font-size: 20px;
        font-weight: var(--bold);
    }
    code {
        margin-left: 8px;
        font-size: 13px;
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
        gap: 14px;
    }
    .grid.two {
        grid-template-columns: repeat(auto-fill, minmax(min(480px, 100%), 1fr));
    }
    .card {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
        padding: 18px;
        border-radius: 14px;
        background: var(--card);
    }
    .card.wide {
        grid-column: 1 / -1;
    }
    h3 {
        margin: 0;
        font-size: 16px;
        font-weight: var(--bold);
    }
    /* 一個元件的各種變種：小標題 + 示範 */
    h4 {
        margin: 0 0 8px;
        font-size: 14px;
        font-weight: var(--bold);
    }
    .grid.two > div {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
    }
    .grid.two > div > h4 {
        margin: 0;
    }
    /* 放的位置的示範：高度由拖移決定，這裡固定一個高度 */
    .slotdemo {
        display: grid;
        height: 56px;
    }
    .slotdemo:nth-child(2) {
        height: 84px;
    }
    .slotdemo.tall {
        height: 76px;
    }
    .demo {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
    }
    /* 每個變種一行：左邊是元件，右邊寫用在哪裡 */
    .vars {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .var {
        display: grid;
        grid-template-columns: 96px minmax(0, 1fr);
        align-items: center;
        gap: 12px;
        font-size: 14px;
        color: var(--ink2);
    }
    .demo.narrow {
        max-width: 240px;
    }
    .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .stack.top {
        margin-top: 12px;
    }
    .map {
        border-radius: 12px;
        overflow: hidden;
    }
    .rows {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr));
        gap: 14px 18px;
    }
    .variant {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .label {
        font-size: 13px;
        color: var(--ink2);
    }
    .rowbox {
        border-radius: 12px;
        overflow: hidden;
        box-shadow: var(--card-shadow);
    }
    /* 元件原本放的位置的底色：電腦的區塊 */
    .framebg {
        padding: 10px;
        border-radius: 14px;
        background: var(--bg);
    }
    .panel {
        border-radius: 14px;
        background: var(--panel);
        overflow: hidden;
    }
    .panel.pad {
        padding: 16px;
    }
    .detail {
        max-width: 480px;
    }
    /* 手機的元件放在手機寬度的框裡 */
    .phones {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr));
        gap: 14px;
    }
    .frame {
        position: relative;
        width: 100%;
        max-width: 402px;
        height: 620px;
        margin: 0 auto;
        overflow: hidden;
        border-radius: 28px;
        background: var(--bg);
        box-shadow: 0 0 0 1px var(--sep);
        display: flex;
        flex-direction: column;
    }
    .frame.short {
        height: auto;
        padding-bottom: 8px;
    }
    .scrollpad {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 16px 16px 100px;
    }
    .tabwrap {
        position: absolute;
        left: 16px;
        right: 16px;
        bottom: 12px;
    }
</style>
