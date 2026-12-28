// 一個行程正在編輯的內容：詳細頁直接在原地修改時使用。欄位的規則（自動的開始時間、停留和結束二選一）和編輯表單相同。
import { minutesOk } from "@toolbox/shared/ui/numberInput";
import { calcDurationMin, calcEndTime, normalizeTime, parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
import { MAX_HOUR } from "./clock.svelte";
import { CAT_TO_ZH } from "./docAdapter";
import {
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

/** 可以在詳細頁原地編輯的行程：一般行程。班機、飯店、入住和退房有自己的表單 */
export const editsInPlace = (d: ItemEditorDraft | null): d is ItemEditorDraft => d?.mode === "edit" && !/^(入住|退房) /.test(d.name);

/** 使用 ItemForm + ItemDetail 的模式：現有一般行程、新增行程，以及景點池新增與編輯 */
export const usesItemForm = (d: ItemEditorDraft | null): d is ItemEditorDraft =>
    editsInPlace(d) || d?.mode === "create" || d?.mode === "pool-create" || d?.mode === "pool-edit";

const posInt = (raw: string): number | undefined => {
    const n = Number(raw);
    return raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
};

// 編號是原本的順序，所以檢視和編輯時可以對到同一筆
const keyed = <T extends object>(list: T[]): Keyed<T>[] => list.map((x, i) => ({ ...x, _id: i }));
const timeOk = (t: string) => !t || normalizeTime(t, MAX_HOUR).valid;
const plain = <T extends Wrong>(list: T[]): Omit<T, keyof Wrong>[] => list.map(({ _id, _stay, _time, ...x }) => x);

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const LINKED: (keyof ItemEditorResult)[][] = [["name", "place"], ["start", "booked", "hold"], ["end", "duration"]];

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
    dayIndex = $state(0);
    #name = $state("");
    place = $state<ResolvedPlaceData | undefined>(undefined);
    start = $state("");
    booked = $state(false);
    hold = $state("");
    end = $state("");
    duration = $state("");
    queue = $state("");
    category = $state("");
    priority = $state("");
    subs = $state<Keyed<SubDraft>[]>([]);
    backups = $state<Keyed<BackupDraft>[]>([]);
    info = $state<Keyed<InfoDraft>[]>([]);
    notes = $state<Keyed<NoteDraft>[]>([]);
    #before: ItemEditorResult;
    readonly #hold: string;
    /** 離開時內容有錯：加 1，詳細頁把游標移到有錯的欄位 */
    attention = $state(0);
    #next: number;
    #pendingLookup: { has: () => boolean; wait: () => Promise<void> } | null = null;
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
    readonly nameInvalid = $derived.by(() => !this.name.trim() && (!this.isCreate || this.attention > 0 || this.dirty));
    readonly valid = $derived.by(() =>
        this.isPool
            ? !!this.name.trim() && this.#minutesOk
            : !!this.name.trim() && timeOk(this.start) && timeOk(this.end) && !this.endInvalid && this.#minutesOk && !this.badPart,
    );

    get isPool(): boolean {
        return this.mode === "pool-create" || this.mode === "pool-edit";
    }
    get isCreate(): boolean {
        return this.mode === "create" || this.mode === "pool-create";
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

    constructor(d: ItemEditorDraft) {
        this.mode = d.mode;
        this.autoStart = d.autoStart;
        this.dayIndex = d.dayIndex;
        this.#name = d.name;
        this.start = d.start;
        this.booked = d.booked;
        this.hold = this.#hold = d.hold;
        this.end = d.end;
        this.duration = d.duration;
        this.queue = d.queue;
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
        return !this.#minutesOk || !!this.badPart || !same(this.result(), this.#before);
    }

    /** 開始編輯之前的表單快照（給背景暫存草稿使用） */
    beforeSnapshot(): ItemEditorResult {
        return JSON.parse(JSON.stringify(this.#before)) as ItemEditorResult;
    }

    #minuteFields() {
        const { start, booked, duration, queue, hold } = this;
        return { start, booked, duration, queue, lead: "", hold, clearMin: "" };
    }

    #upsertInfo(k: string, v: string): void {
        if (!v) return;
        const row = this.info.find((f) => f.k === k);
        if (row) row.v = v;
        else this.info.push({ k, v, _id: this.#next++ });
    }

    /** 登記正在進行的地點搜尋／連結解析工作，供儲存與離開流程等待 */
    setPendingLookup(handler: { has: () => boolean; wait: () => Promise<void> } | null): void {
        this.#pendingLookup = handler;
    }

    hasPendingLookup(): boolean {
        return this.#pendingLookup?.has() ?? false;
    }

    async waitPendingLookup(): Promise<void> {
        if (!this.#pendingLookup) return;
        try {
            await this.#pendingLookup.wait();
        } catch {
            // 解析失敗時吞掉錯誤，確保儲存或離開仍保留輸入的文字
        }
    }

    /** 套用從地點搜尋或地圖連結解析到的地點資訊 */
    applyPlace(cand: ResolvedPlaceData): void {
        this.#name = cand.name;
        this.place = cand;
        if (cand.category && !this.category) {
            const zh = CAT_TO_ZH[cand.category];
            if (zh === "景點" || zh === "美食" || zh === "購物" || zh === "其他") {
                this.category = zh;
            }
        }
        if (cand.address) this.#upsertInfo("地址", cand.address);
        if (cand.openHours) this.#upsertInfo("營業時間", cand.openHours);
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
        else if (part === "info") this.info.push({ k: "營業時間", v: "", _id });
        else this.notes.push({ kind: "info", text: "", _id });
        return _id;
    }

    remove(part: PartName, id: number): void {
        const list = this[part] as { _id: number }[];
        const i = list.findIndex((x) => x._id === id);
        if (i >= 0) list.splice(i, 1);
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
