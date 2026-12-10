// 把每天的時間表換成絕對時間（epoch 毫秒），給旅途中模式、提醒和行事曆使用。
import type { TripDoc } from "./schema";
import { placeMap, scheduleDay, type DaySchedule, type Slot } from "./schedule";
import { epochToZoned, zonedToEpoch } from "./time";

export interface TimedSlot extends Slot {
    date: string;
    timezone: string;
    departAt: number;
    arriveAt: number;
    beginAt: number;
    endAt: number;
}

export interface TimedDay {
    schedule: DaySchedule;
    slots: TimedSlot[];
}

export function timeDay(schedule: DaySchedule): TimedDay {
    const at = (min: number) => zonedToEpoch(schedule.date, min, schedule.timezone);
    const slots = schedule.slots.map((s) => ({
        ...s,
        date: schedule.date,
        timezone: schedule.timezone,
        departAt: at(s.depart),
        arriveAt: at(s.arrive),
        beginAt: at(s.begin),
        endAt: at(s.end),
    }));
    return { schedule, slots };
}

export function tripTimeline(doc: TripDoc): TimedDay[] {
    const places = placeMap(doc);
    return [...doc.days]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((d) => timeDay(scheduleDay(doc, d, places)));
}

export interface NowState {
    now: number;
    /** 行程時區的今天 */
    today: string;
    /** 現在的當地時間（分鐘） */
    minutes: number;
    inTrip: boolean;
    day?: TimedDay;
    current?: TimedSlot;
    next?: TimedSlot;
    /** 正在前往 next 的路上 */
    moving: boolean;
}

export function nowState(doc: TripDoc, timeline: TimedDay[], now: number): NowState {
    const z = epochToZoned(now, doc.trip.timezone);
    const inTrip = z.date >= doc.trip.start && z.date <= doc.trip.end;
    const day = timeline.find((d) => d.schedule.date === z.date);
    const active = (day?.slots ?? []).filter((s) => !s.skipped);
    // 過午夜仍在進行的前一天項目也算
    const prev = timeline.find((d) => d.schedule.date < z.date && d.slots.some((s) => !s.skipped && s.endAt > now && s.beginAt <= now));
    const pool = prev ? [...prev.slots.filter((s) => !s.skipped), ...active] : active;
    const current = pool.find((s) => s.arriveAt <= now && now < s.endAt);
    const next = pool.find((s) => s.arriveAt > now);
    const moving = !current && !!next && next.departAt <= now;
    return { now, today: z.date, minutes: z.minutes, inTrip, day, current, next, moving };
}
