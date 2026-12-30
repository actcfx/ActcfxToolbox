// 將舊資料中一般行程的 clear（結束後行程）折疊成停留時間（duration）與子行程（subs）。
// 交通班次（transit）與住宿自動項目（kind）不折疊；折疊後若時間超過 29:59 或總長超過上限則保留原狀。
import * as Y from "yjs";
import type { ClearActivity, Item, Place, SubItem, TripDoc } from "./schema";
import { parseTime } from "./time";
import { list, patchYMap, rootMap, toPlain } from "./ydoc";

export const MAX_LATE_MIN = 29 * 60 + 59;
export const MAX_DURATION = 24 * 60 * 3;
export const CLEAR_SUB_PREFIX = "sub-clear-";
export const DEFAULT_DURATION = 60;

interface FoldPatch {
    subs?: SubItem[];
    duration?: number;
    end?: string;
    actualEnd?: string;
    dropClear: true;
}

function shiftLateTime(t: string, add: number): string | null {
    const m = parseTime(t);
    if (m === undefined) return null;
    const next = m + add;
    if (next < 0 || next > MAX_LATE_MIN) return null;
    const h = Math.floor(next / 60);
    const min = next % 60;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function hasDuplicateClearSubs(subs: SubItem[] | undefined): boolean {
    if (!subs?.length) return false;
    const seen = new Set<string>();
    for (const s of subs) {
        if (!s.id.startsWith(CLEAR_SUB_PREFIX)) continue;
        if (seen.has(s.id)) return true;
        seen.add(s.id);
    }
    return false;
}

function dedupClearSubs(subs: SubItem[]): SubItem[] {
    const seen = new Set<string>();
    const out: SubItem[] = [];
    for (const s of subs) {
        if (s.id.startsWith(CLEAR_SUB_PREFIX)) {
            if (seen.has(s.id)) continue;
            seen.add(s.id);
        }
        out.push({ ...s });
    }
    return out;
}

function appendOrUpdateClearSub(baseSubs: SubItem[], itemId: string, clear: ClearActivity): SubItem[] {
    const subs = dedupClearSubs(baseSubs);
    const baseId = `${CLEAR_SUB_PREFIX}${itemId}`;
    const existing = subs.find((s) => (s.id === baseId || s.id.startsWith(`${baseId}-`)) && s.name === clear.name);
    if (existing) {
        existing.duration = (existing.duration ?? 0) + clear.minutes;
        return subs;
    }
    const used = new Set(subs.map((s) => s.id));
    let chosenId = baseId;
    let n = 2;
    while (used.has(chosenId)) {
        chosenId = `${baseId}-${n++}`;
    }
    subs.push({ id: chosenId, name: clear.name, duration: clear.minutes });
    return subs;
}

function buildLookups(doc: Pick<TripDoc, "places" | "days">): {
    placeById: Map<string, Place>;
    rawById: Map<string, Item>;
} {
    const placeById = new Map((doc.places ?? []).map((p) => [p.id, p]));
    const rawById = new Map<string, Item>();
    for (const d of doc.days ?? []) {
        for (const it of d.items ?? []) {
            rawById.set(it.id, it);
        }
    }
    return { placeById, rawById };
}

function computeItemFold(item: Item, rawById: Map<string, Item>, placeById: Map<string, Place>): FoldPatch | null {
    if (!item.clear || item.transit || item.kind) return null;
    if (item.clear.minutes <= 0) return { dropClear: true };

    const origin = item.origin ? rawById.get(item.origin) : undefined;
    const place = item.place ? placeById.get(item.place) : undefined;
    const baseDur = item.duration ?? origin?.duration ?? place?.duration ?? DEFAULT_DURATION;
    const nextDur = baseDur + item.clear.minutes;
    if (nextDur > MAX_DURATION) return null;

    let nextEnd: string | undefined;
    if (item.end !== undefined) {
        const shifted = shiftLateTime(item.end, item.clear.minutes);
        if (shifted === null) return null;
        nextEnd = shifted;
    }

    let nextActualEnd: string | undefined;
    if (item.actualEnd !== undefined) {
        const shifted = shiftLateTime(item.actualEnd, item.clear.minutes);
        if (shifted === null) return null;
        nextActualEnd = shifted;
    }

    const baseSubs = item.subs ?? origin?.subs ?? [];
    const nextSubs = appendOrUpdateClearSub(baseSubs, item.id, item.clear);
    return {
        subs: nextSubs,
        duration: nextDur,
        ...(nextEnd !== undefined ? { end: nextEnd } : {}),
        ...(nextActualEnd !== undefined ? { actualEnd: nextActualEnd } : {}),
        dropClear: true,
    };
}

/** 純函式：折疊一般項目的 clear 並去除重複的 sub-clear-* 子行程，不修改原物件。 */
export function foldClear(doc: TripDoc): TripDoc {
    const { placeById, rawById } = buildLookups(doc);
    const patches = new Map<string, FoldPatch>();
    const foldedOrigins = new Set<string>();
    let hasDup = false;

    for (const d of doc.days) {
        for (const it of d.items) {
            if (hasDuplicateClearSubs(it.subs)) hasDup = true;
            const patch = computeItemFold(it, rawById, placeById);
            if (patch) {
                patches.set(it.id, patch);
                if (patch.subs !== undefined || patch.duration !== undefined) {
                    foldedOrigins.add(it.id);
                }
            }
        }
    }

    if (patches.size === 0 && !hasDup) return doc;

    const days = doc.days.map((d) => {
        let dayChanged = false;
        const items = d.items.map((it) => {
            const patch = patches.get(it.id);
            if (patch) {
                dayChanged = true;
                const { clear: _removed, ...rest } = it;
                const next: Item = { ...rest };
                if (patch.subs !== undefined) next.subs = patch.subs;
                if (patch.duration !== undefined) next.duration = patch.duration;
                if (patch.end !== undefined) next.end = patch.end;
                if (patch.actualEnd !== undefined) next.actualEnd = patch.actualEnd;
                return next;
            }

            let next: Item | null = null;
            if (it.origin && foldedOrigins.has(it.origin) && !it.transit && !it.kind) {
                const preOrigin = rawById.get(it.origin);
                const place = it.place ? placeById.get(it.place) : undefined;
                if (it.duration === undefined) {
                    next = next ?? { ...it };
                    next.duration = preOrigin?.duration ?? place?.duration ?? DEFAULT_DURATION;
                }
                if (it.subs === undefined) {
                    next = next ?? { ...it };
                    next.subs = preOrigin?.subs ? dedupClearSubs(preOrigin.subs) : [];
                }
            }
            if (hasDuplicateClearSubs(it.subs)) {
                next = next ?? { ...it };
                next.subs = dedupClearSubs(it.subs!);
            }
            if (next) {
                dayChanged = true;
                return next;
            }
            return it;
        });
        return dayChanged ? { ...d, items } : d;
    });

    return { ...doc, days };
}

/** 在現有的 Yjs transaction 內、套用修改前，把項目的 clear 折疊並寫回文件（同時將來源舊值固定到複製項目）。 */
export function writeFold(doc: Y.Doc, itemMap: Y.Map<unknown>): boolean {
    const rawItem = itemMap.toJSON() as Partial<Item>;
    if (!rawItem.clear && !hasDuplicateClearSubs(rawItem.subs)) return false;

    const plain = toPlain(doc);
    const { placeById, rawById } = buildLookups({ places: plain.places ?? [], days: plain.days ?? [] });
    const patch = typeof rawItem.id === "string" && rawItem.id
        ? computeItemFold(rawItem as Item, rawById, placeById)
        : null;

    if (!patch) {
        if (rawItem.subs && hasDuplicateClearSubs(rawItem.subs)) {
            patchYMap(itemMap, { subs: dedupClearSubs(rawItem.subs) });
            return true;
        }
        return false;
    }

    if (patch.subs !== undefined || patch.duration !== undefined) {
        const preOrigin = rawById.get(rawItem.id!);
        const daysArr = rootMap(doc).get("days");
        if (daysArr instanceof Y.Array) {
            for (const dayMap of daysArr) {
                if (!(dayMap instanceof Y.Map)) continue;
                const itemsArr = dayMap.get("items");
                if (!(itemsArr instanceof Y.Array)) continue;
                for (const m of itemsArr) {
                    if (!(m instanceof Y.Map) || m === itemMap) continue;
                    if (m.get("origin") !== rawItem.id || m.get("transit") || m.get("kind")) continue;
                    const copyPatch: Record<string, unknown> = {};
                    if (m.get("duration") === undefined) {
                        const copyPlaceId = m.get("place") as string | undefined;
                        const copyPlace = copyPlaceId ? placeById.get(copyPlaceId) : undefined;
                        copyPatch.duration = preOrigin?.duration ?? copyPlace?.duration ?? DEFAULT_DURATION;
                    }
                    if (m.get("subs") === undefined) {
                        copyPatch.subs = preOrigin?.subs ? dedupClearSubs(preOrigin.subs) : [];
                    }
                    if (Object.keys(copyPatch).length > 0) {
                        patchYMap(m, copyPatch);
                    }
                }
            }
        }
    }

    const yPatch: Record<string, unknown> = { clear: null };
    if (patch.subs !== undefined) yPatch.subs = patch.subs;
    if (patch.duration !== undefined) yPatch.duration = patch.duration;
    if (patch.end !== undefined) yPatch.end = patch.end;
    if (patch.actualEnd !== undefined) yPatch.actualEnd = patch.actualEnd;
    patchYMap(itemMap, yPatch);
    return true;
}
