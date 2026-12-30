// 分帳：大家平分（all）、部分人平分（some）、各付各的（aa）、各自金額（exact）；多幣別換算與結算。
// 計算都用「最小單位的整數」（日圓 1 圓、美元 1 分），平分時把餘數依成員順序分出去，加總一定等於原金額。
import type { Expense, Member, PayMethod, Transfer, TripDoc } from "./schema";

// 計算用的小數位數。ISO 4217 把新台幣定為 2 位小數，但實際上不使用角、分，所以當成 0 位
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

export interface MoneyParts {
    code: string;
    /** 和代碼相同的符號（CHF）是空字串 */
    symbol: string;
    /** 負號緊接在數字前面，和符號之間空一格 */
    number: string;
}

const formats = new Map<string, { symbol: string; number: Intl.NumberFormat }>();
function moneyFormat(currency: string) {
    let f = formats.get(currency);
    if (!f) {
        let symbol = "";
        let digits = 2;
        try {
            const intl = new Intl.NumberFormat("zh-TW", { style: "currency", currency, currencyDisplay: "narrowSymbol" });
            const mark = intl.formatToParts(0).find((p) => p.type === "currency")?.value ?? "";
            symbol = mark === currency ? "" : mark;
            digits = Math.max(2, intl.resolvedOptions().maximumFractionDigits ?? 2);
        } catch {
            // 不是幣別代碼：只寫原本的文字和數字
        }
        f = { symbol, number: new Intl.NumberFormat("zh-TW", { minimumFractionDigits: digits, maximumFractionDigits: digits }) };
        formats.set(currency, f);
    }
    return f;
}

/** 顯示用的金額，分成代碼、符號和數字。至少兩位小數（日圓和新台幣也是），和計算用的 fractionDigits 無關 */
export function moneyParts(amount: number, currency: string): MoneyParts {
    const { symbol, number } = moneyFormat(currency);
    const text = number.format(amount);
    // 四捨五入後是 0 時不寫負號
    const shown = /[1-9]/.test(text) ? text : text.replace("-", "");
    return { code: currency, symbol, number: symbol && shown.startsWith("-") ? ` ${shown}` : shown };
}

/** 金額的文字：TWD $1.00、TWD $ -7,506.00、CHF 1.00、CHF -1.00 */
export function formatMoney(amount: number, currency: string): string {
    const { code, symbol, number } = moneyParts(amount, currency);
    return `${code} ${symbol}${number}`;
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
    /** 個人花費（自己分攤的部分，含各付各的） */
    spent: number;
    paid: number;
    /** 還給別人的錢減去收到的錢 */
    repaid: number;
    /** 正數：別人欠他；負數：他欠別人 */
    net: number;
}

/** 已付：付款加上還給別人的錢，減去收到的錢。收到的比較多時是負數。用最小單位相加，才沒有小數的誤差 */
export const paidOut = ({ paid, repaid }: Pick<Balance, "paid" | "repaid">, currency: string): number => fromMinor(toMinor(paid, currency) + toMinor(repaid, currency), currency) + 0;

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

type SplitDoc = Pick<TripDoc, "trip" | "settlement" | "expenses" | "members">;

/** 一筆帳目換算成結算幣別之後，每個人的部分 */
interface ExpenseEntry {
    expense: Expense;
    currency: string;
    total: number;
    people: { member: string; spent: number; paid: number; net: number }[];
}

interface TransferEntry {
    transfer: Transfer;
    currency: string;
    amount: number;
}

/** 把每一筆帳目和還錢換算成結算幣別（各幣別分開時不換算）。沒有匯率的不列入，只留下提醒 */
function ledger(doc: SplitDoc) {
    const warnings: SettleReport["warnings"] = [];
    const expenses: ExpenseEntry[] = [];
    const transfers: TransferEntry[] = [];
    const members = doc.members.map((m) => m.id);
    const target = doc.settlement.currency;
    const byCur = doc.settlement.byCurrency;

    for (const e of doc.expenses) {
        const sh = expenseShares(e);
        for (const w of sh.warnings) warnings.push({ expense: e.id, message: `${e.title}：${w}` });
        const people = [...new Set([...Object.keys(sh.owed), ...Object.keys(sh.paid)])];
        for (const p of people) {
            if (!members.includes(p)) warnings.push({ expense: e.id, message: `${e.title}：找不到成員 ${p}` });
        }
        const netMinor = people.map((p) => (sh.paid[p] ?? 0) - (sh.owed[p] ?? 0));

        if (byCur) {
            const plain = (minor: number) => fromMinor(minor, e.currency);
            expenses.push({
                expense: e,
                currency: e.currency,
                total: plain(sh.total),
                people: people.map((p, i) => ({ member: p, spent: plain(sh.owed[p] ?? 0), paid: plain(sh.paid[p] ?? 0), net: plain(netMinor[i]) })),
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
        const conv = (minor: number) => (fromMinor(minor, e.currency) * factor!);
        // 換算後用最大餘數法四捨五入：每個人的淨額加起來仍然是 0，花費加起來仍然是這筆帳的金額
        const each = (minor: number[]) => sumRound(minor.map(conv), target, conv(minor.reduce((a, b) => a + b, 0)));
        const spent = each(people.map((p) => sh.owed[p] ?? 0));
        const paid = each(people.map((p) => sh.paid[p] ?? 0));
        const net = sumRound(netMinor.map(conv), target, 0);
        expenses.push({
            expense: e,
            currency: target,
            total: roundTo(conv(sh.total), target),
            people: people.map((p, i) => ({ member: p, spent: spent[i], paid: paid[i], net: net[i] })),
        });
    }

    for (const t of doc.settlement.paid) {
        let currency = t.currency;
        let amount = t.amount;
        if (!byCur && currency !== target) {
            const r = doc.trip.rates[currency];
            if (!r) {
                warnings.push({ message: `已還錢 ${formatMoney(t.amount, currency)} 沒有匯率，沒有算進結算` });
                continue;
            }
            amount = roundTo(amount * r, target);
            currency = target;
        }
        transfers.push({ transfer: t, currency, amount });
    }
    return { expenses, transfers, warnings };
}

/** 計算每個人的淨額和轉帳（配對見 minimalTransfers）。金額是一般數字（不是最小單位）。 */
export function settle(doc: SplitDoc): SettleReport {
    const { expenses, transfers, warnings } = ledger(doc);
    const members = doc.members.map((m) => m.id);
    const groups = new Map<string, Record<"spent" | "paid" | "repaid" | "net", Map<string, number>>>();
    const target = doc.settlement.currency;
    const byCur = doc.settlement.byCurrency;
    const group = (c: string) => {
        let g = groups.get(c);
        if (!g) {
            g = { spent: new Map(), paid: new Map(), repaid: new Map(), net: new Map() };
            groups.set(c, g);
        }
        return g;
    };
    const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
    let total = 0;

    for (const e of expenses) {
        const g = group(e.currency);
        for (const p of e.people) {
            add(g.spent, p.member, p.spent);
            add(g.paid, p.member, p.paid);
            add(g.net, p.member, p.net);
        }
        if (!byCur) total += e.total;
    }

    // 已經還的錢：from 付給 to，from 的淨額增加，to 的淨額減少
    for (const { transfer: t, currency, amount } of transfers) {
        const g = group(currency);
        for (const m of [g.repaid, g.net]) {
            add(m, t.from, amount);
            add(m, t.to, -amount);
        }
    }

    const result: SettlementResult[] = [];
    for (const [currency, g] of groups) {
        const ids = [...new Set([...members, ...g.net.keys(), ...g.spent.keys()])];
        const balances = ids.map((m) => ({
            member: m,
            spent: roundTo(g.spent.get(m) ?? 0, currency),
            paid: roundTo(g.paid.get(m) ?? 0, currency),
            repaid: roundTo(g.repaid.get(m) ?? 0, currency),
            net: roundTo(g.net.get(m) ?? 0, currency),
        }));
        result.push({ currency, balances, transfers: minimalTransfers(balances, currency) });
    }
    if (!byCur && !result.length) result.push({ currency: target, balances: members.map((m) => ({ member: m, spent: 0, paid: 0, repaid: 0, net: 0 })), transfers: [] });
    return { groups: result, warnings, total };
}

/** 一個結算幣別裡，每個分類的花費。沒有填分類的算進「其他」。沒有匯率的帳目不列入，和 settle() 相同 */
export function categoryTotals(doc: SplitDoc, currency: string): Map<string, number> {
    const out = new Map<string, number>();
    for (const e of ledger(doc).expenses) {
        if (e.currency !== currency) continue;
        const name = e.expense.category?.trim() || "其他";
        out.set(name, roundTo((out.get(name) ?? 0) + e.total, currency));
    }
    return out;
}

/** 一個結算幣別裡，某個人已經還給另一個人多少。換算的方式和 settle() 相同，沒有匯率的不列入 */
export function repaidTo(doc: SplitDoc, currency: string, from: string, to: string): number {
    const list = ledger(doc).transfers.filter((t) => t.currency === currency && t.transfer.from === from && t.transfer.to === to);
    return fromMinor(list.reduce((a, t) => a + toMinor(t.amount, currency), 0), currency);
}

export interface MemberAccount {
    /** 自己有分攤或付款的帳目，依新增的順序。金額是這個人的部分 */
    expenses: { expense: Expense; spent: number; paid: number }[];
    /** 還錢給別人、收到別人還的錢。repaid 是兩者的差 */
    given: { transfer: Transfer; amount: number }[];
    received: { transfer: Transfer; amount: number }[];
    spent: number;
    paid: number;
    repaid: number;
    /** 換算和平分的餘數：讓各項加起來剛好等於 owes */
    rounding: number;
    /** 付款和總額對不上的帳目，沒有算進結算的部分 */
    unmatched: number;
    /** 還要給別人的錢；負數是別人要給他的。spent - paidOut() + rounding + unmatched */
    owes: number;
}

/** 一個人在一個結算幣別裡的帳：owes 怎麼算出來的。結果和 settle() 的淨額一致 */
export function memberAccount(doc: SplitDoc, currency: string, member: string): MemberAccount {
    const { expenses, transfers } = ledger(doc);
    const units = (x: number) => Math.round(x * scale(currency));
    // 加總用最小單位的整數。+ 0 把 -0 變成 0
    const sum = (values: number[]) => fromMinor(values.reduce((a, b) => a + units(b), 0), currency) + 0;
    const mine = expenses.filter((e) => e.currency === currency).flatMap((e) => {
        const p = e.people.find((x) => x.member === member);
        return p ? [{ ...p, expense: e.expense, matched: !expenseShares(e.expense).warnings.length }] : [];
    });
    const cash = transfers.filter((t) => t.currency === currency);
    const given = cash.filter((t) => t.transfer.from === member).map(({ transfer, amount }) => ({ transfer, amount }));
    const received = cash.filter((t) => t.transfer.to === member).map(({ transfer, amount }) => ({ transfer, amount }));
    const spent = sum(mine.map((e) => e.spent));
    const paid = sum(mine.map((e) => e.paid));
    const repaid = sum([...given.map((t) => t.amount), ...received.map((t) => -t.amount)]);
    const gap = (matched: boolean) => sum(mine.filter((e) => e.matched === matched).flatMap((e) => [e.paid, -e.spent, -e.net]));
    const rounding = gap(true);
    const unmatched = gap(false);
    return {
        expenses: mine.filter((e) => e.spent || e.paid).map(({ expense, spent, paid }) => ({ expense, spent, paid })),
        given,
        received,
        spent,
        paid,
        repaid,
        rounding,
        unmatched,
        owes: sum([spent, -paid, -repaid, rounding, unmatched]),
    };
}

function roundTo(x: number, c: string) {
    return fromMinor(Math.round(x * scale(c)), c);
}

/** 一組加總為 total 的小數，四捨五入到幣別的最小單位後，加總剛好是四捨五入的 total */
function sumRound(values: number[], c: string, total: number): number[] {
    const minor = values.map((v) => v * scale(c));
    const floors = minor.map(Math.floor);
    let rest = Math.round(total * scale(c)) - floors.reduce((a, b) => a + b, 0);
    const order = minor.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r || a.i - b.i);
    for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length, rest--) floors[order[k].i]++;
    return floors.map((v) => fromMinor(v, c));
}

/** 超過這個人數時不試全部的組合（人數每多 1 個，計算的時間變成 2 倍） */
const EXACT_MAX = 12;

/**
 * 把差額（最小單位，都不是 0）分成最多組，每一組加起來是 0，回傳每一組的索引。湊不成 0 的人放在最後一組。
 * 一組結清的次數是人數 - 1，所以組數最多時，次數最少。人數超過 EXACT_MAX 時，只找金額相同的兩個人。
 */
function offsetGroups(nets: number[]): number[][] {
    const n = nets.length;
    if (n > EXACT_MAX) {
        const rest = new Set(nets.keys());
        const pairs: number[][] = [];
        for (const i of nets.keys()) {
            const j = rest.has(i) ? [...rest].find((k) => nets[k] === -nets[i]) : undefined;
            if (j === undefined) continue;
            pairs.push([i, j]);
            rest.delete(i);
            rest.delete(j);
        }
        return [...pairs, [...rest]];
    }
    // set 的每一個 bit 是一個人。most[set] 是這些人裡面最多有幾組，last[set] 是最後加進來的人
    const size = 1 << n;
    const sum = new Array<number>(size).fill(0);
    const most = new Array<number>(size).fill(0);
    const last = new Array<number>(size).fill(0);
    for (let set = 1; set < size; set++) {
        let best = -1;
        for (let i = 0; i < n; i++) {
            if (!(set & (1 << i))) continue;
            const before = set ^ (1 << i);
            sum[set] = sum[before] + nets[i];
            if (most[before] > best) {
                best = most[before];
                last[set] = i;
            }
        }
        most[set] = best + (sum[set] === 0 ? 1 : 0);
    }
    const groups: number[][] = [[]];
    for (let set = size - 1; set; set ^= 1 << last[set]) {
        if (sum[set] === 0 && groups.at(-1)!.length) groups.push([]);
        groups.at(-1)!.push(last[set]);
    }
    return groups;
}

/**
 * 還錢的配對：剛好可以互相抵銷的人先分成一組，再讓組裡欠最多的人付給該收最多的人。
 * 有差額的人在 EXACT_MAX 以內時，轉帳次數最少；更多人時可能多幾次，但最多是人數 - 1。
 */
export function minimalTransfers(balances: Balance[], currency: string) {
    const people = balances.map((b) => ({ id: b.member, v: toMinor(b.net, currency) })).filter((p) => p.v);
    // 4 個人以內，由大到小配對就是最少次數
    const groups = people.length > 4 ? offsetGroups(people.map((p) => p.v)) : [[...people.keys()]];
    const out: { from: string; to: string; amount: number }[] = [];
    for (const group of groups) {
        const members = group.sort((a, b) => a - b).map((i) => people[i]);
        const debtors = members.filter((p) => p.v < 0).map((p) => ({ id: p.id, v: -p.v }));
        const creditors = members.filter((p) => p.v > 0).map((p) => ({ ...p }));
        while (debtors.length && creditors.length) {
            debtors.sort((a, b) => b.v - a.v);
            creditors.sort((a, b) => b.v - a.v);
            const [d, c] = [debtors[0], creditors[0]];
            const x = Math.min(d.v, c.v);
            out.push({ from: d.id, to: c.id, amount: fromMinor(x, currency) });
            d.v -= x;
            c.v -= x;
            if (!d.v) debtors.shift();
            if (!c.v) creditors.shift();
        }
    }
    // 只有一組時本來就由大到小
    return out.sort((a, b) => b.amount - a.amount);
}

export function memberName(members: Member[], id: string) {
    return members.find((m) => m.id === id)?.name ?? id;
}

export const PAY_METHOD_LABEL: Record<PayMethod, string> = {
    cash: "現金",
    transfer: "轉帳",
    mobile: "行動支付",
    other: "其他",
};

export const SPLIT_LABEL = {
    all: "大家平分",
    some: "部分人平分",
    aa: "各付各的",
    exact: "各自金額",
} as const;
