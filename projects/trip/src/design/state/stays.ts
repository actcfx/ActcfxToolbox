// 住宿的新增、修改和刪除。每次操作都是單一 transaction，復原一次就會完整還原；文件的修改在 stayOps.ts。
import { applyCreateStayInDoc, applyDeleteStayInDoc, applyUpdateStayInDoc, type StayMutationResult } from "../stayOps";
import { stayEmptyDraft, type StayEditorDraft, type StayEditorResult } from "../stayPatch";
import { docRef, nextId } from "./base.svelte";
import { clearEdgeCache, clearEdgesForPlace, syncTravels } from "./travelSync.svelte";

export function draftForStayCreate(di: number): StayEditorDraft {
    return stayEmptyDraft(docRef()?.doc.days ?? [], di);
}

/** 執行住宿的修改，再清除受影響的交通快取並重新查詢 */
function change(label: string, apply: (ydoc: Parameters<typeof applyDeleteStayInDoc>[0]) => StayMutationResult | null): string {
    const ref = docRef();
    if (!ref) return "";
    const { store } = ref;
    const out: { res: StayMutationResult | null } = { res: null };
    store.transact(label, () => {
        out.res = apply(store.doc);
    });
    if (!out.res) return "";
    for (const name of out.res.hotelNamesToClear) clearEdgesForPlace(name);
    for (const [from, to] of out.res.pairsToClear) clearEdgeCache(from, to);
    for (const di of out.res.touchedDays) syncTravels(di);
    return out.res.stayId;
}

export function createStay(res: StayEditorResult): string {
    return change(`新增飯店「${res.name.trim()}」`, (ydoc) => applyCreateStayInDoc(ydoc, res, nextId));
}

export function updateStay(stayId: string, res: StayEditorResult): void {
    change(`修改飯店「${res.name.trim()}」`, (ydoc) => applyUpdateStayInDoc(ydoc, stayId, res, nextId));
}

export function deleteStay(stayId: string): void {
    const doc = docRef()?.doc;
    const stay = doc?.stays.find((s) => s.id === stayId);
    if (!doc || !stay) return;
    const name = doc.places.find((p) => p.id === stay.place)?.name || "飯店";
    change(`刪除飯店「${name}」`, (ydoc) => applyDeleteStayInDoc(ydoc, stayId));
}
