// 分帳頁的顯示資料：依日期分組、自己的淨額、總花費、每個人和每個分類的花費、提醒。計算都用 lib/split.ts，這裡只整理成畫面要的樣子。
import type { Expense, Transfer, TripDoc } from "../lib/schema";
import { allocate, categoryTotals, formatMoney, fromMinor, moneyParts, paidOut, repaidTo, toMinor, type MemberAccount, type SettlementResult, type SettleReport } from "../lib/split";
import { parseTime } from "../lib/time";
import { formatDayLabel } from "./docAdapter";

export interface MoneyValue {
    amount: number;
    currency: string;
}

/** 金額，不寫幣別的代碼（$4,527.00）。這一區只有一種幣別時使用 */
export function bareMoney({ amount, currency }: MoneyValue): string {
    const { symbol, number } = moneyParts(amount, currency);
    return symbol + number;
}

/** 對齊一整排金額用的文字（Money 的 fit）：每一欄出現的寫法，一行一個，最寬的一行就是這一欄的寬度 */
export interface MoneyFit {
    code: string;
    symbol: string;
    number: string;
}

export function moneyFit(list: MoneyValue[]): MoneyFit {
    const parts = list.map((m) => moneyParts(m.amount, m.currency));
    const lines = (texts: string[]) => [...new Set(texts)].filter(Boolean).join("\n");
    // 每個數字一樣寬，所以都當成 0，只留下長度不同的寫法
    return { code: lines(parts.map((p) => p.code)), symbol: lines(parts.map((p) => p.symbol)), number: lines(parts.map((p) => p.number.replace(/\d/g, "0"))) };
}

/** 幣別的代碼和符號，寫在數字前面（JPY ¥、TWD $）。沒有符號時只寫代碼，後面空一格（CHF ） */
export function moneyMark(currency: string): string {
    const { code, symbol } = moneyParts(0, currency);
    return `${code} ${symbol}`;
}

/** 匯率欄位的名稱（給螢幕閱讀器） */
export const rateName = (from: string, to: string): string => `${from} 兌 ${to} 匯率`;

/** 匯率的數字：最多 6 位有效數字。更換結算幣別後，存的是沒有四捨五入的換算結果 */
export const rateText = (rate: number | undefined): string => rate?.toLocaleString("en-US", { maximumSignificantDigits: 6, useGrouping: false }) ?? "";

/** 匯率的文字：1 單位外幣 = 多少結算幣別（JPY ¥1 = TWD $0.22） */
export const rateLabel = (from: string, to: string, rate: number | string): string => `${moneyMark(from)}1 = ${moneyMark(to)}${typeof rate === "number" ? rateText(rate) : rate}`;

/** 旅程用到的幣別，排在幣別選單的最前面 */
export const usedCurrencies = (doc: Pick<TripDoc, "trip" | "settlement" | "expenses">): string[] => [...new Set([doc.trip.currency, doc.settlement.currency, ...doc.expenses.map((e) => e.currency)])].filter(Boolean);

export interface ExpenseGroup {
    /** ISO 日期；沒有日期的是空字串 */
    day: string;
    /** 旅程的第幾天（D1）；不在旅程的日期裡時是空字串 */
    n: string;
    label: string;
    expenses: Expense[];
}

/** 同一天帳目的時間排序：有時間的在前並依早晚排序，沒有時間的排在後面且維持原順序 */
export function compareExpenseTime(a: Pick<Expense, "time">, b: Pick<Expense, "time">): number {
    const ta = parseTime(a.time);
    const tb = parseTime(b.time);
    if (ta === undefined && tb === undefined) return 0;
    if (ta === undefined) return 1;
    if (tb === undefined) return -1;
    return ta - tb;
}

/** 以分隔點串接文字：略過空值，前一段以全形「）」結尾時不補空格（例如「3/1（一）· 08:30」） */
export function joinMeta(parts: (string | false | null | undefined)[]): string {
    const clean = parts.filter((p): p is string => Boolean(p));
    let out = "";
    for (const part of clean) {
        if (!out) out = part;
        else out += out.endsWith("）") ? `· ${part}` : ` · ${part}`;
    }
    return out;
}

/** 組合帳目第二行的「時間 · 店名」：沒有填的部分不顯示；店名與名稱相同時不重複顯示 */
export function expenseMeta(e: Pick<Expense, "title" | "time" | "shop">, formatTime: (t: string) => string = (t) => t): string {
    const time = e.time ? formatTime(e.time) : "";
    const shop = e.shop && e.shop.trim() !== e.title.trim() ? e.shop.trim() : "";
    return joinMeta([time, shop]);
}

/** 花費依日期由早到晚分組，沒有日期的放在最後；同一天依時間排序，沒有時間的維持新增順序 */
export function groupExpenses(doc: Pick<TripDoc, "days" | "expenses">): ExpenseGroup[] {
    const byDay = new Map<string, Expense[]>();
    for (const e of doc.expenses) byDay.set(e.day ?? "", [...(byDay.get(e.day ?? "") ?? []), e]);
    return [...byDay]
        .sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b)))
        .map(([day, expenses]) => {
            const i = doc.days.findIndex((d) => d.date === day);
            return { day, n: day && i >= 0 ? `D${i + 1}` : "", label: day ? formatDayLabel(day) : "未指定日期", expenses: [...expenses].sort(compareExpenseTime) };
        });
}

export interface NetLine {
    label: "應收" | "應付";
    money: string[];
}

/** 某個人的淨額，先應收再應付，每個幣別一個金額；結清的幣別不列出，全部結清時是空陣列 */
export function netLines(report: SettleReport, member: string): NetLine[] {
    const nets = report.groups.map((g) => ({ currency: g.currency, net: g.balances.find((b) => b.member === member)?.net ?? 0 }));
    const line = (label: NetLine["label"], sign: 1 | -1) => ({ label, money: nets.filter((n) => n.net * sign > 0).map((n) => formatMoney(Math.abs(n.net), n.currency)) });
    return [line("應收", 1), line("應付", -1)].filter((l) => l.money.length);
}

export interface MemberCost {
    member: string;
    /** 自己分攤的花費 */
    share: number;
    /** 付款和還錢之後，現在還要給別人的錢；別人要給他時是 0 */
    unpaid: number;
}

/** 每個人的花費（一個幣別）：欠的加總和轉帳的金額一致 */
export const memberCosts = (group: SettlementResult): MemberCost[] => group.balances.map((b) => ({ member: b.member, share: b.spent, unpaid: Math.max(0, -b.net) }));

export interface Debt {
    from: string;
    to: string;
    currency: string;
    /** 還沒還的錢 */
    open: number;
    /** 已經還的錢 */
    repaid: number;
    /** 已還和還沒還的合計 */
    all: number;
}

/** 欠錢還錢：一筆一個。已還是這個人還給對方的全部金額，換算成同樣的幣別 */
export const openDebts = (doc: Pick<TripDoc, "trip" | "settlement" | "expenses" | "members">, group: SettlementResult): Debt[] =>
    group.transfers.map(({ from, to, amount }) => {
        const { currency } = group;
        const repaid = repaidTo(doc, currency, from, to);
        return { from, to, currency, open: amount, repaid, all: addMoney([amount, repaid], currency) };
    });

/** 還沒還的錢加起來，每個幣別一個金額；全部還清的幣別不列出 */
export const debtTotals = (report: SettleReport): MoneyValue[] =>
    report.groups.map((g) => ({ currency: g.currency, amount: addMoney(g.transfers.map((t) => t.amount), g.currency) })).filter((m) => m.amount > 0);

// 用最小單位的整數相加，才不會有小數的誤差
const addMoney = (list: number[], currency: string) => fromMinor(list.reduce((a, b) => a + toMinor(b, currency), 0), currency);

export interface CategoryCost {
    category: string;
    amount: number;
    /** 佔全部的比例，0 到 1 */
    share: number;
    /** 比例的文字。整數，全部加起來是 100；不到 1 的寫 <1% */
    percent: string;
}

/** 每個分類的花費（一個幣別），由多到少。金額是 0 的不列出 */
export function categoryCosts(doc: Pick<TripDoc, "trip" | "settlement" | "expenses" | "members">, currency: string): CategoryCost[] {
    const list = [...categoryTotals(doc, currency)].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);
    const minor = list.map(([, amount]) => toMinor(amount, currency));
    const total = minor.reduce((a, b) => a + b, 0);
    const percents = allocate(100, minor);
    return list.map(([category, amount], i) => ({ category, amount, share: minor[i] / total, percent: percents[i] ? `${percents[i]}%` : "<1%" }));
}

const CATEGORY_COLORS: Record<string, string> = { 餐飲: "--cat-food", 交通: "--cat-transit", 住宿: "--cat-stay", 門票: "--cat-ticket", 購物: "--cat-shop" };

/** 分類的顏色跟著分類，和金額的順序無關。「其他」和自訂的分類是灰色 */
export const categoryColor = (category: string): string => `var(${CATEGORY_COLORS[category] ?? "--cat-other"})`;

/** 還錢紀錄的編號。舊的紀錄沒有 id，用順序代替 */
export const recordKey = (t: Transfer, i: number): string => t.id ?? `#${i}`;

export interface AccountLine {
    label: string;
    /** 負數是減少要給的錢 */
    amount: number;
}

/** 欠的金額怎麼算出來的：每一行加起來剛好是 account.owes。已付和每個人的花費相同；收到的錢比付出的多時寫「已收到」。差額是 0 時不列出 */
export function accountLines(a: MemberAccount, currency: string): AccountLine[] {
    const paid = paidOut(a, currency);
    return [
        { label: "花費", amount: a.spent },
        // 0 - x 不會產生 -0
        { label: paid < 0 ? "已收到" : "已付", amount: 0 - paid },
        ...[
            { label: "四捨五入", amount: a.rounding },
            { label: "金額不符的帳目", amount: a.unmatched },
        ].filter((l) => l.amount),
    ];
}

/** 總花費：合併換算時一個金額，各幣別分開時每個幣別一個 */
export function totals(doc: Pick<TripDoc, "settlement">, report: SettleReport): string[] {
    if (!doc.settlement.byCurrency) return [formatMoney(report.total, doc.settlement.currency)];
    return report.groups.map((g) => ({ g, sum: g.balances.reduce((a, b) => a + b.spent, 0) })).filter((x) => x.sum > 0).map((x) => formatMoney(x.sum, x.g.currency));
}

export interface MissingRate {
    currency: string;
    /** 沒有算進結算的帳目和還錢 */
    count: number;
}

// split.ts 的提醒只有文字，用固定的結尾分辨匯率的提醒
const noRate = (message: string) => message.endsWith("的匯率，沒有算進結算");

/** 缺少匯率的幣別：帳目以 settle 的提醒為準，還錢的提醒沒有編號，用同樣的條件找 */
export function missingRates(doc: Pick<TripDoc, "trip" | "settlement" | "expenses">, report: SettleReport): MissingRate[] {
    const { currency: target, byCurrency, paid } = doc.settlement;
    if (byCurrency) return [];
    const ids = report.warnings.filter((w) => noRate(w.message)).map((w) => w.expense);
    const codes = [
        ...doc.expenses.filter((e) => ids.includes(e.id)).map((e) => e.currency),
        ...paid.filter((t) => t.currency !== target && !doc.trip.rates[t.currency]).map((t) => t.currency),
    ];
    return [...new Set(codes)].sort().map((currency) => ({ currency, count: codes.filter((c) => c === currency).length }));
}

export interface ExpenseWarning {
    expense: string;
    title: string;
    message: string;
}

/** 帳目本身的提醒（例如付款金額和總額不同）。匯率的提醒依幣別合併，用 missingRates */
export function expenseWarnings(doc: Pick<TripDoc, "expenses">, report: SettleReport): ExpenseWarning[] {
    return report.warnings.flatMap(({ expense, message }) => {
        const e = doc.expenses.find((x) => x.id === expense);
        if (!e || noRate(message)) return [];
        return [{ expense: e.id, title: e.title, message: message.slice(e.title.length + 1) }];
    });
}
