<script lang="ts">
    // 元件與動畫總覽（/trip/components/）：列出所有基礎元件、複合元件、電腦與手機變體，以及對應的動畫示範。
    // 每個元件區塊與子示範的右下角皆標示元件名稱；所有元件皆為程式內真實元件，可直接滑過、點擊、輸入、拖動或觸發動畫。
    import {
        Avatar,
        Button,
        ChoiceChip,
        DateStrip,
        FilterGroup,
        type FilterOption,
        GlassSurface,
        HoldTarget,
        Icon,
        IconButton,
        ItemDetail,
        ItemEditor,
        MapView,
        MetaLine,
        NavBar,
        RowActions,
        Segmented,
        SelectField,
        Tag,
        TextField,
        TimelineBlock,
        TimelineRow,
        TopBar,
        TravelDetail,
        TravelEditor,
        TripCard,
    } from "./ui";
    import { Splitter, loadRatio } from "@toolbox/shared/ui/desktop";
    import { BottomSheet, DragDock } from "./ui/phone";
    import { ic, type IconName } from "@toolbox/shared/icons";
    import { bookedTag, catTag, days, details, members, placeInfo, priorityTag, pool, remindTag, tipTag, trip, type Day } from "./sample";
    import { toggleTheme } from "@toolbox/shared/theme";
    import { original, palette, tagInk, themeBg, type Swatch } from "@toolbox/shared/palette";
    import { buildDay, detailOf, detailRows, pinsOf, poolRows, statsOf, type Row } from "./timeline";
    import { deleteWithMerge, popIn, popOut, reflow, slideIn, slideOut } from "./ui/motion";
    import { calcDurationMin, calcEndTime, parseTimeMin } from "@toolbox/shared/ui/timeInput";
    import { backupToDraft, detailToDraftParts, emptyDraft, hotelToDraft, itemToDraft, subToDraft, type ItemEditorResult } from "./itemPatch";
    import { buildTravelDetail, travelToDraft, type TravelEditorResult } from "./travelPatch";
    import { UNTAGGED_BG, UNTAGGED_VALUE } from "./poolFilter";

    // 互動狀態：元件頁裡所有示範都可以實際點按與輸入
    let chip = $state(0);
    let chipAccent = $state(true);
    let filter = $state(0);
    let filterSm = $state<string[]>(["景點", "美食"]);
    let filterMd = $state<string[]>([]);
    const filterSmOpts: FilterOption[] = [
        { value: "景點", label: "景點", bg: catTag["景點"], count: 4 },
        { value: "美食", label: "美食", bg: catTag["美食"], count: 1 },
        { value: "購物", label: "購物", bg: catTag["購物"], count: 1 },
        { value: "其他", label: "其他", bg: catTag["其他"], count: 0 },
        { value: "必去", label: "必去", bg: priorityTag["必去"], count: 1 },
        { value: "想去", label: "想去", bg: priorityTag["想去"], count: 1 },
        { value: UNTAGGED_VALUE, label: "無標籤", bg: UNTAGGED_BG, count: 1 },
    ];
    const filterMdOpts: FilterOption[] = [
        { value: "旅遊", label: "旅遊", bg: "var(--tag-sight)" },
        { value: "工具", label: "工具", bg: "var(--tag-booked)" },
        { value: "日語", label: "日語", bg: "var(--tag-food)" },
        { value: "學習", label: "學習", bg: "var(--tag-info)" },
        { value: "其他", label: "其他", bg: "var(--tag-other)" },
        { value: UNTAGGED_VALUE, label: "無標籤", bg: UNTAGGED_BG },
    ];
    let seg = $state("list");
    let nav = $state("trip");
    let tab = $state("trip");
    let dayOn = $state(0);
    let overviewOn = $state(false);
    let demoDir = $state(1);
    let slideFrom = $state(0);
    let iconTurn = $state(0);
    let searchDesktop = $state("");
    let searchPhone = $state("");
    let tfName = $state("淺草寺");
    const tfAutoStart = "14:23";
    let tfStart = $state("");
    let tfEnd = $state("");
    let tfMin = $state("90");
    let tfNote = $state("大燈籠前拍照，人多時往旁邊站");
    let tfPhoneName = $state("東京晴空塔");
    const tfPhoneAutoStart = "16:08";
    let tfPhoneStart = $state("16:38");
    let tfPhoneEnd = $state("");
    let tfPhoneMin = $state("120");
    let tfPhoneNote = $state("網路預購可以走比較短的隊伍");
    let tfUrl = $state("");
    let tfInvalid = $state("");
    let selCat = $state("景點");
    let selPri = $state("必去");
    let selNoteKind = $state("pitfall");
    let selPhoneCat = $state("美食");
    let selPhonePri = $state("想去");
    const catOpts = [
        { value: "", label: "無" },
        { value: "景點", label: "景點", bg: catTag["景點"] },
        { value: "美食", label: "美食", bg: catTag["美食"] },
        { value: "購物", label: "購物", bg: catTag["購物"] },
        { value: "其他", label: "其他", bg: catTag["其他"] },
    ];
    const priOpts = [
        { value: "", label: "無" },
        { value: "必去", label: "必去", bg: priorityTag["必去"] },
        { value: "想去", label: "想去", bg: priorityTag["想去"] },
    ];
    const noteKindOpts = [
        { value: "info", label: tipTag.info[0], bg: tipTag.info[1] },
        { value: "pitfall", label: tipTag.pitfall[0], bg: tipTag.pitfall[1] },
        { value: "food", label: tipTag.food[0], bg: tipTag.food[1] },
        { value: "remind", label: "提醒", bg: remindTag },
    ];

    function timeRangeMeta(autoStart: string, start: string, end: string, dur: string) {
        const effStart = start ? (parseTimeMin(start) !== null ? start : "") : autoStart;
        const minCalc = end ? calcDurationMin(effStart, end) : null;
        return {
            endAuto: end ? "" : calcEndTime(effStart, dur),
            minAuto: dur ? "" : end ? (minCalc !== null ? String(minCalc) : "？") : "0",
            endInvalid: !!end && parseTimeMin(end) !== null && parseTimeMin(effStart) !== null && minCalc === null,
        };
    }

    const tfMeta = $derived(timeRangeMeta(tfAutoStart, tfStart, tfEnd, tfMin));
    const tfPhoneMeta = $derived(timeRangeMeta(tfPhoneAutoStart, tfPhoneStart, tfPhoneEnd, tfPhoneMin));
    let holdState = $state<"idle" | "active" | "progress" | "pop">("progress");
    let late = $state<Record<string, boolean>>({});
    let travelLoadingDemo = $state(true);
    let travelKeptDemo = $state(true);
    let sheet = $state(false);
    let popDemo = $state(true);
    type EditorDemoKind = "edit" | "create" | "sub" | "backup" | "flight" | "hotel";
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
                  : editorDemo === "flight"
                    ? itemToDraft(days[0].items[0], 0, "12:00", placeInfo["成田機場第 2 航廈"])
                    : hotelToDraft("hotel-am", 1, days[1].start!.name, days[1].start!.time, false, placeInfo["淺草站前飯店"]),
    );
    function onDemoEditorSave(res: ItemEditorResult) {
        editorSavedNote = `已套用：${res.name}${res.start ? `・${res.start}` : "・自動計算"}${res.booked ? "（預約）" : ""}`;
    }
    type TravelDemoKind = "auto" | "pinned" | "hotel";
    let travelDemo = $state<TravelDemoKind>("auto");
    let travelSavedNote = $state("");
    const demoTravelDraft = $derived(
        travelDemo === "auto"
            ? travelToDraft("淺草寺", "東京晴空塔", "大眾運輸 15 分", false, "大眾運輸 15 分", days[0].items[3].travelMeta)
            : travelDemo === "pinned"
              ? travelToDraft("成田機場第 2 航廈", "淺草站前飯店", "大眾運輸 1 小時 10 分", true, "大眾運輸 1 小時", {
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
              : travelToDraft("東京晴空塔", "淺草站前飯店", "步行 15 分", false, "步行 15 分"),
    );
    const demoTravelDetail = $derived(buildTravelDetail(demoTravelDraft));
    function onDemoTravelSave(res: TravelEditorResult) {
        travelSavedNote = `已套用：${res.mode} ${res.minutes} 分${res.steps.length ? `（${res.steps.length} 段路線）` : ""}`;
    }

    // 電腦 Splitter 示範（比例與防夾範圍）
    let splitTotal = $state(520);
    let splitRatio = $state(loadRatio("catalog-demo", 0.38));
    const splitMin = 120;
    const splitMax = $derived(Math.max(180, splitTotal - 180));
    const splitLeftW = $derived(Math.min(splitMax, Math.max(splitMin, splitRatio * splitTotal)));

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
                .map((x, j) => (j === idx ? { ...x, travel: "大眾運輸 18 分", legs: undefined, warn: undefined } : x));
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
            ["附屬行程（前）", find((r) => r.name === "排隊等候")],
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

    // 所有標籤（「美食」同時是類別和注意事項的種類，只列一次）
    const tagList: [string, string][] = [
        ...Object.entries(catTag),
        ...Object.entries(priorityTag),
        ["預約", bookedTag],
        ...Object.values(tipTag).map(([k, bg]) => [k, bg] as [string, string]),
        ["提醒", remindTag],
    ].filter(([label], i, all) => all.findIndex(([l]) => l === label) === i) as [string, string][];

    const iconSamples: [string, IconName][] = [
        ["cal", "cal"],
        ["pin", "pin"],
        ["map", "map"],
        ["bed", "bed"],
        ["plane", "plane"],
        ["tram", "tram"],
        ["walk", "walk"],
        ["share", "share"],
        ["search", "search"],
        ["theme", "theme"],
        ["copy", "copy"],
        ["edit", "edit"],
        ["trash", "trash"],
        ["warn", "warn"],
    ];

    const navTabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["stays", "住宿", "bed", "bed"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
    const phoneTabs: [string, string, IconName, IconName][] = [
        ["pool", "景點", "pin", "pinFill"],
        ["trip", "行程", "cal", "cal"],
        ["map", "地圖", "map", "mapFill"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
</script>

<div class="page">
    <header class="head">
        <div>
            <h1>元件與動畫總覽</h1>
            <p>所有基礎元件、複合元件與對應動畫都整理在這裡，每個區塊與子示範的右下角皆標示元件名稱。</p>
        </div>
        <Button variant="plain" label="切換深色" icon={ic.theme} onclick={toggleTheme} />
    </header>

    <!-- 色表：直接讀 tokens.css（palette.ts），每一個顏色變數的淺色和深色並排；tokens.css 改了這裡跟著變 -->
    <h2>色表 tokens.css</h2>
    <div class="stack">
        <!-- 使用者一開始給的原始色組：左邊是給的色碼，右邊是現在 tokens.css 裡對應的變數 -->
        <section class="card" data-comp="色表：原始色組">
            <h3>原始色組（一開始給的顏色）</h3>
            <p>左邊是一開始給的色碼，右邊是現在 tokens.css 裡對應的變數；標籤改成同色相的淡色，字才看得清楚</p>
            <div class="swatches">
                {#each original as o (o.hex)}
                    <div class="sw" data-origin={o.hex}>
                        <div class="pair">
                            <span class="chip" style:background={themeBg.light} title="原始色碼"><span class="colorchip" style:background={o.hex}></span></span>
                            <span class="arrow" aria-hidden="true">→</span>
                            <span class="chip" style:background={themeBg.light} title={"--" + o.token}><span class="colorchip" style:background={o.tokenValue}></span></span>
                        </div>
                        <div class="swinfo">
                            <code class="swname">{o.hex}</code>
                            <span class="swnote">{o.use}</span>
                            <span class="swval"><span class="k">變數</span>--{o.token} {o.tokenValue}</span>
                            {#if o.note}<span class="swnote">{o.note}</span>{/if}
                        </div>
                    </div>
                {/each}
            </div>
        </section>
        {#each palette as g (g.title)}
            <section class="card" data-comp={"色表：" + g.title}>
                <h3>{g.title}</h3>
                <p>{g.note}</p>
                <div class="swatches">
                    {#each g.items as s (s.name)}
                        <div class="sw" data-token={s.name}>
                            <div class="pair">
                                <span class="chip" style:background={themeBg.light} title="淺色">{@render sample(s, "light")}</span>
                                <span class="chip" style:background={themeBg.dark} title="深色">{@render sample(s, "dark")}</span>
                            </div>
                            <div class="swinfo">
                                <code class="swname">--{s.name}</code>
                                {#if s.note}<span class="swnote">{s.note}</span>{/if}
                                <span class="swval"><span class="k">淺</span>{s.light}</span>
                                <span class="swval"><span class="k">深</span>{s.dark}</span>
                            </div>
                        </div>
                    {/each}
                </div>
            </section>
        {/each}
    </div>

    <h2>基礎元件</h2>
    <div class="grid">
        <section class="card" data-comp="Icon">
            <h3>圖示 Icon</h3>
            <p>共用 56×56 向量圖示，支援粗體描邊與定位點 <code>shift</code> 置中修正</p>
            <div class="subdemo" data-subcomp="Icon (20px)">
                <div class="demo">
                    {#each iconSamples as [name, k] (k)}
                        <span class="ic-cell" title={name}><Icon d={ic[k]} size={20} shift={k === "pin"} /></span>
                    {/each}
                </div>
            </div>
            <div class="subdemo" data-subcomp="Icon (size / shift)">
                <div class="demo">
                    <span class="ic-box"><Icon d={ic.tram} size={14} /><span>14</span></span>
                    <span class="ic-box"><Icon d={ic.tram} size={20} /><span>20</span></span>
                    <span class="ic-box"><Icon d={ic.pin} size={24} /><span>原位</span></span>
                    <span class="ic-box"><Icon d={ic.pin} size={24} shift /><span>shift</span></span>
                </div>
            </div>
        </section>

        <section class="card" data-comp="Button">
            <h3>按鈕 Button</h3>
            <p>有文字的主要、連結、警告與停用按鈕</p>
            <div class="demo">
                <Button size="sm" label="＋ 加入行程" />
                <Button label="＋ 新增地點" />
                <Button size="lg" label="共用" icon={ic.share} />
                <Button variant="link" size="sm" label="＋ 新增" />
                <Button variant="soft" size="sm" label="移回景點池" />
                <Button variant="soft" size="sm" tone="warn" label="刪除行程" />
                <Button variant="plain" size="lg" label="行程清單" icon={ic.back} />
                <Button variant="plain" size="sm" tone="warn" label="刪除行程" />
                <Button size="sm" label="停用" disabled />
            </div>
        </section>

        <section class="card" data-comp="IconButton">
            <h3>圖示按鈕 IconButton</h3>
            <p>純圖示按鈕，含主題圖示 180° 旋轉過渡（<code>--ease</code>）</p>
            <div class="vars">
                <div class="var"><IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled /><span>sm 灰底：詳情的 ×、日期列捲動箭頭</span></div>
                <div class="var"><IconButton icon={ic.undo} label="復原" /><span>md：電腦頂欄</span></div>
                <div class="var"><IconButton icon={ic.undo} label="復原" size="lg" /><span>lg：手機頂欄</span></div>
                <div class="var"><IconButton icon={ic.share} label="共用" size="lg" tone="primary" /><span>lg 黃底：手機的共用</span></div>
                <div class="var">
                    <IconButton icon={ic.theme} label="旋轉測試" turn={iconTurn} onclick={() => (iconTurn += 180)} />
                    <span>turn 旋轉 180°（點一下看圖示轉向）</span>
                </div>
            </div>
        </section>

        <section class="card" data-comp="RowActions">
            <h3>複製、編輯和刪除 RowActions</h3>
            <p>卡片與列表右邊的操作群組（電腦滑過出現，手機放在 SwipeRow 左滑底層）</p>
            <div class="vars">
                <div class="var"><RowActions what="行程" oncopy={noop} /><span>md 含複製：行程卡、景點池</span></div>
                <div class="var"><RowActions what="行程" /><span>md 編輯和刪除：子行程、備案、資訊、注意事項</span></div>
                <div class="var"><RowActions what="飯店" editOnly /><span>md 只有編輯：飯店、機場</span></div>
                <div class="var"><RowActions what="交通" editOnly size="sm" /><span>sm 只有編輯：交通</span></div>
                <div class="var"><RowActions what="資訊" add /><span>md 新增：資訊、注意事項的標題旁</span></div>
            </div>
        </section>

        <section class="card" data-comp="ChoiceChip">
            <h3>選項 ChoiceChip</h3>
            <p>基礎單一選項元件，用於日期列（<code>DateStrip</code>）、交通銜接切換與單一開關（<code>tone="accent"</code>）</p>
            <div class="subdemo" data-subcomp="ChoiceChip (md)">
                <div class="demo">
                    {#each ["D1 3/1（一）", "D2 3/2（二）", "D3 3/3（三）"] as l, i (l)}<ChoiceChip label={l} on={chip === i} onclick={() => (chip = i)} />{/each}
                </div>
            </div>
            <div class="subdemo" data-subcomp="ChoiceChip (sm)">
                <div class="demo">
                    {#each ["轉乘", "直通運轉"] as l, i (l)}<ChoiceChip label={l} size="sm" on={filter === i} onclick={() => (filter = i)} />{/each}
                </div>
            </div>
            <div class="subdemo" data-subcomp='ChoiceChip (tone="accent")'>
                <div class="demo">
                    <ChoiceChip label="預約" size="sm" tone="accent" on={chipAccent} onclick={() => (chipAccent = !chipAccent)} />
                    <ChoiceChip label="預約" tone="accent" on={chipAccent} onclick={() => (chipAccent = !chipAccent)} />
                </div>
            </div>
        </section>

        <section class="card" data-comp="FilterGroup">
            <h3>篩選按鈕組 FilterGroup</h3>
            <p>獨立的複選篩選按鈕組（不沿用 <code>ChoiceChip</code> 樣式）：無框圓膠囊，選中時改以該標籤顏色填滿，內建「全部」重置鍵且全選或全取消都會自動回到「全部」，支援 <code>bg</code>、<code>count</code> 與 <code>sm</code>／<code>md</code> 尺寸</p>
            <div class="subdemo" data-subcomp="FilterGroup (sm)">
                <FilterGroup bind:selected={filterSm} options={filterSmOpts} size="sm" label="景點池分類篩選" />
            </div>
            <div class="subdemo" data-subcomp="FilterGroup (md)">
                <FilterGroup bind:selected={filterMd} options={filterMdOpts} size="md" label="標籤篩選" />
            </div>
        </section>

        <section class="card" data-comp="Segmented">
            <h3>分段控制 Segmented ＋ <code>glide</code></h3>
            <p>切換同一份內容的顯示方式；白底滑塊由 <code>ui/glide.ts</code> 驅動</p>
            <div class="demo narrow">
                <Segmented options={[{ label: "行程", on: seg === "list", pick: () => (seg = "list") }, { label: "地圖", on: seg === "map", pick: () => (seg = "map") }]} />
            </div>
        </section>

        <section class="card" data-comp="Tag">
            <h3>標籤 Tag</h3>
            <p>類別、優先度、預約與注意事項標籤</p>
            <div class="demo">
                {#each tagList as [l, bg] (l)}<Tag label={l} {bg} size="md" />{/each}
            </div>
            <div class="demo">
                {#each tagList.slice(0, 4) as [l, bg] (l)}<Tag label={l} {bg} />{/each}
            </div>
        </section>

        <section class="card" data-comp="MetaLine">
            <h3>一行補充資訊 MetaLine</h3>
            <p>行程小字、景點池與每天摘要</p>
            <div class="stack">
                <MetaLine tags={[{ label: "景點", bg: catTag["景點"] }, { label: "必去", bg: priorityTag["必去"] }]} items={[{ text: "停留 1 小時 30 分" }]} gap={8} />
                <MetaLine items={statsOf(days[0], {})} gap={12} />
                <MetaLine items={statsOf(days[1], { "D2:ueno": true })} gap={12} />
            </div>
        </section>

        <section class="card wide" data-comp="TextField">
            <h3>輸入框 TextField</h3>
            <p>統一搜尋欄與編輯表單輸入。支援 <code>wrap</code>（禁止主動換行但超出自動折行）與 <code>autogrow</code>（可換行自動擴充）變體；開始時間有填即為固定時間（藍字）、留白則自動計算；結束時間與停留時間擇一填寫、另一個自動計算；點進時間或數字欄會自動清除舊值（未輸入失焦回復原值），支援 <code>823</code> → <code>08:23</code>、<code>163</code> → <code>16:03</code>，英文非數字顯示「請輸入數字」、非英數輸入法顯示「請切換為英數輸入」</p>
            <div class="grid two">
                <div class="subdemo" data-subcomp="TextField">
                    <h4>電腦版（預設 36px／14px）</h4>
                    <div class="panel pad stack">
                        <TextField type="search" bind:value={searchDesktop} label="電腦搜尋示範" placeholder="搜尋名稱、地址、筆記" />
                        <TextField bind:value={tfName} wrap label="電腦行程名稱示範" placeholder="輸入地點名稱或貼上 Google 地圖網址" clearable />
                        <div class="tf-row">
                            <div class="tf-item">
                                <span class="label">開始時間</span>
                                <TextField
                                    bind:value={tfStart}
                                    type="time"
                                    clearable
                                    placeholder={tfAutoStart}
                                    tone={tfStart ? "accent" : "default"}
                                    label="電腦開始時間示範"
                                />
                            </div>
                            <div class="tf-item">
                                <span class="label">結束時間</span>
                                <TextField
                                    bind:value={tfEnd}
                                    type="time"
                                    clearable
                                    placeholder={tfMeta.endAuto || "HH:MM"}
                                    tone={tfEnd ? "accent" : "default"}
                                    invalid={tfMeta.endInvalid}
                                    hint={tfMeta.endInvalid ? "不可早於開始時間" : ""}
                                    label="電腦結束時間示範"
                                    oninput={(v) => {
                                        if (v) tfMin = "";
                                    }}
                                    onchange={(v) => {
                                        if (v) tfMin = "";
                                    }}
                                />
                            </div>
                            <div class="tf-item">
                                <span class="label">停留時間</span>
                                <TextField
                                    bind:value={tfMin}
                                    type="number"
                                    min={0}
                                    unit="分"
                                    align="right"
                                    placeholder={tfMeta.minAuto || "0"}
                                    label="電腦停留時間示範"
                                    oninput={(v) => {
                                        if (v) tfEnd = "";
                                    }}
                                    onchange={(v) => {
                                        if (v) tfEnd = "";
                                    }}
                                />
                            </div>
                        </div>
                        <TextField bind:value={tfNote} autogrow label="電腦備註示範" placeholder="補充說明或注意事項（換行自動擴充）" />
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TextField (phone)">
                    <h4>手機變體（<code>phone</code> 44px／16px）</h4>
                    <div class="phone frame short padpanel stack">
                        <TextField phone type="search" bind:value={searchPhone} label="手機搜尋示範" placeholder="搜尋名稱、地址、筆記" />
                        <TextField phone bind:value={tfPhoneName} wrap label="手機行程名稱示範" placeholder="輸入地點名稱或貼上 Google 地圖網址" clearable />
                        <div class="tf-row">
                            <div class="tf-item">
                                <span class="label">開始時間</span>
                                <TextField
                                    phone
                                    bind:value={tfPhoneStart}
                                    type="time"
                                    clearable
                                    placeholder={tfPhoneAutoStart}
                                    tone={tfPhoneStart ? "accent" : "default"}
                                    label="手機開始時間示範"
                                />
                            </div>
                            <div class="tf-item">
                                <span class="label">結束時間</span>
                                <TextField
                                    phone
                                    bind:value={tfPhoneEnd}
                                    type="time"
                                    clearable
                                    placeholder={tfPhoneMeta.endAuto || "HH:MM"}
                                    tone={tfPhoneEnd ? "accent" : "default"}
                                    invalid={tfPhoneMeta.endInvalid}
                                    hint={tfPhoneMeta.endInvalid ? "不可早於開始時間" : ""}
                                    label="手機結束時間示範"
                                    oninput={(v) => {
                                        if (v) tfPhoneMin = "";
                                    }}
                                    onchange={(v) => {
                                        if (v) tfPhoneMin = "";
                                    }}
                                />
                            </div>
                            <div class="tf-item">
                                <span class="label">停留時間</span>
                                <TextField
                                    phone
                                    bind:value={tfPhoneMin}
                                    type="number"
                                    min={0}
                                    unit="分"
                                    align="right"
                                    placeholder={tfPhoneMeta.minAuto || "0"}
                                    label="手機停留時間示範"
                                    oninput={(v) => {
                                        if (v) tfPhoneEnd = "";
                                    }}
                                    onchange={(v) => {
                                        if (v) tfPhoneEnd = "";
                                    }}
                                />
                            </div>
                        </div>
                        <TextField phone bind:value={tfPhoneNote} autogrow label="手機備註示範" placeholder="補充說明或注意事項（換行自動擴充）" />
                    </div>
                </div>
            </div>
            <div class="subdemo" data-subcomp="TextField (icon / disabled / invalid)">
                <h4>狀態變體：圖示、停用、錯誤提示</h4>
                <div class="tf-states">
                    <div class="tf-item">
                        <span class="label">含前置圖示（網址／地點）</span>
                        <TextField bind:value={tfUrl} wrap icon={ic.loc} inputmode="url" label="Google 地圖網址示範" placeholder="貼上 Google 地圖網址" clearable />
                    </div>
                    <div class="tf-item">
                        <span class="label">停用（disabled）</span>
                        <TextField value="由住宿設定自動產生" label="停用輸入框示範" disabled />
                    </div>
                    <div class="tf-item">
                        <span class="label">格式錯誤（invalid）</span>
                        <TextField bind:value={tfInvalid} type="number" min={0} unit="分" align="right" label="錯誤輸入框示範" placeholder="請輸入分鐘數" invalid />
                    </div>
                </div>
            </div>
        </section>

        <section class="card wide" data-comp="SelectField">
            <h3>下拉選單 SelectField</h3>
            <p>支援彩色標籤顯示與鍵盤操作（<code>Tag</code> ＋ <code>Icon</code>）；選單浮動於最上層不被外層容器裁切，下方空間不足時會自動往上展開</p>
            <div class="grid two">
                <div class="subdemo" data-subcomp="SelectField">
                    <h4>電腦版（預設 36px／14px）</h4>
                    <div class="panel pad stack">
                        <div class="tf-row-2">
                            <div class="tf-item">
                                <span class="label">分類標籤</span>
                                <SelectField bind:value={selCat} options={catOpts} label="電腦分類示範" />
                            </div>
                            <div class="tf-item">
                                <span class="label">優先度標籤</span>
                                <SelectField bind:value={selPri} options={priOpts} label="電腦優先度示範" />
                            </div>
                        </div>
                        <div class="tf-item">
                            <span class="label">備註與注意事項標籤</span>
                            <SelectField bind:value={selNoteKind} options={noteKindOpts} label="電腦備註標籤示範" />
                        </div>
                    </div>
                </div>
                <div class="subdemo" data-subcomp="SelectField (phone)">
                    <h4>手機變體（<code>phone</code> 44px／16px）</h4>
                    <div class="phone frame short padpanel stack">
                        <div class="tf-row-2">
                            <div class="tf-item">
                                <span class="label">分類標籤</span>
                                <SelectField phone bind:value={selPhoneCat} options={catOpts} label="手機分類示範" />
                            </div>
                            <div class="tf-item">
                                <span class="label">優先度標籤</span>
                                <SelectField phone bind:value={selPhonePri} options={priOpts} label="手機優先度示範" />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <section class="card" data-comp="Avatar">
            <h3>成員頭像與同步狀態 Avatar</h3>
            <p>從頂欄抽離的成員圓形頭像與已同步指示點，供 <code>TopBar</code> 共用</p>
            <div class="subdemo" data-subcomp="Avatar (單一 / 電腦)">
                <div class="demo">
                    {#each members as m (m.name)}<Avatar name={m.name} color={m.color} />{/each}
                    <Avatar {members} synced />
                </div>
            </div>
            <div class="subdemo" data-subcomp="Avatar (phone)">
                <div class="demo">
                    <Avatar {members} synced phone />
                </div>
            </div>
        </section>

        <section class="card" data-comp="GlassSurface">
            <h3>毛玻璃懸浮容器 GlassSurface</h3>
            <p>提供半透明底色、背景模糊與陰影變體，供手機分頁列與 <code>DragDock</code> 共用</p>
            <div class="subdemo" data-subcomp='GlassSurface (shadow="pop")'>
                <div class="glass-stage">
                    <GlassSurface shadow="pop" radius="26px" class="demo-pill">
                        <Icon d={ic.pin} size={24} shift />
                    </GlassSurface>
                    <GlassSurface shadow="pop" radius="22px" class="demo-chip">
                        <span class="t">pop 浮動膠囊</span>
                    </GlassSurface>
                </div>
            </div>
            <div class="subdemo" data-subcomp='GlassSurface (shadow="bar")'>
                <div class="glass-stage">
                    <GlassSurface shadow="bar" radius="31px" class="demo-bar">
                        <span class="t">bar 分頁膠囊外層</span>
                    </GlassSurface>
                </div>
            </div>
        </section>

        <section class="card" data-comp="HoldTarget">
            <h3>停留進度目標格 HoldTarget ＋ <code>dock-fill</code> / <code>dock-pop</code></h3>
            <p>拖移停留 0.35 秒時的進度條與高亮按鈕，用於 <code>DragDock</code> 的天數格與景點池目標</p>
            <div class="demo">
                {#each [
                    ["idle", "一般"],
                    ["active", "高亮 active"],
                    ["progress", "0.35s 進度 progress"],
                    ["pop", "放開彈跳 pop"],
                ] as [st, text] (st)}
                    <ChoiceChip label={text} size="sm" on={holdState === st} onclick={() => (holdState = st as typeof holdState)} />
                {/each}
            </div>
            <div class="grid two tight">
                <div class="subdemo" data-subcomp="HoldTarget (bar)">
                    <div class="hold-stage">
                        {#key holdState}
                            <HoldTarget active={holdState !== "idle"} progress={holdState === "progress"} pop={holdState === "pop"} bar>
                                <span class="hdn t">D2</span>
                                <span class="hdd t" class:on={holdState !== "idle"}>3/2</span>
                            </HoldTarget>
                        {/key}
                    </div>
                </div>
                <div class="subdemo" data-subcomp="HoldTarget (fill) · GlassSurface">
                    <div class="hold-stage">
                        {#key holdState}
                            <GlassSurface shadow="pop" radius="26px" class="hold-pill {holdState !== 'idle' ? 'on' : ''}">
                                <HoldTarget active={holdState !== "idle"} progress={holdState === "progress"} pop={holdState === "pop"} fill>
                                    <Icon d={ic.pin} size={24} shift />
                                </HoldTarget>
                            </GlassSurface>
                        {/key}
                    </div>
                </div>
            </div>
        </section>

        <section class="card" data-comp="MapView">
            <h3>地圖 MapView</h3>
            <p>選中的點放大（<code>--ease</code>）；拖移中的點使用主題黃色並壓淡其他點位</p>
            <div class="subdemo" data-subcomp="MapView (選中)">
                <div class="map"><MapView height="150px" {pins} {route} /></div>
            </div>
            <div class="subdemo" data-subcomp="MapView (拖移中)">
                <div class="map"><MapView height="150px" pins={pinsOf(days[0], [[90, 110], [150, 36], [250, 50], [300, 110]], "sensoji", 34, 26, route, true)} {route} /></div>
            </div>
        </section>

        <section class="card wide" data-comp="TimelineRow">
            <h3>行程列 TimelineRow ＋ 時間等待動畫（<code>time-pulse</code>）</h3>
            <p>卡片裡共用的列表模板；交通等待地圖回傳時時間欄會閃爍或顯示骨架方塊</p>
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

    <h2>導覽、頂欄與換頁（變體 ＋ 動畫）</h2>
    <div class="stack">
        <section class="card" data-comp="TopBar">
            <h3>頂欄 TopBar ＋ 主題擴散動畫（<code>revealCircle</code>）</h3>
            <p>由 <code>NavBar</code>、<code>Avatar</code>、<code>IconButton</code> 與 <code>Button</code> 組成，按主題按鈕觸發 <code>revealCircle</code> 圓形擴散</p>
            <div class="grid two">
                <div class="subdemo" data-subcomp="TopBar">
                    <h4>電腦版（預設）</h4>
                    <div class="framebg"><TopBar title={trip.title} {members} tabs={navTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: nav === id, pick: () => (nav = id) }))} onTheme={toggleTheme} /></div>
                </div>
                <div class="subdemo" data-subcomp="TopBar (phone)">
                    <h4>手機變體（<code>phone</code>）</h4>
                    <div class="phone frame short"><TopBar phone title={trip.title} {members} /></div>
                </div>
            </div>
        </section>

        <section class="card" data-comp="NavBar">
            <h3>導航欄與分頁列 NavBar ＋ <code>glide</code></h3>
            <p>電腦為頂欄內嵌底軌；<code>phone</code> 變體由 <code>GlassSurface</code> 與 <code>Icon</code> 組成懸浮毛玻璃膠囊，兩者共用 <code>glide</code> 滑塊</p>
            <div class="grid two">
                <div class="subdemo" data-subcomp="NavBar">
                    <h4>電腦版（預設）</h4>
                    <div class="framebg demo">
                        <NavBar items={navTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: nav === id, pick: () => (nav = id) }))} />
                    </div>
                </div>
                <div class="subdemo" data-subcomp="NavBar (phone) · GlassSurface">
                    <h4>手機變體（<code>phone</code>）</h4>
                    <div class="phone frame navframe">
                        <div class="scrollpad">
                            <p>往下捲動的內容會透出膠囊後方的毛玻璃模糊效果，切換分頁時淡色膠囊會以同一條 spring 曲線滑動。</p>
                        </div>
                        <div class="tabwrap">
                            <NavBar phone items={phoneTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => (tab = id), shift: id === "pool" }))} />
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <section class="card" data-comp="DateStrip">
            <h3>日期列 DateStrip ＋ 換頁滑動（<code>slideIn</code> / <code>slideOut</code> / <code>page-in</code>）</h3>
            <p>電腦版在溢出時顯示左右箭頭按鈕；<code>phone</code> 變體加寬兩側留白以利手指滑動。點下方日期可直接預覽切換方向</p>
            <div class="grid two">
                <div class="subdemo" data-subcomp="DateStrip · page-in">
                    <h4>電腦版 ＋ <code>page-in</code> 切換效果</h4>
                    <div class="panel">
                        <DateStrip {days} {overviewOn} {dayOn} onOverview={() => pickDateDemo(true, dayOn)} onDay={(i) => pickDateDemo(false, i)} />
                        <div class="slide-stage compact">
                            {#key overviewOn ? "ov" : dayOn}
                                <div class="slide-pane page-in" style:--page-from="{slideFrom}px">
                                    <strong>{overviewOn ? "總覽（所有天數）" : `${days[dayOn].n} ${days[dayOn].label}`}</strong>
                                    <span>電腦換頁：從位移 {slideFrom}px 滑入（<code>--ease</code>）</span>
                                </div>
                            {/key}
                        </div>
                    </div>
                </div>
                <div class="subdemo" data-subcomp="DateStrip (phone) · slideIn / slideOut">
                    <h4>手機變體（<code>phone</code>） ＋ 水平滑頁（<code>slideIn</code> / <code>slideOut</code>）</h4>
                    <div class="phone frame short">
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
                </div>
            </div>
        </section>
    </div>

    <h2>行程卡、行程表與拖移／刪除動畫</h2>
    <div class="stack">
        <!-- 保留「行程卡 TripCard」標題以維持 catalog-shot 檢查 -->
        <section class="card" data-comp="TripCard">
            <h3>行程卡 TripCard</h3>
            <p>景點池、行程表、子行程、備案與放的位置都共用這一張卡片，切換 <code>phone</code> 變體會啟用 <code>SwipeRow</code> 左滑手勢</p>
            <div class="grid two">
                <div class="stack">
                    <div class="subdemo" data-subcomp="TripCard (景點池)">
                        <h4>景點池：電腦版</h4>
                        <div class="panel pad stack">
                            {#each cards.slice(0, 2) as p (p.name)}<TripCard key={"dc" + p.name} what="景點" shell row={p} oncopy={noop} />{/each}
                        </div>
                    </div>
                    <div class="subdemo" data-subcomp="TripCard (phone) · SwipeRow">
                        <h4>景點池：手機變體（左滑操作）</h4>
                        <div class="phone frame short padpanel stack">
                            {#each cards.slice(2, 4) as p (p.name)}<TripCard key={"mc" + p.name} phone what="景點" shell row={p} oncopy={noop} />{/each}
                        </div>
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TripCard (子行程 / 備案)">
                    <h4>子行程與備案</h4>
                    <div class="panel pad stack">
                        {#each detailRows(sel).subs.slice(0, 2) as r (r.id)}<TripCard key={"s" + r.id} what="子行程" shell row={r} />{/each}
                        {#each detailRows(sel).backups as r (r.id)}<TripCard key={"b" + r.id} what="備案" shell row={r} />{/each}
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TripCard (placeholder)">
                    <h4>放的位置（<code>placeholder</code>）：加入、帶提示、排序</h4>
                    <div class="panel pad stack">
                        <div class="slotdemo"><TripCard key="slot-add" placeholder slotMode="add" /></div>
                        <div class="slotdemo"><TripCard key="slot-add2" placeholder slotMode="add" slotLabel={"午餐訂位 晚 30 分"} /></div>
                        <div class="slotdemo tall"><TripCard key="slot-sort" placeholder slotMode="sort" /></div>
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TripCard · reflow">
                    <h4>動畫：<code>reflow</code> 排序滑動 ＋ 拖移動畫說明</h4>
                    <p>列表順序改變時使用 <code>animate:reflow</code>；所有拖移轉場集中在 <code>ui/motion.ts</code>：</p>
                    <ul class="notes">
                        <li><code>shrinkToPool</code>：拖起行程卡時，時間欄與附屬行程同步收合為景點池變種大小</li>
                        <li><code>growIn</code>：從景點池放進行程表時，名稱對齊並向左伸出時間與交通</li>
                        <li><code>land</code>：放回景點池或清單時，沿單一 spring 曲線直接滑入新位置（不再二段下沉）</li>
                        <li><code>returnHome</code>：沒有落點時回彈原位</li>
                        <li><code>landAfterJump</code>：手機直接放在側邊捷徑上時，先跳到那一天或景點池，新頁滑好後再落進最後一張卡片（需要時先捲過去）</li>
                    </ul>
                    <div class="demo"><Button size="sm" label="打亂順序" onclick={() => (demo = [...demo].sort(() => Math.random() - 0.5))} /></div>
                    <div class="panel pad stack">
                        {#each demo as p (p.name)}<div animate:reflow><TripCard key={"m" + p.name} what="景點" shell row={p} /></div>{/each}
                    </div>
                </div>
            </div>
        </section>

        <section class="card" data-comp="TimelineBlock">
            <h3>行程表區塊 TimelineBlock</h3>
            <p>上方交通列搭配底下同地點的群組卡片；支援電腦／手機變體、插槽、等待時間隱藏、計算中與刪除交通融合</p>
            <div class="grid two">
                <div class="stack">
                    <div class="subdemo" data-subcomp="TimelineBlock">
                        <h4>電腦版（點交通列開啟交通詳情）</h4>
                        <div class="panel pad">
                            {#each built(0).blocks.slice(1, 3) as b, i (i)}<TimelineBlock block={b} onTravel={noop} />{/each}
                        </div>
                    </div>
                    <div class="subdemo" data-subcomp="TimelineBlock (phone)">
                        <h4>手機變體（<code>phone</code>）</h4>
                        <div class="phone frame short padpanel">
                            {#each built(0).blocks.slice(1, 3) as b, i (i)}<TimelineBlock block={b} phone onTravel={noop} />{/each}
                        </div>
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TimelineBlock (slot / pending / kept)">
                    <h4>變體：插槽（<code>slot</code>）、<code>pending</code> 與手動交通提示（<code>kept-in</code>）</h4>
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
                </div>
                <div class="subdemo" data-subcomp="TimelineBlock (loading)">
                    <h4>交通計算中狀態（<code>travel-spin</code> / <code>travel-reveal</code>）</h4>
                    <div class="demo">
                        <Button size="sm" label={travelLoadingDemo ? "模擬計算完成" : "切回計算中"} onclick={() => (travelLoadingDemo = !travelLoadingDemo)} />
                    </div>
                    <div class="panel pad">
                        <TimelineBlock block={loadingDemoBlock} />
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TimelineBlock · deleteWithMerge">
                    <h4>動畫：<code>deleteWithMerge</code> 刪除行程與前後交通融合</h4>
                    <p>滑過或點開任一張行程卡片的刪除鈕，被刪卡片收起並將前後兩段交通時間融合成新的交通列</p>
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
                </div>
            </div>
        </section>
    </div>

    <h2>行程詳情與面板（變體 ＋ 進出動畫）</h2>
    <div class="stack">
        <!-- 保留「行程詳情 ItemDetail」標題以維持 catalog-shot 檢查 -->
        <section class="card" data-comp="ItemDetail">
            <h3>行程詳情 ItemDetail</h3>
            <p>電腦放在側欄或右側滑出浮窗（<code>popIn</code> / <code>popOut</code>）；手機放入 <code>BottomSheet</code> 由底部滑入</p>
            <div class="grid two">
                <div class="subdemo" data-subcomp="ItemDetail · popIn / popOut">
                    <h4>電腦版（預設） ＋ 右側浮窗進出（<code>popIn</code> / <code>popOut</code>）</h4>
                    <div class="demo">
                        <Button size="sm" label={popDemo ? "關閉詳情浮窗" : "打開詳情浮窗"} onclick={() => (popDemo = !popDemo)} />
                    </div>
                    <div class="pop-stage">
                        <div class="panel pad detail"><ItemDetail {sel} /></div>
                        {#if popDemo}
                            <div class="pop-drawer" role="dialog" aria-label="行程資訊浮窗預覽" in:popIn out:popOut>
                                <ItemDetail {sel} onclose={() => (popDemo = false)} />
                            </div>
                        {/if}
                    </div>
                </div>
                <div class="subdemo" data-subcomp="ItemDetail (phone) · BottomSheet">
                    <h4>手機變體（<code>phone</code>） ＋ <code>BottomSheet</code>（<code>sheetIn</code> / <code>sheetOut</code> / <code>scrimIn</code> / <code>scrimOut</code>）</h4>
                    <div class="phone frame">
                        <div class="scrollpad">
                            <div class="demo"><Button label="打開底部面板" onclick={() => (sheet = true)} /></div>
                            <div class="stack top"><ItemDetail {sel} phone closable={false} /></div>
                        </div>
                        {#if sheet}
                            <BottomSheet label="行程資訊" onclose={() => (sheet = false)}>
                                <ItemDetail {sel} phone closable={false} />
                            </BottomSheet>
                        {/if}
                    </div>
                </div>
            </div>
        </section>

        <section class="card wide" data-comp="ItemEditor">
            <h3>行程編輯表單 ItemEditor</h3>
            <p>由 <code>TextField</code>、<code>SelectField</code>、<code>ChoiceChip</code>、<code>Button</code>、<code>IconButton</code>、<code>Segmented</code> 與 <code>TripCard</code> 組成；子行程與備案在主頁顯示為卡片，點擊或按新增後切入對應的專屬編輯表單</p>
            <div class="demo">
                {#each [
                    ["edit", "編輯行程"],
                    ["create", "新增行程"],
                    ["sub", "子行程"],
                    ["backup", "備案"],
                    ["flight", "班機"],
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
                <div class="subdemo" data-subcomp="ItemEditor">
                    <h4>電腦版（右側欄／浮窗）</h4>
                    <div class="panel pad detail">
                        {#key editorDemo}
                            <ItemEditor
                                draft={demoEditorDraft}
                                {days}
                                onsave={onDemoEditorSave}
                                oncancel={() => (editorSavedNote = "已取消編輯")}
                                ontoPool={editorDemo === "edit" ? () => (editorSavedNote = "觸發移回景點池") : undefined}
                                ondelete={editorDemo === "edit" || editorDemo === "flight" || editorDemo === "sub" || editorDemo === "backup" ? () => (editorSavedNote = "觸發刪除項目") : undefined}
                            />
                        {/key}
                    </div>
                </div>
                <div class="subdemo" data-subcomp="ItemEditor (phone)">
                    <h4>手機變體（<code>phone</code> 底部面板內）</h4>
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
                                    ondelete={editorDemo === "edit" || editorDemo === "flight" || editorDemo === "sub" || editorDemo === "backup" ? () => (editorSavedNote = "觸發刪除項目") : undefined}
                                />
                            {/key}
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <section class="card wide" data-comp="TravelDetail">
            <h3>交通詳情 TravelDetail</h3>
            <p>點時間軸交通列後於右側欄／浮窗或手機 <code>BottomSheet</code> 顯示：彙整總時間、平面多段路線與虛線銜接、段間轉乘／直通運轉、起點終點、備註與下班車，並從頂部進入編輯</p>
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
                <div class="subdemo" data-subcomp="TravelDetail">
                    <h4>電腦版（右側欄／浮窗）</h4>
                    <div class="panel pad detail">
                        <TravelDetail detail={demoTravelDetail} closable={false} onedit={() => (travelSavedNote = "觸發編輯交通")} />
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TravelDetail (phone)">
                    <h4>手機變體（<code>phone</code> 底部面板內）</h4>
                    <div class="phone frame short padpanel">
                        <div class="sheetcard">
                            <TravelDetail phone closable={false} detail={demoTravelDetail} onedit={() => (travelSavedNote = "觸發編輯交通")} />
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <section class="card wide" data-comp="TravelEditor">
            <h3>交通編輯表單 TravelEditor</h3>
            <p>由 <code>Segmented</code>、<code>SelectField</code>、<code>TextField</code>、<code>ChoiceChip</code>、<code>Button</code>、<code>IconButton</code> 與 <code>Icon</code> 組成；上方切換大眾運輸／步行／開車／飛機，選擇大眾運輸時可在同一頁直接編輯多段路線與段間轉乘／直通運轉，並自動加總時間</p>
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
                <div class="subdemo" data-subcomp="TravelEditor">
                    <h4>電腦版（右側欄／浮窗）</h4>
                    <div class="panel pad detail">
                        {#key travelDemo}
                            <TravelEditor
                                draft={demoTravelDraft}
                                onsave={onDemoTravelSave}
                                oncancel={() => (travelSavedNote = "已取消編輯")}
                                onreset={() => (travelSavedNote = "觸發恢復自動計算")}
                            />
                        {/key}
                    </div>
                </div>
                <div class="subdemo" data-subcomp="TravelEditor (phone)">
                    <h4>手機變體（<code>phone</code> 底部面板內）</h4>
                    <div class="phone frame short padpanel">
                        <div class="sheetcard">
                            {#key travelDemo}
                                <TravelEditor
                                    phone
                                    draft={demoTravelDraft}
                                    onsave={onDemoTravelSave}
                                    oncancel={() => (travelSavedNote = "已取消編輯")}
                                    onreset={() => (travelSavedNote = "觸發恢復自動計算")}
                                />
                            {/key}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    </div>

    <h2>平台專屬互動元件與動畫</h2>
    <div class="grid">
        <section class="card" data-comp="Splitter">
            <h3>分隔線 Splitter（電腦）</h3>
            <p>拖動中間垂直分隔線按比例調整欄寬，雙擊還原預設比例（38%）</p>
            <div class="splitdemo" bind:clientWidth={splitTotal}>
                <div class="splitpane" style:width="{splitLeftW}px">左側欄 {Math.round(splitLeftW)}px</div>
                <Splitter bind:ratio={splitRatio} total={splitTotal} min={splitMin} max={splitMax} initial={0.38} key="catalog-demo" label="調整示範欄寬" />
                <div class="splitpane grow">右側主內容（自動填滿）</div>
            </div>
        </section>

        <section class="card" data-comp="SwipeRow">
            <h3>往左滑操作 SwipeRow（手機） ＋ <code>springTo</code> 回彈</h3>
            <p>往左滑展開複製、編輯與刪除，繼續滑到底刪除；往右拉則有橡皮筋回彈阻力（滑鼠也能拖動試用）</p>
            <div class="phone frame short">
                <div class="scrollpad compact"><div class="stack">{#each cards.slice(0, 3) as p (p.name)}<TripCard key={"sw" + p.name} phone what="景點" shell row={p} oncopy={noop} />{/each}</div></div>
            </div>
        </section>

        <section class="card wide" data-comp="DragDock">
            <h3>側邊拖移捷徑 DragDock（手機） ＋ <code>dockSlide</code> / <code>landAfterJump</code></h3>
            <p>完全由基礎元件 <code>GlassSurface</code>、<code>HoldTarget</code> 與 <code>Icon</code> 組成；拖進右側行程圖示展開天數並停 0.35 秒切換頁面（直接放開則加到那一天最後，跳到那一天後卡片落進去）</p>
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
            <div class="subdemo" data-subcomp="DragDock (GlassSurface + HoldTarget + Icon)">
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
            </div>
        </section>
    </div>
</div>

<!-- 色表的一格：顏色是色塊；標籤是寫了字的色塊；陰影是套上陰影的小卡片；百分比、rgb 數字只寫值 -->
{#snippet sample(s: Swatch, theme: "light" | "dark")}
    {@const v = theme === "light" ? s.light : s.dark}
    {#if s.kind === "shadow"}
        <span class="shadowcard" style:background={theme === "light" ? themeBg.lightCard : themeBg.darkCard} style:box-shadow={v}></span>
    {:else if s.kind === "color" && s.name.startsWith("tag-") && s.name !== "tag-ink"}
        <span class="tagchip" style:background={v} style:color={theme === "light" ? tagInk.light : tagInk.dark}>{s.note}</span>
    {:else if s.kind === "color"}
        <span class="colorchip" style:background={v}></span>
    {:else if s.name === "shadow-rgb"}
        <span class="colorchip" style:background="rgb({v})"></span>
    {:else}
        <span class="valuechip" style:color={theme === "light" ? "#1d1d1f" : "#f5f5f7"}>{v}</span>
    {/if}
{/snippet}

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
        margin-left: 4px;
        font-size: 12px;
        font-weight: var(--regular);
        color: var(--accent-text);
    }
    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
        gap: 14px;
    }
    .grid.two {
        grid-template-columns: repeat(auto-fill, minmax(min(480px, 100%), 1fr));
    }
    .grid.two.tight {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .card {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
        padding: 18px 18px 40px;
        border-radius: 14px;
        background: var(--card);
    }
    .card.wide {
        grid-column: 1 / -1;
    }
    /* 右下角標示元件名稱（區塊卡片與每個子示範共用同一種中性色標記） */
    .card[data-comp]::after,
    .subdemo[data-subcomp]::after {
        position: absolute;
        padding: 2px 8px;
        border-radius: 6px;
        background: var(--sub);
        color: var(--ink2);
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        font-weight: var(--bold);
        line-height: 1.4;
        letter-spacing: 0.01em;
        pointer-events: none;
    }
    .card[data-comp]::after {
        content: attr(data-comp);
        right: 12px;
        bottom: 10px;
    }
    .subdemo {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
        padding-bottom: 28px;
    }
    .subdemo[data-subcomp]::after {
        content: attr(data-subcomp);
        right: 0;
        bottom: 0;
        font-weight: var(--regular);
    }
    h3 {
        margin: 0;
        font-size: 16px;
        font-weight: var(--bold);
    }
    h4 {
        margin: 0;
        font-size: 14px;
        font-weight: var(--bold);
    }
    .notes {
        margin: 0;
        padding-left: 18px;
        color: var(--ink2);
        font-size: 13px;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    /* Icon 基礎示範 */
    .ic-cell {
        width: 34px;
        height: 34px;
        border-radius: 8px;
        background: var(--sub);
        color: var(--ink);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .ic-box {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 8px;
        background: var(--sub);
        color: var(--ink);
        font-size: 12px;
    }
    /* GlassSurface 與 HoldTarget 示範舞台（格子背景讓毛玻璃效果一目了然） */
    .glass-stage,
    .hold-stage {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 16px;
        border-radius: 12px;
        background:
            radial-gradient(circle at 24% 40%, color-mix(in srgb, var(--accent) 42%, transparent) 0, transparent 48%),
            radial-gradient(circle at 76% 65%, color-mix(in srgb, var(--sec-soft) 90%, transparent) 0, transparent 52%),
            var(--bg);
    }
    .glass-stage :global(.demo-pill) {
        width: 52px;
        height: 52px;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .glass-stage :global(.demo-chip) {
        height: 44px;
        padding: 0 16px;
        display: flex;
        align-items: center;
        font-size: 13px;
        font-weight: var(--bold);
    }
    .glass-stage :global(.demo-bar) {
        width: 100%;
        height: 52px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        font-weight: var(--bold);
    }
    .hold-stage {
        justify-content: center;
        min-height: 82px;
    }
    .hold-stage :global(.hold-pill) {
        width: 52px;
        height: 52px;
        overflow: hidden;
        transition:
            background-color 0.15s var(--ease),
            color 0.15s var(--ease),
            transform var(--ease-time) var(--ease);
    }
    .hold-stage :global(.hold-pill.on) {
        background: var(--accent);
        color: var(--accent-ink);
        transform: scale(1.08);
    }
    .hdn {
        font-size: 14px;
        font-weight: var(--bold);
        line-height: 1;
    }
    .hdd {
        font-size: 11px;
        line-height: 1;
        color: var(--ink2);
    }
    .hdd.on {
        color: var(--accent-ink);
        opacity: 0.72;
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
    .top {
        margin-top: 8px;
    }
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
    /* TextField 編輯表單組合示範 */
    .tf-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
        gap: 10px;
    }
    .phone .tf-row {
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
    }
    .tf-row-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }
    .tf-states {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
        gap: 10px;
    }
    .tf-item {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
    }
    /* 色表 */
    .swatches {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
        gap: 12px 16px;
    }
    .sw {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: 12px;
    }
    .pair {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .arrow {
        font-size: 13px;
        color: var(--ink2);
    }
    /* 色塊放在各自主題的區塊底色上（半透明的顏色才看得準） */
    .chip {
        display: grid;
        place-items: center;
        width: 64px;
        height: 48px;
        padding: 6px;
        box-sizing: border-box;
        border-radius: 10px;
        box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.25);
    }
    .colorchip {
        width: 100%;
        height: 100%;
        border-radius: 6px;
        box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.3);
    }
    .tagchip {
        display: flex;
        align-items: center;
        height: 22px;
        padding: 0 8px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 450;
        white-space: nowrap;
    }
    .shadowcard {
        width: 40px;
        height: 26px;
        border-radius: 8px;
    }
    .valuechip {
        font-size: 12px;
        font-weight: var(--bold);
    }
    .swinfo {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
    }
    .swname {
        margin: 0;
        font-size: 13px;
        font-weight: var(--bold);
        color: var(--ink);
    }
    .swnote {
        font-size: 12px;
        color: var(--ink2);
    }
    .swval {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        color: var(--ink2);
        overflow-wrap: anywhere;
    }
    .swval .k {
        margin-right: 6px;
        font-family: var(--font);
        font-weight: var(--bold);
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
    .timeline {
        position: relative;
        display: flex;
        flex-direction: column;
    }
    .detail {
        max-width: 480px;
    }
    /* 日期列水平換頁預覽區 */
    .slide-stage {
        position: relative;
        display: grid;
        overflow: hidden;
        min-height: 76px;
    }
    .slide-stage.compact {
        min-height: 76px;
    }
    .slide-pane {
        grid-area: 1 / 1;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 13px;
        color: var(--ink2);
    }
    .slide-pane strong {
        color: var(--ink);
        font-size: 16px;
    }
    .slide-stage > :global(.leaving) {
        position: absolute;
        inset: 0 0 auto 0;
        width: 100%;
        pointer-events: none;
    }
    /* 電腦詳情浮窗進出預覽區 */
    .pop-stage {
        position: relative;
        overflow: hidden;
        border-radius: 14px;
        padding: 12px;
        background: var(--bg);
    }
    .pop-drawer {
        position: absolute;
        top: 12px;
        right: 16px;
        bottom: 12px;
        width: min(360px, calc(100% - 32px));
        padding: 14px;
        box-sizing: border-box;
        overflow-y: auto;
        border-radius: 14px;
        background: var(--panel);
        box-shadow: var(--pop-shadow);
    }
    /* 電腦 Splitter 示範 */
    .splitdemo {
        display: flex;
        align-items: stretch;
        height: 150px;
        padding: 10px;
        border-radius: 14px;
        background: var(--bg);
        box-sizing: border-box;
    }
    .splitpane {
        flex: none;
        border-radius: 12px;
        background: var(--panel);
        padding: 12px;
        box-sizing: border-box;
        font-size: 13px;
        color: var(--ink2);
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
    }
    .splitpane.grow {
        flex: 1;
        min-width: 0;
    }
    /* 手機預覽框 */
    .frame {
        position: relative;
        width: 100%;
        max-width: 402px;
        height: 520px;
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
    .frame.padpanel {
        padding: 16px;
        border-radius: 18px;
        max-width: none;
        box-sizing: border-box;
        overflow: visible;
    }
    .sheetcard {
        border-radius: 14px;
        padding: 14px;
        background: var(--panel);
        box-shadow: var(--pop-shadow);
    }
    .frame.navframe {
        height: 220px;
    }
    .dock-stage {
        min-height: 360px;
        transform: translateZ(0);
    }
    .scrollpad {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 16px 16px 100px;
    }
    .scrollpad.compact {
        padding: 16px;
    }
    .tabwrap {
        position: absolute;
        left: 16px;
        right: 16px;
        bottom: 12px;
    }
</style>
