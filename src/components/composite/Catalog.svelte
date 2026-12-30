<script lang="ts">
    import { onMount } from "svelte";
    import {
        Avatar, Button, ChoiceChip, ChoiceRow, FilterGroup, type FilterOption, GlassSurface, HoldTarget, Icon,
        IconButton, ListRow, MetaLine, NavBar, RowActions, Segmented, SelectField, Tag, TextField, ThemeToggle, TopBar,
    } from "@toolbox/shared/ui";
    import { BottomSheet, SwipeRow } from "@toolbox/shared/ui/phone";
    import Spec from "@toolbox/shared/Spec.svelte";
    import { ModalDialog, Splitter, loadRatio } from "@toolbox/shared/ui/desktop";
    import { ic, type IconName } from "@toolbox/shared/icons";
    import { original, palette, tagInk, themeBg, type Swatch } from "@toolbox/shared/palette";
    import {
        dockSlide, FAST_MS, MEDIUM_MS, MOVE_MS, QUICK_MS, fadeZoom, popSlide, reflow, settle, slideAway, slideBack, slideIn, slideOut,
        SHEET_IN_MS, SHEET_OUT_MS, SLIDE_IN_MS, SLIDE_OUT_MS, SLOW_MS,
        SMOOTH_OUT, SWAP_EASE, SWAP_MS, ZOOM_IN_MS, ZOOM_OUT_MS,
    } from "@toolbox/shared/ui/motion";
    import { minutesOk } from "@toolbox/shared/ui/numberInput";
    import { springTo } from "@toolbox/shared/ui/spring";

    // site：site.json 的網站名稱和副標（由頁面傳進來；這個資料夾沒有 tsconfig，不能直接 import JSON），PageMeta 的範例用
    let {
        section,
        title,
        site = { title: "", subtitle: "" },
        projects = [],
    }: {
        section: "base" | "composite" | "motion" | "palette";
        title: string;
        site?: { title: string; subtitle: string };
        // 各專案的 PageMeta（project.json 的標題、說明，預覽圖是 /og/<slug>.png）
        projects?: { slug: string; title: string; description: string }[];
    } = $props();

    const members = [
        { name: "華", color: "#8575bf" },
        { name: "美", color: "#76b1c0" },
    ];
    const catTag = { 景點: "var(--tag-sight)", 美食: "var(--tag-food)", 購物: "var(--tag-shop)", 其他: "var(--tag-other)" };
    const priorityTag = { 必去: "var(--tag-must)", 想去: "var(--tag-want)" };
    const tipTag = {
        pitfall: ["踩雷", "var(--tag-pitfall)"],
        food: ["美食", "var(--tag-food)"],
        info: ["資訊", "var(--tag-info)"],
    };
    const bookedTag = "var(--tag-booked)";
    const remindTag = "var(--tag-other)";
    const UNTAGGED_VALUE = "__untagged__";
    const UNTAGGED_BG = "var(--tag-none)";
    const noop = () => {};
    let previewTab = $state("trip");

    // 互動狀態：元件頁裡所有示範都可以實際點按與輸入
    let filterSm = $state<string[]>(["景點", "美食"]);
    let filterPri = $state<string[]>([]);
    let filterMd = $state<string[]>([]);
    const filterSmOpts: FilterOption[] = [
        { value: "景點", label: "景點", bg: catTag["景點"] },
        { value: "美食", label: "美食", bg: catTag["美食"] },
        { value: "購物", label: "購物", bg: catTag["購物"] },
        { value: "其他", label: "其他", bg: catTag["其他"] },
        { value: UNTAGGED_VALUE, label: "無", bg: UNTAGGED_BG },
    ];
    const filterPriOpts: FilterOption[] = [
        { value: "必去", label: "必去", bg: priorityTag["必去"] },
        { value: "想去", label: "想去", bg: priorityTag["想去"] },
        { value: UNTAGGED_VALUE, label: "無", bg: UNTAGGED_BG },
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
    // 元件目錄的示範都可以操作（不跳轉、不彈出）：選項點了會切換，目標格滑鼠移上去會開始停留進度
    let chipOn = $state([false, true, false, true, true, true, true]);
    let payer = $state(0);
    const syncStates = [
        ["local", "只存在這台裝置"],
        ["connecting", "正在連線"],
        ["connected", "已同步"],
        ["offline", "離線"],
        ["denied", "連結沒有權限"],
    ] as const;
    let rowPick = $state(0);
    let rowPicks = $state([true, false, true]);
    let holdHover = $state([false, false]);
    let nav = $state("trip");
    let tab = $state("trip");
    let selCat = $state("景點");
    let selCode = $state("JPY");
    const CODES = [
        { value: "JPY", label: "JPY", detail: "日圓", mark: "¥" },
        { value: "TWD", label: "TWD", detail: "新台幣", mark: "$" },
        { value: "USD", label: "USD", detail: "美元", mark: "$" },
        { value: "EUR", label: "EUR", detail: "歐元", mark: "€" },
    ];
    const findCode = (text: string) => CODES.filter((c) => (c.value + c.detail + c.mark).toLowerCase().includes(text.trim().toLowerCase()));
    let selPhoneCat = $state("美食");
    let selKind = $state("時間");
    let selTip = $state("踩雷");
    const kindOpts = [
        { value: "時間", label: "時間", icon: ic.clock },
        { value: "地址", label: "地址", icon: ic.loc },
    ];
    const tipOpts = Object.values(tipTag).map(([label, bg]) => ({ value: label, label, bg }));
    let demoDate = $state("2027-03-01");
    let demoCode = $state(`# 行程檔的一部分
trip:
  name: 東京五日遊
  start: "2027-03-01"
days:
  - items:
      - place: 淺草寺
        stay: 90 # 分鐘
        reserved: true
        tags: [景點, 必去]
        note: |
          大燈籠前拍照
          人多時往旁邊站`);
    // 列表列示範：點了會選取；刪除要再確認一次（只改這裡的示範）
    let rowSel = $state("tokyo");
    let resultSel = $state("");
    let stopSel = $state("新宿中央公園");
    const demoCosts = [["華", "$4,527.00", "$0.00"], ["美", "$464.00", "$1,617.00"]];
    const demoResults = [
        ["新宿御苑", "東京都新宿區內藤町 11"],
        ["新宿中央公園", "東京都新宿區西新宿 2 丁目 11"],
        ["新宿站", ""],
    ];
    let lessonSel = $state("第4課");
    const demoLessons = [
        ["第4課", "働く、休む（休憩）、終わる、起きる、寝る"],
        ["第5課", "行く、帰る、来る"],
        ["第14課", "手伝う、急ぐ、消す、電気を点ける、話す、待つ、持つ、呼ぶ、曲がる、取る、雨が降る、開ける、閉める、見せる、止める、始める"],
        ["第15課", "使う、置く、立つ、座る、住む、作る、売る、知る、思い出す"],
    ];
    let rowAsk = $state(false);
    const catOpts = [
        { value: "", label: "無" },
        { value: "景點", label: "景點", bg: catTag["景點"] },
        { value: "美食", label: "美食", bg: catTag["美食"] },
        { value: "購物", label: "購物", bg: catTag["購物"] },
        { value: "其他", label: "其他", bg: catTag["其他"] },
    ];

    let sheet = $state(false);
    let sheetGuard = $state(false);
    let sheetMin = $state("90");
    let motionSheet = $state(false);
    let motionPop = $state(false);
    let motionDock = $state(false);
    let motionDialog = $state(false);
    let motionSort = $state("date");
    let settleRoot = $state<HTMLElement>();
    let settleEdit = $state(false);
    let settleName = $state("淺草寺");
    let settleMin = $state("90");
    let motionCopied = $state(false);
    let copiedTimer = 0;
    let motionView = $state("列表");
    let motionOrder = $state(["標題", "日期", "分類"]);
    let motionPage = $state(1);
    let motionOffset = $state(0);
    let motionForward = true;
    let stopSpring: (() => void) | undefined;
    let retainedPane: HTMLDivElement;
    let away = $state(false);
    let draft = $state("保留我的輸入");

    onMount(() => {
        if (section === "base") splitRatio = loadRatio("catalog-demo", 0.38);
        return () => {
            stopSpring?.();
            clearTimeout(copiedTimer);
        };
    });

    // 只示範文字替換，不寫入剪貼簿
    function playCopied() {
        motionCopied = true;
        clearTimeout(copiedTimer);
        copiedTimer = window.setTimeout(() => (motionCopied = false), 1800);
    }

    function playSpring() {
        stopSpring?.();
        const target = motionForward ? 100 : 0;
        motionForward = !motionForward;
        stopSpring = springTo(motionOffset, target, 0, (value) => (motionOffset = value));
    }

    function toggleRetainedPane() {
        away = !away;
        if (away) {
            slideAway(retainedPane, 1, 0, () => (retainedPane.hidden = true));
        } else {
            retainedPane.hidden = false;
            slideBack(retainedPane, -1);
        }
    }

    // 電腦 Splitter 示範（比例與防夾範圍）
    let splitTotal = $state(520);
    let splitRatio = $state(0.38);
    const splitMin = 120;
    const splitMax = $derived(Math.max(180, splitTotal - 180));
    const splitLeftW = $derived(Math.min(splitMax, Math.max(splitMin, splitRatio * splitTotal)));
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
        ["route", "route"],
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

<div class="catalog">
    {#if section === "base"}
        <h2 class="catalog-h2" id="base">基礎元件</h2>
        <p class="intro">每個元件只負責一項操作或一種資訊。主要動作用黃色，靜態強調用藍色，警告另加文字或圖示。</p>
        <div class="grid">
            <section class="card" data-comp="Button">
                <h3 class="catalog-h3">按鈕 Button</h3>
                <p class="catalog-file"><code>packages/shared/components/base/Button.svelte</code></p>
                <p class="catalog-p">同一組操作只突出一個主要動作。按鈕文字要說明結果，例如「儲存」或「刪除」。</p>
                <div class="specs">
                    <Spec name="Button" note="手機的新增地點、加入行程"><Button label="＋ 加入行程" /></Spec>
                    <Spec name="Button" variant={'size="sm"'} note="電腦的新增地點、加入行程、導航"><Button size="sm" label="＋ 加入行程" /></Spec>
                    <Spec name="Button" variant={'size="lg"'} note="手機底部面板裡的主要操作"><Button size="lg" label="前往開啟共用與同步" /></Spec>
                    <Spec name="Button" variant={'variant="floating" size="lg"'} note="手機右下角的主要操作"><Button variant="floating" size="lg" label="＋ 新增帳目" /></Spec>
                    <Spec name="Button" variant={'variant="soft"'}><Button variant="soft" label="移回景點池" /></Spec>
                    <Spec name="Button" variant={'variant="soft" tone="warn"'}><Button variant="soft" tone="warn" label="刪除行程" /></Spec>
                    <Spec name="Button" variant={'variant="link"'}><Button variant="link" label="＋ 新增" /></Spec>
                    <Spec name="Button" variant={'variant="plain"'}><Button variant="plain" label="行程清單" icon={ic.back} /></Spec>
                    <Spec name="Button" variant={'variant="plain" tone="warn"'}><Button variant="plain" tone="warn" label="刪除行程" /></Spec>
                    <Spec name="Button" variant={'variant="pill"'} note="跟著內容臨時出現的按鈕，例如交通提示的重新計算、保留"><span class="pills"><Button variant="pill" label="重新計算" /><Button variant="pill" label="保留" /></span></Spec>
                    <Spec name="Button" variant="ariaLabel" note="同一個畫面有好幾個一樣的文字時，給報讀軟體完整的名稱"><span class="pills"><Button variant="soft" size="sm" label="複製" ariaLabel="複製銀行代號" /><Button variant="soft" size="sm" label="複製" ariaLabel="複製帳戶" /></span></Spec>
                    <Spec name="Button" variant="disabled"><Button label="停用" disabled /></Spec>
                </div>
            </section>

            <section class="card" data-comp="IconButton">
                <h3 class="catalog-h3">圖示按鈕 IconButton</h3>
                <p class="catalog-file"><code>packages/shared/components/base/IconButton.svelte</code></p>
                <p class="catalog-p">只有圖示的按鈕。預設 40px，放在電腦頂欄時是 36px；手機頂欄用 44px。</p>
                <div class="specs">
                    <Spec name="IconButton"><IconButton icon={ic.undo} label="復原" /></Spec>
                    <Spec name="IconButton" variant={'size="sm" filled'}><IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled /></Spec>
                    <Spec name="IconButton" variant={'size="lg"'}><IconButton icon={ic.undo} label="復原" size="lg" /></Spec>
                    <Spec name="IconButton" variant={'size="lg" tone="primary"'}><IconButton icon={ic.share} label="共用" size="lg" tone="primary" /></Spec>
                    <Spec name="IconButton" variant="disabled"><IconButton icon={ic.undo} label="沒有可以復原的操作" disabled /></Spec>
                    <Spec name="IconButton" variant={"turn={180}"}><IconButton icon={ic.theme} label="旋轉測試" turn={180} /></Spec>
                </div>
            </section>

            <section class="card" data-comp="Icon">
                <h3 class="catalog-h3">圖示 Icon</h3>
                <p class="catalog-file"><code>packages/shared/components/base/Icon.svelte</code></p>
                <p class="catalog-p">共用 56×56 向量圖示。<code class="catalog-code">shift</code> 修正圖形的重心，讓圖示看起來置中。</p>
                <div class="specs">
                    <Spec name="Icon" wide>
                        <div class="demo">
                            {#each iconSamples as [name, k] (k)}
                                <span class="ic-cell" title={name}><Icon d={ic[k]} /></span>
                            {/each}
                        </div>
                    </Spec>
                    <Spec name="Icon" variant={"size={12}"}><span class="ic-cell"><Icon d={ic.tram} size={12} /></span></Spec>
                    <Spec name="Icon" variant={"size={16}"}><span class="ic-cell"><Icon d={ic.tram} size={16} /></span></Spec>
                    <Spec name="Icon" variant={"size={20}"}><span class="ic-cell"><Icon d={ic.tram} size={20} /></span></Spec>
                    <Spec name="Icon" variant={"size={24}"}><span class="ic-cell"><Icon d={ic.pin} size={24} /></span></Spec>
                    <Spec name="Icon" variant={"size={24} shift"}><span class="ic-cell"><Icon d={ic.pin} size={24} shift /></span></Spec>
                </div>
            </section>

            <section class="card" data-comp="Tag">
                <h3 class="catalog-h3">標籤 Tag</h3>
                <p class="catalog-file"><code>packages/shared/components/base/Tag.svelte</code></p>
                <p class="catalog-p">標籤只描述分類或狀態。需要改變篩選條件時，改用篩選按鈕組。</p>
                <div class="specs">
                    <Spec name="Tag">{#each tagList.slice(0, 4) as [l, bg] (l)}<Tag label={l} {bg} />{/each}</Spec>
                    <Spec name="Tag" variant={'size="md"'} wide><div class="demo">{#each tagList as [l, bg] (l)}<Tag label={l} {bg} size="md" />{/each}</div></Spec>
                </div>
            </section>

            <section class="card" data-comp="ChoiceChip">
                <h3 class="catalog-h3">選項 ChoiceChip</h3>
                <p class="catalog-file"><code>packages/shared/components/base/ChoiceChip.svelte</code></p>
                <p class="catalog-p">單一選項。用在日期列（<code class="catalog-code">DateStrip</code>）、交通的銜接方式和單一開關。</p>
                <div class="specs">
                    <Spec name="ChoiceChip"><ChoiceChip label="D2 3/2（二）" on={chipOn[0]} onclick={() => (chipOn[0] = !chipOn[0])} /></Spec>
                    <Spec name="ChoiceChip" variant="on"><ChoiceChip label="D1 3/1（一）" on={chipOn[1]} onclick={() => (chipOn[1] = !chipOn[1])} /></Spec>
                    <Spec name="ChoiceChip" variant={'size="sm"'}><ChoiceChip label="直通運轉" size="sm" on={chipOn[2]} onclick={() => (chipOn[2] = !chipOn[2])} /></Spec>
                    <Spec name="ChoiceChip" variant={'size="sm" on'}><ChoiceChip label="轉乘" size="sm" on={chipOn[3]} onclick={() => (chipOn[3] = !chipOn[3])} /></Spec>
                    <Spec name="ChoiceChip" variant={'tone="accent" on'}><ChoiceChip label="預約" tone="accent" on={chipOn[4]} onclick={() => (chipOn[4] = !chipOn[4])} /></Spec>
                    <Spec name="ChoiceChip" variant={'tone="accent" size="sm" on'}><ChoiceChip label="預約" size="sm" tone="accent" on={chipOn[5]} onclick={() => (chipOn[5] = !chipOn[5])} /></Spec>
                    <Spec name="ChoiceChip" variant="touch" note="和手機的欄位排在同一列，可以點的高度是 44px"><ChoiceChip label="預約" tone="accent" touch on={chipOn[6]} onclick={() => (chipOn[6] = !chipOn[6])} /></Spec>
                    <Spec name="ChoiceChip" variant="lead" note="前面放頭像，例如付款人">
                        {#each members as m, i (m.name)}
                            <ChoiceChip label={m.name} on={payer === i} onclick={() => (payer = i)}>{#snippet lead()}<Avatar name={m.name} color={m.color} />{/snippet}</ChoiceChip>
                        {/each}
                    </Spec>
                </div>
            </section>

            <section class="card" data-comp="ChoiceRow">
                <h3 class="catalog-h3">選項列 ChoiceRow</h3>
                <p class="catalog-file"><code>packages/shared/components/base/ChoiceRow.svelte</code></p>
                <p class="catalog-p">整列都可以點的單選或多選，內容可以放數學式和程式碼。選中的再按一次會取消。</p>
                <div class="specs">
                    <Spec name="ChoiceRow" wide>
                        <div class="choices" role="radiogroup" aria-label="單選示範">
                            {#each ["一個 generator", "兩個 generator", "沒有 generator"] as t, i (t)}<ChoiceRow name="demo-radio" checked={rowPick === i} onpick={() => (rowPick = rowPick === i ? -1 : i)}>{t}</ChoiceRow>{/each}
                        </div>
                    </Spec>
                    <Spec name="ChoiceRow" variant={'type="checkbox"'} wide>
                        <div class="choices" role="group" aria-label="多選示範">
                            {#each ["交換律", "結合律", "有 identity"] as t, i (t)}<ChoiceRow type="checkbox" name="demo-check" checked={rowPicks[i]} onpick={() => (rowPicks[i] = !rowPicks[i])}>{t}</ChoiceRow>{/each}
                        </div>
                    </Spec>
                    <Spec name="ChoiceRow" variant="disabled" wide>
                        <div class="choices"><ChoiceRow name="demo-disabled" checked disabled>停用</ChoiceRow></div>
                    </Spec>
                    <Spec name="ChoiceRow" variant="result" note="批改後不能修改" wide>
                        <div class="choices" role="group" aria-label="批改結果示範">
                            <ChoiceRow type="checkbox" name="demo-result" checked result="right"><span class="result">right：選對<span role="img" aria-label="正確答案"><Icon d={ic.check} size={20} /></span></span></ChoiceRow>
                            <ChoiceRow type="checkbox" name="demo-result" checked result="wrong"><span class="result">wrong：選錯<span role="img" aria-label="選錯"><Icon d={ic.close} size={20} /></span></span></ChoiceRow>
                            <ChoiceRow type="checkbox" name="demo-result" result="missed"><span class="result">missed：該選卻沒有選<span role="img" aria-label="正確答案"><Icon d={ic.check} size={20} /></span></span></ChoiceRow>
                            <ChoiceRow type="checkbox" name="demo-result" result="none">none：其他選項</ChoiceRow>
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card" data-comp="Avatar">
                <h3 class="catalog-h3">成員頭像與同步狀態 Avatar</h3>
                <p class="catalog-file"><code>packages/shared/components/base/Avatar.svelte</code></p>
                <p class="catalog-p">成員的圓形頭像和已同步的指示點，頂欄（<code class="catalog-code">TopBar</code>）和旅攜歸的分帳使用。傳入完整的名稱，圓圈裡只顯示第一個字；底色太淺時調深，白字的對比至少 4.5:1。</p>
                <div class="specs">
                    <Spec name="Avatar"><Avatar name={members[0].name} color={members[0].color} /></Spec>
                    <Spec name="Avatar" note="很長的名稱、英文和表情符號">{#each ["歐陽娜娜的朋友", "alexandra", "👨‍👩‍👧 全家"] as name (name)}<Avatar {name} color={members[0].color} />{/each}</Spec>
                    <Spec name="Avatar" note="淺色和深色的 color">{#each ["#f7cb0d", "#76b1c0", "#e58f4e", "#4c6293"] as color (color)}<Avatar name="明" {color} />{/each}</Spec>
                    <Spec name="Avatar" variant={"members synced"}><Avatar {members} synced /></Spec>
                    <Spec name="Avatar" variant={"members synced phone"}><Avatar {members} synced phone /></Spec>
                    {#each syncStates as [status, text] (status)}
                        <Spec name="Avatar" variant={`members status="${status}"`} note={text}><Avatar {members} {status} /></Spec>
                    {/each}
                    <Spec name="Avatar" variant={"members={[]} status phone"} note="手機頂欄只放狀態">{#each syncStates as [status] (status)}<Avatar members={[]} {status} phone />{/each}</Spec>
                </div>
            </section>

            <section class="card" data-comp="GlassSurface">
                <h3 class="catalog-h3">毛玻璃懸浮容器 GlassSurface</h3>
                <p class="catalog-file"><code>packages/shared/components/base/GlassSurface.svelte</code></p>
                <p class="catalog-p">半透明底色、背景模糊和陰影。手機分頁列和拖移時的日期面板（<code class="catalog-code">DragDock</code>）使用。</p>
                <div class="specs">
                    <Spec name="GlassSurface">
                        <div class="glass-stage">
                            <GlassSurface radius="var(--radius-full)" class="demo-pill"><Icon d={ic.pin} size={24} shift /></GlassSurface>
                        </div>
                    </Spec>
                    <Spec name="GlassSurface" variant={'shadow="bar"'}>
                        <div class="glass-stage">
                            <GlassSurface shadow="bar" radius="var(--radius-full)" class="demo-bar"><span class="t">分頁列的外層</span></GlassSurface>
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card" data-comp="HoldTarget">
                <h3 class="catalog-h3">停留進度目標格 HoldTarget</h3>
                <p class="catalog-file"><code>packages/shared/components/base/HoldTarget.svelte</code></p>
                <p class="catalog-p">拖移時停在目標上 0.35 秒會換頁。用在拖移時的日期面板（<code class="catalog-code">DragDock</code>）和景點池的目標。</p>
                <div class="specs">
                    <Spec name="HoldTarget" variant="bar" note="滑鼠移上去會開始停留進度">
                        <div class="hold-stage">
                            <HoldTarget bar active={holdHover[0]} progress={holdHover[0]} onpointerenter={() => (holdHover[0] = true)} onpointerleave={() => (holdHover[0] = false)}><span class="hdn t">D2</span><span class="hdd t" class:on={holdHover[0]}>3/2</span></HoldTarget>
                        </div>
                    </Spec>
                    <Spec name="HoldTarget" variant="bar active">
                        <div class="hold-stage"><HoldTarget bar active><span class="hdn t">D2</span><span class="hdd t on">3/2</span></HoldTarget></div>
                    </Spec>
                    <Spec name="HoldTarget" variant="bar active progress">
                        <div class="hold-stage"><HoldTarget bar active progress><span class="hdn t">D2</span><span class="hdd t on">3/2</span></HoldTarget></div>
                    </Spec>
                    <Spec name="HoldTarget" variant="fill active">
                        <div class="hold-stage">
                            <GlassSurface radius="var(--radius-full)" class="hold-pill on"><HoldTarget fill active progress={holdHover[1]} onpointerenter={() => (holdHover[1] = true)} onpointerleave={() => (holdHover[1] = false)}><Icon d={ic.pin} size={24} shift /></HoldTarget></GlassSurface>
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card" data-comp="Splitter">
                <h3 class="catalog-h3">分隔線 Splitter（電腦）</h3>
                <p class="catalog-file"><code>packages/shared/components/base/Splitter.svelte</code></p>
                <p class="catalog-p">拖動中間的線，依比例調整兩欄的寬度。按兩下回到預設比例（38%）。</p>
                <div class="specs">
                    <Spec name="Splitter" wide>
                        <div class="splitdemo" bind:clientWidth={splitTotal}>
                            <div class="splitpane" style:width="{splitLeftW}px">左側欄 {Math.round(splitLeftW)}px</div>
                            <Splitter bind:ratio={splitRatio} total={splitTotal} min={splitMin} max={splitMax} initial={0.38} key="catalog-demo" label="調整示範欄寬" />
                            <div class="splitpane grow">右側主內容（自動填滿）</div>
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card wide" data-comp="TextField">
                <h3 class="catalog-h3">輸入框 TextField</h3>
                <p class="catalog-file"><code>packages/shared/components/base/TextField.svelte</code></p>
                <p class="catalog-p">搜尋欄和表單的輸入框。電腦預設高 36px、字 14px；手機（<code class="catalog-code">phone</code>）高 44px、字 16px，避免 iOS Safari 放大畫面。</p>
                <div class="specs tf-specs">
                    <Spec name="TextField"><TextField value="淺草寺" label="預設輸入框示範" /></Spec>
                    <Spec name="TextField" variant={'type="search"'}><TextField type="search" value="" label="搜尋示範" placeholder="搜尋名稱、地址、筆記" /></Spec>
                    <Spec name="TextField" variant={'type="password"'}><TextField type="password" value="password" label="密碼示範" /></Spec>
                    <Spec name="TextField" variant="wrap clearable"><TextField value="輸入地點名稱或貼上 Google 地圖網址，超過寬度時自動換行" wrap clearable label="自動換行示範" /></Spec>
                    <Spec name="TextField" variant="autogrow"><TextField value={"大燈籠前拍照\n人多時往旁邊站"} autogrow label="自動變高示範" /></Spec>
                    <Spec name="TextField" variant={'type="time"'}><TextField value="" type="time" placeholder="14:23" label="時間示範" /></Spec>
                    <Spec name="TextField" variant={'type="time" tone="accent"'}><TextField value="16:38" type="time" tone="accent" label="固定時間示範" /></Spec>
                    <Spec name="TextField" variant={'type="number" unit="分"'}><TextField value="90" type="number" unit="分" align="right" label="數字示範" /></Spec>
                    <Spec name="TextField" variant={'type="number" prefix="JPY ¥"'}><TextField value="1200" type="number" prefix="JPY ¥" align="right" clearable label="幣別示範" /></Spec>
                    <Spec name="TextField" variant="keep" note="頁面上的文字原地變成欄位"><TextField value="雷門口集合" keep clearable label="保留原文示範" /></Spec>
                    <Spec name="TextField" variant={'keep textSize="title" wrap'}><TextField value="淺草寺" keep textSize="title" wrap label="標題大小示範" /></Spec>
                    <Spec name="TextField" variant={'keep type="number" unit="分"'}><TextField value="90" keep type="number" min={0} unit="分" align="right" label="保留數字示範" /></Spec>
                    <Spec name="TextField" variant={"icon={ic.loc}"}><TextField value="" icon={ic.loc} label="前置圖示示範" placeholder="貼上 Google 地圖網址" /></Spec>
                    <Spec name="TextField" variant={'type="date"'}><TextField bind:value={demoDate} type="date" label="日期示範" /></Spec>
                    <Spec name="TextField" variant="readonly"><TextField value="https://tool.actcfx.net/trip/#/k/demo.view" readonly label="唯讀示範" /></Spec>
                    <Spec name="TextField" variant="disabled"><TextField value="由住宿設定自動產生" label="停用示範" disabled /></Spec>
                    <Spec name="TextField" variant="invalid"><TextField value="abc" unit="分" align="right" label="錯誤示範" invalid hint="請輸入數字" /></Spec>
                    <Spec name="TextField" variant={'type="code"'} wide><TextField type="code" rows={8} bind:value={demoCode} label="程式碼示範" /></Spec>
                    <Spec name="TextField" variant={'type="code" readonly phone'} wide><div class="phone frame short padpanel"><TextField type="code" phone rows={6} value={demoCode} readonly label="手機程式碼示範" /></div></Spec>
                    <Spec name="TextField" variant="phone">
                        <div class="phone frame short padpanel stack">
                            <TextField phone type="search" value="" label="手機搜尋示範" placeholder="搜尋名稱、地址、筆記" />
                            <TextField phone value="東京晴空塔" label="手機輸入框示範" />
                            <TextField phone bind:value={demoDate} type="date" label="手機日期示範" />
                            <TextField phone value="90" keep type="number" min={0} unit="分" align="right" label="手機保留數字示範" />
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card wide" data-comp="SelectField">
                <h3 class="catalog-h3">下拉選單 SelectField</h3>
                <p class="catalog-file"><code>packages/shared/components/base/SelectField.svelte</code></p>
                <p class="catalog-p">可以顯示彩色標籤，也可以用鍵盤操作。選項很多時用 <code class="catalog-code">search</code>，可以直接打字篩選。選單浮在最上層，下方空間不夠時往上打開。</p>
                <div class="specs tf-specs">
                    <Spec name="SelectField"><SelectField bind:value={selCat} options={catOpts} label="分類示範" /></Spec>
                    <Spec name="SelectField" variant="short" note="只放圖示或標籤，選單裡有圖示和文字"><div class="demo"><SelectField short bind:value={selKind} options={kindOpts} label="資訊項目示範" /><SelectField short bind:value={selTip} options={tipOpts} label="注意事項示範" /></div></Spec>
                    <Spec name="SelectField" variant="search" note="可以打字也可以選，打「j」「日」或「¥」都找得到"><SelectField bind:value={selCode} search={findCode} label="幣別示範" /></Spec>
                    <Spec name="SelectField" variant="phone">
                        <div class="phone frame short padpanel stack">
                            <SelectField phone bind:value={selPhoneCat} options={catOpts} label="手機分類示範" />
                            <SelectField phone bind:value={selCode} search={findCode} label="手機幣別示範" />
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card wide" data-comp="PageMeta">
                <h3 class="catalog-h3">網頁資訊 PageMeta</h3>
                <p class="catalog-file"><code>packages/shared/components/base/PageMeta.astro</code></p>
                <p class="catalog-p">統一設定網頁圖示、分享標題與預覽圖。這些資料放在網頁的 head，分享連結時才會顯示。</p>
                <div class="specs">
                    <!-- PageMeta 只輸出 head 的標籤，畫面上看不到；這裡畫出分享連結時的預覽卡片（沒有指定時用 site.json 的副標和 /og/site.png） -->
                    {#snippet ogcard(image: string, heading: string, desc: string)}
                        <div class="ogcard">
                            <img src={image} alt="" width="1200" height="630" />
                            <div class="ogtext">
                                <span>{site.title}</span>
                                <strong>{heading}</strong>
                                <span>{desc}</span>
                            </div>
                        </div>
                    {/snippet}
                    <Spec name="PageMeta" note="入口網站，分享連結時的預覽">{@render ogcard("/og/site.png", title, site.subtitle)}</Spec>
                    {#each projects as p (p.slug)}
                        <Spec name="PageMeta" variant={`image="/og/${p.slug}.png"`} note={p.title}>{@render ogcard(`/og/${p.slug}.png`, p.title, p.description)}</Spec>
                    {/each}
                </div>
            </section>
        </div>

    {:else if section === "composite"}
        <h2 class="catalog-h2" id="composite">組合元件</h2>
        <p class="intro">組合多個控制項，讓同一種操作在不同工具中保持一致。篩選用 FilterGroup，切換檢視用 Segmented，切換分頁用 NavBar。</p>
        <div class="grid">
            <section class="card wide" data-comp="TopBar">
                <h3 class="catalog-h3">頂欄 TopBar</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/TopBar.svelte</code></p>
                <p class="catalog-p">標題靠左，常用操作靠右。電腦的分頁放在頂欄中間；手機的頂欄不放分頁，改用畫面底部的 <code class="catalog-code">NavBar phone</code>。</p>
                <div class="specs tf-specs one">
                    <Spec name="TopBar"><div class="framebg"><TopBar title="工具箱" /></div></Spec>
                    <Spec name="TopBar" variant={"tabs"}>
                        <div class="framebg">
                            <TopBar title="工具箱" tabs={navTabs.map(([id, label, off, on]) => ({
                                label, icon: ic[off], iconOn: ic[on], on: previewTab === id, pick: () => (previewTab = id),
                            }))} />
                        </div>
                    </Spec>
                    <Spec name="TopBar" variant="phone"><div class="phone frame topframe"><TopBar title="工具箱" phone /></div></Spec>
                </div>
            </section>
            <section class="card" data-comp="ThemeToggle">
                <h3 class="catalog-h3">切換主題 ThemeToggle</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/ThemeToggle.svelte</code></p>
                <p class="catalog-p">用圖示按鈕切換深淺色。圖示每次轉 180°，新的主題從按鈕往外展開。</p>
                <div class="specs"><Spec name="ThemeToggle"><ThemeToggle /></Spec></div>
            </section>
            <section class="card" data-comp="BottomSheet">
                <h3 class="catalog-h3">底部面板 BottomSheet（手機）</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/BottomSheet.svelte</code></p>
                <p class="catalog-p">手機顯示暫時的詳情，頁面的位置不變。往下拉把手或點面板外面就收起。</p>
                <div class="specs">
                    <Spec name="BottomSheet">
                        <div class="phone frame navframe">
                            <div class="scrollpad"><Button label="開啟面板" onclick={() => (sheet = true)} /></div>
                            {#if sheet}
                                <BottomSheet label="顯示設定" onclose={() => (sheet = false)}>
                                    <div class="demo">深淺模式 <ThemeToggle /></div>
                                </BottomSheet>
                            {/if}
                        </div>
                    </Spec>
                    <Spec name="BottomSheet" variant="onclose" note="內容有錯時不關閉，面板滑回打開的位置">
                        <div class="phone frame navframe">
                            <div class="scrollpad"><Button label="編輯停留時間" onclick={() => (sheetGuard = true)} /></div>
                            {#if sheetGuard}
                                <BottomSheet label="停留時間" onclose={() => (sheetGuard = !minutesOk(sheetMin))}>
                                    <TextField phone bind:value={sheetMin} type="number" min={0} unit="分" align="right" label="停留時間示範" />
                                </BottomSheet>
                            {/if}
                        </div>
                    </Spec>
                </div>
            </section>
            <section class="card" data-comp="RowActions">
                <h3 class="catalog-h3">延誤、複製、編輯和刪除 RowActions</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/RowActions.svelte</code></p>
                <p class="catalog-p">卡片和列表右邊的操作。電腦滑過時出現，手機放在 SwipeRow 往左滑的底層。</p>
                <div class="specs">
                    <Spec name="RowActions"><RowActions what="行程" /></Spec>
                    <Spec name="RowActions" variant={"oncopy"}><RowActions what="行程" oncopy={noop} /></Spec>
                    <Spec name="RowActions" variant={"ondelay oncopy"}><RowActions what="行程" ondelay={noop} oncopy={noop} /></Spec>
                    <Spec name="RowActions" variant="editOnly"><RowActions what="飯店" editOnly /></Spec>
                    <Spec name="RowActions" variant={'size="sm" editOnly'}><RowActions what="交通" editOnly size="sm" /></Spec>
                    <Spec name="RowActions" variant="add"><RowActions what="資訊" add /></Spec>
                </div>
            </section>

            <section class="card" data-comp="FilterGroup">
                <h3 class="catalog-h3">篩選按鈕組 FilterGroup</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/FilterGroup.svelte</code></p>
                <p class="catalog-p">可以複選的篩選。選中時用標籤的顏色填滿；全部選或全部不選時，回到「全部」。每一種標籤用一組，<code class="catalog-code">label</code> 只給螢幕報讀軟體使用。</p>
                <div class="specs">
                    <Spec name="FilterGroup"><FilterGroup bind:selected={filterMd} options={filterMdOpts} label="標籤篩選" /></Spec>
                    <Spec name="FilterGroup" variant={'size="sm"'}>
                        <div class="filterpair">
                            <FilterGroup bind:selected={filterSm} options={filterSmOpts} size="sm" label="分類" />
                            <FilterGroup bind:selected={filterPri} options={filterPriOpts} size="sm" label="優先度" />
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card" data-comp="Segmented">
                <h3 class="catalog-h3">分段控制 Segmented</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/Segmented.svelte</code></p>
                <p class="catalog-p">切換同一份內容的顯示方式。滑塊由 <code class="catalog-code">ui/glide.ts</code> 移動。</p>
                <div class="specs tf-specs">
                    <Spec name="Segmented">
                        <Segmented options={[{ label: "行程", on: seg === "list", pick: () => (seg = "list") }, { label: "地圖", on: seg === "map", pick: () => (seg = "map") }]} />
                    </Spec>
                    <Spec name="Segmented" variant={'size="md"'}>
                        <Segmented size="md" options={[{ label: "行程", on: seg === "list", pick: () => (seg = "list") }, { label: "地圖", on: seg === "map", pick: () => (seg = "map") }]} />
                    </Spec>
                    <Spec name="Segmented" variant={'tone="chip"'}>
                        <Segmented tone="chip" options={[{ label: "行程", on: seg === "list", pick: () => (seg = "list") }, { label: "地圖", on: seg === "map", pick: () => (seg = "map") }]} />
                    </Spec>
                </div>
            </section>

            <section class="card" data-comp="MetaLine">
                <h3 class="catalog-h3">一行補充資訊 MetaLine</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/MetaLine.svelte</code></p>
                <p class="catalog-p">把標籤和補充資訊排在同一行，名稱維持最清楚。</p>
                <div class="specs">
                    <Spec name="MetaLine"><MetaLine items={[{ text: "09:00" }, { text: "10:30" }]} /></Spec>
                    <Spec name="MetaLine" variant={"tags"}><MetaLine tags={[{ label: "景點", bg: catTag["景點"] }, { label: "必去", bg: priorityTag["必去"] }]} items={[{ text: "停留 1 小時 30 分" }]} gap={8} /></Spec>
                    <Spec name="MetaLine" variant={"size={12}"}><MetaLine items={[{ text: "共 3 筆" }, { text: "今天更新" }]} size={12} /></Spec>
                </div>
            </section>

            <section class="card" data-comp="SwipeRow">
                <h3 class="catalog-h3">左右滑操作 SwipeRow（手機）</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/SwipeRow.svelte</code></p>
                <p class="catalog-p">往左滑出複製、編輯和刪除，滑到底就刪除；有 <code class="catalog-code">confirmDelete</code> 時先確認。有 ondelay 時，往右滑出延誤，滑到底就直接打開（第一列）；沒有時，往右拉會回彈（滑鼠也可以拖）。</p>
                <div class="specs">
                    <Spec name="SwipeRow">
                        <div class="phone frame short">
                            <div class="scrollpad compact">
                                <div class="stack">
                                    {#each ["淺草寺", "東京晴空塔", "上野公園"] as name (name)}
                                        <SwipeRow key={"sw" + name} what="景點" radius="var(--radius-m)" oncopy={noop} ondelay={name === "淺草寺" ? noop : undefined}>
                                            <div class="swipe-example">{name}</div>
                                        </SwipeRow>
                                    {/each}
                                </div>
                            </div>
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card wide" data-comp="ListRow">
                <h3 class="catalog-h3">列表列 ListRow</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/ListRow.svelte</code></p>
                <p class="catalog-p">行程、快照、帳目和設定選項都用這一種列。點整列執行動作，右邊的操作按鈕各自獨立。相鄰的列合成一組。</p>
                {#snippet trips(phone = false)}
                    <div class="rows">
                        <ListRow title="東京五日遊" sub="2027/03/01 – 03/05" tags={[{ label: "雲端共用", bg: "var(--tag-booked)" }]} selected={rowSel === "tokyo"} onclick={() => (rowSel = "tokyo")} />
                        <ListRow title="京都二日行" sub="2027/04/10 – 04/11" tags={[{ label: "本機", bg: "var(--tag-other)" }]} selected={rowSel === "kyoto"} onclick={() => (rowSel = "kyoto")}>
                            {#snippet actions()}<IconButton icon={ic.trash} size={phone ? "lg" : "md"} label="移除 京都二日行" onclick={() => (rowAsk = !rowAsk)} />{/snippet}
                            {#if rowAsk}
                                <div class="rowask">
                                    <span>只會從這台裝置移除</span>
                                    <Button size="sm" variant="soft" label="取消" onclick={() => (rowAsk = false)} />
                                    <Button size="sm" variant="soft" tone="warn" label="移除" onclick={() => (rowAsk = false)} />
                                </div>
                            {/if}
                        </ListRow>
                    </div>
                {/snippet}
                {#snippet settings()}
                    <div class="rows">
                        <ListRow icon={ic.share} title="共用與同步" value="已同步" chevron onclick={() => {}} />
                        <ListRow icon={ic.clock} title="變更紀錄" value="12 筆" chevron onclick={() => {}} />
                        <ListRow icon={ic.out} title="匯入與匯出" chevron onclick={() => {}} />
                    </div>
                {/snippet}
                <div class="specs rowspecs">
                    <Spec name="ListRow" variant="selected actions children" wide><div class="framebg demo">{@render trips()}</div></Spec>
                    <Spec name="ListRow" variant="icon value chevron" wide><div class="framebg demo">{@render settings()}</div></Spec>
                    <Spec name="ListRow" variant="沒有 onclick、disabled" wide>
                        <div class="framebg demo">
                            <div class="rows">
                                <ListRow title="淺草午餐" sub="華先付 · D1" value="JPY ¥3,000.00" />
                                <ListRow title="快照 #1" sub="目前離線，無法讀取" disabled onclick={() => {}} />
                            </div>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant={'variant="result" option'} note="搜尋結果，例如地點建議" wide>
                        <div class="framebg demo">
                            <div class="results nest" role="listbox" aria-label="搜尋結果示範">
                                {#each demoResults as [name, address] (name)}
                                    <ListRow variant="result" option title={name} sub={address} selected={resultSel === name} onclick={() => (resultSel = resultSel === name ? "" : name)} />
                                {/each}
                            </div>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant={'variant="result" lead actions'} note="浮動清單，例如地圖的地點清單" wide>
                        <div class="framebg demo">
                            <div class="results nest">
                                {#each demoResults as [name], i (name)}
                                    <ListRow variant="result" title={name} selected={stopSel === name} onclick={() => (stopSel = stopSel === name ? "" : name)}>
                                        {#snippet lead()}<span class="num"><span class="t">{i + 1}</span></span>{/snippet}
                                        {#snippet actions()}<IconButton icon={ic.copy} size="sm" label="複製 {name}" />{/snippet}
                                    </ListRow>
                                {/each}
                            </div>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant={'variant="card"'} note="多欄排列，例如課次總覽" wide>
                        <div class="framebg demo">
                            <div class="lessons" lang="ja">
                                {#each demoLessons as [name, verbs] (name)}
                                    <ListRow variant="card" title={name} sub={verbs} selected={lessonSel === name} onclick={() => (lessonSel = name)} />
                                {/each}
                            </div>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant={'variant="entry" strong'} note="和行程卡同一類的清單，例如花費明細" wide>
                        <div class="framebg demo">
                            <div class="stack">
                                <ListRow variant="entry" title="淺草午餐" sub="餐飲" value="JPY ¥3,000.00" strong onclick={() => {}} />
                                <ListRow variant="entry" title="計程車" sub="交通" tags={[{ label: "部分人平分", bg: "var(--tag-other)" }]} value="JPY ¥3,200.00" strong onclick={() => {}}>
                                    {#snippet actions()}<IconButton icon={ic.trash} label="刪除 計程車" />{/snippet}
                                </ListRow>
                            </div>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant={'variant="entry" name'} note="名稱的位置放其他內容，例如頭像和名稱" wide>
                        <div class="framebg demo">
                            <ListRow variant="entry" title="華 → 美" value="JPY ¥1,500.00" strong onclick={() => {}}>
                                {#snippet name()}<span class="namepair"><Avatar name={members[0].name} color={members[0].color} />{members[0].name} → <Avatar name={members[1].name} color={members[1].color} />{members[1].name}</span>{/snippet}
                            </ListRow>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant="sub 和 value 是 snippet" note="例如上下對齊的金額" wide>
                        <div class="framebg demo">
                            <div class="stack">
                                {#each demoCosts as [who, share, unpaid] (who)}
                                    <ListRow variant="entry" title={who} strong onclick={() => {}}>
                                        {#snippet sub()}花費 <span class="cost">{share}</span>{/snippet}
                                        {#snippet value()}還沒付 <span class="cost">{unpaid}</span>{/snippet}
                                    </ListRow>
                                {/each}
                            </div>
                        </div>
                    </Spec>
                    <Spec name="ListRow" variant="phone" wide><div class="phone frame short padpanel stack">{@render trips(true)}{@render settings()}</div></Spec>
                </div>
            </section>

            <section class="card wide" data-comp="ModalDialog">
                <h3 class="catalog-h3">對話框 ModalDialog</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/ModalDialog.svelte</code></p>
                <p class="catalog-p">電腦用對話框集中處理一項工作。手機改用底部面板（BottomSheet）。這裡放在框裡示範，關閉按鈕不會關掉。</p>
                <div class="specs">
                    <Spec name="ModalDialog" wide>
                        <div class="dialogframe">
                            <ModalDialog title="變更紀錄" onclose={() => {}}>
                                <div class="rows">
                                    <ListRow title="快照 #12" sub="今天 14:23" value="24 KB" onclick={() => {}} />
                                    <ListRow title="快照 #11" sub="今天 13:50" value="23 KB" onclick={() => {}} />
                                </div>
                            </ModalDialog>
                        </div>
                    </Spec>
                    <Spec name="ModalDialog" variant="heading" note="標題放頭像和名稱" wide>
                        <div class="dialogframe">
                            <ModalDialog title={members[0].name} onclose={() => {}}>
                                {#snippet heading()}<span class="namepair"><Avatar name={members[0].name} color={members[0].color} />{members[0].name}</span>{/snippet}
                                <div class="rows"><ListRow title="晚餐" sub="餐飲" value="JPY ¥3,000.00" /></div>
                            </ModalDialog>
                        </div>
                    </Spec>
                </div>
            </section>

            <section class="card wide" data-comp="NavBar">
                <h3 class="catalog-h3">導航欄和分頁列 NavBar</h3>
                <p class="catalog-file"><code>packages/shared/components/composite/NavBar.svelte</code></p>
                <p class="catalog-p">電腦和頂欄放在一起。手機（<code class="catalog-code">phone</code>）獨立固定在畫面底部，是浮在內容上的毛玻璃膠囊（<code class="catalog-code">GlassSurface</code>）。兩者的滑塊都由 <code class="catalog-code">glide</code> 移動。</p>
                <div class="specs">
                    <Spec name="NavBar">
                        <div class="framebg demo">
                            <NavBar items={navTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: nav === id, pick: () => (nav = id) }))} />
                        </div>
                    </Spec>
                    <Spec name="NavBar" variant="phone">
                        <div class="phone frame navframe">
                            <div class="scrollpad">
                                <p class="catalog-p">往下捲動的內容會透出膠囊後面的毛玻璃。</p>
                            </div>
                            <NavBar phone items={phoneTabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => (tab = id), shift: id === "pool" }))} />
                        </div>
                    </Spec>
                </div>
            </section>

        </div>
        <!-- 色表：直接讀 tokens.css（palette.ts），每一個顏色變數的淺色和深色並排；tokens.css 改了這裡跟著變 -->
    {:else if section === "motion"}
        <h2 class="catalog-h2" id="motion">通用動畫</h2>
        <p class="intro">元件自行處理標準互動。跨元件的動作由上層協調。開啟「減少動態效果」後，可以在這裡對照操作結果。</p>
        <div class="demo motion-key">
            <Tag label="預設" bg="var(--tag-sight)" size="md" />
            <code class="catalog-code">{SMOOTH_OUT}</code>
            <Tag label="內容替換" bg="var(--tag-booked)" size="md" />
            <code class="catalog-code">{SWAP_EASE}</code>
            <Tag label="手勢" bg="var(--tag-info)" size="md" />
            <span>springTo，延續手指速度</span>
        </div>
        <div class="grid">
            <section class="card" data-comp="springTo">
                <h3 class="catalog-h3">手勢回彈</h3>
                <p class="catalog-file"><code>packages/shared/ui/spring.ts</code></p>
                <p class="catalog-p">SwipeRow 放手後延續手指速度，自然停在目標位置。此處從靜止開始，可在移動中反向。</p>
                <code class="catalog-code">Spring · 依距離與速度停下</code>
                <div class="motion-stage">
                    <div class="spring-track">
                        <div class="spring-marker" style:left="{motionOffset}%"><Icon d={ic.grip} size={20} /></div>
                    </div>
                </div>
                <div class="demo"><Button label="移到另一端" variant="soft" onclick={playSpring} /></div>
            </section>
            <section class="card" data-comp="glide">
                <h3 class="catalog-h3">選取底色滑動</h3>
                <p class="catalog-file"><code>packages/shared/ui/glide.ts</code></p>
                <p class="catalog-p">Segmented 和 NavBar 保留選項位置，只移動底色，讓人看出選取範圍的變化。</p>
                <code class="catalog-code">{SMOOTH_OUT} · {FAST_MS} ms</code>
                <div class="motion-stage">
                    <Segmented options={["列表", "月曆", "地圖"].map(label => ({
                        label, on: label === motionView, pick: () => (motionView = label),
                    }))} />
                </div>
            </section>
            <section class="card" data-comp="reflow">
                <h3 class="catalog-h3">列表重新排列</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">HomeGrid 篩選後，保留的項目從原位滑向新位置。此處示範電腦版的排序。</p>
                <code class="catalog-code">{SMOOTH_OUT} · {MOVE_MS} ms</code>
                <div class="motion-stage demo">
                    {#each motionOrder as field (field)}
                        <div animate:reflow><Tag label={field} bg="var(--tag-sight)" size="md" /></div>
                    {/each}
                </div>
                <div class="demo">
                    <Button label="首項移到最後" variant="soft" onclick={() => (motionOrder = [...motionOrder.slice(1), motionOrder[0]])} />
                </div>
            </section>
            <section class="card" data-comp="settle">
                <h3 class="catalog-h3">檢視和編輯</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">同一頁的文字變成欄位時，留下來的內容從原本的位置滑到新的位置，欄位的底色另外淡入。</p>
                <code class="catalog-code">{SMOOTH_OUT} · {MEDIUM_MS} ms</code>
                <div class="motion-stage">
                    <div class="settle" bind:this={settleRoot}>
                        {#if settleEdit}
                            <div data-keep="name" data-text><TextField keep textSize="title" wrap bind:value={settleName} label="名稱示範" /></div>
                            <div data-keep="stay" data-text><TextField keep bind:value={settleMin} type="number" min={0} unit="分" align="right" label="停留示範" /></div>
                        {:else}
                            <strong data-keep="name" data-text>{settleName}</strong>
                            <span data-keep="stay" data-text>{settleMin || 0} 分</span>
                        {/if}
                    </div>
                </div>
                <div class="demo"><Button label={settleEdit ? "完成" : "編輯"} variant="soft" onclick={() => minutesOk(settleMin) && settle(settleRoot, () => (settleEdit = !settleEdit))} /></div>
            </section>
            <section class="card" data-comp="popSlide">
                <h3 class="catalog-h3">右側浮窗</h3>
                <p class="catalog-p">電腦版的行程詳情從右側進出，保留原本的列表位置。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 開啟 {SLOW_MS} ms · 關閉 {MEDIUM_MS} ms</code>
                <div class="motion-stage">
                    {#if motionPop}
                        <div class="pop-drawer" transition:popSlide>詳細資訊</div>
                    {:else}
                        <span>列表</span>
                    {/if}
                </div>
                <div class="demo"><Button label={motionPop ? "收起浮窗" : "開啟浮窗"} variant="soft" onclick={() => (motionPop = !motionPop)} /></div>
            </section>
            <section class="card" data-comp="swapLabel">
                <h3 class="catalog-h3">按鈕文字替換</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">Button 的文字改變時，舊文字先往上離開，新文字再從下方進入。回到原本的文字時方向相反。寬度跟著調整。這裡不會寫入剪貼簿。</p>
                <code class="catalog-code">淡入淡出 {SWAP_EASE} · 離開和進入各 {SWAP_MS} ms；位移和寬度 {SMOOTH_OUT}</code>
                <div class="motion-stage"><Button label={motionCopied ? "已複製" : "複製連結"} onclick={playCopied} /></div>
            </section>
            <section class="card" data-comp="fadeZoom：選單">
                <h3 class="catalog-h3">下拉選單</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">SelectField 的選單從靠近欄位的一側展開。關到一半再打開，會從目前的樣子繼續。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 開啟 {ZOOM_IN_MS} ms · 關閉 {ZOOM_OUT_MS} ms</code>
                <div class="motion-stage">
                    <div class="zoom-field">
                        <SelectField
                            bind:value={motionSort}
                            options={[{ value: "date", label: "依日期" }, { value: "name", label: "依名稱" }, { value: "place", label: "依地點" }]}
                            label="排序示範"
                        />
                    </div>
                </div>
            </section>
            <section class="card" data-comp="fadeZoom：對話框">
                <h3 class="catalog-h3">對話框與背景</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">電腦版的 ModalDialog 在畫面中央放大出現，背景同步變暗。關閉比開啟快。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 開啟 {ZOOM_IN_MS} ms · 關閉 {ZOOM_OUT_MS} ms</code>
                <div class="motion-stage zoom-stage">
                    <Button label="開啟對話框" variant="soft" onclick={() => (motionDialog = true)} />
                    {#if motionDialog}
                        <div class="zoom-scrim" transition:fadeZoom={{ from: 1 }}>
                            <div class="zoom-dialog" transition:fadeZoom={{ from: 0.96, fade: false }}>
                                <strong>行程清單</strong>
                                <Button label="關閉對話框" variant="soft" size="sm" onclick={() => (motionDialog = false)} />
                            </div>
                        </div>
                    {/if}
                </div>
            </section>
            <section class="card" data-comp="sheetIn / sheetOut · scrimIn / scrimOut">
                <h3 class="catalog-h3">底部面板與背景</h3>
                <p class="catalog-p">BottomSheet 上浮時背景同步變暗，關閉時往下移並和背景一起淡出。點背景或向下拉把手關閉；拉一點就放開時，會順著手勢的速度彈回。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 開啟 {SHEET_IN_MS} ms · 關閉 {SHEET_OUT_MS} ms</code>
                <div class="phone frame navframe">
                    <div class="scrollpad"><Button label="開啟底部面板" variant="soft" onclick={() => (motionSheet = true)} /></div>
                    {#if motionSheet}
                        <BottomSheet label="動態效果預覽" onclose={() => (motionSheet = false)}>
                            <div class="demo"><Button label="關閉面板" variant="soft" onclick={() => (motionSheet = false)} /></div>
                        </BottomSheet>
                    {/if}
                </div>
            </section>
            <section class="card" data-comp="dockSlide">
                <h3 class="catalog-h3">側邊捷徑</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">DragDock 在拖移時從畫面邊緣出現，放下後沿原方向退出。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 出現 {FAST_MS} ms · 退出 {QUICK_MS} ms</code>
                <div class="motion-stage">
                    {#if motionDock}
                        <div class="dock-preview" in:dockSlide={{ dir: 1, out: false }} out:dockSlide={{ dir: 1, out: true }}>
                            <Tag label="移至明天" bg="var(--tag-booked)" size="md" />
                        </div>
                    {/if}
                </div>
                <div class="demo"><Button label={motionDock ? "隱藏捷徑" : "顯示捷徑"} variant="soft" onclick={() => (motionDock = !motionDock)} /></div>
            </section>
            <section class="card" data-comp="slideIn / slideOut">
                <h3 class="catalog-h3">水平換頁</h3>
                <p class="catalog-p">DateStrip 切換日期時，下一頁從右側進入，上一頁從左側進入。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 進入 {SLIDE_IN_MS} ms · 離開 {SLIDE_OUT_MS} ms</code>
                <div class="slide-stage framebg">
                    {#key motionPage}
                        <div class="slide-pane" in:slideIn={motionPage === 2 ? 1 : -1} out:slideOut={() => motionPage === 2 ? 1 : -1}>
                            <strong>第 {motionPage} 頁</strong>
                        </div>
                    {/key}
                </div>
                <div class="demo"><Button label={motionPage === 1 ? "下一頁" : "上一頁"} variant="soft" onclick={() => (motionPage = 3 - motionPage)} /></div>
            </section>
            <section class="card" data-comp="slideAway / slideBack">
                <h3 class="catalog-h3">保留頁面狀態</h3>
                <p class="catalog-p">手機拖移跨頁時，原頁仍保留在畫面結構中。修改文字再切回，輸入內容會保留。</p>
                <code class="catalog-code">{SMOOTH_OUT} · 離開 {SLIDE_OUT_MS} ms · 返回 {SLIDE_IN_MS} ms</code>
                <div class="motion-stage">
                    <div bind:this={retainedPane} inert={away}>
                        <TextField label="備註" bind:value={draft} />
                    </div>
                </div>
                <div class="demo"><Button label={away ? "返回原頁" : "移出頁面"} variant="soft" onclick={toggleRetainedPane} /></div>
            </section>
            <section class="card" data-comp="revealCircle">
                <h3 class="catalog-h3">主題切換</h3>
                <p class="catalog-file"><code>packages/shared/ui/motion.ts</code></p>
                <p class="catalog-p">ThemeToggle 從按鈕中心向外展開新主題。這會切換整頁的深淺模式，瀏覽器不支援時直接切換。</p>
                <code class="catalog-code">{SMOOTH_OUT} · {SLOW_MS} ms</code>
                <div class="motion-stage"><ThemeToggle /></div>
            </section>
        </div>

    {:else}
        <h2 class="catalog-h2" id="palette">色表 tokens.css</h2>
        <div class="stack">
            <!-- 使用者一開始給的原始色組：左邊是給的色碼，右邊是現在 tokens.css 裡對應的變數 -->
            <section class="card" data-comp="色表：原始色組">
                <h3 class="catalog-h3">原始色組（一開始給的顏色）</h3>
                <p class="catalog-p">左邊是一開始給的色碼，右邊是現在 tokens.css 裡對應的變數；標籤改成同色相的淡色，字才看得清楚</p>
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
                    <h3 class="catalog-h3">{g.title}</h3>
                    <p class="catalog-p">{g.note}</p>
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
    {/if}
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
    .cost {
        display: inline-block;
        min-width: 5em;
        text-align: right;
    }
    .filterpair {
        display: grid;
        gap: var(--space-2);
    }
    .namepair {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
    }
    .swipe-example {
        padding: var(--space-4);
        background: var(--fill);
    }
    .motion-key {
        margin-bottom: var(--space-4);
        font-size: var(--text-s);
    }
    .motion-stage {
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        overflow: hidden;
        min-height: 88px;
        padding: var(--space-3);
        box-sizing: border-box;
        border-radius: var(--radius-m);
        background: var(--bg);
    }
    .zoom-field {
        width: 160px;
    }
    /* 移走的文字用這一層定位 */
    .settle {
        position: relative;
        display: grid;
        gap: var(--space-2);
        width: 160px;
    }
    .settle strong {
        font-size: var(--text-h3);
        line-height: var(--line-h3);
    }
    .settle span {
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .zoom-stage {
        min-height: 160px;
    }
    .zoom-scrim {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        background: var(--scrim);
    }
    .zoom-dialog {
        display: grid;
        gap: var(--space-4);
        padding: var(--space-5);
        border-radius: var(--radius-l);
        background: var(--panel);
        box-shadow: var(--pop-shadow);
        font-size: var(--text-s);
    }
    .spring-track {
        position: relative;
        width: calc(100% - 36px);
        height: 4px;
        background: var(--sep);
    }
    .spring-marker {
        position: absolute;
        top: 50%;
        transform: translate(-50%, -50%);
        display: grid;
        place-items: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        corner-shape: round;
        background: var(--sec-soft);
        color: var(--ink);
    }
    .dock-preview {
        position: absolute;
        right: 12px;
        top: 50%;
        transform: translateY(-50%);
    }
    .ic-cell {
        width: 32px;
        height: 32px;
        border-radius: var(--radius-s);
        background: var(--sub);
        color: var(--ink);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    /* GlassSurface 與 HoldTarget 示範舞台（格子背景讓毛玻璃效果一目了然） */
    .glass-stage,
    .hold-stage {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-4);
        border-radius: var(--radius-m);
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
        padding: 0 var(--space-4);
        display: flex;
        align-items: center;
        font-size: var(--text-xs);
        font-weight: var(--bold);
    }
    .glass-stage :global(.demo-bar) {
        width: 100%;
        height: 52px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: var(--text-xs);
        font-weight: var(--bold);
    }
    .hold-stage {
        justify-content: center;
        min-height: 80px;
    }
    .hold-stage :global(.hold-pill) {
        width: 52px;
        height: 52px;
        overflow: hidden;
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .hold-stage :global(.hold-pill.on) {
        background: var(--accent);
        color: var(--accent-ink);
        transform: scale(1.08);
    }
    .hdn {
        font-size: var(--text-s);
        font-weight: var(--bold);
        line-height: var(--line-s);
    }
    .hdd {
        font-size: var(--text-xs);
        line-height: 1;
        color: var(--ink2);
    }
    .hdd.on {
        color: var(--accent-ink);
        opacity: 0.72;
    }
    /* 元件總覽的示範（Spec）：每個示範下面標出元件名稱和變體 */
    .ogcard {
        width: 280px;
        border-radius: var(--radius-m);
        overflow: hidden;
        background: var(--card);
        box-shadow: var(--card-shadow);
    }
    .ogcard img {
        display: block;
        width: 100%;
        height: auto;
    }
    .ogtext {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding: var(--space-2) var(--space-3) var(--space-3);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .ogtext strong {
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink);
    }
    .specs {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: var(--space-6) var(--space-8);
    }
    .rows {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
    }
    .results {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        background: var(--card);
        box-shadow: var(--pop-shadow);
    }
    /* 卡片示範：最多兩欄，框太窄時改成一欄 */
    .lessons {
        width: 100%;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(max(160px, (100% - var(--space-2)) / 2), 100%), 1fr));
        gap: var(--space-2);
    }
    .num {
        flex: none;
        width: 20px;
        height: 20px;
        border-radius: var(--radius-full);
        corner-shape: round;
        background: var(--sec);
        color: var(--accent-ink);
        font-size: var(--text-xs);
        font-weight: var(--bold);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .pills {
        display: flex;
        gap: var(--space-1);
    }
    .rowspecs {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr));
        align-items: start;
    }
    .rowask {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
        color: var(--warn);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .rowask span {
        flex: 1;
    }
    /* ModalDialog 的背景是 position: fixed；外層加 transform，讓它固定在這個框裡，不蓋住整頁 */
    .dialogframe {
        position: relative;
        width: 100%;
        height: 320px;
        overflow: hidden;
        border-radius: var(--radius-l);
        transform: translateZ(0);
    }
    /* 輸入框類：每個示範一樣寬，輸入框填滿 */
    .tf-specs {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
        align-items: end;
    }
    /* 手機預覽框的示範：固定寬度，框填滿 */
    .specs :global(.spec:has(.frame)) {
        width: min(360px, 100%);
        align-items: stretch;
    }
    .specs :global(.spec:has(.frame) > .spec-demo) {
        display: block;
    }
    .tf-specs.one {
        grid-template-columns: minmax(0, 1fr);
    }
    .topframe {
        height: auto;
    }
    .tf-specs :global(.spec) {
        align-items: stretch;
    }
    .tf-specs :global(.spec-demo) {
        display: block;
    }
    /* 色表 */
    .swatches {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
        gap: var(--space-3) var(--space-4);
    }
    .sw {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: var(--space-3);
    }
    .pair {
        display: flex;
        align-items: center;
        gap: var(--space-1);
    }
    .arrow {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    /* 色塊放在各自主題的區塊底色上（半透明的顏色才看得準） */
    .chip {
        display: grid;
        place-items: center;
        width: 64px;
        height: 48px;
        padding: var(--space-1);
        box-sizing: border-box;
        border-radius: var(--radius-s);
        box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.25);
    }
    .colorchip {
        width: 100%;
        height: 100%;
        border-radius: var(--radius-xs);
        box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.3);
    }
    .tagchip {
        display: flex;
        align-items: center;
        height: 20px;
        padding: 0 var(--space-2);
        border-radius: var(--radius-full);
        corner-shape: round;
        font-size: var(--text-xs);
        font-weight: var(--regular);
        white-space: nowrap;
    }
    .shadowcard {
        width: 40px;
        height: 24px;
        border-radius: var(--radius-s);
    }
    .valuechip {
        font-size: var(--text-xs);
        font-weight: var(--bold);
    }
    .swinfo {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        min-width: 0;
    }
    .swname {
        margin: 0;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        color: var(--ink);
    }
    .swnote {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .swval {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: var(--text-xs);
        color: var(--ink2);
        overflow-wrap: anywhere;
    }
    .swval .k {
        margin-right: var(--space-1);
        font-family: var(--font);
        font-weight: var(--bold);
    }
    .splitdemo {
        display: flex;
        align-items: stretch;
        height: 156px;
        padding: var(--space-3);
        border-radius: var(--radius-m);
        background: var(--bg);
        box-sizing: border-box;
    }
    .splitpane {
        flex: none;
        border-radius: var(--radius-m);
        background: var(--panel);
        padding: var(--space-3);
        box-sizing: border-box;
        font-size: var(--text-xs);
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
    /* contain：裡面固定定位的分頁列以預覽框為準，不會跑到畫面底部 */
    .frame.navframe {
        contain: layout;
        height: 220px;
    }
    /* 選項列示範：放在卡片上，底色用灰底才看得出一列一列 */
    .result {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }
    .choices {
        --row-bg: var(--sub);
        display: grid;
        gap: var(--space-row);
    }
</style>
