// 飯店據點：每晚住哪裡、入住／退房項目、時間檢查。
import type { Stay, TripDoc } from "./schema";
import { addDays, dateRange, parseTime } from "./time";

/** 這一晚（date 當天晚上）住的飯店 */
export function nightStay(doc: Pick<TripDoc, "stays">, date: string): Stay | undefined {
    return doc.stays.find((s) => s.checkIn.date <= date && date < s.checkOut.date);
}

/** 這天早上醒來的飯店（前一晚住的） */
export function morningStay(doc: Pick<TripDoc, "stays">, date: string): Stay | undefined {
    return nightStay(doc, addDays(date, -1));
}

/** 行程期間沒有安排住宿的晚上（最後一天不算） */
export function missingNights(doc: Pick<TripDoc, "stays" | "trip">): string[] {
    const nights = dateRange(doc.trip.start, doc.trip.end).slice(0, -1);
    return nights.filter((d) => !nightStay(doc, d));
}

/** 兩間飯店的住宿日期重疊 */
export function overlappingStays(doc: Pick<TripDoc, "stays">): [Stay, Stay][] {
    const out: [Stay, Stay][] = [];
    for (let i = 0; i < doc.stays.length; i++) {
        for (let j = i + 1; j < doc.stays.length; j++) {
            const a = doc.stays[i];
            const b = doc.stays[j];
            if (a.checkIn.date < b.checkOut.date && b.checkIn.date < a.checkOut.date) out.push([a, b]);
        }
    }
    return out;
}

export interface StayWarning {
    kind: "early" | "late" | "dates";
    message: string;
}

export function stayWarnings(stay: Stay): StayWarning[] {
    const out: StayWarning[] = [];
    if (stay.checkOut.date <= stay.checkIn.date) {
        out.push({ kind: "dates", message: "退房日期要晚於入住日期" });
    }
    const planIn = parseTime(stay.plannedCheckIn);
    const ruleIn = parseTime(stay.checkIn.time);
    if (planIn !== undefined && ruleIn !== undefined && planIn < ruleIn) {
        out.push({
            kind: "early",
            message: `預計 ${stay.plannedCheckIn} 抵達，比規定的入住時間 ${stay.checkIn.time} 早，需要先寄放行李或確認可以提早入住`,
        });
    }
    const planOut = parseTime(stay.plannedCheckOut);
    const ruleOut = parseTime(stay.checkOut.time);
    if (planOut !== undefined && ruleOut !== undefined && planOut > ruleOut) {
        out.push({
            kind: "late",
            message: `預計 ${stay.plannedCheckOut} 退房，比規定的退房時間 ${stay.checkOut.time} 晚，要確認可以延後退房`,
        });
    }
    return out;
}

export interface StayItemPlan {
    stay: string;
    kind: "checkin" | "checkout";
    date: string;
    place: string;
    start: string;
}

/** 每間飯店應該有的入住、退房項目 */
export function stayItemPlan(doc: Pick<TripDoc, "stays">): StayItemPlan[] {
    const out: StayItemPlan[] = [];
    for (const s of doc.stays) {
        out.push({ stay: s.id, kind: "checkin", date: s.checkIn.date, place: s.place, start: s.plannedCheckIn || s.checkIn.time });
        out.push({ stay: s.id, kind: "checkout", date: s.checkOut.date, place: s.place, start: s.plannedCheckOut || s.checkOut.time });
    }
    return out;
}
