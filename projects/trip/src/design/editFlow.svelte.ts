// 編輯流程：打開、儲存、取消、刪除和放回景點池。電腦版和手機版共用，面板的樣子和手勢留在各自的元件。
import { untrack } from "svelte";
import { tripIdOf } from "../lib/trips";
import { ZH_TO_TRAVEL_MODE } from "./docAdapter";
import { editsInPlace, isFormResultApplied, ItemForm, mergeFormResult } from "./itemForm.svelte";
import type { ItemEditorResult } from "./itemPatch";
import { registerEditing } from "./leaveEdit";
import {
    activeEntry,
    autoCalcTravel,
    createItem,
    createPoolPlace,
    createStay,
    draftForCreate,
    draftForItem,
    draftForPart,
    draftForPoolCreate,
    draftForPoolEdit,
    draftForStayCreate,
    draftForTransitCreate,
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
import { StayForm } from "./stayForm.svelte";
import { newReminders } from "./stayNotice";
import type { StayEditorResult } from "./stayPatch";
import type { TravelEditorResult, TravelMode } from "./travelPatch";

export type EditTarget =
    | { kind: "create"; di: number; form: ItemForm }
    | { kind: "transit-create"; di: number; form: ItemForm }
    | { kind: "stay-create"; di: number; form: StayForm }
    // form：所有時間軸項目（一般行程、交通班次、飯店、入住和退房）、新增行程／交通班次與景點池使用 ItemForm + ItemDetail
    | { kind: "item"; di: number; id: string; returnDetail: boolean; form: ItemForm | null }
    // 從資訊直接編輯一個子行程或備案；index 是 null 時是新增
    | { kind: "part"; di: number; id: string; part: PartKind; index: number | null }
    | { kind: "travel"; di: number; id: string; returnDetail: boolean }
    | { kind: "pool-create"; form: ItemForm }
    | { kind: "pool-edit"; id: string; form: ItemForm }
    | null;

type FormEditTarget = Extract<EditTarget, { kind: "item" | "create" | "transit-create" | "pool-create" | "pool-edit" }>;
const isFormTarget = (t: EditTarget): t is FormEditTarget =>
    t?.kind === "item" || t?.kind === "create" || t?.kind === "transit-create" || t?.kind === "pool-create" || t?.kind === "pool-edit";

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
    /** remind：提醒（黃色圖示），不是失敗的通知 */
    onNotice?: (message: string, remind?: boolean) => void;
}

const PENDING_EDIT_PREFIX = "trip:pending-edit:";

interface PendingEditStash {
    tripKey: string;
    kind?: "item" | "pool-edit";
    di?: number;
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
            case "transit-create":
                return draftForTransitCreate(target.di);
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
            case "transit-create":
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

    const formOf = () => (isFormTarget(target) ? target.form : null);
    const stayFormOf = () => (target?.kind === "stay-create" ? target.form : null);
    const anyFormOf = () => formOf() ?? stayFormOf();

    function addStay(res: StayEditorResult): void {
        const reminders = newReminders(rawTripDoc, () => createStay(res));
        if (reminders.length) panel.onNotice?.(reminders.join("\n"), true);
    }

    /** 把原地編輯的內容寫進資料：既有項目只寫入改過的欄位，是一個復原步驟。回傳行程現在是哪一天 */
    function persist(): number {
        const cur = target;
        if (!cur) return -1;
        if (cur.kind === "stay-create") {
            if (!cur.form.dirty || !cur.form.valid) return -1;
            const res = cur.form.result();
            addStay(res);
            return rawTripDoc()?.days.findIndex((d) => d.date === res.checkInDate) ?? -1;
        }
        const form = formOf();
        if (!form) return -1;
        if (cur.kind === "item") {
            const { id } = cur;
            if (id === "hotel-am" || id === "hotel-pm") {
                const now = draftForItem(cur.di, id);
                if (!now || !form.dirty) return cur.di;
                const base = new ItemForm(now).result();
                const res = form.changes(base);
                updateHotel(cur.di, id, res);
                return cur.di;
            }
            // 其他裝置可能已經把它移到別天，或刪除了；跨日交通班次在原始天數尋找
            const rawDoc = rawTripDoc();
            const rawOwnerDi = rawDoc ? rawDoc.days.findIndex((d) => d.items.some((x) => x.id === id)) : -1;
            const di = rawOwnerDi >= 0 ? rawOwnerDi : shownDays().findIndex((d) => d.items.some((x) => x.id === id));
            const now = di < 0 ? null : draftForItem(di, id);
            if (!now || !form.dirty) return di;
            const dates = rawDoc?.days.map((d) => d.date) ?? [];
            const tz = rawDoc?.trip.timezone || "Asia/Tokyo";
            const base = new ItemForm(now, dates, tz).result();
            const res = form.changes(base);
            updateItem(di, id, res, base);
            return res.dayIndex;
        }
        if (cur.kind === "create" || cur.kind === "transit-create") {
            if (!form.dirty || !form.valid) return -1;
            const res = form.result();
            createItem(res);
            return res.dayIndex;
        }
        if (cur.kind === "pool-create") {
            if (!form.dirty || !form.valid) return -1;
            createPoolPlace(form.result());
            return -1;
        }
        if (cur.kind === "pool-edit") {
            const now = draftForPoolEdit(cur.id);
            if (!now || !form.dirty || !form.valid) return -1;
            const base = new ItemForm(now).result();
            const res = form.changes(base);
            updatePoolPlace(cur.id, res);
            return -1;
        }
        return -1;
    }

    /** 分頁進入背景時暫存合法草稿，避免系統回收分頁遺失尚未儲存的內容（不先寫入 Yjs）；不暫存新增表單避免重開重複建立 */
    function stashDraft(): void {
        const cur = target;
        const form = formOf();
        const key = pendingEditKey();
        if (!cur || !form || !key) return;
        if (cur.kind !== "item" && cur.kind !== "pool-edit") {
            clearStash(key);
            return;
        }
        if (!form.dirty || !form.valid) {
            clearStash(key);
            return;
        }
        const payload: PendingEditStash = {
            tripKey: key.slice(PENDING_EDIT_PREFIX.length),
            kind: cur.kind,
            ...(cur.kind === "item" ? { di: cur.di } : {}),
            id: cur.id,
            before: form.beforeSnapshot(),
            res: form.result(),
        };
        try {
            localStorage.setItem(key, JSON.stringify(payload));
        } catch {
            // 忽略 localStorage 無法寫入的情況
        }
    }

    /** 重新開啟畫面時，若有前次背景暫存且項目仍存在且可編輯，套用並清除暫存 */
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
        if (parsed.kind === "pool-edit") {
            const curDraft = draftForPoolEdit(parsed.id);
            if (!curDraft) return;
            const curRes = new ItemForm(curDraft).result();
            if (isFormResultApplied(parsed.before, parsed.res, curRes)) return;
            updatePoolPlace(parsed.id, mergeFormResult(parsed.before, parsed.res, curRes));
            return;
        }
        if (parsed.id === "hotel-am" || parsed.id === "hotel-pm") {
            const di = parsed.di;
            if (di === undefined || di < 0) return;
            const curDraft = draftForItem(di, parsed.id);
            if (!curDraft) return;
            const curRes = new ItemForm(curDraft).result();
            if (isFormResultApplied(parsed.before, parsed.res, curRes)) return;
            updateHotel(di, parsed.id, mergeFormResult(parsed.before, parsed.res, curRes));
            return;
        }
        const di = shownDays().findIndex((d) => d.items.some((x) => x.id === parsed!.id));
        if (di < 0) return;
        const curDraft = draftForItem(di, parsed.id);
        if (!curDraft) return;
        const curRes = new ItemForm(curDraft).result();
        if (isFormResultApplied(parsed.before, parsed.res, curRes)) return;
        updateItem(di, parsed.id, parsed.res, parsed.before);
    }

    /** 重新整理或關閉分頁前：先寫入 localStorage 暫存，再寫入 Yjs（不清暫存，若 IndexedDB 寫入遭中斷可由 restoreStash 冪等復原） */
    function flushOnUnload(): void {
        const cur = target;
        const form = anyFormOf();
        if (!cur || !form || !form.dirty || !form.valid) return;
        stashDraft();
        persist();
        target = null;
    }

    function finishLeave(cur: EditTarget, form: ItemForm | StayForm | null): boolean {
        if (target !== cur || anyFormOf() !== form) return true;
        if (form?.dirty && !form.valid) {
            form.attention++;
            return false;
        }
        if (!form?.dirty) {
            clearStash();
            target = null;
            return true;
        }
        persist();
        clearStash();
        target = null;
        return true;
    }

    function finishSaveForm(cur: FormEditTarget | Extract<EditTarget, { kind: "stay-create" }>, form: ItemForm | StayForm): void {
        if (target !== cur || anyFormOf() !== form) return;
        if (!form.valid) return void form.attention++;
        if (!form.dirty) {
            clearStash();
            target = null;
            return;
        }
        const di = persist();
        clearStash();
        target = null;
        if (cur.kind === "create" || cur.kind === "transit-create" || cur.kind === "stay-create") {
            if (di >= 0) panel.day = di;
            panel.item = "";
            return;
        }
        if (cur.kind === "item") {
            if (di >= 0) panel.day = di;
            panel.item = di >= 0 ? cur.id : "";
        }
    }

    /** 離開編輯：有修改就先儲存；內容有錯時留在編輯並標出欄位，回傳 false */
    function leave(): boolean {
        return finishLeave(target, anyFormOf());
    }

    /** 離開編輯（非同步）：若正在等待地點連結解析，先等解析完成再儲存 */
    function leaveAsync(): Promise<boolean> {
        const cur = target;
        const form = anyFormOf();
        if (!form?.hasPendingLookup()) return Promise.resolve(finishLeave(cur, form));
        return form.waitPendingLookup().then(() => finishLeave(cur, form));
    }

    /** 檢查正在編輯的項目是否被其他裝置刪除或權限改為唯讀（由元件 $effect 呼叫） */
    function checkActive(): void {
        const cur = target;
        const form = anyFormOf();
        if (!cur || !form) return;
        const ro = isReadOnly();
        if (ro) {
            untrack(() => {
                clearStash();
                target = null;
                panel.onNotice?.("權限已改為唯讀，未儲存剛才的修改");
            });
            return;
        }
        if (cur.kind === "item") {
            const rawDoc = rawTripDoc();
            const exists =
                cur.id === "hotel-am"
                    ? !!shownDays()[cur.di]?.start
                    : cur.id === "hotel-pm"
                      ? !!shownDays()[cur.di]?.back
                      : rawDoc
                        ? rawDoc.days.some((d) => d.items.some((x) => x.id === cur.id))
                        : shownDays().some((d) => d.items.some((x) => x.id === cur.id));
            if (!exists) {
                untrack(() => {
                    const name = form.name.trim() || "行程";
                    clearStash();
                    target = null;
                    if (panel.item === cur.id) panel.item = "";
                    panel.onNotice?.(`「${name}」已被其他裝置刪除`);
                });
            }
        } else if (cur.kind === "pool-edit") {
            const exists = shownPlaces().some((p) => p.id === cur.id);
            if (!exists) {
                untrack(() => {
                    const name = form.name.trim() || "地點";
                    clearStash();
                    target = null;
                    panel.onNotice?.(`「${name}」已被其他裝置刪除`);
                });
            }
        }
    }

    /** 畫面打開時登記，收起時（例如換成另一種版面）先儲存 */
    function connect(): () => void {
        restoreStash();
        const off = registerEditing({
            leave,
            blocked: () => !!anyFormOf()?.dirty && !anyFormOf()?.valid,
            active: () => !!anyFormOf(),
            flushOnUnload,
        });
        const onVis = () => {
            if (document.visibilityState === "hidden") stashDraft();
        };
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", onVis);
        }
        return () => {
            if (anyFormOf()?.valid) {
                persist();
                clearStash();
            }
            if (typeof document !== "undefined") {
                document.removeEventListener("visibilitychange", onVis);
            }
            off();
        };
    }

    function openNew(kind: "stay-create", di: number): void {
        if (isReadOnly() || !leave()) return;
        panel.beforeOpen();
        panel.day = di;
        panel.item = "";
        panel.travel = null;
        target = { kind, di, form: new StayForm(draftForStayCreate(di)) };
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
        /** 正在詳細頁或獨立表單編輯的內容 */
        get form() {
            return formOf();
        },
        /** 正在新增飯店表單編輯的內容 */
        get stayForm(): StayForm | null {
            return stayFormOf();
        },

        leave,
        leaveAsync,
        flushOnUnload,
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
        /** 景點池項目被本機刪除時，關閉正在編輯它的表單，避免誤觸其他裝置刪除通知 */
        closePoolFor(id: string): void {
            if (target?.kind === "pool-edit" && target.id === id) {
                clearStash();
                target = null;
            }
        },

        openCreate(di: number): void {
            if (isReadOnly() || !leave()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.item = "";
            panel.travel = null;
            target = { kind: "create", di, form: new ItemForm(draftForCreate(di)) };
        },
        openTransitCreate(di: number): void {
            if (isReadOnly() || !leave()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.item = "";
            panel.travel = null;
            const rawDoc = rawTripDoc();
            const dates = rawDoc?.days.map((d) => d.date) ?? [];
            const tz = rawDoc?.trip.timezone || "Asia/Tokyo";
            target = { kind: "transit-create", di, form: new ItemForm(draftForTransitCreate(di), dates, tz) };
        },
        openStayCreate: (di: number) => openNew("stay-create", di),
        openEdit(di: number, id: string, returnDetail: boolean): void {
            if (isReadOnly() || !leave()) return;
            panel.beforeOpen();
            panel.day = di;
            panel.travel = null;
            const d = draftForItem(di, id);
            const rawDoc = rawTripDoc();
            const dates = rawDoc?.days.map((d) => d.date) ?? [];
            const tz = rawDoc?.trip.timezone || "Asia/Tokyo";
            const form = editsInPlace(d) ? new ItemForm(d, dates, tz) : null;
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
        openPoolCreate(): void {
            if (isReadOnly() || !leave()) return;
            panel.beforeOpen();
            panel.item = "";
            panel.travel = null;
            target = { kind: "pool-create", form: new ItemForm(draftForPoolCreate()) };
        },
        openPoolEdit(id: string): void {
            if (isReadOnly() || !leave()) return;
            const d = draftForPoolEdit(id);
            if (!d) return;
            panel.beforeOpen();
            panel.item = "";
            panel.travel = null;
            target = { kind: "pool-edit", id, form: new ItemForm(d) };
        },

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
            if (cur.kind === "create" || cur.kind === "transit-create") {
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
        /** 儲存表單編輯的內容：全部的修改是一個復原步驟；沒有修改時不儲存 */
        saveForm(): void | Promise<void> {
            const cur = target;
            if (!cur) return;
            if (cur.kind === "stay-create") {
                if (!cur.form.hasPendingLookup()) {
                    finishSaveForm(cur, cur.form);
                    return;
                }
                return cur.form.waitPendingLookup().then(() => finishSaveForm(cur, cur.form));
            }
            const form = formOf();
            if (!isFormTarget(cur) || !form) return;
            if (!form.hasPendingLookup()) {
                finishSaveForm(cur, form);
                return;
            }
            return form.waitPendingLookup().then(() => finishSaveForm(cur, form));
        },
        saveStayCreate(res: StayEditorResult): void {
            if (target?.kind !== "stay-create") return;
            target = null;
            addStay(res);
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
            if (cur?.kind === "item" && !cur.form && !cur.returnDetail) panel.item = "";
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
