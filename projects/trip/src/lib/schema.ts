// 行程資料的格式（YAML 匯入匯出、Yjs 文件、JSON Schema 共用同一份定義）。
// 改這裡的時候，記得同步更新 AI 說明（src/lib/ai.ts）。
import { z } from "zod";

export const SCHEMA_VERSION = 1;

const id = z.string().min(1).describe("穩定的識別碼，匯入時用來合併資料；不要改動已經存在的 id");
const ref = z.string().min(1);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式是 YYYY-MM-DD");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式是 HH:MM（24 小時制）");
const minutes = z.number().int().min(0).max(24 * 60 * 3);
const timezone = z.string().refine((tz) => {
    try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
    } catch {
        return false;
    }
}, "時區要用 IANA 名稱，例如 Asia/Tokyo");
const currency = z.string().regex(/^[A-Z]{3}$/, "幣別用 ISO 4217 三個大寫英文字母，例如 JPY");
const money = z.number().finite();

export const TipKind = z.enum(["reminder", "food", "pitfall", "info"]);
export const Tip = z.object({
    kind: TipKind.default("info"),
    text: z.string().min(1),
    source: z.string().optional(),
});

export const Category = z.enum(["sight", "food", "shop", "hotel", "transport", "other"]);
export const Priority = z.enum(["must", "want", "maybe"]);

export const Place = z.object({
    id,
    name: z.string().min(1),
    googlePlaceId: z.string().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    address: z.string().optional(),
    category: Category.default("other"),
    priority: Priority.optional(),
    duration: minutes.optional().describe("預設停留分鐘數"),
    leadTime: minutes.optional().describe("預設要提前抵達幾分鐘，例如國際線機場 150"),
    queue: minutes.optional().describe("預設排隊或等候分鐘數"),
    openHours: z.string().optional().describe("營業時間，例如 09:00-17:00 或 11:00-14:00,17:00-22:00"),
    url: z.string().optional(),
    notes: z.string().optional(),
    tips: z.array(Tip).optional(),
});

export const Booking = z.object({
    id,
    provider: z.string().optional().describe("例如 trip.com、booking.com、官網"),
    orderNo: z.string().optional(),
    url: z.string().optional(),
    price: money.optional(),
    currency: currency.optional(),
    notes: z.string().optional(),
});

export const StayTime = z.object({ date, time });
export const Stay = z.object({
    id,
    place: ref.describe("飯店的 place id"),
    checkIn: StayTime.describe("入住日期和飯店規定的最早入住時間"),
    checkOut: StayTime.describe("退房日期和飯店規定的最晚退房時間"),
    plannedCheckIn: time.optional().describe("實際預計入住時間"),
    plannedCheckOut: time.optional().describe("實際預計退房時間"),
    luggage: z.object({ before: z.boolean().optional(), after: z.boolean().optional() }).optional(),
    booking: ref.optional(),
    notes: z.string().optional(),
});

export const TravelMode = z.enum(["walk", "transit", "drive", "bicycle", "flight", "other"]);
export const Travel = z.object({
    mode: TravelMode.default("transit"),
    minutes: minutes.optional(),
    auto: z.boolean().optional().describe("true：由 Google Routes 自動計算；false：手動填寫"),
    from: ref.optional().describe("出發的 place id；沒填就是前一個項目的地點"),
    distance: z.number().optional().describe("公尺"),
    key: z.string().optional().describe("計算時的起點、終點和方式，用來判斷要不要重算"),
});

export const Reminder = z.object({
    text: z.string().min(1),
    at: z.string().regex(/^-?\d+[mh]$/, "例如 -30m、-2h、10m").optional().describe("相對於項目開始的時間"),
});

export const IfEarly = z.object({ place: ref, duration: minutes.optional() });

export const ItemKind = z.enum(["checkin", "checkout"]);
export const Item = z.object({
    id,
    place: ref.optional(),
    title: z.string().optional().describe("沒有 place 的自由項目要填 title"),
    kind: ItemKind.optional().describe("由 stays 自動產生的入住、退房項目"),
    stay: ref.optional(),
    start: time.optional().describe("有填就是固定時間；沒填就依前一項推算（彈性）"),
    end: time.optional().describe("固定的結束時間，例如班機抵達（搭配 endTimezone）"),
    window: z.object({ earliest: time.optional(), latest: time.optional() }).optional(),
    duration: minutes.optional(),
    leadTime: minutes.optional(),
    queue: minutes.optional(),
    endTimezone: timezone.optional(),
    travel: Travel.optional().describe("從上一個地點到這裡的交通"),
    alternatives: z.array(ref).optional().describe("備案的 place id"),
    ifEarly: z.array(IfEarly).optional().describe("提早結束時可以加碼去的地方"),
    reminders: z.array(Reminder).optional(),
    actualEnd: time.optional().describe("旅途中按「已完成」記下的實際結束時間"),
    skipped: z.boolean().optional(),
    notes: z.string().optional(),
});

export const Day = z.object({
    date,
    timezone: timezone.optional(),
    title: z.string().optional(),
    startTime: time.optional().describe("這天出門的時間，預設用 trip.dayStart"),
    notes: z.string().optional(),
    items: z.array(Item).default([]),
    unscheduled: z.array(ref).optional().describe("這天想去但還沒排時間的 place id"),
});

export const Member = z.object({ id, name: z.string().min(1), color: z.string().optional() });

const amounts = z.record(z.string(), money);
export const Split = z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("all"), members: z.array(ref) }).describe("全部均分（members 是建立時的全部成員）"),
    z.object({ mode: z.literal("some"), members: z.array(ref) }).describe("部分均分"),
    z.object({ mode: z.literal("aa"), amounts }).describe("AA：各付各的，只記帳，不產生欠款"),
    z.object({
        mode: z.literal("exact"),
        amounts,
        rest: z.enum(["proportional", "equal"]).default("proportional"),
    }).describe("指定金額：一個人先付，其他人依自己的金額還"),
]);

export const Expense = z.object({
    id,
    title: z.string().min(1),
    amount: money.optional().describe("總金額；aa 模式可以不填（由 amounts 加總）"),
    currency,
    paidBy: amounts.optional().describe("成員 id → 付了多少"),
    split: Split,
    rate: z.number().positive().optional().describe("1 單位這個幣別 = 多少結算幣別"),
    settledAmount: money.optional().describe("信用卡實際扣的結算幣別金額"),
    category: z.string().optional(),
    day: date.optional(),
    item: ref.optional(),
    notes: z.string().optional(),
});

export const Transfer = z.object({
    id: z.string().optional(),
    from: ref,
    to: ref,
    amount: money,
    currency,
    date: date.optional(),
});

export const Settlement = z.object({
    currency: currency.describe("結算幣別"),
    byCurrency: z.boolean().default(false),
    paid: z.array(Transfer).default([]),
});

export const TripInfo = z.object({
    title: z.string().min(1),
    start: date,
    end: date,
    timezone,
    currency: currency.describe("當地幣別（新增帳目的預設值）"),
    rates: z.record(z.string(), z.number().positive()).default({}).describe("1 單位的幣別 = 多少結算幣別"),
    ratesUpdated: z.string().optional(),
    dayStart: time.default("09:00"),
    notes: z.string().optional(),
});

export const TripDoc = z.object({
    schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
    trip: TripInfo,
    members: z.array(Member).default([]),
    places: z.array(Place).default([]),
    stays: z.array(Stay).default([]),
    bookings: z.array(Booking).default([]),
    days: z.array(Day).default([]),
    expenses: z.array(Expense).default([]),
    settlement: Settlement,
});

export type Tip = z.infer<typeof Tip>;
export type Place = z.infer<typeof Place>;
export type Booking = z.infer<typeof Booking>;
export type Stay = z.infer<typeof Stay>;
export type Travel = z.infer<typeof Travel>;
export type TravelMode = z.infer<typeof TravelMode>;
export type Reminder = z.infer<typeof Reminder>;
export type Item = z.infer<typeof Item>;
export type Day = z.infer<typeof Day>;
export type Member = z.infer<typeof Member>;
export type Split = z.infer<typeof Split>;
export type Expense = z.infer<typeof Expense>;
export type Transfer = z.infer<typeof Transfer>;
export type Settlement = z.infer<typeof Settlement>;
export type TripInfo = z.infer<typeof TripInfo>;
export type TripDoc = z.infer<typeof TripDoc>;

/** 檢查資料並補上預設值。失敗時回傳每個錯誤的位置（例如 days.0.items.2.start）和說明。 */
export function validate(data: unknown):
    | { ok: true; doc: TripDoc }
    | { ok: false; errors: { path: string; message: string }[] } {
    const r = TripDoc.safeParse(data);
    if (r.success) return { ok: true, doc: r.data };
    return {
        ok: false,
        errors: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
}

/** 給 AI 和編輯器用的 JSON Schema */
export function jsonSchema() {
    return z.toJSONSchema(TripDoc, { io: "input" });
}

export const CATEGORY_LABEL: Record<z.infer<typeof Category>, string> = {
    sight: "景點",
    food: "美食",
    shop: "購物",
    hotel: "住宿",
    transport: "交通",
    other: "其他",
};
export const PRIORITY_LABEL: Record<z.infer<typeof Priority>, string> = {
    must: "必去",
    want: "想去",
    maybe: "有空再去",
};
export const TIP_LABEL: Record<z.infer<typeof TipKind>, string> = {
    reminder: "提醒",
    food: "美食",
    pitfall: "踩雷",
    info: "資訊",
};
export const MODE_LABEL: Record<TravelMode, string> = {
    walk: "步行",
    transit: "大眾運輸",
    drive: "開車",
    bicycle: "腳踏車",
    flight: "飛機",
    other: "其他",
};
