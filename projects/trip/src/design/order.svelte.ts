// 拖移後的順序、刪掉的行程和景點（模板：只存在這台裝置的記憶體）。電腦和手機共用，換版面時也留著。
import { days, details, pool, type Day, type Item } from "./sample";
import { addMin, poolRow, poolRows, toMin, travelMin, type Row } from "./timeline";
import { estimateTravel, fetchTravel, travelKey } from "./travel";

type Place = [string, string, string, string, string];
type PoolEntry = { id: string; place: Place };

let uid = 0;
const nextId = (prefix: string) => `${prefix}-${++uid}-${Date.now().toString(36)}`;

export const order = $state({
    // 刪掉的行程，key 是「D1:id」
    removed: [] as string[],
    // 每一天可以拖的行程 id 的順序（班機也可以拖；時間固定）
    seq: {} as Record<string, string[]>,
    // 從景點池拖進來、從別天移過來或複製的行程（每一天一份）
    added: {} as Record<string, Item[]>,
    // 刪掉的景點、景點池的順序、從行程拖回或複製到景點池的地點
    removedPlaces: [] as string[],
    placeOrder: [] as string[],
    extraPlaces: [] as PoolEntry[],
    // 交通旁邊的提示：按「保留」的（travelKept 的值，不再提示）、按「重新計算」的（行程 id，之後跟著重新計算）
    keptOk: [] as string[],
    travelAuto: [] as string[],
});

// 計算用的狀態：平常就是 order；預覽放下去的結果時（previewDrop）換成一份複本，改了也不會影響畫面
let S: typeof order = order;

// 交通時間非同步查詢快取與等待中狀態（供串接 Google Maps API 時顯示「計算中」）
const travelCache = $state<Record<string, string>>({});
const travelPending = $state<Record<string, boolean>>({});
const inflight = new Set<string>();

function requestTravel(from: string, to: string, di: number) {
    if (!from || !to || from === to) return;
    const k = travelKey(from, to);
    if (k in travelCache || inflight.has(k)) return;
    inflight.add(k);
    travelPending[k] = true;
    fetchTravel(from, to)
        .then((val) => {
            travelCache[k] = val;
            delete travelPending[k];
            inflight.delete(k);
            syncTravels(di);
        })
        .catch(() => {
            delete travelPending[k];
            inflight.delete(k);
        });
}

function orderedItems(d: Day): Item[] {
    const added = S.added[d.n] ?? [];
    // 加入的行程放在出發的班機前面（班機是一天最後一個）
    const dep = d.items.findIndex((it) => it.flight === "depart");
    const base = dep === -1 ? [...d.items, ...added] : [...d.items.slice(0, dep), ...added, ...d.items.slice(dep)];
    let list = base.filter((it) => !S.removed.includes(d.n + ":" + it.id));
    const o = S.seq[d.n];
    if (o) {
        const byId = new Map(list.map((it) => [it.id, it]));
        list = [...o.map((id) => byId.get(id)).filter((it) => !!it), ...list.filter((it) => !o.includes(it.id))];
    }
    return list;
}

// 掃描某一天尚未削減前與預估削減後新增的移動邊，一次併發查詢未快取的交通時間
function syncTravels(di: number) {
    const d = days[di];
    if (!d) return;
    const orig = new Map(d.items.map((it, i) => [it.id, i ? d.items[i - 1].id : ""]));
    const origLast = d.items[d.items.length - 1];
    const collect = (items: Item[]) => {
        let prevPlace = d.start?.name ?? "";
        let prevKept = "";
        for (const it of items) {
            if (it.cut) continue;
            const place = placeOf(it);
            if (orig.get(it.id) !== prevKept && !travelPinned(it) && prevPlace && prevPlace !== place) {
                requestTravel(prevPlace, place, di);
            }
            prevPlace = place;
            prevKept = it.id;
        }
        const last = items.filter((it) => !it.cut).pop();
        if (d.back && last && origLast && last.id !== origLast.id) {
            const p = placeOf(last);
            if (p && p !== d.back.name) requestTravel(p, d.back.name, di);
        }
    };
    collect(orderedItems(d));
    collect(arrange(d, true).items);
}

function maybeSync(di: number) {
    if (S === order) syncTravels(di);
}

const durMin = (t?: string) => travelMin(t || "");
const placeOf = (it: Item) => it.place || it.name.replace(/^(入住|退房) /, "");
// 一個行程結束的時間（包括結束後的附屬行程，例如「入關 1 小時」）
const endOf = (it: Item) => {
    const end = it.end || it.time;
    return it.clear && !it.clearCut && end ? addMin(end, durMin(it.clear)) : end;
};
const detailOfItem = (it: { id: string; origin?: string }) => details[it.id] || (it.origin ? details[it.origin] : undefined);
// 必去、想去（類別後面的優先度，例如「景點・必去」）；沒有就是空的
const priOf = (it: Item) => ((detailOfItem(it)?.cat ?? it.cat ?? "").split("・")[1] || "");
// 停留多久：標籤裡的「停留 1 小時 30 分」，沒寫就照原本的長度
const stayOf = (it: Item) => travelMin((it.tag.match(/停留 ([^・]+)/) || [])[1] || "") || (it.time && it.end ? toMin(it.end) - toMin(it.time) : 0);
const queueOf = (it: Item) => Number((it.tag.match(/排隊 (\d+) 分/) || [])[1] || 0);
const travelPinned = (it: Item) => !!it.travelPinned && !S.travelAuto.includes(it.id);

// 一天的行程照拖移後的順序排（包括從景點池拖進來、從別天移過來的，去掉刪掉的），再重新計算交通和時間：
//   從第一個改變的地方（前一個行程換了）開始往後算；前面沒改變的都照原本的
//   交通：前一個地點換了就從快取或非同步查詢取得（sim 為拖移預覽，一律同步估算；尚未查回時標記 travelLoading / timeLoading）；
//         手動調整過的（travelPinned）維持原本的，並標 travelKept（交通旁邊出現提示）
//   時間：彈性行程 = 前一個結束 + 交通 + 提前到 + 排隊，停留的長度不變；
//         預定（fixed）和手動調整過的（pinned）時間固定；趕不上時照順序砍掉行程（見下面），還是趕不上就標「+N」（晚到）
//   晚上回飯店的時間也跟著最後一個行程改
export function arrange(d: Day, sim = S !== order): Day {
    const list = orderedItems(d);
    // 原本每個行程的前一個是誰：和現在的比，不一樣（或是加進來的）就是改變了
    const prevOf = new Map(d.items.map((it, i) => [it.id, i ? d.items[i - 1].id : ""]));
    const prevId = (i: number) => (i ? list[i - 1].id : "");
    const from = list.findIndex((it, i) => prevOf.get(it.id) !== prevId(i));
    const lastChanged = list[list.length - 1]?.id !== d.items[d.items.length - 1]?.id;
    if (from === -1 && !lastChanged) return { ...d, items: list };

    // 從哪裡開始重新計算（趕不上固定行程時，會往前到上一個固定行程後面，那一段的行程都可能要砍）
    let start = from === -1 ? list.length : from;
    // 早上從飯店出發（退房要再加 15 分）
    const checkout = !!d.start && (!d.back || d.back.name !== d.start.name);
    const fixedAt = (it: Item) => it.fixed || !!it.pinned || !!it.flight;

    // 照目前要砍掉的（cut）算一次：回傳結果和趕不上的固定行程（位置）
    const run = (cut: Set<string>) => {
        const out = list.slice();
        const late: number[] = [];
        let prevEnd = start > 0 ? endOf(out[start - 1]) : d.start ? addMin(d.start.time, checkout ? 15 : 0) : "";
        let prevPlace = start > 0 ? placeOf(out[start - 1]) : (d.start?.name ?? "");
        let prevKept = start > 0 ? out[start - 1].id : "";
        let dirtyTime = start > 0 ? !!out[start - 1].timeLoading : false;
        for (let j = start; j < out.length; j++) {
            const it = out[j];
            if (cut.has(it.id)) {
                // 砍掉的行程：字變灰、不算時間，也沒有交通（下一個行程從前一個沒砍掉的地方出發）
                out[j] = { ...it, cut: true, time: "", end: "", travel: "", legs: undefined, warn: undefined, travelLoading: false, timeLoading: false };
                continue;
            }
            const place = placeOf(it);
            let next: Item = it;
            let loadingTravel = false;
            // 交通：前一個（沒砍掉的）換了才重新計算
            if (prevOf.get(it.id) !== prevKept) {
                if (travelPinned(it)) {
                    const key = d.n + ":" + it.id + ":" + prevKept;
                    next = { ...next, travelKept: S.keptOk.includes(key) ? "" : key };
                } else if (!prevPlace || prevPlace === place) {
                    next = { ...next, travel: "", legs: undefined, travelPinned: false };
                } else {
                    const k = travelKey(prevPlace, place);
                    if (sim) {
                        next = { ...next, travel: travelCache[k] ?? (estimateTravel(prevPlace, place) || it.travel), legs: undefined, travelPinned: false };
                    } else if (k in travelCache) {
                        next = { ...next, travel: travelCache[k] || it.travel, legs: undefined, travelPinned: false };
                    } else if (travelPending[k]) {
                        loadingTravel = true;
                        next = { ...next, travel: "", legs: undefined, travelPinned: false, travelLoading: true };
                    } else {
                        next = { ...next, travel: estimateTravel(prevPlace, place) || it.travel, legs: undefined, travelPinned: false };
                    }
                }
            }
            const leadCut = cut.has(it.id + ":lead");
            const clearCut = cut.has(it.id + ":clear");
            if (leadCut || clearCut) next = { ...next, leadCut, clearCut };
            const tr = travelMin((next.travel || "").split("・")[0]);
            const lead = (leadCut ? 0 : durMin(it.lead)) + queueOf(it);
            if (it.flight === "arrive") {
                // 降落時間固定
                dirtyTime = false;
            } else if (fixedAt(it)) {
                // 時間固定：前面有計算中的交通時暫不判定是否晚到，待取得路線時間後再判斷
                if (loadingTravel || dirtyTime) {
                    next = { ...next, warn: undefined, timeLoading: false };
                } else {
                    const by = prevEnd ? toMin(prevEnd) + tr + lead - toMin(it.time) : 0;
                    if (by > 0) late.push(j);
                    next = { ...next, warn: by > 0 ? "+" + by : undefined, timeLoading: false };
                }
                dirtyTime = false;
            } else if (loadingTravel || dirtyTime) {
                dirtyTime = true;
                next = { ...next, timeLoading: true, warn: undefined };
            } else if (prevEnd) {
                const t = addMin(prevEnd, tr + lead);
                const len = stayOf(it);
                next = { ...next, time: t, end: len ? addMin(t, len) : "", warn: undefined, timeLoading: false };
            }
            out[j] = next;
            prevEnd = endOf(next) || prevEnd;
            prevPlace = place;
            prevKept = it.id;
        }
        return { out, late };
    };

    // 來不及銜接後面的固定行程：一個一個砍掉，直到趕得上（或沒有可以砍的，就標「+N」）
    //   先砍附屬行程（前面的提前到、後面的附屬行程；班機的提前到機場不砍），再砍沒有想去、必去的行程，再砍想去的；必去的不砍
    //   同一種的先砍離固定行程近的（後面的）
    const cut = new Set<string>();
    let res = run(cut);
    for (let guard = 0; guard < 60 && res.late.length; guard++) {
        let picked = "";
        for (const f of res.late) {
            // 這一段：上一個固定行程（或一天的開始）到趕不上的固定行程之間
            let s0 = f - 1;
            while (s0 >= 0 && !fixedAt(list[s0])) s0--;
            if (s0 + 1 < start) {
                start = s0 + 1;
                res = run(cut);
            }
            const seg = list.slice(s0 + 1, f).filter((x) => !cut.has(x.id)).reverse();
            const fx = list[f];
            const subs = [
                ...(fx.lead && !fx.flight && !cut.has(fx.id + ":lead") ? [fx.id + ":lead"] : []),
                ...seg.flatMap((x) => [x.clear && !cut.has(x.id + ":clear") ? x.id + ":clear" : "", x.lead && !cut.has(x.id + ":lead") ? x.id + ":lead" : ""]),
            ].filter(Boolean);
            const cands = [...subs, ...seg.filter((x) => priOf(x) === "").map((x) => x.id), ...seg.filter((x) => priOf(x) === "想去").map((x) => x.id)];
            if (cands.length) {
                picked = cands[0];
                break;
            }
        }
        if (!picked) break;
        cut.add(picked);
        res = run(cut);
    }
    // 砍太多了就放回來：後來砍掉整個行程後，前面先砍的附屬行程可能不用砍了。從後面砍的（比較重要的）開始試，放回來還趕得上就放回來
    const lateKey = (r: typeof res) => r.late.join(",");
    for (const c of [...cut].reverse()) {
        cut.delete(c);
        const r = run(cut);
        if (lateKey(r) === lateKey(res)) res = r;
        else cut.add(c);
    }
    const out = res.out;
    // 晚上回飯店：最後一個行程結束 + 交通（最後一個沒換就照原本的交通時間；尚未取得前先維持原時間並標記計算中）
    let times = d.times;
    let backLoading = false;
    let backTimeLoading = false;
    const back = (d.times.match(/(\d{1,2}:\d{2}) 回飯店/) || [])[1];
    const last = out.filter((it) => !it.cut).pop();
    const origLast = d.items[d.items.length - 1];
    if (d.back && back && last && origLast) {
        const lastEnd = endOf(last);
        if (last.id === origLast.id) {
            if (last.timeLoading || !lastEnd) {
                backTimeLoading = true;
            } else {
                const tr = toMin(back) - toMin(endOf(origLast));
                times = d.times.replace(back + " 回飯店", addMin(lastEnd, tr) + " 回飯店");
            }
        } else {
            const bk = travelKey(placeOf(last), d.back.name);
            const known = sim ? (travelCache[bk] ?? estimateTravel(placeOf(last), d.back.name)) : (bk in travelCache ? travelCache[bk] : undefined);
            if (!sim && !(bk in travelCache) && travelPending[bk]) {
                backLoading = true;
                backTimeLoading = true;
            } else if (!sim && (last.timeLoading || !lastEnd)) {
                backTimeLoading = true;
            } else if (lastEnd) {
                const tr = travelMin(known ?? estimateTravel(placeOf(last), d.back.name)) || 15;
                times = d.times.replace(back + " 回飯店", addMin(lastEnd, tr) + " 回飯店");
            }
        }
    }
    return { ...d, times, backLoading, backTimeLoading, items: out };
}

// 從某一天拿掉一個行程：加進來的就從加進來的清單拿掉，原本就有的記成刪掉
function takeOut(n: string, id: string) {
    if ((S.added[n] ?? []).some((a) => a.id === id)) S.added = { ...S.added, [n]: S.added[n].filter((a) => a.id !== id) };
    else S.removed = [...S.removed, n + ":" + id];
}

// 放進某一天的第 at 個位置（在其他可以拖的行程之間）
function placeAt(di: number, id: string, at: number) {
    const d = days[di];
    const list = arrange(d)
        .items.filter((x) => x.id !== id)
        .map((x) => x.id);
    list.splice(at, 0, id);
    S.seq = { ...S.seq, [d.n]: list };
    maybeSync(di);
}

const basePlaces: PoolEntry[] = pool.map((p) => ({ id: p[0], place: p }));
const allPoolEntries = () => [...basePlaces, ...S.extraPlaces];

// 把景點池的景點加到某一天的第 to 個位置：停留和排隊照景點池寫的；時間和交通由 arrange 算
export function addPlace(di: number, placeId: string, to: number, newId = nextId("add")) {
    const e = allPoolEntries().find((x) => x.id === placeId) ?? allPoolEntries().find((x) => x.place[0] === placeId);
    if (!e) return;
    const [name, cat, pri, stay, queue] = e.place;
    const d = days[di];
    const id = newId;
    const item: Item = {
        id,
        time: "",
        end: "",
        name,
        place: name,
        tag: [queue && "排隊 " + queue, stay && "停留 " + stay].filter(Boolean).join("・"),
        fixed: false,
        travel: "",
        cat: [cat, pri].filter(Boolean).join("・"),
    };
    S.added = { ...S.added, [d.n]: [...(S.added[d.n] ?? []), item] };
    placeAt(di, id, to);
    return id;
}

// 把行程從 from 那一天移到 to 那一天的第 at 個位置
export function moveToDay(from: number, id: string, to: number, at: number) {
    const src = days[from];
    const dst = days[to];
    const it = arrange(src).items.find((x) => x.id === id);
    if (!it) return;
    takeOut(src.n, id);
    // 原本就在那一天（之前移走過）就恢復，不然當作加進來的
    if (dst.items.some((x) => x.id === id)) S.removed = S.removed.filter((k) => k !== dst.n + ":" + id);
    else S.added = { ...S.added, [dst.n]: [...(S.added[dst.n] ?? []), it] };
    placeAt(to, id, at);
    maybeSync(from);
    return id;
}

// 把行程拖回景點池的第 at 個位置：從那一天拿掉；景點池已經有這個地點就移到該位置，沒有就加進去
export function toPool(di: number, id: string, at: number) {
    const d = days[di];
    const it = arrange(d).items.find((x) => x.id === id);
    if (!it) return;
    takeOut(d.n, id);
    maybeSync(di);
    const name = placeOf(it);
    const active = shownPlaces().find((c) => c.name === name);
    if (active) {
        movePlace(active.id, at);
        return active.id;
    }
    if (allPoolEntries().some((e) => e.id === name)) {
        order.removedPlaces = order.removedPlaces.filter((x) => x !== name);
    } else {
        const [cat = "", pri = ""] = (detailOfItem(it)?.cat || it.cat || "").split("・");
        const stay = (it.tag.match(/停留 ([^・]+)/) || [])[1] || "";
        const queue = (it.tag.match(/排隊 ([^・]+)/) || [])[1] || "";
        order.extraPlaces = [...order.extraPlaces, { id: name, place: [name, cat, pri, stay, queue] }];
    }
    movePlace(name, at);
    return name;
}

// 複製行程卡片：緊接在原卡片下方加入一張複本（時間跟著原卡片之後重新計算，保留原本的詳情與標籤）
export function duplicateItem(di: number, id: string): string | undefined {
    const d = days[di];
    const items = arrange(d).items;
    const at = items.findIndex((x) => x.id === id);
    if (at === -1) return;
    const src = items[at];
    const copyId = nextId("copy");
    const origin = src.origin || src.id;
    const copy: Item = {
        id: copyId,
        time: src.time,
        end: src.end,
        name: src.name,
        place: placeOf(src),
        tag: src.tag,
        fixed: false,
        pinned: false,
        travel: "",
        lead: src.lead,
        clear: src.clear,
        hold: src.hold,
        flight: src.flight,
        cat: src.cat || details[origin]?.cat,
        origin,
    };
    order.added = { ...order.added, [d.n]: [...(order.added[d.n] ?? []), copy] };
    placeAt(di, copyId, at + 1);
    return copyId;
}

// 複製景點池卡片：緊接在原卡片下方加入一張複本
export function duplicatePlace(id: string): string | undefined {
    const e = allPoolEntries().find((x) => x.id === id);
    if (!e) return;
    const copyId = "pool-" + (++uid);
    const ids = shownPlaces().map((c) => c.id);
    const at = ids.indexOf(id);
    order.extraPlaces = [...order.extraPlaces, { id: copyId, place: [...e.place] as Place }];
    if (at !== -1) {
        ids.splice(at + 1, 0, copyId);
        order.placeOrder = ids;
    }
    return copyId;
}

// 拖移中的預覽（電腦）：放下去以後那一天會變成怎樣。地圖用它顯示拖著的行程在哪裡（id 是拖著的行程）
//   lift：電腦拖起行程表裡的行程時，那一天先畫成拿掉這個行程的樣子（時間、交通重新計算）
export const dragging = $state({ day: -1, preview: null as Day | null, id: "", lift: null as { day: number; id: string } | null });

// 拿掉一個行程後的那一天（不改真的資料）
export function withoutItem(di: number, id: string): Day {
    S = $state.snapshot(order) as typeof order;
    try {
        takeOut(days[di].n, id);
        return arrange(days[di]);
    } finally {
        S = order;
    }
}

// 用一份複本試著放下去：回傳放下去以後的那一天、拖著的行程的 id（從景點池拖來的是新的 id）、放之前的那一天
//   src：從哪裡拖起來的（景點池或第幾天）；dst：放到第幾天；to：放在第幾個
function simulate(src: number | "pool", id: string, dst: number, to: number) {
    const before = arrange(days[dst]).items;
    S = $state.snapshot(order) as typeof order;
    try {
        let newId = id;
        if (src === "pool") newId = addPlace(dst, id, to, "add-preview") ?? "";
        else if (src === dst) placeAt(dst, id, to);
        else moveToDay(src, id, dst, to);
        return { day: arrange(days[dst]), newId, before };
    } finally {
        S = order;
    }
}

// 預覽放下去的結果（拖移時寫在虛線框裡，「+」的下面）：當天已有相同地點、會砍掉哪些行程、哪個固定行程會晚到；電腦版也更新 dragging（地圖用）
//   dst 是 "pool"：放回景點池
export function previewDrop(src: number | "pool", id: string, dst: number | "pool", to: number, updateMap = true): string {
    if (dst === "pool") {
        if (updateMap) Object.assign(dragging, { day: -1, preview: null, id: "" });
        return src === "pool" ? "" : "放回景點池";
    }
    const { day, newId, before } = simulate(src, id, dst, to);
    if (updateMap) Object.assign(dragging, { day: dst, preview: day, id: newId });
    const after = day.items;
    const me = after.find((x) => x.id === newId);
    if (!me) return "";
    const parts: string[] = [];
    if (src !== dst && before.some((x) => placeOf(x) === placeOf(me))) parts.push("這一天已有 " + placeOf(me));
    if (me.cut) {
        parts.push("來不及，會被砍掉");
        return parts.join("\n");
    }
    const wasCut = new Set(before.filter((x) => x.cut).map((x) => x.id));
    const cut = after.filter((x) => x.cut && !wasCut.has(x.id) && x.id !== newId).map((x) => x.name);
    if (cut.length) parts.push("會砍掉 " + cut.join("、"));
    const late = after.filter((x) => x.warn && x.id !== newId && !before.some((b) => b.id === x.id && b.warn === x.warn)).map((x) => x.name + " 晚 " + x.warn!.slice(1) + " 分");
    if (late.length) parts.push(late.join("、"));
    if (me.warn) parts.push("晚 " + me.warn.slice(1) + " 分");
    // 一件事一行（虛線框裡比較好讀）
    return parts.join("\n");
}

// 移動行程的保險：移完以後行程不見了（不應該發生），就復原成移動前的樣子（行程回到原本的位置）
//   fn 回傳新的 id（沒有就用 id）；inPool：移到景點池（用 id 找）
export function keepItem(fn: () => string | void, id: string, inPool = false): string {
    const before = $state.snapshot(order) as typeof order;
    const got = fn() || id;
    const ok = inPool ? shownPlaces().some((c) => c.id === got) : days.some((d) => arrange(d).items.some((x) => x.id === got));
    if (ok) return got;
    Object.assign(order, before);
    return id;
}

// 行程卡的景點池變種（拖動時浮起來的卡片用）：某一天的某個行程，畫成景點池那樣（名稱、類別和優先度、停留、排隊，沒有時間）
export function poolRowOf(di: number, id: string): Row | null {
    const it = arrange(days[di]).items.find((x) => x.id === id);
    if (!it) return null;
    const [cat = "", pri = ""] = (detailOfItem(it)?.cat ?? it.cat ?? "").split("・");
    const stay = (it.tag.match(/停留 ([^・]+)/) || [])[1] || "";
    const queue = (it.tag.match(/排隊 ([^・]+)/) || [])[1] || "";
    return poolRows([[it.name, cat, pri, stay, queue]])[0];
}

// 拖移結束：地圖回到原本的樣子
export function endDragPreview() {
    Object.assign(dragging, { day: -1, preview: null, id: "", lift: null });
}

// 交通旁邊的提示：重新計算（之後這段交通跟著行程改變）或保留（不再提示）
export function travelHint(key: string, recalc: boolean) {
    const id = key.split(":")[1];
    if (recalc) {
        order.travelAuto = [...order.travelAuto, id];
        const di = days.findIndex((d) => d.n === key.split(":")[0]);
        if (di !== -1) maybeSync(di);
    } else order.keptOk = [...order.keptOk, key];
}

// 全部的天（照拖移後的順序、去掉刪掉的）
export function shownDays() {
    return days.map((d) => arrange(d, false));
}

// 刪掉一個行程
export const removeItem = (n: string) => (id: string) => {
    order.removed = [...order.removed, n + ":" + id];
    const di = days.findIndex((d) => d.n === n);
    if (di !== -1) maybeSync(di);
};

// 把行程拖到第 to 個位置（在同一天其他可以拖的行程之間）
export const moveItem = (di: number) => (id: string, to: number) => placeAt(di, id, to);

// 景點池（照拖移後的順序、去掉刪掉的）
export function shownPlaces() {
    const list = allPoolEntries()
        .filter((e) => !S.removedPlaces.includes(e.id))
        .map((e) => poolRow(e.id, e.place));
    if (!S.placeOrder.length) return list;
    const rank = (id: string) => (S.placeOrder.includes(id) ? S.placeOrder.indexOf(id) : S.placeOrder.length);
    return [...list].sort((a, b) => rank(a.id) - rank(b.id));
}

export const removePlace = (id: string) => {
    order.removedPlaces = [...order.removedPlaces, id];
};

// 把景點拖到第 to 個位置（在其他景點之間）
export const movePlace = (id: string, to: number) => {
    const list = shownPlaces()
        .map((c) => c.id)
        .filter((x) => x !== id);
    list.splice(to, 0, id);
    order.placeOrder = list;
};
