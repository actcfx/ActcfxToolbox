// 飯店住宿編輯與新增表單的響應式狀態與驗證邏輯：供 StayEditor、editFlow 與單元測試共用。
import { normalizeTime, parseTimeMin } from "@toolbox/shared/ui/timeInput";
import { plannedCheckInEarly } from "../lib/stays";
import type { InfoDraft, NoteDraft, ResolvedPlaceData } from "./itemPatch";
import type { StayEditorDraft, StayEditorResult } from "./stayPatch";

type Keyed<T> = T & { _id: number };

const keyed = <T extends object>(list: T[]): Keyed<T>[] => list.map((x, i) => ({ ...x, _id: i }));
const plain = <T extends { _id: number }>(list: T[]): Omit<T, "_id">[] => list.map(({ _id, ...x }) => x);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export class StayForm {
    readonly mode: "create" | "edit";
    readonly stayId?: string;
    readonly placeId?: string;
    #name = $state("");
    place = $state<ResolvedPlaceData | undefined>(undefined);
    checkInDate = $state("");
    checkInTime = $state("");
    checkOutDate = $state("");
    checkOutTime = $state("");
    plannedCheckIn = $state("");
    plannedCheckOut = $state("");
    luggageBefore = $state(false);
    luggageAfter = $state(false);
    info = $state<Keyed<InfoDraft>[]>([]);
    notes = $state<Keyed<NoteDraft>[]>([]);
    /** 離開或送出時內容有錯：加 1，表單把游標移到有錯的欄位 */
    attention = $state(0);
    #before: StayEditorResult;
    #next: number;
    #pendingLookups = new Map<string, { has: () => boolean; wait: () => Promise<void> }>();

    readonly nameInvalid = $derived.by(() => !this.name.trim() && this.attention > 0);
    readonly datesValid = $derived.by(() => !!this.checkInDate && !!this.checkOutDate && this.checkOutDate > this.checkInDate);
    readonly checkInTimeValid = $derived.by(
        () => !this.checkInTime || (parseTimeMin(this.checkInTime) !== null && normalizeTime(this.checkInTime).valid),
    );
    readonly checkOutTimeValid = $derived.by(
        () => !this.checkOutTime || (parseTimeMin(this.checkOutTime) !== null && normalizeTime(this.checkOutTime).valid),
    );
    readonly plannedInValid = $derived.by(
        () => !this.plannedCheckIn || (parseTimeMin(this.plannedCheckIn) !== null && normalizeTime(this.plannedCheckIn).valid),
    );
    readonly plannedOutValid = $derived.by(
        () => !this.plannedCheckOut || (parseTimeMin(this.plannedCheckOut) !== null && normalizeTime(this.plannedCheckOut).valid),
    );
    readonly plannedInEarly = $derived.by(
        () => this.plannedInValid && this.checkInTimeValid && plannedCheckInEarly(this.plannedCheckIn, this.checkInTime.trim() || "15:00"),
    );
    readonly timesValid = $derived.by(
        () => this.checkInTimeValid && this.checkOutTimeValid && this.plannedInValid && !this.plannedInEarly && this.plannedOutValid,
    );
    readonly valid = $derived.by(() => !!this.name.trim() && this.datesValid && this.timesValid);

    get isCreate(): boolean {
        return this.mode === "create";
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

    get dirty(): boolean {
        return !same(this.result(), this.#before);
    }

    constructor(d: StayEditorDraft) {
        this.mode = d.mode;
        this.stayId = d.stayId;
        this.placeId = d.placeId;
        this.#name = d.name;
        this.checkInDate = d.checkInDate;
        this.checkInTime = d.checkInTime;
        this.checkOutDate = d.checkOutDate;
        this.checkOutTime = d.checkOutTime;
        this.plannedCheckIn = d.plannedCheckIn;
        this.plannedCheckOut = d.plannedCheckOut;
        this.luggageBefore = d.luggageBefore;
        this.luggageAfter = d.luggageAfter;
        this.info = keyed(d.info);
        this.notes = keyed(d.notes);
        this.#before = this.result();
        this.#next = Math.max(d.info.length, d.notes.length);
    }

    setCheckInDate(nextIn: string, checkOutOpts: { value: string }[]): void {
        this.checkInDate = nextIn;
        if (this.checkOutDate <= nextIn) {
            const nextOpt = checkOutOpts.find((o) => o.value > nextIn);
            if (nextOpt) this.checkOutDate = nextOpt.value;
        }
    }

    #upsertInfo(k: string, v: string): void {
        if (!v) return;
        const row = this.info.find((f) => f.k === k);
        if (row) row.v = v;
        else this.info.push({ k, v, _id: this.#next++ });
    }

    /** 套用從地點搜尋或地圖連結解析到的地點資訊 */
    applyPlace(cand: ResolvedPlaceData): void {
        this.#name = cand.name;
        this.place = cand;
        if (cand.address) this.#upsertInfo("地址", cand.address);
        if (cand.openHours) this.#upsertInfo("營業時間", cand.openHours);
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

    add(part: "info" | "notes"): number {
        const _id = this.#next++;
        if (part === "info") {
            const key = this.info.some((f) => f.k === "地址") ? "訂單" : "地址";
            this.info.push({ k: key, v: "", _id });
        } else {
            this.notes.push({ kind: "info", text: "", _id });
        }
        return _id;
    }

    remove(part: "info" | "notes", id: number): void {
        const list = this[part] as { _id: number }[];
        const i = list.findIndex((x) => x._id === id);
        if (i >= 0) list.splice(i, 1);
    }

    result(): StayEditorResult {
        return {
            name: this.name.trim(),
            checkInDate: this.checkInDate,
            checkInTime: this.checkInTime.trim() || "15:00",
            checkOutDate: this.checkOutDate,
            checkOutTime: this.checkOutTime.trim() || "11:00",
            plannedCheckIn: this.plannedCheckIn.trim(),
            plannedCheckOut: this.plannedCheckOut.trim(),
            luggageBefore: this.luggageBefore,
            luggageAfter: this.luggageAfter,
            info: plain(this.info).filter((x) => x.v.trim()),
            notes: plain(this.notes).filter((x) => x.text.trim()),
            ...(this.place ? { place: { ...this.place } } : {}),
        };
    }
}
