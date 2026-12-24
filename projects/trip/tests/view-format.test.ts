import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemEditorDraft } from "../src/design/itemPatch";
import type { Row } from "../src/design/timeline";

// 記錄範例行程在畫面上的內容（時間、小字、摘要、編輯表單），修改畫面格式時用來確認結果相同。
// 內容真的要改時，執行 npm test -w @toolbox/trip -- -u 更新記錄。

type Order = typeof import("../src/design/order.svelte");

let order: Order;
let timeline: typeof import("../src/design/timeline");
let itemPatch: typeof import("../src/design/itemPatch");

beforeEach(async () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    vi.resetModules();
    order = await import("../src/design/order.svelte");
    timeline = await import("../src/design/timeline");
    itemPatch = await import("../src/design/itemPatch");
    await order.initSession();
    await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
});

afterEach(() => {
    order.getStore()?.destroy();
    vi.unstubAllGlobals();
});

/** 一筆資料寫成一行，省略沒有內容的欄位 */
const line = (value: object) =>
    JSON.stringify(value, (_, v) => (v === undefined || v === false || v === "" || (Array.isArray(v) && !v.length) ? undefined : v));

const rowLine = ({ icon: _icon, travel: _travel, legs: _legs, onPick: _pick, onWarn, op: _op, tags, ...rest }: Row) =>
    line({ ...rest, tags: tags?.map((t) => t.label), canDelay: !!onWarn });

/** 子行程和備案的停留時間用編輯表單裡的分鐘數比較 */
const draftLine = (draft: ItemEditorDraft | null) =>
    draft &&
    line({
        ...draft,
        subs: draft.subs.map((s) => itemPatch.subToDraft(s)).map((s) => [s.start, s.name, s.duration, s.note, s.category, s.meet, s.via]),
        backups: draft.backups.map((b) => itemPatch.backupToDraft(b)).map((b) => [b.name, b.note, b.duration, b.category]),
    });

const idsOf = (di: number) => ["hotel-am", ...order.shownDays()[di].items.map((x) => x.id), "hotel-pm"];

function timelineOf(di: number, late: Record<string, boolean>) {
    const days = order.shownDays();
    const built = timeline.buildDay(days[di], () => () => {}, { late, toggleLate: () => {} }, di === days.length - 1);
    return {
        stats: timeline.statsOf(days[di], late).map((s) => `${s.label} ${s.text}${s.old ? `（原本 ${s.old}）` : ""}`),
        blocks: built.blocks.map((b) => [
            b.travel && line({ ...b.travel, icon: undefined, legs: b.travel.legs.map((l) => l.text) }),
            ...b.rows.map(rowLine),
        ]),
        extra: built.extra,
    };
}

describe("範例行程的畫面內容", () => {
    it("每天的行程表和摘要", () => {
        expect(order.shownDays().map((_, di) => timelineOf(di, {}))).toMatchSnapshot();
    });

    it("按下「+N」延後之後的行程表和摘要", () => {
        const days = order.shownDays();
        const late = Object.fromEntries(days.flatMap((d) => d.items.map((x) => [`${d.n}:${x.id}`, true])));
        expect(days.map((_, di) => timelineOf(di, late))).toMatchSnapshot();
    });

    it("行程資訊", () => {
        const days = order.shownDays();
        const details = days.map((d, di) => {
            const { extra } = timeline.buildDay(d, () => () => {}, { late: {}, toggleLate: () => {} }, di === days.length - 1);
            return idsOf(di).map((id) => {
                const sel = timeline.detailOf(d, extra, id, order.placeDetails());
                if (!sel) return null;
                const { subs, backups } = timeline.detailRows(sel);
                return [
                    line({ ...sel, tags: sel.tags.map((t) => t.label), subs: [], backups: [], info: sel.info.map((x) => [x.k, x.v]), notes: sel.notes.map((x) => [x.kind, x.text]) }),
                    ...subs.map(rowLine),
                    ...backups.map(rowLine),
                ];
            });
        });
        expect(details).toMatchSnapshot();
    });

    it("行程和交通的編輯表單", () => {
        const forms = order.shownDays().map((_, di) =>
            idsOf(di).map((id) => ({
                item: draftLine(order.draftForItem(di, id)),
                travel: line({ ...order.draftForTravel(di, id) }),
                travelDetail: line({ ...order.detailForTravel(di, id), iconName: undefined }),
            })),
        );
        expect(forms).toMatchSnapshot();
    });

    it("景點池，以及行程拖到景點池時的樣子", () => {
        expect(order.shownPlaces().map(rowLine)).toMatchSnapshot();
        const dragged = order.shownDays().flatMap((d, di) => d.items.map((x) => rowLine(order.poolRowOf(di, x.id)!)));
        expect(dragged).toMatchSnapshot();
    });
});
