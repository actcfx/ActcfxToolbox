<script lang="ts">
    // 元件從入口檔引入：共用／變體在 ./ui，手機專屬的在 ./ui/phone
    import {
        AddMenuButton,
        Button,
        DataSheet,
        DateStrip,
        FilterGroup,
        HistorySheet,
        ItemDetail,
        ItemEditor,
        MapView,
        MetaLine,
        NavBar,
        Segmented,
        ShareSheet,
        SplitPanel,
        StayEditor,
        StaySheet,
        TextField,
        TimelineBlock,
        TopBar,
        TravelDetail,
        TravelEditor,
        TripCard,
        TripListSheet,
    } from "./ui";
    import { BottomSheet, DragDock } from "./ui/phone";
    import { reorder, retargetDrag, type DockTarget, type Slot } from "./ui/reorder";
    import { deleteWithMerge, dur, reflow, slideAway, slideBack, slideIn, slideOut } from "./ui/motion";
    import { untrack } from "svelte";
    import { swipe } from "@toolbox/shared/ui/swipe.svelte";
    import { ic, type IconName } from "@toolbox/shared/icons";
    import { appVersion } from "@toolbox/shared/appVersion";
    import { shared } from "./shared.svelte";
    import {
        activeEntry,
        addTripMember,
        autoCalcTravel,
        canRedo,
        canUndo,
        changeLog,
        createItem,
        createLocalTrip,
        createPoolPlace,
        createStay,
        deleteExpense,
        deleteLocalTrip,
        deleteStay,
        deleteTransfer,
        detailForTravel,
        draftForCreate,
        draftForFlightCreate,
        draftForItem,
        draftForPoolCreate,
        draftForPoolEdit,
        draftForStayCreate,
        draftForTravel,
        dragging,
        duplicateItem,
        duplicatePlace,
        endDragPreview,
        importTripYaml,
        isReadOnly,
        isShared,
        keepItem,
        loadSnapshots,
        meValue,
        movePlace,
        movePoolToDay,
        moveItem,
        moveToDay,
        placeDetails,
        poolRowOf,
        previewDrop,
        previewSnapshotDiff,
        rawTripDoc,
        recordTransfer,
        redo,
        refreshExchangeRates,
        removeItem,
        removePlace,
        removeTripMember,
        resetTravel,
        resolvePlace,
        restoreSnapshot,
        saveExpense,
        saveSnapshotNow,
        searchPlaces,
        setActiveItemPresence,
        setMe,
        setNickname,
        setSettlementOptions,
        shareLinks,
        shownDays,
        shownPlaces,
        startShare,
        switchTrip,
        syncPeers,
        syncStatus,
        toPool,
        travelHint,
        tripEntries,
        tripInfo,
        tripMembers,
        undo,
        updateHotel,
        updateItem,
        updatePoolPlace,
        updateStay,
        updateTravel,
        updateTripRate,
        whoName,
        withoutItem,
    } from "./order.svelte";
    import { buildDayMapData, buildOverviewMapData } from "./mapData";
    import type { ItemEditorResult } from "./itemPatch";
    import type { StayEditorResult } from "./stayPatch";
    import type { TravelEditorResult, TravelMode } from "./travelPatch";
    import { ZH_TO_TRAVEL_MODE } from "./docAdapter";
    import { buildPoolFilterOptions, filterPoolRows, mapFilteredPoolIndex } from "./poolFilter";
    import { buildDay, detailOf, pinsOf, slotted, statsOf, type Block } from "./timeline";

    let { onTheme }: { onTheme?: (e?: MouseEvent) => void } = $props();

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
    let filter = $state<string[]>([...shared.filter]);
    let poolQuery = $state(shared.poolQuery);
    let travelSheet = $state<{ di: number; id: string } | null>(null);
    let late = $state<Record<string, boolean>>(shared.late);
    $effect(() => {
        Object.assign(shared, { tab, view, day, item: sheet, filter, poolQuery, late });
    });

    type EditTarget =
        | { kind: "create"; di: number }
        | { kind: "flight-create"; di: number }
        | { kind: "stay-create"; di: number }
        | { kind: "item"; di: number; id: string; returnDetail: boolean }
        | { kind: "travel"; di: number; id: string; returnDetail: boolean }
        | { kind: "pool-create" }
        | { kind: "pool-edit"; id: string }
        | null;
    let editing = $state<EditTarget>(null);
    const isPoolEdit = $derived(editing?.kind === "pool-create" || editing?.kind === "pool-edit");
    const editDraft = $derived.by(() =>
        !editing
            ? null
            : editing.kind === "create"
              ? draftForCreate(editing.di)
              : editing.kind === "flight-create"
                ? draftForFlightCreate(editing.di)
                : editing.kind === "item"
                  ? draftForItem(editing.di, editing.id)
                  : editing.kind === "pool-create"
                    ? draftForPoolCreate()
                    : editing.kind === "pool-edit"
                      ? draftForPoolEdit(editing.id)
                      : null,
    );
    const stayDraft = $derived.by(() => (editing?.kind === "stay-create" ? draftForStayCreate(editing.di) : null));
    const travelDetail = $derived.by(() => (travelSheet ? detailForTravel(travelSheet.di, travelSheet.id) : null));
    const travelDraft = $derived.by(() => (editing?.kind === "travel" ? draftForTravel(editing.di, editing.id) : null));
    const editKey = $derived(
        !editing
            ? ""
            : editing.kind === "create"
              ? "create:" + editing.di
              : editing.kind === "flight-create"
                ? "flight-create:" + editing.di
                : editing.kind === "stay-create"
                  ? "stay-create:" + editing.di
                  : editing.kind === "item"
                    ? "edit:" + editing.di + ":" + editing.id
                    : editing.kind === "pool-create"
                      ? "pool-create"
                      : editing.kind === "pool-edit"
                        ? "pool-edit:" + editing.id
                        : "travel:" + editing.di + ":" + editing.id,
    );

    const trip = $derived(tripInfo());
    const members = $derived(tripMembers());
    const pDetails = $derived(placeDetails());
    const days = $derived(shownDays());
    const ro = $derived(isReadOnly());
    const curShared = $derived(isShared());
    const curSync = $derived(syncStatus());
    const peers = $derived(syncPeers());
    const barMembers = $derived(
        curShared
            ? peers.map((p) => ({
                id: p.clientId,
                name: [...p.name][0] || "訪",
                color: p.color,
                title: p.item ? `${p.name}（檢視中）` : p.name,
            }))
            : members,
    );
    const curEntry = $derived(activeEntry());
    const rawDoc = $derived(rawTripDoc());
    const stayDays = $derived(days.map((d, i) => ({ n: d.n, label: d.label, date: rawDoc?.days[i]?.date ?? "" })));
    let activeModal = $state<"stays" | "share" | "trips" | "history" | "data" | null>(null);
    let mapDay = $state(-1);
    let mapFocus = $state<{ di: number; id: string } | null>(null);

    $effect(() => {
        if (days.length > 0 && day >= days.length) day = 0;
    });
    const safeDay = $derived(days.length ? Math.min(day, days.length - 1) : 0);

    $effect(() => {
        setActiveItemPresence(sheet || undefined);
    });

    function openModal(kind: "stays" | "share" | "trips" | "history" | "data") {
        editing = null;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        activeModal = kind;
    }

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });
    const last = $derived(days.length - 1);
    function handleUndo() {
        if (ro) return;
        editing = null;
        travelSheet = null;
        swipe.key = "";
        undo();
    }
    function handleRedo() {
        if (ro) return;
        editing = null;
        travelSheet = null;
        swipe.key = "";
        redo();
    }
    // 點行程或交通：打開那一天的底部面板（滑開的列由 TimelineBlock 先收回）
    const openItem = (di: number) => (id: string) => () => {
        editing = null;
        travelSheet = null;
        day = di;
        sheet = id;
    };
    function openTravel(di: number, id: string) {
        editing = null;
        day = di;
        sheet = "";
        swipe.key = "";
        travelSheet = { di, id };
    }
    function openCreate(di: number) {
        if (ro) return;
        day = di;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        editing = { kind: "create", di };
    }
    function openFlightCreate(di: number) {
        if (ro) return;
        day = di;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        editing = { kind: "flight-create", di };
    }
    function openStayCreate(di: number) {
        if (ro) return;
        day = di;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        editing = { kind: "stay-create", di };
    }
    function openEdit(di: number, id: string, returnDetail: boolean) {
        if (ro) return;
        day = di;
        travelSheet = null;
        if (!returnDetail) sheet = "";
        swipe.key = "";
        editing = { kind: "item", di, id, returnDetail };
    }
    function openTravelEdit(di: number, id: string, returnDetail = true) {
        if (ro) return;
        day = di;
        sheet = "";
        swipe.key = "";
        travelSheet = { di, id };
        editing = { kind: "travel", di, id, returnDetail };
    }
    function openPoolCreate() {
        if (ro) return;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        editing = { kind: "pool-create" };
    }
    function openPoolEdit(id: string) {
        if (ro) return;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        editing = { kind: "pool-edit", id };
    }
    function saveEdit(res: ItemEditorResult) {
        if (!editing || editing.kind === "travel") return;
        const curEdit = editing;
        editing = null;
        if (curEdit.kind === "pool-create") {
            createPoolPlace(res);
            return;
        }
        if (curEdit.kind === "pool-edit") {
            updatePoolPlace(curEdit.id, res);
            return;
        }
        if (curEdit.kind === "create" || curEdit.kind === "flight-create") {
            createItem(res);
            day = res.dayIndex;
            sheet = "";
            return;
        }
        if (curEdit.kind === "stay-create") return;
        const { di, id, returnDetail } = curEdit;
        if (id === "hotel-am" || id === "hotel-pm") {
            updateHotel(di, id, res);
            sheet = returnDetail ? id : "";
            return;
        }
        updateItem(di, id, res);
        day = res.dayIndex;
        sheet = returnDetail ? id : "";
    }
    function saveStayCreate(res: StayEditorResult) {
        editing = null;
        createStay(res);
        const ciDi = rawDoc?.days.findIndex((d) => d.date === res.checkInDate) ?? -1;
        if (ciDi >= 0) day = ciDi;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
    }
    function saveTravelEdit(res: TravelEditorResult) {
        if (!editing || editing.kind !== "travel") return;
        const { di, id, returnDetail } = editing;
        editing = null;
        updateTravel(di, id, res);
        travelSheet = returnDetail ? { di, id } : null;
    }
    function autoCalcTravelEdit(mode: Exclude<TravelMode, "飛機">) {
        if (!editing || editing.kind !== "travel") return;
        const { di, id, returnDetail } = editing;
        editing = null;
        autoCalcTravel(di, id, ZH_TO_TRAVEL_MODE[mode] as "transit" | "walk" | "drive");
        travelSheet = returnDetail ? { di, id } : null;
    }
    function resetTravelEdit() {
        if (!editing || editing.kind !== "travel") return;
        const { di, id, returnDetail } = editing;
        editing = null;
        resetTravel(di, id);
        travelSheet = returnDetail ? { di, id } : null;
    }
    function cancelEdit() {
        if (!editing) return;
        const curEdit = editing;
        editing = null;
        if (curEdit.kind === "item") {
            if (!curEdit.returnDetail) sheet = "";
        } else if (curEdit.kind === "travel") {
            if (!curEdit.returnDetail) travelSheet = null;
        }
    }
    function deleteFromEdit() {
        if (!editing) return;
        if (editing.kind === "pool-edit") {
            const { id } = editing;
            editing = null;
            removePlace(id);
            return;
        }
        if (editing.kind !== "item") return;
        const { di, id } = editing;
        editing = null;
        sheet = "";
        del(di, days[di].n)(id);
    }
    function moveBackToPool() {
        if (!editing || editing.kind !== "item") return;
        const { di, id } = editing;
        editing = null;
        if (sheet === id) sheet = "";
        keepItem(() => toPool(di, id, shownPlaces().length), id, true);
    }
    // 拖移後的順序、刪掉的行程和景點：電腦和手機共用（order.svelte.ts）
    // 拖起行程表裡的行程時（dragging.lift），那一天先畫成拿掉它的樣子（時間、交通重新計算）
    const baseShown = $derived(shownDays());
    const shown = $derived(baseShown.map((d, di) => (dragging.lift && dragging.lift.day === di ? withoutItem(di, dragging.lift.id) : d)));
    // 地圖的路線（示意）；飯店（0）放在路線上；拖移中照放下去以後的樣子畫
    const routeMap = { left: 70, top: 180, w: 240, h: 300 };
    const routeMini = { left: 90, top: 40, w: 220, h: 90 };
    const dragDay = $derived(dragging.preview && dragging.day === safeDay ? dragging.preview : shown[safeDay]);
    const mapSel = $derived(dragging.preview && dragging.day === safeDay ? dragging.id : "");
    const mapHot = $derived(!!dragging.preview && dragging.day === safeDay);
    const phoneMapData = $derived(
        rawDoc
            ? buildOverviewMapData(rawDoc, mapDay, {
                  selectedDay: mapFocus?.di,
                  selectedId: mapFocus?.id,
              })
            : undefined,
    );
    const focusedMapStop = $derived(
        mapFocus && phoneMapData
            ? phoneMapData.stops.find((s) => s.dayIndex === mapFocus!.di && s.id === mapFocus!.id) ?? null
            : null,
    );
    const travelMiniMapData = $derived(
        rawDoc && travelSheet
            ? buildDayMapData(rawDoc, travelSheet.di, { selectedId: travelSheet.id })
            : undefined,
    );
    const itemMiniMapData = $derived(
        rawDoc && sheet ? buildDayMapData(rawDoc, safeDay, { selectedId: sheet }) : undefined,
    );
    const del = (di: number, n: string) => (id: string) => {
        if (ro) return;
        deleteWithMerge(di, id, () => {
            if (sheet === id) sheet = "";
            if (travelSheet && travelSheet.di === di && travelSheet.id === id) travelSheet = null;
            if (editing && (editing.kind === "item" || editing.kind === "travel") && editing.id === id) editing = null;
            removeItem(n)(id);
        });
    };
    const move = moveItem;
    const curShown = $derived(shown[safeDay]);
    const dayBlocks = $derived(curShown ? buildDay(curShown, openItem(safeDay), dayState, safeDay === last) : { blocks: [], extra: {} });
    const overview = $derived(shown.map((d, di) => ({ d, stats: statsOf(d, late), blocks: buildDay(d, openItem(di), dayState, di === last).blocks })));
    const sel = $derived(sheet && curShown ? detailOf(curShown, dayBlocks.extra, sheet, pDetails) : null);
    const sheetOpen = $derived(
        !!activeModal ||
            (isPoolEdit && tab === "pool") ||
            ((!!sel || !!travelDetail || !!editDraft || !!stayDraft || !!travelDraft) && tab === "trip"),
    );
    let sheetBehind = $state(false);
    $effect(() => {
        if (sheetOpen) {
            sheetBehind = true;
            return;
        }
        if (!sheetBehind) return;
        const t = window.setTimeout(() => (sheetBehind = false), dur() + 60);
        return () => clearTimeout(t);
    });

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

    const allCards = $derived(shownPlaces());
    const poolFilterOptions = $derived(buildPoolFilterOptions(allCards, poolQuery));
    const shownCards = $derived(filterPoolRows(allCards, filter, poolQuery));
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
    //   在景點池抓著卡片時，畫面右邊出現行程圖示，移上去展開成所有天數；停 0.35 秒切換到那一天並繼續拖，馬上放開則加到那一天最後並跳到那一天
    //   在行程表抓著卡片時，畫面左邊出現景點池圖示；停 0.35 秒切換到景點池並繼續拖，馬上放開則加到景點池最後並跳到景點池
    //   拖到日期列的按鈕上停一下，就像按了它；也可以用另一隻手指點
    //   放在哪裡：景點頁是景點池；單日是這一天的行程表；總覽是手指下面的那一天
    //   放開：景點 → 行程是加進去；行程 → 別天是移過去；行程 → 景點池是拿掉（放回景點池）。時間和交通由 arrange 重新計算
    let dockExpanded = $state(false);
    let dockExpandAt = 0;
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

    function dropToDayEnd(src: number | "pool", id: string, di: number): string {
        const to = baseShown[di].items.length;
        if (src === "pool") return movePoolToDay(di, id, to) ?? id;
        if (src === di) return keepItem(() => move(src)(id, to), id);
        return keepItem(() => moveToDay(src, id, di, to), id);
    }

    function dropToPoolEnd(src: number | "pool", id: string): string {
        const to = allCards.length;
        if (src === "pool") {
            movePlace(id, to);
            return id;
        }
        return keepItem(() => toPool(src, id, to), id, true);
    }

    const dockFor = (src: number | "pool") => ({
        hit: (x: number, y: number, isInit: boolean): { target: DockTarget | null; over: boolean } => {
            if (tab === "pool" && rightDockEl) {
                if (!dockExpanded) {
                    const pill = rightDockEl.querySelector<HTMLElement>(".pill");
                    if (!pill) return { target: null, over: false };
                    const r = pill.getBoundingClientRect();
                    const inside = x >= r.left - 14 && y >= r.top - 56 && y <= r.bottom + 56;
                    if (!inside) return { target: null, over: false };
                    if (isInit) return { target: null, over: true };
                    dockExpanded = true;
                    dockExpandAt = performance.now();
                    return { target: null, over: true };
                }
                // 天數列表剛展開淡入（~0.12s）時先不啟動特定天數的 0.35 秒倒數，避免手指剛碰到收合圖示就誤觸倒數
                if (performance.now() - dockExpandAt < 120) return { target: null, over: true };
                const els = [...rightDockEl.querySelectorAll<HTMLElement>("[data-dock-day]")];
                if (!els.length) return { target: null, over: false };
                const first = els[0].getBoundingClientRect();
                const lastR = els[els.length - 1].getBoundingClientRect();
                if (!(x >= first.left - 22 && y >= first.top - 56 && y <= lastR.bottom + 56)) {
                    dockExpanded = false;
                    dockExpandAt = 0;
                    return { target: null, over: false };
                }
                if (y < first.top - 28 || y > lastR.bottom + 28) return { target: null, over: true };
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
                const inside = x <= r.right + 14 && y >= r.top - 56 && y <= r.bottom + 56;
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
                    if (!swipe.reorder) {
                        dockExpanded = false;
                        dockExpandAt = 0;
                    }
                }, 320);
            } else {
                dockExpanded = false;
                dockExpandAt = 0;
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
                const fullTo = mapFilteredPoolIndex(allCards, shownCards, id, to);
                if (src === "pool") {
                    movePlace(id, fullTo);
                    return id;
                }
                return keepItem(() => toPool(src, id, fullTo), id, true);
            }
            const dst = Number(list.dataset.day);
            if (src === "pool") return movePoolToDay(dst, id, to);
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
            if (editing && (editing.kind === "item" || editing.kind === "travel") && editing.id === id) editing = null;
            if (travelSheet && travelSheet.di === src && travelSheet.id === id) travelSheet = null;
            clearTimeout(dockDropTimer);
            dockDropped = null;
            dockExpanded = false;
            dockExpandAt = 0;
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
        editing = null;
        sheet = "";
        travelSheet = null;
        swipe.key = "";
        window.scrollTo({ top: 0 });
    }

    function pickOverview() {
        if (view === "overview") return;
        dayDir = -1;
        dayScroll = window.scrollY;
        view = "overview";
        editing = null;
        swipe.key = "";
        window.scrollTo({ top: 0 });
    }

    function pickDay(i: number) {
        if (view === "day" && i === day) return;
        dayDir = i > (view === "overview" ? -1 : day) ? 1 : -1;
        dayScroll = window.scrollY;
        view = "day";
        day = i;
        editing = null;
        swipe.key = "";
        // 換一天：回到最上面
        window.scrollTo({ top: 0 });
    }

</script>

<!-- 頂欄固定在畫面最上面（換分頁時不動）；日期列只在行程頁裡跟著分頁一起滑動 -->
<div class="phone app" class:on-map={tab === "map"}>
    <div class="head">
        <!-- 頂欄（手機）：ui/TopBar phone 變體 -->
        <TopBar
            phone
            title={trip.title}
            members={barMembers}
            syncStatus={curSync}
            readonly={ro}
            canUndo={canUndo()}
            canRedo={canRedo()}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onBack={() => openModal("trips")}
            onShare={() => openModal("share")}
        />
    </div>

    <div class="tab-stage">
        <!-- 景點頁：拖移中且從景點池開始時（keepPool）也留著，滑出後隱藏——手指還按著景點池的卡片，景點頁不能被移除 -->
        {#if tab === "pool" || keepPool}
            <div class="page" class:off={poolOff} bind:this={poolEl} in:slideIn={tabDir} out:slideOut={() => ({ dir: poolAway ? 0 : tabDir, top: -tabScroll })}>
                <div class="scroll content poolpage">
                    <!-- 住宿沒有單獨的頁面（住在哪裡直接在行程表的飯店卡片上改） -->
                    <div class="poolhead">
                        <h2>景點池 <span class="count">{shownCards.length}</span></h2>
                        {#if !ro}<Button label="＋ 新增地點" onclick={openPoolCreate} />{/if}
                    </div>
                    <TextField phone bind:value={poolQuery} type="search" label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                    <FilterGroup bind:selected={filter} options={poolFilterOptions} size="sm" label="篩選景點池" />
                    <!-- 長按拖移改變順序；拖到畫面右邊的行程圖示展開並選哪一天（停 0.35 秒切換過去，馬上放開則加到那一天最後並跳過去） -->
                    <div class="placelist" use:reorder={{ disabled: ro, onMove: (id, to) => movePlace(id, mapFilteredPoolIndex(allCards, shownCards, id, to)), transfer: cardMove("pool"), slot: (s) => (poolSlot = s) }}>
                        {#each poolView as p (p.key)}
                            <div animate:reflow style:display={p.hidden ? "none" : undefined}>
                                {#if p.slot}
                                    <div class="slotwrap" style:height="{p.slot.height}px"><TripCard key="pool-slot" placeholder slotMode={p.slot.mode} slotLabel={p.slot.label} /></div>
                                {:else if p.row}
                                    <TripCard
                                        key={p.row.id}
                                        phone
                                        what="景點"
                                        actions={!ro}
                                        dragId={ro ? undefined : p.row.id}
                                        shell
                                        row={p.row}
                                        oncopy={ro ? undefined : () => duplicatePlace(p.row!.id)}
                                        onedit={ro ? undefined : () => openPoolEdit(p.row!.id)}
                                        ondelete={ro ? undefined : () => removePlace(p.row!.id)}
                                    />
                                {/if}
                            </div>
                        {/each}
                        {#if poolView.length === 0 && (filter.length > 0 || poolQuery.trim())}
                            <p class="poolempty">沒有符合條件的地點</p>
                        {/if}
                    </div>
                </div>
            </div>
        {/if}

        <!-- 行程頁：拖移中且從行程表開始時（keepTrip）也留著，滑出後隱藏——手指還按著行程表的卡片，行程頁不能被移除 -->
        {#if tab === "trip" || keepTrip}
            <div class="page" class:off={tripOff} bind:this={tripEl} in:slideIn={tabDir} out:slideOut={() => ({ dir: tripAway ? 0 : tabDir, top: -tabScroll })}>
                <div class="subhead">
                    <!-- 日期列（手機）：ui/DateStrip phone 變體 -->
                    <DateStrip phone {days} overviewOn={view === "overview"} dayOn={safeDay} onOverview={pickOverview} onDay={pickDay} />
                </div>

                <div class="scroll content tripcontent">
                    <div class="day-stage">
                        {#key pageKey}
                            <div class="day-pane page-in" in:slideIn={dayDir} out:slideOut={() => ({ dir: dayDir, top: -dayScroll })}>
                                {#if view === "overview"}
                                    <!-- 總覽：上面已經有日期列，所以不放分天的按鈕，直接一天一段排出全部的行程；不同天之間有一條細線 -->
                                    {#each overview as o, di (o.d.n)}
                                        {@const activeSlot = tab === "trip" && view === "overview" && tlSlot && tlSlot.di === di ? tlSlot.s : null}
                                        <!-- 長按拖移改變順序；拖到別天（手指下面的那一天、日期列）就移過去，拖到左邊景點池圖示則移回景點池 -->
                                        <section class="dayblock" class:sep={di > 0} aria-label="{o.d.n} {o.d.label}" data-day={di} use:reorder={{ disabled: ro, onMove: (id, to) => keepItem(() => move(di)(id, to), id), transfer: cardMove(di), slot: setTl(di) }}>
                                            <div class="dayhead">
                                                <div class="titlecol">
                                                    <div class="title"><span class="dx">{o.d.n}</span><h2>{o.d.label}</h2></div>
                                                    <MetaLine items={o.stats} gap={12} />
                                                </div>
                                                <!-- 總覽也可以加入行程（加到這一天） -->
                                                {#if !ro}
                                                    <AddMenuButton
                                                        phone
                                                        onAddItem={() => openCreate(di)}
                                                        onAddFlight={() => openFlightCreate(di)}
                                                        onAddStay={() => openStayCreate(di)}
                                                    />
                                                {/if}
                                            </div>
                                            {#each phoneSlotted(di, o.blocks, activeSlot) as v (v.key)}
                                                <div animate:reflow>
                                                    <TimelineBlock
                                                        block={v.block}
                                                        slot={v.slot}
                                                        pending={v.pending}
                                                        hidden={v.hidden}
                                                        phone
                                                        readonly={ro}
                                                        onTravel={(id) => openTravel(di, id)}
                                                        onTravelHint={ro ? undefined : travelHint}
                                                        oncopy={ro ? undefined : (id) => duplicateItem(di, id)}
                                                        onedit={ro ? undefined : (id) => openEdit(di, id, false)}
                                                        ondelete={ro ? undefined : del(di, o.d.n)}
                                                    />
                                                </div>
                                            {/each}
                                        </section>
                                    {/each}
                                {:else if curShown}
                                    {@const activeSlot = tab === "trip" && view === "day" && tlSlot && tlSlot.di === safeDay ? tlSlot.s : null}
                                    <!-- 單日：標題列和電腦一樣（左邊兩行字、右邊加入行程，置中） -->
                                    <div class="dayhead">
                                        <div class="titlecol">
                                            <div class="title"><span class="dx">{curShown.n}</span><h2>{curShown.label}</h2></div>
                                            <MetaLine items={statsOf(curShown, late)} gap={12} />
                                        </div>
                                        {#if !ro}
                                            <AddMenuButton
                                                phone
                                                onAddItem={() => openCreate(safeDay)}
                                                onAddFlight={() => openFlightCreate(safeDay)}
                                                onAddStay={() => openStayCreate(safeDay)}
                                            />
                                        {/if}
                                    </div>
                                    <!-- 長按拖移改變順序；從景點池拖進來時也放進這裡（daylist） -->
                                    <div class="daylist" data-day={safeDay} use:reorder={{ disabled: ro, onMove: (id, to) => keepItem(() => move(safeDay)(id, to), id), transfer: cardMove(safeDay), slot: setTl(safeDay) }}>
                                        <!-- 放的位置是列表裡的一項（slotted）；被拖的那一張藏起來但留在頁面上（手指還按著它）；其他卡片用 animate:reflow 滑開 -->
                                        {#each phoneSlotted(safeDay, dayBlocks.blocks, activeSlot) as v (v.key)}
                                            <div animate:reflow>
                                                <TimelineBlock
                                                    block={v.block}
                                                    slot={v.slot}
                                                    pending={v.pending}
                                                    hidden={v.hidden}
                                                    phone
                                                    readonly={ro}
                                                    onTravel={(id) => openTravel(safeDay, id)}
                                                    onTravelHint={ro ? undefined : travelHint}
                                                    oncopy={ro ? undefined : (id) => duplicateItem(safeDay, id)}
                                                    onedit={ro ? undefined : (id) => openEdit(safeDay, id, false)}
                                                    ondelete={ro ? undefined : del(safeDay, curShown.n)}
                                                />
                                            </div>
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
            <div class="page map" in:slideIn={tabDir} out:slideOut={() => ({ dir: tabDir, top: -tabScroll })}>
                <div class="mapfill">
                    <MapView
                        dataset={phoneMapData}
                        pins={dragDay ? pinsOf(dragDay, [[60, 440], [130, 170], [260, 220], [290, 470]], mapSel, 34, 26, routeMap, mapHot) : []}
                        route={routeMap}
                        nav={mapDay !== -1}
                        onSelect={(di, id) => {
                            mapFocus = { di, id };
                        }}
                    />
                    <div class="mapcontrols">
                        {#if focusedMapStop}
                            <div class="mapfocuscard">
                                <div class="mfhead">
                                    <strong>{focusedMapStop.name}</strong>
                                    <button type="button" class="mfclose" aria-label="關閉地點卡" onclick={() => (mapFocus = null)}>×</button>
                                </div>
                                <div class="mfactions">
                                    <a href={focusedMapStop.mapsUrl} target="_blank" rel="noopener noreferrer">Google</a>
                                    <a href={focusedMapStop.appleUrl} target="_blank" rel="noopener noreferrer">Apple</a>
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        label="查看行程"
                                        onclick={() => {
                                            const target = focusedMapStop;
                                            mapFocus = null;
                                            view = "day";
                                            day = target.dayIndex;
                                            sheet = target.id;
                                            pickTab("trip");
                                        }}
                                    />
                                </div>
                            </div>
                        {/if}
                        <div class="mapdaychips" aria-label="地圖顯示">
                            <Segmented
                                tone="chip"
                                width="{Math.min(340, 56 * (days.length + 1))}px"
                                options={[
                                    { label: "全部", on: mapDay === -1, pick: () => { mapDay = -1; mapFocus = null; } },
                                    ...days.map((d, di) => ({
                                        label: d.n,
                                        on: mapDay === di,
                                        pick: () => { mapDay = di; mapFocus = null; },
                                    })),
                                ]}
                            />
                        </div>
                    </div>
                </div>
            </div>
        {/if}

        {#if tab === "money"}
            <div class="page" in:slideIn={tabDir} out:slideOut={() => ({ dir: tabDir, top: -tabScroll })}>
                <div class="scroll content moneycontent">
                    {#if rawDoc}
                        <SplitPanel
                            phone
                            doc={rawDoc}
                            readonly={ro}
                            me={meValue()}
                            onAddMember={addTripMember}
                            onRemoveMember={removeTripMember}
                            onSaveExpense={saveExpense}
                            onDeleteExpense={deleteExpense}
                            onUpdateSettlement={setSettlementOptions}
                            onRecordTransfer={recordTransfer}
                            onDeleteTransfer={deleteTransfer}
                            onUpdateRate={updateTripRate}
                            onRefreshRates={refreshExchangeRates}
                        />
                    {/if}
                </div>
            </div>
        {/if}

        {#if tab === "more"}
            <div class="page" in:slideIn={tabDir} out:slideOut={() => ({ dir: tabDir, top: -tabScroll })}>
                <div class="scroll content morelist">
                    <div class="morecards">
                        <button type="button" class="morecard" onclick={() => openModal("trips")}>
                            <span class="mcmain">
                                <strong>行程清單與切換</strong>
                                <span>切換這台裝置上的行程，或建立空白與範例行程</span>
                            </span>
                            <span class="mchint">{tripEntries().length} 份</span>
                        </button>
                        <button type="button" class="morecard" onclick={() => openModal("stays")}>
                            <span class="mcmain">
                                <strong>住宿管理</strong>
                                <span>查看所有飯店、檢查缺漏或重疊日期，並新增或修改住宿</span>
                            </span>
                            <span class="mchint">{rawDoc?.stays.length ?? 0} 間</span>
                        </button>
                        <button type="button" class="morecard" onclick={() => openModal("share")}>
                            <span class="mcmain">
                                <strong>雲端同步與共用</strong>
                                <span>管理共用連結、同行者狀態與目前身分（{whoName()}）</span>
                            </span>
                            <span class="mchint">{curShared ? (curSync === "connected" ? "已同步" : curSync === "offline" ? "離線" : "同步中") : "本機"}</span>
                        </button>
                        <button type="button" class="morecard" onclick={() => openModal("history")}>
                            <span class="mcmain">
                                <strong>變更紀錄與快照還原</strong>
                                <span>查看操作紀錄，或在已共用行程預覽差異與還原快照</span>
                            </span>
                            <span class="mchint">{changeLog().length} 筆</span>
                        </button>
                        <button type="button" class="morecard" onclick={() => openModal("data")}>
                            <span class="mcmain">
                                <strong>匯入與匯出</strong>
                                <span>YAML、行事曆（.ics）、KML 與複製給 AI</span>
                            </span>
                            <span class="mchint">資料</span>
                        </button>
                        {#if onTheme}
                            <button type="button" class="morecard" onclick={(e) => onTheme(e)}>
                                <span class="mcmain">
                                    <strong>切換深淺主題</strong>
                                    <span>立即切換淺色與深色顯示外觀</span>
                                </span>
                                <span class="mchint">外觀</span>
                            </button>
                        {/if}
                    </div>
                    <p class="appver">{appVersion.tag}</p>
                </div>
            </div>
        {/if}
    </div>

    <!-- 分頁列（手機）：ui/NavBar phone 變體，懸浮在底部上方 -->
    <div class="tabwrap" class:behind={sheetBehind}>
        <NavBar phone items={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => pickTab(id), shift: id === "pool" }))} />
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

    <!-- 詳細資訊與編輯：同一個底部面板內原地切換。往下拉或點暗處關閉 -->
    {#if !activeModal && ((isPoolEdit && tab === "pool") || ((sel || travelDetail || editDraft || stayDraft || travelDraft) && tab === "trip"))}
        <!-- 底部面板（手機）：ui/phone/BottomSheet -->
        <BottomSheet
            label={isPoolEdit ? (editing?.kind === "pool-create" ? "新增地點" : "編輯地點") : travelDraft ? "編輯交通" : stayDraft ? "新增飯店" : editDraft ? (editDraft.mode === "flight-create" ? "新增班機" : "編輯行程") : travelDetail ? "交通詳細資訊" : "行程資訊"}
            onclose={() => {
                editing = null;
                sheet = "";
                travelSheet = null;
            }}
        >
            {#if travelDraft}
                {#key editKey}
                    <TravelEditor
                        phone
                        draft={travelDraft}
                        onsave={saveTravelEdit}
                        oncancel={cancelEdit}
                        onreset={resetTravelEdit}
                        onAutoCalc={autoCalcTravelEdit}
                    />
                {/key}
            {:else if stayDraft}
                {#key editKey}
                    <StayEditor
                        phone
                        draft={stayDraft}
                        days={stayDays}
                        onsave={saveStayCreate}
                        oncancel={cancelEdit}
                        onPlaceSearch={searchPlaces}
                        onPlaceResolve={resolvePlace}
                    />
                {/key}
            {:else if editDraft}
                {#key editKey}
                    <ItemEditor
                        phone
                        draft={editDraft}
                        days={days.map((d) => ({ n: d.n, label: d.label }))}
                        onsave={saveEdit}
                        oncancel={cancelEdit}
                        ontoPool={editDraft.mode === "edit" ? moveBackToPool : undefined}
                        ondelete={editDraft.mode === "edit" || editDraft.mode === "flight" || editDraft.mode === "pool-edit" ? deleteFromEdit : undefined}
                        onPlaceSearch={searchPlaces}
                        onPlaceResolve={resolvePlace}
                    />
                {/key}
            {:else if travelDetail}
                {@const travelMapDay = shown[travelSheet?.di ?? safeDay]}
                <div class="minimap"><MapView height="160px" compact dataset={travelMiniMapData} pins={travelMapDay ? pinsOf(travelMapDay, [[90, 110], [150, 36], [250, 50], [300, 110]], travelSheet?.id ?? "", 34, 26, routeMini) : []} route={routeMini} /></div>
                <TravelDetail
                    phone
                    closable={false}
                    detail={travelDetail}
                    onedit={ro ? undefined : () => travelSheet && openTravelEdit(travelSheet.di, travelSheet.id, true)}
                />
            {:else if sel && curShown}
                <div class="minimap"><MapView height="160px" compact dataset={itemMiniMapData} pins={pinsOf(curShown, [[90, 110], [150, 36], [250, 50], [300, 110]], sheet, 34, 26, routeMini)} route={routeMini} /></div>
                <ItemDetail
                    {sel}
                    phone
                    closable={false}
                    onedit={ro ? undefined : () => openEdit(safeDay, sheet, true)}
                    canDelete={!ro && sheet !== "hotel-am" && sheet !== "hotel-pm"}
                    ondelete={ro ? undefined : () => del(safeDay, curShown.n)(sheet)}
                />
            {/if}
        </BottomSheet>
    {:else if activeModal}
        <BottomSheet
            label={activeModal === "stays" ? "住宿管理" : activeModal === "trips" ? "行程清單" : activeModal === "history" ? "變更歷史與快照" : activeModal === "data" ? "匯入與匯出" : "共用與同步"}
            onclose={() => (activeModal = null)}
        >
            <div class="sheetwrap" data-modal="true">
                <h2 class="sheettitle">
                    {activeModal === "stays" ? "住宿管理" : activeModal === "trips" ? "行程清單" : activeModal === "history" ? "變更歷史與快照" : activeModal === "data" ? "匯入與匯出" : "共用與同步"}
                </h2>
                {#if activeModal === "stays" && rawDoc}
                    <StaySheet
                        phone
                        doc={rawDoc}
                        days={stayDays}
                        readonly={ro}
                        onCreate={createStay}
                        onUpdate={updateStay}
                        onDelete={deleteStay}
                        onPlaceSearch={searchPlaces}
                        onPlaceResolve={resolvePlace}
                    />
                {:else if activeModal === "share"}
                    <ShareSheet
                        phone
                        status={curSync}
                        shared={curShared}
                        readonly={ro}
                        {peers}
                        {members}
                        me={meValue()}
                        who={whoName()}
                        links={shareLinks()}
                        onStartShare={startShare}
                        onSelectMember={setMe}
                        onSetNickname={setNickname}
                        onOpenHistory={() => (activeModal = "history")}
                    />
                {:else if activeModal === "trips"}
                    <TripListSheet
                        phone
                        entries={tripEntries()}
                        activeLocalId={curEntry?.localId ?? ""}
                        onSwitch={async (id) => {
                            activeModal = null;
                            await switchTrip(id);
                        }}
                        onCreate={async (opts) => {
                            activeModal = null;
                            await createLocalTrip(opts);
                        }}
                        onDelete={async (id) => {
                            await deleteLocalTrip(id);
                        }}
                    />
                {:else if activeModal === "data" && rawDoc}
                    <DataSheet
                        phone
                        doc={rawDoc}
                        tripId={curEntry?.key ? curEntry.key.split(".")[0] : curEntry?.localId}
                        calendarUrl={shareLinks().calendar}
                        readonly={ro}
                        onImport={async (next) => {
                            const ok = await importTripYaml(next);
                            if (ok) {
                                editing = null;
                                sheet = "";
                                travelSheet = null;
                            }
                            return ok;
                        }}
                    />
                {:else}
                    <HistorySheet
                        phone
                        shared={curShared}
                        readonly={ro}
                        status={curSync}
                        log={changeLog()}
                        onLoadSnapshots={loadSnapshots}
                        onSaveSnapshot={saveSnapshotNow}
                        onPreviewDiff={previewSnapshotDiff}
                        onRestore={async (id) => {
                            const ok = await restoreSnapshot(id);
                            if (ok) {
                                editing = null;
                                sheet = "";
                                travelSheet = null;
                            }
                            return ok;
                        }}
                        onOpenShare={() => (activeModal = "share")}
                    />
                {/if}
            </div>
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
    .poolempty {
        margin: 12px 0;
        text-align: center;
        font-size: 14px;
        color: var(--ink2);
    }
    .todo {
        margin-top: 16px;
        padding: 24px;
        border-radius: 14px;
        border: 1px dashed var(--sep);
        color: var(--ink2);
        text-align: center;
    }
    .appver {
        margin: 16px 0 0;
        text-align: center;
        font-size: 12px;
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    /* 地圖頁：頂欄下面整塊都是地圖 */
    .page.map {
        height: calc(100dvh - 52px - env(safe-area-inset-top));
    }
    .mapfill {
        position: relative;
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
    .mapcontrols {
        position: absolute;
        left: 16px;
        right: 16px;
        bottom: calc(92px + env(safe-area-inset-bottom));
        z-index: 9;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        pointer-events: none;
    }
    .mapdaychips,
    .mapfocuscard {
        pointer-events: auto;
    }
    .mapdaychips {
        border-radius: 10px;
        box-shadow: 0 2px 8px rgba(var(--shadow-rgb), 0.15);
    }
    .mapfocuscard {
        width: 100%;
        max-width: 360px;
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--panel);
        box-shadow: var(--card-float);
        display: flex;
        flex-direction: column;
        gap: 8px;
        box-sizing: border-box;
    }
    .mfhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .mfhead strong {
        font-size: 15px;
        font-weight: var(--bold);
    }
    .mfclose {
        border: 0;
        background: transparent;
        color: var(--ink2);
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        padding: 2px 6px;
    }
    .mfactions {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    .mfactions a {
        font-size: 13px;
        font-weight: var(--bold);
        color: var(--sec);
        text-decoration: none;
    }
    .mfactions a:hover {
        text-decoration: underline;
    }
    .moneycontent {
        padding-top: 12px;
        padding-bottom: calc(112px + env(safe-area-inset-bottom));
    }

    /* 懸浮的分頁列：左右各留 16px，離底部 12px 加上 iPhone 的 Home 指示條 */
    .tabwrap {
        z-index: 10;
        position: fixed;
        left: 16px;
        right: 16px;
        bottom: calc(12px + env(safe-area-inset-bottom));
    }
    /* 底部面板開啟與滑動期間暫停底層分頁列毛玻璃模糊，避免手機 WebKit 每格重算背景模糊造成卡頓 */
    .tabwrap.behind :global(.glass) {
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        background: var(--fill);
    }

    .minimap {
        border-radius: 12px;
        overflow: hidden;
        margin-bottom: 16px;
    }
    .morelist {
        padding-top: 12px;
    }
    .morecards {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .morecard {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 16px;
        border: 0;
        border-radius: 12px;
        background: var(--card);
        color: var(--ink);
        text-align: left;
        cursor: pointer;
        box-shadow: var(--card-shadow);
    }
    .morecard:active {
        background: color-mix(in srgb, var(--card), var(--tint-ink) var(--tint-press));
    }
    .mcmain {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
    }
    .mcmain strong {
        font-size: 16px;
        font-weight: var(--bold);
    }
    .mcmain span {
        font-size: 13px;
        color: var(--ink2);
    }
    .mchint {
        flex: none;
        font-size: 13px;
        font-weight: var(--bold);
        color: var(--accent-text);
    }
    .sheetwrap {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .sheettitle {
        margin: 0;
        font-size: 18px;
        font-weight: var(--bold);
    }
</style>
