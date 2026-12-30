// 行程資料的格式（YAML 匯入匯出、Yjs 文件、JSON Schema 共用同一份定義）。
// 改這裡的時候，記得同步更新 AI 說明（src/lib/ai.ts）。
import { z } from "zod";

export const SCHEMA_VERSION = 2;

const id = z.string().min(1).describe("穩定的識別碼，匯入時用來合併資料；不要改動已經存在的 id");
const ref = z.string().min(1);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式是 YYYY-MM-DD");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式是 HH:MM（24 小時制）");
// 行程和交通的時間：屬於開始的那一天，跨過半夜時繼續往上加（30 小時制）
const lateTime = z.string().regex(/^[0-2]\d:[0-5]\d$/, "時間格式是 HH:MM（00:00–29:59，24:00 以後是隔天凌晨）");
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

export const InfoEntry = z.object({
    k: z.string().min(1),
    v: z.string(),
});

export const Place = z.object({
    id,
    name: z.string().min(1),
    googlePlaceId: z.string().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    address: z.string().optional(),
    category: Category.optional(),
    priority: Priority.optional(),
    duration: minutes.optional().describe("預設停留分鐘數"),
    leadTime: minutes.optional().describe("預設提前到機場分鐘數，只給班機使用，例如國際線機場 150"),
    queue: minutes.optional().describe("預設等候分鐘數（含排隊與提前抵達）"),
    openHours: z.string().optional().describe("營業時間，例如 09:00-17:00 或 11:00-14:00,17:00-22:00"),
    info: z.array(InfoEntry).optional().describe("地點的補充資訊欄位（鍵值對）"),
    url: z.string().optional(),
    notes: z.string().optional(),
    tips: z.array(Tip).optional(),
});

export const PoolEntry = z.object({
    id,
    place: ref.optional().describe("對應的 place id；沒有 place 的純筆記卡片可省略"),
    name: z.string().min(1).optional().describe("沒有 place 時顯示的名稱"),
    category: Category.optional(),
    priority: Priority.optional(),
    noCategory: z.boolean().optional().describe("true：明確不要分類（不沿用地點或複製來源的分類）"),
    noPriority: z.boolean().optional().describe("true：明確不要優先度（不沿用地點或複製來源的優先度）"),
    duration: minutes.optional(),
    leadTime: minutes.optional(),
    queue: minutes.optional(),
    info: z.array(InfoEntry).optional(),
    tips: z.array(Tip).optional(),
    notes: z.string().optional(),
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
export const TravelSource = z.enum(["google", "navitime", "estimate", "unavailable"]);
export type TravelSource = z.infer<typeof TravelSource>;
export const StepMode = z.enum(["walk", "train", "subway", "shinkansen", "rail", "bus", "taxi", "flight"]);

export const NextTrain = z.object({
    depart: lateTime.optional(),
    arrive: lateTime.optional(),
    trainType: z.string().optional(),
    trainNo: z.string().optional(),
});

export const StepLink = z.object({
    kind: z.enum(["transfer", "direct"]),
    station: z.string().optional(),
    minutes: minutes.optional(),
});

export const TravelStep = z.object({
    mode: StepMode,
    minutes: minutes.optional(),
    depart: lateTime.optional(),
    arrive: lateTime.optional(),
    line: z.string().optional(),
    trainType: z.string().optional(),
    trainNo: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    nextTrains: z.array(NextTrain).optional(),
    note: z.string().optional(),
    link: StepLink.optional().describe("與前一段之間的銜接方式（第 0 段不適用）"),
});

export const Travel = z.object({
    mode: TravelMode.default("transit"),
    minutes: minutes.optional(),
    distance: z.number().optional().describe("公尺"),
    depart: lateTime.optional(),
    arrive: lateTime.optional(),
    pinned: z.boolean().optional().describe("true：手動設定，不隨順序變更自動重算"),
    kept: z.string().optional().describe("使用者按保留時記錄當下的起訖 key，避免重複提示"),
    from: ref.optional().describe("出發的 place id；沒填就是前一個項目的地點"),
    key: z.string().optional().describe("自動計算時的起點、終點和方式，用來判斷要不要重算"),
    source: TravelSource.optional().describe("自動計算資料來源：google、navitime、estimate 或 unavailable"),
    reason: z.string().optional().describe("無法自動計算路線時的原因說明"),
    steps: z.array(TravelStep).optional(),
});

export const Reminder = z.object({
    text: z.string().min(1),
    at: z.string().regex(/^-?\d+[mh]$/, "例如 -30m、-2h、10m").optional().describe("相對於項目開始的時間"),
});

export const ClearActivity = z.object({
    name: z.string().min(1),
    minutes,
});

export const SubItem = z.object({
    id,
    name: z.string().min(1),
    place: ref.optional(),
    time: lateTime.optional(),
    duration: minutes.optional(),
    category: Category.optional(),
    meet: z.string().optional().describe("集合地點"),
    via: z.string().optional().describe("預約方式"),
    note: z.string().optional(),
});

export const BackupItem = z.object({
    id,
    name: z.string().min(1),
    place: ref.optional(),
    category: Category.optional(),
    duration: minutes.optional(),
    note: z.string().optional(),
});

export const TransitMode = z.enum(["flight", "shinkansen", "train", "ferry", "other"]);
export type TransitMode = z.infer<typeof TransitMode>;
export const TransitShow = z.enum(["depart", "arrive", "both"]);
export type TransitShow = z.infer<typeof TransitShow>;

export const Transit = z.object({
    mode: TransitMode.default("flight").describe("運具種類：flight（班機）、shinkansen（新幹線）、train（電車）、ferry（船）、other（其他）"),
    show: TransitShow.describe("時間軸顯示方式：depart（只顯示出發）、arrive（只顯示抵達）、both（出發與抵達都顯示）"),
    line: z.string().min(1).max(60).optional().describe("路線名稱（新幹線、電車）"),
    trainType: z.string().min(1).max(40).optional().describe("車種（新幹線、電車）"),
    number: z.string().min(1).max(40).optional().describe("航班號碼、車次、船班或班次名稱"),
    car: z.string().min(1).max(20).optional().describe("車廂（新幹線、電車）"),
    seat: z.string().min(1).max(24).optional().describe("座位（全部運具）"),
    from: z.string().min(1).max(80).optional().describe("出發機場 IATA 代碼（班機為 3 碼大寫英文）或出發站／港口／地點名稱"),
    fromTerminal: z.string().min(1).max(32).optional().describe("出發航廈、月台、碼頭或乘車處"),
    fromPlace: ref.optional().describe("出發地點對應的 places id"),
    to: z.string().min(1).max(80).optional().describe("抵達機場 IATA 代碼（班機為 3 碼大寫英文）或抵達站／港口／地點名稱"),
    toTerminal: z.string().min(1).max(32).optional().describe("抵達航廈、月台、碼頭或下車處"),
    toPlace: ref.optional().describe("抵達地點對應的 places id"),
    departDate: date.optional().describe("出發日期（YYYY-MM-DD）"),
    departTime: lateTime.optional().describe("出發當地時間（HH:MM）"),
    arriveDate: date.optional().describe("抵達日期（YYYY-MM-DD）"),
    arriveTime: lateTime.optional().describe("抵達當地時間（HH:MM）"),
}).superRefine((v, ctx) => {
    if (v.mode === "flight") {
        if (v.from && !/^[A-Z]{3}$/.test(v.from)) {
            ctx.addIssue({ code: "custom", path: ["from"], message: "機場代碼為三個大寫英文字母，例如 TPE、NRT" });
        }
        if (v.to && !/^[A-Z]{3}$/.test(v.to)) {
            ctx.addIssue({ code: "custom", path: ["to"], message: "機場代碼為三個大寫英文字母，例如 TPE、NRT" });
        }
    }
});
export type Transit = z.infer<typeof Transit>;

export const ItemKind = z.enum(["checkin", "checkout"]);
export const Item = z.object({
    id,
    place: ref.optional(),
    title: z.string().optional().describe("沒有 place 的自由項目要填 title"),
    kind: ItemKind.optional().describe("由 stays 自動產生的入住、退房項目"),
    stay: ref.optional(),
    origin: ref.optional().describe("複製來源的項目 id"),
    category: Category.optional(),
    priority: Priority.optional(),
    noCategory: z.boolean().optional().describe("true：明確不要分類（不沿用地點或複製來源的分類）"),
    noPriority: z.boolean().optional().describe("true：明確不要優先度（不沿用地點或複製來源的優先度）"),
    start: lateTime.optional().describe("有填就是固定或手動設定時間；沒填就依前一項推算（彈性）"),
    end: lateTime.optional().describe("固定的結束時間，例如交通抵達或手動結束時間（搭配 endTimezone）"),
    endPinned: z.boolean().optional().describe("true：結束時間固定，由開始時間往回推算停留長度"),
    booked: z.boolean().optional().describe("true：已預約時間（延遲時依保留時間顯示來不及或勉強）"),
    hold: minutes.optional().describe("已預約項目的保留時間（分鐘），沒寫預設 10"),
    delay: minutes.optional().describe("實際延遲分鐘數（例如現場延誤 30 分）；交通班次是延誤的分鐘數，start 保留原定的時間"),
    transit: Transit.optional().describe("交通班次（班機、新幹線、電車、船或其他），支援只顯示出發、只顯示抵達或兩者都顯示"),
    window: z.object({ earliest: lateTime.optional(), latest: lateTime.optional() }).optional(),
    duration: minutes.optional(),
    leadTime: minutes.optional(),
    queue: minutes.optional(),
    clear: ClearActivity.optional().describe("班機結束後的附屬行程，例如入關 60 分"),
    endTimezone: timezone.optional(),
    travel: Travel.optional().describe("從上一個地點到這裡的交通"),
    subs: z.array(SubItem).optional().describe("子行程（例如主景點內的小點或餐廳）"),
    backups: z.array(BackupItem).optional().describe("備案或提早結束時可去的地點"),
    info: z.array(InfoEntry).optional(),
    tips: z.array(Tip).optional(),
    reminders: z.array(Reminder).optional(),
    actualEnd: lateTime.optional().describe("旅途中按「已完成」記下的實際結束時間"),
    skipped: z.boolean().optional(),
    notes: z.string().optional(),
});

export const DayReturn = z.object({
    stay: ref.optional(),
    place: ref.optional(),
    name: z.string().optional(),
    travel: Travel.optional(),
});

export const Day = z.object({
    date,
    timezone: timezone.optional(),
    title: z.string().optional(),
    startTime: time.optional().describe("這天出門的時間，預設用 trip.dayStart"),
    startPlace: ref.optional().describe("早上出發地點覆寫；沒填時依前一晚住宿推算"),
    startName: z.string().optional().describe("早上出發地點名稱覆寫"),
    back: DayReturn.optional().describe("晚上回飯店的地點與交通設定"),
    notes: z.string().optional(),
    items: z.array(Item).default([]),
});

export const PAYMENT_MAX = 500;
/** 密文的長度上限：500 個字最多 1500 個 byte，加上 IV、驗證碼和開頭的版本 */
export const PAYMENT_ENC_MAX = 2100;
export const Member = z.object({
    id,
    name: z.string().min(1),
    color: z.string().optional(),
    payment: z.string().max(PAYMENT_MAX).optional().describe("收款方式，例如轉帳的帳號。只有還沒有共用的旅程使用，不匯出"),
    paymentEnc: z.string().max(PAYMENT_ENC_MAX).optional().describe("共用的旅程的收款方式（密文，見 payment.ts），不匯出"),
});

const amounts = z.record(z.string(), money);
export const Split = z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("all"), members: z.array(ref) }).describe("大家平分（members 是建立時的全部成員）"),
    z.object({ mode: z.literal("some"), members: z.array(ref) }).describe("部分人平分"),
    z.object({ mode: z.literal("aa"), amounts }).describe("各付各的：只記帳，不產生欠款"),
    z.object({
        mode: z.literal("exact"),
        amounts,
        rest: z.enum(["proportional", "equal"]).default("proportional"),
    }).describe("各自金額：一個人先付，其他人依自己的金額還"),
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
    time: lateTime.optional().describe("花費時間，格式 HH:MM（00:00–29:59，24:00 以後是隔天凌晨）"),
    shop: z.string().min(1).optional().describe("店名或消費地點"),
    item: ref.optional(),
    notes: z.string().optional(),
});

export const PayMethod = z.enum(["cash", "transfer", "mobile", "other"], "還錢方式只能是 cash（現金）、transfer（轉帳）、mobile（行動支付）或 other（其他）");

export const Transfer = z.object({
    id: z.string().optional(),
    from: ref,
    to: ref,
    amount: money,
    currency,
    date: date.optional(),
    method: PayMethod.optional().describe("還錢方式：cash 現金、transfer 轉帳、mobile 行動支付、other 其他。不寫帳號"),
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
    pool: z.array(PoolEntry).default([]),
    stays: z.array(Stay).default([]),
    bookings: z.array(Booking).default([]),
    days: z.array(Day).default([]),
    expenses: z.array(Expense).default([]),
    settlement: Settlement,
});

export type InfoEntry = z.infer<typeof InfoEntry>;
export type Tip = z.infer<typeof Tip>;
export type Place = z.infer<typeof Place>;
export type PoolEntry = z.infer<typeof PoolEntry>;
export type Booking = z.infer<typeof Booking>;
export type Stay = z.infer<typeof Stay>;
export type StepMode = z.infer<typeof StepMode>;
export type NextTrain = z.infer<typeof NextTrain>;
export type StepLink = z.infer<typeof StepLink>;
export type TravelStep = z.infer<typeof TravelStep>;
export type Travel = z.infer<typeof Travel>;
export type TravelMode = z.infer<typeof TravelMode>;
export type Reminder = z.infer<typeof Reminder>;
export type ClearActivity = z.infer<typeof ClearActivity>;
export type SubItem = z.infer<typeof SubItem>;
export type BackupItem = z.infer<typeof BackupItem>;
export type Item = z.infer<typeof Item>;
export type DayReturn = z.infer<typeof DayReturn>;
export type Day = z.infer<typeof Day>;
export type Member = z.infer<typeof Member>;
export type Split = z.infer<typeof Split>;
export type Expense = z.infer<typeof Expense>;
export type PayMethod = z.infer<typeof PayMethod>;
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

/** 給 AI 和編輯器用的 JSON Schema。收款方式不匯出，匯入時也不使用，所以不列出 */
export function jsonSchema() {
    const members = z.array(Member.omit({ payment: true, paymentEnc: true })).default([]);
    return z.toJSONSchema(TripDoc.extend({ members }), { io: "input" });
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
export const STEP_MODE_LABEL: Record<StepMode, string> = {
    walk: "步行",
    train: "電車",
    subway: "地鐵",
    shinkansen: "新幹線",
    rail: "火車",
    bus: "公車",
    taxi: "計程車",
    flight: "飛機",
};
