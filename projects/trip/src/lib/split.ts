// 分帳：全部均分（all）、部分均分（some）、AA 各付各的（aa）、指定金額（exact）；多幣別換算與結算。
// 計算都用「最小單位的整數」（日圓 1 圓、美元 1 分），平分時把餘數依成員順序分出去，加總一定等於原金額。
import type { Expense, Member, TripDoc } from "./schema";

// ISO 4217 把新台幣定為 2 位小數，但實際上不使用角、分，所以當成 0 位
const DIGITS_OVERRIDE: Record<string, number> = { TWD: 0, HUF: 0 };
const digitsCache = new Map<string, number>(Object.entries(DIGITS_OVERRIDE));
export function fractionDigits(currency: string): number {
    let d = digitsCache.get(currency);
    if (d === undefined) {
        try {
            d = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
        } catch {
            d = 2;
        }
        digitsCache.set(currency, d);
    }
    return d;
}
const scale = (c: string) => 10 ** fractionDigits(c);
export const toMinor = (amount: number, c: string) => Math.round(amount * scale(c));
export const fromMinor = (minor: number, c: string) => minor / scale(c);

export function formatMoney(amount: number, currency: string): string {
    try {
        const digits = fractionDigits(currency);
        return new Intl.NumberFormat("zh-TW", { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: digits, maximumFractionDigits: digits })
            .format(amount)
            .replace(/ /g, " ");
    } catch {
        return `${currency} ${amount}`;
    }
}

/** 把 total 依權重分配成整數，用最大餘數法讓加總剛好等於 total */
export function allocate(total: number, weights: number[]): number[] {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!weights.length) return [];
    if (sum === 0) return allocate(total, weights.map(() => 1));
    const raw = weights.map((w) => (total * w) / sum);
    const base = raw.map((x) => Math.floor(x));
    let rest = total - base.reduce((a, b) => a + b, 0);
    const order = raw.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
    for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) base[order[k].i]++;
    return base;
}

export interface ExpenseShares {
    currency: string;
    /** 最小單位 */
    total: number;
    owed: Record<string, number>;
    paid: Record<string, number>;
    warnings: string[];
}

export function expenseTotal(e: Expense): number {
    if (e.split.mode === "aa" && e.amount === undefined) {
        return Object.values(e.split.amounts).reduce((a, b) => a + b, 0);
    }
    return e.amount ?? 0;
}

/** 一筆帳每個人應付多少、付了多少（帳目本身的幣別，最小單位） */
export function expenseShares(e: Expense): ExpenseShares {
    const c = e.currency;
    const warnings: string[] = [];
    const total = toMinor(expenseTotal(e), c);
    const owed: Record<string, number> = {};
    let paid: Record<string, number> = {};
    const s = e.split;

    if (s.mode === "all" || s.mode === "some") {
        const members = [...new Set(s.members)];
        if (!members.length) warnings.push("沒有選分攤的人");
        allocate(total, members.map(() => 1)).forEach((v, i) => (owed[members[i]] = v));
    } else if (s.mode === "aa") {
        for (const [m, v] of Object.entries(s.amounts)) owed[m] = toMinor(v, c);
        paid = { ...owed };
        const sum = Object.values(owed).reduce((a, b) => a + b, 0);
        if (e.amount !== undefined && sum !== total) {
            warnings.push(`個人金額加總 ${fromMinor(sum, c)} 和總額 ${fromMinor(total, c)} 不同`);
        }
        return { currency: c, total: sum, owed, paid, warnings };
    } else {
        const ids = Object.keys(s.amounts);
        const base = ids.map((m) => toMinor(s.amounts[m], c));
        const rest = total - base.reduce((a, b) => a + b, 0);
        let extra: number[];
        if (rest === 0) extra = ids.map(() => 0);
        else if (s.rest === "equal") extra = signedAllocate(rest, ids.map(() => 1));
        else extra = signedAllocate(rest, base);
        ids.forEach((m, i) => (owed[m] = base[i] + extra[i]));
    }

    for (const [m, v] of Object.entries(e.paidBy ?? {})) paid[m] = (paid[m] ?? 0) + toMinor(v, c);
    const paidSum = Object.values(paid).reduce((a, b) => a + b, 0);
    if (!Object.keys(paid).length) warnings.push("沒有填付款人");
    else if (paidSum !== total) warnings.push(`付款金額加總 ${fromMinor(paidSum, c)} 和總額 ${fromMinor(total, c)} 不同`);
    return { currency: c, total, owed, paid, warnings };
}

function signedAllocate(total: number, weights: number[]): number[] {
    if (total >= 0) return allocate(total, weights);
    return allocate(-total, weights).map((x) => -x);
}

/** 1 單位 currency = 多少結算幣別；找不到匯率回傳 undefined */
export function rateFor(doc: Pick<TripDoc, "trip" | "settlement">, currency: string, e?: Expense): number | undefined {
    if (currency === doc.settlement.currency) return 1;
    if (e?.rate) return e.rate;
    return doc.trip.rates[currency];
}

export interface Balance {
    member: string;
    /** 個人花費（應付的部分，含 AA） */
    spent: number;
    paid: number;
    /** 正數：別人欠他；負數：他欠別人 */
    net: number;
}

export interface SettlementResult {
    currency: string;
    balances: Balance[];
    transfers: { from: string; to: string; amount: number }[];
}

export interface SettleReport {
    groups: SettlementResult[];
    warnings: { expense?: string; message: string }[];
    total: number;
}

/** 計算每個人的淨額和最少次數的轉帳。金額是一般數字（不是最小單位）。 */
export function settle(doc: Pick<TripDoc, "trip" | "settlement" | "expenses" | "members">): SettleReport {
    const warnings: SettleReport["warnings"] = [];
    const members = doc.members.map((m) => m.id);
    const groups = new Map<string, { spent: Map<string, number>; paid: Map<string, number>; net: Map<string, number> }>();
    const target = doc.settlement.currency;
    const byCur = doc.settlement.byCurrency;
    const group = (c: string) => {
        let g = groups.get(c);
        if (!g) {
            g = { spent: new Map(), paid: new Map(), net: new Map() };
            groups.set(c, g);
        }
        return g;
    };
    const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
    let total = 0;

    for (const e of doc.expenses) {
        const sh = expenseShares(e);
        for (const w of sh.warnings) warnings.push({ expense: e.id, message: `${e.title}：${w}` });
        const people = [...new Set([...Object.keys(sh.owed), ...Object.keys(sh.paid)])];
        for (const p of people) {
            if (!members.includes(p)) warnings.push({ expense: e.id, message: `${e.title}：找不到成員 ${p}` });
        }
        const netMinor = people.map((p) => (sh.paid[p] ?? 0) - (sh.owed[p] ?? 0));

        if (byCur) {
            const g = group(e.currency);
            people.forEach((p, i) => {
                add(g.spent, p, fromMinor(sh.owed[p] ?? 0, e.currency));
                add(g.paid, p, fromMinor(sh.paid[p] ?? 0, e.currency));
                add(g.net, p, fromMinor(netMinor[i], e.currency));
            });
            continue;
        }

        // 換算成結算幣別：settledAmount 優先，其次是這筆的匯率，最後是 trip.rates
        let factor: number | undefined;
        if (e.settledAmount !== undefined && sh.total) factor = e.settledAmount / fromMinor(sh.total, e.currency);
        else factor = rateFor(doc, e.currency, e);
        if (factor === undefined) {
            warnings.push({ expense: e.id, message: `${e.title}：沒有 ${e.currency} → ${target} 的匯率，沒有算進結算` });
            continue;
        }
        const g = group(target);
        const conv = (minor: number) => (fromMinor(minor, e.currency) * factor!);
        // 淨額換算後再用最大餘數法修正，讓這筆帳的淨額加總仍然是 0
        const netTarget = zeroSumRound(netMinor.map(conv), target);
        people.forEach((p, i) => {
            add(g.spent, p, roundTo(conv(sh.owed[p] ?? 0), target));
            add(g.paid, p, roundTo(conv(sh.paid[p] ?? 0), target));
            add(g.net, p, netTarget[i]);
        });
        total += roundTo(conv(sh.total), target);
    }

    // 已經還的錢：from 付給 to，from 的淨額增加，to 的淨額減少
    for (const t of doc.settlement.paid) {
        let cur = t.currency;
        let amount = t.amount;
        if (!byCur && cur !== target) {
            const r = doc.trip.rates[cur];
            if (!r) {
                warnings.push({ message: `已還款 ${t.amount} ${cur} 沒有匯率，沒有算進結算` });
                continue;
            }
            amount = roundTo(amount * r, target);
            cur = target;
        }
        const g = group(cur);
        add(g.net, t.from, amount);
        add(g.net, t.to, -amount);
    }

    const result: SettlementResult[] = [];
    for (const [currency, g] of groups) {
        const ids = [...new Set([...members, ...g.net.keys(), ...g.spent.keys()])];
        const balances = ids.map((m) => ({
            member: m,
            spent: roundTo(g.spent.get(m) ?? 0, currency),
            paid: roundTo(g.paid.get(m) ?? 0, currency),
            net: roundTo(g.net.get(m) ?? 0, currency),
        }));
        result.push({ currency, balances, transfers: minimalTransfers(balances, currency) });
    }
    if (!byCur && !result.length) result.push({ currency: target, balances: members.map((m) => ({ member: m, spent: 0, paid: 0, net: 0 })), transfers: [] });
    return { groups: result, warnings, total };
}

function roundTo(x: number, c: string) {
    return fromMinor(Math.round(x * scale(c)), c);
}

/** 一組加總為 0 的小數，四捨五入到幣別的最小單位後加總仍然是 0 */
function zeroSumRound(values: number[], c: string): number[] {
    const minor = values.map((v) => v * scale(c));
    const floors = minor.map(Math.floor);
    let rest = -floors.reduce((a, b) => a + b, 0);
    const order = minor.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r || a.i - b.i);
    for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length, rest--) floors[order[k].i]++;
    return floors.map((v) => fromMinor(v, c));
}

/** 貪婪法：最大的債務人付給最大的債權人，轉帳次數最多是人數 - 1 */
export function minimalTransfers(balances: Balance[], currency: string) {
    const eps = 0.5 / scale(currency);
    const debtors = balances.filter((b) => b.net < -eps).map((b) => ({ id: b.member, v: -b.net }));
    const creditors = balances.filter((b) => b.net > eps).map((b) => ({ id: b.member, v: b.net }));
    const out: { from: string; to: string; amount: number }[] = [];
    while (debtors.length && creditors.length) {
        debtors.sort((a, b) => b.v - a.v);
        creditors.sort((a, b) => b.v - a.v);
        const d = debtors[0];
        const c = creditors[0];
        const x = roundTo(Math.min(d.v, c.v), currency);
        if (x > 0) out.push({ from: d.id, to: c.id, amount: x });
        d.v = roundTo(d.v - x, currency);
        c.v = roundTo(c.v - x, currency);
        if (d.v <= eps) debtors.shift();
        if (c.v <= eps) creditors.shift();
    }
    return out;
}

export function memberName(members: Member[], id: string) {
    return members.find((m) => m.id === id)?.name ?? id;
}

export const SPLIT_LABEL = {
    all: "全部均分",
    some: "部分均分",
    aa: "AA（各付各的）",
    exact: "指定金額",
} as const;
