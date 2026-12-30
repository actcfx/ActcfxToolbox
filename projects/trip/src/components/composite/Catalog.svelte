<script lang="ts">
    import { onMount } from "svelte";
    import {
        AddMenuButton, Button, ChoiceChip, DateStrip, DayHeading, DelayDialog, DeleteDialog, IconButton, ItemDetail, ItemEditor, MapView, Segmented, TimelineBlock,
        TimelineRow, TopBar, TravelDetail, TravelEditor, TripCard,
    } from "../../design/ui";
    import { BottomSheet, DragDock } from "../../design/ui/phone";
    import Spec from "@toolbox/shared/Spec.svelte";
    import CatalogPanels from "./CatalogPanels.svelte";
    import DetailTools from "./DetailTools.svelte";
    import FloatingActions from "./FloatingActions.svelte";
    import ItemField, { type FieldName } from "./ItemField.svelte";
    import PartFields from "./PartFields.svelte";
    import { ItemForm } from "../../design/itemForm.svelte";
    import { ic, type IconName } from "@toolbox/shared/icons";
    import { days, details, members, placeInfo, pool, trip } from "../../design/sample";
    import { answerDelete, askDelete, deleteRequest } from "../../design/confirmDelete.svelte";
    import type { Day } from "../../design/types";
    import { toggleTheme } from "@toolbox/shared/theme";
    import { buildDay, detailOf, detailRows, pinsOf, poolRow, poolRows, statsOf, type Row } from "../../design/timeline";
    import { popSlide, reflow, slideIn, slideOut } from "../../design/ui/motion";
    import { deleteWithMerge } from "../../design/ui/motion";
    import { reorder, type Slot } from "../../design/ui/reorder";
    import { backupToDraft, detailToDraftParts, emptyDraft, hotelToDraft, itemToDraft, subToDraft, type ItemEditorResult } from "../../design/itemPatch";
    import { buildTravelDetail, travelToDraft, type TravelEditorResult } from "../../design/travelPatch";
    let nav = $state("trip");
    let dayOn = $state(0);
    let overviewOn = $state(false);
    let headMode = $state<"list" | "map">("list");
    let demoDir = $state(1);
    let slideFrom = $state(0);
    let late = $state<Record<string, boolean>>({});
    let travelLoadingDemo = $state(true);
    let travelKeptDemo = $state(true);
    let sheet = $state(false);
    let popDemo = $state(true);
    let toolsEditDemo = $state(false);
    let toolsGlassDemo = $state(true);
    const toolsSampleForm = new ItemForm(itemToDraft(days[0].items[2], 0, "14:23", details["sensoji"]));
    let delayShown = $state(true);
    let actionNote = $state("");

    // 欄位的示範：電腦和手機各有一份資料，輸入的內容只留在這裡
    type FieldDemoKind = "item" | "transit" | "hotel";
    let fieldDemo = $state<FieldDemoKind>("item");
    const fieldForm = (kind: FieldDemoKind) =>
        new ItemForm(
            kind === "item"
                ? itemToDraft(days[0].items[2], 0, "14:23", details["sensoji"])
                : kind === "transit"
                  ? itemToDraft(days[0].items[0], 0, "12:00", placeInfo["成田機場第 2 航廈"])
                  : hotelToDraft("hotel-am", 1, days[1].start!.name, days[1].start!.time, false, placeInfo["淺草站前飯店"]),
        );
    const fieldForms: Record<FieldDemoKind, [ItemForm, ItemForm]> = { item: [fieldForm("item"), fieldForm("item")], transit: [fieldForm("transit"), fieldForm("transit")], hotel: [fieldForm("hotel"), fieldForm("hotel")] };
    const demoFields: Record<FieldDemoKind, [FieldName, string][]> = {
        item: [["category", "分類"], ["priority", "優先度"], ["name", "行程"], ["day", "日期"], ["start", "開始時間"], ["end", "結束時間"], ["duration", "停留時間"], ["queue", "等候時間"]],
        transit: [["transitMode", "運具"], ["transitNo", "班次"], ["transitFrom", "出發"], ["transitTo", "抵達"], ["arriveDate", "抵達日期"], ["arriveTime", "抵達時間"]],
        hotel: [["name", "飯店名稱"], ["hotelStart", "出發時間"]],
    };

    // 子行程和備案的示範：刪掉後可以重設
    const partForm = () => {
        const { subs } = detailToDraftParts(details["skytree"]);
        const { backups } = detailToDraftParts(details["sensoji"]);
        return new ItemForm({ ...itemToDraft(days[0].items[2], 0, "14:23", details["sensoji"]), subs: subs.slice(0, 1), backups: backups.slice(0, 1) });
    };
    let partForms = $state.raw([partForm(), partForm()]);
    let partOpen = $state([true, true]);
    function dropPartDemo(form: ItemForm, part: "subs" | "backups", id: number, what: string) {
        const name = form.askName(part, id);
        if (name === undefined) form.remove(part, id);
        else void askDelete(name, () => form.remove(part, id), what);
    }
    type EditorDemoKind = "edit" | "create" | "sub" | "backup" | "transit" | "hotel";
    let editorDemo = $state<EditorDemoKind>("edit");
    let editorSavedNote = $state("");
    const demoEditorDraft = $derived.by(() =>
        editorDemo === "edit"
            ? itemToDraft(days[0].items[2], 0, "14:23", details["sensoji"])
            : editorDemo === "create"
              ? emptyDraft(0, "18:38")
              : editorDemo === "sub"
                ? subToDraft(detailToDraftParts(details["skytree"]).subs[0])
                : editorDemo === "backup"
                  ? backupToDraft(detailToDraftParts(details["sensoji"]).backups[0])
                  : editorDemo === "transit"
                    ? itemToDraft(days[0].items[0], 0, "12:00", placeInfo["成田機場第 2 航廈"])
                    : hotelToDraft("hotel-am", 1, days[1].start!.name, days[1].start!.time, false, placeInfo["淺草站前飯店"]),
    );
    function onDemoEditorSave(res: ItemEditorResult) {
        editorSavedNote = `已套用：${res.name}${res.start ? `・${res.start}` : "・自動計算"}${res.booked ? "（預約）" : ""}`;
    }
    type TravelDemoKind = "auto" | "pinned" | "hotel";
    let travelDemo = $state<TravelDemoKind>("auto");
    let travelSavedNote = $state("");
    let deletedNote = $state("");
    let deletePhone = $state(false);
    function askDeleteDemo(phone: boolean) {
        deletePhone = phone;
        deletedNote = "";
        void askDelete("淺草寺", () => (deletedNote = "已刪除"));
    }
    const demoTravelDraft = $derived(
        travelDemo === "auto"
            ? travelToDraft("淺草寺", "東京晴空塔", days[0].items[3].travel, false, "大眾運輸 15 分", days[0].items[3].travelMeta)
            : travelDemo === "pinned"
              ? travelToDraft("成田機場第 2 航廈", "淺草站前飯店", { mode: "大眾運輸", minutes: 70 }, true, "大眾運輸 1 小時", {
                    steps: [
                        {
                            mode: "電車",
                            line: "成田 Sky Access 線",
                            trainType: "Access 特急",
                            trainNo: "1304K",
                            from: "成田機場第 2 航廈",
                            to: "押上",
                            depart: "13:05",
                            arrive: "13:55",
                            minutes: 50,
                            nextTrains: [
                                {
                                    depart: "13:20",
                                    arrive: "14:10",
                                    trainType: "Access 特急",
                                    trainNo: "1306K",
                                },
                            ],
                        },
                        {
                            mode: "地鐵",
                            line: "都營淺草線",
                            trainType: "普通",
                            from: "押上",
                            to: "淺草",
                            depart: "13:55",
                            arrive: "14:05",
                            minutes: 10,
                            link: { kind: "direct", station: "押上站" },
                        },
                        {
                            mode: "計程車",
                            from: "淺草站",
                            to: "淺草站前飯店",
                            minutes: 5,
                            link: { kind: "transfer", station: "淺草站", minutes: 5 },
                        },
                    ],
                })
              : travelToDraft("東京晴空塔", "淺草站前飯店", { mode: "步行", minutes: 15 }, false, "步行 15 分"),
    );
    const demoTravelDetail = $derived(buildTravelDetail(demoTravelDraft));
    function onDemoTravelSave(res: TravelEditorResult) {
        travelSavedNote = `已套用：${res.mode} ${res.minutes} 分${res.steps.length ? `（${res.steps.length} 段路線）` : ""}`;
    }

    // 手機 DragDock 側邊捷徑示範
    type DockMode = "off" | "right-collapsed" | "right-expanded" | "right-hover" | "right-drop" | "left-pool";
    let dockMode = $state<DockMode>("right-expanded");

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });
    const noop = () => () => {};
    const built = (di: number, d: Day = days[di], isLast = di === days.length - 1) => buildDay(d, noop, dayState, isLast);

    function pickDateDemo(ov: boolean, di: number) {
        const nextOrder = ov ? -1 : di;
        const prevOrder = overviewOn ? -1 : dayOn;
        demoDir = nextOrder === prevOrder ? 0 : nextOrder > prevOrder ? 1 : -1;
        slideFrom = demoDir * 40;
        overviewOn = ov;
        if (!ov) dayOn = di;
    }

    // 刪除融合示範（使用真資料複製，點刪除時觸發真實的 deleteWithMerge(99, id, ...)）
    let mergeDay = $state<Day>(days[1]);
    const mergeBuilt = $derived(buildDay(mergeDay, noop, dayState, false));
    function removeMergeDemo(id: string) {
        deleteWithMerge(99, id, () => {
            const idx = mergeDay.items.findIndex((x) => x.id === id);
            if (idx < 0) return;
            const next = mergeDay.items
                .filter((x) => x.id !== id)
                .map((x, j) => (j === idx ? { ...x, travel: { mode: "大眾運輸", minutes: 18 }, legs: undefined, warn: undefined } : x));
            mergeDay = { ...mergeDay, items: next };
        });
    }

    // 行程列的每一種變化（包括計算中與骨架狀態）
    const rowVariants = $derived.by(() => {
        const all = days.flatMap((_, di) => built(di).rows);
        const find = (f: (r: Row) => boolean) => all.find(f);
        const sensoji = find((r) => r.id === "sensoji" && r.kind === "plain")!;
        const list: [string, Row | undefined][] = [
            ["有小字", sensoji],
            ["只有開始時間", { ...sensoji, end: "", meta: [], tags: [], name: "離開 晴空塔", time: "19:30" }],
            ["有結束時間", find((r) => r.id === "in1")],
            ["預約", { ...find((r) => r.id === "lunch" && r.kind === "plain")!, missed: false, tight: false, missBy: undefined, warn: undefined, onWarn: undefined }],
            ["附屬行程（前）", find((r) => r.name.startsWith("等候 "))],
            ["附屬行程（後）", find((r) => r.name.startsWith("入關"))],
            ["彈性時間", find((r) => !!r.gap)],
            ["飯店", find((r) => r.id === "hotel-pm")],
            ["班機", find((r) => r.id === "nrt" && r.kind === "anchor")],
            ["會晚到", find((r) => r.id === "ueno")],
            ["來不及", find((r) => !!r.missed)],
            ["計算中（有舊時間）", { ...sensoji, timeLoading: true }],
            ["計算中（骨架）", { ...sensoji, time: "", end: "", timeLoading: true }],
        ];
        return list.filter((x): x is [string, Row] => !!x[1]);
    });
    const delayedRow = $derived(buildDay(days[1], noop, { late: { "D2:ueno": true }, toggleLate: () => {} }).rows.find((r) => r.id === "ueno"));

    const cards = poolRows(pool);
    // 動畫 reflow 的示範：打亂順序時每一張卡片滑到新的位置
    let demo = $state(poolRows(pool).slice(0, 4));
    const sel = $derived(detailOf(days[0], built(0).extra, "sensoji")!);
    let detailForm = $state.raw<ItemForm | null>(null);
    // 從景點池拖進子行程、備案：放下後只改這裡的示範資料
    const partPool = pool.slice(0, 4);
    let parts = $state<{ sub: typeof pool; backup: typeof pool }>({ sub: [pool[5]], backup: [] });
    let partHide = $state("");
    let partSlot = $state.raw<Slot>(null);
    let partStage = $state<HTMLElement>();
    const partSel = $derived.by(() => {
        const row = ([name, cat, , stay]: (typeof pool)[number], at: number) => ({ at, time: "", name, stay, note: "", tags: poolRow(name, [name, cat, "", 0, 0]).tags ?? [], booked: false, meet: "", via: "" });
        return { ...sel, info: [], notes: [], subs: parts.sub.map(row), backups: parts.backup.map(row) };
    });
    const partView = $derived.by(() => {
        const used = [...parts.sub, ...parts.backup].map(([name]) => name);
        const list: { key: string; row?: Row; slot?: NonNullable<Slot> }[] = poolRows(partPool).filter((r) => !used.includes(r.id) && r.id !== partHide).map((r) => ({ key: r.id, row: r }));
        if (partSlot) list.splice(partSlot.index, 0, { key: "slot", slot: partSlot });
        return list;
    });
    const partMove = {
        target: (x: number, y: number) => {
            const list = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-part]");
            return list && partStage?.contains(list) ? list : null;
        },
        lift: (id: string) => (partHide = id),
        drop: (id: string, _to: number, list: HTMLElement) => {
            const kind = list.dataset.part as "sub" | "backup";
            parts[kind].push(partPool.find(([name]) => name === id)!);
            return `part-${kind}-${parts[kind].length - 1}`;
        },
        end: () => (partHide = ""),
    };
    const route = { left: 90, top: 40, w: 220, h: 90 };
    const pins = pinsOf(days[0], [[90, 110], [150, 36], [250, 50], [300, 110]], "sensoji", 34, 26, route);

    // 行程表區塊狀態示範（計算中、手動交通警示）
    const loadingDemoBlock = $derived.by(() => {
        const base = built(0).blocks[2];
        return {
            ...base,
            travel: travelLoadingDemo ? { text: "", icon: "", legs: [], pinned: false, kept: "", loading: true } : base.travel,
            rows: base.rows.map((r) => ({ ...r, timeLoading: travelLoadingDemo })),
        };
    });
    const keptDemoBlock = $derived.by(() => {
        const base = built(0).blocks[3];
        return {
            ...base,
            travel: base.travel
                ? {
                      ...base.travel,
                      pinned: true,
                      kept: travelKeptDemo ? "demo-kept" : "",
                  }
                : null,
        };
    });

    const navTabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["stays", "住宿", "bed", "bed"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];

    onMount(() => {
        if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    });
</script>

<div class="catalog">
    <h2 class="catalog-h2" id="timeline">行程列與地圖</h2>
    <p class="intro">固定時間用藍色粗體。晚到仍在保留時間內顯示「勉強」，超過時顯示「來不及」。兩者都只放在開始時間旁。</p>
    <div class="stack">
        <section class="card" data-comp="MapView">
            <h3 class="catalog-h3">地圖 MapView</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/MapView.svelte</code></p>
            <p class="catalog-p">選中的點放大（<code class="catalog-code">--ease-smooth-out</code>）；拖移中的點使用主題黃色並壓淡其他點位</p>
            <Spec name="MapView" wide>
                <div class="map"><MapView height="148px" {pins} {route} /></div>
            </Spec>
            <Spec name="MapView" variant="pins（拖移中）" wide>
                <div class="map"><MapView height="148px" pins={pinsOf(days[0], [[90, 110], [150, 36], [250, 50], [300, 110]], "sensoji", 34, 26, route, true)} {route} /></div>
            </Spec>
        </section>

        <section class="card wide" data-comp="TimelineRow">
            <h3 class="catalog-h3">行程列 TimelineRow ＋ 時間等待動畫（<code class="catalog-code">time-pulse</code>）</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/TimelineRow.svelte</code></p>
            <p class="catalog-p">卡片裡共用的列表模板；交通等待地圖回傳時時間欄會閃爍或顯示骨架方塊</p>
            <div class="rows">
                {#each rowVariants as [name, r], i (name)}
                    <Spec name="TimelineRow" variant={i ? name : ""} note={i ? "" : name} wide><div class="rowbox"><TimelineRow row={r} /></div></Spec>
                {/each}
                <Spec name="TimelineRow" variant="plain" note="不能點的列，例如行程資訊的子行程" wide><TimelineRow row={detailRows(sel).subs[0] ?? detailRows(sel).backups[0]} plain /></Spec>
                {#if delayedRow}
                    <Spec name="TimelineRow" variant="延後後" wide><div class="rowbox"><TimelineRow row={delayedRow} /></div></Spec>
                {/if}
            </div>
        </section>
    </div>

    <h2 class="catalog-h2" id="navigation">頂欄與日期切換</h2>
    <div class="stack">
        <section class="card" data-comp="TopBar">
            <h3 class="catalog-h3">頂欄 TopBar ＋ 主題擴散動畫（<code class="catalog-code">revealCircle</code>）</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/TopBar.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">NavBar</code>、<code class="catalog-code">Avatar</code>、<code class="catalog-code">IconButton</code> 與 <code class="catalog-code">Button</code> 組成，按主題按鈕觸發 <code class="catalog-code">revealCircle</code> 圓形擴散</p>
            <div class="stack">
                <Spec name="TopBar" note="revealCircle" wide>
                    <h4 class="catalog-h4">電腦版（預設）</h4>
                    <div class="framebg"><TopBar title={trip.title} {members} tabs={navTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: nav === id, pick: () => (nav = id) }))} onTheme={toggleTheme} /></div>
                </Spec>
                <Spec name="TopBar" variant="phone" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code>）</h4>
                    <div class="phone frame short"><TopBar phone title={trip.title} /></div>
                </Spec>
            </div>
        </section>

        <section class="card" data-comp="DateStrip">
            <h3 class="catalog-h3">日期列 DateStrip ＋ 換頁滑動（<code class="catalog-code">slideIn</code> / <code class="catalog-code">slideOut</code> / <code class="catalog-code">page-in</code>）</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/DateStrip.svelte</code></p>
            <p class="catalog-p">電腦版在溢出時顯示左右箭頭按鈕；<code class="catalog-code">phone</code> 變體加寬兩側留白以利手指滑動。點下方日期可直接預覽切換方向</p>
            <div class="grid two">
                <Spec name="DateStrip" note="page-in" wide>
                    <h4 class="catalog-h4">電腦版 ＋ <code class="catalog-code">page-in</code> 切換效果</h4>
                    <div class="panel">
                        <DateStrip {days} {overviewOn} {dayOn} onOverview={() => pickDateDemo(true, dayOn)} onDay={(i) => pickDateDemo(false, i)} />
                        <div class="slide-stage compact">
                            {#key overviewOn ? "ov" : dayOn}
                                <div class="slide-pane page-in" style:--page-from="{slideFrom}px">
                                    <strong>{overviewOn ? "總覽（所有天數）" : `${days[dayOn].n} ${days[dayOn].label}`}</strong>
                                    <span>電腦換頁：從位移 {slideFrom}px 滑入（<code class="catalog-code">--ease-smooth-out</code>）</span>
                                </div>
                            {/key}
                        </div>
                    </div>
                </Spec>
                <Spec name="DateStrip" variant="phone" note="slideIn / slideOut" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code>） ＋ 水平滑頁（<code class="catalog-code">slideIn</code> / <code class="catalog-code">slideOut</code>）</h4>
                    <div class="phone frame short" style="padding-top: var(--space-2)">
                        <DateStrip phone {days} {overviewOn} {dayOn} onOverview={() => pickDateDemo(true, dayOn)} onDay={(i) => pickDateDemo(false, i)} />
                        <div class="slide-stage">
                            {#key overviewOn ? "m-ov" : "m-" + dayOn}
                                <div class="slide-pane" in:slideIn={demoDir} out:slideOut={() => ({ dir: demoDir })}>
                                    <strong>{overviewOn ? "總覽" : `${days[dayOn].n} ${days[dayOn].label}`}</strong>
                                    <span>往後從右進（dir = 1）、往前從左進（dir = -1），短距離 36px 水平滑動搭配淡入淡出</span>
                                </div>
                            {/key}
                        </div>
                    </div>
                </Spec>
            </div>
        </section>

        <section class="card" data-comp="DayHeading">
            <h3 class="catalog-h3">日期標題 DayHeading</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/DayHeading.svelte</code></p>
            <p class="catalog-p">左邊是標題和摘要（<code class="catalog-code">MetaLine</code>），右邊放這一頁的操作。總覽不傳 <code class="catalog-code">n</code></p>
            <div class="grid two">
                <Spec name="DayHeading" wide>
                    <h4 class="catalog-h4">電腦版：單日</h4>
                    <div class="panel">
                        <DayHeading n={days[0].n} label={days[0].label} items={statsOf(days[0], {})}>
                            <AddMenuButton onAddItem={() => {}} onAddTransit={() => {}} onAddStay={() => {}} />
                        </DayHeading>
                    </div>
                </Spec>
                <Spec name="DayHeading" note="沒有 n" wide>
                    <h4 class="catalog-h4">電腦版：總覽</h4>
                    <div class="panel">
                        <DayHeading label="總覽" items={[{ icon: ic.cal, text: trip.range, label: "日期" }, { icon: ic.list, text: String(days.reduce((sum, d) => sum + d.items.length, 0)), label: "行程數" }]}>
                            <Segmented width="160px" options={[{ label: "行程", on: headMode === "list", pick: () => (headMode = "list") }, { label: "地圖", on: headMode === "map", pick: () => (headMode = "map") }]} />
                        </DayHeading>
                    </div>
                </Spec>
                <Spec name="DayHeading" variant="phone" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code>）</h4>
                    <div class="phone frame short headphone">
                        <DayHeading phone n={days[0].n} label={days[0].label} items={statsOf(days[0], {})}>
                            <AddMenuButton phone onAddItem={() => {}} onAddTransit={() => {}} onAddStay={() => {}} />
                        </DayHeading>
                    </div>
                </Spec>
            </div>
        </section>
    </div>

    <h2 class="catalog-h2" id="cards">行程卡與拖移動畫</h2>
    <div class="stack">
        <!-- 保留「行程卡 TripCard」標題以維持 catalog-shot 檢查 -->
        <section class="card" data-comp="TripCard">
            <h3 class="catalog-h3">行程卡 TripCard</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/TripCard.svelte</code></p>
            <p class="catalog-p">景點池、行程表、子行程、備案與放的位置都共用這一張卡片，切換 <code class="catalog-code">phone</code> 變體會啟用 <code class="catalog-code">SwipeRow</code> 左滑手勢</p>
            <div class="grid two">
                <div class="stack">
                    <Spec name="TripCard" variant="shell" note="景點池" wide>
                        <h4 class="catalog-h4">景點池：電腦版</h4>
                        <div class="panel pad stack">
                            {#each cards.slice(0, 2) as p (p.name)}<TripCard key={"dc" + p.name} what="景點" shell row={p} oncopy={noop} />{/each}
                        </div>
                    </Spec>
                    <Spec name="TripCard" variant="shell phone" note="SwipeRow" wide>
                        <h4 class="catalog-h4">景點池：手機變體（左滑操作）</h4>
                        <div class="phone frame short padpanel stack">
                            {#each cards.slice(2, 4) as p (p.name)}<TripCard key={"mc" + p.name} phone what="景點" shell row={p} oncopy={noop} />{/each}
                        </div>
                    </Spec>
                </div>
                <Spec name="TripCard" variant="shell" note="子行程、備案" wide>
                    <h4 class="catalog-h4">子行程與備案</h4>
                    <div class="panel pad stack">
                        {#each detailRows(sel).subs.slice(0, 2) as r (r.id)}<TripCard key={"s" + r.id} what="子行程" shell row={r} />{/each}
                        {#each detailRows(sel).backups as r (r.id)}<TripCard key={"b" + r.id} what="備案" shell row={r} />{/each}
                    </div>
                </Spec>
                <Spec name="TripCard" variant="placeholder" wide>
                    <h4 class="catalog-h4">放的位置（<code class="catalog-code">placeholder</code>）：加入、帶提示、排序</h4>
                    <div class="panel pad stack">
                        <div class="slotdemo"><TripCard key="slot-add" placeholder slotMode="add" /></div>
                        <div class="slotdemo"><TripCard key="slot-add2" placeholder slotMode="add" slotLabel={"午餐訂位 晚 30 分"} /></div>
                        <div class="slotdemo tall"><TripCard key="slot-sort" placeholder slotMode="sort" /></div>
                    </div>
                </Spec>
                <Spec name="TripCard" variant="shell" note="reflow" wide>
                    <h4 class="catalog-h4">動畫：<code class="catalog-code">reflow</code> 排序滑動 ＋ 拖移動畫說明</h4>
                    <p class="catalog-p">列表順序改變時使用 <code class="catalog-code">animate:reflow</code>；所有拖移轉場集中在 <code class="catalog-code">ui/motion.ts</code>：</p>
                    <ul class="notes">
                        <li><code class="catalog-code">shrinkToPool</code>：拖起行程卡時，時間欄與附屬行程同步收合為景點池變種大小</li>
                        <li><code class="catalog-code">growIn</code>：從景點池放進行程表時，名稱對齊並向左伸出時間與交通</li>
                        <li><code class="catalog-code">land</code>：放回景點池或清單時，沿單一曲線（和列表排序相同）直接滑入新位置（不再二段下沉）</li>
                        <li><code class="catalog-code">returnHome</code>：沒有落點時回彈原位</li>
                        <li><code class="catalog-code">landAfterJump</code>：手機直接放在側邊捷徑上時，先跳到那一天或景點池，新頁滑好後再落進最後一張卡片（需要時先捲過去）</li>
                    </ul>
                    <div class="demo"><Button size="sm" label="打亂順序" onclick={() => (demo = [...demo].sort(() => Math.random() - 0.5))} /></div>
                    <div class="panel pad stack">
                        {#each demo as p (p.name)}<div animate:reflow><TripCard key={"m" + p.name} what="景點" shell row={p} /></div>{/each}
                    </div>
                </Spec>
            </div>
        </section>

        <section class="card" data-comp="TimelineBlock">
            <h3 class="catalog-h3">行程表區塊 TimelineBlock</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/TimelineBlock.svelte</code></p>
            <p class="catalog-p">上方交通列搭配底下同地點的群組卡片；支援電腦／手機變體、插槽、等待時間隱藏、計算中與刪除交通融合</p>
            <div class="grid two">
                <div class="stack">
                    <Spec name="TimelineBlock" wide>
                        <h4 class="catalog-h4">電腦版（點交通列開啟交通詳情）</h4>
                        <div class="panel pad">
                            {#each built(0).blocks.slice(1, 3) as b, i (i)}<TimelineBlock block={b} onTravel={noop} />{/each}
                        </div>
                    </Spec>
                    <Spec name="TimelineBlock" variant="phone" wide>
                        <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code>）</h4>
                        <div class="phone frame short padpanel">
                            {#each built(0).blocks.slice(1, 3) as b, i (i)}<TimelineBlock block={b} phone onTravel={noop} />{/each}
                        </div>
                    </Spec>
                </div>
                <Spec name="TimelineBlock" variant="slot / pending" wide>
                    <h4 class="catalog-h4">變體：插槽（<code class="catalog-code">slot</code>）、<code class="catalog-code">pending</code> 與手動交通提示（<code class="catalog-code">kept-in</code>）</h4>
                    <div class="panel pad">
                        <TimelineBlock slot={{ height: 56, mode: "add", label: "", topLine: true, bottomLine: false }} />
                        <TimelineBlock block={built(0).blocks[3]} pending />
                        <TimelineBlock
                            block={keptDemoBlock}
                            onTravelHint={() => (travelKeptDemo = false)}
                        />
                        {#if !travelKeptDemo}
                            <div class="demo top"><Button size="sm" label="恢復手動交通提示「!」" onclick={() => (travelKeptDemo = true)} /></div>
                        {/if}
                    </div>
                </Spec>
                <Spec name="TimelineBlock" variant="計算中" note="travel-spin / travel-reveal" wide>
                    <h4 class="catalog-h4">交通計算中狀態（<code class="catalog-code">travel-spin</code> / <code class="catalog-code">travel-reveal</code>）</h4>
                    <div class="demo">
                        <Button size="sm" label={travelLoadingDemo ? "模擬計算完成" : "切回計算中"} onclick={() => (travelLoadingDemo = !travelLoadingDemo)} />
                    </div>
                    <div class="panel pad">
                        <TimelineBlock block={loadingDemoBlock} />
                    </div>
                </Spec>
                <Spec name="TimelineBlock" note="deleteWithMerge" wide>
                    <h4 class="catalog-h4">動畫：<code class="catalog-code">deleteWithMerge</code> 刪除行程與前後交通融合</h4>
                    <p class="catalog-p">滑過或點開任一張行程卡片的刪除鈕，被刪卡片收起並將前後兩段交通時間融合成新的交通列</p>
                    <div class="demo">
                        <Button size="sm" label="重置示範行程" onclick={() => (mergeDay = days[1])} />
                    </div>
                    <div class="panel pad timeline" data-day="99">
                        {#each mergeBuilt.blocks as b (b.ids.join(",") || b.place)}
                            <div animate:reflow>
                                <TimelineBlock block={b} ondelete={removeMergeDemo} />
                            </div>
                        {/each}
                    </div>
                </Spec>
            </div>
        </section>
    </div>

    <h2 class="catalog-h2" id="details">行程與交通詳情</h2>
    <div class="stack">
        <!-- 保留「行程詳情 ItemDetail」標題以維持 catalog-shot 檢查 -->
        <section class="card" data-comp="ItemDetail">
            <h3 class="catalog-h3">行程詳情 ItemDetail</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/ItemDetail.svelte</code></p>
            <p class="catalog-p">電腦放在側欄或右側滑出浮窗（<code class="catalog-code">popSlide</code>）；手機放入 <code class="catalog-code">BottomSheet</code> 由底部滑入</p>
            <div class="grid two">
                <Spec name="ItemDetail" note="popSlide" wide>
                    <h4 class="catalog-h4">電腦版（預設） ＋ 右側浮窗進出（<code class="catalog-code">popSlide</code>）</h4>
                    <div class="demo">
                        <Button size="sm" label={popDemo ? "關閉詳情浮窗" : "打開詳情浮窗"} onclick={() => (popDemo = !popDemo)} />
                        <DetailTools form={detailForm} onedit={() => (detailForm = new ItemForm(itemToDraft(days[0].items[2], 0, "14:23", details["sensoji"])))} onsave={() => (detailForm = null)} oncancel={() => (detailForm = null)} />
                    </div>
                    <div class="pop-stage">
                        <div class="panel pad detail"><ItemDetail {sel} /></div>
                        {#if popDemo}
                            <div class="pop-drawer" role="dialog" aria-label="行程資訊浮窗預覽" transition:popSlide>
                                <ItemDetail {sel} form={detailForm} />
                            </div>
                        {/if}
                    </div>
                </Spec>
                <Spec name="ItemDetail" note="dropList" wide>
                    <h4 class="catalog-h4">電腦版：從景點池拖進子行程、備案（<code class="catalog-code">dropList</code> ＋ <code class="catalog-code">shift</code>）</h4>
                    <div class="demo"><Button size="sm" label="重設" onclick={() => (parts = { sub: [pool[5]], backup: [] })} /></div>
                    <div class="part-stage" bind:this={partStage}>
                        <div class="panel pad stack" use:reorder={{ onMove: () => {}, transfer: partMove, slot: (s) => (partSlot = s) }}>
                            {#each partView as p (p.key)}
                                <div animate:reflow>
                                    {#if p.slot}
                                        <div class="partslot" style:height="{p.slot.height}px"><TripCard key="part-demo-slot" placeholder slotMode={p.slot.mode} slotLabel={p.slot.label} /></div>
                                    {:else if p.row}
                                        <TripCard key={"pd" + p.key} what="景點" shell dragId={p.key} actions={false} row={p.row} />
                                    {/if}
                                </div>
                            {/each}
                        </div>
                        <div class="panel pad"><ItemDetail sel={partSel} droppable /></div>
                    </div>
                </Spec>
                <Spec name="ItemDetail" variant="phone" note="放在 BottomSheet 裡" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code>） ＋ <code class="catalog-code">BottomSheet</code>（<code class="catalog-code">sheetIn</code> / <code class="catalog-code">sheetOut</code> / <code class="catalog-code">scrimIn</code> / <code class="catalog-code">scrimOut</code>）</h4>
                    <div class="phone frame">
                        <div class="scrollpad">
                            <div class="demo"><Button label="打開底部面板" onclick={() => (sheet = true)} /></div>
                            <div class="stack top"><ItemDetail {sel} phone form={detailForm} /></div>
                        </div>
                        {#if sheet}
                            <BottomSheet label="行程資訊" onclose={() => (sheet = false)}>
                                <ItemDetail {sel} phone form={detailForm} onclose={() => (sheet = false)} onedit={() => (detailForm = new ItemForm(itemToDraft(days[0].items[2], 0, "14:23", details["sensoji"])))} onsave={() => (detailForm = null)} oncancel={() => (detailForm = null)} />
                            </BottomSheet>
                        {/if}
                    </div>
                </Spec>
            </div>
        </section>

        <section class="card wide" data-comp="DetailTools">
            <h3 class="catalog-h3">詳情工具列 DetailTools</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/DetailTools.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">IconButton</code>（<code class="catalog-code">size="sm"</code>，維持原本 <code class="catalog-code">--radius-s</code> 圓角矩形）與 <code class="catalog-code">GlassSurface</code>（<code class="catalog-code">shadow="bar"</code>、<code class="catalog-code">radius="var(--radius-m)"</code>）組成；放在地圖下方 <code class="catalog-code">ItemDetail</code> 頂端。下方有內容捲過去時才傳入 <code class="catalog-code">glass</code> 顯示毛玻璃底層，地圖上的「導航」在編輯期間維持顯示。<code class="catalog-code">phone</code> 變體浮在底部面板右下角，檢視時是圖示按鈕，編輯時是文字按鈕（<code class="catalog-code">FloatingActions</code>）</p>
            <div class="demo">
                <ChoiceChip label="編輯模式" size="sm" on={toolsEditDemo} onclick={() => (toolsEditDemo = !toolsEditDemo)} />
                <ChoiceChip label="毛玻璃膠囊（glass）" size="sm" on={toolsGlassDemo} onclick={() => (toolsGlassDemo = !toolsGlassDemo)} />
            </div>
            <div class="grid two">
                <Spec name="DetailTools" variant="檢視（glass=false）">
                    <div class="panel pad tools-stage"><DetailTools onedit={() => {}} onclose={() => {}} /></div>
                </Spec>
                <Spec name="DetailTools" variant="編輯（glass=false）">
                    <div class="panel pad tools-stage"><DetailTools form={toolsSampleForm} onsave={() => {}} oncancel={() => {}} /></div>
                </Spec>
                <Spec name="DetailTools" variant="檢視（glass=true）">
                    <div class="panel pad tools-stage glass-bg">
                        <div class="tools-stripes" aria-hidden="true"><span></span><span></span><span></span></div>
                        <DetailTools glass onedit={() => {}} onclose={() => {}} />
                    </div>
                </Spec>
                <Spec name="DetailTools" variant="編輯（glass=true）">
                    <div class="panel pad tools-stage glass-bg">
                        <div class="tools-stripes" aria-hidden="true"><span></span><span></span><span></span></div>
                        <DetailTools form={toolsSampleForm} glass onsave={() => {}} oncancel={() => {}} />
                    </div>
                </Spec>
                <Spec name="DetailTools" variant="phone 檢視" wide>
                    <div class="phone sheetcard"><DetailTools phone onedit={() => {}} onclose={() => {}} /></div>
                </Spec>
                <Spec name="DetailTools" variant="phone 編輯" wide>
                    <div class="phone sheetcard"><DetailTools phone form={toolsSampleForm} onsave={() => {}} oncancel={() => {}} /></div>
                </Spec>
                <Spec name="DetailTools" variant="phone editing saveDisabled" note="沒有修改時不能儲存" wide>
                    <div class="phone sheetcard"><DetailTools phone editing saveDisabled onsave={() => {}} oncancel={() => {}} /></div>
                </Spec>
                <Spec name="DetailTools" variant="互動預覽" wide>
                    <div class="panel pad tools-stage glass-bg">
                        <div class="tools-stripes" aria-hidden="true"><span></span><span></span><span></span></div>
                        <DetailTools
                            form={toolsEditDemo ? toolsSampleForm : null}
                            glass={toolsGlassDemo}
                            onedit={() => (toolsEditDemo = true)}
                            onclose={() => {}}
                            onsave={() => (toolsEditDemo = false)}
                            oncancel={() => (toolsEditDemo = false)}
                        />
                    </div>
                </Spec>
            </div>
        </section>

        <section class="card wide" data-comp="FloatingActions">
            <h3 class="catalog-h3">手機的主要操作 FloatingActions（手機）</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/FloatingActions.svelte</code></p>
            <p class="catalog-p">浮在右下角，捲動時留在原位，拖移卡片時淡出。只有一個按鈕時沒有玻璃底，兩個以上放在同一塊 <code class="catalog-code">GlassSurface</code> 上。</p>
            {#snippet pageDemo(tabbar: boolean, two: boolean)}
                <div class="phone frame fademo">
                    <div class="fascroll"><div class="fapage" class:bare={!tabbar}>
                        <div class="stack">{#each cards.slice(0, 5) as p (p.name)}<TripCard key={`fa${tabbar}${two}${p.name}`} phone what="景點" shell actions={false} row={p} />{/each}</div>
                        <FloatingActions {tabbar}>
                            {#if two}<Button variant="soft" size="lg" label="取消" onclick={() => (actionNote = "取消")} />{/if}
                            <Button variant="floating" size="lg" label={two ? "儲存" : tabbar ? "＋ 新增地點" : "＋ 新旅程"} onclick={() => (actionNote = two ? "儲存" : tabbar ? "新增地點" : "新旅程")} />
                        </FloatingActions>
                    </div></div>
                </div>
            {/snippet}
            <div class="grid two">
                <Spec name="FloatingActions" wide>{@render pageDemo(true, false)}</Spec>
                <Spec name="FloatingActions" variant="兩個按鈕" wide>{@render pageDemo(true, true)}</Spec>
                <Spec name="FloatingActions" variant={"tabbar={false}"} note="沒有分頁列的頁面" wide>{@render pageDemo(false, false)}</Spec>
                <Spec name="FloatingActions" variant="sheet" note="固定在底部面板的右下角" wide>
                    <div class="phone frame fademo">
                        <div class="fasheet">
                            <ItemDetail {sel} phone />
                        </div>
                        <FloatingActions sheet>
                            <IconButton icon={ic.close} label="關閉" size="lg" onclick={() => (actionNote = "關閉")} />
                            <IconButton icon={ic.edit} label="編輯" size="lg" tone="primary" onclick={() => (actionNote = "編輯")} />
                        </FloatingActions>
                    </div>
                </Spec>
            </div>
            {#if actionNote}<p class="catalog-p" role="status">按下「{actionNote}」</p>{/if}
        </section>

        <section class="card wide" data-comp="AddMenuButton">
            <h3 class="catalog-h3">加入行程選單 AddMenuButton</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/AddMenuButton.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">Button</code> 與選單組成，選擇要新增行程、交通班次或飯店。下方空間不夠時往上展開；可以用方向鍵選擇，按 Esc 關閉</p>
            <div class="grid two">
                <Spec name="AddMenuButton"><AddMenuButton onAddItem={() => {}} onAddTransit={() => {}} onAddStay={() => {}} /></Spec>
                <Spec name="AddMenuButton" variant="phone"><div class="phone"><AddMenuButton phone onAddItem={() => {}} onAddTransit={() => {}} onAddStay={() => {}} /></div></Spec>
                <Spec name="AddMenuButton" variant="phone floating"><div class="phone"><AddMenuButton phone floating onAddItem={() => {}} onAddTransit={() => {}} onAddStay={() => {}} /></div></Spec>
            </div>
        </section>

        <section class="card wide" data-comp="ItemEditor">
            <h3 class="catalog-h3">行程編輯表單 ItemEditor</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/ItemEditor.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">TextField</code>、<code class="catalog-code">SelectField</code>、<code class="catalog-code">ChoiceChip</code>、<code class="catalog-code">Button</code>、<code class="catalog-code">IconButton</code>、<code class="catalog-code">Segmented</code> 與 <code class="catalog-code">TripCard</code> 組成；子行程與備案在主頁顯示為卡片，點擊或按新增後切入對應的專屬編輯表單</p>
            <div class="demo">
                {#each [
                    ["edit", "編輯行程"],
                    ["create", "新增行程"],
                    ["sub", "子行程"],
                    ["backup", "備案"],
                    ["transit", "交通班次"],
                    ["hotel", "飯店出發"],
                ] as [kind, text] (kind)}
                    <ChoiceChip
                        label={text}
                        size="sm"
                        on={editorDemo === kind}
                        onclick={() => {
                            editorDemo = kind as EditorDemoKind;
                            editorSavedNote = "";
                        }}
                    />
                {/each}
                {#if editorSavedNote}<span class="label">{editorSavedNote}</span>{/if}
            </div>
            <div class="grid two">
                <Spec name="ItemEditor" wide>
                    <h4 class="catalog-h4">電腦版（右側欄／浮窗）</h4>
                    <div class="panel pad detail">
                        {#key editorDemo}
                            <ItemEditor
                                draft={demoEditorDraft}
                                {days}
                                onsave={onDemoEditorSave}
                                oncancel={() => (editorSavedNote = "已取消編輯")}
                                ontoPool={editorDemo === "edit" ? () => (editorSavedNote = "觸發移回景點池") : undefined}
                                ondelete={editorDemo === "edit" || editorDemo === "transit" || editorDemo === "sub" || editorDemo === "backup" ? () => (editorSavedNote = "觸發刪除項目") : undefined}
                            />
                        {/key}
                    </div>
                </Spec>
                <Spec name="ItemEditor" variant="phone" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code> 底部面板內）</h4>
                    <div class="phone frame short padpanel">
                        <div class="sheetcard">
                            {#key editorDemo}
                                <ItemEditor
                                    phone
                                    draft={demoEditorDraft}
                                    {days}
                                    onsave={onDemoEditorSave}
                                    oncancel={() => (editorSavedNote = "已取消編輯")}
                                    ontoPool={editorDemo === "edit" ? () => (editorSavedNote = "觸發移回景點池") : undefined}
                                    ondelete={editorDemo === "edit" || editorDemo === "transit" || editorDemo === "sub" || editorDemo === "backup" ? () => (editorSavedNote = "觸發刪除項目") : undefined}
                                />
                            {/key}
                        </div>
                    </div>
                </Spec>
            </div>
        </section>

        <section class="card wide" data-comp="ItemField">
            <h3 class="catalog-h3">行程的欄位 ItemField</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/ItemField.svelte</code></p>
            <p class="catalog-p">編輯行程時，在原本文字的位置換成欄位。依 <code class="catalog-code">name</code> 決定是 <code class="catalog-code">TextField</code> 或 <code class="catalog-code">SelectField</code>，並檢查時間、分鐘和機場代碼。這裡不搜尋地點。</p>
            <div class="demo">
                {#each [["item", "行程"], ["transit", "交通班次"], ["hotel", "飯店出發"]] as [kind, text] (kind)}
                    <ChoiceChip label={text} size="sm" on={fieldDemo === kind} onclick={() => (fieldDemo = kind as FieldDemoKind)} />
                {/each}
            </div>
            {#snippet fields(phone: boolean)}
                {#key fieldDemo}
                    <div class="fieldgrid">
                        {#each demoFields[fieldDemo] as [name, label] (name)}
                            <div class="fieldcell" class:full={name === "name"}><span class="label">{label}</span><ItemField form={fieldForms[fieldDemo][phone ? 1 : 0]} {name} {days} {phone} /></div>
                        {/each}
                    </div>
                {/key}
            {/snippet}
            <div class="grid two">
                <Spec name="ItemField" wide><div class="panel pad detail">{@render fields(false)}</div></Spec>
                <Spec name="ItemField" variant="phone" wide><div class="phone frame short padpanel"><div class="sheetcard">{@render fields(true)}</div></div></Spec>
            </div>
        </section>

        <section class="card wide" data-comp="PartFields">
            <h3 class="catalog-h3">子行程和備案的欄位 PartFields</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/PartFields.svelte</code></p>
            <p class="catalog-p">編輯行程時，在原位取代子行程或備案的卡片。按「完成」變回卡片，點卡片再打開；子行程多了時間、集合地點和預約方式。</p>
            <div class="demo"><Button size="sm" label="重設" onclick={() => { partForms = [partForm(), partForm()]; partOpen = [true, true]; }} /></div>
            {#snippet partList(phone: boolean)}
                {@const at = phone ? 1 : 0}
                {@const form = partForms[at]}
                {@const rows = detailRows(form.cards(sel))}
                <div class="stack">
                    {#each [["subs", "子行程"], ["backups", "備案"]] as const as [part, what] (part)}
                        {#each form[part] as x, i (x._id)}
                            <div class="partdemo">
                                {#if partOpen[at]}
                                    <PartFields {form} {part} id={x._id} {phone} {what} onclose={() => (partOpen[at] = false)} ondelete={() => dropPartDemo(form, part, x._id, what)} />
                                {:else}
                                    <TripCard key={`pf${at}${part}${x._id}`} {phone} {what} shell shadow={false} cover="none" clickEdit actions={phone} row={{ ...rows[part][i], onPick: () => (partOpen[at] = true) }} onedit={() => (partOpen[at] = true)} askName={form.askName(part, x._id)} ondelete={() => form.remove(part, x._id)} />
                                {/if}
                            </div>
                        {/each}
                    {/each}
                </div>
            {/snippet}
            <div class="grid two">
                <Spec name="PartFields" wide><div class="panel pad detail">{@render partList(false)}</div></Spec>
                <Spec name="PartFields" variant="phone" wide><div class="phone frame short padpanel"><div class="sheetcard">{@render partList(true)}</div></div></Spec>
            </div>
        </section>

        <section class="card wide" data-comp="DelayDialog">
            <h3 class="catalog-h3">延誤彈窗 DelayDialog</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/DelayDialog.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">ModalDialog</code>、<code class="catalog-code">TextField</code> 與 <code class="catalog-code">Button</code> 組成，電腦和手機都是置中的對話框。輸入分鐘數時預覽新的時間；已經有延誤時才有「清除延誤」，按紅色的時間會切換「+30」和新的時間。這裡放在框裡示範，按鈕不會關掉它。</p>
            <div class="grid two">
                <Spec name="DelayDialog" wide>
                    <div class="dialogframe"><DelayDialog name="上野公園" time="09:20" minutes={30} applied={delayShown} ontoggle={() => (delayShown = !delayShown)} autofocus={false} onsave={() => {}} onclose={() => {}} /></div>
                </Spec>
                <Spec name="DelayDialog" variant="phone" wide>
                    <div class="dialogframe"><DelayDialog phone name="成田機場第 2 航廈" time="12:00" minutes={0} autofocus={false} onsave={() => {}} onclose={() => {}} /></div>
                </Spec>
            </div>
        </section>

        <section class="card wide" data-comp="DeleteDialog">
            <h3 class="catalog-h3">刪除確認 DeleteDialog</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/DeleteDialog.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">ModalDialog</code> 與 <code class="catalog-code">Button</code> 組成。刪除行程、景點、飯店、子行程、備案、帳目、成員和還錢紀錄之前，都用 <code class="catalog-code">askDelete</code> 打開它；按 Esc 或背景等於取消，打開時游標在「取消」</p>
            <div class="demo">
                <Button size="sm" variant="soft" tone="warn" label="電腦：刪除行程" onclick={() => askDeleteDemo(false)} />
                <Button size="sm" variant="soft" tone="warn" label="手機：刪除行程" onclick={() => askDeleteDemo(true)} />
                {#if deletedNote}<span class="catalog-p">{deletedNote}</span>{/if}
            </div>
        </section>

        <section class="card wide" data-comp="TravelDetail">
            <h3 class="catalog-h3">交通詳情 TravelDetail</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/TravelDetail.svelte</code></p>
            <p class="catalog-p">點時間軸交通列後於右側欄／浮窗或手機 <code class="catalog-code">BottomSheet</code> 顯示：彙整總時間、平面多段路線與虛線銜接、段間轉乘／直通運轉、起點終點、備註與下班車，並從頂部進入編輯</p>
            <div class="demo">
                {#each [
                    ["auto", "多段大眾運輸"],
                    ["pinned", "手動設定"],
                    ["hotel", "單一運具"],
                ] as [kind, text] (kind)}
                    <ChoiceChip
                        label={text}
                        size="sm"
                        on={travelDemo === kind}
                        onclick={() => {
                            travelDemo = kind as TravelDemoKind;
                            travelSavedNote = "";
                        }}
                    />
                {/each}
            </div>
            <div class="grid two">
                <Spec name="TravelDetail" wide>
                    <h4 class="catalog-h4">電腦版（右側欄／浮窗）</h4>
                    <div class="panel pad detail">
                        <TravelDetail detail={demoTravelDetail} closable={false} onedit={() => (travelSavedNote = "觸發編輯交通")} />
                    </div>
                </Spec>
                <Spec name="TravelDetail" variant="phone" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code> 底部面板內）</h4>
                    <div class="phone frame short padpanel">
                        <div class="sheetcard">
                            <TravelDetail phone closable={false} detail={demoTravelDetail} onedit={() => (travelSavedNote = "觸發編輯交通")} />
                        </div>
                    </div>
                </Spec>
            </div>
        </section>

        <section class="card wide" data-comp="TravelEditor">
            <h3 class="catalog-h3">交通編輯表單 TravelEditor</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/TravelEditor.svelte</code></p>
            <p class="catalog-p">由 <code class="catalog-code">Segmented</code>、<code class="catalog-code">SelectField</code>、<code class="catalog-code">TextField</code>、<code class="catalog-code">ChoiceChip</code>、<code class="catalog-code">Button</code>、<code class="catalog-code">IconButton</code> 與 <code class="catalog-code">Icon</code> 組成；上方切換大眾運輸／步行／開車／飛機，選擇大眾運輸時可在同一頁直接編輯多段路線與段間轉乘／直通運轉，並自動加總時間</p>
            <div class="demo">
                {#each [
                    ["auto", "多段大眾運輸"],
                    ["pinned", "手動設定"],
                    ["hotel", "單一運具"],
                ] as [kind, text] (kind)}
                    <ChoiceChip
                        label={text}
                        size="sm"
                        on={travelDemo === kind}
                        onclick={() => {
                            travelDemo = kind as TravelDemoKind;
                            travelSavedNote = "";
                        }}
                    />
                {/each}
                {#if travelSavedNote}<span class="label">{travelSavedNote}</span>{/if}
            </div>
            <div class="grid two">
                <Spec name="TravelEditor" wide>
                    <h4 class="catalog-h4">電腦版（右側欄／浮窗）</h4>
                    <div class="panel pad detail">
                        {#key travelDemo}
                            <TravelEditor
                                draft={demoTravelDraft}
                                onsave={onDemoTravelSave}
                                oncancel={() => (travelSavedNote = "已取消編輯")}
                                onAutoCalc={() => (travelSavedNote = "觸發自動計算")}
                            />
                        {/key}
                    </div>
                </Spec>
                <Spec name="TravelEditor" variant="phone" wide>
                    <h4 class="catalog-h4">手機變體（<code class="catalog-code">phone</code> 底部面板內）</h4>
                    <div class="phone frame short padpanel">
                        <div class="sheetcard">
                            {#key travelDemo}
                                <TravelEditor
                                    phone
                                    draft={demoTravelDraft}
                                    onsave={onDemoTravelSave}
                                    oncancel={() => (travelSavedNote = "已取消編輯")}
                                    onAutoCalc={() => (travelSavedNote = "觸發自動計算")}
                                />
                            {/key}
                        </div>
                    </div>
                </Spec>
            </div>
        </section>
    </div>

    <h2 class="catalog-h2" id="panels">行程管理與分帳</h2>
    <p class="intro">電腦用 ModalDialog 集中顯示一項工作，手機改用底部面板。以下用一份只存在這個頁面的範例行程，按鈕可以操作，但不連線、不跳轉，也不打開其他面板。</p>
    <CatalogPanels />
    <h2 class="catalog-h2" id="dock">跨日拖移</h2>
    <div class="grid">
        <section class="card wide" data-comp="DragDock">
            <h3 class="catalog-h3">側邊拖移捷徑 DragDock（手機） ＋ <code class="catalog-code">dockSlide</code> / <code class="catalog-code">landAfterJump</code></h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/DragDock.svelte</code></p>
            <p class="catalog-p">完全由基礎元件 <code class="catalog-code">GlassSurface</code>、<code class="catalog-code">HoldTarget</code> 與 <code class="catalog-code">Icon</code> 組成；拖進右側行程圖示展開天數並停 0.35 秒切換頁面（直接放開則加到那一天最後，跳到那一天後卡片落進去）</p>
            <div class="demo">
                {#each [
                    ["off", "隱藏"],
                    ["right-collapsed", "右側行程圖示"],
                    ["right-expanded", "右側展開天數"],
                    ["right-hover", "右側停 D2 (0.35s 進度)"],
                    ["right-drop", "右側放開彈跳"],
                    ["left-pool", "左側景點池停 0.35s"],
                ] as [mode, text] (mode)}
                    <ChoiceChip label={text} size="sm" on={dockMode === mode} onclick={() => (dockMode = mode as DockMode)} />
                {/each}
            </div>
            <Spec name="DragDock" note="由 GlassSurface、HoldTarget、Icon 組成" wide>
                <div class="phone frame short dock-stage">
                    <div class="scrollpad compact">
                        <div class="stack">{#each cards.slice(0, 2) as p (p.name)}<TripCard key={"dk" + p.name} phone what="景點" shell row={p} />{/each}</div>
                    </div>
                    {#if dockMode !== "off"}
                        <DragDock
                            side={dockMode === "left-pool" ? "left" : "right"}
                            {days}
                            expanded={dockMode === "right-expanded" || dockMode === "right-hover" || dockMode === "right-drop"}
                            hoverKey={dockMode === "right-hover" ? "day:1" : dockMode === "left-pool" ? "pool" : ""}
                            droppedKey={dockMode === "right-drop" ? "day:1" : ""}
                        />
                    {/if}
                </div>
            </Spec>
        </section>

    </div>
</div>

{#if deleteRequest.title !== null}
    <DeleteDialog phone={deletePhone} title={deleteRequest.title} onanswer={answerDelete} />
{/if}

<style>
    .notes {
        margin: 0;
        padding-left: var(--space-4);
        color: var(--ink2);
        font-size: var(--text-xs);
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    /* Icon 基礎示範 */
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
    .map {
        border-radius: var(--radius-m);
        overflow: hidden;
    }
    .rows {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr));
        gap: var(--space-3) var(--space-4);
    }
    .label {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .rowbox {
        border-radius: var(--radius-m);
        overflow: hidden;
        box-shadow: var(--card-shadow);
    }
    .panel {
        border-radius: var(--radius-m);
        background: var(--panel);
        overflow: hidden;
    }
    .panel.pad {
        padding: var(--space-4);
    }
    .timeline {
        position: relative;
        display: flex;
        flex-direction: column;
    }
    .detail {
        max-width: 480px;
    }
    /* 手機頁面左右的留白 */
    .headphone {
        box-sizing: border-box;
        padding-inline: var(--space-4);
    }
    /* 日期列水平換頁預覽區 */
    .pop-stage {
        position: relative;
        overflow: hidden;
        border-radius: var(--radius-m);
        padding: var(--space-3);
        background: var(--bg);
    }
    /* 左邊是景點池，右邊是行程資訊 */
    .part-stage {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
        gap: var(--space-3);
        align-items: start;
    }
    /* 手機頁面：外層捲動、裡面是直向的 flex，底部的留白和 App 一樣 */
    .fademo {
        height: 360px;
        contain: layout;
    }
    .fascroll {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
    }
    .fapage {
        display: flex;
        flex-direction: column;
        padding: var(--space-4) var(--space-4) calc(var(--tabbar-clear) + var(--space-10));
    }
    .fapage.bare {
        padding-bottom: var(--space-6);
    }
    .fasheet {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: var(--space-4) var(--space-4) calc(var(--space-4) * 2 + var(--control-l));
        background: var(--panel);
    }
    .fieldgrid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-2);
    }
    .fieldcell {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .fieldcell.full {
        grid-column: 1 / -1;
    }
    /* 編輯時的底色由 ItemDetail 的外框畫，這裡用同樣的顏色 */
    .partdemo {
        border-radius: var(--radius-m);
        background: var(--fill);
    }
    :global(.phone) .partdemo {
        background: var(--if-light, var(--bg)) var(--if-dark, var(--sub));
    }
    .partslot {
        display: grid;
    }
    /* 對話框的背景是 position: fixed；外層加 transform，讓它固定在這個框裡，不蓋住整頁 */
    .dialogframe {
        position: relative;
        width: 100%;
        height: 320px;
        overflow: hidden;
        border-radius: var(--radius-l);
        transform: translateZ(0);
    }
    .dock-stage {
        min-height: 360px;
        transform: translateZ(0);
    }
    .tools-stage {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        min-height: var(--control-l);
        overflow: hidden;
    }
    .tools-stage.glass-bg {
        background: var(--bg);
    }
    .tools-stripes {
        position: absolute;
        inset: var(--space-2) var(--space-3);
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-2);
        pointer-events: none;
    }
    .tools-stripes span {
        border-radius: var(--radius-s);
        background: var(--accent);
        opacity: 0.35;
    }
    .tools-stripes span:nth-child(2) {
        background: var(--sec);
    }
    .tools-stripes span:nth-child(3) {
        background: var(--fill);
        opacity: 1;
    }
</style>
