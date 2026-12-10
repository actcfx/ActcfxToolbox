// 把一天的範例資料整理成行程表的「列」和「卡片」，以及摘要、詳情和地圖的點。
// 這裡只放邏輯，不放顏色：顏色由元件依列的種類決定。

import { ic } from "./icons";
import type { IconName } from "./icons";
import { bookedTag, catTag, details, placeInfo, priorityTag, remindTag, tipTag } from "./sample";
import type { Day, Detail, Item } from "./sample";

// plain 一般行程；wait 附屬行程（排隊、入關、提前到機場、辦理退房）和彈性時間；anchor 飯店、班機（淺藍底）
export type RowKind = "plain" | "wait" | "anchor";

export interface Row {
    id: string;
    kind: RowKind;
    place: string;
    travel: string;
    legs?: Item["legs"];
    time: string;
    end: string;
    name: string;
    fixed: boolean;
    icon?: string;
    meta: string[];
    // 小字那行最前面的標籤（類別、必去／想去），和詳情、景點卡一樣
    tags?: { label: string; bg: string }[];
    warn?: string;
    // 有編輯和刪除（電腦滑過、手機往左滑）；editOnly 只能編輯（飯店在住宿裡改）
    actions?: boolean;
    editOnly?: boolean;
    // 彈性時間：空出來的分鐘數；被延後吃光時畫掉，後面接「沒有了」
    gap?: number;
    strike?: boolean;
    nameAfter?: string;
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
    onPick: () => void;
    op: number;
}

export interface Block {
    place: string;
    travel: { text: string; icon: string; legs: { icon: string; text: string }[] } | null;
    rows: Row[];
    ids: string[];
    op: number;
    travelOp: number;
    travelLocked: boolean;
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

const modeIcon: Record<string, IconName> = { 步行: "walk", 大眾運輸: "tram", 開車: "car", 飛機: "plane" };

export const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
};

export const addMin = (t: string, m: number) => {
    const x = toMin(t) + m;
    return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0");
};

export const durText = (m: number) => (m >= 60 ? Math.floor(m / 60) + " 小時" + (m % 60 ? " " + (m % 60) + " 分" : "") : m + " 分");

const travelMin = (t: string) => Number((t.match(/(\d+) 小時/) || [])[1] || 0) * 60 + Number((t.match(/(\d+) 分/) || [])[1] || 0);

// 交通字串「大眾運輸 15 分・…」→ 圖示和精簡的時間
export const travelOf = (t: string) => {
    const m = (t || "").match(/^(\S+) ([^・]+)/);
    return m ? { icon: ic[modeIcon[m[1]] || "tram"], text: m[2] } : { icon: "", text: t || "" };
};

const placeOf = (name: string) => name.replace(/^(入住|退房) /, "");

// 卡片名稱下面的小字：固定時間、停留多久、提前抵達；排隊已經是獨立的一列，不重複寫
const metaOf = (it: Item) => {
    const t = it.tag.replace(/排隊 \d+ 分・?/, "");
    return t ? [t] : [];
};

// 行程列的標籤：和詳情一樣，從類別（景點・必去…）取出有顏色的標籤
const tagsOf = (it: Item) => {
    const det = details[it.id] || placeInfo[it.name];
    const t = det ? det.cat.split("・").filter((l) => catTag[l] || priorityTag[l]).map((label) => ({ label, bg: catTag[label] || priorityTag[label] })) : [];
    return booked(it) ? [...t, { label: "預定", bg: bookedTag }] : t;
};

const durMin = (t?: string) => travelMin(t || "");

// 預定：行程本身有訂好的開始時間，或裡面有預定子行程
const booked = (it: { id: string; fixed: boolean }) => !!it.fixed || ((details[it.id] || {}).subs || []).some((x) => !!x[4]);

// 一天的行程表。pick(id) 決定點一列時做什麼（單日檢視、總覽、手機各自不同）
// 規則和畫布一樣：飯店和出發／退房／抵達是一列；班機和機場是一列；排隊、入關、提前到機場、辦理退房是附屬行程
// （放在主列前面的顯示開始時間，後面的顯示結束時間）；預定的前一個行程後面有彈性時間
export function buildDay(day: Day, pick: (id: string) => () => void, state: DayState, lastDay = false) {
    const rows: Row[] = [];
    // 飯店、班機的詳情要另外找（用名稱找 placeInfo）
    const extra: { id: string; name: string; time: string; end: string; fixed: boolean; place?: string }[] = [];

    // 飯店列：淺藍底、床；小字寫出發／退房／抵達；只能編輯
    const hotelRow = (name: string, time: string, label: string, id: string, travel = ""): Row => ({
        id, kind: "anchor", place: name, travel, time, end: "", name, fixed: false, icon: ic.bed, meta: [label], tags: [], actions: true, editOnly: true, onPick: pick(id), op: 1,
    });
    // 附屬行程：灰字、沙漏、只有一個時間，和主列同一個 id
    const waitRow = (id: string, place: string, time: string, label: string, travel = "", legs?: Item["legs"]): Row => ({
        id, kind: "wait", place, travel, legs, time, end: "", name: label, fixed: false, icon: ic.wait, meta: [], onPick: pick(id), op: 1,
    });
    // 班機列：和飯店列一樣，飛機圖示；起飛、降落是預定時間；可以編輯和刪除
    const flightRow = (it: Item, label: string): Row => ({ ...hotelRow(it.name, it.time, label, it.id), icon: ic.plane, fixed: true, editOnly: false });

    // 早上離開飯店：最後一天、或當晚住另一間飯店時是退房（後面接「辦理退房 15 分」），其他天是出發
    if (day.start) {
        const checkout = lastDay || !day.back || day.back.name !== day.start.name;
        extra.push({ id: "hotel-am", name: day.start.name, time: day.start.time, end: "", fixed: false });
        rows.push(hotelRow(day.start.name, day.start.time, checkout ? "退房" : "出發", "hotel-am"));
        if (checkout) rows.push(waitRow("hotel-am", day.start.name, addMin(day.start.time, 15), "辦理退房 15 分"));
    }

    day.items.forEach((it, idx) => {
        if (it.flight === "depart") {
            rows.push({ ...waitRow(it.id, it.place || it.name, addMin(it.time, -durMin(it.lead)), "提前 " + it.lead + "到機場", it.travel, it.legs), warn: it.warn });
            rows.push(flightRow(it, "起飛"));
            return;
        }
        if (it.flight === "arrive") {
            rows.push(flightRow(it, "降落"));
            rows.push({ ...waitRow(it.id, it.place || it.name, addMin(it.time, durMin(it.clear)), it.clear || "入關"), icon: ic.passport });
            return;
        }
        const place = it.place || placeOf(it.name);
        // 彈性時間：預定行程的前一個行程結束到該出發去預定之間空出來的時間，屬於前一個行程
        const prev = idx > 0 ? day.items[idx - 1] : null;
        if (it.fixed && prev && prev.end) {
            const tr = travelMin((it.travel || "").split("・")[0]);
            const gap = toMin(it.time) - tr - toMin(prev.end);
            if (gap > 0) rows.push({ id: prev.id, kind: "wait", place: prev.place || placeOf(prev.name), travel: "", time: addMin(it.time, -tr), end: "", name: "彈性時間 " + durText(gap), fixed: false, icon: ic.clock, gap, meta: [], onPick: pick(prev.id), op: 1 });
        }
        const q = Number((it.tag.match(/排隊 (\d+) 分/) || [])[1] || 0);
        if (q) rows.push(waitRow(it.id, place, addMin(it.time, -q), "排隊等候", it.travel, it.legs));
        rows.push({
            id: it.id, kind: "plain", place, travel: q ? "" : it.travel, legs: q ? undefined : it.legs,
            time: it.time, end: it.end, name: it.name, fixed: it.fixed, hold: it.hold, meta: metaOf(it), tags: tagsOf(it), warn: it.warn, actions: true, onPick: pick(it.id), op: 1,
        });
    });

    // 晚上：交通 + 飯店列（抵達）；最後一天不回飯店就沒有
    const backTime = ((day.times.split("・")[1] || "").match(/^(\d{1,2}:\d{2}) 回飯店$/) || [])[1];
    if (day.back && backTime) {
        const last = day.items[day.items.length - 1];
        const travel = day.back.mode + " " + durText(toMin(backTime) - toMin(last.end));
        extra.push({ id: "hotel-pm", name: day.back.name, time: backTime, end: "", fixed: false });
        rows.push(hotelRow(day.back.name, backTime, "抵達", "hotel-pm", travel));
    }

    // 晚到：點「+N」後，這一列和後面的時間都延後，遇到預定就停；預定趕不上就標「來不及」。
    // 還沒按的「+N」：後面的行程也先標「+N」、彈性時間顯示剩多少、會趕不上的預定標「來不及」（點了一樣切換成延後）
    // 預定會不會趕不上：晚到保留時間以內是「勉強」，超過才是「來不及」（點了一樣切換延後）
    const judge = (r: Row, arrive: number, click?: () => void, key?: string) => {
        const by = arrive - toMin(r.time);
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
    for (const r of rows) {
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
        if (r.warn && /^\+\d+$/.test(r.warn)) {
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
        } else if (pend && r.fixed) {
            const arrive = prevEnd ? toMin(prevEnd) + pend + travelMin(r.travel) : 0;
            judge(r, arrive, pendClick, pendKey);
            pend = 0;
        } else if (pend && r.time) {
            r.warn = "+" + pend;
            r.onWarn = pendClick;
            r.lateKey = pendKey;
        } else if (shift && r.fixed) {
            const arrive = prevEnd ? toMin(prevEnd) + travelMin(r.travel) : 0;
            judge(r, arrive, toggleNow, nowKey);
            shift = 0;
        }
        if (shift && r.time) {
            r.delayed = true;
            r.newTime = addMin(r.time, shift);
            r.newEnd = r.end ? addMin(r.end, shift) : "";
            r.onWarn = r.onWarn || toggleNow;
            r.lateKey = r.lateKey || nowKey;
        }
        if (r.time) prevEnd = r.delayed ? r.newEnd || r.newTime || "" : r.end || r.time;
    }

// 同一地點、中間沒有交通的列合併成一張卡片
    const blocks: Block[] = [];
    for (const r of rows) {
        const last = blocks[blocks.length - 1];
        if (last && !r.travel && last.place === r.place) {
            last.rows.push(r);
            last.ids.push(r.id);
            continue;
        }
        const t = travelOf(r.travel);
        const legs = r.legs ? r.legs.map(([k, text]) => ({ icon: ic[k], text })) : r.travel ? [{ icon: t.icon, text: r.travel }] : [];
        blocks.push({ place: r.place, travel: r.travel ? { text: t.text, icon: t.icon, legs } : null, rows: [r], ids: [r.id], op: 1, travelOp: 1, travelLocked: false });
    }
    return { rows, blocks, extra };
}

// 選了行程時：其他卡片、同一張卡片的其他列、所有交通都變淡，交通也不能點
// 回傳新的物件（不改原本的），Svelte 才知道畫面要更新
export function applySelection(blocks: Block[], isOn: (b: Block) => boolean, selId: string): Block[] {
    return blocks.map((b) => {
        const on = !selId || isOn(b);
        return {
            ...b,
            op: on ? 1 : 0.45,
            travelOp: on && selId ? 0.45 : 1,
            travelLocked: !!selId,
            selId,
            rows: b.rows.map((r) => ({ ...r, op: on && selId && r.id !== selId ? 0.45 : 1 })),
        };
    });
}

// 延後幾分鐘會傳到當天最後（從點過的「+15」開始，遇到固定時間就停）
const backShift = (day: Day, late: Record<string, boolean>) => {
    let shift = 0;
    for (const it of day.items) {
        if (it.warn && /^\+\d+$/.test(it.warn)) shift = late[day.n + ":" + it.id] ? Number(it.warn.slice(1)) : 0;
        else if (shift && it.fixed) shift = 0;
    }
    return shift;
};

// 每天的摘要：行程數、出發、回飯店（延後時回飯店也跟著改）
export function statsOf(day: Day, late: Record<string, boolean>): Stat[] {
    const [o, b] = day.times.split("・");
    const s: Stat[] = [
        { icon: ic.list, text: day.count.replace(" 個行程", ""), label: "行程數" },
        { icon: ic.out, text: o.replace(" 出發", ""), label: "出發" },
    ];
    if (/^\d{1,2}:\d{2} 回飯店$/.test(b || "")) {
        const back = b.replace(" 回飯店", "");
        const shift = backShift(day, late);
        s.push(shift ? { icon: ic.home, text: addMin(back, shift), old: back, label: "回飯店（延後）" } : { icon: ic.home, text: back, label: "回飯店" });
    }
    return s;
}

export interface Sel {
    name: string;
    start: string;
    end: string;
    fixed: boolean;
    tags: { label: string; bg: string }[];
    // 住宿、交通沒有子行程和備案
    places: boolean;
    subs: { time: string; name: string; note: string; tags: { label: string; bg: string }[]; booked: boolean; meet: string; via: string }[];
    backups: { name: string; note: string }[];
    info: { k: string; v: string; icon: string }[];
    // 注意事項：踩雷、資訊和提醒放在同一個清單，用標籤區分
    notes: { kind: string; bg: string; text: string }[];
}

const infoIcon: Record<string, IconName> = { 集合地點: "loc", 預約方式: "card", 營業時間: "clock", 交通: "tram", 地址: "loc", 門票: "cart", 入住: "bed", 退房: "out", 訂單: "card", 航班: "plane" };

// 行程詳情：一般行程、飯店和班機
export function detailOf(day: Day, extra: ReturnType<typeof buildDay>["extra"], id: string): Sel | null {
    const it = day.items.find((x) => x.id === id) || extra.find((x) => x.id === id);
    if (!it) return null;
    const isStay = /飯店$/.test(it.name);
    const det: Detail = details[it.id] || placeInfo[it.name] || { cat: isStay ? "住宿" : /機場/.test(it.place || it.name) ? "交通" : "行程", subs: [], info: [], tips: [], more: [] };
    const tagOf = (label: string) => ({ label, bg: catTag[label] || priorityTag[label] || remindTag });
    // 有時間的子行程依時間排，沒有時間的放在最後
    const subs = [...det.subs.filter((x) => x[0]).sort((a, b) => a[0].localeCompare(b[0])), ...det.subs.filter((x) => !x[0])];
    return {
        name: it.name,
        start: it.time,
        end: it.end,
        fixed: it.fixed,
        tags: [...det.cat.split("・").filter((l) => catTag[l] || priorityTag[l]).map(tagOf), ...(booked(it) ? [{ label: "預定", bg: bookedTag }] : [])],
        places: det.cat !== "住宿" && det.cat !== "交通",
        subs: subs.map(([time, name, , note, bk, cat]) => ({ time, name, note, tags: cat ? [tagOf(cat)] : [], booked: !!bk, meet: bk?.meet || "", via: bk?.via || "" })),
        backups: (det.backups || []).map(([name, note]) => ({ name, note })),
        info: det.info.map(([k, v]) => ({ k, v, icon: ic[infoIcon[k] || "loc"] })),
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
}

export const stopsOf = (day: Day) => day.items.filter((it) => !it.name.startsWith("退房"));

export function pinsOf(day: Day, spots: [number, number][], selId: string, big: number, small: number): Pin[] {
    return stopsOf(day).map((it, i) => ({ n: String(i + 1), x: spots[i % spots.length][0], y: spots[i % spots.length][1], size: it.id === selId ? big : small, on: !selId || it.id === selId }));
}

// 景點池卡片
export function poolCards(list: [string, string, string, string, string][]) {
    return list.map(([name, cat, pri, stay, queue]) => ({
        name,
        tags: [...(catTag[cat] ? [{ label: cat, bg: catTag[cat] }] : []), ...(priorityTag[pri] ? [{ label: pri, bg: priorityTag[pri] }] : [])],
        stats: [stay && { icon: ic.clock, text: stay, label: "停留" }, queue && { icon: ic.wait, text: queue, label: "排隊" }].filter(Boolean) as Stat[],
    }));
}
