// 編輯流程：打開、儲存、取消、刪除和放回景點池。電腦版和手機版共用，面板的樣子和手勢留在各自的元件。
import { untrack } from "svelte";
import { tripIdOf } from "../lib/trips";
import { ZH_TO_TRAVEL_MODE } from "./docAdapter";
import { editsInPlace, ItemForm } from "./itemForm.svelte";
import type { ItemEditorResult } from "./itemPatch";
import { registerEditing } from "./leaveEdit";
import {
    activeEntry,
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
    shownDays,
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
    // form：一般行程在詳細頁原地編輯，正在編輯的內容放在這裡；飯店、班機、入住和退房用自己的表單，沒有 form
    | { kind: "item"; di: number; id: string; returnDetail: boolean; form: ItemForm | null }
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
    /** 顯示給使用者的通知（例如編輯中項目被其他裝置刪除或權限變為唯讀） */
    onNotice?: (message: string) => void;
}

const PENDING_EDIT_PREFIX = "trip:pending-edit:";

interface PendingEditStash {
    tripKey: string;
    id: string;
    before: ItemEditorResult;
    res: ItemEditorResult;
}

function pendingEditKey(): string | null {
    const entry = activeEntry();
    if (!entry) return null;
    const id = tripIdOf(entry) || entry.localId;
    return id ? PENDING_EDIT_PREFIX + id : null;
}

function clearStash(key = pendingEditKey()): void {
    if (!key) return;
    try {
        localStorage.removeItem(key);
    } catch {
        // 忽略 localStorage 無法存取的情況
    }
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

    const formOf = () => (target?.kind === "item" ? target.form : null);

    /** 把原地編輯的內容寫進資料：只寫入改過的欄位，是一個復原步驟。回傳行程現在是哪一天 */
    function persist(): number {
        const form = formOf();
        if (target?.kind !== "item" || !form) return -1;
        const { id } = target;
        // 其他裝置可能已經把它移到別天，或刪除了
        const di = shownDays().findIndex((d) => d.items.some((x) => x.id === id));
        const now = di < 0 ? null : draftForItem(di, id);
        if (!now || !form.dirty) return di;
        const base = new ItemForm(now).result();
        const res = form.changes(base);
        updateItem(di, id, res, base);
        return res.dayIndex;
    }

    /** 分頁進入背景時暫存合法草稿，避免系統回收分頁遺失尚未儲存的內容（不先寫入 Yjs） */
    function stashDraft(): void {
        const form = formOf();
        const key = pendingEditKey();
        if (target?.kind !== "item" || !form || !key) return;
        if (!form.dirty || !form.valid) {
            clearStash(key);
            return;
        }
        const payload: PendingEditStash = {
            tripKey: key.slice(PENDING_EDIT_PREFIX.length),
            id: target.id,
            before: form.beforeSnapshot(),
            res: form.result(),
        };
        try {
            localStorage.setItem(key, JSON.stringify(payload));
        } catch {
            // 忽略 localStorage 無法寫入的情況
        }
    }

    /** 重新開啟畫面時，若有前次背景暫存且行程仍存在且可編輯，套用並清除暫存 */
    function restoreStash(): void {
        const key = pendingEditKey();
        if (!key || isReadOnly()) return;
        let raw: string | null = null;
        try {
            raw = localStorage.getItem(key);
        } catch {
            return;
        }
        if (!raw) return;
        clearStash(key);
        let parsed: PendingEditStash | null = null;
        try {
            parsed = JSON.parse(raw) as PendingEditStash;
        } catch {
            return;
        }
        if (!parsed?.id || !parsed.before || !parsed.res) return;
        if (parsed.tripKey && parsed.tripKey !== key.slice(PENDING_EDIT_PREFIX.length)) return;
        const di = shownDays().findIndex((d) => d.items.some((x) => x.id === parsed!.id));
        if (di < 0) return;
        updateItem(di, parsed.id, parsed.res, parsed.before);
    }

    function finishLeave(cur: EditTarget, form: ItemForm | null): boolean {
        if (target !== cur || formOf() !== form) return true;
        if (form?.dirty && !form.valid) {
            form.attention++;
            return false;
        }
        persist();
        clearStash();
        target = null;
        return true;
    }

    function finishSaveForm(cur: Extract<EditTarget, { kind: "item" }>, form: ItemForm): void {
        if (target !== cur || formOf() !== form) return;
        if (!form.valid) return void form.attention++;
        if (!form.dirty) {
            clearStash();
            target = null;
            if (!cur.returnDetail) panel.item = "";
            return;
        }
        const di = persist();
        clearStash();
        target = null;
        if (di >= 0) panel.day = di;
        panel.item = cur.returnDetail && di >= 0 ? cur.id : "";
    }

    /** 離開編輯：有修改就先儲存；內容有錯時留在編輯並標出欄位，回傳 false */
    function leave(): boolean {
        return finishLeave(target, formOf());
    }

    /** 離開編輯（非同步）：若正在等待地點連結解析，先等解析完成再儲存 */
    function leaveAsync(): Promise<boolean> {
        const cur = target;
        const form = formOf();
        if (!form?.hasPendingLookup()) return Promise.resolve(finishLeave(cur, form));
        return form.waitPendingLookup().then(() => finishLeave(cur, form));
    }

    /** 檢查正在原地編輯的行程是否被其他裝置刪除或權限改為唯讀（由元件 $effect 呼叫） */
    function checkActive(): void {
        const cur = target;
        const form = cur?.kind === "item" ? cur.form : null;
        if (!cur || cur.kind !== "item" || !form) return;
        const ro = isReadOnly();
        const exists = shownDays().some((d) => d.items.some((x) => x.id === cur.id));
        if (ro) {
            untrack(() => {
                clearStash();
                target = null;
                panel.onNotice?.("權限已改為唯讀，未儲存剛才的修改");
            });
            return;
        }
        if (!exists) {
            untrack(() => {
                const name = form.name.trim() || "行程";
                clearStash();
                target = null;
                if (panel.item === cur.id) panel.item = "";
                panel.onNotice?.(`「${name}」已被其他裝置刪除`);
            });
        }
    }

    /** 畫面打開時登記，收起時（例如換成另一種版面）先儲存 */
    function connect(): () => void {
        restoreStash();
        const off = registerEditing({ leave, blocked: () => !!formOf()?.dirty && !formOf()?.valid, active: () => !!formOf() });
        const onVis = () => {
            if (document.visibilityState === "hidden") stashDraft();
        };
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", onVis);
        }
        return () => {
            if (formOf()?.valid) {
                persist();
                clearStash();
            }
            if (typeof document !== "undefined") {
                document.removeEventListener("visibilitychange", onVis);
            }
            off();
        };
    }

    function openNew(kind: "create" | "flight-create" | "stay-create", di: number): void {
        if (isReadOnly() || !leave()) return;
        panel.beforeOpen();
        panel.day = di;
        panel.item = "";
        panel.travel = null;
        target = { kind, di };
    }

    function openPool(next: EditTarget): void {
        if (isReadOnly() || !leave()) return;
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
        /** 正在詳細頁原地編輯的內容 */
        get form() {
            return target?.kind === "item" ? target.form : null;
        },

        leave,
        leaveAsync,
        connect,
        checkActive,
        /** 直接關閉，不儲存：行程被匯入或還原的內容取代時使用 */
        close(): void {
            clearStash();
            target = null;
        },
        /** 行程被刪除或拖走時，關閉正在編輯它（或它的交通）的表單 */
        closeFor(id: string): void {
            if ((target?.kind === "item" || target?.kind === "part" || target?.kind === "travel") && target.id === id) {
                clearStash();
                target = null;
            }
        },

        openCreate: (di: number) => openNew("create", di),
        openFlightCreate: (di: number) => openNew("flight-create", di),
        openStayCreate: (di: number) => openNew("stay-create", di),
        openEdit(di: number, id: string, returnDetail: boolean): void {
            if (isReadOnly() || !leave()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.travel = null;
            const d = draftForItem(di, id);
            const form = editsInPlace(d) ? new ItemForm(d) : null;
            // 原地編輯時一定要打開那個行程的詳細頁
            panel.item = returnDetail || panel.selectWhileEditing || form ? id : "";
            target = { kind: "item", di, id, returnDetail, form };
        },
        openPart(di: number, id: string, part: PartKind, index: number | null): void {
            if (isReadOnly() || !leave()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.travel = null;
            panel.item = id;
            target = { kind: "part", di, id, part, index };
        },
        openTravelEdit(di: number, id: string, returnDetail = true): void {
            if (isReadOnly() || !leave()) return;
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
            clearStash();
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
        /** 儲存原地編輯的內容：全部的修改是一個復原步驟；沒有修改時不儲存 */
        saveForm(): void | Promise<void> {
            const cur = target;
            const form = formOf();
            if (cur?.kind !== "item" || !form) return;
            if (!form.hasPendingLookup()) {
                finishSaveForm(cur, form);
                return;
            }
            return form.waitPendingLookup().then(() => finishSaveForm(cur, form));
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
        resetTravelEdit: () => finishTravel((di, id) => resetTravel(di, id)),
        cancelEdit(): void {
            const cur = target;
            clearStash();
            target = null;
            if (cur?.kind === "item" && !cur.returnDetail) panel.item = "";
            if (cur?.kind === "travel" && !cur.returnDetail) panel.travel = null;
        },
        deleteFromEdit(): void {
            if (target?.kind !== "item" && target?.kind !== "part" && target?.kind !== "pool-edit") return;
            const cur = target;
            clearStash();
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
            const { id } = target;
            let { di } = target;
            if (target.form) {
                if (!target.form.valid) {
                    target.form.attention++;
                    return;
                }
                di = persist();
            }
            clearStash();
            target = null;
            if (di < 0) return;
            if (panel.item === id) panel.item = "";
            keepItem(() => toPool(di, id, shownPlaces().length), id, true);
        },
    };
}
