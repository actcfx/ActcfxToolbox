import type { FilterOption } from "@toolbox/shared/ui";
import { catTag, days, details, placeInfo, priorityTag, type Detail } from "./sample";
import type { Row } from "./timeline";

/** Option for places without a tag of that group (same label as "無" in ItemEditor). */
export const NONE_VALUE = "__none__";

/** Selected tags of the two pool filter groups: 分類 (cat) and 優先度 (pri). Empty means "全部". */
export interface PoolFilter {
    cat: string[];
    pri: string[];
}

const POOL_TAGS: Record<keyof PoolFilter, Record<string, string>> = { cat: catTag, pri: priorityTag };

function optionsOf(tags: Record<string, string>): FilterOption[] {
    return [
        ...Object.entries(tags).map(([label, bg]) => ({ value: label, label, bg })),
        { value: NONE_VALUE, label: "無", bg: "var(--tag-none)" },
    ];
}

/** FilterGroup options of both groups. */
export const poolFilterOptions: Record<keyof PoolFilter, FilterOption[]> = { cat: optionsOf(catTag), pri: optionsOf(priorityTag) };

const detailByPlace: Record<string, Detail> = (() => {
    const out: Record<string, Detail> = { ...placeInfo };
    for (const d of days) {
        for (const it of d.items) {
            const det = it.detail ?? details[it.id];
            const key = it.place || it.name;
            if (det && !(key in out)) out[key] = det;
        }
    }
    return out;
})();

function detailTexts(placeName: string): string[] {
    const det = details[placeName] ?? detailByPlace[placeName];
    if (!det) return [];
    const texts: string[] = [];
    for (const pair of det.info) texts.push(pair[0], pair[1]);
    for (const pair of det.tips) texts.push(pair[1]);
    for (const triple of det.more) texts.push(triple[1], triple[2]);
    return texts;
}

/** Match a pool row against the selected tags of one group (OR within the group). */
export function matchesPoolGroup(row: Pick<Row, "tags">, group: keyof PoolFilter, selected: string[]): boolean {
    if (selected.length === 0) return true;
    const own = row.tags.filter((t) => t.label in POOL_TAGS[group]);
    return selected.some((v) => (v === NONE_VALUE ? own.length === 0 : own.some((t) => t.label === v)));
}

/** Match a pool row against a search query across name, metadata, tags, and detail fields. */
export function matchesPoolQuery(
    row: Pick<Row, "name" | "place" | "meta" | "tags">,
    query: string,
): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const fields = [
        row.name,
        row.place,
        ...row.meta,
        ...row.tags.map((t) => t.label),
        ...detailTexts(row.place),
    ];
    return fields.some((f) => f.toLowerCase().includes(q));
}

/** Filter pool rows: a row must match both tag groups and the search query. */
export function filterPoolRows<T extends Pick<Row, "name" | "place" | "meta" | "tags">>(
    rows: T[],
    filter: PoolFilter,
    query = "",
): T[] {
    if (filter.cat.length === 0 && filter.pri.length === 0 && !query.trim()) return rows;
    return rows.filter(
        (r) => matchesPoolGroup(r, "cat", filter.cat) && matchesPoolGroup(r, "pri", filter.pri) && matchesPoolQuery(r, query),
    );
}

/** Map a drop index within a filtered pool list back to an insertion index in the full pool. */
export function mapFilteredPoolIndex(
    allRows: Pick<Row, "id">[],
    visibleRows: Pick<Row, "id">[],
    dragId: string,
    visibleTo: number,
): number {
    const remainingVisible = visibleRows.filter((r) => r.id !== dragId);
    const remainingAll = allRows.filter((r) => r.id !== dragId);
    if (visibleTo <= 0) {
        if (remainingVisible.length === 0) return remainingAll.length;
        const firstIdx = remainingAll.findIndex((r) => r.id === remainingVisible[0].id);
        return firstIdx === -1 ? 0 : firstIdx;
    }
    if (visibleTo < remainingVisible.length) {
        const anchor = remainingVisible[visibleTo];
        const idx = remainingAll.findIndex((r) => r.id === anchor.id);
        return idx === -1 ? remainingAll.length : idx;
    }
    if (remainingVisible.length === 0) return remainingAll.length;
    const last = remainingVisible[remainingVisible.length - 1];
    const lastIdx = remainingAll.findIndex((r) => r.id === last.id);
    return lastIdx === -1 ? remainingAll.length : lastIdx + 1;
}
