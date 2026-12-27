// 拖曳時的模擬預覽：只在記憶體裡計算，不會寫入 Yjs 和 IndexedDB。
import type { Item as SchemaItem, TripDoc } from "../../lib/schema";
import type { Day } from "../types";
import { docToDesignView } from "../docAdapter";
import { docRef, dragging, session } from "./base.svelte";
import { travelCache, travelModes } from "./travelSync.svelte";
import { shownDays, shownPlaces } from "./view.svelte";
import type { PartKind } from "./items";
import { partRowsOf } from "./places";
import { buildPoolToDayItem } from "./pool";

function cloneDocForSim(doc: TripDoc, dayIndices: number[]): TripDoc {
    const wanted = new Set(dayIndices);
    return {
        ...doc,
        days: doc.days.map((d, i) =>
            wanted.has(i)
                ? { ...d, items: d.items.map((x) => ({ ...x })), ...(d.back ? { back: { ...d.back } } : {}) }
                : d,
        ),
    };
}

export function withoutItem(di: number, id: string): Day {
    const ref = docRef();
    if (!ref) return { n: `D${di + 1}`, label: "", count: 0, depart: "", items: [] };
    const simDoc = cloneDocForSim(ref.doc, [di]);
    simDoc.days[di].items = simDoc.days[di].items.filter((x) => x.id !== id);
    return docToDesignView(simDoc, { travelCache, travelModes, sim: true }).days[di];
}

export function previewDrop(src: number | "pool", id: string, dst: number | "pool", to: number, updateMap = true): string {
    if (dst === "pool") {
        if (updateMap) Object.assign(dragging, { day: -1, preview: null, id: "" });
        return src === "pool" ? "" : "放回景點池";
    }
    const ref = docRef();
    if (!ref) return "";
    const { doc } = ref;
    const beforeView = docToDesignView(doc, { travelCache, travelModes, sim: true }).days[dst];
    const before = beforeView?.items ?? [];

    const touched = src === "pool" ? [dst] : [src, dst];
    const simDoc = cloneDocForSim(doc, touched);
    let newItemId = id;

    if (src === "pool") {
        const entry = doc.pool.find((x) => x.id === id);
        if (entry) {
            newItemId = "add-preview";
            const built = buildPoolToDayItem(entry, newItemId, doc.places) as unknown as SchemaItem;
            const arr = simDoc.days[dst].items;
            arr.splice(Math.max(0, Math.min(to, arr.length)), 0, built);
        }
    } else if (src === dst) {
        const arr = simDoc.days[dst].items;
        const idx = arr.findIndex((x) => x.id === id);
        if (idx >= 0) {
            const [item] = arr.splice(idx, 1);
            arr.splice(Math.max(0, Math.min(to, arr.length)), 0, item);
        }
    } else {
        const srcArr = simDoc.days[src].items;
        const idx = srcArr.findIndex((x) => x.id === id);
        if (idx >= 0) {
            const [item] = srcArr.splice(idx, 1);
            const dstArr = simDoc.days[dst].items;
            dstArr.splice(Math.max(0, Math.min(to, dstArr.length)), 0, item);
        }
    }

    const simDay = docToDesignView(simDoc, { travelCache, travelModes, sim: true }).days[dst];
    if (updateMap) Object.assign(dragging, { day: dst, preview: simDay, id: newItemId });
    const after = simDay.items;
    const me = after.find((x) => x.id === newItemId);
    if (!me) return "";
    const placeOf = (x: { place?: string; name: string }) => x.place || x.name.replace(/^(入住|退房) /, "");
    const parts: string[] = [];
    if (src !== dst && before.some((x) => placeOf(x) === placeOf(me))) parts.push("這一天已有 " + placeOf(me));
    const late = after
        .filter((x) => x.warn && x.id !== newItemId && !before.some((b) => b.id === x.id && b.warn === x.warn))
        .map((x) => x.name + " 晚 " + x.warn!.slice(1) + " 分");
    if (late.length) parts.push(late.join("、"));
    if (me.warn) parts.push("晚 " + me.warn.slice(1) + " 分");
    return parts.join("\n");
}

/** 景點池的卡片拖到行程的子行程或備案上：地圖不顯示它，只在已經有同名的時候提示 */
export function previewPart(di: number, itemId: string, kind: PartKind, poolId: string): string {
    Object.assign(dragging, { day: -1, preview: null, id: "" });
    const doc = docRef()?.doc;
    const item = doc?.days[di]?.items.find((x) => x.id === itemId);
    const entry = doc?.pool.find((x) => x.id === poolId);
    if (!doc || !item || !entry) return "";
    const name = entry.name ?? doc.places.find((p) => p.id === entry.place)?.name;
    const rows = partRowsOf(doc, item)[kind === "sub" ? "subs" : "backups"] ?? [];
    return rows.some((x) => x.name === name) ? `已有 ${name}` : "";
}

export function keepItem(fn: () => string | void, id: string, inPool = false): string {
    const store = session.store;
    if (!store) return id;
    const got = fn() || id;
    const ok = inPool ? shownPlaces().some((c) => c.id === got) : shownDays().some((d) => d.items.some((x) => x.id === got));
    if (ok) return got;
    store.undo();
    return id;
}

export function endDragPreview(): void {
    Object.assign(dragging, { day: -1, preview: null, id: "", lift: null });
}
