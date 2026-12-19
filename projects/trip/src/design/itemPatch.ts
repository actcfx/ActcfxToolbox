// 行程編輯表單的資料轉換與純邏輯：方便元件與 Vitest 單元測試共用。
import type { Backup, Detail, Item, Sub } from "./sample";
import { durText, toMin, travelMin } from "./timeline";
import { calcDurationMin, calcEndTime, parseTimeMin } from "@toolbox/shared/ui/timeInput";

export type ItemEditorMode =
    | "create"
    | "flight-create"
    | "edit"
    | "hotel-am"
    | "hotel-pm"
    | "flight"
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
    stay: string;
    note: string;
    category: string;
    meet: string;
    via: string;
}

export interface BackupDraft {
    name: string;
    note: string;
    category?: string;
    stay?: string;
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
    flight?: "arrive" | "depart";
    checkout?: boolean;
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
    flight?: "arrive" | "depart";
    place?: ResolvedPlaceData;
}

const CATEGORIES = new Set(["景點", "美食", "購物", "其他"]);
const PRIORITIES = new Set(["必去", "想去"]);

/**
 * 組合行程標籤文字（「排隊 N 分・停留 …」），保留既有的正則匹配格式。
 */
export function buildItemTag(queue?: number, duration?: number): string {
    const q = queue && queue > 0 ? `排隊 ${Math.round(queue)} 分` : "";
    const s = duration && duration > 0 ? `停留 ${durText(Math.round(duration))}` : "";
    return [q, s].filter(Boolean).join("・");
}

/**
 * 解析結束後的附屬行程字串（例如「入關 1 小時」→ { clearName: "入關", clearMin: "60" }）。
 */
export function parseClear(clear?: string): { clearName: string; clearMin: string } {
    const raw = (clear || "").trim();
    if (!raw) return { clearName: "", clearMin: "" };
    const m = raw.match(/^(.*?)\s+(\d+\s*小時(?:\s*\d+\s*分)?|\d+\s*分)$/);
    if (m) {
        const min = travelMin(m[2]);
        return { clearName: m[1].trim(), clearMin: min > 0 ? String(min) : "" };
    }
    const min = travelMin(raw);
    if (min > 0) return { clearName: "", clearMin: String(min) };
    return { clearName: raw, clearMin: "" };
}

/**
 * 將結束後的附屬行程名稱與分鐘數組成顯示字串。
 */
export function formatClear(clearName?: string, clearMin?: number): string {
    if (!clearMin || clearMin <= 0) return "";
    const label = (clearName || "").trim() || "附屬";
    return `${label} ${durText(Math.round(clearMin))}`;
}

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
        backups: (det?.backups || []).map(([name, note, category = "", stay = ""]) => ({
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
            stay: s.stay.trim(),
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
            stay: (b.stay || "").trim(),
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

/**
 * 將編輯表單送出的結果轉為 Item 覆寫補丁。
 */
export function patchToItemUpdate(existing: Item | null, res: ItemEditorResult, effStart: string): Partial<Item> {
    const name = res.name.trim();
    if (res.flight) {
        const time = parseTimeMin(res.start) !== null ? res.start : existing?.time || "12:00";
        return {
            name,
            place: name,
            flight: res.flight,
            time,
            end: "",
            endPinned: false,
            fixed: res.flight === "arrive",
            pinned: true,
            hold: undefined,
            tag: "",
            lead: res.flight === "depart" && res.lead && res.lead > 0 ? durText(Math.round(res.lead)) : "",
            clear: res.flight === "arrive" && res.clearMin && res.clearMin > 0 ? formatClear(res.clearName || "入關", res.clearMin) : "",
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

    const tag = buildItemTag(res.queue && res.queue > 0 ? res.queue : undefined, dur);
    const lead = res.lead && res.lead > 0 ? durText(Math.round(res.lead)) : "";
    const clear = formatClear(res.clearName, res.clearMin);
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
        tag,
        lead,
        clear,
        cat,
        detail: draftPartsToDetail(cat, res),
    };
}

/**
 * 將現有 Item 轉成編輯表單初始值。
 */
export function itemToDraft(it: Item, di: number, autoStart: string, det?: Detail): ItemEditorDraft {
    const isFlight = !!it.flight;
    const isFixed = !!it.fixed || !!it.pinned || isFlight;
    const resolvedDet = it.detail || det;
    const queue = Number((it.tag.match(/排隊 (\d+) 分/) || [])[1] || 0);
    const stayMin = travelMin((it.tag.match(/停留 ([^・]+)/) || [])[1] || "") || (it.time && it.end ? Math.max(0, toMin(it.end) - toMin(it.time)) : 0);
    const useEnd = !!it.endPinned && !!it.end && !isFlight;
    const lead = travelMin(it.lead || "");
    const clear = parseClear(it.clear);
    const cat = parseCategoryPair(it.cat !== undefined ? it.cat : resolvedDet?.cat);
    const parts = detailToDraftParts(resolvedDet);

    return {
        mode: isFlight ? "flight" : "edit",
        dayIndex: di,
        name: it.name,
        autoStart: autoStart || it.time || "",
        start: isFixed ? it.time : "",
        booked: !!it.fixed && !isFlight,
        hold: it.fixed && !isFlight ? String(it.hold ?? 10) : "10",
        end: useEnd ? it.end : "",
        duration: useEnd ? "" : stayMin ? String(stayMin) : "",
        queue: queue ? String(queue) : "",
        lead: lead ? String(lead) : "",
        clearName: isFlight && !clear.clearName ? "入關" : clear.clearName,
        clearMin: clear.clearMin,
        category: cat.category,
        priority: cat.priority,
        subs: isFlight ? [] : parts.subs,
        backups: isFlight ? [] : parts.backups,
        info: parts.info,
        notes: parts.notes,
        flight: it.flight,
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
 * 產生新增班機表單的預設初始值。
 */
export function flightEmptyDraft(dayIndex: number, flight: "arrive" | "depart" = "arrive"): ItemEditorDraft {
    return {
        mode: "flight-create",
        dayIndex,
        name: "",
        autoStart: "",
        start: flight === "arrive" ? "12:00" : "18:00",
        booked: flight === "arrive",
        hold: "",
        end: "",
        duration: "",
        queue: "",
        lead: "150",
        clearName: "入關",
        clearMin: "60",
        category: "",
        priority: "",
        subs: [],
        backups: [],
        info: [],
        notes: [],
        flight,
    };
}

/**
 * 將子行程資料轉為編輯表單初始值。
 */
export function subToDraft(sub: SubDraft | null): ItemEditorDraft {
    const stayMin = travelMin(sub?.stay || "");
    return {
        mode: sub ? "sub-edit" : "sub-create",
        dayIndex: 0,
        name: sub?.name || "",
        autoStart: "",
        start: sub?.time || "",
        booked: !!(sub?.meet || sub?.via),
        hold: "10",
        end: "",
        duration: stayMin > 0 ? String(stayMin) : "",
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
    let stay = "";
    if (time && parseTimeMin(res.end) !== null) {
        const diff = calcDurationMin(time, res.end);
        if (diff !== null && diff > 0) stay = durText(diff);
    } else if (res.duration && res.duration > 0) {
        stay = durText(Math.round(res.duration));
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
    const stayMin = travelMin(bk?.stay || "");
    return {
        mode: bk ? "backup-edit" : "backup-create",
        dayIndex: 0,
        name: bk?.name || "",
        autoStart: "",
        start: "",
        booked: false,
        hold: "10",
        end: "",
        duration: stayMin > 0 ? String(stayMin) : "",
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
    const stay = res.duration && res.duration > 0 ? durText(Math.round(res.duration)) : "";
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
        lead: input.leadTime !== undefined && input.leadTime > 0 ? String(Math.round(input.leadTime)) : "",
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
