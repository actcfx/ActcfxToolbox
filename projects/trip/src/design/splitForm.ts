// 分帳表單的純資料轉換與驗證邏輯（與 UI 分離，方便單元測試）。
import { normalizeTime } from "@toolbox/shared/ui/timeInput";
import { Expense as ExpenseSchema, type Expense, type Member, type TripDoc } from "../lib/schema";
import { MAX_HOUR } from "./clock";
import { rateText } from "./splitView";

export const EXPENSE_CATEGORIES = ["餐飲", "交通", "住宿", "門票", "購物", "其他"] as const;

export type SplitMode = "all" | "some" | "aa" | "exact";
export type ExactRestMode = "proportional" | "equal";

export interface ExpenseDraft {
    id?: string;
    title: string;
    amount: string;
    currency: string;
    mode: SplitMode;
    /** all / some 參與成員 id 清單 */
    members: string[];
    /** 單人或多人付款：false 時由 payerId 付全額 */
    multiPayer: boolean;
    payerId: string;
    paidBy: Record<string, string>;
    /** exact 個人金額：memberId -> 金額字串 */
    amounts: Record<string, string>;
    /** aa 每個人自己付的金額。和 amounts 分開，切換時才不會互相蓋掉 */
    own: Record<string, string>;
    rest: ExactRestMode;
    rate: string;
    /** 原本存的匯率。rate 是四捨五入後的文字，沒有修改時存回這個數字 */
    storedRate?: number;
    settledAmount: string;
    category: string;
    day: string;
    time: string;
    shop: string;
    notes: string;
}

export interface ShopCandidate {
    name: string;
    address?: string;
}

/** 整理店名候選清單：有選日期時優先列出當天行程使用到的地點，依名稱去重並支援關鍵字篩選。 */
export function shopCandidates(doc: Pick<TripDoc, "places" | "days">, day: string, query: string): ShopCandidate[] {
    const byId = new Map(doc.places.map((p) => [p.id, p]));
    const ordered: ShopCandidate[] = [];
    const seen = new Set<string>();
    const add = (name: string | undefined, address: string | undefined) => {
        const clean = name?.trim();
        if (!clean || seen.has(clean)) return;
        seen.add(clean);
        ordered.push(address?.trim() ? { name: clean, address: address.trim() } : { name: clean });
    };
    const matchedDay = day ? doc.days.find((d) => d.date === day) : undefined;
    if (matchedDay) {
        for (const it of matchedDay.items) {
            const p = it.place ? byId.get(it.place) : undefined;
            if (p) add(p.name, p.address);
        }
    }
    for (const p of doc.places) add(p.name, p.address);
    const q = query.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter((c) => c.name.toLowerCase().includes(q) || (c.address?.toLowerCase().includes(q) ?? false));
}

const DEFAULT_KEEP_CURRENCIES = ["TWD", "JPY", "KRW", "USD", "EUR", "HKD", "CNY", "THB", "SGD", "GBP"];

function parseFiniteNum(raw: string): number | undefined {
    const clean = raw.trim();
    if (!clean) return undefined;
    const n = Number(clean);
    return Number.isFinite(n) ? n : undefined;
}

export function emptyExpenseDraft(doc: TripDoc, preferredPayer?: string): ExpenseDraft {
    const memberIds = doc.members.map((m) => m.id);
    const payerId = preferredPayer && memberIds.includes(preferredPayer) ? preferredPayer : (memberIds[0] ?? "");
    return {
        title: "",
        amount: "",
        currency: doc.trip.currency || "JPY",
        mode: "all",
        members: memberIds,
        multiPayer: false,
        payerId,
        paidBy: {},
        amounts: {},
        own: {},
        rest: "proportional",
        rate: "",
        settledAmount: "",
        category: "",
        day: "",
        time: "",
        shop: "",
        notes: "",
    };
}

export function expenseToDraft(e: Expense, members: Member[]): ExpenseDraft {
    const paidEntries = Object.entries(e.paidBy ?? {});
    const multiPayer = paidEntries.length > 1;
    const payerId = paidEntries[0]?.[0] ?? members[0]?.id ?? "";
    const paidBy: Record<string, string> = {};
    for (const [m, v] of paidEntries) paidBy[m] = String(v);

    const amounts: Record<string, string> = {};
    const own: Record<string, string> = {};
    if (e.split.mode === "aa" || e.split.mode === "exact") {
        const target = e.split.mode === "aa" ? own : amounts;
        for (const [m, v] of Object.entries(e.split.amounts)) target[m] = String(v);
    }

    return {
        id: e.id,
        // 原本名稱與店名相同時，名稱欄位留空並由店名當作提示，修改店名時名稱會跟著更新
        title: e.shop && e.title === e.shop ? "" : e.title,
        amount: e.amount !== undefined ? String(e.amount) : "",
        currency: e.currency,
        mode: e.split.mode,
        members: e.split.mode === "all" || e.split.mode === "some" ? [...e.split.members] : members.map((m) => m.id),
        multiPayer,
        payerId,
        paidBy,
        amounts,
        own,
        rest: e.split.mode === "exact" ? e.split.rest : "proportional",
        rate: rateText(e.rate),
        ...(e.rate !== undefined ? { storedRate: e.rate } : {}),
        settledAmount: e.settledAmount !== undefined ? String(e.settledAmount) : "",
        category: e.category ?? "",
        day: e.day ?? "",
        time: e.time ?? "",
        shop: e.shop ?? "",
        notes: e.notes ?? "",
    };
}

export function draftToExpense(
    draft: ExpenseDraft,
    members: Member[],
): { ok: true; expense: Omit<Expense, "id"> & { id?: string } } | { ok: false; error: string } {
    const shop = draft.shop.trim() || undefined;
    const title = draft.title.trim() || shop || "";
    if (!title) return { ok: false, error: "請輸入名稱或店名" };

    const currency = draft.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "幣別必須為 3 碼大寫英文（例如 JPY）" };

    const validMemberIds = members.map((m) => m.id);
    if (!validMemberIds.length) return { ok: false, error: "請先新增至少一位成員" };

    const rawAmount = parseFiniteNum(draft.amount);
    let amount: number | undefined;
    let split: Expense["split"];

    if (draft.mode === "all") {
        if (rawAmount === undefined || rawAmount <= 0) return { ok: false, error: "請輸入大於 0 的金額" };
        amount = rawAmount;
        split = { mode: "all", members: [...validMemberIds] };
    } else if (draft.mode === "some") {
        if (rawAmount === undefined || rawAmount <= 0) return { ok: false, error: "請輸入大於 0 的金額" };
        const chosen = [...new Set(draft.members.filter((id) => validMemberIds.includes(id)))];
        if (!chosen.length) return { ok: false, error: "請至少選擇一位分攤成員" };
        amount = rawAmount;
        split = { mode: "some", members: chosen };
    } else if (draft.mode === "aa") {
        const amounts: Record<string, number> = {};
        for (const id of validMemberIds) {
            const raw = draft.own[id] ?? "";
            if (!raw.trim()) continue;
            const v = parseFiniteNum(raw);
            if (v === undefined || v < 0) return { ok: false, error: "個人金額必須是非負數字" };
            if (v > 0) amounts[id] = v;
        }
        if (!Object.keys(amounts).length) return { ok: false, error: "請至少填寫一位成員的金額" };
        split = { mode: "aa", amounts };
    } else {
        if (rawAmount === undefined || rawAmount <= 0) return { ok: false, error: "請輸入大於 0 的總金額" };
        amount = rawAmount;
        const amounts: Record<string, number> = {};
        for (const id of validMemberIds) {
            const raw = draft.amounts[id] ?? "";
            if (!raw.trim()) continue;
            const v = parseFiniteNum(raw);
            if (v === undefined || v < 0) return { ok: false, error: "個人金額必須是非負數字" };
            amounts[id] = v;
        }
        if (!Object.keys(amounts).length) return { ok: false, error: "請至少填寫一位成員的金額" };
        split = { mode: "exact", amounts, rest: draft.rest };
    }

    let paidBy: Record<string, number> | undefined;
    if (draft.mode !== "aa") {
        if (!draft.multiPayer) {
            if (!draft.payerId || !validMemberIds.includes(draft.payerId)) {
                return { ok: false, error: "請選擇付款人" };
            }
            paidBy = { [draft.payerId]: amount! };
        } else {
            const nextPaid: Record<string, number> = {};
            for (const id of validMemberIds) {
                const raw = draft.paidBy[id] ?? "";
                if (!raw.trim()) continue;
                const v = parseFiniteNum(raw);
                if (v === undefined || v < 0) return { ok: false, error: "付款金額必須是非負數字" };
                if (v > 0) nextPaid[id] = v;
            }
            if (!Object.keys(nextPaid).length) return { ok: false, error: "請至少填寫一位付款人的金額" };
            paidBy = nextPaid;
        }
    }

    let rate: number | undefined;
    if (draft.rate.trim()) {
        const v = parseFiniteNum(draft.rate);
        if (v === undefined || v <= 0) return { ok: false, error: "自訂匯率必須大於 0" };
        rate = draft.storedRate !== undefined && draft.rate.trim() === rateText(draft.storedRate) ? draft.storedRate : v;
    }

    let settledAmount: number | undefined;
    if (draft.settledAmount.trim()) {
        const v = parseFiniteNum(draft.settledAmount);
        if (v === undefined || v < 0) return { ok: false, error: "實扣金額必須是非負數字" };
        settledAmount = v;
    }

    const day = draft.day.trim();
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        return { ok: false, error: "日期格式須為 YYYY-MM-DD" };
    }

    let time: string | undefined;
    if (draft.time.trim()) {
        const parsedTime = normalizeTime(draft.time, MAX_HOUR);
        if (!parsedTime.valid) return { ok: false, error: `時間須為 00:00–${MAX_HOUR}:59` };
        time = parsedTime.value;
    }

    const expense: Omit<Expense, "id"> & { id?: string } = {
        ...(draft.id ? { id: draft.id } : {}),
        title,
        ...(amount !== undefined ? { amount } : {}),
        currency,
        ...(paidBy ? { paidBy } : {}),
        split,
        ...(rate !== undefined ? { rate } : {}),
        ...(settledAmount !== undefined ? { settledAmount } : {}),
        ...(draft.category.trim() ? { category: draft.category.trim() } : {}),
        ...(day ? { day } : {}),
        ...(time ? { time } : {}),
        ...(shop ? { shop } : {}),
        ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
    };

    const check = ExpenseSchema.safeParse({ id: draft.id ?? "e_tmp", ...expense });
    if (!check.success) {
        return { ok: false, error: check.error.issues[0]?.message ?? "帳目格式不正確" };
    }
    return { ok: true, expense };
}

/** 僅保留常用與行程用到的外幣匯率，避免匯出 YAML 過度膨脹。 */
export function mergeFetchedRates(
    existing: Record<string, number>,
    fetched: Record<string, number>,
    baseCurrency: string,
    relevantCurrencies: string[],
): Record<string, number> {
    const keep = new Set<string>([
        ...DEFAULT_KEEP_CURRENCIES,
        ...Object.keys(existing),
        ...relevantCurrencies,
    ]);
    keep.delete(baseCurrency);
    const out: Record<string, number> = {};
    for (const code of [...keep].sort()) {
        const f = fetched[code];
        if (typeof f === "number" && Number.isFinite(f) && f > 0) {
            out[code] = Number(f.toPrecision(6));
        } else if (typeof existing[code] === "number" && Number.isFinite(existing[code]) && existing[code] > 0) {
            out[code] = existing[code];
        }
    }
    return out;
}
