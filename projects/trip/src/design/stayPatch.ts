// 飯店住宿編輯表單的資料轉換與純邏輯：供 StayEditor、StaySheet 與單元測試共用。
import type { SelectOption } from "@toolbox/shared/ui";
import type { Place, Stay } from "../lib/schema";
import { addDays, dateRange } from "../lib/time";
import type { InfoDraft, NoteDraft, ResolvedPlaceData } from "./itemPatch";

export interface StayDayOption {
    n: string;
    label: string;
    date: string;
}

export interface StayEditorDraft {
    mode: "create" | "edit";
    stayId?: string;
    placeId?: string;
    name: string;
    checkInDate: string;
    checkInTime: string;
    checkOutDate: string;
    checkOutTime: string;
    plannedCheckIn: string;
    plannedCheckOut: string;
    luggageBefore: boolean;
    luggageAfter: boolean;
    info: InfoDraft[];
    notes: NoteDraft[];
}

export interface StayEditorResult {
    name: string;
    checkInDate: string;
    checkInTime: string;
    checkOutDate: string;
    checkOutTime: string;
    plannedCheckIn: string;
    plannedCheckOut: string;
    luggageBefore: boolean;
    luggageAfter: boolean;
    info: InfoDraft[];
    notes: NoteDraft[];
    place?: ResolvedPlaceData;
}

function todayIso(): string {
    return new Date().toISOString().slice(0, 10);
}

/**
 * 產生新增飯店表單的預設初始值。
 */
export function stayEmptyDraft(days: { date: string }[], di: number): StayEditorDraft {
    let checkInDate: string;
    let checkOutDate: string;
    if (days.length >= 2) {
        const clamped = Math.max(0, Math.min(di, days.length - 1));
        if (clamped < days.length - 1) {
            checkInDate = days[clamped].date;
            checkOutDate = days[clamped + 1].date;
        } else {
            checkInDate = days[days.length - 2].date;
            checkOutDate = days[days.length - 1].date;
        }
    } else if (days.length === 1) {
        checkInDate = days[0].date;
        checkOutDate = addDays(days[0].date, 1);
    } else {
        checkInDate = todayIso();
        checkOutDate = addDays(checkInDate, 1);
    }
    return {
        mode: "create",
        name: "",
        checkInDate,
        checkInTime: "15:00",
        checkOutDate,
        checkOutTime: "11:00",
        plannedCheckIn: "",
        plannedCheckOut: "",
        luggageBefore: false,
        luggageAfter: false,
        info: [],
        notes: [],
    };
}

/**
 * 將既有住宿與地點資料轉成飯店編輯表單初始值。
 */
export function stayToDraft(stay: Stay, place: Place | undefined): StayEditorDraft {
    const info: InfoDraft[] = (place?.info ?? []).map((f) => ({ k: f.k, v: f.v }));
    const addr = place?.address?.trim() || "";
    if (addr && !info.some((f) => f.k === "地址" && f.v.trim())) {
        info.unshift({ k: "地址", v: addr });
    }
    const notes: NoteDraft[] = (place?.tips ?? []).map((t) => ({
        kind: t.kind === "reminder" ? "remind" : t.kind,
        text: t.text,
    }));
    return {
        mode: "edit",
        stayId: stay.id,
        placeId: stay.place,
        name: place?.name ?? "",
        checkInDate: stay.checkIn.date,
        checkInTime: stay.checkIn.time || "15:00",
        checkOutDate: stay.checkOut.date,
        checkOutTime: stay.checkOut.time || "11:00",
        plannedCheckIn: stay.plannedCheckIn || "",
        plannedCheckOut: stay.plannedCheckOut || "",
        luggageBefore: !!stay.luggage?.before,
        luggageAfter: !!stay.luggage?.after,
        info,
        notes,
    };
}

/**
 * 產生入住與退房日期下拉選項，保留行程外既有的日期值並支援單日行程隔日退房。
 */
export function stayDateOptions(
    days: StayDayOption[],
    curIn?: string,
    curOut?: string,
): { checkIn: SelectOption[]; checkOut: SelectOption[] } {
    const base: SelectOption[] = days.map((d) => ({ value: d.date, label: `${d.n} ${d.label}` }));
    const checkIn: SelectOption[] = [...base];
    const checkOut: SelectOption[] = [...base];
    if (days.length === 1 && days[0].date) {
        const nextDate = addDays(days[0].date, 1);
        checkOut.push({ value: nextDate, label: `隔日 (${nextDate.slice(5).replace("-", "/")})` });
    }
    if (curIn && !checkIn.some((o) => o.value === curIn)) {
        checkIn.unshift({ value: curIn, label: curIn });
    }
    if (curOut && !checkOut.some((o) => o.value === curOut)) {
        checkOut.push({ value: curOut, label: curOut });
    }
    return { checkIn, checkOut };
}

/**
 * 計算住宿晚數；退房日未晚於入住日時回傳 0。
 */
export function stayNightCount(checkInDate: string, checkOutDate: string): number {
    if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) return 0;
    return Math.max(0, dateRange(checkInDate, checkOutDate).length - 1);
}
