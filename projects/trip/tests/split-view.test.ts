import { describe, expect, it } from "vitest";
import { memberAccount, paidOut, settle } from "../src/lib/split";
import type { Expense, TripDoc } from "../src/lib/schema";
import { EXPENSE_CATEGORIES } from "../src/design/splitForm";
import { accountLines, bareMoney, categoryColor, categoryCosts, compareExpenseTime, debtTotals, expenseMeta, expenseWarnings, groupExpenses, joinMeta, memberCosts, missingRates, moneyFit, moneyMark, netLines, openDebts, rateLabel, rateName, rateText, recordKey, totals, usedCurrencies } from "../src/design/splitView";

const expense = (id: string, currency: string, amount: number, more: Partial<Expense> = {}): Expense =>
    ({ id, title: id, amount, currency, paidBy: { a: amount }, split: { mode: "all", members: ["a", "b"] }, ...more }) as Expense;

const doc = (expenses: Expense[], byCurrency = false) =>
    ({
        trip: { currency: "JPY", rates: { JPY: 0.2 } },
        days: [{ date: "2027-03-01" }, { date: "2027-03-02" }],
        members: [
            { id: "a", name: "甲" },
            { id: "b", name: "乙" },
        ],
        expenses,
        settlement: { currency: "TWD", byCurrency, paid: [] },
    }) as unknown as TripDoc;

describe("分帳頁的顯示資料", () => {
    it("依日期由早到晚分組，沒有日期的放在最後", () => {
        const groups = groupExpenses(doc([expense("x", "TWD", 1), expense("y", "TWD", 1, { day: "2027-03-02" }), expense("z", "TWD", 1, { day: "2027-02-28" })]));
        expect(groups.map((g) => [g.n, g.expenses[0].id])).toEqual([
            ["", "z"],
            ["D2", "y"],
            ["", "x"],
        ]);
        expect(groups[2].label).toBe("未指定日期");
    });

    it("同一天的帳目依時間排序，跨夜時間在後面，沒有時間的排最後且維持原順序", () => {
        const list = [
            expense("u1", "JPY", 100, { day: "2027-03-01" }),
            expense("late", "JPY", 100, { day: "2027-03-01", time: "25:30" }),
            expense("t1a", "JPY", 100, { day: "2027-03-01", time: "12:00" }),
            expense("u2", "JPY", 100, { day: "2027-03-01" }),
            expense("early", "JPY", 100, { day: "2027-03-01", time: "08:30" }),
            expense("t1b", "JPY", 100, { day: "2027-03-01", time: "12:00" }),
        ];
        const [group] = groupExpenses(doc(list));
        expect(group.expenses.map((e) => e.id)).toEqual(["early", "t1a", "t1b", "late", "u1", "u2"]);
        expect(compareExpenseTime({ time: "09:00" }, { time: "25:00" })).toBeLessThan(0);
        expect(compareExpenseTime({}, {})).toBe(0);
    });

    it("帳目第二行組合時間和店名，省略空欄位且店名與名稱相同時不重複", () => {
        expect(expenseMeta({ title: "晚餐", time: "19:30", shop: "淺草今半" })).toBe("19:30 · 淺草今半");
        expect(expenseMeta({ title: "晚餐", time: "19:30" })).toBe("19:30");
        expect(expenseMeta({ title: "晚餐", shop: "淺草今半" })).toBe("淺草今半");
        expect(expenseMeta({ title: "晚餐" })).toBe("");
        expect(expenseMeta({ title: "淺草今半", shop: "淺草今半" })).toBe("");
        expect(expenseMeta({ title: "淺草今半", time: "25:30", shop: "淺草今半" })).toBe("25:30");
        expect(expenseMeta({ title: "宵夜", time: "25:30", shop: "一蘭拉麵" }, (t) => (t === "25:30" ? "01:30 隔天" : t))).toBe("01:30 隔天 · 一蘭拉麵");
        expect(joinMeta(["3/1（一）", "08:30"])).toBe("3/1（一）· 08:30");
        expect(joinMeta(["3/1（一）", expenseMeta({ title: "晚餐", time: "19:30", shop: "淺草今半" })])).toBe("3/1（一）· 19:30 · 淺草今半");
        expect(joinMeta(["淺草今半（本店）", "", undefined, false, "餐飲"])).toBe("淺草今半（本店）· 餐飲");
    });

    it("合併換算時只有一個淨額和總花費", () => {
        const d = doc([expense("x", "JPY", 1000), expense("y", "TWD", 100, { paidBy: { b: 100 } })]);
        const r = settle(d);
        expect(netLines(r, "a")).toEqual([{ label: "應收", money: ["TWD $50.00"] }]);
        expect(netLines(r, "b")).toEqual([{ label: "應付", money: ["TWD $50.00"] }]);
        expect(totals(d, r)).toEqual(["TWD $300.00"]);
    });

    it("各幣別分開時，應收和應付各自列出每個幣別", () => {
        const d = doc([expense("x", "JPY", 1000), expense("y", "TWD", 100, { paidBy: { b: 100 } })], true);
        const r = settle(d);
        expect(netLines(r, "a")).toEqual([
            { label: "應收", money: ["JPY ¥500.00"] },
            { label: "應付", money: ["TWD $50.00"] },
        ]);
        expect(missingRates(d, r)).toEqual([]);
    });

    it("缺少的匯率依幣別合併，和帳目本身的提醒分開", () => {
        const d = doc([expense("x", "KRW", 1000), expense("y", "KRW", 500), expense("z", "TWD", 100, { paidBy: { a: 40 } })]);
        const r = settle(d);
        expect(missingRates(d, r)).toEqual([{ currency: "KRW", count: 2 }]);
        expect(expenseWarnings(d, r).map((w) => w.expense)).toEqual(["z"]);
    });

    it("對齊用的文字：每一欄每種寫法一行，數字只看長度", () => {
        const list = [
            { amount: 18000, currency: "JPY" },
            { amount: 336, currency: "TWD" },
            { amount: 862, currency: "TWD" },
            { amount: -7506, currency: "TWD" },
            { amount: 1, currency: "CHF" },
        ];
        expect(moneyFit(list)).toEqual({ code: "JPY\nTWD\nCHF", symbol: "¥\n$", number: "00,000.00\n000.00\n -0,000.00\n0.00" });
        expect(moneyFit([])).toEqual({ code: "", symbol: "", number: "" });
        expect(list.map(bareMoney)).toEqual(["¥18,000.00", "$336.00", "$862.00", "$ -7,506.00", "1.00"]);
    });

    it("匯率寫成 1 單位外幣等於多少結算幣別，幣別在數字前面", () => {
        expect(rateLabel("JPY", "TWD", 0.22)).toBe("JPY ¥1 = TWD $0.22");
        expect(rateName("JPY", "TWD")).toBe("JPY 兌 TWD 匯率");
        expect(rateLabel("USD", "JPY", 150)).toBe("USD $1 = JPY ¥150");
        expect(rateLabel("EUR", "KRW", 1500)).toBe("EUR €1 = KRW ₩1500");
        // 沒有符號的幣別只寫代碼
        expect(rateLabel("CHF", "TWD", 36)).toBe("CHF 1 = TWD $36");
        expect(moneyMark("不是幣別")).toBe("不是幣別 ");
    });

    it("匯率最多顯示 6 位有效數字", () => {
        expect(rateText(1 / 0.21)).toBe("4.7619");
        expect(rateText(32.1 / 0.21)).toBe("152.857");
        expect(rateText(12345.678)).toBe("12345.7");
        expect(rateText(0.0000000123456789)).toBe("0.0000000123457");
        expect(rateText(0.21)).toBe("0.21");
        expect(rateText(undefined)).toBe("");
        expect(rateLabel("TWD", "JPY", 1 / 0.21)).toBe("TWD $1 = JPY ¥4.7619");
    });

    it("每個人的花費：花費是自己分攤的金額，欠的金額和轉帳清單一致", () => {
        const d = doc([expense("x", "JPY", 1000), expense("y", "TWD", 100, { paidBy: { b: 100 } })]);
        const [group] = settle(d).groups;
        expect(memberCosts(group)).toEqual([
            { member: "a", share: 150, unpaid: 0 },
            { member: "b", share: 150, unpaid: 50 },
        ]);
        expect(group.transfers).toMatchObject([{ from: "b", to: "a", amount: 50 }]);

        // 還錢後欠的金額變成 0，花費不變
        const paid = { ...d, settlement: { ...d.settlement, paid: [{ id: "t", from: "b", to: "a", amount: 50, currency: "TWD" }] } } as TripDoc;
        const [after] = settle(paid).groups;
        expect(memberCosts(after).map((c) => [c.share, c.unpaid])).toEqual([[150, 0], [150, 0]]);
        expect(after.transfers).toEqual([]);
    });

    it("每個人的花費：各幣別分開時，每個幣別各自計算", () => {
        const r = settle(doc([expense("x", "JPY", 1000), expense("y", "TWD", 100, { paidBy: { b: 100 } })], true));
        const by = Object.fromEntries(r.groups.map((g) => [g.currency, memberCosts(g).map((c) => [c.member, c.share, c.unpaid])]));
        expect(by).toEqual({ JPY: [["a", 500, 0], ["b", 500, 500]], TWD: [["a", 50, 50], ["b", 50, 0]] });
        for (const g of r.groups) for (const c of memberCosts(g)) expect(g.transfers.filter((t) => t.from === c.member).reduce((n, t) => n + t.amount, 0)).toBe(c.unpaid);
    });

    it("欠錢還錢：已還是這個人還給對方的金額，換算成結算幣別，和還沒還的加起來是全部", () => {
        const base = doc([expense("x", "TWD", 1000), expense("y", "JPY", 1000)]);
        const paid = [
            { id: "t", from: "b", to: "a", amount: 100, currency: "TWD" },
            { id: "u", from: "b", to: "a", amount: 333, currency: "JPY" },
            // 反方向的和沒有匯率的不算
            { id: "v", from: "a", to: "b", amount: 30, currency: "TWD" },
            { id: "w", from: "b", to: "a", amount: 5, currency: "EUR" },
        ];
        const d = { ...base, settlement: { ...base.settlement, paid } } as TripDoc;
        const r = settle(d);
        expect(openDebts(d, r.groups[0])).toEqual([{ from: "b", to: "a", currency: "TWD", open: 463, repaid: 167, all: 630 }]);
        expect(debtTotals(r)).toEqual([{ currency: "TWD", amount: 463 }]);
        // 各幣別分開：每個幣別各自計算，還清的幣別沒有合計
        const each = { ...d, settlement: { ...d.settlement, byCurrency: true, paid: [paid[0], { ...paid[1], amount: 500 }] } } as TripDoc;
        const groups = settle(each).groups;
        expect(groups.flatMap((g) => openDebts(each, g))).toEqual([{ from: "b", to: "a", currency: "TWD", open: 400, repaid: 100, all: 500 }]);
        expect(debtTotals(settle(each))).toEqual([{ currency: "TWD", amount: 400 }]);
    });

    it("分類：由多到少，沒有填的算進其他，0 不列出，加起來等於總花費", () => {
        const list = [expense("x", "JPY", 1000, { category: "交通" }), expense("y", "TWD", 500, { category: "餐飲" }), expense("z", "TWD", 90), expense("w", "TWD", 10, { category: "其他" }), expense("v", "TWD", 0, { category: "購物" }), expense("u", "EUR", 9, { category: "住宿" })];
        const costs = categoryCosts(doc(list), "TWD");
        expect(costs.map((c) => [c.category, c.amount, c.percent])).toEqual([["餐飲", 500, "63%"], ["交通", 200, "25%"], ["其他", 100, "12%"]]);
        expect(costs.reduce((n, c) => n + c.amount, 0)).toBe(settle(doc(list)).total);
        expect(costs.reduce((n, c) => n + c.share, 0)).toBeCloseTo(1, 9);
        // 各幣別分開
        expect(categoryCosts(doc(list, true), "JPY").map((c) => [c.category, c.amount, c.percent])).toEqual([["交通", 1000, "100%"]]);
        // 很少的比例
        expect(categoryCosts(doc([expense("a", "TWD", 99999, { category: "住宿" }), expense("b", "TWD", 1, { category: "租借" })]), "TWD").map((c) => c.percent)).toEqual(["100%", "<1%"]);
        expect(categoryCosts(doc([]), "TWD")).toEqual([]);
    });

    it("分類的顏色跟著分類，自訂的分類是灰色", () => {
        expect(EXPENSE_CATEGORIES.map(categoryColor)).toEqual(["food", "transit", "stay", "ticket", "shop", "other"].map((c) => `var(--cat-${c})`));
        expect(categoryColor("租借")).toBe("var(--cat-other)");
    });

    it("欠的算法：每一行加起來剛好是還要給的錢，沒有的項目不列出", () => {
        const d = doc([expense("x", "JPY", 1000), expense("y", "TWD", 100, { paidBy: { b: 100 } })]);
        const paid = { ...d, settlement: { ...d.settlement, paid: [{ id: "t", from: "b", to: "a", amount: 20, currency: "TWD" }] } } as TripDoc;
        const b = memberAccount(paid, "TWD", "b");
        expect(accountLines(b, "TWD")).toEqual([
            { label: "花費", amount: 150 },
            { label: "已付", amount: -120 },
        ]);
        expect(b.owes).toBe(30);
        // 收到還錢的人：已付減少
        const a = memberAccount(paid, "TWD", "a");
        expect(accountLines(a, "TWD")).toEqual([
            { label: "花費", amount: 150 },
            { label: "已付", amount: -180 },
        ]);
        expect(a.owes).toBe(-30);
        // 沒有付款時仍然列出「已付 0」，不會出現 -0
        expect(Object.is(accountLines(memberAccount(doc([expense("x", "JPY", 1000)]), "TWD", "b"), "TWD")[1].amount, 0)).toBe(true);
    });

    it("已付和報表相同，每一行加起來是欠或應收：付款的人、還錢的人和只收到還錢的人", () => {
        const expenses = [expense("x", "JPY", 1000), expense("y", "TWD", 100, { paidBy: { b: 100 } }), expense("z", "USD", 0.3, { paidBy: { b: 0.3 } })];
        const paid = [{ id: "t", from: "b", to: "a", amount: 500, currency: "TWD" }, { id: "u", from: "a", to: "b", amount: 0.1, currency: "USD" }];
        for (const byCurrency of [false, true]) {
            const base = doc(expenses, byCurrency);
            const d = { ...base, trip: { ...base.trip, rates: { JPY: 0.2137, USD: 31.77 } }, settlement: { ...base.settlement, paid } } as TripDoc;
            for (const g of settle(d).groups) {
                for (const c of memberCosts(g)) {
                    const account = memberAccount(d, g.currency, c.member);
                    const lines = accountLines(account, g.currency);
                    expect([lines[0].amount, 0 - lines[1].amount]).toEqual([c.share, paidOut(g.balances.find((b) => b.member === c.member)!, g.currency)]);
                    expect(lines.reduce((n, l) => n + l.amount, 0)).toBeCloseTo(account.owes, 9);
                    expect(Math.max(0, account.owes)).toBe(c.unpaid);
                }
            }
            // 各幣別分開：甲沒有付台幣，收到 500，所以已付是 -500，詳細寫成「已收到」並加回來
            if (byCurrency) {
                const a = memberAccount(d, "TWD", "a");
                expect(accountLines(a, "TWD")).toEqual([{ label: "花費", amount: 50 }, { label: "已收到", amount: 500 }]);
                expect(a.owes).toBe(550);
            }
        }
    });

    it("旅程用到的幣別不重複；沒有編號的還錢紀錄用順序代替", () => {
        expect(usedCurrencies(doc([expense("x", "KRW", 1), expense("y", "JPY", 1)]))).toEqual(["JPY", "TWD", "KRW"]);
        expect(recordKey({ from: "a", to: "b", amount: 1, currency: "TWD" }, 2)).toBe("#2");
    });
});
