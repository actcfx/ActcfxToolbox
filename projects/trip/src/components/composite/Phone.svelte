<script lang="ts">
    import FloatingActions from "./FloatingActions.svelte";
    import {
        AddMenuButton,
        Button,
        DataSheet,
        DateStrip,
        DayHeading,
        DelayDialog,
        DeleteDialog,
        DeveloperSheet,
        FilterGroup,
        HistorySheet,
        Icon,
        IconButton,
        ItemDetail,
        ItemEditor,
        MapView,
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
    } from "../../design/ui";
    import { BottomSheet, DragDock } from "../../design/ui/phone";
    import { reorder, retargetDrag, type DockTarget, type Slot } from "../../design/ui/reorder";
    import { SLIDE_IN_MS, deleteWithMerge, reducedMotion, reflow, slideAway, slideBack, slideIn, slideOut } from "../../design/ui/motion";
    import { SETTLE_MS } from "@toolbox/shared/ui/spring";
    import { onMount, untrack } from "svelte";
    import { swipe } from "@toolbox/shared/ui/swipe.svelte";
    import { ic, type IconName } from "@toolbox/shared/icons";
    import { appVersion } from "@toolbox/shared/appVersion";
    import { clock, clockText, toggleClock } from "../../design/clock.svelte";
    import { clearOffline, clearRow, measureOffline, offline, offlineRow, toggleOffline } from "../../design/offline.svelte";
    import { answerDelete, deleteRequest } from "../../design/confirmDelete.svelte";
    import { shared } from "../../design/shared.svelte";
    import {
        activeEntry,
        addTripMember,
        canRedo,
        canUndo,
        changeLog,
        createStay,
        deleteExpense,
        deleteStay,
        goHome,
        changeTransferMethod,
        deleteTransfer,
        detailForTravel,
        dragging,
        delayDraft,
        setDelay,
        duplicateItem,
        duplicatePlace,
        endDragPreview,
        importTripYaml,
        isReadOnly,
        isShared,
        keepItem,
        loadGrants,
        loadSnapshots,
        loadViewKey,
        meValue,
        movePlace,
        movePoolToDay,
        moveItem,
        moveToDay,
        placeDetails,
        poolDetail,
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
        renameTripMember,
        setMemberPayment,
        memberPayments,
        resolvePlace,
        restoreSnapshot,
        revokeGrant,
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
        syncPeers,
        syncStatus,
        toPool,
        travelHint,
        tripInfo,
        tripMembers,
        undo,
        updateStay,
        updateTripRate,
        whoName,
        withoutItem,
    } from "../../design/order.svelte";
    import { buildDayMapData, buildOverviewMapData, buildPlaceMapData } from "../../design/mapData";
    import { createEditFlow } from "../../design/editFlow.svelte";
    import { filterPoolRows, mapFilteredPoolIndex, poolFilterOptions, type PoolFilter } from "../../design/poolFilter";
    import { TRANSIT_META } from "../../lib/transit";
    import { buildDay, detailOf, lateAfterDelay, pinsOf, slotted, statsOf, type Block } from "../../design/timeline";

    let { onTheme }: { onTheme?: (e?: MouseEvent) => void } = $props();

    // 手機（和電腦更像，但符合手機的操作）：
    //   頂欄（返回、行程名稱、同步點；復原、重做、共用）→ 日期列（總覽固定在最左邊，日期可以左右滑）
    //   總覽：一天一段排出全部的行程；單日：標題列 + 行程表
    //   點行程：底部面板（往下拉或點暗處關閉）；行程往左滑：編輯、刪除
    //   分頁列懸浮在底部上方
    // 一開始接著用共用的狀態（從電腦版換過來時，打開的資訊、哪一天都留著），之後改了也寫回去
    let tab = $state(shared.tab);
    // view：overview 總覽、day 單日；sheet：底部面板打開的行程
    let view = $state<"overview" | "day">(shared.view);
    let day = $state(shared.day);
    let sheet = $state(shared.item);
    let filter = $state<PoolFilter>({ cat: [...shared.filter.cat], pri: [...shared.filter.pri] });
    let poolQuery = $state(shared.poolQuery);
    let travelSheet = $state<{ di: number; id: string } | null>(null);
    // 打開詳情的景點池地點
    let poolSheet = $state(shared.tab === "pool" ? shared.pool : "");
    let late = $state<Record<string, boolean>>(shared.late);
    $effect(() => {
        Object.assign(shared, { tab, view, day, item: sheet, pool: poolSheet, filter, poolQuery, late });
    });

    const edit = createEditFlow({
        get day() {
            return day;
        },
        set day(v) {
            day = v;
        },
        get item() {
            return sheet;
        },
        set item(v) {
            sheet = v;
        },
        get travel() {
            return travelSheet;
        },
        set travel(v) {
            travelSheet = v;
        },
        selectWhileEditing: false,
        beforeOpen: () => {
            swipe.key = "";
            poolSheet = "";
        },
        remove: (di, id) => {
            sheet = "";
            del(di, days[di].n)(id);
        },
        onNotice: (message, remind) => showNotice(message, remind),
    });
    const {
        openCreate, openTransitCreate, openStayCreate, openEdit, openTravelEdit, openPoolCreate, openPoolEdit,
        saveEdit, saveTravelEdit, autoCalcTravelEdit, cancelEdit, deleteFromEdit, moveBackToPool,
    } = edit;
    const editing = $derived(edit.target);
    const editDraft = $derived(edit.draft);
    const stayForm = $derived(edit.stayForm);
    const travelDraft = $derived(edit.travelDraft);
    const editKey = $derived(edit.key);
    // 正在編輯的內容有修改且有錯時不能拖曳，因為拖曳之前要先儲存；空白新增表單尚未修改時不鎖拖曳
    const editBlocked = $derived(!!(edit.form ?? stayForm)?.dirty && !(edit.form ?? stayForm)!.valid);
    const standaloneForm = $derived(edit.form && editing?.kind !== "item" && !poolSheet ? edit.form : null);
    const standaloneTitle = $derived(
        editing?.kind === "create"
            ? "新增行程"
            : editing?.kind === "transit-create"
              ? TRANSIT_META[standaloneForm?.transitMode ?? "flight"].createTitle
              : editing?.kind === "pool-create"
                ? "新增地點"
                : editing?.kind === "pool-edit"
                  ? "編輯地點"
                  : "",
    );
    function leaveThen(fn: () => void) {
        if (!(edit.form ?? stayForm)?.hasPendingLookup()) {
            if (edit.leave()) fn();
            return;
        }
        void edit.leaveAsync().then((ok) => {
            if (ok) fn();
        });
    }
    onMount(() => edit.connect());
    onMount(() => () => answerDelete(false));
    $effect(() => {
        edit.checkActive();
    });
    const isPoolEdit = $derived(editing?.kind === "pool-create" || editing?.kind === "pool-edit");
    const poolInfo = $derived(poolSheet ? poolDetail(poolSheet) : null);
    const poolMap = $derived(poolInfo ? buildPlaceMapData(poolInfo.place, poolSheet, poolInfo.sel.name) : undefined);
    // 地點不在了（刪除、排進行程、被同行的人刪除）：關閉詳情，復原時不會再打開
    $effect(() => {
        if (poolSheet && !poolInfo) poolSheet = "";
    });
    function openPool(id: string) {
        leaveThen(() => {
            swipe.key = "";
            poolSheet = id;
        });
    }
    // 從詳情進入編輯：在同一頁換成欄位，離開編輯後回到詳情
    function editPool() {
        const id = poolSheet;
        openPoolEdit(id);
        poolSheet = id;
    }
    const travelDetail = $derived.by(() => (travelSheet ? detailForTravel(travelSheet.di, travelSheet.id) : null));

    const trip = $derived(tripInfo());
    const members = $derived(tripMembers());
    const pDetails = $derived(placeDetails());
    const days = $derived(shownDays());
    const ro = $derived(isReadOnly());
    const curShared = $derived(isShared());
    const curSync = $derived(syncStatus());
    const peers = $derived(syncPeers());
    const curEntry = $derived(activeEntry());
    const rawDoc = $derived(rawTripDoc());
    const stayDays = $derived(days.map((d, i) => ({ n: d.n, label: d.label, date: rawDoc?.days[i]?.date ?? "" })));
    let activeModal = $state<"stays" | "share" | "history" | "data" | "dev" | null>(null);
    const DEV_MODE_KEY = "trip-dev-mode";
    function readDevMode(): boolean {
        try {
            return localStorage.getItem(DEV_MODE_KEY) === "1";
        } catch {
            return false;
        }
    }
    let devUnlocked = $state(readDevMode());
    let verTaps = 0;
    let verTimer: ReturnType<typeof setTimeout> | undefined;
    $effect(() => () => clearTimeout(verTimer));

    // 打開「更多」頁和重新下載完成後，計算離線檔案的大小
    $effect(() => {
        if (tab === "more" && offline.mode === "on" && offline.clearing !== "busy") void measureOffline();
    });

    function tapVersion() {
        if (devUnlocked) return;
        clearTimeout(verTimer);
        verTaps += 1;
        if (verTaps >= 5) {
            verTaps = 0;
            devUnlocked = true;
            try {
                localStorage.setItem(DEV_MODE_KEY, "1");
            } catch {
                // 無法寫入 localStorage 時，仍保留這次畫面的解鎖狀態
            }
            return;
        }
        verTimer = setTimeout(() => (verTaps = 0), 2000);
    }
    let mapDay = $state(-1);
    let mapFocus = $state<{ di: number; id: string } | null>(null);

    $effect(() => {
        if (days.length > 0 && day >= days.length) day = 0;
    });
    const safeDay = $derived(days.length ? Math.min(day, days.length - 1) : 0);

    $effect(() => {
        setActiveItemPresence(sheet || undefined);
    });

    function openModal(kind: "stays" | "share" | "history" | "data") {
        if (kind === "history" && ro) return;
        leaveThen(() => {
            sheet = "";
            poolSheet = "";
            travelSheet = null;
            swipe.key = "";
            activeModal = kind;
        });
    }

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });

    // 延誤的彈窗。新加的延誤儲存後直接套用（和按過「+N」一樣）；修改已有的延誤時，維持目前的顯示方式
    let delayAt = $state.raw<{ di: number; id: string } | null>(null);
    const delayInfo = $derived.by(() => {
        const info = delayAt && delayDraft(delayAt.di, delayAt.id);
        if (!delayAt || !info) return null;
        const { transit, ...rest } = info;
        const key = days[delayAt.di].n + ":" + delayAt.id;
        // 彈窗的時間和卡片用同一個狀態（late）；交通班次一律直接顯示新的時間，還沒有延誤時先當成會套用
        const free = !transit && info.minutes > 0;
        return { ...rest, applied: !free || !!late[key], ontoggle: free ? () => dayState.toggleLate(key) : undefined };
    });
    function saveDelay(minutes: number) {
        if (!delayAt) return;
        const { di, id } = delayAt;
        const applied = delayInfo?.applied ?? true;
        const transit = !!delayDraft(di, id)?.transit;
        delayAt = null;
        setDelay(di, id, minutes);
        late = lateAfterDelay(late, days[di].n + ":" + id, { minutes, applied, transit });
    }
    let notice = $state("");
    let noticeRemind = $state(false);
    let noticeTimer: ReturnType<typeof setTimeout> | undefined;
    $effect(() => () => clearTimeout(noticeTimer));
    function showNotice(message: string, remind = false) {
        notice = message;
        noticeRemind = remind;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => (notice = ""), remind ? 8000 : 5000);
    }
    const last = $derived(days.length - 1);
    async function savePayment(id: string, text: string) {
        if (!(await setMemberPayment(id, text))) showNotice("收款方式未儲存\n無法加密，請改用 https 開啟");
    }
    function handleUndo() {
        if (ro || edit.form || stayForm) return;
        edit.close();
        travelSheet = null;
        swipe.key = "";
        undo();
    }
    function handleRedo() {
        if (ro || edit.form || stayForm) return;
        edit.close();
        travelSheet = null;
        swipe.key = "";
        redo();
    }
    // 點行程或交通：打開那一天的底部面板（滑開的列由 TimelineBlock 先收回）
    const openItem = (di: number) => (id: string) => () =>
        leaveThen(() => {
            travelSheet = null;
            day = di;
            sheet = id;
        });
    function openTravel(di: number, id: string) {
        leaveThen(() => {
            day = di;
            sheet = "";
            swipe.key = "";
            travelSheet = { di, id };
        });
    }
    function closeSheet() {
        leaveThen(() => {
            sheet = "";
            poolSheet = "";
            travelSheet = null;
        });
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
                  designDay: shown[mapDay],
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
            ? buildDayMapData(rawDoc, travelSheet.di, { selectedId: travelSheet.id, designDay: shown[travelSheet.di], travel: travelDetail })
            : undefined,
    );
    const itemMiniMapData = $derived(
        rawDoc && sheet ? buildDayMapData(rawDoc, safeDay, { selectedId: sheet, designDay: shown[safeDay] }) : undefined,
    );
    const del = (di: number, n: string) => (id: string) => {
        if (ro) return;
        deleteWithMerge(di, id, () => {
            if (sheet === id) sheet = "";
            if (travelSheet && travelSheet.di === di && travelSheet.id === id) travelSheet = null;
            edit.closeFor(id);
            removeItem(n)(id);
        });
    };
    const move = moveItem;
    const curShown = $derived(shown[safeDay]);
    const dayBlocks = $derived(curShown ? buildDay(curShown, openItem(safeDay), dayState, safeDay === last) : { blocks: [], extra: {} });
    // 手機總覽進場時先只掛載填滿畫面的前幾天，避免切換瞬間一次建立全部天數拖慢滑入動畫；動畫結束後分批補齊，使用者先捲動或拖移時立刻展開
    let ovLimit = $state(Infinity);
    let ovDeferred = $state(false);
    function initialOvLimit() {
        let count = 0;
        let items = 0;
        for (const d of shown) {
            count++;
            items += d.items.length;
            if (count >= 2 && items >= 6) break;
        }
        return Math.max(count, Math.min(2, shown.length));
    }
    function startOverviewProgressive() {
        if (swipe.reorder) {
            ovLimit = Infinity;
            ovDeferred = false;
            return;
        }
        const init = initialOvLimit();
        if (init < shown.length) {
            ovLimit = init;
            ovDeferred = true;
        } else {
            ovLimit = Infinity;
            ovDeferred = false;
        }
    }
    const overview = $derived(
        view === "overview"
            ? shown.slice(0, ovLimit).map((d, di) => ({
                  d,
                  stats: statsOf(d, late, clockText),
                  blocks: buildDay(d, openItem(di), dayState, di === last).blocks,
              }))
            : [],
    );
    $effect(() => {
        if (tab !== "trip" || view !== "overview" || !ovDeferred) return;
        if (swipe.reorder) {
            ovLimit = Infinity;
            ovDeferred = false;
            return;
        }
        let raf = 0;
        const finish = () => {
            clearTimeout(timer);
            cancelAnimationFrame(raf);
            ovLimit = Infinity;
            ovDeferred = false;
        };
        const step = () => {
            const total = shown.length;
            const next = untrack(() => ovLimit) + 2;
            if (next >= total) {
                finish();
                return;
            }
            ovLimit = next;
            raf = requestAnimationFrame(step);
        };
        const delay = reducedMotion() ? 0 : SLIDE_IN_MS + 40;
        const timer = window.setTimeout(() => {
            raf = requestAnimationFrame(step);
        }, delay);
        const onScroll = () => {
            if (window.scrollY > 16) finish();
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            clearTimeout(timer);
            cancelAnimationFrame(raf);
            window.removeEventListener("scroll", onScroll);
        };
    });
    const sel = $derived(sheet && curShown ? detailOf(curShown, dayBlocks.extra, sheet, pDetails, late) : null);
    // 分帳頁的底部面板（新增和編輯帳目、分帳設定）由 SplitPanel 打開
    let moneyPanel = $state(false);
    const sheetOpen = $derived(
        !!activeModal ||
            (moneyPanel && tab === "money") ||
            ((isPoolEdit || !!poolInfo) && tab === "pool") ||
            ((!!sel || !!travelDetail || !!editDraft || !!stayForm || !!travelDraft) && tab === "trip"),
    );
    let sheetBehind = $state(false);
    $effect(() => {
        if (sheetOpen) {
            sheetBehind = true;
            return;
        }
        if (!sheetBehind) return;
        const t = window.setTimeout(() => (sheetBehind = false), SETTLE_MS + 60);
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
    const shownCards = $derived(filterPoolRows(allCards, filter, poolQuery, pDetails));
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
            edit.leave();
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
        leaveThen(() => {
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
                if (view === "overview") startOverviewProgressive();
            }
            tab = next;
            sheet = "";
            poolSheet = "";
            travelSheet = null;
            swipe.key = "";
            window.scrollTo({ top: 0 });
        });
    }

    function pickOverview() {
        if (view === "overview") return;
        leaveThen(() => {
            dayDir = -1;
            dayScroll = window.scrollY;
            startOverviewProgressive();
            view = "overview";
            swipe.key = "";
            window.scrollTo({ top: 0 });
        });
    }

    function pickDay(i: number) {
        if (view === "day" && i === day) return;
        leaveThen(() => {
            dayDir = i > (view === "overview" ? -1 : day) ? 1 : -1;
            dayScroll = window.scrollY;
            ovDeferred = false;
            ovLimit = Infinity;
            view = "day";
            day = i;
            swipe.key = "";
            // 換一天：回到最上面
            window.scrollTo({ top: 0 });
        });
    }

</script>

<!-- 頂欄固定在畫面最上面（換分頁時不動）；日期列只在行程頁裡跟著分頁一起滑動 -->
<div class="phone app" class:on-map={tab === "map"} class:covered={sheetOpen || !!delayInfo || deleteRequest.title !== null} class:settling={sheetBehind}>
    <div class="head">
        <!-- 頂欄（手機）：ui/TopBar phone 變體 -->
        <TopBar
            phone
            title={trip.title}
            syncStatus={curSync}
            readonly={ro}
            canUndo={canUndo() && !edit.form && !stayForm}
            canRedo={canRedo() && !edit.form && !stayForm}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onBack={() => goHome()}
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
                    </div>
                    <TextField phone bind:value={poolQuery} type="search" label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                    <FilterGroup bind:selected={filter.cat} options={poolFilterOptions.cat} size="sm" label="分類" />
                    <FilterGroup bind:selected={filter.pri} options={poolFilterOptions.pri} size="sm" label="優先度" />
                    <!-- 長按拖移改變順序；拖到畫面右邊的行程圖示展開並選哪一天（停 0.35 秒切換過去，馬上放開則加到那一天最後並跳過去） -->
                    <div class="placelist" use:reorder={{ disabled: ro || editBlocked, onMove: (id, to) => movePlace(id, mapFilteredPoolIndex(allCards, shownCards, id, to)), transfer: cardMove("pool"), slot: (s) => (poolSlot = s) }}>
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
                                        row={{ ...p.row, onPick: () => openPool(p.row!.id) }}
                                        askName={p.row.name}
                                        oncopy={ro ? undefined : () => duplicatePlace(p.row!.id)}
                                        onedit={ro ? undefined : () => openPoolEdit(p.row!.id)}
                                        ondelete={ro ? undefined : () => {
                                            edit.closePoolFor(p.row!.id);
                                            removePlace(p.row!.id);
                                        }}
                                    />
                                {/if}
                            </div>
                        {/each}
                        {#if poolView.length === 0 && (filter.cat.length > 0 || filter.pri.length > 0 || poolQuery.trim())}
                            <p class="poolempty">沒有符合條件的地點</p>
                        {/if}
                    </div>
                    {#if !ro}
                        <FloatingActions><Button variant="floating" size="lg" label="＋ 新增地點" onclick={openPoolCreate} /></FloatingActions>
                    {/if}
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
                                        <section class="dayblock" class:sep={di > 0} aria-label="{o.d.n} {o.d.label}" data-day={di} use:reorder={{ disabled: ro || editBlocked, onMove: (id, to) => keepItem(() => move(di)(id, to), id), transfer: cardMove(di), slot: setTl(di) }}>
                                            <DayHeading phone n={o.d.n} label={o.d.label} items={o.stats}>
                                                <!-- 總覽也可以加入行程（加到這一天） -->
                                                {#if !ro}
                                                    <AddMenuButton
                                                        phone
                                                        onAddItem={() => openCreate(di)}
                                                        onAddTransit={() => openTransitCreate(di)}
                                                        onAddStay={() => openStayCreate(di)}
                                                    />
                                                {/if}
                                            </DayHeading>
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
                                                        ondelay={ro ? undefined : (id) => (delayAt = { di: di, id })}
                                                        onedit={ro ? undefined : (id) => openEdit(di, id, false)}
                                                        ondelete={ro ? undefined : del(di, o.d.n)}
                                                    />
                                                </div>
                                            {/each}
                                        </section>
                                    {/each}
                                {:else if curShown}
                                    {@const activeSlot = tab === "trip" && view === "day" && tlSlot && tlSlot.di === safeDay ? tlSlot.s : null}
                                    <DayHeading phone n={curShown.n} label={curShown.label} items={statsOf(curShown, late, clockText)} />
                                    <!-- 長按拖移改變順序；從景點池拖進來時也放進這裡（daylist） -->
                                    <div class="daylist" data-day={safeDay} use:reorder={{ disabled: ro || editBlocked, onMove: (id, to) => keepItem(() => move(safeDay)(id, to), id), transfer: cardMove(safeDay), slot: setTl(safeDay) }}>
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
                                                    ondelay={ro ? undefined : (id) => (delayAt = { di: safeDay, id })}
                                                    onedit={ro ? undefined : (id) => openEdit(safeDay, id, false)}
                                                    ondelete={ro ? undefined : del(safeDay, curShown.n)}
                                                />
                                            </div>
                                        {/each}
                                    </div>
                                    {#if !ro}
                                        <FloatingActions>
                                            <AddMenuButton
                                                phone
                                                floating
                                                onAddItem={() => openCreate(safeDay)}
                                                onAddTransit={() => openTransitCreate(safeDay)}
                                                onAddStay={() => openStayCreate(safeDay)}
                                            />
                                        </FloatingActions>
                                    {/if}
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
                                <div class="mfhead bare-ib">
                                    <strong>{focusedMapStop.name}</strong>
                                    <IconButton icon={ic.close} size="sm" label="關閉地點卡" onclick={() => (mapFocus = null)} />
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
                                width="{56 * (days.length + 1)}px"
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
                            bind:panelOpen={moneyPanel}
                            doc={rawDoc}
                            readonly={ro}
                            me={meValue()}
                            onAddMember={addTripMember}
                            onRemoveMember={removeTripMember}
                            onRenameMember={renameTripMember}
                payments={memberPayments()}
                onSetPayment={savePayment}
                            onSaveExpense={saveExpense}
                            onDeleteExpense={deleteExpense}
                            onUpdateSettlement={setSettlementOptions}
                            onRecordTransfer={recordTransfer}
                            onDeleteTransfer={deleteTransfer}
                            onChangeMethod={changeTransferMethod}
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
                        {#if !ro}
                            <button type="button" class="morecard" onclick={() => openModal("history")}>
                                <span class="mcmain">
                                    <strong>變更紀錄與快照還原</strong>
                                    <span>查看操作紀錄，或在已共用行程預覽差異與還原快照</span>
                                </span>
                                <span class="mchint">{changeLog().length} 筆</span>
                            </button>
                        {/if}
                        <button type="button" class="morecard" onclick={() => openModal("data")}>
                            <span class="mcmain">
                                <strong>匯入與匯出</strong>
                                <span>YAML、行事曆（.ics）、KML 與複製給 AI</span>
                            </span>
                            <span class="mchint">資料</span>
                        </button>
                        <button type="button" class="morecard" onclick={toggleClock}>
                            <span class="mcmain">
                                <strong>時間顯示</strong>
                                <span>半夜過後的時間：{clock.hours === 30 ? "25:30" : "01:30 隔天"}</span>
                            </span>
                            <span class="mchint">{clock.hours} 小時制</span>
                        </button>
                        <button type="button" class="morecard" disabled={offlineRow().disabled} onclick={toggleOffline}>
                            <span class="mcmain">
                                <strong>離線使用</strong>
                                <span>{offlineRow().note}</span>
                            </span>
                            <span class="mchint">{offlineRow().hint}</span>
                        </button>
                        <button type="button" class="morecard" disabled={clearRow().disabled} onclick={clearOffline}>
                            <span class="mcmain">
                                <strong>清除快取</strong>
                                <span>{clearRow().note}</span>
                            </span>
                            <span class="mchint">{clearRow().hint}</span>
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
                        {#if devUnlocked}
                            <button type="button" class="morecard" onclick={() => openModal("dev")}>
                                <span class="mcmain">
                                    <strong>開發者選項</strong>
                                    <span>MCP 端點與已連接的 AI 應用程式</span>
                                </span>
                                <span class="mchint">MCP</span>
                            </button>
                        {/if}
                    </div>
                    <button type="button" class="appver" onclick={tapVersion}>{appVersion.tag}</button>
                </div>
            </div>
        {/if}
    </div>

    <!-- 分頁列（手機）：ui/NavBar phone 變體，懸浮在底部上方 -->
    <NavBar phone behind={sheetBehind} items={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => pickTab(id), shift: id === "pool" }))} />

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
    {#if !activeModal && (((isPoolEdit || poolInfo) && tab === "pool") || ((sel || travelDetail || editDraft || stayForm || travelDraft) && tab === "trip"))}
        <!-- 底部面板（手機）：ui/phone/BottomSheet -->
        <BottomSheet
            label={standaloneTitle || (poolInfo ? "地點資訊" : travelDraft ? "編輯交通" : editing?.kind === "part" ? (editing.part === "sub" ? "子行程" : "備案") : stayForm ? "新增飯店" : editing?.kind === "transit-create" ? "新增交通班次" : editDraft ? "編輯行程" : travelDetail ? "交通詳細資訊" : "行程資訊")}
            onclose={closeSheet}
        >
            {#if travelDraft}
                {#key editKey}
                    <TravelEditor
                        phone
                        draft={travelDraft}
                        onsave={saveTravelEdit}
                        oncancel={cancelEdit}
                        onAutoCalc={autoCalcTravelEdit}
                    />
                {/key}
            {:else if stayForm}
                <h2 class="formtitle">新增飯店</h2>
                {#key editKey}
                    <StayEditor
                        phone
                        form={stayForm}
                        days={stayDays}
                        onsave={() => void edit.saveForm()}
                        oncancel={cancelEdit}
                        onPlaceSearch={ro ? undefined : searchPlaces}
                        onPlaceResolve={ro ? undefined : resolvePlace}
                    />
                {/key}
            {:else if standaloneForm}
                <h2 class="formtitle">{standaloneTitle}</h2>
                {#key editKey}
                    <ItemDetail
                        phone
                        form={standaloneForm}
                        days={stayDays}
                        onsave={() => void edit.saveForm()}
                        oncancel={cancelEdit}
                        ondelete={editing?.kind === "pool-edit" ? deleteFromEdit : undefined}
                        onPlaceSearch={ro ? undefined : searchPlaces}
                        onPlaceResolve={ro ? undefined : resolvePlace}
                    />
                {/key}
            {:else if poolInfo && tab === "pool"}
                <div class="itempage">
                    {#if poolMap}<div class="minimap"><MapView height="var(--map-h)" compact belowNav dataset={poolMap} /></div>{/if}
                    {#key poolSheet}
                        <ItemDetail
                            sel={poolInfo.sel}
                            phone
                            form={edit.form}
                            days={stayDays}
                            onedit={ro ? undefined : editPool}
                            onsave={() => void edit.saveForm()}
                            oncancel={cancelEdit}
                            onclose={closeSheet}
                            ondelete={deleteFromEdit}
                            onPlaceSearch={ro ? undefined : searchPlaces}
                            onPlaceResolve={ro ? undefined : resolvePlace}
                        />
                    {/key}
                </div>
            {:else if editDraft && !edit.form}
                {#key editKey}
                    <ItemEditor
                        phone
                        draft={editDraft}
                        days={days.map((d) => ({ n: d.n, label: d.label }))}
                        onsave={saveEdit}
                        oncancel={cancelEdit}
                        ontoPool={editDraft.mode === "edit" ? moveBackToPool : undefined}
                        ondelete={deleteFromEdit}
                        onPlaceSearch={editing?.kind === "part" ? undefined : searchPlaces}
                        onPlaceResolve={editing?.kind === "part" ? undefined : resolvePlace}
                    />
                {/key}
            {:else if travelDetail}
                {@const travelMapDay = shown[travelSheet?.di ?? safeDay]}
                <div class="minimap"><MapView height="160px" compact belowNav dataset={travelMiniMapData} pins={travelMapDay ? pinsOf(travelMapDay, [[90, 110], [150, 36], [250, 50], [300, 110]], travelSheet?.id ?? "", 34, 26, routeMini) : []} route={routeMini} /></div>
                <TravelDetail
                    phone
                    detail={travelDetail}
                    onclose={closeSheet}
                    onedit={ro ? undefined : () => travelSheet && openTravelEdit(travelSheet.di, travelSheet.id, true)}
                />
            {:else if sel && curShown}
                <div class="itempage">
                    <div class="minimap">
                        <MapView height="var(--map-h)" compact belowNav dataset={itemMiniMapData} pins={pinsOf(curShown, [[90, 110], [150, 36], [250, 50], [300, 110]], sheet, 34, 26, routeMini)} route={routeMini} />
                    </div>
                    {#key sheet}
                        <ItemDetail
                            {sel}
                            phone
                            form={edit.form}
                            days={stayDays}
                            onedit={ro ? undefined : () => openEdit(safeDay, sheet, true)}
                            onsave={() => void edit.saveForm()}
                            oncancel={cancelEdit}
                            onclose={closeSheet}
                            ontoPool={edit.form?.isTransit || edit.form?.isHotel || edit.form?.isStayItem ? undefined : moveBackToPool}
                            ondelete={edit.form?.isHotel ? undefined : deleteFromEdit}
                            onPlaceSearch={ro ? undefined : searchPlaces}
                            onPlaceResolve={ro ? undefined : resolvePlace}
                        />
                    {/key}
                </div>
            {/if}
        </BottomSheet>
    {:else if activeModal && !(activeModal === "history" && ro)}
        <BottomSheet
            label={activeModal === "stays" ? "住宿管理" : activeModal === "history" ? "變更歷史與快照" : activeModal === "data" ? "匯入與匯出" : activeModal === "dev" ? "開發者選項" : "共用與同步"}
            onclose={() => (activeModal = null)}
        >
            <div class="sheetwrap" data-modal="true">
                <h2 class="sheettitle">
                    {activeModal === "stays" ? "住宿管理" : activeModal === "history" ? "變更歷史與快照" : activeModal === "data" ? "匯入與匯出" : activeModal === "dev" ? "開發者選項" : "共用與同步"}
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
                        onNotice={showNotice}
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
                        onLoadViewKey={loadViewKey}
                        onSelectMember={setMe}
                        onSetNickname={setNickname}
                        onOpenHistory={() => (activeModal = "history")}
                    />
                {:else if activeModal === "dev"}
                    <DeveloperSheet
                        phone
                        shared={curShared}
                        readonly={ro}
                        mcpUrl={shareLinks().mcp}
                        onLoadGrants={loadGrants}
                        onRevokeGrant={revokeGrant}
                        onOpenShare={() => (activeModal = "share")}
                    />
                {:else if activeModal === "data" && rawDoc}
                    <DataSheet
                        phone
                        doc={rawDoc}
                        tripId={curEntry?.key ? curEntry.key.split(".")[0] : curEntry?.localId}
                        calendarUrl={shareLinks().calendar}
                        onLoadViewKey={loadViewKey}
                        readonly={ro}
                        onImport={async (next) => {
                            const ok = await importTripYaml(next);
                            if (ok) {
                                edit.close();
                                sheet = "";
                                travelSheet = null;
                            }
                            return ok;
                        }}
                    />
                {:else if activeModal === "history" && !ro}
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
                                edit.close();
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

{#if deleteRequest.title !== null}
    <DeleteDialog title={deleteRequest.title} phone onanswer={answerDelete} />
{/if}

{#if delayAt && delayInfo}
    {#key delayAt}
        <DelayDialog {...delayInfo} phone onsave={saveDelay} onclose={() => (delayAt = null)} />
    {/key}
{/if}

{#if notice}
    <div class="noticebar" role="status" aria-live="polite">
        {#if noticeRemind}<span class="noticeicon"><Icon d={ic.warn} size={16} /></span>{/if}
        <span class="noticetext">{notice}</span>
        <IconButton icon={ic.close} label="關閉通知" size="sm" onclick={() => (notice = "")} />
    </div>
{/if}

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
        font-size: var(--text-s);
        line-height: var(--line-s);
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
        top: calc(var(--topbar-phone) + env(safe-area-inset-top));
        /* 疊在頂欄上面：日期的鍵盤外框會超出日期列上緣 4px，才不會被頂欄的底色蓋住 */
        z-index: 7;
        background: var(--bg);
    }
    .scroll {
        flex: 1;
    }
    /* 捲動區域底部多留空間，最後一張卡片不會被懸浮的分頁列擋住 */
    .content {
        padding: 0 var(--space-4) calc(var(--tabbar-clear) + var(--space-10));
    }
    .tripcontent {
        display: flex;
        flex-direction: column;
        padding: 0;
    }
    .day-stage {
        flex: 1;
        position: relative;
        display: grid;
    }
    .day-pane {
        grid-area: 1 / 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        padding: 0 var(--space-4) calc(var(--tabbar-clear) + var(--space-10));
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
        /* 內容很少的頁面離開時也撐滿，右下角的按鈕才不會跳動 */
        min-height: 100%;
        box-sizing: border-box;
        pointer-events: none;
    }



    .daylist,
    .dayblock {
        position: relative;
    }
    .dayblock.sep {
        margin-top: var(--space-6);
        border-top: 1px solid var(--sep);
    }

    /* 景點池 */
    .poolpage {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding-top: var(--space-2);
    }
    /* 景點池的行程卡：和外面一樣的間距（外面的 .poolpage 是 gap 12px） */
    /* 放的位置：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotwrap {
        display: grid;
    }
    .placelist {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .poolhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }
    .poolhead h2 {
        margin: 0;
        font-size: var(--text-h3);
        font-weight: var(--bold);
    }
    .count {
        font-size: var(--text-s);
        font-weight: var(--regular);
        color: var(--ink2);
    }
    .poolempty {
        margin: var(--space-3) 0;
        text-align: center;
        font-size: var(--text-s);
        color: var(--ink2);
    }
    .todo {
        margin-top: var(--space-4);
        padding: var(--space-6);
        border-radius: var(--radius-m);
        border: 1px dashed var(--sep);
        color: var(--ink2);
        text-align: center;
    }
    .appver {
        display: block;
        margin: var(--space-4) auto 0;
        padding: 0;
        border: 0;
        background: transparent;
        text-align: center;
        font-family: inherit;
        font-size: var(--text-xs);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
        cursor: default;
        user-select: none;
    }
    /* 地圖頁：頂欄下面整塊都是地圖 */
    .page.map {
        height: calc(100dvh - var(--topbar-phone) - env(safe-area-inset-top));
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
        bottom: calc(var(--tabbar-clear) + var(--space-4));
        z-index: 9;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2);
        pointer-events: none;
    }
    .mapdaychips,
    .mapfocuscard {
        pointer-events: auto;
    }
    .mapdaychips {
        max-width: 100%;
        border-radius: var(--radius-s);
        box-shadow: 0 2px 8px rgba(var(--shadow-rgb), 0.15);
    }
    .mapfocuscard {
        width: 100%;
        max-width: 360px;
        padding: var(--space-3) var(--space-3);
        border-radius: var(--radius-m);
        background: var(--panel);
        box-shadow: var(--card-float);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        box-sizing: border-box;
    }
    .mfhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .mfhead strong {
        font-size: var(--text-s);
        font-weight: var(--bold);
    }
    .mfactions {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .mfactions a {
        font-size: var(--text-xs);
        font-weight: var(--bold);
        color: var(--accent-text);
        text-decoration: none;
    }
    .mfactions a:hover {
        text-decoration: underline;
    }
    /* 內容很少時也撐滿畫面，「新增帳目」才會在分頁列上面 */
    .moneycontent {
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        min-height: calc(100dvh - var(--topbar-phone) - env(safe-area-inset-top));
        padding-top: var(--space-3);
        padding-bottom: calc(var(--tabbar-clear) + var(--space-10));
    }

    /* 底部面板或對話框蓋住頁面時，後面的黃色按鈕變成灰色，只有面板上的按鈕是黃色；關閉時和面板一起恢復 */
    .app.covered :global(:is(.btn.primary, .btn.floating, .ib.primary):not(.sheet *, [data-modal] *)) {
        background: var(--sub-hover);
        color: var(--ink);
    }
    .app.settling :global(:is(.btn.primary, .btn.floating, .ib.primary)) {
        transition-duration: calc(0.25s * var(--motion-scale, 1));
    }
    .itempage {
        --map-h: 160px;
    }
    .formtitle {
        margin: 0 0 var(--space-4);
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
        color: var(--ink);
    }
    .minimap {
        border-radius: var(--radius-m);
        overflow: clip;
        margin-bottom: var(--space-4);
    }
    .morelist {
        padding-top: var(--space-3);
    }
    .morecards {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .morecard {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        border: 0;
        border-radius: var(--radius-m);
        background: var(--card);
        color: var(--ink);
        text-align: left;
        cursor: pointer;
        box-shadow: var(--card-shadow);
    }
    .morecard:active {
        background: color-mix(in srgb, var(--card), var(--tint-ink) var(--tint-press));
    }
    .morecard:disabled {
        opacity: 0.35;
        pointer-events: none;
    }
    .mcmain {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        min-width: 0;
    }
    .mcmain strong {
        font-size: var(--text-m);
        font-weight: var(--bold);
    }
    .mcmain span {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .mchint {
        flex: none;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        color: var(--accent-text);
    }
    .sheetwrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
    }
    .sheettitle {
        margin: 0;
        font-size: var(--text-l);
        font-weight: var(--bold);
    }
    .noticebar {
        position: fixed;
        left: var(--space-4);
        right: var(--space-4);
        /* 右下角是主要操作的按鈕，所以通知在上面，也不會被底部面板蓋住 */
        top: calc(var(--space-2) + env(safe-area-inset-top));
        z-index: 40;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
        border-radius: var(--radius-m);
        background: var(--panel);
        color: var(--ink);
        font-size: var(--text-s);
        line-height: var(--line-s);
        box-shadow: var(--card-float);
    }
    .noticetext {
        flex: 1;
        min-width: 0;
        white-space: pre-line;
    }
    .noticeicon {
        display: flex;
        flex: none;
        color: var(--remind);
    }
</style>
