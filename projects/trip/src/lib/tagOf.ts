// 分類與優先度的讀取優先順序（項目本身 > 複製來源 > 地點），以及判斷要不要寫入 noCategory / noPriority。
import type { Place } from "./schema";

type Category = NonNullable<Place["category"]>;
type Priority = NonNullable<Place["priority"]>;

export interface TagSource {
    category?: Category;
    priority?: Priority;
    noCategory?: boolean;
    noPriority?: boolean;
}

/** 依序找第一個有效的分類；遇到自己的 category 優先（即使舊資料殘留 noCategory: true），遇到 noCategory: true 就停止往下找。 */
export function categoryOf(...sources: (TagSource | undefined)[]): Category | undefined {
    for (const s of sources) {
        if (!s) continue;
        if (s.category) return s.category;
        if (s.noCategory) return undefined;
    }
    return undefined;
}

/** 依序找第一個有效的優先度；遇到自己的 priority 優先（即使舊資料殘留 noPriority: true），遇到 noPriority: true 就停止往下找。 */
export function priorityOf(...sources: (TagSource | undefined)[]): Priority | undefined {
    for (const s of sources) {
        if (!s) continue;
        if (s.priority) return s.priority;
        if (s.noPriority) return undefined;
    }
    return undefined;
}

/** 寫入分類或優先度時，決定要存的值與對應的 no* 旗標（null 表示刪除欄位）。 */
export function resolveNoTagFlag<T extends string>(opts: {
    chosen: T | null | undefined;
    fallback: T | undefined;
    samePlace: boolean;
    shown: T | undefined;
    incomingPlaceHasTag: boolean;
}): { value: T | null; noFlag: true | null } {
    if (opts.chosen) {
        return { value: opts.chosen, noFlag: null };
    }
    const suppress = Boolean(opts.fallback) && (opts.samePlace || opts.shown !== undefined || opts.incomingPlaceHasTag);
    return { value: null, noFlag: suppress ? true : null };
}
