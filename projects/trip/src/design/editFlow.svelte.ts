// 編輯流程：打開、儲存、取消、刪除和放回景點池。電腦版和手機版共用，面板的樣子和手勢留在各自的元件。
import { ZH_TO_TRAVEL_MODE } from "./docAdapter";
import type { ItemEditorResult } from "./itemPatch";
import {
    autoCalcTravel,
    createItem,
    createPoolPlace,
    createStay,
    draftForCreate,
    draftForFlightCreate,
    draftForItem,
    draftForPart,
    draftForPoolCreate,
    draftForPoolEdit,
    draftForStayCreate,
    draftForTravel,
    isReadOnly,
    keepItem,
    rawTripDoc,
    removePlace,
    resetTravel,
    shownPlaces,
    toPool,
    updateHotel,
    updateItem,
    updatePart,
    type PartKind,
    updatePoolPlace,
    updateTravel,
} from "./order.svelte";
import type { StayEditorResult } from "./stayPatch";
import type { TravelEditorResult, TravelMode } from "./travelPatch";

export type EditTarget =
    | { kind: "create"; di: number }
    | { kind: "flight-create"; di: number }
    | { kind: "stay-create"; di: number }
    | { kind: "item"; di: number; id: string; returnDetail: boolean }
    // 從資訊直接編輯一個子行程或備案；index 是 null 時是新增
    | { kind: "part"; di: number; id: string; part: PartKind; index: number | null }
    | { kind: "travel"; di: number; id: string; returnDetail: boolean }
    | { kind: "pool-create" }
    | { kind: "pool-edit"; id: string }
    | null;

/** 元件自己的面板狀態：用 getter 和 setter 連到元件的 $state */
export interface EditPanel {
    /** 目前的日期（從 0 開始） */
    day: number;
    /** 打開資訊的行程；沒有就是空字串 */
    item: string;
    /** 打開資訊的交通 */
    travel: { di: number; id: string } | null;
    /** 直接編輯行程（不是從資訊打開）時，要不要同時選中那個行程 */
    selectWhileEditing: boolean;
    /** 打開表單之前，收起擋住表單的東西 */
    beforeOpen: () => void;
    /** 刪除行程（包含動畫） */
    remove: (di: number, id: string) => void;
}

export function createEditFlow(panel: EditPanel) {
    let target = $state.raw<EditTarget>(null);

    const draft = $derived.by(() => {
        switch (target?.kind) {
            case "create":
                return draftForCreate(target.di);
            case "flight-create":
                return draftForFlightCreate(target.di);
            case "item":
                return draftForItem(target.di, target.id);
            case "part":
                return draftForPart(target.di, target.id, target.part, target.index);
            case "pool-create":
                return draftForPoolCreate();
            case "pool-edit":
                return draftForPoolEdit(target.id);
            default:
                return null;
        }
    });
    const stayDraft = $derived(target?.kind === "stay-create" ? draftForStayCreate(target.di) : null);
    const travelDraft = $derived(target?.kind === "travel" ? draftForTravel(target.di, target.id) : null);
    // 換成編輯另一個東西時，表單要重新建立
    const key = $derived.by(() => {
        switch (target?.kind) {
            case "create":
                return "create:" + target.di;
            case "flight-create":
            case "stay-create":
                return target.kind + ":" + target.di;
            case "item":
                return "edit:" + target.di + ":" + target.id;
            case "part":
                return "part:" + target.di + ":" + target.id + ":" + target.part + ":" + (target.index ?? "new");
            case "travel":
                return "travel:" + target.di + ":" + target.id;
            case "pool-create":
                return "pool-create";
            case "pool-edit":
                return "pool-edit:" + target.id;
            default:
                return "";
        }
    });

    function openNew(kind: "create" | "flight-create" | "stay-create", di: number): void {
        if (isReadOnly()) return;
        panel.beforeOpen();
        panel.day = di;
        panel.item = "";
        panel.travel = null;
        target = { kind, di };
    }

    function openPool(next: EditTarget): void {
        if (isReadOnly()) return;
        panel.beforeOpen();
        panel.item = "";
        panel.travel = null;
        target = next;
    }

    /** 執行交通的修改並關閉表單；從資訊打開的，就回到資訊 */
    function finishTravel(change: (di: number, id: string) => void): void {
        if (target?.kind !== "travel") return;
        const { di, id, returnDetail } = target;
        target = null;
        change(di, id);
        panel.travel = returnDetail ? { di, id } : null;
    }

    return {
        get target() {
            return target;
        },
        get draft() {
            return draft;
        },
        get stayDraft() {
            return stayDraft;
        },
        get travelDraft() {
            return travelDraft;
        },
        get key() {
            return key;
        },

        close(): void {
            target = null;
        },
        /** 行程被刪除或拖走時，關閉正在編輯它（或它的交通）的表單 */
        closeFor(id: string): void {
            if ((target?.kind === "item" || target?.kind === "part" || target?.kind === "travel") && target.id === id) target = null;
        },

        openCreate: (di: number) => openNew("create", di),
        openFlightCreate: (di: number) => openNew("flight-create", di),
        openStayCreate: (di: number) => openNew("stay-create", di),
        openEdit(di: number, id: string, returnDetail: boolean): void {
            if (isReadOnly()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.travel = null;
            panel.item = returnDetail || panel.selectWhileEditing ? id : "";
            target = { kind: "item", di, id, returnDetail };
        },
        openPart(di: number, id: string, part: PartKind, index: number | null): void {
            if (isReadOnly()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.travel = null;
            panel.item = id;
            target = { kind: "part", di, id, part, index };
        },
        openTravelEdit(di: number, id: string, returnDetail = true): void {
            if (isReadOnly()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.item = "";
            panel.travel = { di, id };
            target = { kind: "travel", di, id, returnDetail };
        },
        openPoolCreate: () => openPool({ kind: "pool-create" }),
        openPoolEdit: (id: string) => openPool({ kind: "pool-edit", id }),

        saveEdit(res: ItemEditorResult): void {
            if (!target || target.kind === "travel" || target.kind === "stay-create") return;
            const cur = target;
            target = null;
            if (cur.kind === "pool-create") {
                createPoolPlace(res);
                return;
            }
            if (cur.kind === "pool-edit") {
                updatePoolPlace(cur.id, res);
                return;
            }
            if (cur.kind === "create" || cur.kind === "flight-create") {
                createItem(res);
                panel.day = res.dayIndex;
                panel.item = "";
                return;
            }
            // 子行程、備案：儲存後回到資訊（panel.item 沒有變）
            if (cur.kind === "part") {
                updatePart(cur.di, cur.id, cur.part, cur.index, res);
                return;
            }
            const { di, id, returnDetail } = cur;
            if (id === "hotel-am" || id === "hotel-pm") {
                updateHotel(di, id, res);
            } else {
                updateItem(di, id, res);
                panel.day = res.dayIndex;
            }
            panel.item = returnDetail ? id : "";
        },
        saveStayCreate(res: StayEditorResult): void {
            if (target?.kind !== "stay-create") return;
            target = null;
            createStay(res);
            // 跳到入住的那一天
            const di = rawTripDoc()?.days.findIndex((d) => d.date === res.checkInDate) ?? -1;
            if (di >= 0) panel.day = di;
        },
        saveTravelEdit: (res: TravelEditorResult) => finishTravel((di, id) => updateTravel(di, id, res)),
        autoCalcTravelEdit: (mode: Exclude<TravelMode, "飛機">) =>
            finishTravel((di, id) => autoCalcTravel(di, id, ZH_TO_TRAVEL_MODE[mode] as "transit" | "walk" | "drive")),
        resetTravelEdit: () => finishTravel(resetTravel),
        cancelEdit(): void {
            const cur = target;
            target = null;
            if (cur?.kind === "item" && !cur.returnDetail) panel.item = "";
            if (cur?.kind === "travel" && !cur.returnDetail) panel.travel = null;
        },
        deleteFromEdit(): void {
            if (target?.kind !== "item" && target?.kind !== "part" && target?.kind !== "pool-edit") return;
            const cur = target;
            target = null;
            if (cur.kind === "part") {
                updatePart(cur.di, cur.id, cur.part, cur.index, null);
                return;
            }
            if (cur.kind === "pool-edit") removePlace(cur.id);
            else panel.remove(cur.di, cur.id);
        },
        moveBackToPool(): void {
            if (target?.kind !== "item") return;
            const { di, id } = target;
            target = null;
            if (panel.item === id) panel.item = "";
            keepItem(() => toPool(di, id, shownPlaces().length), id, true);
        },
    };
}
