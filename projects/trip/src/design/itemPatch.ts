// 行程編輯表單的資料轉換與純邏輯：方便元件與 Vitest 單元測試共用。
import type { Transit, TransitMode, TransitShow } from "../lib/schema";
import { cleanTransit, TRANSIT_META, transitDisplayName, transitHasArrive, transitHasDepart } from "../lib/transit";
import type { Backup, Detail, Item, Sub } from "./types";
import { toMin } from "./timeline";
import { calcDurationMin, calcEndTime, parseTimeMin } from "@toolbox/shared/ui/timeInput";

export type ItemEditorMode =
    | "create"
    | "transit-create"
    | "edit"
    | "hotel-am"
    | "hotel-pm"
    | "transit"
    | "sub-create"
    | "sub-edit"
    | "backup-create"
    | "backup-edit"
    | "pool-create"
    | "pool-edit";
export type NoteKind = "info" | "pitfall" | "food" | "remind";

export interface SubDraft {
    time: string;
    name: string;
    // 停留的分鐘數，0 是沒有填
    stay: number;
    note: string;
    category: string;
    meet: string;
    via: string;
}

export interface BackupDraft {
    name: string;
    note: string;
    category?: string;
    stay?: number;
}

/** 刪除前確認時寫的名稱：沒有名稱但是有其他內容時是空字串，整列都空白時是 undefined（不用問） */
export function partAskName(row: SubDraft | BackupDraft | undefined): string | undefined {
    const name = row?.name.trim() ?? "";
    const used = Object.entries(row ?? {}).some(([k, v]) => k !== "_id" && k !== "at" && !!v);
    return name || used ? name : undefined;
}

export interface InfoDraft {
    k: string;
    v: string;
}

export interface NoteDraft {
    kind: NoteKind;
    text: string;
}

export interface ItemEditorDraft {
    mode: ItemEditorMode;
    dayIndex: number;
    name: string;
    autoStart: string;
    start: string;
    booked: boolean;
    hold: string;
    end: string;
    duration: string;
    queue: string;
    lead: string;
    clearName: string;
    clearMin: string;
    category: string;
    priority: string;
    subs: SubDraft[];
    backups: BackupDraft[];
    info: InfoDraft[];
    notes: NoteDraft[];
    note?: string;
    meet?: string;
    via?: string;
    transitMode?: TransitMode;
    transitShow?: TransitShow;
    transitLine?: string;
    transitTrainType?: string;
    transitNo?: string;
    transitCar?: string;
    transitSeat?: string;
    transitFrom?: string;
    transitFromTerminal?: string;
    transitFromPlace?: string;
    transitTo?: string;
    transitToTerminal?: string;
    transitToPlace?: string;
    departDate?: string;
    departTime?: string;
    arriveDate?: string;
    arriveTime?: string;
    checkout?: boolean;
    stayKind?: "checkin" | "checkout";
}

export interface ResolvedPlaceData {
    googlePlaceId: string;
    name: string;
    address?: string;
    lat?: number;
    lng?: number;
    category?: "sight" | "food" | "shop" | "hotel" | "transport" | "other";
    openHours?: string;
    url?: string;
}

export interface ItemEditorResult {
    dayIndex: number;
    name: string;
    start: string;
    booked: boolean;
    hold?: number;
    end: string;
    duration?: number;
    queue?: number;
    lead?: number;
    clearName?: string;
    clearMin?: number;
    category: string;
    priority: string;
    subs?: SubDraft[];
    backups?: BackupDraft[];
    info?: InfoDraft[];
    notes?: NoteDraft[];
    note?: string;
    meet?: string;
    via?: string;
    transit?: Transit;
    fromPlaceData?: ResolvedPlaceData;
    toPlaceData?: ResolvedPlaceData;
    place?: ResolvedPlaceData;
}

/** 這種表單畫面上的分鐘欄位（還沒有轉成數字）：任何一個有錯就不能儲存 */
export function shownMinutes(
    d: Pick<ItemEditorDraft, "mode" | "transitMode" | "transitShow" | "start" | "booked" | "duration" | "queue" | "lead" | "hold" | "clearMin">,
): string[] {
    switch (d.mode) {
        case "transit":
        case "transit-create": {
            const show = d.transitShow ?? "arrive";
            const mode = d.transitMode ?? "flight";
            const out: string[] = [];
            if (show === "depart" || show === "both") out.push(d.lead);
            if ((show === "arrive" || show === "both") && TRANSIT_META[mode].hasClear) out.push(d.clearMin);
            return out;
        }
        case "hotel-am":
        case "hotel-pm":
            return [];
        case "sub-create":
        case "sub-edit":
        case "backup-create":
        case "backup-edit":
            return [d.duration];
        case "pool-create":
        case "pool-edit":
            return [d.duration, d.queue];
        default:
            // 沒有預約時，保留時間的欄位不在畫面上
            return [d.duration, d.queue, ...(d.start && d.booked ? [d.hold] : [])];
    }
}

const CATEGORIES = new Set(["景點", "美食", "購物", "其他"]);
const PRIORITIES = new Set(["必去", "想去"]);

/**
 * 從「類別・優先度」字串拆出類別與優先度。
 */
export function parseCategoryPair(cat?: string): { category: string; priority: string } {
    let category = "";
    let priority = "";
    for (const part of (cat || "").split("・")) {
        const t = part.trim();
        if (!category && CATEGORIES.has(t)) category = t;
        else if (!priority && PRIORITIES.has(t)) priority = t;
    }
    return { category, priority };
}

/**
 * 將類別與優先度組合成「類別・優先度」字串。
 */
export function formatCategoryPair(category: string, priority: string): string {
    return [category.trim(), priority.trim()].filter(Boolean).join("・");
}

/**
 * 將現有 Detail 轉成編輯表單的子行程、備案、資訊與備註陣列。
 */
export function detailToDraftParts(det?: Detail): {
    subs: SubDraft[];
    backups: BackupDraft[];
    info: InfoDraft[];
    notes: NoteDraft[];
} {
    return {
        subs: (det?.subs || []).map(([time, name, stay, note, bk, category]) => ({
            time,
            name,
            stay,
            note,
            category,
            meet: bk?.meet || "",
            via: bk?.via || "",
        })),
        backups: (det?.backups || []).map(([name, note, category = "", stay = 0]) => ({
            name,
            note,
            ...(category ? { category } : {}),
            ...(stay ? { stay } : {}),
        })),
        info: (det?.info || []).map(([k, v]) => ({ k, v })),
        notes: [
            ...(det?.tips || []).map(([kind, text]) => ({ kind: kind as NoteKind, text })),
            ...(det?.more || []).filter(([icon]) => icon === "bell").map(([, , text]) => ({ kind: "remind" as NoteKind, text })),
        ],
    };
}

/**
 * 將表單編輯後的子行程、備案、資訊與備註轉回 Detail 結構並略過空白列。
 */
export function draftPartsToDetail(
    cat: string,
    parts: { subs?: SubDraft[]; backups?: BackupDraft[]; info?: InfoDraft[]; notes?: NoteDraft[] },
): Detail {
    const subs: Sub[] = (parts.subs || [])
        .map((s) => ({
            time: s.time.trim(),
            name: s.name.trim(),
            stay: s.stay,
            note: s.note.trim(),
            meet: s.meet.trim(),
            via: s.via.trim(),
            category: s.category.trim(),
        }))
        .filter((s) => !!s.name)
        .map((s) => [s.time, s.name, s.stay, s.note, s.meet || s.via ? { meet: s.meet, via: s.via } : null, s.category]);
    const backups: Backup[] = (parts.backups || [])
        .map((b) => ({
            name: b.name.trim(),
            note: b.note.trim(),
            category: (b.category || "").trim(),
            stay: b.stay ?? 0,
        }))
        .filter((b) => !!b.name)
        .map((b) => (b.category || b.stay ? [b.name, b.note, b.category, b.stay] : [b.name, b.note]));
    const info: [string, string][] = (parts.info || [])
        .map((f) => [f.k.trim() || "其他", f.v.trim()] as [string, string])
        .filter(([, v]) => !!v);
    const cleanedNotes = (parts.notes || []).map((n) => ({ kind: n.kind, text: n.text.trim() })).filter((n) => !!n.text);
    const tips: Detail["tips"] = cleanedNotes
        .filter((n): n is { kind: "info" | "pitfall" | "food"; text: string } => n.kind !== "remind")
        .map((n) => [n.kind, n.text]);
    const more: Detail["more"] = cleanedNotes.filter((n) => n.kind === "remind").map((n) => ["bell", "提醒", n.text]);
    return { cat, subs, info, tips, more, backups };
}

const minutesOf = (m?: number) => (m && m > 0 ? Math.round(m) : undefined);

/**
 * 結束後的附屬行程：沒有名稱時叫「附屬」；沒有時間時就沒有附屬行程。
 */
export function clearOf(name?: string, minutes?: number): Item["clear"] {
    const m = minutesOf(minutes);
    return m ? { name: (name || "").trim() || "附屬", minutes: m } : undefined;
}

/**
 * 將編輯表單送出的結果轉為 Item 覆寫補丁。
 */
export function patchToItemUpdate(existing: Item | null, res: ItemEditorResult, effStart: string): Partial<Item> {
    const name = res.name.trim();
    if (res.transit) {
        const tr = cleanTransit(res.transit)!;
        const meta = TRANSIT_META[tr.mode];
        const hasDep = transitHasDepart(tr);
        const hasArr = transitHasArrive(tr);
        const displayName = transitDisplayName(tr, name);
        const time = hasDep
            ? tr.departTime || (parseTimeMin(res.start) !== null ? res.start : existing?.time || "18:00")
            : tr.arriveTime || (parseTimeMin(res.start) !== null ? res.start : existing?.time || "12:00");
        const end = tr.show === "both" || tr.show === "depart" ? tr.arriveTime || "" : "";
        return {
            name: displayName,
            place: displayName,
            transit: tr,
            departTime: hasDep ? tr.departTime || time : undefined,
            arriveTime: hasArr ? tr.arriveTime || time : tr.arriveTime || undefined,
            time,
            end,
            endPinned: false,
            fixed: tr.show === "arrive",
            pinned: true,
            hold: undefined,
            queueMin: undefined,
            stayMin: undefined,
            leadMin: hasDep ? minutesOf(res.lead) : undefined,
            clear: hasArr && meta.hasClear ? clearOf(res.clearName || meta.clearName || "入關", res.clearMin) : undefined,
            detail: draftPartsToDetail("交通", { info: res.info, notes: res.notes }),
        };
    }

    const hasStart = parseTimeMin(res.start) !== null;
    const fixed = hasStart && res.booked;
    const pinned = hasStart && !res.booked;
    const hold = fixed ? (res.hold !== undefined && res.hold >= 0 ? Math.round(res.hold) : 10) : undefined;
    const startBase = hasStart ? res.start : effStart;
    const hasEnd = parseTimeMin(res.end) !== null;

    let endPinned = false;
    let end = "";
    let dur: number | undefined;
    if (hasEnd) {
        endPinned = true;
        end = res.end;
        const diff = startBase ? calcDurationMin(startBase, res.end) : null;
        dur = diff !== null && diff > 0 ? diff : undefined;
    } else {
        dur = res.duration !== undefined && res.duration > 0 ? Math.round(res.duration) : undefined;
        end = dur && startBase ? calcEndTime(startBase, String(dur)) : "";
    }

    const cat = formatCategoryPair(res.category, res.priority);
    const place = existing?.place && existing.name === name ? existing.place : name.replace(/^(入住|退房) /, "");

    return {
        name,
        place,
        time: hasStart ? res.start : "",
        end,
        endPinned,
        fixed,
        pinned,
        hold,
        queueMin: minutesOf(res.queue),
        stayMin: dur,
        leadMin: undefined,
        cat,
        detail: draftPartsToDetail(cat, res),
    };
}

/**
 * 將現有 Item 轉成編輯表單初始值。
 */
export function itemToDraft(it: Item, di: number, autoStart: string, det?: Detail, dayDate = ""): ItemEditorDraft {
    const tr = it.transit;
    const isTransit = !!tr;
    const meta = tr ? TRANSIT_META[tr.mode] : undefined;
    const isFixed = !!it.fixed || !!it.pinned || isTransit;
    const resolvedDet = it.detail || det;
    const stayMin = it.stayMin || (it.time && it.end ? Math.max(0, toMin(it.end) - toMin(it.time)) : 0);
    const useEnd = !!it.endPinned && !!it.end && !isTransit;
    const cat = parseCategoryPair(it.cat !== undefined ? it.cat : resolvedDet?.cat);
    const parts = detailToDraftParts(resolvedDet);

    if (tr && meta) {
        const hasDep = transitHasDepart(tr);
        const hasArr = transitHasArrive(tr);
        const depTime = tr.departTime ?? (hasDep ? it.departTime || it.time || "" : "");
        const arrTime = tr.arriveTime ?? (hasArr ? it.arriveTime || it.time || "" : it.end || "");
        const depDate = tr.departDate ?? (hasDep ? dayDate : "");
        const arrDate = tr.arriveDate ?? (hasArr ? dayDate : "");
        return {
            mode: "transit",
            dayIndex: di,
            name: it.name,
            autoStart: autoStart || it.time || "",
            start: hasDep ? depTime : arrTime,
            booked: tr.show === "arrive",
            hold: "",
            end: tr.show === "both" ? arrTime : "",
            duration: "",
            queue: "",
            lead: it.leadMin ? String(it.leadMin) : "",
            clearName: it.clear?.name ?? meta.clearName ?? "",
            clearMin: it.clear ? String(it.clear.minutes) : "",
            category: "交通",
            priority: "",
            subs: [],
            backups: [],
            info: parts.info,
            notes: parts.notes,
            transitMode: tr.mode,
            transitShow: tr.show,
            transitLine: tr.line ?? "",
            transitTrainType: tr.trainType ?? "",
            transitNo: tr.number ?? "",
            transitCar: tr.car ?? "",
            transitSeat: tr.seat ?? "",
            transitFrom: tr.from ?? "",
            transitFromTerminal: tr.fromTerminal ?? "",
            transitFromPlace: tr.fromPlace ?? "",
            transitTo: tr.to ?? "",
            transitToTerminal: tr.toTerminal ?? "",
            transitToPlace: tr.toPlace ?? "",
            departDate: depDate,
            departTime: depTime,
            arriveDate: arrDate,
            arriveTime: arrTime,
        };
    }

    return {
        mode: "edit",
        dayIndex: di,
        name: it.name,
        autoStart: autoStart || it.time || "",
        start: isFixed ? it.time : "",
        booked: !!it.fixed,
        hold: it.fixed ? String(it.hold ?? 10) : "10",
        end: useEnd ? it.end : "",
        duration: useEnd ? "" : stayMin ? String(stayMin) : "",
        queue: (it.queueMin ?? 0) + (it.leadMin ?? 0) ? String((it.queueMin ?? 0) + (it.leadMin ?? 0)) : "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: cat.category,
        priority: cat.priority,
        subs: parts.subs,
        backups: parts.backups,
        info: parts.info,
        notes: parts.notes,
        ...(it.stayKind ? { stayKind: it.stayKind } : {}),
    };
}

/**
 * 產生飯店出發或返回列的編輯表單初始值。
 */
export function hotelToDraft(kind: "hotel-am" | "hotel-pm", di: number, name: string, time: string, checkout: boolean, det?: Detail): ItemEditorDraft {
    const parts = detailToDraftParts(det);
    return {
        mode: kind,
        dayIndex: di,
        name,
        autoStart: time,
        start: kind === "hotel-am" ? time : "",
        booked: false,
        hold: "10",
        end: "",
        duration: "",
        queue: "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: "",
        priority: "",
        subs: [],
        backups: [],
        info: parts.info,
        notes: parts.notes,
        checkout,
    };
}

/**
 * 產生新增行程表單的預設初始值。
 */
export function emptyDraft(di: number, autoStart: string): ItemEditorDraft {
    return {
        mode: "create",
        dayIndex: di,
        name: "",
        autoStart: autoStart || "09:00",
        start: "",
        booked: false,
        hold: "10",
        end: "",
        duration: "60",
        queue: "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: "景點",
        priority: "",
        subs: [],
        backups: [],
        info: [],
        notes: [],
    };
}

/**
 * 產生新增交通班次表單的預設初始值。
 */
export function transitEmptyDraft(
    dayIndex: number,
    mode: TransitMode = "flight",
    dayDate = "",
    show: TransitShow = "arrive",
): ItemEditorDraft {
    const meta = TRANSIT_META[mode];
    const hasDep = show === "depart" || show === "both";
    const hasArr = show === "arrive" || show === "both";
    const departTime = show === "both" ? "10:00" : show === "depart" ? "18:00" : "";
    const arriveTime = show === "both" ? "12:00" : show === "arrive" ? "12:00" : "";
    return {
        mode: "transit-create",
        dayIndex,
        name: "",
        autoStart: "",
        start: hasDep ? departTime : arriveTime,
        booked: show === "arrive",
        hold: "",
        end: show === "both" ? arriveTime : "",
        duration: "",
        queue: "",
        lead: meta.leadPlaceholder,
        clearName: meta.clearName ?? "",
        clearMin: meta.clearPlaceholder ?? "",
        category: "",
        priority: "",
        subs: [],
        backups: [],
        info: [],
        notes: [],
        transitMode: mode,
        transitShow: show,
        transitLine: "",
        transitTrainType: "",
        transitNo: "",
        transitCar: "",
        transitSeat: "",
        transitFrom: "",
        transitFromTerminal: "",
        transitFromPlace: "",
        transitTo: "",
        transitToTerminal: "",
        transitToPlace: "",
        departDate: hasDep ? dayDate : "",
        departTime,
        arriveDate: hasArr ? dayDate : "",
        arriveTime,
    };
}

/**
 * 將子行程資料轉為編輯表單初始值。
 */
export function subToDraft(sub: SubDraft | null): ItemEditorDraft {
    return {
        mode: sub ? "sub-edit" : "sub-create",
        dayIndex: 0,
        name: sub?.name || "",
        autoStart: "",
        start: sub?.time || "",
        booked: !!(sub?.meet || sub?.via),
        hold: "10",
        end: "",
        duration: sub?.stay ? String(sub.stay) : "",
        queue: "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: sub ? sub.category : "景點",
        priority: "",
        subs: [],
        backups: [],
        info: [],
        notes: [],
        note: sub?.note || "",
        meet: sub?.meet || "",
        via: sub?.via || "",
    };
}

/**
 * 將子行程表單送出結果轉回 SubDraft。
 */
export function resultToSubDraft(res: ItemEditorResult): SubDraft {
    const time = parseTimeMin(res.start) !== null ? res.start : "";
    let stay = 0;
    if (time && parseTimeMin(res.end) !== null) {
        const diff = calcDurationMin(time, res.end);
        if (diff !== null && diff > 0) stay = diff;
    } else if (res.duration && res.duration > 0) {
        stay = Math.round(res.duration);
    }
    return {
        time,
        name: res.name.trim(),
        stay,
        note: (res.note || "").trim(),
        category: res.category.trim(),
        meet: (res.meet || "").trim(),
        via: (res.via || "").trim(),
    };
}

/**
 * 將備案資料轉為編輯表單初始值。
 */
export function backupToDraft(bk: BackupDraft | null): ItemEditorDraft {
    return {
        mode: bk ? "backup-edit" : "backup-create",
        dayIndex: 0,
        name: bk?.name || "",
        autoStart: "",
        start: "",
        booked: false,
        hold: "10",
        end: "",
        duration: bk?.stay ? String(bk.stay) : "",
        queue: "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: bk?.category || "",
        priority: "",
        subs: [],
        backups: [],
        info: [],
        notes: [],
        note: bk?.note || "",
        meet: "",
        via: "",
    };
}

/**
 * 將備案表單送出結果轉回 BackupDraft。
 */
export function resultToBackupDraft(res: ItemEditorResult): BackupDraft {
    const stay = minutesOf(res.duration);
    const category = res.category.trim();
    return {
        name: res.name.trim(),
        note: (res.note || "").trim(),
        ...(category ? { category } : {}),
        ...(stay ? { stay } : {}),
    };
}

/**
 * 建立空白景點池新增表單。
 */
export function poolEmptyDraft(): ItemEditorDraft {
    return {
        mode: "pool-create",
        dayIndex: 0,
        name: "",
        autoStart: "",
        start: "",
        booked: false,
        hold: "10",
        end: "",
        duration: "",
        queue: "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: "",
        priority: "",
        subs: [],
        backups: [],
        info: [],
        notes: [],
    };
}

/**
 * 將景點池項目與地點資訊轉成編輯表單初始值。
 */
export function poolEntryToDraft(input: {
    name: string;
    duration?: number;
    queue?: number;
    leadTime?: number;
    category?: string;
    priority?: string;
    info?: InfoDraft[];
    notes?: NoteDraft[];
}): ItemEditorDraft {
    return {
        mode: "pool-edit",
        dayIndex: 0,
        name: input.name,
        autoStart: "",
        start: "",
        booked: false,
        hold: "10",
        end: "",
        duration: input.duration !== undefined && input.duration > 0 ? String(Math.round(input.duration)) : "",
        queue: input.queue !== undefined && input.queue > 0 ? String(Math.round(input.queue)) : "",
        lead: "",
        clearName: "",
        clearMin: "",
        category: input.category || "",
        priority: input.priority || "",
        subs: [],
        backups: [],
        info: (input.info || []).map((f) => ({ k: f.k, v: f.v })),
        notes: (input.notes || []).map((n) => ({ kind: n.kind, text: n.text })),
    };
}
