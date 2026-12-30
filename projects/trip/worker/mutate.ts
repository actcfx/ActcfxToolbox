// AI 透過 MCP 寫入行程的資料驗證、保護規則與批次執行邏輯。
// 只依賴 Yjs、schema.ts 與 ops.ts，不依賴 Durable Object，方便在暫存 Y.Doc 試跑與單元測試。
import * as Y from "yjs";
import { z } from "zod";
import {
    AUTO_ORIGIN,
    addBooking,
    addExpense,
    addItem,
    addMember,
    addPlace,
    addPoolEntry,
    addStay,
    addTransfer,
    batchCommit,
    moveItem,
    readDoc,
    removeBooking,
    removeDay,
    removeExpense,
    removeItem,
    removeMember,
    removePlace,
    removePoolEntry,
    removeStay,
    removeTransfer,
    reorderDay,
    reorderPool,
    replaceExpense,
    setTransferMethod,
    swapBackup,
    updateBooking,
    updateDay,
    updateItem,
    updateMember,
    updatePlace,
    updatePoolEntry,
    updateSettlement,
    updateStay,
    updateTrip,
} from "../src/lib/ops";
import { writeMigrateLegacyFlights } from "../src/lib/migrateTransit";
import { withoutPayments } from "../src/lib/payment";
import { formatMoney } from "../src/lib/split";
import { TRANSIT_META, transitDisplayName } from "../src/lib/transit";
import {
    BackupItem,
    Booking,
    Category,
    Day,
    DayReturn,
    Expense,
    InfoEntry,
    Item,
    Member,
    PayMethod,
    Place,
    PoolEntry,
    Priority,
    Reminder,
    Stay,
    StayTime,
    SubItem,
    Tip,
    Transfer,
    Transit,
    Travel,
    TripInfo,
    validate,
    type TripDoc,
} from "../src/lib/schema";
import { findDay } from "./view";
import { categoryOf, priorityOf, resolveNoTagFlag } from "../src/lib/tagOf";

const MAX_BATCH = 50;

const optNull = <T extends z.ZodType>(schema: T) =>
    (schema instanceof z.ZodOptional ? (schema.unwrap() as z.ZodType) : schema).nullable().optional();

const PlaceInput = Place.omit({ id: true }).extend({ id: z.string().min(1).optional() });
const PlacePatch = z
    .object({
        name: optNull(Place.shape.name),
        googlePlaceId: optNull(Place.shape.googlePlaceId),
        lat: optNull(Place.shape.lat),
        lng: optNull(Place.shape.lng),
        address: optNull(Place.shape.address),
        category: optNull(Category),
        priority: optNull(Priority),
        duration: optNull(Place.shape.duration),
        leadTime: optNull(Place.shape.leadTime),
        queue: optNull(Place.shape.queue),
        openHours: optNull(Place.shape.openHours),
        info: optNull(z.array(InfoEntry)),
        url: optNull(Place.shape.url),
        notes: optNull(Place.shape.notes),
        tips: optNull(z.array(Tip)),
    })
    .strict();

const PoolPatch = z
    .object({
        place: optNull(PoolEntry.shape.place),
        name: optNull(PoolEntry.shape.name),
        category: optNull(Category),
        priority: optNull(Priority),
        duration: optNull(PoolEntry.shape.duration),
        leadTime: optNull(PoolEntry.shape.leadTime),
        queue: optNull(PoolEntry.shape.queue),
        info: optNull(z.array(InfoEntry)),
        tips: optNull(z.array(Tip)),
        notes: optNull(PoolEntry.shape.notes),
    })
    .strict();

const ItemPatch = z
    .object({
        place: optNull(Item.shape.place),
        title: optNull(Item.shape.title),
        kind: optNull(z.string()),
        stay: optNull(z.string()),
        category: optNull(Category),
        priority: optNull(Priority),
        start: optNull(Item.shape.start),
        end: optNull(Item.shape.end),
        endPinned: optNull(Item.shape.endPinned),
        booked: optNull(Item.shape.booked),
        hold: optNull(Item.shape.hold),
        delay: optNull(Item.shape.delay),
        transit: optNull(Transit),
        window: optNull(Item.shape.window),
        duration: optNull(Item.shape.duration),
        leadTime: optNull(Item.shape.leadTime),
        queue: optNull(Item.shape.queue),
        clear: optNull(Item.shape.clear),
        endTimezone: optNull(Item.shape.endTimezone),
        travel: optNull(Travel),
        subs: optNull(z.array(SubItem)),
        backups: optNull(z.array(BackupItem)),
        info: optNull(z.array(InfoEntry)),
        tips: optNull(z.array(Tip)),
        reminders: optNull(z.array(Reminder)),
        actualEnd: optNull(Item.shape.actualEnd),
        skipped: optNull(Item.shape.skipped),
        notes: optNull(Item.shape.notes),
    })
    .strict();

const TripPatch = z
    .object({
        title: optNull(TripInfo.shape.title),
        start: optNull(TripInfo.shape.start),
        end: optNull(TripInfo.shape.end),
        timezone: optNull(TripInfo.shape.timezone),
        currency: optNull(TripInfo.shape.currency),
        rates: optNull(TripInfo.shape.rates),
        ratesUpdated: optNull(TripInfo.shape.ratesUpdated),
        dayStart: optNull(TripInfo.shape.dayStart),
        notes: optNull(TripInfo.shape.notes),
    })
    .strict();

const DayPatch = z
    .object({
        timezone: optNull(Day.shape.timezone),
        title: optNull(Day.shape.title),
        startTime: optNull(Day.shape.startTime),
        startPlace: optNull(Day.shape.startPlace),
        startName: optNull(Day.shape.startName),
        back: optNull(DayReturn),
        notes: optNull(Day.shape.notes),
    })
    .strict();

const StayInput = Stay.omit({ id: true });
const StayPatch = z
    .object({
        place: optNull(Stay.shape.place),
        checkIn: optNull(StayTime),
        checkOut: optNull(StayTime),
        plannedCheckIn: optNull(Stay.shape.plannedCheckIn),
        plannedCheckOut: optNull(Stay.shape.plannedCheckOut),
        luggage: optNull(Stay.shape.luggage),
        booking: optNull(Stay.shape.booking),
        notes: optNull(Stay.shape.notes),
    })
    .strict();

const BookingInput = Booking.omit({ id: true });
const BookingPatch = z
    .object({
        provider: optNull(Booking.shape.provider),
        orderNo: optNull(Booking.shape.orderNo),
        url: optNull(Booking.shape.url),
        price: optNull(Booking.shape.price),
        currency: optNull(Booking.shape.currency),
        notes: optNull(Booking.shape.notes),
    })
    .strict();

const MemberInput = z.object({ name: Member.shape.name }).strict();
const MemberPatch = z
    .object({
        name: optNull(Member.shape.name),
        color: optNull(Member.shape.color),
    })
    .strict();

export const ExpenseCreateInput = Expense.omit({ id: true }).extend({ title: Expense.shape.title.optional() });
export const ExpenseReplaceInput = Expense.extend({ title: Expense.shape.title.optional() });
const TransferInput = Transfer.omit({ id: true });

export const AddToPoolEntrySchema = z
    .object({
        name: PoolEntry.shape.name,
        placeId: z.string().min(1).optional(),
        place: PlaceInput.optional(),
        category: Category.optional(),
        priority: Priority.optional(),
        duration: PoolEntry.shape.duration,
        leadTime: PoolEntry.shape.leadTime,
        queue: PoolEntry.shape.queue,
        info: PoolEntry.shape.info,
        tips: PoolEntry.shape.tips,
        notes: PoolEntry.shape.notes,
        index: z.number().int().min(0).optional(),
    })
    .strict();

export const AddItemEntrySchema = z
    .object({
        day: z.coerce.string().min(1),
        index: z.number().int().min(0).optional(),
        afterItemId: z.string().min(1).optional(),
        fromPoolId: z.string().min(1).optional(),
        removeFromPool: z.boolean().optional(),
        placeId: z.string().min(1).optional(),
        place: PlaceInput.optional(),
        title: Item.shape.title,
        category: Category.optional(),
        priority: Priority.optional(),
        start: Item.shape.start,
        end: Item.shape.end,
        endPinned: Item.shape.endPinned,
        booked: Item.shape.booked,
        hold: Item.shape.hold,
        delay: Item.shape.delay,
        transit: Transit.optional(),
        window: Item.shape.window,
        duration: Item.shape.duration,
        leadTime: Item.shape.leadTime,
        queue: Item.shape.queue,
        clear: Item.shape.clear,
        endTimezone: Item.shape.endTimezone,
        travel: Travel.optional(),
        subs: Item.shape.subs,
        backups: Item.shape.backups,
        info: Item.shape.info,
        tips: Item.shape.tips,
        reminders: Item.shape.reminders,
        actualEnd: Item.shape.actualEnd,
        skipped: Item.shape.skipped,
        notes: Item.shape.notes,
    })
    .strict();

export const UpdateItemEntrySchema = z
    .object({
        id: z.string().min(1),
        day: z.coerce.string().optional(),
        patch: ItemPatch,
    })
    .strict();

export const UpdatePoolEntrySchema = z
    .object({
        id: z.string().min(1),
        patch: PoolPatch,
    })
    .strict();

export const MoveEntrySchema = z.discriminatedUnion("action", [
    z
        .object({
            action: z.literal("move_item"),
            id: z.string().min(1),
            fromDay: z.coerce.string().optional(),
            toDay: z.coerce.string().min(1),
            toIndex: z.number().int().min(0).optional(),
            afterItemId: z.string().min(1).optional(),
        })
        .strict(),
    z
        .object({
            action: z.literal("pool_to_day"),
            poolId: z.string().min(1),
            toDay: z.coerce.string().min(1),
            toIndex: z.number().int().min(0).optional(),
            afterItemId: z.string().min(1).optional(),
            keepInPool: z.boolean().optional(),
            start: Item.shape.start,
            duration: Item.shape.duration,
            notes: Item.shape.notes,
        })
        .strict(),
    z
        .object({
            action: z.literal("item_to_pool"),
            id: z.string().min(1),
            fromDay: z.coerce.string().optional(),
            poolIndex: z.number().int().min(0).optional(),
        })
        .strict(),
    z
        .object({
            action: z.literal("reorder_day"),
            day: z.coerce.string().min(1),
            ids: z.array(z.string().min(1)),
        })
        .strict(),
    z
        .object({
            action: z.literal("reorder_pool"),
            ids: z.array(z.string().min(1)),
        })
        .strict(),
    z
        .object({
            action: z.literal("swap_backup"),
            id: z.string().min(1),
            day: z.coerce.string().optional(),
            backupId: z.string().min(1),
        })
        .strict(),
]);

export const DeleteItemTargetSchema = z
    .object({
        id: z.string().min(1),
        day: z.coerce.string().optional(),
    })
    .strict();

export const UpdateDayTargetSchema = z
    .object({
        day: z.coerce.string().min(1),
        patch: DayPatch,
    })
    .strict();

export const MutateCommand = z.discriminatedUnion("kind", [
    z
        .object({
            kind: z.literal("add_to_pool"),
            entries: z.array(AddToPoolEntrySchema).min(1).max(MAX_BATCH),
        })
        .strict(),
    z
        .object({
            kind: z.literal("add_items"),
            items: z.array(AddItemEntrySchema).min(1).max(MAX_BATCH),
        })
        .strict(),
    z
        .object({
            kind: z.literal("update_items"),
            items: z.array(UpdateItemEntrySchema).max(MAX_BATCH).optional(),
            pool: z.array(UpdatePoolEntrySchema).max(MAX_BATCH).optional(),
        })
        .strict()
        .refine((v) => (v.items?.length ?? 0) + (v.pool?.length ?? 0) > 0 && (v.items?.length ?? 0) + (v.pool?.length ?? 0) <= MAX_BATCH, {
            message: `items 和 pool 合計必須有 1 到 ${MAX_BATCH} 筆`,
        }),
    z
        .object({
            kind: z.literal("move_items"),
            moves: z.array(MoveEntrySchema).min(1).max(MAX_BATCH),
        })
        .strict(),
    z
        .object({
            kind: z.literal("delete_items"),
            items: z.array(DeleteItemTargetSchema).max(MAX_BATCH).optional(),
            pool: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
        })
        .strict()
        .refine((v) => (v.items?.length ?? 0) + (v.pool?.length ?? 0) > 0 && (v.items?.length ?? 0) + (v.pool?.length ?? 0) <= MAX_BATCH, {
            message: `items 和 pool 合計必須有 1 到 ${MAX_BATCH} 筆`,
        }),
    z
        .object({
            kind: z.literal("update_trip"),
            trip: TripPatch.optional(),
            days: z.array(UpdateDayTargetSchema).max(MAX_BATCH).optional(),
            removeDays: z.array(z.coerce.string().min(1)).max(MAX_BATCH).optional(),
        })
        .strict()
        .refine((v) => Boolean(v.trip && Object.keys(v.trip).length) || Boolean(v.days?.length) || Boolean(v.removeDays?.length), {
            message: "至少要提供 trip、days 或 removeDays 其中一項修改",
        }),
    z
        .object({
            kind: z.literal("manage_places"),
            add: z.array(PlaceInput).max(MAX_BATCH).optional(),
            update: z.array(z.object({ id: z.string().min(1), patch: PlacePatch }).strict()).max(MAX_BATCH).optional(),
            remove: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
        })
        .strict()
        .refine((v) => {
            const total = (v.add?.length ?? 0) + (v.update?.length ?? 0) + (v.remove?.length ?? 0);
            return total > 0 && total <= MAX_BATCH;
        }, { message: `add、update 與 remove 合計必須有 1 到 ${MAX_BATCH} 筆` }),
    z
        .object({
            kind: z.literal("manage_stays_and_bookings"),
            addStays: z.array(StayInput).max(MAX_BATCH).optional(),
            updateStays: z.array(z.object({ id: z.string().min(1), patch: StayPatch }).strict()).max(MAX_BATCH).optional(),
            removeStays: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
            addBookings: z.array(BookingInput).max(MAX_BATCH).optional(),
            updateBookings: z.array(z.object({ id: z.string().min(1), patch: BookingPatch }).strict()).max(MAX_BATCH).optional(),
            removeBookings: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
        })
        .strict()
        .refine((v) => {
            const total =
                (v.addStays?.length ?? 0) +
                (v.updateStays?.length ?? 0) +
                (v.removeStays?.length ?? 0) +
                (v.addBookings?.length ?? 0) +
                (v.updateBookings?.length ?? 0) +
                (v.removeBookings?.length ?? 0);
            return total > 0 && total <= MAX_BATCH;
        }, { message: `住宿與訂單操作合計必須有 1 到 ${MAX_BATCH} 筆` }),
    z
        .object({
            kind: z.literal("manage_expenses_and_members"),
            addMembers: z.array(MemberInput).max(MAX_BATCH).optional(),
            updateMembers: z.array(z.object({ id: z.string().min(1), patch: MemberPatch }).strict()).max(MAX_BATCH).optional(),
            removeMembers: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
            addExpenses: z.array(ExpenseCreateInput).max(MAX_BATCH).optional(),
            replaceExpenses: z.array(ExpenseReplaceInput).max(MAX_BATCH).optional(),
            removeExpenses: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
            settlement: z
                .object({
                    currency: TripInfo.shape.currency.optional(),
                    byCurrency: z.boolean().optional(),
                })
                .strict()
                .optional(),
            addTransfers: z.array(TransferInput).max(MAX_BATCH).optional(),
            updateTransfers: z.array(z.object({ id: z.string().min(1), patch: z.object({ method: PayMethod.nullable() }).strict() }).strict()).max(MAX_BATCH).optional(),
            removeTransfers: z.array(z.string().min(1)).max(MAX_BATCH).optional(),
        })
        .strict()
        .refine((v) => {
            const total =
                (v.addMembers?.length ?? 0) +
                (v.updateMembers?.length ?? 0) +
                (v.removeMembers?.length ?? 0) +
                (v.addExpenses?.length ?? 0) +
                (v.replaceExpenses?.length ?? 0) +
                (v.removeExpenses?.length ?? 0) +
                (v.settlement && Object.keys(v.settlement).length > 0 ? 1 : 0) +
                (v.addTransfers?.length ?? 0) +
                (v.updateTransfers?.length ?? 0) +
                (v.removeTransfers?.length ?? 0);
            return total > 0 && total <= MAX_BATCH;
        }, { message: `成員、花費與結算操作合計必須有 1 到 ${MAX_BATCH} 筆` }),
]);

export const MutateRequest = z
    .object({
        rev: z.string().min(1).max(64).optional(),
        summary: z.string().max(120).optional(),
        force: z.boolean().optional(),
        command: MutateCommand,
    })
    .strict();

export type MutateRequest = z.infer<typeof MutateRequest>;
export type MutateCommand = z.infer<typeof MutateCommand>;

export type MutateErrorCode = "bad_request" | "conflict" | "protected" | "not_found";

export class MutateError extends Error {
    constructor(
        public readonly status: 400 | 409,
        public readonly code: MutateErrorCode,
        message: string,
        public readonly rev?: string,
    ) {
        super(message);
    }
}

export interface CreatedIds {
    places?: string[];
    pool?: string[];
    items?: string[];
    stays?: string[];
    bookings?: string[];
    members?: string[];
    expenses?: string[];
}

export interface MutationOutcome {
    summary: string;
    created: CreatedIds;
    warnings: string[];
    deletions: string[];
    affectedDays: string[];
}

const STAY_PROTECTED_FIELDS = new Set(["start", "place", "kind", "stay", "title"]);
const BOOKED_PROTECTED_FIELDS = new Set(["start", "end", "endPinned", "booked", "transit", "delay", "endTimezone", "skipped"]);

/** 計算目前行程內容的 12 碼 SHA-256 摘要，作為樂觀鎖定版本號（rev）。AI 讀到的行程沒有收款方式，所以不算進去 */
export async function docRev(doc: TripDoc): Promise<string> {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(withoutPayments(doc))));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

function itemLabel(doc: TripDoc, it: Item): string {
    const placeName = it.place ? doc.places.find((p) => p.id === it.place)?.name : undefined;
    const transitName = it.transit ? transitDisplayName(it.transit) : "";
    const base = it.title || placeName || transitName || it.id;
    return it.kind === "checkin" ? `入住 ${base}` : it.kind === "checkout" ? `退房 ${base}` : base;
}

function poolLabel(doc: TripDoc, entry: PoolEntry): string {
    const placeName = entry.place ? doc.places.find((p) => p.id === entry.place)?.name : undefined;
    return entry.name || placeName || entry.id;
}

function resolveDayIndex(doc: TripDoc, day: string): number {
    const di = findDay(doc, day);
    if (di < 0) {
        const list = doc.days.map((d, i) => `${i + 1}（${d.date}）`).join("、");
        throw new MutateError(400, "not_found", `找不到這一天：${day}。可以用的日期：${list || "這個行程還沒有日期"}`);
    }
    return di;
}

function locateItem(doc: TripDoc, id: string, day?: string): { di: number; date: string; idx: number; item: Item } {
    if (day !== undefined && day.trim() !== "") {
        const di = resolveDayIndex(doc, day);
        const d = doc.days[di];
        const idx = d.items.findIndex((x) => x.id === id);
        if (idx < 0) throw new MutateError(400, "not_found", `在 ${d.date} 找不到項目：${id}`);
        return { di, date: d.date, idx, item: d.items[idx] };
    }
    for (let di = 0; di < doc.days.length; di++) {
        const d = doc.days[di];
        const idx = d.items.findIndex((x) => x.id === id);
        if (idx >= 0) return { di, date: d.date, idx, item: d.items[idx] };
    }
    throw new MutateError(400, "not_found", `找不到行程項目：${id}`);
}

function isProtectedItem(it: Item): boolean {
    return Boolean(it.booked || it.transit);
}

function isStayAutoItem(it: Item): boolean {
    return Boolean(it.kind && it.stay);
}

function protectedDesc(doc: TripDoc, date: string, it: Item): string {
    const kind = it.transit ? TRANSIT_META[it.transit.mode].label : "已預約";
    const time = it.start ? ` ${it.start}` : "";
    return `${kind}「${itemLabel(doc, it)}」（id：${it.id}，${date}${time}）`;
}

function forceWarning(doc: TripDoc, date: string, it: Item, action: string): string {
    const time = it.start ? ` ${it.start}` : "";
    return `已使用 force ${action}已預約／交通班次項目「${itemLabel(doc, it)}」（${date}${time}），請提醒使用者核對時間。`;
}

function defaultSummary(cmd: MutateCommand): string {
    switch (cmd.kind) {
        case "add_to_pool":
            return `新增 ${cmd.entries.length} 筆景點池項目`;
        case "add_items":
            return `新增 ${cmd.items.length} 筆行程項目`;
        case "update_items": {
            const parts: string[] = [];
            if (cmd.items?.length) parts.push(`${cmd.items.length} 筆行程項目`);
            if (cmd.pool?.length) parts.push(`${cmd.pool.length} 筆景點池項目`);
            return `修改${parts.join("與")}`;
        }
        case "move_items":
            return `調整 ${cmd.moves.length} 筆行程位置或備案`;
        case "delete_items": {
            const parts: string[] = [];
            if (cmd.items?.length) parts.push(`${cmd.items.length} 筆行程項目`);
            if (cmd.pool?.length) parts.push(`${cmd.pool.length} 筆景點池項目`);
            return `刪除${parts.join("與")}`;
        }
        case "update_trip":
            return "修改行程或日期設定";
        case "manage_places":
            return "管理地點清單";
        case "manage_stays_and_bookings":
            return "管理住宿與訂單";
        case "manage_expenses_and_members":
            return "管理成員、花費與結算";
    }
}

function pushCreated<K extends keyof CreatedIds>(created: CreatedIds, key: K, id: string) {
    const arr = created[key] ?? [];
    arr.push(id);
    created[key] = arr;
}

function addAffected(set: Set<string>, date: string | undefined) {
    if (date) set.add(date);
}

/** 決定在目標日期要插入的位置（支援 afterItemId 或 index） */
function insertPosForDay(doc: TripDoc, date: string, index?: number, afterItemId?: string, excludeId?: string): number {
    const d = doc.days.find((x) => x.date === date);
    if (!d) return 0;
    const list = excludeId ? d.items.filter((x) => x.id !== excludeId) : d.items;
    if (afterItemId !== undefined) {
        const idx = list.findIndex((x) => x.id === afterItemId);
        if (idx < 0) throw new MutateError(400, "not_found", `在 ${date} 找不到 afterItemId：${afterItemId}`);
        return idx + 1;
    }
    if (index === undefined) return list.length;
    return Math.min(Math.max(0, index), list.length);
}

/** 確保受保護項目的陣列中沒有被誤動（用於 reorder_day） */
function checkReorderProtected(doc: TripDoc, date: string, curItems: Item[], ids: string[], force: boolean, blocked: string[], warnings: string[]) {
    const curIds = curItems.map((x) => x.id);
    const curSet = new Set(curIds);
    const seen = new Set(ids);
    const nextIds = [...ids.filter((x) => curSet.has(x)), ...curIds.filter((x) => !seen.has(x))];
    for (const it of curItems) {
        if (!isProtectedItem(it)) continue;
        const oldIdx = curIds.indexOf(it.id);
        const newIdx = nextIds.indexOf(it.id);
        if (oldIdx !== newIdx) {
            if (!force) blocked.push(protectedDesc(doc, date, it));
            else warnings.push(forceWarning(doc, date, it, "調整順序："));
        }
    }
}

/** 在單一 Yjs transaction 內套用批次修改，並回傳摘要、新增 id、提醒、刪除清單與受影響日期 */
export function applyTripMutation(doc: Y.Doc, who: string, req: MutateRequest): MutationOutcome {
    const cmd = req.command;
    const force = Boolean(req.force);
    const summary = req.summary?.trim() || defaultSummary(cmd);
    const created: CreatedIds = {};
    const warnings: string[] = [];
    const deletions: string[] = [];
    const affected = new Set<string>();
    const blocked: string[] = [];

    writeMigrateLegacyFlights(doc, AUTO_ORIGIN);
    batchCommit(doc, who, summary, () => {
        const ensurePlace = (placeId?: string, place?: z.infer<typeof PlaceInput>): string | undefined => {
            if (place) {
                const newPlaceId = addPlace(doc, who, place);
                pushCreated(created, "places", newPlaceId);
                return newPlaceId;
            }
            if (placeId) {
                const cur = readDoc(doc);
                if (!cur.places.some((p) => p.id === placeId)) {
                    throw new MutateError(400, "not_found", `找不到地點：${placeId}`);
                }
                return placeId;
            }
            return undefined;
        };

        switch (cmd.kind) {
            case "add_to_pool": {
                for (const entry of cmd.entries) {
                    if (!entry.name && !entry.placeId && !entry.place) {
                        throw new MutateError(400, "bad_request", "景點池項目至少需要 name、placeId 或 place 其中一項。");
                    }
                    const pid = ensurePlace(entry.placeId, entry.place);
                    const { place: _p, placeId: _pid, index, ...rest } = entry;
                    const id = addPoolEntry(doc, who, { ...rest, ...(pid ? { place: pid } : {}) }, index);
                    pushCreated(created, "pool", id);
                }
                break;
            }

            case "add_items": {
                for (const entry of cmd.items) {
                    let cur = readDoc(doc);
                    const di = resolveDayIndex(cur, entry.day);
                    const date = cur.days[di].date;
                    let poolSource: PoolEntry | undefined;
                    if (entry.fromPoolId) {
                        poolSource = cur.pool.find((p) => p.id === entry.fromPoolId);
                        if (!poolSource) throw new MutateError(400, "not_found", `在景點池找不到項目：${entry.fromPoolId}`);
                    }
                    const pid = ensurePlace(entry.placeId, entry.place) ?? poolSource?.place;
                    const title = entry.title ?? poolSource?.name;
                    if (entry.transit?.fromPlace && !cur.places.some((p) => p.id === entry.transit!.fromPlace)) {
                        throw new MutateError(400, "not_found", `找不到出發地點：${entry.transit.fromPlace}`);
                    }
                    if (entry.transit?.toPlace && !cur.places.some((p) => p.id === entry.transit!.toPlace)) {
                        throw new MutateError(400, "not_found", `找不到抵達地點：${entry.transit.toPlace}`);
                    }
                    const hasTransitInfo = Boolean(
                        entry.transit && (entry.transit.from || entry.transit.to || entry.transit.number || entry.transit.line),
                    );
                    if (!pid && !title && !hasTransitInfo) {
                        throw new MutateError(400, "bad_request", "新增行程項目至少需要 title、placeId、place、有效的 fromPoolId 或含資訊的 transit。");
                    }
                    cur = readDoc(doc);
                    const pos = insertPosForDay(cur, date, entry.index, entry.afterItemId);
                    const {
                        day: _d,
                        index: _i,
                        afterItemId: _a,
                        fromPoolId: _fp,
                        removeFromPool,
                        placeId: _pid,
                        place: _p,
                        ...rest
                    } = entry;
                    const merged = {
                        ...(rest.category ? {} : poolSource?.category ? { category: poolSource.category } : poolSource?.noCategory ? { noCategory: true } : {}),
                        ...(rest.priority ? {} : poolSource?.priority ? { priority: poolSource.priority } : poolSource?.noPriority ? { noPriority: true } : {}),
                        ...(poolSource?.duration !== undefined ? { duration: poolSource.duration } : {}),
                        ...(poolSource?.leadTime !== undefined ? { leadTime: poolSource.leadTime } : {}),
                        ...(poolSource?.queue !== undefined ? { queue: poolSource.queue } : {}),
                        ...(poolSource?.info ? { info: poolSource.info } : {}),
                        ...(poolSource?.tips ? { tips: poolSource.tips } : {}),
                        ...(poolSource?.notes ? { notes: poolSource.notes } : {}),
                        ...rest,
                        ...(pid ? { place: pid } : {}),
                        ...(title ? { title } : {}),
                    };
                    const id = addItem(doc, who, date, merged, pos);
                    pushCreated(created, "items", id);
                    addAffected(affected, date);
                    if (poolSource && removeFromPool !== false) {
                        deletions.push(`景點池「${poolLabel(cur, poolSource)}」`);
                        removePoolEntry(doc, who, poolSource.id);
                    }
                }
                break;
            }

            case "update_items": {
                for (const entry of cmd.items ?? []) {
                    const cur = readDoc(doc);
                    const loc = locateItem(cur, entry.id, entry.day);
                    const patch: Record<string, unknown> = { ...(entry.patch as Record<string, unknown>) };
                    const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
                    if (keys.includes("kind") || keys.includes("stay")) {
                        throw new MutateError(
                            400,
                            "protected",
                            isStayAutoItem(loc.item)
                                ? `入住／退房項目由住宿自動管理，請使用 manage_stays_and_bookings 修改對應的住宿（stay id：${loc.item.stay}）。`
                                : "不能直接修改項目的 kind 或 stay 欄位，請使用 manage_stays_and_bookings 管理住宿。",
                        );
                    }
                    if (isStayAutoItem(loc.item)) {
                        const hit = keys.find((k) => STAY_PROTECTED_FIELDS.has(k));
                        if (hit) {
                            throw new MutateError(
                                400,
                                "protected",
                                `入住／退房項目由住宿自動管理，請使用 manage_stays_and_bookings 修改對應的住宿（stay id：${loc.item.stay}）。`,
                            );
                        }
                    }
                    if (typeof patch.place === "string" && !cur.places.some((p) => p.id === patch.place)) {
                        throw new MutateError(400, "not_found", `找不到地點：${patch.place}`);
                    }
                    const patchTransit = patch.transit as Transit | null | undefined;
                    if (patchTransit?.fromPlace && !cur.places.some((p) => p.id === patchTransit.fromPlace)) {
                        throw new MutateError(400, "not_found", `找不到出發地點：${patchTransit.fromPlace}`);
                    }
                    if (patchTransit?.toPlace && !cur.places.some((p) => p.id === patchTransit.toPlace)) {
                        throw new MutateError(400, "not_found", `找不到抵達地點：${patchTransit.toPlace}`);
                    }
                    if (isProtectedItem(loc.item) && keys.some((k) => BOOKED_PROTECTED_FIELDS.has(k))) {
                        if (!force) blocked.push(protectedDesc(cur, loc.date, loc.item));
                        else warnings.push(forceWarning(cur, loc.date, loc.item, "修改時間或狀態："));
                    }
                    const isTransit = Boolean(loc.item.transit || patch.transit);
                    if (!isTransit && !isStayAutoItem(loc.item)) {
                        if (typeof patch.queue === "number" && patch.leadTime === undefined) {
                            patch.leadTime = 0;
                        } else if (patch.queue === null && patch.leadTime === undefined && loc.item.leadTime !== undefined) {
                            patch.leadTime = null;
                        }
                    }
                    if (!isTransit && !isStayAutoItem(loc.item) && (patch.category !== undefined || patch.priority !== undefined)) {
                        const targetPlaceId =
                            patch.place === null ? undefined : typeof patch.place === "string" ? patch.place : loc.item.place;
                        const targetPlace = targetPlaceId ? cur.places.find((p) => p.id === targetPlaceId) : undefined;
                        const origin = loc.item.origin
                            ? cur.days.flatMap((d) => d.items).find((x) => x.id === loc.item.origin)
                            : undefined;
                        if (patch.category !== undefined) {
                            patch.noCategory = resolveNoTagFlag({
                                chosen: patch.category as Place["category"] | null,
                                fallback: categoryOf(origin, targetPlace),
                                samePlace: true,
                                shown: undefined,
                                incomingPlaceHasTag: false,
                            }).noFlag;
                        }
                        if (patch.priority !== undefined) {
                            patch.noPriority = resolveNoTagFlag({
                                chosen: patch.priority as Place["priority"] | null,
                                fallback: priorityOf(origin, targetPlace),
                                samePlace: true,
                                shown: undefined,
                                incomingPlaceHasTag: false,
                            }).noFlag;
                        }
                    }
                    updateItem(doc, who, loc.date, loc.item.id, patch);
                    addAffected(affected, loc.date);
                }
                for (const entry of cmd.pool ?? []) {
                    const cur = readDoc(doc);
                    const poolEntry = cur.pool.find((p) => p.id === entry.id);
                    if (!poolEntry) {
                        throw new MutateError(400, "not_found", `在景點池找不到項目：${entry.id}`);
                    }
                    const patch: Record<string, unknown> = { ...(entry.patch as Record<string, unknown>) };
                    if (typeof patch.place === "string" && !cur.places.some((p) => p.id === patch.place)) {
                        throw new MutateError(400, "not_found", `找不到地點：${patch.place}`);
                    }
                    if (typeof patch.queue === "number" && patch.leadTime === undefined) {
                        patch.leadTime = 0;
                    } else if (patch.queue === null && patch.leadTime === undefined && poolEntry.leadTime !== undefined) {
                        patch.leadTime = null;
                    }
                    if (patch.category !== undefined || patch.priority !== undefined) {
                        const targetPlaceId =
                            patch.place === null ? undefined : typeof patch.place === "string" ? patch.place : poolEntry.place;
                        const targetPlace = targetPlaceId ? cur.places.find((p) => p.id === targetPlaceId) : undefined;
                        if (patch.category !== undefined) {
                            patch.noCategory = resolveNoTagFlag({
                                chosen: patch.category as Place["category"] | null,
                                fallback: targetPlace?.category,
                                samePlace: true,
                                shown: undefined,
                                incomingPlaceHasTag: false,
                            }).noFlag;
                        }
                        if (patch.priority !== undefined) {
                            patch.noPriority = resolveNoTagFlag({
                                chosen: patch.priority as Place["priority"] | null,
                                fallback: targetPlace?.priority,
                                samePlace: true,
                                shown: undefined,
                                incomingPlaceHasTag: false,
                            }).noFlag;
                        }
                    }
                    updatePoolEntry(doc, who, entry.id, patch);
                }
                break;
            }

            case "move_items": {
                for (const mv of cmd.moves) {
                    const cur = readDoc(doc);
                    switch (mv.action) {
                        case "move_item": {
                            const loc = locateItem(cur, mv.id, mv.fromDay);
                            const toDi = resolveDayIndex(cur, mv.toDay);
                            const toDate = cur.days[toDi].date;
                            if (isStayAutoItem(loc.item) && loc.date !== toDate) {
                                throw new MutateError(
                                    400,
                                    "protected",
                                    `入住／退房項目由住宿自動管理，請使用 manage_stays_and_bookings 修改對應的住宿（stay id：${loc.item.stay}）。`,
                                );
                            }
                            if (isProtectedItem(loc.item)) {
                                if (!force) blocked.push(protectedDesc(cur, loc.date, loc.item));
                                else warnings.push(forceWarning(cur, loc.date, loc.item, "移動"));
                            }
                            const toPos = insertPosForDay(cur, toDate, mv.toIndex, mv.afterItemId, loc.date === toDate ? loc.item.id : undefined);
                            moveItem(doc, who, loc.date, loc.item.id, toDate, toPos);
                            addAffected(affected, loc.date);
                            addAffected(affected, toDate);
                            break;
                        }
                        case "pool_to_day": {
                            const p = cur.pool.find((x) => x.id === mv.poolId);
                            if (!p) throw new MutateError(400, "not_found", `在景點池找不到項目：${mv.poolId}`);
                            const toDi = resolveDayIndex(cur, mv.toDay);
                            const toDate = cur.days[toDi].date;
                            const pos = insertPosForDay(cur, toDate, mv.toIndex, mv.afterItemId);
                            const id = addItem(
                                doc,
                                who,
                                toDate,
                                {
                                    ...(p.place ? { place: p.place } : {}),
                                    ...(p.name ? { title: p.name } : {}),
                                    ...(p.category ? { category: p.category } : p.noCategory ? { noCategory: true } : {}),
                                    ...(p.priority ? { priority: p.priority } : p.noPriority ? { noPriority: true } : {}),
                                    ...(p.duration !== undefined ? { duration: p.duration } : {}),
                                    ...(p.leadTime !== undefined ? { leadTime: p.leadTime } : {}),
                                    ...(p.queue !== undefined ? { queue: p.queue } : {}),
                                    ...(p.info ? { info: p.info } : {}),
                                    ...(p.tips ? { tips: p.tips } : {}),
                                    ...(p.notes ? { notes: p.notes } : {}),
                                    ...(mv.start !== undefined ? { start: mv.start } : {}),
                                    ...(mv.duration !== undefined ? { duration: mv.duration } : {}),
                                    ...(mv.notes !== undefined ? { notes: mv.notes } : {}),
                                },
                                pos,
                            );
                            pushCreated(created, "items", id);
                            if (!mv.keepInPool) removePoolEntry(doc, who, p.id);
                            addAffected(affected, toDate);
                            break;
                        }
                        case "item_to_pool": {
                            const loc = locateItem(cur, mv.id, mv.fromDay);
                            if (isStayAutoItem(loc.item)) {
                                throw new MutateError(
                                    400,
                                    "protected",
                                    `入住／退房項目由住宿自動管理，請使用 manage_stays_and_bookings 修改對應的住宿（stay id：${loc.item.stay}）。`,
                                );
                            }
                            if (isProtectedItem(loc.item)) {
                                if (!force) blocked.push(protectedDesc(cur, loc.date, loc.item));
                                else warnings.push(forceWarning(cur, loc.date, loc.item, "移回景點池："));
                            }
                            const it = loc.item;
                            const placeRec = it.place ? cur.places.find((p) => p.id === it.place) : undefined;
                            const entryName = !it.place || (it.title && it.title !== placeRec?.name) ? (it.title ?? itemLabel(cur, it)) : undefined;
                            const poolId = addPoolEntry(
                                doc,
                                who,
                                {
                                    ...(it.place ? { place: it.place } : {}),
                                    ...(entryName ? { name: entryName } : {}),
                                    ...(it.category ? { category: it.category } : it.noCategory ? { noCategory: true } : {}),
                                    ...(it.priority ? { priority: it.priority } : it.noPriority ? { noPriority: true } : {}),
                                    ...(it.duration !== undefined ? { duration: it.duration } : {}),
                                    ...(!it.transit && it.leadTime !== undefined ? { leadTime: it.leadTime } : {}),
                                    ...(!it.transit && it.queue !== undefined ? { queue: it.queue } : {}),
                                    ...(it.info ? { info: it.info } : {}),
                                    ...(it.tips ? { tips: it.tips } : {}),
                                    ...(it.notes ? { notes: it.notes } : {}),
                                },
                                mv.poolIndex,
                            );
                            pushCreated(created, "pool", poolId);
                            removeItem(doc, who, loc.date, it.id);
                            addAffected(affected, loc.date);
                            break;
                        }
                        case "reorder_day": {
                            const di = resolveDayIndex(cur, mv.day);
                            const d = cur.days[di];
                            checkReorderProtected(cur, d.date, d.items, mv.ids, force, blocked, warnings);
                            reorderDay(doc, who, d.date, mv.ids);
                            addAffected(affected, d.date);
                            break;
                        }
                        case "reorder_pool": {
                            reorderPool(doc, who, mv.ids);
                            break;
                        }
                        case "swap_backup": {
                            const loc = locateItem(cur, mv.id, mv.day);
                            if (isStayAutoItem(loc.item)) {
                                throw new MutateError(
                                    400,
                                    "protected",
                                    `入住／退房項目由住宿自動管理，請使用 manage_stays_and_bookings 修改對應的住宿（stay id：${loc.item.stay}）。`,
                                );
                            }
                            if (!loc.item.backups?.some((b) => b.id === mv.backupId)) {
                                throw new MutateError(400, "not_found", `在「${itemLabel(cur, loc.item)}」找不到備案：${mv.backupId}`);
                            }
                            if (isProtectedItem(loc.item)) {
                                if (!force) blocked.push(protectedDesc(cur, loc.date, loc.item));
                                else warnings.push(forceWarning(cur, loc.date, loc.item, "互換備案："));
                            }
                            swapBackup(doc, who, loc.date, loc.item.id, mv.backupId);
                            addAffected(affected, loc.date);
                            break;
                        }
                    }
                }
                break;
            }

            case "delete_items": {
                for (const target of cmd.items ?? []) {
                    const cur = readDoc(doc);
                    const loc = locateItem(cur, target.id, target.day);
                    if (isStayAutoItem(loc.item)) {
                        throw new MutateError(
                            400,
                            "protected",
                            `入住／退房項目由住宿自動管理，請使用 manage_stays_and_bookings 修改對應的住宿（stay id：${loc.item.stay}）。`,
                        );
                    }
                    if (isProtectedItem(loc.item)) {
                        if (!force) blocked.push(protectedDesc(cur, loc.date, loc.item));
                        else warnings.push(forceWarning(cur, loc.date, loc.item, "刪除"));
                    }
                    deletions.push(`${loc.date}「${itemLabel(cur, loc.item)}」`);
                    removeItem(doc, who, loc.date, loc.item.id);
                    addAffected(affected, loc.date);
                }
                for (const poolId of cmd.pool ?? []) {
                    const cur = readDoc(doc);
                    const p = cur.pool.find((x) => x.id === poolId);
                    if (!p) throw new MutateError(400, "not_found", `在景點池找不到項目：${poolId}`);
                    deletions.push(`景點池「${poolLabel(cur, p)}」`);
                    removePoolEntry(doc, who, poolId);
                }
                break;
            }

            case "update_trip": {
                if (cmd.trip && Object.keys(cmd.trip).length > 0) {
                    const beforeDates = new Set(readDoc(doc).days.map((d) => d.date));
                    updateTrip(doc, who, cmd.trip);
                    for (const d of readDoc(doc).days) if (!beforeDates.has(d.date)) addAffected(affected, d.date);
                }
                for (const entry of cmd.days ?? []) {
                    const cur = readDoc(doc);
                    const di = resolveDayIndex(cur, entry.day);
                    const date = cur.days[di].date;
                    updateDay(doc, who, date, entry.patch);
                    addAffected(affected, date);
                }
                for (const dayStr of cmd.removeDays ?? []) {
                    const cur = readDoc(doc);
                    const di = resolveDayIndex(cur, dayStr);
                    const d = cur.days[di];
                    for (const it of d.items) {
                        if (isProtectedItem(it)) {
                            if (!force) blocked.push(protectedDesc(cur, d.date, it));
                            else warnings.push(forceWarning(cur, d.date, it, "刪除整天："));
                        }
                    }
                    deletions.push(`日期 ${d.date}${d.title ? `（${d.title}）` : ""}${d.items.length ? `（含 ${d.items.length} 個項目）` : ""}`);
                    removeDay(doc, who, d.date);
                }
                break;
            }

            case "manage_places": {
                for (const place of cmd.add ?? []) {
                    const id = addPlace(doc, who, place);
                    pushCreated(created, "places", id);
                }
                for (const entry of cmd.update ?? []) {
                    const cur = readDoc(doc);
                    if (!cur.places.some((p) => p.id === entry.id)) {
                        throw new MutateError(400, "not_found", `找不到地點：${entry.id}`);
                    }
                    updatePlace(doc, who, entry.id, entry.patch);
                }
                for (const id of cmd.remove ?? []) {
                    const cur = readDoc(doc);
                    const p = cur.places.find((x) => x.id === id);
                    if (!p) throw new MutateError(400, "not_found", `找不到地點：${id}`);
                    const usedByStay = cur.stays.find((s) => s.place === id);
                    if (usedByStay) {
                        throw new MutateError(
                            400,
                            "protected",
                            `地點「${p.name}」仍被住宿使用（stay id：${usedByStay.id}），請先使用 manage_stays_and_bookings 刪除或更換該筆住宿。`,
                        );
                    }
                    deletions.push(`地點「${p.name}」`);
                    removePlace(doc, who, id);
                }
                break;
            }

            case "manage_stays_and_bookings": {
                for (const b of cmd.addBookings ?? []) {
                    const id = addBooking(doc, who, b);
                    pushCreated(created, "bookings", id);
                }
                for (const entry of cmd.updateBookings ?? []) {
                    const cur = readDoc(doc);
                    if (!cur.bookings.some((b) => b.id === entry.id)) {
                        throw new MutateError(400, "not_found", `找不到訂單：${entry.id}`);
                    }
                    updateBooking(doc, who, entry.id, entry.patch);
                }
                for (const id of cmd.removeBookings ?? []) {
                    const cur = readDoc(doc);
                    const b = cur.bookings.find((x) => x.id === id);
                    if (!b) throw new MutateError(400, "not_found", `找不到訂單：${id}`);
                    deletions.push(`訂單「${[b.provider, b.orderNo].filter(Boolean).join(" ") || b.id}」`);
                    removeBooking(doc, who, id);
                }
                for (const s of cmd.addStays ?? []) {
                    const cur = readDoc(doc);
                    if (!cur.places.some((p) => p.id === s.place)) {
                        throw new MutateError(400, "not_found", `找不到住宿對應的地點：${s.place}`);
                    }
                    const id = addStay(doc, who, s);
                    pushCreated(created, "stays", id);
                    addAffected(affected, s.checkIn.date);
                    addAffected(affected, s.checkOut.date);
                }
                for (const entry of cmd.updateStays ?? []) {
                    const cur = readDoc(doc);
                    const existing = cur.stays.find((s) => s.id === entry.id);
                    if (!existing) throw new MutateError(400, "not_found", `找不到住宿：${entry.id}`);
                    if (typeof entry.patch.place === "string" && !cur.places.some((p) => p.id === entry.patch.place)) {
                        throw new MutateError(400, "not_found", `找不到住宿對應的地點：${entry.patch.place}`);
                    }
                    addAffected(affected, existing.checkIn.date);
                    addAffected(affected, existing.checkOut.date);
                    updateStay(doc, who, entry.id, entry.patch);
                    const updated = readDoc(doc).stays.find((s) => s.id === entry.id);
                    addAffected(affected, updated?.checkIn.date);
                    addAffected(affected, updated?.checkOut.date);
                }
                for (const id of cmd.removeStays ?? []) {
                    const cur = readDoc(doc);
                    const existing = cur.stays.find((s) => s.id === id);
                    if (!existing) throw new MutateError(400, "not_found", `找不到住宿：${id}`);
                    const hotelName = cur.places.find((p) => p.id === existing.place)?.name ?? existing.place;
                    deletions.push(`住宿「${hotelName}」（${existing.checkIn.date} ～ ${existing.checkOut.date}）`);
                    addAffected(affected, existing.checkIn.date);
                    addAffected(affected, existing.checkOut.date);
                    removeStay(doc, who, id);
                }
                break;
            }

            case "manage_expenses_and_members": {
                for (const m of cmd.addMembers ?? []) {
                    const id = addMember(doc, who, m.name);
                    pushCreated(created, "members", id);
                }
                for (const entry of cmd.updateMembers ?? []) {
                    const cur = readDoc(doc);
                    if (!cur.members.some((m) => m.id === entry.id)) {
                        throw new MutateError(400, "not_found", `找不到成員：${entry.id}`);
                    }
                    updateMember(doc, who, entry.id, entry.patch);
                }
                for (const id of cmd.removeMembers ?? []) {
                    const cur = readDoc(doc);
                    const m = cur.members.find((x) => x.id === id);
                    if (!m) throw new MutateError(400, "not_found", `找不到成員：${id}`);
                    deletions.push(`成員「${m.name}」`);
                    removeMember(doc, who, id);
                }
                const normalizeExpenseInput = <T extends { title?: string; shop?: string }>(e: T) => {
                    const shop = e.shop?.trim() || undefined;
                    const title = e.title?.trim() || shop;
                    if (!title) {
                        throw new MutateError(400, "bad_request", "花費項目必須填寫名稱（title）或店名（shop）");
                    }
                    const { shop: _shop, ...rest } = e;
                    return { ...rest, title, ...(shop ? { shop } : {}) };
                };
                for (const e of cmd.addExpenses ?? []) {
                    const id = addExpense(doc, who, normalizeExpenseInput(e));
                    pushCreated(created, "expenses", id);
                }
                for (const e of cmd.replaceExpenses ?? []) {
                    const cur = readDoc(doc);
                    if (!cur.expenses.some((x) => x.id === e.id)) {
                        throw new MutateError(400, "not_found", `找不到花費項目：${e.id}`);
                    }
                    replaceExpense(doc, who, normalizeExpenseInput(e));
                }
                for (const id of cmd.removeExpenses ?? []) {
                    const cur = readDoc(doc);
                    const e = cur.expenses.find((x) => x.id === id);
                    if (!e) throw new MutateError(400, "not_found", `找不到花費項目：${id}`);
                    deletions.push(`花費「${e.title}」`);
                    removeExpense(doc, who, id);
                }
                if (cmd.settlement && Object.keys(cmd.settlement).length > 0) {
                    const res = updateSettlement(doc, who, cmd.settlement);
                    if (!res.ok) {
                        throw new MutateError(400, "bad_request", `缺少 ${cmd.settlement.currency} 的匯率，無法更換結算幣別；請先在 trip.rates 設定匯率後再切換。`);
                    }
                }
                for (const t of cmd.addTransfers ?? []) {
                    addTransfer(doc, who, t, `新增還錢紀錄 ${formatMoney(t.amount, t.currency)}`);
                }
                for (const { id, patch } of cmd.updateTransfers ?? []) {
                    if (!readDoc(doc).settlement.paid.some((x) => x.id === id)) throw new MutateError(400, "not_found", `找不到還錢紀錄：${id}`);
                    setTransferMethod(doc, who, id, patch.method);
                }
                for (const id of cmd.removeTransfers ?? []) {
                    const cur = readDoc(doc);
                    const t = cur.settlement.paid.find((x) => x.id === id);
                    if (!t) throw new MutateError(400, "not_found", `找不到還錢紀錄：${id}`);
                    deletions.push(`還錢紀錄（${formatMoney(t.amount, t.currency)}）`);
                    removeTransfer(doc, who, id);
                }
                break;
            }
        }

        if (blocked.length > 0) {
            throw new MutateError(
                409,
                "protected",
                `以下已預約或交通班次項目預設受保護，尚未修改：${blocked.join("、")}。請先向使用者確認，取得同意後再帶入 force: true 重試。`,
            );
        }
    });

    const surviving = new Set(readDoc(doc).days.map((d) => d.date));
    const affectedDays = [...affected].filter((date) => surviving.has(date)).sort();
    return { summary, created, warnings, deletions, affectedDays };
}

/** 先在暫存 Y.Doc 試跑修改並驗證整份 TripDoc 格式；任一檢查失敗即拋出 MutateError */
export function dryRunMutation(beforeState: Uint8Array, who: string, req: MutateRequest): MutationOutcome {
    const scratch = new Y.Doc();
    if (beforeState.byteLength > 0) Y.applyUpdate(scratch, beforeState);
    const outcome = applyTripMutation(scratch, who, req);
    const checked = validate(readDoc(scratch));
    scratch.destroy();
    if (!checked.ok) {
        const detail = checked.errors.map((e) => `${e.path || "root"}：${e.message}`).join("；");
        throw new MutateError(400, "bad_request", `修改後的行程格式不正確：${detail}`);
    }
    return outcome;
}
