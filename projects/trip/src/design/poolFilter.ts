import type { FilterOption } from "@toolbox/shared/ui";
import { catTag, days, details, placeInfo, priorityTag, type Detail } from "./sample";
import type { Row } from "./timeline";

export const UNTAGGED_VALUE = "__untagged__";
export const UNTAGGED_BG = "color-mix(in srgb, var(--sub-press), var(--tint-ink) 14%)";

export interface PoolTagDef {
    value: string;
    label: string;
    bg: string;
}

export const POOL_TAG_DEFS: PoolTagDef[] = [
    { value: "景點", label: "景點", bg: catTag["景點"] },
    { value: "美食", label: "美食", bg: catTag["美食"] },
    { value: "購物", label: "購物", bg: catTag["購物"] },
    { value: "其他", label: "其他", bg: catTag["其他"] },
    { value: "必去", label: "必去", bg: priorityTag["必去"] },
    { value: "想去", label: "想去", bg: priorityTag["想去"] },
    { value: UNTAGGED_VALUE, label: "無標籤", bg: UNTAGGED_BG },
];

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

/** Match a single pool row against selected tag values (OR union). */
export function matchesPoolTags(row: Pick<Row, "tags">, selected: string[]): boolean {
    if (selected.length === 0) return true;
    return selected.some((v) =>
        v === UNTAGGED_VALUE
            ? row.tags.length === 0
            : row.tags.some((t) => t.label === v),
    );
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

/** Filter pool rows by both selected tags and search query. */
export function filterPoolRows<T extends Pick<Row, "name" | "place" | "meta" | "tags">>(
    rows: T[],
    selected: string[],
    query = "",
): T[] {
    const hasQuery = query.trim().length > 0;
    if (selected.length === 0 && !hasQuery) return rows;
    return rows.filter(
        (r) => matchesPoolTags(r, selected) && matchesPoolQuery(r, query),
    );
}

/** Build FilterGroup options for all categories, priorities, and untagged items with live counts. */
export function buildPoolFilterOptions(
    rows: Pick<Row, "name" | "place" | "meta" | "tags">[],
    query = "",
): FilterOption[] {
    const matched = query.trim()
        ? rows.filter((r) => matchesPoolQuery(r, query))
        : rows;
    return POOL_TAG_DEFS.map((def) => ({
        value: def.value,
        label: def.label,
        bg: def.bg,
        count: matched.filter((r) => matchesPoolTags(r, [def.value])).length,
    }));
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
