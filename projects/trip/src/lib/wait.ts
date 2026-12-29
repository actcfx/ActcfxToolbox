import type { Transit } from "./schema";

export type WaitFields = { queue?: number; leadTime?: number };

const firstMinutes = (key: keyof WaitFields, ...sources: (WaitFields | undefined)[]): number => {
    for (const s of sources) {
        const v = s?.[key];
        if (v !== undefined) return Math.max(0, Math.round(v));
    }
    return 0;
};

/** 一般行程和景點池的等候時間：queue 和 leadTime 各自取第一筆有填的值再相加；地點的 leadTime 只給交通班次使用（D8） */
export function waitOf(sources: (WaitFields | undefined)[], place?: WaitFields): number {
    return firstMinutes("queue", ...sources, place) + firstMinutes("leadTime", ...sources);
}

/** 寫入等候時間時兩個欄位一起存，舊的提前抵達才不會再加一次 */
export function waitPatch(minutes: number): { queue: number; leadTime: 0 } {
    return { queue: Math.max(0, Math.round(minutes)), leadTime: 0 };
}

/** 行程與提醒「要早多久到」：入住／退房為 0；含出發段的交通班次用 leadTime（可沿用機場／車站預設值）；一般行程用 waitOf */
export function beforeMinutes(
    item: WaitFields & { transit?: Pick<Transit, "show">; kind?: "checkin" | "checkout" },
    origin?: WaitFields,
    place?: WaitFields,
): number {
    if (item.kind) return 0;
    if (item.transit) {
        return item.transit.show === "depart" || item.transit.show === "both" ? firstMinutes("leadTime", item, origin, place) : 0;
    }
    return waitOf([item, origin], place);
}
