// 把一天的行程整理成行程表的「列」和「卡片」，以及摘要、詳情和地圖的點。
// 這裡只放邏輯，不放顏色：顏色由元件依列的種類決定。

import { ic } from "@toolbox/shared/icons";
import type { IconName } from "@toolbox/shared/icons";
import { TRANSIT_META, transitSummaryMeta } from "../lib/transit";
import type { Transit } from "../lib/schema";
import { bookedTag, catTag, priorityTag, remindTag, tipTag } from "./tags";
import type { Day, Detail, Item, TravelInfo, TravelMode } from "./types";

// plain 一般行程；wait 附屬行程（排隊、入關、提前到機場、辦理退房）和彈性時間；anchor 飯店、班機（淺藍底）
export type RowKind = "plain" | "wait" | "anchor";

export interface Row {
    id: string;
    kind: RowKind;
    place: string;
    travel?: TravelInfo;
    legs?: Item["legs"];
    // 交通是手動調整過的（藍色）；travelKept：手動調整過、前一個地點換了沒有重新計算（交通旁邊出現提示）
    travelPinned?: boolean;
    travelKept?: string;
    travelLoading?: boolean;
    timeLoading?: boolean;
    time: string;
    end: string;
    name: string;
    fixed: boolean;
    icon?: string;
    meta: string[];
    // 小字那行最前面的標籤（類別、必去／想去），和詳情、景點池一樣
    tags?: { label: string; bg: string }[];
    warn?: string;
    // 有編輯和刪除（電腦滑過、手機往左滑）；editOnly 只能編輯（飯店在住宿裡改）
    actions?: boolean;
    editOnly?: boolean;
    // 可以輸入延誤：交通班次和時間不固定的行程（固定時間的行程不會因為延誤改變時間）
    delayable?: boolean;
    // 跨日抵達或同日雙卡的抵達投影列：不可拖曳
    projected?: boolean;
    // 交通班次雙卡的連接列（點擊打開班次詳細資訊，非一般地面交通）
    transitLeg?: boolean;
    // 彈性時間：空出來的分鐘數；被延後吃光時畫掉，後面接「沒有了」
    gap?: number;
    strike?: boolean;
    nameAfter?: string;
    // 沒有時間也留著時間欄（同一個清單裡有的有時間、有的沒有時，名稱才對齊，例如子行程）
    keepTime?: boolean;
    // 小字下面再多幾行（例如子行程的集合地點、預約方式）：k 是灰字的標題，v 是內容，link 是連結
    lines?: { k: string; v: string; link?: boolean }[];
    // 晚到切換後才有的欄位
    delayed?: boolean;
    newTime?: string;
    newEnd?: string;
    missed?: boolean;
    // 勉強：會晚到，但還在預定的保留時間內
    tight?: boolean;
    missBy?: number;
    // 預定的保留時間（分鐘）：晚到這麼多以內還來得及
    hold?: number;
    onWarn?: () => void;
    // 按下 +N 會切換的那一組（同一個 key 的列一起切換，滑過時也一起出現底線）
    lateKey?: string;
    // 要比開始時間早多少分鐘到（提前到 + 排隊）：判斷預定趕不趕得上用
    lead?: number;
    // 預定行程前面的附屬行程（提前到、排隊）：時間跟著預定固定，不標「+N」也不延後
    pre?: boolean;
    onPick: () => void;
    op: number;
}

export interface Block {
    place: string;
    travel: { text: string; icon: string; legs: { icon: string; text: string }[]; pinned: boolean; kept: string; loading?: boolean; transitLeg?: boolean } | null;
    rows: Row[];
    ids: string[];
    op: number;
    travelOp: number;
    travelLocked: boolean;
    travelSel?: boolean;
    // 打開行程資訊時選中的行程；其他卡片是半啟用（可以點、可以拖，但不顯示編輯和刪除）
    selId?: string;
}

export interface Stat {
    icon: string;
    text: string;
    label: string;
    old?: string;
}

export interface DayState {
    // 已經切換成「延後」的列：key 是「天:列」
    late: Record<string, boolean>;
    toggleLate: (key: string) => void;
}

// 儲存延誤後的 late：新加的延誤直接套用，修改已有的延誤時維持目前的顯示方式（applied），清除時還原。
// 交通班次的新時間不能切換；同一個 key 是提前抵達那一列的顯示方式，要維持使用者選的，所以不修改
export const lateAfterDelay = (late: DayState["late"], key: string, saved: { minutes: number; applied: boolean; transit: boolean }): DayState["late"] =>
    saved.transit ? late : { ...late, [key]: saved.minutes > 0 && saved.applied };

const modeIcon: Record<TravelMode, IconName> = {
    大眾運輸: "tram",
    步行: "walk",
    開車: "car",
    飛機: "plane",
};

export const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
};

export const addMin = (t: string, m: number) => {
    const x = toMin(t) + m;
    return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0");
};

export const durText = (m: number) => (m >= 60 ? Math.floor(m / 60) + " 小時" + (m % 60 ? " " + (m % 60) + " 分" : "") : m + " 分");

// 交通的時間（「15 分」），查不到時是「？」
const travelTime = (t: TravelInfo) => (t.minutes > 0 ? durText(t.minutes) : "？");
// 交通的完整文字，例如「大眾運輸 1 小時・13:00 出發」；沒有交通時是空白
export const travelText = (t?: TravelInfo) => (t ? `${t.mode} ${travelTime(t)}${t.minutes > 0 && t.depart ? `・${t.depart} 出發` : ""}` : "");
// 結束後的附屬行程，例如「入關 1 小時」
const clearText = (c: NonNullable<Item["clear"]>) => `${c.name} ${durText(c.minutes)}`;

const placeOf = (name: string) => name.replace(/^(入住|退房) /, "");

// 停留的小字；minutes 是 0 或沒有填時不顯示
const stayMeta = (minutes?: number) => (minutes ? "停留 " + durText(minutes) : "");

// 行程列的標籤：和詳情一樣，從類別（景點・必去…）取出有顏色的標籤
const tagsOf = (it: Item) => {
    const cat = it.cat ?? it.detail?.cat;
    const t = cat ? cat.split("・").filter((l) => catTag[l] || priorityTag[l]).map((label) => ({ label, bg: catTag[label] || priorityTag[label] })) : [];
    return booked(it) ? [...t, { label: "預約", bg: bookedTag }] : t;
};

// 行程真正結束的時間：結束後還有附屬行程（clear）時，加上它的時間
const endOf = (it: Item) => (it.clear && it.end ? addMin(it.end, it.clear.minutes) : it.end);

// 預約：行程本身有訂好的開始時間，或裡面有預約子行程
const booked = (it: { fixed: boolean; detail?: Detail }) => !!it.fixed || !!it.detail?.subs.some((x) => !!x[4]);

// 一天的行程表。pick(id) 決定點一列時做什麼（單日檢視、總覽、手機各自不同）
// 規則和畫布一樣：飯店和出發／退房／抵達是一列；班機和機場是一列；排隊、入關、提前到機場、辦理退房是附屬行程
// （放在主列前面的顯示開始時間，後面的顯示結束時間）；預約的前一個行程後面有彈性時間
export function buildDay(day: Day, pick: (id: string) => () => void, state: DayState, lastDay = false) {
    const rows: Row[] = [];
    // 早上和晚上的飯店：不在 day.items 裡，詳情用名稱找（detailOf 的 placeDetails）
    const extra: { id: string; name: string; time: string; end: string; fixed: boolean; place?: string }[] = [];

    // 飯店列：淺藍底、床；小字寫出發／退房／抵達；只能編輯
    const hotelRow = (name: string, time: string, label: string, id: string, travel?: TravelInfo): Row => ({
        id, kind: "anchor", place: name, travel, time, end: "", name, fixed: false, icon: ic.bed, meta: [label], tags: [], actions: true, editOnly: true, onPick: pick(id), op: 1,
    });
    // 附屬行程：灰字、沙漏、只有一個時間，和主列同一個 id
    const waitRow = (id: string, place: string, time: string, label: string, travel?: TravelInfo, legs?: Item["legs"]): Row => ({
        id, kind: "wait", place, travel, legs, time, end: "", name: label, fixed: false, icon: ic.wait, meta: [], onPick: pick(id), op: 1,
    });
    // 交通班次列：和飯店列一樣，依運具顯示圖示；出發／抵達是預約時間；可以編輯和刪除（投影列不可拖曳）
    // 延誤時用延後的樣式：原定的時間畫掉，下面是延誤後的時間
    const transitRow = (it: Item, name: string, time: string, label: string, projected: boolean): Row => {
        const meta = TRANSIT_META[it.transit!.mode];
        const rowMeta = [
            label,
            ...(it.crossDayNote ? [it.crossDayNote] : []),
            ...transitSummaryMeta(it.transit),
            ...(it.delayMin ? ["延誤 " + durText(it.delayMin)] : []),
        ];
        return {
            ...hotelRow(name, time, label, it.id),
            icon: ic[meta.icon],
            fixed: true,
            editOnly: false,
            delayable: true,
            projected,
            meta: rowMeta,
            ...(it.delayMin ? { delayed: true, newTime: addMin(time, it.delayMin) } : {}),
        };
    };

    // 早上離開飯店：最後一天、或當晚住另一間飯店時是退房（後面接「辦理退房 15 分」），其他天是出發
    // 跨日抵達且抵達時間早於或等於出發時間的投影列，排在飯店出發列前面
    const emitHotelAm = () => {
        if (!day.start) return;
        const checkout = lastDay || !day.back || day.back.name !== day.start.name;
        extra.push({ id: "hotel-am", name: day.start.name, time: day.start.time, end: "", fixed: false });
        rows.push(hotelRow(day.start.name, day.start.time, checkout ? "退房" : "出發", "hotel-am"));
        if (checkout) rows.push(waitRow("hotel-am", day.start.name, addMin(day.start.time, 15), "辦理退房 15 分"));
    };
    let splitBeforeHotel = 0;
    if (day.start) {
        const startMin = toMin(day.start.time);
        while (splitBeforeHotel < day.items.length) {
            const cur = day.items[splitBeforeHotel];
            const arrTime = cur.arriveTime || cur.time;
            if (cur.projected && cur.transit && arrTime && toMin(arrTime) <= startMin) splitBeforeHotel++;
            else break;
        }
        if (splitBeforeHotel === 0) emitHotelAm();
    }

    day.items.forEach((it, idx) => {
        if (it.transit) {
            const tr = it.transit;
            const meta = TRANSIT_META[tr.mode];
            const ground = {
                travel: it.travel,
                legs: it.legs,
                warn: it.warn,
                travelPinned: !!it.travelPinned,
                travelKept: it.travelKept || "",
                travelLoading: !!it.travelLoading,
                timeLoading: !!it.timeLoading,
            };
            const clearRow = (arrPlace: string, arrTime: string) =>
                it.clear
                    ? {
                          ...waitRow(it.id, arrPlace, addMin(arrTime, (it.delayMin ?? 0) + it.clear.minutes), clearText(it.clear)),
                          icon: ic[meta.clearIcon ?? "wait"],
                      }
                    : null;

            if (it.projected) {
                const arrName = it.arriveName || it.name;
                const arrTime = it.arriveTime || it.time;
                rows.push({
                    ...transitRow(it, arrName, arrTime, meta.arriveAction, true),
                    travel: { mode: meta.travelMode, minutes: it.transitDurationMin ?? 0 },
                    transitLeg: true,
                });
                const cr = clearRow(arrName, arrTime);
                if (cr) rows.push(cr);
                if (splitBeforeHotel > 0 && idx === splitBeforeHotel - 1) emitHotelAm();
                return;
            }

            if (tr.show === "both" && !it.crossDayNote) {
                const depName = it.departName || it.name;
                const arrName = it.arriveName || it.name;
                const depTime = it.departTime || it.time;
                const arrTime = it.arriveTime || depTime;
                const leadMin = it.leadMin ?? 0;
                if (leadMin > 0) {
                    rows.push({
                        ...waitRow(it.id, depName, addMin(depTime, (it.delayMin ?? 0) - leadMin), "提前 " + durText(leadMin) + meta.leadText, it.travel, it.legs),
                        warn: it.warn,
                        travelPinned: !!it.travelPinned,
                        travelKept: it.travelKept || "",
                        travelLoading: !!it.travelLoading,
                        timeLoading: !!it.timeLoading,
                    });
                    rows.push(transitRow(it, depName, depTime, meta.departAction, false));
                } else {
                    rows.push({ ...transitRow(it, depName, depTime, meta.departAction, false), ...ground });
                }
                rows.push({
                    ...transitRow(it, arrName, arrTime, meta.arriveAction, true),
                    travel: { mode: meta.travelMode, minutes: it.transitDurationMin ?? 0 },
                    transitLeg: true,
                });
                const cr = clearRow(arrName, arrTime);
                if (cr) rows.push(cr);
                return;
            }

            if (tr.show === "depart" || (tr.show === "both" && it.crossDayNote)) {
                const depName = it.departName || it.name;
                const depTime = it.departTime || it.time;
                const leadMin = it.leadMin ?? 0;
                if (leadMin > 0) {
                    rows.push({
                        ...waitRow(it.id, depName, addMin(depTime, (it.delayMin ?? 0) - leadMin), "提前 " + durText(leadMin) + meta.leadText, it.travel, it.legs),
                        warn: it.warn,
                        travelPinned: !!it.travelPinned,
                        travelKept: it.travelKept || "",
                        travelLoading: !!it.travelLoading,
                        timeLoading: !!it.timeLoading,
                    });
                    rows.push(transitRow(it, depName, depTime, meta.departAction, false));
                } else {
                    rows.push({ ...transitRow(it, depName, depTime, meta.departAction, false), ...ground });
                }
                return;
            }

            // show === "arrive"
            const arrName = it.arriveName || it.name;
            const arrTime = it.arriveTime || it.time;
            rows.push({ ...transitRow(it, arrName, arrTime, meta.arriveAction, false), ...ground });
            const cr = clearRow(arrName, arrTime);
            if (cr) rows.push(cr);
            return;
        }
        const place = it.place || placeOf(it.name);
        const wait = (it.queueMin ?? 0) + (it.leadMin ?? 0);
        // 彈性時間：預約行程的前一個行程結束（包括它結束後的附屬行程）到該出發去預約（要等候的話再往前）之間空出來的時間，屬於前一個行程
        const prev = idx > 0 ? day.items[idx - 1] : null;
        // 時間固定：預約，或手動調整過（pinned）
        const fx = it.fixed || !!it.pinned;
        const trv = { travel: it.travel, legs: it.legs, travelPinned: !!it.travelPinned, travelKept: it.travelKept || "", travelLoading: !!it.travelLoading };
        if (fx && prev && prev.end && !prev.timeLoading && !it.travelLoading) {
            const leave = toMin(it.time) - wait - (it.travel?.minutes ?? 0);
            const gap = leave - toMin(endOf(prev));
            if (gap > 0) rows.push({ id: prev.id, kind: "wait", place: prev.place || placeOf(prev.name), time: addMin("00:00", leave), end: "", name: "彈性時間 " + durText(gap), fixed: false, icon: ic.clock, gap, meta: [], onPick: pick(prev.id), op: 1 });
        }
        // 前面的附屬行程（顯示開始時間）：等候；交通接在第一列
        const before: Row[] = [];
        if (wait) before.push({ ...waitRow(it.id, place, it.time ? addMin(it.time, -wait) : "", "等候 " + durText(wait)), timeLoading: !!it.timeLoading });
        if (before.length) Object.assign(before[0], trv);
        if (fx) before.forEach((r) => (r.pre = true));
        rows.push(...before);
        rows.push({
            id: it.id, kind: "plain", place, ...(before.length ? {} : trv),
            time: it.time, end: it.end, timeLoading: !!it.timeLoading, name: it.name, fixed: fx, hold: it.hold, lead: wait, meta: [stayMeta(it.stayMin)].filter(Boolean), tags: tagsOf(it), warn: it.warn, actions: true, delayable: !fx && !it.endPinned, onPick: pick(it.id), op: 1,
        });
        // 後面的附屬行程（顯示結束時間）
        if (it.clear) rows.push({ ...waitRow(it.id, place, endOf(it), clearText(it.clear)), timeLoading: !!it.timeLoading });
    });

    // 晚上：交通 + 飯店列（抵達）；最後一天不回飯店就沒有
    const { backTime } = day;
    if (day.back && backTime) {
        const { back } = day;
        const last = day.items[day.items.length - 1];
        const lastEnd = last ? endOf(last) : "";
        extra.push({ id: "hotel-pm", name: day.back.name, time: backTime, end: "", fixed: false });
        const unknown = !back.travelPinned && (back.travelMeta?.source === "unavailable" || !!back.travelMeta?.reason);
        if (day.backLoading) {
            rows.push({ ...hotelRow(back.name, backTime, "抵達", "hotel-pm"), travelLoading: true, timeLoading: true });
        } else {
            const minutes = unknown ? 0 : (back.min ?? (lastEnd ? toMin(backTime) - toMin(lastEnd) : 0));
            rows.push({
                ...hotelRow(back.name, backTime, "抵達", "hotel-pm", unknown || minutes > 0 ? { mode: back.mode, minutes } : undefined),
                legs: back.legs,
                travelPinned: !!back.travelPinned,
                travelKept: back.travelKept || "",
                timeLoading: !!day.backTimeLoading,
            });
        }
    }

    // 晚到：點「+N」後，這一列和後面的時間都延後，遇到預定就停；預定趕不上時只顯示「來不及」（或保留時間內的「勉強」），不顯示「+N」。
    // 還沒按的「+N」：後面的行程也先標「+N」、彈性時間顯示剩多少、會趕不上的預定只標「來不及」（點了一樣切換成延後）
    // 預定會不會趕不上：晚到保留時間以內是「勉強」，超過才是「來不及」（有前序「+N」時點了一樣切換延後）
    // 要提前到、排隊的行程，要在那之前到（r.lead 分鐘）
    const judgeBy = (r: Row, by: number, click?: () => void, key?: string) => {
        if (by <= 0) return;
        r.missBy = by;
        if (by <= (r.hold ?? 10)) r.tight = true;
        else r.missed = true;
        r.onWarn = click;
        r.lateKey = key;
    };
    let shift = 0;
    let toggleNow: (() => void) | undefined;
    let pend = 0;
    let pendClick: (() => void) | undefined;
    let nowKey = "";
    let pendKey = "";
    let prevEnd = "";
    let preTravel = 0;
    for (const r of rows) {
        if (r.pre) {
            if (r.travel) preTravel = r.travel.minutes;
            continue;
        }
        if (r.gap) {
            const d = shift || pend;
            if (d) {
                const left = r.gap - d;
                if (left > 0) r.name = "彈性時間 " + durText(left);
                else {
                    r.strike = true;
                    r.nameAfter = "沒有了";
                }
            }
            continue;
        }
        const tr = r.travel?.minutes || preTravel;
        preTravel = 0;
        if (r.fixed) {
            // 延誤的班機用延誤後的時間判斷
            const due = toMin(r.newTime ?? r.time) - (r.lead ?? 0);
            const baseBy = r.warn && /^\+\d+$/.test(r.warn) ? Number(r.warn.slice(1)) : 0;
            r.warn = undefined;
            if (pend > 0) {
                const arrive = prevEnd ? toMin(prevEnd) + pend + tr : 0;
                const by = arrive ? arrive - due : baseBy + pend;
                judgeBy(r, by, pendClick, pendKey);
            } else if (shift > 0) {
                const arrive = prevEnd ? toMin(prevEnd) + tr : 0;
                const by = arrive ? arrive - due : baseBy + shift;
                judgeBy(r, by, toggleNow, nowKey);
            } else if (baseBy > 0) {
                judgeBy(r, baseBy);
            }
            pend = 0;
            shift = 0;
            toggleNow = undefined;
            pendClick = undefined;
            nowKey = "";
            pendKey = "";
        } else {
            if (r.warn && /^\+\d+$/.test(r.warn)) {
                // 結束時間鎖定的列若超過結束時間，+N 只作提示（不可點擊切換，也不重複往後加延誤）
                if (r.delayable !== false) {
                    const key = day.n + ":" + r.id;
                    const on = !!state.late[key];
                    r.onWarn = () => state.toggleLate(key);
                    r.lateKey = key;
                    shift = on ? Number(r.warn.slice(1)) : 0;
                    toggleNow = on ? r.onWarn : undefined;
                    nowKey = on ? key : "";
                    pend = on ? 0 : Number(r.warn.slice(1));
                    pendClick = on ? undefined : r.onWarn;
                    pendKey = on ? "" : key;
                }
            } else if (pend && r.time) {
                r.warn = "+" + pend;
                r.onWarn = pendClick;
                r.lateKey = pendKey;
            }
            if (shift && r.time) {
                r.delayed = true;
                r.newTime = addMin(r.time, shift);
                r.newEnd = r.end ? addMin(r.end, shift) : "";
                r.onWarn = r.onWarn || toggleNow;
                r.lateKey = r.lateKey || nowKey;
            }
        }
        if (r.time) prevEnd = r.delayed ? r.newEnd || r.newTime || "" : r.end || r.time;
    }

    // 同一行程的列（例如排隊、提前到、附屬行程）合併成一張卡片；交通班次雙卡的抵達卡（transitLeg）獨立成一張卡片
    const blocks: Block[] = [];
    for (const r of rows) {
        const last = blocks[blocks.length - 1];
        if (last && !r.travel && !r.travelLoading && !r.transitLeg && last.ids[last.ids.length - 1] === r.id) {
            last.rows.push(r);
            last.ids.push(r.id);
            continue;
        }
        const icon = r.transitLeg && r.icon ? r.icon : r.travel ? ic[modeIcon[r.travel.mode]] : "";
        const legs = r.transitLeg ? [] : r.legs ? r.legs.map(([k, text]) => ({ icon: ic[k], text })) : r.travel ? [{ icon, text: travelText(r.travel) }] : [];
        const travel = r.travelLoading
            ? { text: "", icon: "", legs: [], pinned: false, kept: "", loading: true }
            : r.travel
              ? { text: travelTime(r.travel), icon, legs, pinned: !!r.travelPinned, kept: r.travelKept || "", ...(r.transitLeg ? { transitLeg: true } : {}) }
              : blocks.length > 0
                ? { text: "", icon: "", legs: [], pinned: false, kept: "" }
                : null;
        blocks.push({ place: r.place, travel, rows: [r], ids: [r.id], op: 1, travelOp: 1, travelLocked: false });
    }
    return { rows, blocks, extra };
}

// 一張卡片（Block）裡可以拖的行程 id（照順序）：每一組（連續、同一個 id 的列）的主行程，飯店與抵達投影列不能拖、交通出發／單段可以
export function dragIdsOf(b: Block): string[] {
    const out: string[] = [];
    let prev = "";
    for (const r of b.rows) {
        if (r.id === prev) continue;
        prev = r.id;
        const main = b.rows.find((x) => x.id === r.id && x.actions && !x.projected);
        if (main && (main.kind !== "anchor" || main.fixed)) out.push(main.id);
    }
    return out;
}

// 行程表加上拖移的放的位置（ui/reorder.ts 的 Slot）：放的位置是列表裡的一項（TimelineBlock 的 slot 變種），每一項有固定的 key（animate:reflow 用）
//   slot.index：放在第幾個（在其他可以拖的行程之間，不算藏起來的那一個）
//   hide：被拖的那一個藏起來（還留在頁面上，手機的觸控事件還要送到它）
//   放的位置上面有前一張卡片時畫一段虛線（新的交通，還不知道多久）；下一張卡片的交通先藏起時間（pending），
//   下一張沒有交通（例如第一張是班機）時，放的位置下面也畫一段虛線
export interface SlotView {
    key: string;
    block?: Block;
    hidden?: boolean;
    pending?: boolean;
    slot?: { height: number; mode: "sort" | "add"; label: string; topLine: boolean; bottomLine: boolean };
}
export function slotted(blocks: Block[], slot: { index: number; height: number; mode: "sort" | "add"; label: string } | null, hide = ""): SlotView[] {
    const used = new Set<string>();
    const views: SlotView[] = blocks.map((b, i) => {
        let key = "b:" + (b.ids[0] ?? i) + ":" + b.place;
        if (used.has(key)) key += ":" + i;
        used.add(key);
        const ids = dragIdsOf(b);
        return { key, block: b, hidden: !!hide && (ids.length > 0 ? ids.every((id) => id === hide) : b.ids.includes(hide)) };
    });
    if (!slot) return views;
    let n = 0;
    let at = -1;
    let lastDrag = -1;
    views.forEach((v, i) => {
        const ids = dragIdsOf(v.block!).filter((id) => id !== hide);
        if (!ids.length) return;
        if (at === -1 && n + ids.length > slot.index) at = i;
        n += ids.length;
        lastDrag = i;
    });
    if (at === -1) at = lastDrag === -1 ? Math.min(1, views.length) : lastDrag + 1;
    const prev = views.slice(0, at).filter((v) => !v.hidden).pop();
    const next = views.slice(at).find((v) => !v.hidden);
    if (next && next.block?.travel) next.pending = true;
    views.splice(at, 0, { key: "__slot", slot: { height: slot.height, mode: slot.mode, label: slot.label, topLine: !!prev, bottomLine: !!next && !next.block?.travel } });
    return views;
}

// 選了行程或交通時：其他卡片、同一張卡片的其他列都變淡，點交通可直接切過去看交通詳情
// 回傳新的物件（不改原本的），Svelte 才知道畫面要更新
export function applySelection(blocks: Block[], isOn: (b: Block) => boolean, selId: string, selTravelId = ""): Block[] {
    if (selTravelId) {
        return blocks.map((b) => {
            const on = isOn(b);
            return {
                ...b,
                op: on ? 1 : 0.45,
                travelOp: 1,
                travelSel: on,
                travelLocked: false,
                selId: "__travel__",
                rows: b.rows.map((r) => ({ ...r, op: on ? 0.45 : 1 })),
            };
        });
    }
    return blocks.map((b) => {
        const on = !selId || isOn(b);
        return {
            ...b,
            op: on ? 1 : 0.45,
            travelOp: on && selId && !b.travel?.transitLeg ? 0.45 : 1,
            travelSel: false,
            travelLocked: false,
            selId,
            rows: b.rows.map((r) => ({ ...r, op: on && selId && r.id !== selId ? 0.45 : 1 })),
        };
    });
}

// 延後幾分鐘會傳到當天最後（從點過的「+15」開始，遇到固定時間就停）
const backShift = (day: Day, late: Record<string, boolean>) => {
    let shift = 0;
    for (const it of day.items) {
        if (it.fixed || it.pinned) shift = 0;
        else if (!it.endPinned && it.warn && /^\+\d+$/.test(it.warn)) shift = late[day.n + ":" + it.id] ? Number(it.warn.slice(1)) : 0;
    }
    return shift;
};

// 每天的摘要：行程數、出發、回飯店（延後時回飯店也跟著改）。clock 把時間轉成目前的顯示方式（clock.svelte.ts）
export function statsOf(day: Day, late: Record<string, boolean>, clock: (t: string) => string = (t) => t): Stat[] {
    const s: Stat[] = [
        { icon: ic.list, text: String(day.count), label: "行程數" },
        { icon: ic.out, text: clock(day.depart), label: "出發" },
    ];
    const back = day.backTime;
    if (back) {
        const shift = backShift(day, late);
        s.push(shift ? { icon: ic.home, text: clock(addMin(back, shift)), old: clock(back), label: "回飯店（延後）" } : { icon: ic.home, text: clock(back), label: "回飯店" });
    }
    return s;
}

export interface Sel {
    name: string;
    start: string;
    end: string;
    // 交通班次延誤後的時間（沒有延誤時沒有這個欄位）
    delayed?: string;
    transit?: Transit;
    departTime?: string;
    arriveTime?: string;
    transitDurationMin?: number;
    crossDayNote?: string;
    fixed: boolean;
    // 預約的保留時間（分鐘）；沒有預約、沒有設定或是 0 時沒有這個欄位
    hold?: number;
    tags: { label: string; bg: string }[];
    // 景點池的地點沒有時間，只有停留和等候（分鐘）
    stayMin?: number;
    queueMin?: number;
    // 住宿、交通和景點池的地點沒有子行程和備案
    places: boolean;
    // at：在行程資料裡是第幾個（畫面依時間排，順序可能不同）
    subs: { at: number; time: string; name: string; stay: number; note: string; tags: { label: string; bg: string }[]; booked: boolean; meet: string; via: string }[];
    backups: { name: string; note: string; stay: number; tags: { label: string; bg: string }[] }[];
    info: { k: string; v: string; icon: string }[];
    // 注意事項：踩雷、資訊和提醒放在同一個清單，用標籤區分
    notes: { kind: string; bg: string; text: string }[];
}

const infoIcon: Record<string, IconName> = { 集合地點: "loc", 預約方式: "card", 營業時間: "clock", 交通: "tram", 地址: "loc", 門票: "cart", 入住: "bed", 退房: "out", 訂單: "card", 航班: "plane" };

export const infoIconOf = (k: string) => ic[infoIcon[k] || "loc"];

// 行程詳情：一般行程、飯店和班機。placeDetails 是每個地點的詳情（用名稱找），行程沒有自己的詳情時使用
// late 用來同步手動切換的「+N」延誤，讓彈性主行程底下的定時子行程一起順延（不改寫原始資料）
export function detailOf(day: Day, extra: ReturnType<typeof buildDay>["extra"], id: string, placeDetails?: Record<string, Detail>, late?: DayState["late"]): Sel | null {
    const it: Item | (typeof extra)[number] | undefined = day.items.find((x) => x.id === id) || extra.find((x) => x.id === id);
    if (!it) return null;
    const isStay = /飯店$/.test(it.name);
    const det: Detail = ("detail" in it && it.detail) || placeDetails?.[it.name] || { cat: isStay ? "住宿" : /機場/.test(it.place || it.name) ? "交通" : "行程", subs: [], info: [], tips: [], more: [] };
    const tagOf = (label: string) => ({ label, bg: catTag[label] || priorityTag[label] || remindTag });
    let flightShift = 0;
    let lateShift = 0;
    for (const x of day.items) {
        if (x.projected || x.transit?.show === "arrive") {
            flightShift = x.delayMin && x.delayMin > 0 ? x.delayMin : 0;
            lateShift = 0;
            if (x.id === it.id) {
                flightShift = 0;
                break;
            }
            continue;
        }
        if (x.fixed || x.pinned || x.transit) {
            flightShift = 0;
            lateShift = 0;
            if (x.id === it.id) break;
            continue;
        }
        if (!x.endPinned && x.warn && /^\+\d+$/.test(x.warn)) {
            lateShift = late?.[day.n + ":" + x.id] ? Number(x.warn.slice(1)) : 0;
        }
        if (x.id === it.id) break;
    }
    const subShift = "detail" in it && !it.fixed && !it.pinned && !it.transit ? flightShift + lateShift : 0;
    // 有時間的子行程依時間排，沒有時間的放在最後
    const all = det.subs.map((x, at) => ({ x, at }));
    const subs = [...all.filter(({ x }) => x[0]).sort((a, b) => a.x[0].localeCompare(b.x[0])), ...all.filter(({ x }) => !x[0])];
    const catStr = "cat" in it && it.cat !== undefined ? it.cat : det.cat;
    return {
        name: it.name,
        start: it.time,
        end: it.end,
        ...("delayMin" in it && it.delayMin ? { delayed: addMin(it.time, it.delayMin) } : {}),
        ...("transit" in it && it.transit ? { transit: it.transit } : {}),
        ...("departTime" in it && it.departTime ? { departTime: it.departTime } : {}),
        ...("arriveTime" in it && it.arriveTime ? { arriveTime: it.arriveTime } : {}),
        ...("transitDurationMin" in it && it.transitDurationMin !== undefined ? { transitDurationMin: it.transitDurationMin } : {}),
        ...("crossDayNote" in it && it.crossDayNote ? { crossDayNote: it.crossDayNote } : {}),
        fixed: it.fixed || !!("pinned" in it && it.pinned),
        ...(it.fixed && "hold" in it && it.hold ? { hold: it.hold } : {}),
        tags: [...catStr.split("・").filter((l) => catTag[l] || priorityTag[l]).map(tagOf), ...(booked(it) ? [{ label: "預約", bg: bookedTag }] : [])],
        places: det.cat !== "住宿" && det.cat !== "交通",
        subs: subs.map(({ x: [time, name, stay, note, bk, cat], at }) => ({
            at,
            time: subShift && time && /^\d+:\d{2}$/.test(time) ? addMin(time, subShift) : time,
            name,
            stay,
            note,
            tags: cat ? [tagOf(cat)] : [],
            booked: !!bk,
            meet: bk?.meet || "",
            via: bk?.via || "",
        })),
        backups: (det.backups || []).map(([name, note, cat, stay]) => ({ name, note, stay: stay ?? 0, tags: cat && catTag[cat] ? [tagOf(cat)] : [] })),
        info: det.info.map(([k, v]) => ({ k, v, icon: infoIconOf(k) })),
        notes: [
            ...det.tips.map(([k, text]) => ({ kind: tipTag[k][0], bg: tipTag[k][1], text })),
            ...det.more.filter(([icon]) => icon === "bell").map(([, , v]) => ({ kind: "提醒", bg: remindTag, text: v })),
        ],
    };
}

// 地圖上的點：示意用的位置，依序排在幾個固定的點上
export interface Pin {
    n: string;
    x: number;
    y: number;
    size: number;
    on: boolean;
    // 主題色的點（拖移中的行程）
    hot?: boolean;
}

// 地圖上編號的地點（1、2、3…）：不包括退房和入住（入住就是飯店，標 0）
export const stopsOf = (day: Day) => day.items.filter((it) => !it.name.startsWith("退房") && !it.name.startsWith("入住"));

// 飯店也是行程，地圖上標 0：早上出發的飯店、晚上回去的飯店（同一間只有一個點；換飯店那天有兩個）
// ids 是點了會選到這間飯店的行程：出發（hotel-am）、抵達（hotel-pm）、入住
export function hotelsOf(day: Day): { name: string; ids: string[] }[] {
    const out: { name: string; ids: string[] }[] = [];
    const add = (name: string | undefined, id: string) => {
        if (!name) return;
        const h = out.find((x) => x.name === name);
        if (h) h.ids.push(id);
        else out.push({ name, ids: [id] });
    };
    add(day.start?.name, "hotel-am");
    for (const it of day.items) if (it.name.startsWith("入住")) add(it.name.replace(/^入住\s*/, ""), it.id);
    add(day.back?.name, "hotel-pm");
    return out;
}

// 地圖上的路線（虛線框）：MapView 的 route
export type Route = { left: number; top: number; w: number; h: number };

// 飯店在路線上的位置（點的中心在虛線上）：第一間在左邊靠下（一天從這裡出發、最後回到這裡），換飯店那天的第二間在下面的中間。
// 都放在虛線的直線段上（MapView 的虛線框四個角是圓角，右上角的圓角很大，放在角上會離開虛線）
export function homesOn(route: Route): [number, number][] {
    return [
        // 虛線是 3px 的邊框，加在 w、h 外面：左邊的虛線中心是 left + 1.5，下面的是 top + h + 6 − 1.5
        [route.left + 1.5, route.top + route.h * 0.72],
        [route.left + route.w * 0.5, route.top + route.h + 4.5],
    ];
}

// route：有給的話，飯店（0）放在路線上；地點的位置是 spots（示意，左上角）
// hot：選中的點用主題色（拖移中的行程），其他的點變灰
export function pinsOf(day: Day, spots: [number, number][], selId: string, big: number, small: number, route?: Route, hot = false): Pin[] {
    const at = (i: number) => spots[i % spots.length];
    const hs: [number, number][] = route ? homesOn(route) : [[at(0)[0] - 50, at(0)[1] + 40], [at(1)[0] + 60, at(1)[1] + 50]];
    const hotels = hotelsOf(day).map((h, i): Pin => {
        const p = hs[i % hs.length];
        const sel = h.ids.includes(selId);
        const size = sel ? big : small;
        // 點是從左上角畫的，外面還有 2px 的白框：中心要在 p，所以往左上移半個點（包括白框）
        const half = route ? size / 2 + 2 : 0;
        return { n: "0", x: p[0] - half, y: p[1] - half, size, on: !selId || sel };
    });
    const stops = stopsOf(day).map((it, i): Pin => ({ n: String(i + 1), x: at(i)[0], y: at(i)[1], size: it.id === selId ? big : small, on: !selId || it.id === selId, hot: hot && it.id === selId }));
    return [...hotels, ...stops];
}

// 行程資訊的子行程、備案：用行程卡的模板（TripCard + TimelineRow）
//   子行程：有時間的照時間排（預定的時間是藍色），沒有時間的也留著時間欄；小字是類別和說明，下面是集合地點、預約方式
//   備案：沒有時間（景點池那種）；小字是說明
export function detailRows(sel: Sel): { subs: Row[]; backups: Row[] } {
    const anyTime = sel.subs.some((s) => s.time);
    return {
        subs: sel.subs.map((sb, i) => ({
            id: "sub" + i,
            kind: "plain" as RowKind,
            place: sb.name,
            time: sb.time,
            end: "",
            name: sb.name,
            fixed: sb.booked,
            keepTime: anyTime,
            meta: [stayMeta(sb.stay), sb.note].filter(Boolean),
            tags: sb.tags,
            lines: [...(sb.meet ? [{ k: "集合地點", v: sb.meet }] : []), ...(sb.via ? [{ k: "預約方式", v: sb.via, link: true }] : [])],
            actions: true,
            onPick: () => {},
            op: 1,
        })),
        backups: sel.backups.map((bk, i) => ({
            id: "bk" + i,
            kind: "plain" as RowKind,
            place: bk.name,
            time: "",
            end: "",
            name: bk.name,
            fixed: false,
            meta: [stayMeta(bk.stay), bk.note].filter(Boolean),
            tags: bk.tags,
            actions: true,
            onPick: () => {},
            op: 1,
        })),
    };
}

// 景點池卡片
// 景點池的每一個景點：用行程列的格式（和行程表一樣的行程卡），只是沒有時間；小字是停留、排隊（分鐘），標籤是類別、優先度
export function poolRow(id: string, [name, cat, pri, stay, queue]: [string, string, string, number, number]): Row {
    return {
        id,
        kind: "plain" as RowKind,
        place: name,
        time: "",
        end: "",
        name,
        fixed: false,
        meta: [stayMeta(stay), queue ? "等候 " + durText(queue) : ""].filter(Boolean),
        tags: [...(catTag[cat] ? [{ label: cat, bg: catTag[cat] }] : []), ...(priorityTag[pri] ? [{ label: pri, bg: priorityTag[pri] }] : [])],
        actions: true,
        onPick: () => {},
        op: 1,
    };
}

export function poolRows(list: [string, string, string, number, number][]): Row[] {
    return list.map((p) => poolRow(p[0], p));
}
