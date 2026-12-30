// 一個行程正在編輯的內容：詳細頁直接在原地修改時使用。欄位的規則（自動的開始時間、停留和結束二選一、交通班次五種運具與三種顯示模式）和編輯表單相同。
import { minutesOk } from "@toolbox/shared/ui/numberInput";
import { calcDurationMin, calcEndTime, normalizeTime, parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
import { isValidIataInput, normalizeIata } from "../lib/airports";
import type { TransitMode, TransitShow } from "../lib/schema";
import {
    cleanTransit,
    TRANSIT_META,
    transitDisplayName,
    transitDurationMin,
    transitHasArrive,
    transitHasDepart,
} from "../lib/transit";
import { MAX_HOUR } from "./clock.svelte";
import { CAT_TO_ZH } from "./docAdapter";
import {
    partAskName,
    shownMinutes,
    type BackupDraft,
    type InfoDraft,
    type ItemEditorDraft,
    type ItemEditorMode,
    type ItemEditorResult,
    type NoteDraft,
    type ResolvedPlaceData,
    type SubDraft,
} from "./itemPatch";
import { catTag, remindTag } from "./tags";
import type { Sel } from "./timeline";

export type PartName = "subs" | "backups" | "info" | "notes";
// _stay、_time 是子行程或備案輸入錯誤的內容；stay、time 還是原本的值
type Wrong = { _id: number; _stay?: string; _time?: string };
type Keyed<T> = T & Wrong;

/** 可以在詳細頁原地編輯的行程：所有時間軸項目（一般行程、交通班次、飯店、入住和退房） */
export const editsInPlace = (d: ItemEditorDraft | null): d is ItemEditorDraft =>
    d?.mode === "transit" || d?.mode === "edit" || d?.mode === "hotel-am" || d?.mode === "hotel-pm";

/** 使用 ItemForm + ItemDetail 的模式：現有一般行程、交通班次、新增行程／交通班次，以及景點池新增與編輯 */
export const usesItemForm = (d: ItemEditorDraft | null): d is ItemEditorDraft =>
    editsInPlace(d) || d?.mode === "create" || d?.mode === "transit-create" || d?.mode === "pool-create" || d?.mode === "pool-edit";

const posInt = (raw: string): number | undefined => {
    const n = Number(raw);
    return raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
};

// 編號是原本的順序，所以檢視和編輯時可以對到同一筆
const keyed = <T extends object>(list: T[]): Keyed<T>[] => list.map((x, i) => ({ ...x, _id: i }));
const timeOk = (t: string) => !t || normalizeTime(t, MAX_HOUR).valid;
const plain = <T extends Wrong>(list: T[]): Omit<T, keyof Wrong>[] => list.map(({ _id, _stay, _time, ...x }) => x);

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const LINKED: (keyof ItemEditorResult)[][] = [
    ["name", "place"],
    ["start", "booked", "hold"],
    ["end", "duration"],
    ["transit", "fromPlaceData", "toPlaceData", "lead", "clearName", "clearMin"],
];

/** 沒有改過的欄位用 now（目前資料的內容），才不會蓋掉其他裝置剛才的修改。互相有關的欄位一起決定 */
export function mergeFormResult(before: ItemEditorResult, mine: ItemEditorResult, now: ItemEditorResult): ItemEditorResult {
    const out: Record<string, unknown> = { ...mine };
    const keys = new Set([...Object.keys(mine), ...Object.keys(before), ...Object.keys(now)]);
    const single = [...keys]
        .filter((k) => !LINKED.some((g) => g.includes(k as keyof ItemEditorResult)))
        .map((k) => [k as keyof ItemEditorResult]);
    for (const group of [...LINKED, ...single]) {
        if (group.every((k) => same(mine[k], before[k]))) {
            for (const k of group) out[k] = now[k];
        }
    }
    return out as unknown as ItemEditorResult;
}

/** 檢查表單修改是否已套用在目前資料上，避免重開時重複寫入並產生多餘復原步驟 */
export function isFormResultApplied(before: ItemEditorResult, mine: ItemEditorResult, cur: ItemEditorResult): boolean {
    return same(mergeFormResult(before, mine, cur), cur);
}

export class ItemForm {
    readonly mode: ItemEditorMode;
    readonly autoStart: string;
    readonly checkout: boolean;
    readonly stayKind: "checkin" | "checkout" | undefined;
    readonly #dates: string[];
    readonly #timezone: string;
    dayIndex = $state(0);
    #name = $state("");
    place = $state<ResolvedPlaceData | undefined>(undefined);
    start = $state("");
    booked = $state(false);
    hold = $state("");
    end = $state("");
    duration = $state("");
    queue = $state("");
    transitMode = $state<TransitMode>("flight");
    transitShow = $state<TransitShow>("arrive");
    transitLine = $state("");
    transitTrainType = $state("");
    transitNo = $state("");
    transitCar = $state("");
    transitSeat = $state("");
    #transitFrom = $state("");
    transitFromTerminal = $state("");
    transitFromPlace = $state("");
    fromPlaceData = $state<ResolvedPlaceData | undefined>(undefined);
    #transitTo = $state("");
    transitToTerminal = $state("");
    transitToPlace = $state("");
    toPlaceData = $state<ResolvedPlaceData | undefined>(undefined);
    departDate = $state("");
    departTime = $state("");
    arriveDate = $state("");
    arriveTime = $state("");
    lead = $state("");
    clearName = $state("");
    clearMin = $state("");
    category = $state("");
    priority = $state("");
    subs = $state<Keyed<SubDraft>[]>([]);
    backups = $state<Keyed<BackupDraft>[]>([]);
    info = $state<Keyed<InfoDraft>[]>([]);
    notes = $state<Keyed<NoteDraft>[]>([]);
    #before: ItemEditorResult;
    readonly #hold: string;
    readonly #lead: string;
    readonly #clearMin: string;
    /** 離開時內容有錯：加 1，詳細頁把游標移到有錯的欄位 */
    attention = $state(0);
    #next: number;
    #pendingLookups = new Map<string, { has: () => boolean; wait: () => Promise<void> }>();
    // 打開預約時自動填入的開始時間
    #filled = "";
    // 子行程卡片的順序：編輯中不重新排序，正在輸入的卡片才不會移動
    #order: number[];

    readonly effStart = $derived.by(() => (this.start ? (parseTimeMin(this.start) !== null ? this.start : "") : this.autoStart));
    readonly endAuto = $derived.by(() => (this.end ? "" : calcEndTime(this.effStart, this.duration)));
    readonly effEnd = $derived.by(() => rollPastMidnight(this.effStart, this.end));
    readonly #mins = $derived.by(() => (this.end ? calcDurationMin(this.effStart, this.effEnd) : null));
    readonly minAuto = $derived.by(() => (this.duration ? "" : this.end ? (this.#mins !== null ? String(this.#mins) : "？") : "0"));
    readonly endInvalid = $derived.by(() => !!this.end && parseTimeMin(this.end) !== null && parseTimeMin(this.effStart) !== null && this.#mins === null);
    readonly #minutesOk = $derived.by(() => shownMinutes({ ...this.#minuteFields(), mode: this.mode }).every(minutesOk));
    /** 有錯的子行程或備案（"subs:編號"、"backups:編號"），它的欄位可能還沒打開 */
    readonly badPart = $derived.by(() => {
        const sub = this.subs.find((s) => !timeOk(s.time) || s._time !== undefined || s._stay !== undefined);
        const backup = this.backups.find((b) => b._stay !== undefined);
        return sub ? "subs:" + sub._id : backup ? "backups:" + backup._id : "";
    });
    readonly nameInvalid = $derived.by(() => !this.name.trim() && this.attention > 0);
    readonly hotelStartMissing = $derived(this.isHotelAm && !this.start.trim());
    readonly hotelStartInvalid = $derived(
        this.isHotelAm &&
            (this.start.trim() ? parseTimeMin(this.start) === null || !normalizeTime(this.start, 23).valid : this.attention > 0),
    );
    readonly transitFromMissing = $derived.by(() =>
        !this.isTransit
            ? false
            : this.transitShow === "both"
              ? !this.#transitFrom.trim()
              : this.transitShow === "depart"
                ? !this.#transitFrom.trim() && !this.name.trim()
                : false,
    );
    readonly transitToMissing = $derived.by(() =>
        !this.isTransit
            ? false
            : this.transitShow === "both"
              ? !this.#transitTo.trim()
              : this.transitShow === "arrive"
                ? !this.#transitTo.trim() && !this.name.trim()
                : false,
    );
    readonly transitFromFormatInvalid = $derived.by(
        () => this.isTransit && this.transitMode === "flight" && !!this.#transitFrom.trim() && !isValidIataInput(this.#transitFrom),
    );
    readonly transitToFormatInvalid = $derived.by(
        () => this.isTransit && this.transitMode === "flight" && !!this.#transitTo.trim() && !isValidIataInput(this.#transitTo),
    );
    readonly transitFromInvalid = $derived.by(() => this.transitFromFormatInvalid || (this.transitFromMissing && this.attention > 0));
    readonly transitToInvalid = $derived.by(() => this.transitToFormatInvalid || (this.transitToMissing && this.attention > 0));
    readonly #departTimeMissing = $derived.by(
        () => this.isTransit && transitHasDepart({ show: this.transitShow }) && !this.departTime.trim(),
    );
    readonly #arriveTimeMissing = $derived.by(
        () => this.isTransit && transitHasArrive({ show: this.transitShow }) && !this.arriveTime.trim(),
    );
    readonly departTimeInvalid = $derived.by(
        () =>
            this.isTransit &&
            transitHasDepart({ show: this.transitShow }) &&
            (this.departTime.trim()
                ? parseTimeMin(this.departTime) === null || !normalizeTime(this.departTime, MAX_HOUR).valid
                : this.attention > 0),
    );
    readonly #transitDur = $derived.by(() => {
        if (!this.isTransit || this.transitShow !== "both") return undefined;
        if (parseTimeMin(this.departTime) === null || parseTimeMin(this.arriveTime) === null) return undefined;
        if (!normalizeTime(this.departTime, MAX_HOUR).valid || !normalizeTime(this.arriveTime, MAX_HOUR).valid) return undefined;
        const fallback = this.#dates[this.dayIndex] || this.departDate || this.arriveDate || "2027-01-01";
        return transitDurationMin(
            {
                mode: this.transitMode,
                show: this.transitShow,
                from: this.#transitFrom,
                to: this.#transitTo,
                departDate: this.departDate || fallback,
                departTime: this.departTime,
                arriveDate: this.arriveDate || this.departDate || fallback,
                arriveTime: this.arriveTime,
            },
            fallback,
            this.#timezone,
        );
    });
    readonly arriveTimeNegative = $derived.by(
        () => this.isTransit && this.transitShow === "both" && this.#transitDur !== undefined && this.#transitDur < 0,
    );
    readonly arriveTimeInvalid = $derived.by(
        () =>
            this.isTransit &&
            transitHasArrive({ show: this.transitShow }) &&
            (this.arriveTime.trim()
                ? parseTimeMin(this.arriveTime) === null || !normalizeTime(this.arriveTime, MAX_HOUR).valid || this.arriveTimeNegative
                : this.attention > 0),
    );
    readonly valid = $derived.by(() => {
        if (this.isPool) return !!this.name.trim() && this.#minutesOk;
        if (this.isHotelAm) return !!this.name.trim() && !this.hotelStartMissing && !this.hotelStartInvalid;
        if (this.isHotelPm) return !!this.name.trim();
        if (this.isStayItem) return !!this.name.trim() && timeOk(this.start) && timeOk(this.end) && !this.endInvalid && this.#minutesOk;
        if (this.isTransit) {
            const isFlight = this.transitMode === "flight";
            const fromOk = isFlight ? isValidIataInput(this.#transitFrom) : true;
            const toOk = isFlight ? isValidIataInput(this.#transitTo) : true;
            const hasFrom = isFlight ? !!normalizeIata(this.#transitFrom) : !!this.#transitFrom.trim();
            const hasTo = isFlight ? !!normalizeIata(this.#transitTo) : !!this.#transitTo.trim();
            const endpointsOk =
                this.transitShow === "both"
                    ? hasFrom && hasTo
                    : this.transitShow === "depart"
                      ? hasFrom || !!this.name.trim()
                      : hasTo || !!this.name.trim();
            return (
                endpointsOk &&
                fromOk &&
                toOk &&
                !this.#departTimeMissing &&
                !this.#arriveTimeMissing &&
                !this.departTimeInvalid &&
                !this.arriveTimeInvalid &&
                this.#minutesOk
            );
        }
        return !!this.name.trim() && timeOk(this.start) && timeOk(this.end) && !this.endInvalid && this.#minutesOk && !this.badPart;
    });

    get isPool(): boolean {
        return this.mode === "pool-create" || this.mode === "pool-edit";
    }
    get isHotelAm(): boolean {
        return this.mode === "hotel-am";
    }
    get isHotelPm(): boolean {
        return this.mode === "hotel-pm";
    }
    get isHotel(): boolean {
        return this.isHotelAm || this.isHotelPm;
    }
    get isStayItem(): boolean {
        return this.mode === "edit" && !!this.stayKind;
    }
    get isTransit(): boolean {
        return this.mode === "transit" || this.mode === "transit-create";
    }
    get isCreate(): boolean {
        return this.mode === "create" || this.mode === "transit-create" || this.mode === "pool-create";
    }

    get name(): string {
        return this.#name;
    }
    set name(v: string) {
        this.#name = v;
        if (this.place && v.trim() !== this.place.name.trim()) {
            this.place = undefined;
        }
    }

    get transitFrom(): string {
        return this.#transitFrom;
    }
    set transitFrom(v: string) {
        this.#transitFrom = v;
        if (this.fromPlaceData && v.trim() !== this.fromPlaceData.name.trim()) {
            this.fromPlaceData = undefined;
            this.transitFromPlace = "";
        }
    }

    get transitTo(): string {
        return this.#transitTo;
    }
    set transitTo(v: string) {
        this.#transitTo = v;
        if (this.toPlaceData && v.trim() !== this.toPlaceData.name.trim()) {
            this.toPlaceData = undefined;
            this.transitToPlace = "";
        }
    }

    constructor(d: ItemEditorDraft, dates: string[] = [], timezone = "Asia/Tokyo") {
        this.mode = d.mode;
        this.autoStart = d.autoStart;
        this.checkout = !!d.checkout;
        this.stayKind = d.stayKind ?? (/^入住 /.test(d.name) ? "checkin" : /^退房 /.test(d.name) ? "checkout" : undefined);
        this.#dates = dates;
        this.#timezone = timezone;
        this.dayIndex = d.dayIndex;
        this.#name = d.name;
        this.start = d.start;
        this.booked = d.booked;
        this.hold = this.#hold = d.hold;
        this.end = d.end;
        this.duration = d.duration;
        this.queue = d.queue;
        this.transitMode = d.transitMode ?? "flight";
        this.transitShow = d.transitShow ?? "arrive";
        this.transitLine = d.transitLine ?? "";
        this.transitTrainType = d.transitTrainType ?? "";
        this.transitNo = d.transitNo ?? "";
        this.transitCar = d.transitCar ?? "";
        this.transitSeat = d.transitSeat ?? "";
        this.#transitFrom = d.transitFrom ?? "";
        this.transitFromTerminal = d.transitFromTerminal ?? "";
        this.transitFromPlace = d.transitFromPlace ?? "";
        this.#transitTo = d.transitTo ?? "";
        this.transitToTerminal = d.transitToTerminal ?? "";
        this.transitToPlace = d.transitToPlace ?? "";
        const dayDate = dates[d.dayIndex] ?? "";
        this.departDate = d.departDate || (transitHasDepart({ show: this.transitShow }) ? dayDate : "");
        this.departTime = d.departTime ?? (transitHasDepart({ show: this.transitShow }) ? d.start : "");
        this.arriveDate = d.arriveDate || (transitHasArrive({ show: this.transitShow }) ? dayDate : "");
        this.arriveTime = d.arriveTime ?? (transitHasArrive({ show: this.transitShow }) ? d.start : d.end);
        this.lead = this.#lead = d.lead;
        this.clearName = d.clearName;
        this.clearMin = this.#clearMin = d.clearMin;
        this.category = d.category;
        this.priority = d.priority;
        this.subs = keyed(d.subs);
        this.backups = keyed(d.backups);
        this.info = keyed(d.info);
        this.notes = keyed(d.notes);
        this.#before = this.result();
        this.#next = Math.max(...[d.subs, d.backups, d.info, d.notes].map((x) => x.length));
        this.#order = [...this.subs].sort((a, b) => (!a.time ? 1 : 0) - (!b.time ? 1 : 0) || a.time.localeCompare(b.time)).map((s) => s._id);
    }

    /** 有修改；輸入錯誤的分鐘數不會出現在 result，也算有修改，離開時才會留在編輯 */
    get dirty(): boolean {
        if (this.isPool) return !this.#minutesOk || !same(this.result(), this.#before);
        if (this.isHotel) return !same(this.result(), this.#before);
        if (this.isStayItem) return !this.#minutesOk || !same(this.result(), this.#before);
        if (this.isTransit) {
            const iataErr = this.transitMode === "flight" && (!isValidIataInput(this.#transitFrom) || !isValidIataInput(this.#transitTo));
            return !this.#minutesOk || iataErr || !same(this.result(), this.#before);
        }
        return !this.#minutesOk || !!this.badPart || !same(this.result(), this.#before);
    }

    /** 開始編輯之前的表單快照（給背景暫存草稿使用） */
    beforeSnapshot(): ItemEditorResult {
        return JSON.parse(JSON.stringify(this.#before)) as ItemEditorResult;
    }

    #minuteFields() {
        const { start, booked, duration, queue, hold, transitMode, transitShow, lead, clearMin } = this;
        return { start, booked, duration, queue, lead, hold, clearMin, transitMode, transitShow };
    }

    #upsertInfo(k: string, v: string): void {
        if (!v) return;
        const row = this.info.find((f) => f.k === k);
        if (row) row.v = v;
        else this.info.push({ k, v, _id: this.#next++ });
    }

    /** 登記正在進行的地點搜尋／連結解析工作，供儲存與離開流程等待 */
    setPendingLookup(handler: { has: () => boolean; wait: () => Promise<void> } | null, slot = "name"): void {
        if (handler) this.#pendingLookups.set(slot, handler);
        else this.#pendingLookups.delete(slot);
    }

    hasPendingLookup(): boolean {
        for (const h of this.#pendingLookups.values()) {
            if (h.has()) return true;
        }
        return false;
    }

    async waitPendingLookup(): Promise<void> {
        for (const h of [...this.#pendingLookups.values()]) {
            try {
                await h.wait();
            } catch {
                // 解析失敗時吞掉錯誤，確保儲存或離開仍保留輸入的文字
            }
        }
    }

    /** 套用從地點搜尋或地圖連結解析到的地點資訊 */
    applyPlace(cand: ResolvedPlaceData): void {
        this.#name = cand.name;
        this.place = cand;
        if (!this.isTransit && !this.isHotel && !this.isStayItem && cand.category && !this.category) {
            const zh = CAT_TO_ZH[cand.category];
            if (zh === "景點" || zh === "美食" || zh === "購物" || zh === "其他") {
                this.category = zh;
            }
        }
        if (cand.address) this.#upsertInfo("地址", cand.address);
        if (cand.openHours) this.#upsertInfo("營業時間", cand.openHours);
    }

    applyFromPlace(cand: ResolvedPlaceData): void {
        this.#transitFrom = cand.name;
        this.fromPlaceData = cand;
        this.transitFromPlace = "";
    }

    applyToPlace(cand: ResolvedPlaceData): void {
        this.#transitTo = cand.name;
        this.toPlaceData = cand;
        this.transitToPlace = "";
    }

    /** 子行程、備案的停留時間：有錯時只記下打過的字，刪掉錯的字就恢復原本的數字 */
    setStay(row: Keyed<{ stay?: number }>, text: string): void {
        if (!minutesOk(text)) row._stay = text;
        else if (text !== "" || row._stay === undefined) [row.stay, row._stay] = [Number(text), undefined];
        else row._stay = undefined;
    }

    /** 子行程的時間，規則和停留時間相同 */
    setTime(row: Keyed<{ time: string }>, text: string): void {
        if (!timeOk(text)) row._time = text;
        else if (text !== "" || row._time === undefined) [row.time, row._time] = [text, undefined];
        else row._time = undefined;
    }

    /** 沒有改過的欄位用 now（目前資料的內容），才不會蓋掉其他裝置剛才的修改。互相有關的欄位一起決定 */
    changes(now: ItemEditorResult): ItemEditorResult {
        return mergeFormResult(this.#before, this.result(), now);
    }

    /** 新增一筆空白的內容，回傳它的編號 */
    add(part: PartName): number {
        const _id = this.#next++;
        if (part === "subs") this.subs.push({ time: "", name: "", stay: 0, note: "", category: "", meet: "", via: "", _id });
        else if (part === "backups") this.backups.push({ name: "", note: "", _id });
        else if (part === "info") {
            const key = this.isTransit
                ? this.info.some((f) => f.k === "訂單")
                    ? "其他"
                    : "訂單"
                : this.isHotel || this.isStayItem
                  ? this.info.some((f) => f.k === "地址")
                      ? "訂單"
                      : "地址"
                  : "營業時間";
            this.info.push({ k: key, v: "", _id });
        } else this.notes.push({ kind: "info", text: "", _id });
        return _id;
    }

    /** 刪除子行程或備案時要問的名稱；undefined 是整列都空白，直接刪除 */
    askName(part: "subs" | "backups", id: number): string | undefined {
        return partAskName((this[part] as Keyed<SubDraft | BackupDraft>[]).find((x) => x._id === id));
    }

    remove(part: PartName, id: number): void {
        const list = this[part] as { _id: number }[];
        const i = list.findIndex((x) => x._id === id);
        if (i >= 0) list.splice(i, 1);
    }

    /** 切換運具種類：更新預設名稱與緩衝分鐘、清掉被隱藏且無效的欄位 */
    setTransitMode(next: TransitMode): void {
        if (next === this.transitMode) return;
        const prevMeta = TRANSIT_META[this.transitMode];
        const nextMeta = TRANSIT_META[next];
        if ((this.transitMode === "flight") !== (next === "flight")) {
            this.fromPlaceData = undefined;
            this.toPlaceData = undefined;
            this.transitFromPlace = "";
            this.transitToPlace = "";
        }
        if (this.mode === "transit-create") {
            if (this.lead === prevMeta.leadPlaceholder) this.lead = nextMeta.leadPlaceholder;
            if (!this.clearMin || this.clearMin === (prevMeta.clearPlaceholder ?? "")) {
                this.clearMin = nextMeta.clearPlaceholder ?? "";
            }
        }
        if (!this.clearName || this.clearName === (prevMeta.clearName ?? "")) {
            this.clearName = nextMeta.clearName ?? "";
        }
        if (!nextMeta.hasClear && !minutesOk(this.clearMin)) {
            this.clearMin = this.#clearMin;
        }
        this.transitMode = next;
    }

    /** 切換時間軸顯示方式：保留既有的日期與時間，並還原被隱藏且輸入錯誤的分鐘欄位 */
    setTransitShow(next: TransitShow): void {
        if (next === this.transitShow) return;
        const prev = this.transitShow;
        const fallbackDate = this.#dates[this.dayIndex] ?? "";
        if (next === "depart") {
            if (!this.departDate) this.departDate = this.arriveDate || fallbackDate;
            if (!this.departTime) {
                this.departTime = this.mode === "transit-create" && prev === "arrive" && this.arriveTime === "12:00" ? "18:00" : this.arriveTime;
            }
            if (!minutesOk(this.clearMin)) this.clearMin = this.#clearMin;
        } else if (next === "arrive") {
            if (!this.arriveDate) this.arriveDate = this.departDate || fallbackDate;
            if (!this.arriveTime) {
                this.arriveTime = this.mode === "transit-create" && prev === "depart" && this.departTime === "18:00" ? "12:00" : this.departTime;
            }
            if (!minutesOk(this.lead)) this.lead = this.#lead;
        } else {
            if (!this.departDate) this.departDate = this.arriveDate || fallbackDate;
            if (!this.arriveDate) this.arriveDate = this.departDate || fallbackDate;
            if (!this.departTime) this.departTime = this.mode === "transit-create" ? "10:00" : "";
            if (!this.arriveTime) this.arriveTime = this.mode === "transit-create" ? "12:00" : "";
        }
        this.transitShow = next;
    }

    /** 預約要有固定的開始時間：沒有時用目前推算的時間；取消預約時，這樣填入的時間也一起取消 */
    setBooked(on: boolean): void {
        this.booked = on;
        // 欄位要收起來了，輸入錯誤的內容不留著
        if (!on && !minutesOk(this.hold)) this.hold = this.#hold;
        if (on && !this.start) this.start = this.#filled = this.effStart;
        else if (!on && this.#filled && this.start === this.#filled) this.start = this.#filled = "";
    }

    /** 行程卡要用的子行程和備案：at 是編號，順序和檢視時相同，新增的排在最後 */
    cards(sel: Sel): Sel {
        const tags = (c?: string) => (c ? [{ label: c, bg: catTag[c] || remindTag }] : []);
        const subs = this.subs.map((s) => ({
            at: s._id,
            time: s.time,
            name: s.name || "子行程",
            stay: s.stay,
            note: s.note,
            tags: tags(s.category),
            booked: !!(s.meet || s.via),
            meet: s.meet,
            via: s.via,
        }));
        return {
            ...sel,
            subs: [...this.#order.flatMap((id) => subs.find((s) => s.at === id) ?? []), ...subs.filter((s) => !this.#order.includes(s.at))],
            backups: this.backups.map((b) => ({ name: b.name || "備案", note: b.note, stay: b.stay ?? 0, tags: tags(b.category) })),
        };
    }

    result(): ItemEditorResult {
        if (this.isHotel) {
            return {
                dayIndex: this.dayIndex,
                name: this.name.trim(),
                ...(this.place ? { place: { ...this.place } } : {}),
                start: this.isHotelAm ? this.start : "",
                booked: false,
                end: "",
                category: "",
                priority: "",
                subs: [],
                backups: [],
                info: plain(this.info).filter((x) => x.v.trim()),
                notes: plain(this.notes).filter((x) => x.text.trim()),
            };
        }
        if (this.isStayItem) {
            return {
                dayIndex: this.dayIndex,
                name: this.name.trim(),
                ...(this.place ? { place: { ...this.place } } : {}),
                start: this.start,
                booked: false,
                hold: undefined,
                end: this.effEnd,
                duration: this.end ? undefined : posInt(this.duration),
                queue: undefined,
                category: "",
                priority: "",
                subs: [],
                backups: [],
                info: plain(this.info).filter((x) => x.v.trim()),
                notes: plain(this.notes).filter((x) => x.text.trim()),
            };
        }
        if (this.isTransit) {
            const meta = TRANSIT_META[this.transitMode];
            const hasDep = transitHasDepart({ show: this.transitShow });
            const hasArr = transitHasArrive({ show: this.transitShow });
            let targetDayIndex = this.dayIndex;
            if (this.#dates.length > 0) {
                const anchorDate = hasDep ? this.departDate : this.arriveDate;
                const found = anchorDate ? this.#dates.indexOf(anchorDate) : -1;
                if (found >= 0) targetDayIndex = found;
            }
            const departDate = hasDep ? this.departDate || this.#dates[targetDayIndex] || undefined : undefined;
            const arriveDate = hasArr
                ? this.arriveDate || (this.transitShow === "both" ? departDate : this.#dates[targetDayIndex]) || undefined
                : undefined;
            const departTime = hasDep ? this.departTime || undefined : undefined;
            const arriveTime = hasArr ? this.arriveTime || undefined : this.arriveTime || undefined;
            const transit = cleanTransit({
                mode: this.transitMode,
                show: this.transitShow,
                line: this.transitLine,
                trainType: this.transitTrainType,
                number: this.transitNo,
                car: this.transitCar,
                seat: this.transitSeat,
                from: this.#transitFrom,
                fromTerminal: this.transitFromTerminal,
                fromPlace: this.transitFromPlace || undefined,
                to: this.#transitTo,
                toTerminal: this.transitToTerminal,
                toPlace: this.transitToPlace || undefined,
                departDate,
                departTime,
                arriveDate,
                arriveTime,
            });
            const name = transitDisplayName(transit, this.name);
            return {
                dayIndex: targetDayIndex,
                name,
                ...(this.place ? { place: { ...this.place } } : {}),
                ...(this.fromPlaceData ? { fromPlaceData: { ...this.fromPlaceData } } : {}),
                ...(this.toPlaceData ? { toPlaceData: { ...this.toPlaceData } } : {}),
                start: hasDep ? this.departTime : this.arriveTime,
                booked: this.transitShow === "arrive",
                end: this.transitShow === "both" ? this.arriveTime : "",
                transit,
                lead: hasDep ? posInt(this.lead) : undefined,
                clearName: hasArr && meta.hasClear ? (this.clearName || meta.clearName || "入關").trim() || meta.clearName || "入關" : undefined,
                clearMin: hasArr && meta.hasClear ? posInt(this.clearMin) : undefined,
                category: "交通",
                priority: "",
                subs: [],
                backups: [],
                info: plain(this.info).filter((x) => x.v.trim()),
                notes: plain(this.notes).filter((x) => x.text.trim()),
            };
        }
        return {
            dayIndex: this.dayIndex,
            name: this.name.trim(),
            ...(this.place ? { place: { ...this.place } } : {}),
            start: this.start,
            booked: !!this.start && this.booked,
            hold: this.start && this.booked ? (posInt(this.hold) ?? 10) : undefined,
            end: this.effEnd,
            duration: this.end ? undefined : posInt(this.duration),
            queue: posInt(this.queue),
            category: this.category,
            priority: this.priority,
            // 沒有填內容的不儲存
            subs: plain(this.subs).filter((x) => x.name.trim()),
            backups: plain(this.backups).filter((x) => x.name.trim()),
            info: plain(this.info).filter((x) => x.v.trim()),
            notes: plain(this.notes).filter((x) => x.text.trim()),
        };
    }
}
