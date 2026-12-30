<script lang="ts">
    import { onMount } from "svelte";
    import DetailTools from "./DetailTools.svelte";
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
        MetaLine,
        ModalDialog,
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
    import "../../design/columns.css";
    import { Splitter, loadRatio } from "@toolbox/shared/ui/desktop";
    import { ic, type IconName } from "@toolbox/shared/icons";
    import { appVersion } from "@toolbox/shared/appVersion";
    import { clock, clockText, toggleClock } from "../../design/clock.svelte";
    import { clearOffline, clearRow, measureOffline, offline, offlineRow, toggleOffline } from "../../design/offline.svelte";
    import { answerDelete, deleteRequest } from "../../design/confirmDelete.svelte";
    import { shared } from "../../design/shared.svelte";
    import { filterPoolRows, mapFilteredPoolIndex, poolFilterOptions, type PoolFilter } from "../../design/poolFilter";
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
        delayDraft,
        setDelay,
        duplicateItem,
        duplicatePlace,
        importTripYaml,
        isReadOnly,
        isShared,
        loadGrants,
        loadSnapshots,
        loadViewKey,
        meValue,
        movePlace,
        movePoolToDay,
        movePoolToPart,
        moveItem,
        moveToDay,
        keepItem,
        placeDetails,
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
        dragging,
        endDragPreview,
        poolDetail,
        poolRowOf,
        previewDrop,
        previewPart,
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
        startShare,
        syncPeers,
        syncStatus,
        withoutItem,
        shownDays,
        shownPlaces,
        toPool,
        travelHint,
        tripInfo,
        tripMembers,
        undo,
        updateStay,
        updateTripRate,
        whoName,
        type PartKind,
    } from "../../design/order.svelte";
    import { buildDayMapData, buildOverviewMapData, buildPlaceMapData } from "../../design/mapData";
    import { createEditFlow } from "../../design/editFlow.svelte";
    import { scrollHide } from "@toolbox/shared/ui/scrollbar";
    import { reorder, type Slot } from "../../design/ui/reorder";
    import { deleteWithMerge, pageOut, PAGE_SHIFT, popSlide, reflow } from "../../design/ui/motion";
    import { TRANSIT_META } from "../../lib/transit";
    import { applySelection, buildDay, slotted, detailOf, homesOn, hotelsOf, lateAfterDelay, pinsOf, statsOf, stopsOf, type Pin } from "../../design/timeline";

    let { onTheme }: { onTheme: (e?: MouseEvent) => void } = $props();

    // 畫面狀態（沒有功能的模板：只在這台裝置的記憶體裡）
    // 一開始接著用共用的狀態（從手機版換過來時，打開的資訊、哪一天都留著），之後改了也寫回去
    let tab = $state(["trip", "money", "more"].includes(shared.tab) ? shared.tab : "trip");
    let view = $state<"day" | "overview">(shared.view);
    let day = $state(shared.day);
    let item = $state(shared.item);
    let filter = $state<PoolFilter>({ cat: [...shared.filter.cat], pri: [...shared.filter.pri] });
    let poolQuery = $state(shared.poolQuery);
    let ovMode = $state<"list" | "map">("list");
    let mapDay = $state(-1);
    let travelSel = $state<{ di: number; id: string } | null>(null);
    // 打開詳情的景點池地點；和 item、travelSel 不會同時打開
    let poolSel = $state(shared.item ? "" : shared.pool);
    let late = $state<Record<string, boolean>>(shared.late);
    $effect(() => {
        Object.assign(shared, { tab, view, day, item, pool: poolSel, filter, poolQuery, late });
    });
    // 可以拖動邊界調整的寬度（記在這台裝置）：景點池、右邊的地圖和行程資訊、總覽的浮窗
    // 可以拖動邊界調整的大小：記比例（記在這台裝置），視窗變大變小、瀏覽器縮放時照比例跟著變
    //   景點池 ÷ 整個下半部、地圖和行程資訊 ÷ 行程區、浮窗 ÷ 它所在的區塊

    let poolR = $state(loadRatio("pool", 0.19));
    let paneR = $state(loadRatio("pane", 0.35));
    let popR = $state(loadRatio("popover", 0.35));
    // 左邊列表旁邊的詳細內容（景點池詳情／新增／編輯），和分帳頁共用 key="beside" 寬度比例
    let besideR = $state(loadRatio("beside", 0.27));
    // 每一區的最小、最大寬度（px）；放不下時先收起右邊的地圖（點行程時資訊改成浮窗）
    const POOL_MIN = 240, POOL_MAX = 480, BESIDE_MIN = 300, BESIDE_MAX = 560, TL_MIN = 360, PANE_MIN = 320, PANE_MAX = 760, POP_MIN = 340, POP_MAX = 760, SPLIT = 12;
    let mainW = $state(0);
    let tripW = $state(0);
    let ovW = $state(0);
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
    // 換分頁時若在分帳頁編輯帳目，先呼叫 SplitPanel 的離開自動儲存
    let splitPanel = $state<SplitPanel | undefined>();

    // 換日期的動畫方向：總覽在最前面（-1），然後是 D1、D2…；往後換從右邊滑進來，往前換從左邊滑進來
    const order = $derived(view === "overview" ? -1 : day);
    let lastOrder = -2;
    // 換分頁（行程、分帳、更多）：面板的底色不動（不然會閃一下），只有裡面的內容滑進來；方向和分頁的左右順序相同；tabRun 是換過幾次
    let tabFrom = $state(0);
    let tabRun = $state(0);
    function pickTab(id: string) {
        if (id === tab) return;
        if (tab === "money" && splitPanel && !splitPanel.tryLeave()) return;
        leaveThen(() => {
            const at = (x: string) => tabs.findIndex(([t]) => t === x);
            tabFrom = at(id) > at(tab) ? PAGE_SHIFT : -PAGE_SHIFT;
            tabRun++;
            travelSel = null;
            poolSel = "";
            tab = id;
        });
    }
    let lastRun = 0;
    const pageFrom = $derived.by(() => {
        const o = order;
        const from = tabRun !== lastRun || lastOrder === -2 || o === lastOrder ? 0 : o > lastOrder ? PAGE_SHIFT : -PAGE_SHIFT;
        lastOrder = o;
        lastRun = tabRun;
        return from;
    });
    // 換分頁回到行程時，日期內容和景點池往同一個方向滑
    const dayFrom = $derived(pageFrom || tabFrom);
    const pageKey = $derived(view === "overview" ? "overview" : "day" + day);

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

    $effect(() => {
        if (days.length > 0 && day >= days.length) day = 0;
    });
    const safeDay = $derived(days.length ? Math.min(day, days.length - 1) : 0);

    $effect(() => {
        setActiveItemPresence(item || undefined);
    });

    const dayState = $derived({ late, toggleLate: (key: string) => (late = { ...late, [key]: !late[key] }) });

    // 分帳頁的對話框（新增和編輯帳目、分帳設定）由 SplitPanel 打開
    let moneyPanel = $state(false);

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
    // 拖移後的順序（電腦和手機共用，order.svelte.ts 讀取 TripStore）
    // 拖起行程表裡的行程時（dragging.lift），那一天先畫成拿掉它的樣子
    const shown = $derived(days.map((d, di) => (dragging.lift && dragging.lift.day === di ? withoutItem(di, dragging.lift.id) : d)));
    const cur = $derived(shown[safeDay] ?? shown[0]);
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
    async function savePayment(id: string, text: string) {
        if (!(await setMemberPayment(id, text))) showNotice("收款方式未儲存\n無法加密，請改用 https 開啟");
    }
    function handleUndo() {
        if (ro || edit.form || stayForm) return;
        edit.close();
        travelSel = null;
        undo();
    }
    function handleRedo() {
        if (ro || edit.form || stayForm) return;
        edit.close();
        travelSel = null;
        redo();
    }

    // 單日檢視：點行程或交通打開詳情，再點一次回到整張地圖；editing 開啟時在右側欄／浮窗原地切換成編輯表單
    const edit = createEditFlow({
        get day() {
            return day;
        },
        set day(v) {
            day = v;
        },
        get item() {
            return item;
        },
        set item(v) {
            item = v;
        },
        get travel() {
            return travelSel;
        },
        set travel(v) {
            travelSel = v;
        },
        selectWhileEditing: true,
        beforeOpen: () => {
            if (view === "overview" && ovMode === "map") ovMode = "list";
            poolSel = "";
        },
        remove: (di, id) => {
            delItem(di, shown[di].n)(id);
        },
        onNotice: showNotice,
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
    const standaloneForm = $derived(edit.form && editing?.kind !== "item" && !poolSel ? edit.form : null);
    const besidePool = $derived(standaloneForm && (editing?.kind === "pool-create" || editing?.kind === "pool-edit") ? standaloneForm : null);
    const rightStandalone = $derived(standaloneForm && !besidePool ? standaloneForm : null);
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
    const poolInfo = $derived(poolSel ? poolDetail(poolSel) : null);
    const poolMap = $derived(poolInfo ? buildPlaceMapData(poolInfo.place, poolSel, poolInfo.sel.name) : undefined);
    const besideOpen = $derived(!!(besidePool || poolInfo));
    const poolActive = $derived(poolSel || (editing?.kind === "pool-edit" ? editing.id : ""));
    const poolMax = $derived(Math.min(POOL_MAX, mainW - SPLIT - TL_MIN - (besideOpen ? BESIDE_MIN : 0)));
    const poolW = $derived(clamp(poolR * mainW, POOL_MIN, poolMax));
    const besideMax = $derived(Math.min(BESIDE_MAX, Math.max(BESIDE_MIN, mainW - SPLIT - TL_MIN - poolW)));
    const besideW = $derived(clamp(besideR * mainW, BESIDE_MIN, besideMax));
    const paneShown = $derived(tripW >= TL_MIN + PANE_MIN);
    const paneMax = $derived(Math.min(PANE_MAX, tripW - TL_MIN));
    const paneW = $derived(clamp(paneR * tripW, PANE_MIN, paneMax));
    // 浮窗：總覽放在總覽的區塊裡；單日收起地圖時放在行程區裡
    const popBox = $derived(view === "overview" ? ovW : tripW);
    const popMax = $derived(Math.min(POP_MAX, popBox - 32));
    const popW = $derived(clamp(popR * popBox, POP_MIN, popMax));
    // 地點不在了（刪除、排進行程、被同行的人刪除）：關閉詳情，復原時不會再打開
    $effect(() => {
        if (poolSel && !poolInfo) poolSel = "";
    });
    // 點景點池的卡片：打開詳情，再點一次關閉
    function pickPool(id: string) {
        leaveThen(() => {
            if (view === "overview" && ovMode === "map") ovMode = "list";
            item = "";
            travelSel = null;
            poolSel = poolSel === id ? "" : id;
        });
    }
    // 從詳情進入編輯：在同一頁換成欄位，離開編輯後回到詳情
    function editPool() {
        const id = poolSel;
        openPoolEdit(id);
        poolSel = id;
    }
    const travelDetail = $derived.by(() => (travelSel ? detailForTravel(travelSel.di, travelSel.id) : null));

    const pickItem = (id: string) => () =>
        leaveThen(() => {
            travelSel = null;
            poolSel = "";
            item = item === id ? "" : id;
        });
    function pickTravel(di: number, id: string) {
        leaveThen(() => {
            if (view === "overview" && ovMode === "map") ovMode = "list";
            item = "";
            poolSel = "";
            if (travelSel && travelSel.di === di && travelSel.id === id) {
                travelSel = null;
                return;
            }
            day = di;
            travelSel = { di, id };
        });
    }
    const delItem = (di: number, n: string) => (id: string) => {
        if (ro) return;
        deleteWithMerge(di, id, () => {
            if (item === id) item = "";
            if (travelSel && travelSel.di === di && travelSel.id === id) travelSel = null;
            edit.closeFor(id);
            removeItem(n)(id);
        });
    };
    // 只有直接點在空白上（不是點到裡面的卡片或可點交通）才關掉詳情；編輯中不因誤點空白關閉表單
    function closeOnBlank(e: MouseEvent) {
        const blank = e.target === e.currentTarget || !!(e.target as Element).closest?.("[data-blank]");
        if (blank && (item || travelSel || poolSel) && !editing) {
            item = "";
            poolSel = "";
            travelSel = null;
        }
    }
    // 最後一天：早上的出發自動顯示成退房
    const built = $derived(cur ? buildDay(cur, pickItem, dayState, safeDay === days.length - 1) : { blocks: [], extra: {} });
    const blocks = $derived(
        applySelection(
            built.blocks,
            (b) => (travelSel && travelSel.di === safeDay ? b.ids.includes(travelSel.id) && !b.travel?.transitLeg : b.ids.includes(item)),
            travelSel ? "" : item,
            travelSel && travelSel.di === safeDay ? travelSel.id : "",
        ),
    );
    const sel = $derived(item && cur ? detailOf(cur, built.extra, item, pDetails, late) : null);

    // 總覽：一天一欄；點行程或交通在右邊浮出詳情，不跳到那一天
    const columns = $derived(
        shown.map((d, di) => {
            const b = buildDay(
                d,
                (id) => () =>
                    leaveThen(() => {
                        travelSel = null;
                        poolSel = "";
                        if (day === di && item === id) item = "";
                        else {
                            day = di;
                            item = id;
                        }
                    }),
                dayState,
                di === days.length - 1,
            );
            return {
                d,
                di,
                stats: statsOf(d, late, clockText),
                blocks: applySelection(
                    b.blocks,
                    (x) => (travelSel ? travelSel.di === di && x.ids.includes(travelSel.id) && !x.travel?.transitLeg : day === di && x.ids.includes(item)),
                    travelSel ? "" : item,
                    travelSel ? travelSel.id : "",
                ),
            };
        }),
    );

    // 地圖上的點（示意位置）
    // 地圖的路線（示意）；飯店（0）放在路線上
    const routeFull = { left: 120, top: 200, w: 300, h: 300 };
    const routeSmall = { left: 110, top: 44, w: 300, h: 130 };
    // 拖移中：地圖照放下去以後的那一天畫，拖著的行程是選中的（大的點）
    const dragDay = $derived(dragging.preview && dragging.day === safeDay ? dragging.preview : cur);
    // 打開交通時，標出這一段的目的地
    const travelDest = $derived(travelDetail && travelSel?.di === safeDay ? travelSel.id : "");
    const mapSel = $derived(dragging.preview && dragging.day === safeDay ? dragging.id : item || travelDest);
    // 拖移中：拖著的行程用主題色，其他的點變灰
    const mapHot = $derived(!!dragging.preview && dragging.day === safeDay);
    const dayMapData = $derived(rawDoc ? buildDayMapData(rawDoc, safeDay, { selectedId: mapSel, hot: mapHot, designDay: dragDay, travel: travelDetail }) : undefined);
    const ovMapData = $derived(rawDoc ? buildOverviewMapData(rawDoc, mapDay) : undefined);
    function goView(next: "overview" | "day", di = day) {
        leaveThen(() => {
            travelSel = null;
            poolSel = "";
            view = next;
            day = di;
            item = "";
        });
    }
    function selectMapStop(di: number, id: string) {
        leaveThen(() => {
            view = "day";
            day = di;
            travelSel = null;
            poolSel = "";
            item = item === id ? "" : id;
        });
    }
    const pinsFull = $derived(dragDay ? pinsOf(dragDay, [[130, 430], [200, 190], [330, 240], [400, 470]], mapSel, 36, 28, routeFull, mapHot) : []);
    const pinsSmall = $derived(dragDay ? pinsOf(dragDay, [[130, 140], [210, 46], [330, 60], [400, 150]], mapSel, 34, 26, routeSmall, mapHot) : []);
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
    const ovRoute = $derived(mapDay === -1 ? { left: 260, top: 120, w: 700, h: 480 } : { left: clusters[mapDay % 4][0] - 20, top: clusters[mapDay % 4][1] - 50, w: 140, h: 120 });

    // 頂欄的導航（換頁）：選中用實心圖示
    const tabs: [string, string, IconName, IconName][] = [
        ["trip", "行程", "cal", "cal"],
        ["money", "分帳", "card", "cardFill"],
        ["more", "更多", "more", "moreFill"],
    ];
    const allCards = $derived(shownPlaces());
    const cards = $derived(filterPoolRows(allCards, filter, poolQuery, pDetails));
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
    // 可以放進去的列表：景點池、這一天的行程表、總覽的每一天；景點池的卡片還可以放進打開的行程資訊的子行程、備案（data-part）
    const lists = ".placelist, .col[data-day], .column[data-day]";
    const partOf = (list: HTMLElement) => list.dataset.part as PartKind | undefined;
    // 子行程和備案中間的空隙算比較近的那一個，放的位置才不會在經過空隙時消失又出現
    function partAt(at: Element, y: number): HTMLElement | null {
        const parts = [...(at.closest(".detail")?.querySelectorAll<HTMLElement>("[data-part]") ?? [])];
        const away = (n: HTMLElement) => Math.max(n.getBoundingClientRect().top - y, y - n.getBoundingClientRect().bottom);
        const near = parts.sort((a, b) => away(a) - away(b))[0];
        // 區塊之間是 16px，所以往外多算一半
        return near && away(near) <= 8 ? near : null;
    }
    const cardMove = (src: number | "pool") => ({
        target: (x: number, y: number) => {
            const at = document.elementFromPoint(x, y);
            if (!at) return null;
            return (
                (src === "pool" ? partAt(at, y) : null) ??
                at.closest<HTMLElement>(lists) ??
                // 景點池的列表只有卡片那麼高：下面的空白（沒有卡片時是整個景點池）也算
                at.closest(".poolscroll")?.querySelector<HTMLElement>(".placelist") ??
                null
            );
        },
        // 虛線框裡寫放下去會怎樣（「+」下面寫當天是否已有相同地點、哪個固定行程會晚到）；也讓地圖顯示拖著的行程在哪裡
        preview: (id: string, to: number, list: HTMLElement) => {
            const part = partOf(list);
            return part ? previewPart(safeDay, item, part, id) : previewDrop(src, id, list.dataset.day === undefined ? "pool" : Number(list.dataset.day), to);
        },
        // 放開：回傳新的卡片的 id（浮起來的卡片要滑進那一張）
        // 移完以後行程不見了（不應該發生）：復原，回到原本的位置（keepItem）
        drop: (id: string, to: number, list: HTMLElement) => {
            const part = partOf(list);
            if (part) {
                // 行程資訊留著；行程已經不在時（別人刪掉了）回到景點池
                const at = movePoolToPart(safeDay, item, part, id);
                return at === undefined ? undefined : `part-${part}-${at}`;
            }
            if (list.dataset.day === undefined) {
                const fullTo = mapFilteredPoolIndex(allCards, cards, id, to);
                if (src === "pool") {
                    movePlace(id, fullTo);
                    return id;
                }
                return keepItem(() => toPool(src, id, fullTo), id, true);
            }
            const dst = Number(list.dataset.day);
            // 放進行程表：打開的詳情收起（拖的是別的行程；拖它自己的話，end 會再打開）
            if (item !== id) item = "";
            travelSel = null;
            poolSel = "";
            if (src === "pool") {
                // 從景點池移到行程（單一交易同時移除卡片並加入行程，支援一步復原）
                return movePoolToDay(dst, id, to);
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
            edit.leave();
            if (travelSel && travelSel.di === src && travelSel.id === id) travelSel = null;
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
    const total = $derived(days.reduce((n, d) => n + d.items.length, 0));

</script>

<div class="app" class:covered={!!activeModal || !!delayInfo || moneyPanel || deleteRequest.title !== null}>
    <!-- 頂欄（電腦）：ui/TopBar -->
    <TopBar
        title={trip.title}
        members={barMembers}
        syncStatus={curSync}
        readonly={ro}
        canUndo={canUndo() && !edit.form && !stayForm}
        canRedo={canRedo() && !edit.form && !stayForm}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onBack={() => goHome()}
        onShare={() => leaveThen(() => (activeModal = "share"))}
        channel={appVersion.channel}
        versionTag={appVersion.tag}
        tabs={tabs.map(([id, label, off, on]) => ({ label, icon: ic[off], iconOn: ic[on], on: tab === id, pick: () => pickTab(id) }))}
        {onTheme}
    />

    {#if tab === "trip"}
        <div class="main" out:pageOut={() => ({ dir: Math.sign(tabFrom) })} class:swap={tabFrom !== 0} style:--page-from="{tabFrom}px" bind:clientWidth={mainW}>
            <aside class="pool" class:has-beside={besideOpen} aria-label="景點池" style:width="{besideOpen ? poolW + besideW : poolW}px" style:--pool-w="{poolW}px">
                <!-- 捲動的是裡面這一層：卡片捲到最底部，捲軸的軌道上下各縮 12px（tokens.css 的 .inset-scroll） -->
                <div class="poolscroll sidecol inset-scroll" use:scrollHide>
                    <div class="poolhead sidehead">
                        <h2>景點池 <span class="count">{cards.length}</span></h2>
                        {#if !ro}<Button size="sm" label="＋ 新增地點" onclick={openPoolCreate} />{/if}
                    </div>
                    <TextField bind:value={poolQuery} type="search" label="搜尋景點池" placeholder="搜尋名稱、地址、筆記" />
                    <div class="poolfilters">
                        <FilterGroup bind:selected={filter.cat} options={poolFilterOptions.cat} size="sm" label="分類" />
                        <FilterGroup bind:selected={filter.pri} options={poolFilterOptions.pri} size="sm" label="優先度" />
                    </div>
                    <!-- 拖移改變順序（滑鼠按住拖）；放的位置是列表裡的一項（poolSlot，資料驅動），其他卡片用 animate:reflow 滑開 -->
                    <div class="placelist sidelist" use:reorder={{ disabled: ro || editBlocked, onMove: (id, to) => movePlace(id, mapFilteredPoolIndex(allCards, cards, id, to)), transfer: cardMove("pool"), slot: (s) => (poolSlot = s) }}>
                        {#each poolView as p (p.key)}
                            <div class="pi" class:dim={!!poolActive && !!p.row && p.row.id !== poolActive} animate:reflow>
                                {#if p.slot}
                                    <div class="slotwrap" style:height="{p.slot.height}px"><TripCard key="pool-slot" placeholder slotMode={p.slot.mode} slotLabel={p.slot.label} /></div>
                                {:else if p.row}
                                    <TripCard
                                        key={p.row.id}
                                        what="景點"
                                        actions={!ro}
                                        showActions={!poolActive || poolActive === p.row.id}
                                        dragId={ro ? undefined : p.row.id}
                                        shell
                                        row={{ ...p.row, onPick: () => pickPool(p.row!.id) }}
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
                </div>
                {#if besideOpen}
                    <div class="beside-split">
                        <Splitter bind:ratio={poolR} total={mainW} min={POOL_MIN} max={poolMax} initial={0.19} dir={1} key="pool" label="調整景點池的寬度" inset={0} />
                    </div>
                    <div class="beside pool-beside" data-beside="pool" role="region" aria-label={besidePool ? standaloneTitle : "地點資訊"}>
                        {#if besidePool}
                            <div class="beside-head">
                                <h2>{standaloneTitle}</h2>
                                <DetailTools form={besidePool} onsave={() => void edit.saveForm()} oncancel={cancelEdit} />
                            </div>
                            <div class="beside-body inset-scroll" use:scrollHide>
                                {#key editKey}
                                    <ItemDetail
                                        form={besidePool}
                                        days={stayDays}
                                        onsave={() => void edit.saveForm()}
                                        ondelete={editing?.kind === "pool-edit" ? deleteFromEdit : undefined}
                                        onPlaceSearch={ro ? undefined : searchPlaces}
                                        onPlaceResolve={ro ? undefined : resolvePlace}
                                    />
                                {/key}
                            </div>
                        {:else if poolInfo}
                            {#if poolMap}<MapView height="220px" compact dataset={poolMap} />{/if}
                            <div class="detailscroll inset-scroll" class:editorscroll={!poolMap} use:scrollHide>
                                {#key poolSel}
                                    <ItemDetail
                                        sel={poolInfo.sel}
                                        form={edit.form}
                                        days={stayDays}
                                        onedit={ro ? undefined : editPool}
                                        onsave={() => void edit.saveForm()}
                                        oncancel={cancelEdit}
                                        onclose={() => leaveThen(() => (poolSel = ""))}
                                        ondelete={deleteFromEdit}
                                        onPlaceSearch={ro ? undefined : searchPlaces}
                                        onPlaceResolve={ro ? undefined : resolvePlace}
                                    />
                                {/key}
                            </div>
                        {/if}
                    </div>
                {/if}
            </aside>
            {#if besideOpen}
                <Splitter bind:ratio={besideR} total={mainW} min={BESIDE_MIN} max={besideMax} initial={0.27} dir={1} key="beside" label="調整詳細內容的寬度" />
            {:else}
                <Splitter bind:ratio={poolR} total={mainW} min={POOL_MIN} max={poolMax} initial={0.19} key="pool" label="調整景點池的寬度" />
            {/if}

            <section class="trip" aria-label="行程" bind:clientWidth={tripW}>
                <!-- 日期列（電腦）：ui/DateStrip -->
                <DateStrip {days} overviewOn={view === "overview"} dayOn={safeDay} onOverview={() => goView("overview")} onDay={(i) => goView("day", i)} />

                {#key pageKey}
                <!-- 換日期：新的一頁從旁邊進來（.page-in），舊的一頁同時往反方向離開（pageOut） -->
                <div class="pagebox page-in" style:--page-from="{dayFrom}px" out:pageOut={() => ({ dir: Math.sign(pageFrom) })}>
                {#if view === "day" && cur}
                    <div class="daygrid" style:grid-template-columns={paneShown ? `minmax(0, 1fr) 0px ${paneW}px` : "minmax(0, 1fr)"}>
                        <div class="timeline" aria-label="行程表">
                            <DayHeading n={cur.n} label={cur.label} items={statsOf(cur, late, clockText)} onclick={closeOnBlank}>
                                {#if !ro}
                                    <AddMenuButton
                                        onAddItem={() => openCreate(safeDay)}
                                        onAddTransit={() => openTransitCreate(safeDay)}
                                        onAddStay={() => openStayCreate(safeDay)}
                                    />
                                {/if}
                            </DayHeading>
                            <!-- 打開行程資訊時，點行程表的空白處（卡片之間、兩旁、標題列）就關掉；點到卡片或交通不會關 -->
                            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                            <div class="scroll maincol inset-scroll" use:scrollHide onclick={closeOnBlank}>
                                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                <div class="col" data-day={safeDay} onclick={closeOnBlank} use:reorder={{ disabled: ro || editBlocked, onMove: (id, to) => ((item = item === id ? id : ""), keepItem(() => moveItem(safeDay)(id, to), id)), transfer: cardMove(safeDay), slot: setTl(safeDay) }}>
                                    <!-- 放的位置是列表裡的一項（slotted），其他卡片用 animate:reflow 滑開 -->
                                    {#each slotted(blocks, tlSlot && tlSlot.di === safeDay ? tlSlot.s : null) as v (v.key)}
                                        <div animate:reflow>
                                            <TimelineBlock
                                                block={v.block}
                                                slot={v.slot}
                                                pending={v.pending}
                                                hidden={v.hidden}
                                                readonly={ro}
                                                onTravel={(id) => pickTravel(safeDay, id)}
                                                onTravelHint={ro ? undefined : travelHint}
                                                oncopy={ro ? undefined : (id) => duplicateItem(safeDay, id)}
                                                ondelay={ro ? undefined : (id) => (delayAt = { di: safeDay, id })}
                                                onedit={ro ? undefined : (id) => openEdit(safeDay, id, false)}
                                                ondelete={ro ? undefined : delItem(safeDay, cur.n)}
                                            />
                                        </div>
                                    {/each}
                                </div>
                            </div>
                        </div>
                        {#if paneShown}
                            <div class="gridsplit"><Splitter bind:ratio={paneR} total={tripW} min={PANE_MIN} max={paneMax} initial={0.35} dir={-1} key="pane" label="調整地圖和行程資訊的寬度" inset={0} /></div>
                            <div class="pane" aria-label="地圖和行程資訊">
                                {#if travelDraft}
                                    <div class="detailscroll editorscroll inset-scroll" use:scrollHide>
                                        {#key editKey}
                                            <TravelEditor draft={travelDraft} onsave={saveTravelEdit} oncancel={cancelEdit} onAutoCalc={autoCalcTravelEdit} />
                                        {/key}
                                    </div>
                                {:else if stayForm}
                                    <div class="formbar">
                                        <h2>新增飯店</h2>
                                        <DetailTools form={stayForm} saveLabel="加入" onsave={() => void edit.saveForm()} oncancel={cancelEdit} />
                                    </div>
                                    <div class="detailscroll inset-scroll" use:scrollHide>
                                        {#key editKey}
                                            <StayEditor
                                                form={stayForm}
                                                days={stayDays}
                                                onsave={() => void edit.saveForm()}
                                                onPlaceSearch={ro ? undefined : searchPlaces}
                                                onPlaceResolve={ro ? undefined : resolvePlace}
                                            />
                                        {/key}
                                    </div>
                                {:else if rightStandalone}
                                    <div class="formbar">
                                        <h2>{standaloneTitle}</h2>
                                        <DetailTools form={rightStandalone} onsave={() => void edit.saveForm()} oncancel={cancelEdit} />
                                    </div>
                                    <div class="detailscroll inset-scroll" use:scrollHide>
                                        {#key editKey}
                                            <ItemDetail
                                                form={rightStandalone}
                                                days={stayDays}
                                                onsave={() => void edit.saveForm()}
                                                onPlaceSearch={ro ? undefined : searchPlaces}
                                                onPlaceResolve={ro ? undefined : resolvePlace}
                                            />
                                        {/key}
                                    </div>
                                {:else if editDraft && !edit.form}
                                    <div class="detailscroll editorscroll inset-scroll" use:scrollHide>
                                        {#key editKey}
                                            <ItemEditor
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
                                    </div>
                                {:else if travelDetail}
                                    <MapView height="220px" compact dataset={dayMapData} pins={pinsSmall} route={routeSmall} onSelect={selectMapStop} />
                                    <div class="detailscroll inset-scroll" use:scrollHide>
                                        <TravelDetail
                                            detail={travelDetail}
                                            onclose={() => (travelSel = null)}
                                            onedit={ro ? undefined : () => travelSel && openTravelEdit(travelSel.di, travelSel.id, true)}
                                        />
                                    </div>
                                {:else if sel}
                                    <MapView height="220px" compact dataset={dayMapData} pins={pinsSmall} route={routeSmall} onSelect={selectMapStop} />
                                    <div class="detailscroll inset-scroll" use:scrollHide>
                                        {#key item}
                                            <ItemDetail
                                                {sel}
                                                form={edit.form}
                                                droppable={!ro && !edit.form}
                                                days={stayDays}
                                                onedit={ro ? undefined : () => openEdit(safeDay, item, true)}
                                                onsave={() => void edit.saveForm()}
                                                oncancel={cancelEdit}
                                                onclose={() => leaveThen(() => (item = ""))}
                                                ontoPool={edit.form?.isTransit || edit.form?.isHotel || edit.form?.isStayItem ? undefined : moveBackToPool}
                                                ondelete={edit.form?.isHotel ? undefined : deleteFromEdit}
                                                onPlaceSearch={ro ? undefined : searchPlaces}
                                                onPlaceResolve={ro ? undefined : resolvePlace}
                                            />
                                        {/key}
                                    </div>
                                {:else}
                                    <MapView dataset={dayMapData} pins={pinsFull} route={routeFull} onSelect={selectMapStop} />
                                {/if}
                            </div>
                        {:else if sel || travelDetail || editDraft || stayForm || travelDraft || rightStandalone}
                            <!-- 畫面太窄，地圖收起來了：詳細資訊與編輯改為右側浮窗（和總覽一樣） -->
                            {@render popover()}
                        {/if}
                    </div>
                {:else}
                    <div class="overview" aria-label="總覽">
                        <!-- 和單日一樣：打開行程資訊時，點空白處（標題列、欄和欄之間、卡片之間）就關掉；點其他行程就換成那個行程 -->
                        <DayHeading label="總覽" items={[{ icon: ic.cal, text: trip.range, label: "日期" }, { icon: ic.list, text: String(total), label: "行程數" }]} onclick={closeOnBlank}>
                            <!-- 總覽也可以加入行程 -->
                            <div class="ovtools">
                                {#if !ro}
                                    <AddMenuButton
                                        onAddItem={() => openCreate(safeDay)}
                                        onAddTransit={() => openTransitCreate(safeDay)}
                                        onAddStay={() => openStayCreate(safeDay)}
                                    />
                                {/if}
                                <Segmented width="160px" options={[{ label: "行程", on: ovMode === "list", pick: () => (ovMode = "list") }, { label: "地圖", on: ovMode === "map", pick: () => leaveThen(() => (ovMode = "map")) }]} />
                            </div>
                        </DayHeading>
                        {#if ovMode === "list"}
                            <div class="ovbody" bind:clientWidth={ovW}>
                                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                <div class="scroll maincol inset-scroll" use:scrollHide onclick={closeOnBlank}>
                                    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                    <div class="columns" style:grid-template-columns="repeat({days.length}, minmax(260px, 1fr))" onclick={closeOnBlank}>
                                        {#each columns as col (col.d.n)}
                                            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                            <section class="column" data-day={col.di} onclick={closeOnBlank} use:reorder={{ disabled: ro || editBlocked, onMove: (id, to) => ((item = item === id ? id : ""), keepItem(() => moveItem(col.di)(id, to), id)), transfer: cardMove(col.di), slot: setTl(col.di) }}>
                                                <button class="colhead" title="打開這一天" onclick={() => goView("day", col.di)}>
                                                    <span class="title"><span class="dx small">{col.d.n}</span><span class="label">{col.d.label}</span></span>
                                                    <MetaLine items={col.stats} size={12} gap={8} />
                                                </button>
                                                {#each slotted(col.blocks, tlSlot && tlSlot.di === col.di ? tlSlot.s : null) as v (v.key)}
                                                    <div animate:reflow>
                                                        <TimelineBlock
                                                            block={v.block}
                                                            slot={v.slot}
                                                            pending={v.pending}
                                                            hidden={v.hidden}
                                                            readonly={ro}
                                                            onTravel={(id) => pickTravel(col.di, id)}
                                                            onTravelHint={ro ? undefined : travelHint}
                                                            oncopy={ro ? undefined : (id) => duplicateItem(col.di, id)}
                                                            onedit={ro ? undefined : (id) => openEdit(col.di, id, false)}
                                                            ondelete={ro ? undefined : delItem(col.di, col.d.n)}
                                                        />
                                                    </div>
                                                {/each}
                                            </section>
                                        {/each}
                                    </div>
                                </div>
                                {#if sel || travelDetail || editDraft || stayForm || travelDraft || rightStandalone}{@render popover()}{/if}
                            </div>
                        {:else}
                            <div class="ovmap">
                                <!-- 下方已經有天數的選項，左上角不再顯示日期 -->
                                <MapView dataset={ovMapData} pins={ovPins} route={ovRoute} nav={mapDay !== -1} onSelect={selectMapStop} />
                                <!-- 地圖顯示哪幾天：和「行程／地圖」一樣用分段控制（滑塊會滑過去），顏色用選項的顏色 -->
                                <div class="mapchips" aria-label="地圖顯示">
                                    <Segmented tone="chip" width="{56 * (days.length + 1)}px" options={[{ label: "全部", on: mapDay === -1, pick: () => (mapDay = -1) }, ...days.map((d, di) => ({ label: d.n, on: mapDay === di, pick: () => (mapDay = di) }))]} />
                                </div>
                            </div>
                        {/if}
                    </div>
                {/if}
                </div>
                {/key}
            </section>
        </div>
    {:else if tab === "more"}
        <div class="placeholder morepanel inset-scroll" use:scrollHide out:pageOut={() => ({ dir: Math.sign(tabFrom) })} class:swap={tabFrom !== 0} style:--page-from="{tabFrom}px">
            <div class="morebox">
                <h2>設定與管理</h2>
                <div class="morecards">
                    <button type="button" class="morecard" onclick={() => (activeModal = "stays")}>
                        <span class="mcmain">
                            <strong>住宿管理</strong>
                            <span>查看所有飯店、檢查缺漏或重疊日期，並新增或修改住宿</span>
                        </span>
                        <span class="mchint">{rawDoc?.stays.length ?? 0} 間</span>
                    </button>
                    <button type="button" class="morecard" onclick={() => (activeModal = "share")}>
                        <span class="mcmain">
                            <strong>雲端同步與共用</strong>
                            <span>管理共用連結、同行者狀態與目前身分（{whoName()}）</span>
                        </span>
                        <span class="mchint">{curShared ? (curSync === "connected" ? "已同步" : curSync === "offline" ? "離線" : "同步中") : "本機"}</span>
                    </button>
                    {#if !ro}
                        <button type="button" class="morecard" onclick={() => (activeModal = "history")}>
                            <span class="mcmain">
                                <strong>變更紀錄與快照還原</strong>
                                <span>查看操作紀錄，或在已共用行程預覽差異與還原快照</span>
                            </span>
                            <span class="mchint">{changeLog().length} 筆</span>
                        </button>
                    {/if}
                    <button type="button" class="morecard" onclick={() => (activeModal = "data")}>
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
                    <button type="button" class="morecard" onclick={onTheme}>
                        <span class="mcmain">
                            <strong>切換深淺主題</strong>
                            <span>立即切換淺色與深色顯示外觀</span>
                        </span>
                        <span class="mchint">外觀</span>
                    </button>
                    {#if devUnlocked}
                        <button type="button" class="morecard" onclick={() => (activeModal = "dev")}>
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
    {:else if tab === "money" && rawDoc}
        <div class="moneypanel" out:pageOut={() => ({ dir: Math.sign(tabFrom) })} class:swap={tabFrom !== 0} style:--page-from="{tabFrom}px">
            <SplitPanel
                bind:this={splitPanel}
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
        </div>
    {:else}
        <div class="placeholder"><p>{tabs.find(([id]) => id === tab)?.[1]}（之後的部分再設計內容）</p></div>
    {/if}
</div>

{#if delayAt && delayInfo}
    {#key delayAt}
        <DelayDialog {...delayInfo} onsave={saveDelay} onclose={() => (delayAt = null)} />
    {/key}
{/if}

{#if activeModal && !(activeModal === "history" && ro)}
    <ModalDialog
        title={activeModal === "stays" ? "住宿管理" : activeModal === "history" ? "變更歷史與快照" : activeModal === "data" ? "匯入與匯出" : activeModal === "dev" ? "開發者選項" : "共用與同步"}
        width={activeModal === "history" ? "540px" : activeModal === "data" ? "560px" : activeModal === "stays" ? "520px" : "480px"}
        onclose={() => (activeModal = null)}
    >
        {#if activeModal === "stays" && rawDoc}
            <StaySheet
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
                shared={curShared}
                readonly={ro}
                mcpUrl={shareLinks().mcp}
                onLoadGrants={loadGrants}
                onRevokeGrant={revokeGrant}
                onOpenShare={() => (activeModal = "share")}
            />
        {:else if activeModal === "data" && rawDoc}
            <DataSheet
                doc={rawDoc}
                tripId={curEntry?.key ? curEntry.key.split(".")[0] : curEntry?.localId}
                calendarUrl={shareLinks().calendar}
                onLoadViewKey={loadViewKey}
                readonly={ro}
                onImport={async (next) => {
                    const ok = await importTripYaml(next);
                    if (ok) {
                        edit.close();
                        travelSel = null;
                    }
                    return ok;
                }}
            />
        {:else if activeModal === "history" && !ro}
            <HistorySheet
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
                        travelSel = null;
                    }
                    return ok;
                }}
                onOpenShare={() => (activeModal = "share")}
            />
        {/if}
    </ModalDialog>
{/if}

<!-- 放在其他對話框後面，才會疊在最上面 -->
{#if deleteRequest.title !== null}
    <DeleteDialog title={deleteRequest.title} onanswer={answerDelete} />
{/if}

<!-- 行程資訊與編輯的浮窗（總覽，或單日畫面太窄、地圖收起來時） -->
{#snippet popover()}
    <div class="popover" role="dialog" aria-label={standaloneTitle || (poolInfo ? "地點資訊" : travelDraft ? "編輯交通" : editing?.kind === "part" ? (editing.part === "sub" ? "子行程" : "備案") : stayForm ? "新增飯店" : editing?.kind === "transit-create" ? "新增交通班次" : editDraft ? "編輯行程" : travelDetail ? "交通詳細資訊" : "行程資訊")} style:width="{popW}px" transition:popSlide>
        <div class="popsplit"><Splitter bind:ratio={popR} total={popBox} min={POP_MIN} max={popMax} initial={0.35} dir={-1} key="popover" label="調整行程資訊的寬度" /></div>
        {#if travelDraft}
            <div class="detailscroll editorscroll inset-scroll" use:scrollHide>
                {#key editKey}
                    <TravelEditor draft={travelDraft} onsave={saveTravelEdit} oncancel={cancelEdit} onAutoCalc={autoCalcTravelEdit} />
                {/key}
            </div>
        {:else if stayForm}
            <div class="formbar">
                <h2>新增飯店</h2>
                <DetailTools form={stayForm} saveLabel="加入" onsave={() => void edit.saveForm()} oncancel={cancelEdit} />
            </div>
            <div class="detailscroll inset-scroll" use:scrollHide>
                {#key editKey}
                    <StayEditor
                        form={stayForm}
                        days={stayDays}
                        onsave={() => void edit.saveForm()}
                        onPlaceSearch={ro ? undefined : searchPlaces}
                        onPlaceResolve={ro ? undefined : resolvePlace}
                    />
                {/key}
            </div>
        {:else if rightStandalone}
            <div class="formbar">
                <h2>{standaloneTitle}</h2>
                <DetailTools form={rightStandalone} onsave={() => void edit.saveForm()} oncancel={cancelEdit} />
            </div>
            <div class="detailscroll inset-scroll" use:scrollHide>
                {#key editKey}
                    <ItemDetail
                        form={rightStandalone}
                        days={stayDays}
                        onsave={() => void edit.saveForm()}
                        onPlaceSearch={ro ? undefined : searchPlaces}
                        onPlaceResolve={ro ? undefined : resolvePlace}
                    />
                {/key}
            </div>
        {:else if editDraft && !edit.form}
            <div class="detailscroll editorscroll inset-scroll" use:scrollHide>
                {#key editKey}
                    <ItemEditor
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
            </div>
        {:else if travelDetail}
            <MapView height="200px" compact dataset={dayMapData} pins={pinsSmall} route={routeSmall} onSelect={selectMapStop} />
            <div class="detailscroll inset-scroll" use:scrollHide>
                <TravelDetail
                    detail={travelDetail}
                    onclose={() => (travelSel = null)}
                    onedit={ro ? undefined : () => travelSel && openTravelEdit(travelSel.di, travelSel.id, true)}
                />
            </div>
        {:else if sel}
            <MapView height="200px" compact dataset={dayMapData} pins={pinsSmall} route={routeSmall} onSelect={selectMapStop} />
            <div class="detailscroll inset-scroll" use:scrollHide>
                {#key item}
                    <ItemDetail
                        {sel}
                        form={edit.form}
                        droppable={!ro && !edit.form}
                        days={stayDays}
                        onedit={ro ? undefined : () => openEdit(safeDay, item, true)}
                        onsave={() => void edit.saveForm()}
                        oncancel={cancelEdit}
                        onclose={() => leaveThen(() => (item = ""))}
                        ontoPool={edit.form?.isTransit || edit.form?.isHotel || edit.form?.isStayItem ? undefined : moveBackToPool}
                        ondelete={edit.form?.isHotel ? undefined : deleteFromEdit}
                        onPlaceSearch={ro ? undefined : searchPlaces}
                        onPlaceResolve={ro ? undefined : resolvePlace}
                    />
                {/key}
            </div>
        {/if}
    </div>
{/snippet}

{#if notice}
    <div class="noticebar" role="status" aria-live="polite">
        {#if noticeRemind}<span class="noticeicon"><Icon d={ic.warn} size={16} /></span>{/if}
        <span class="noticetext">{notice}</span>
        <IconButton icon={ic.close} label="關閉通知" size="sm" onclick={() => (notice = "")} />
    </div>
{/if}

<style>
    .app {
        position: relative;
        height: 100dvh;
        box-sizing: border-box;
        padding: calc(var(--space-3) + env(safe-area-inset-top)) var(--space-3) var(--space-3);
        /* 頂欄一列，頁面一列。換分頁時新舊兩頁疊在同一格，舊頁的大小才不會被新頁擠小 */
        display: grid;
        grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
        gap: var(--space-3);
        overflow: hidden;
        background: var(--bg);
        color: var(--ink);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }

    /* 景點池和行程之間不用 gap，改放拖動邊界的 Splitter（寬 12px，剛好是原本的間距） */
    .main {
        display: flex;
    }
    .main,
    .placeholder,
    .moneypanel {
        grid-area: 2 / 1;
        min-width: 0;
        min-height: 0;
    }

    /* 對話框蓋住頁面時，後面的黃色按鈕變成灰色，只有對話框裡的按鈕是黃色 */
    .app.covered :global(:is(.btn.primary, .btn.floating, .ib.primary):not([data-modal] *)) {
        background: var(--sub-hover);
        color: var(--ink);
    }

    /* 換分頁：面板裡的內容滑進來（日期內容自己有 .page-in，時間要相同） */
    .swap > .pool > .poolscroll,
    .swap > .trip > :global(.dates),
    .moneypanel.swap :global(.slide),
    .morepanel.swap > .morebox {
        animation: page-in calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out) backwards;
    }
    @media (prefers-reduced-motion: reduce) {
        .swap > .pool > .poolscroll,
        .swap > .trip > :global(.dates),
        .moneypanel.swap :global(.slide),
        .morepanel.swap > .morebox {
            animation: none;
        }
    }

    /* 景點池 */
    .pool {
        flex: none;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        border-radius: var(--radius-m);
        background: var(--panel);
        overflow: hidden;
    }
    .pool.has-beside {
        display: grid;
        grid-template-columns: var(--pool-w) 0px minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
    }
    .pi {
        transition: opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .pi.dim {
        opacity: 0.45;
    }
    @media (hover: hover) {
        :global(html:not([data-dragging])) .pi.dim:hover {
            opacity: 1;
        }
    }
    /* 兩組篩選的距離要明顯大於同一組換行的距離（4px），換行後才看得出是兩組 */
    .poolfilters {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
    }
    /* 放的位置：TripCard placeholder 填滿這一格（高度由拖移決定） */
    .slotwrap {
        display: grid;
    }
    .poolempty {
        margin: var(--space-3) 0;
        text-align: center;
        font-size: var(--text-xs);
        color: var(--ink2);
    }

    /* 行程區塊 */
    .trip {
        position: relative;
        flex: 1;
        min-width: 0;
        /* 日期列一列，頁面一列。換日期時新舊兩頁疊在同一格 */
        display: grid;
        grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
        border-radius: var(--radius-m);
        background: var(--panel);
        overflow: hidden;
    }

    /* 一天（或總覽）的一頁：換日期時整頁進出 */
    .pagebox {
        grid-area: 2 / 1;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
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
        margin: 0 calc(var(--space-1) * -1);
    }
    /* 浮窗左邊的邊界 */
    .popsplit {
        position: absolute;
        z-index: 2;
        top: 0;
        bottom: 0;
        left: -4px;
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
    /* 總覽每一欄上方的日期 */
    .title {
        display: flex;
        align-items: baseline;
        gap: var(--space-2);
    }
    .dx {
        font-size: var(--text-h2);
        font-weight: var(--bold);
        color: var(--accent-text);
        text-box: trim-both cap alphabetic;
    }
    .dx.small,
    .label {
        font-size: var(--text-m);
        font-weight: var(--bold);
    }
    /* 上面留 10px：最上面的卡片滑過時往上浮，才不會被捲動區塊切掉
       isolation：裡面的層級（交通列在卡片上面一層）只在行程表裡比較，不會蓋到右邊的浮窗 */
    .scroll {
        isolation: isolate;
        flex: 1;
        min-height: 0;
        --main-top: var(--space-2);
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
    .formbar {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        background: var(--panel);
    }
    .formbar h2 {
        margin: 0;
        font-size: var(--text-h3);
        line-height: var(--line-h3);
        font-weight: var(--bold);
        color: var(--ink);
        white-space: nowrap;
    }
    .detailscroll {
        flex: 1;
        min-height: 0;
        box-sizing: border-box;
        padding: var(--space-4) calc(var(--space-4) - var(--scroll-w)) var(--space-6) var(--space-4);
        border-top: 1px solid var(--sep);
    }
    .detailscroll.editorscroll {
        border-top: 0;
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
        gap: var(--space-4);
        align-items: start;
    }
    .column {
        position: relative;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .colhead {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        padding: 0 0 var(--space-1);
        border: 0;
        background: transparent;
        text-align: left;
        cursor: pointer;
        color: var(--ink);
    }
    /* 行程資訊的浮窗：從右邊（畫面外）滑進來、滑出去由 ui/motion.ts 的 popSlide 控制 */
    .popover {
        position: absolute;
        top: 0;
        right: 16px;
        bottom: 16px;
        max-width: calc(100% - 32px);
        display: flex;
        flex-direction: column;
        border-radius: var(--radius-m);
        overflow: hidden;
        background: var(--panel);
        box-shadow: var(--pop-shadow);
    }
    .ovmap {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        margin: 0 var(--space-6) var(--space-6);
        border-radius: var(--radius-m);
        overflow: hidden;
    }
    .mapchips {
        position: absolute;
        left: 50%;
        bottom: 16px;
        transform: translateX(-50%);
        max-width: calc(100% - var(--space-4) * 2);
        display: flex;
        border-radius: var(--radius-s);
        box-shadow: 0 2px 8px rgba(var(--shadow-rgb), 0.15);
    }

    .placeholder {
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: var(--radius-m);
        background: var(--panel);
    }
    .placeholder p {
        margin: 0;
        padding: var(--space-10) var(--space-16);
        border-radius: var(--radius-m);
        border: 1px dashed var(--sep);
        color: var(--ink2);
    }
    .morepanel {
        align-items: flex-start;
        justify-content: center;
        overflow-x: hidden;
        padding: var(--space-8) calc(var(--space-6) - var(--scroll-w)) var(--space-8) var(--space-6);
    }
    .morebox {
        width: 100%;
        max-width: 520px;
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: var(--space-3);
    }
    .morebox h2 {
        margin: 0;
        font-size: var(--text-h3);
        font-weight: var(--bold);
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
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .morecard:hover {
            background: color-mix(in srgb, var(--card), var(--tint-ink) var(--tint-hover));
        }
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
        font-size: var(--text-s);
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
    .appver {
        align-self: center;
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
    .ovtools {
        display: flex;
        align-items: center;
        gap: var(--space-3);
    }
    .noticebar {
        position: fixed;
        left: 50%;
        bottom: var(--space-4);
        transform: translateX(-50%);
        z-index: 40;
        box-sizing: border-box;
        width: max-content;
        max-width: min(480px, calc(100vw - var(--space-8)));
        display: flex;
        align-items: center;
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
