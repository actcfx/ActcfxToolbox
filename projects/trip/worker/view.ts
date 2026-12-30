// 把行程整理成給 AI 與寫入回應使用的時間表與細節（時間和問題用畫面的 docToDesignView 和 buildDay 計算）。
import { docToDesignView, type DesignView } from "../src/design/docAdapter";
import { addMin, buildDay } from "../src/design/timeline";
import type { TravelInfo, TravelMeta } from "../src/design/types";
import type { Place, Travel, TripDoc } from "../src/lib/schema";
import { TRANSIT_META, transitHasDepart } from "../src/lib/transit";
import { categoryOf, priorityOf } from "../src/lib/tagOf";
import { waitOf } from "../src/lib/wait";

const dayStateOff = { late: {}, toggleLate: () => {} };

/** 每個項目的時間問題（沒有問題的項目不列出），判斷方式和畫面一樣 */
function problemsOf(view: DesignView, di: number): Map<string, string[]> {
    const day = view.days[di];
    const out = new Map<string, string[]>();
    const add = (id: string, text: string) => {
        const old = out.get(id) ?? [];
        if (!old.includes(text)) out.set(id, [...old, text]);
    };
    // 交通班次本身的延誤：項目的 time 是原定的時間，其他時間已經把延誤算進去
    for (const it of day.items) {
        if (!it.delayMin || !it.transit) continue;
        const meta = TRANSIT_META[it.transit.mode];
        const isArr = it.projected || it.transit.show === "arrive";
        const effect = isArr
            ? `${meta.arriveAction}，後面的行程已經跟著延後`
            : `${meta.departAction}，${meta.leadText}的時間已經跟著延後`;
        add(it.id, `${meta.label}延誤 ${it.delayMin} 分鐘，預計 ${addMin(it.time, it.delayMin)} ${effect}`);
    }
    // 含出發段的交通班次「+N」是比預定提前抵達的時間晚，不是班次延誤
    const leadMap = new Map(
        day.items
            .filter((it) => it.transit && !it.projected && transitHasDepart(it.transit) && it.warn)
            .map((it) => [it.id, { min: it.leadMin ?? 0, text: TRANSIT_META[it.transit!.mode].leadText }]),
    );
    for (const r of buildDay(day, () => () => {}, dayStateOff, di === view.days.length - 1).rows) {
        if (r.projected) continue;
        if (r.missed) add(r.id, `來不及：會晚 ${r.missBy} 分鐘到`);
        else if (r.tight) add(r.id, `勉強：會晚 ${r.missBy} 分鐘到，還在保留時間內`);
        else if (r.warn && leadMap.has(r.id)) {
            const lead = leadMap.get(r.id)!;
            add(r.id, `會比預定${lead.text}的時間晚 ${r.warn.replace("+", "")} 分鐘（預定提前 ${lead.min} 分鐘到）`);
        } else if (r.warn) add(r.id, `可能延後 ${r.warn.replace("+", "")} 分鐘`);
        if (r.travelKept) add(r.id, "前一個地點換過，手動設定的交通時間可能不正確");
    }
    return out;
}

/** 一段交通；沒有交通時間時，後面的時間是用 0 分鐘推算的，要讓 AI 知道 */
function travelOut(info: TravelInfo | undefined, meta: TravelMeta | undefined, raw: Travel | undefined, manual: boolean) {
    if (!info) return undefined;
    const known = info.minutes > 0;
    return {
        mode: info.mode,
        ...(known ? { minutes: info.minutes } : { unknown: meta?.reason ?? "沒有交通時間，後面的時間沒有把這段交通算進去" }),
        ...(info.depart ? { depart: info.depart } : {}),
        ...(meta?.arrive ? { arrive: meta.arrive } : {}),
        ...(manual ? { manual: true } : {}),
        ...(meta?.source === "estimate" ? { estimated: true } : {}),
        ...(raw?.steps?.length ? { steps: raw.steps } : {}),
    };
}

export function tripSummary(doc: TripDoc) {
    const view = docToDesignView(doc);
    const placeName = new Map(doc.places.map((p) => [p.id, p.name]));
    const { title, start, end, timezone, currency, dayStart, notes } = doc.trip;
    return {
        trip: { title, start, end, timezone, currency, dayStart, notes },
        members: doc.members.map((m) => m.name),
        stays: doc.stays.map((s) => ({ id: s.id, name: placeName.get(s.place), checkIn: s.checkIn, checkOut: s.checkOut })),
        days: doc.days.map((d, di) => {
            const v = view.days[di];
            const problems = problemsOf(view, di);
            return {
                day: di + 1,
                date: d.date,
                title: d.title,
                depart: v.depart,
                backAtHotel: v.backTime,
                items: v.items.map((it) => `${it.time}${it.delayMin ? `（延誤到 ${addMin(it.time, it.delayMin)}）` : ""}${it.end ? `-${it.end}` : ""} ${it.name}`),
                ...(problems.size ? { problems: problems.size } : {}),
            };
        }),
        poolCount: doc.pool.length,
    };
}

/** "2"、"D2" 或 "2027-03-02" → 第幾天（從 0 開始），找不到時是 -1 */
export function findDay(doc: TripDoc, day: string): number {
    const text = day.trim();
    const n = /^d?(\d{1,3})$/i.exec(text);
    if (n) return doc.days[Number(n[1]) - 1] ? Number(n[1]) - 1 : -1;
    return doc.days.findIndex((d) => d.date === text);
}

export function dayDetail(doc: TripDoc, di: number) {
    const view = docToDesignView(doc);
    const d = doc.days[di];
    const v = view.days[di];
    const places = new Map(doc.places.map((p) => [p.id, p]));
    const items = new Map(doc.days.flatMap((x) => x.items).map((it) => [it.id, it]));
    const problems = problemsOf(view, di);
    const back = v.back;
    return {
        day: di + 1,
        date: d.date,
        title: d.title,
        notes: d.notes,
        ...(v.start ? { startFrom: v.start } : {}),
        depart: v.depart,
        items: v.items.flatMap((it) => {
            const ownerDi = it.ownerDay ?? di;
            const raw = doc.days[ownerDi]?.items.find((x) => x.id === it.id);
            if (!raw) return [];
            // 複製出來的項目沒有自己的資料時，沿用原本項目的子行程和備案（和畫面一樣）
            const origin = raw.origin ? items.get(raw.origin) : undefined;
            const {
                id,
                place,
                title,
                stay,
                origin: _origin,
                start,
                end,
                endPinned,
                duration,
                queue,
                leadTime,
                travel,
                category: _category,
                priority: _priority,
                noCategory: _noCategory,
                noPriority: _noPriority,
                ...rest
            } = raw;
            const p: Place | undefined = place ? places.get(place) : undefined;
            return [{
                id,
                name: it.name,
                time: it.time,
                end: it.end || undefined,
                timeType: it.fixed ? "booked" : it.pinned ? "fixed" : "flexible",
                ...(endPinned ? { endFixed: true } : {}),
                ...(it.projected ? { projected: true, ownerDay: ownerDi } : {}),
                ...(it.crossDayNote ? { crossDayNote: it.crossDayNote } : {}),
                category: categoryOf(raw, origin, p),
                priority: priorityOf(raw, origin, p),
                duration: it.stayMin,
                queue: it.queueMin,
                leadTime: it.leadMin,
                problems: problems.get(id),
                travelToHere: travelOut(it.travel, it.travelMeta, travel, !!it.travelPinned),
                subs: origin?.subs,
                backups: origin?.backups,
                ...rest,
                place: p,
            }];
        }),
        ...(back
            ? {
                  back: {
                      name: back.name,
                      time: v.backTime,
                      travel: travelOut({ mode: back.mode, minutes: back.min ?? 0 }, back.travelMeta, d.back?.travel, !!back.travelPinned),
                      problems: problems.get("hotel-pm"),
                  },
              }
            : {}),
    };
}

export function poolList(doc: TripDoc) {
    const places = new Map(doc.places.map((p) => [p.id, p]));
    return doc.pool.map((raw) => {
        const {
            id,
            place,
            name,
            queue: _q,
            leadTime: _lt,
            category: _category,
            priority: _priority,
            noCategory: _noCategory,
            noPriority: _noPriority,
            ...entry
        } = raw;
        const p = place ? places.get(place) : undefined;
        const category = categoryOf(raw, p);
        const priority = priorityOf(raw, p);
        const wait = waitOf([raw], p);
        return {
            id,
            name: name ?? p?.name,
            ...(category !== undefined ? { category } : {}),
            ...(priority !== undefined ? { priority } : {}),
            ...(wait > 0 ? { queue: wait } : {}),
            ...entry,
            place: p,
        };
    });
}
