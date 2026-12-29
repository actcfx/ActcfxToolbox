import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { allocate, expenseShares, minimalTransfers, settle } from "../src/lib/split";
import { readDoc, updateSettlement } from "../src/lib/ops";
import { createUndoManager } from "../src/lib/undo";
import { importPlain, logArray } from "../src/lib/ydoc";
import { sampleTrip } from "../src/lib/sample";
import type { Expense, TripDoc } from "../src/lib/schema";

const base = (expenses: Expense[], extra: Partial<TripDoc> = {}): TripDoc => ({ ...sampleTrip(), expenses, ...extra });
const net = (r: ReturnType<typeof settle>, m: string, g = 0) => r.groups[g].balances.find((b) => b.member === m)!.net;

describe("allocate", () => {
    it("keeps the sum when splitting with a remainder", () => {
        expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
        expect(allocate(10, [5, 3, 2])).toEqual([5, 3, 2]);
    });
});

describe("expenseShares", () => {
    it("all: equal split among the saved members", () => {
        const s = expenseShares({ id: "x", title: "t", amount: 1000, currency: "JPY", paidBy: { m1: 1000 }, split: { mode: "all", members: ["m1", "m2", "m3"] } });
        expect(s.owed).toEqual({ m1: 334, m2: 333, m3: 333 });
        expect(Object.values(s.owed).reduce((a, b) => a + b)).toBe(1000);
    });

    it("some: only selected members", () => {
        const s = expenseShares({ id: "x", title: "t", amount: 3001, currency: "JPY", paidBy: { m2: 3001 }, split: { mode: "some", members: ["m1", "m2"] } });
        expect(s.owed).toEqual({ m1: 1501, m2: 1500 });
    });

    it("aa: everyone pays their own, nobody owes anybody", () => {
        const s = expenseShares({ id: "x", title: "t", currency: "JPY", split: { mode: "aa", amounts: { m1: 3100, m2: 2100 } } });
        expect(s.owed).toEqual(s.paid);
        expect(s.total).toBe(5200);
        expect(s.warnings).toEqual([]);
    });

    it("exact: rest split proportionally or equally", () => {
        const e: Expense = { id: "x", title: "t", amount: 15400, currency: "JPY", paidBy: { m1: 15400 }, split: { mode: "exact", amounts: { m1: 5000, m2: 6000, m3: 3000 }, rest: "proportional" } };
        expect(expenseShares(e).owed).toEqual({ m1: 5500, m2: 6600, m3: 3300 });
        const eq: Expense = { ...e, split: { ...e.split, rest: "equal" } as Expense["split"] };
        expect(expenseShares(eq).owed).toEqual({ m1: 5467, m2: 6467, m3: 3466 });
    });

    it("multiple payers and cents", () => {
        const s = expenseShares({ id: "x", title: "t", amount: 10, currency: "USD", paidBy: { m1: 6.5, m2: 3.5 }, split: { mode: "all", members: ["m1", "m2", "m3"] } });
        expect(s.paid).toEqual({ m1: 650, m2: 350 });
        expect(s.owed).toEqual({ m1: 334, m2: 333, m3: 333 });
    });

    it("warns when payments do not match the total", () => {
        const s = expenseShares({ id: "x", title: "t", amount: 100, currency: "JPY", paidBy: { m1: 90 }, split: { mode: "all", members: ["m1"] } });
        expect(s.warnings.length).toBe(1);
    });
});

describe("settle", () => {
    it("aa does not create debts but counts as spending", () => {
        const r = settle(base([{ id: "x", title: "t", currency: "JPY", split: { mode: "aa", amounts: { m1: 1000, m2: 2000 } } }]));
        expect(r.groups[0].transfers).toEqual([]);
        expect(r.groups[0].balances.find((b) => b.member === "m2")!.spent).toBe(420);
    });

    it("converts with trip rates and keeps nets at zero", () => {
        const r = settle(base([{ id: "x", title: "t", amount: 1000, currency: "JPY", paidBy: { m1: 1000 }, split: { mode: "all", members: ["m1", "m2", "m3"] } }]));
        const sum = r.groups[0].balances.reduce((a, b) => a + b.net, 0);
        expect(Math.abs(sum)).toBeLessThan(1e-9);
        expect(net(r, "m1")).toBe(140);
        expect(r.groups[0].transfers).toHaveLength(2);
    });

    it("settledAmount wins over the rate", () => {
        const r = settle(base([{ id: "x", title: "t", amount: 1500, currency: "JPY", paidBy: { m3: 1500 }, split: { mode: "all", members: ["m1", "m2", "m3"] }, settledAmount: 330, rate: 0.1 }]));
        expect(net(r, "m3")).toBe(220);
    });

    it("per-expense rate wins over trip rates", () => {
        const r = settle(base([{ id: "x", title: "t", amount: 100, currency: "USD", paidBy: { m1: 100 }, split: { mode: "some", members: ["m1", "m2"] }, rate: 32 }]));
        expect(net(r, "m1")).toBe(1600);
    });

    it("warns and skips expenses without a rate", () => {
        const r = settle(base([{ id: "x", title: "t", amount: 100, currency: "KRW", paidBy: { m1: 100 }, split: { mode: "all", members: ["m1", "m2"] } }]));
        expect(r.warnings.some((w) => w.message.includes("匯率"))).toBe(true);
    });

    it("settles by currency without conversion", () => {
        const doc = base([
            { id: "a", title: "a", amount: 1000, currency: "JPY", paidBy: { m1: 1000 }, split: { mode: "some", members: ["m1", "m2"] } },
            { id: "b", title: "b", amount: 10, currency: "USD", paidBy: { m2: 10 }, split: { mode: "some", members: ["m1", "m2"] } },
        ]);
        doc.settlement.byCurrency = true;
        const r = settle(doc);
        expect(r.groups.map((g) => g.currency).sort()).toEqual(["JPY", "USD"]);
        const jpy = r.groups.find((g) => g.currency === "JPY")!;
        expect(jpy.transfers).toEqual([{ from: "m2", to: "m1", amount: 500 }]);
    });

    it("recorded repayments bring the net to zero", () => {
        const doc = base([{ id: "a", title: "a", amount: 1000, currency: "TWD", paidBy: { m1: 1000 }, split: { mode: "some", members: ["m1", "m2"] } }]);
        doc.settlement.paid = [{ from: "m2", to: "m1", amount: 500, currency: "TWD" }];
        const r = settle(doc);
        expect(r.groups[0].balances.every((b) => b.net === 0)).toBe(true);
        expect(r.groups[0].transfers).toEqual([]);
    });

    it("handles the sample trip", () => {
        const r = settle(sampleTrip());
        expect(r.warnings).toEqual([]);
        const sum = r.groups[0].balances.reduce((a, b) => a + b.net, 0);
        expect(Math.abs(sum)).toBeLessThan(1e-9);
    });
});

describe("minimalTransfers", () => {
    it("needs at most n-1 transfers", () => {
        const t = minimalTransfers([
            { member: "a", net: 100, spent: 0, paid: 0 },
            { member: "b", net: -30, spent: 0, paid: 0 },
            { member: "c", net: -70, spent: 0, paid: 0 },
        ], "TWD");
        expect(t).toEqual([{ from: "c", to: "a", amount: 70 }, { from: "b", to: "a", amount: 30 }]);
    });
});

describe("updateSettlement", () => {
    const makeDoc = (doc: TripDoc = sampleTrip()) => {
        const y = new Y.Doc();
        importPlain(y, doc);
        return y;
    };

    const richDoc = (): TripDoc => {
        const doc = sampleTrip();
        doc.trip.rates = { JPY: 0.21, USD: 32.1 };
        doc.expenses = [
            { id: "e_jpy", title: "晚餐", amount: 12000, currency: "JPY", paidBy: { m1: 12000 }, split: { mode: "all", members: ["m1", "m2", "m3"] } },
            { id: "e_jpy_card", title: "門票", amount: 7500, currency: "JPY", paidBy: { m3: 7500 }, split: { mode: "all", members: ["m1", "m2", "m3"] }, settledAmount: 1620, rate: 0.22 },
            { id: "e_usd", title: "漫遊", amount: 30, currency: "USD", paidBy: { m1: 30 }, split: { mode: "all", members: ["m1", "m2", "m3"] }, rate: 32.5, settledAmount: 975 },
            { id: "e_twd", title: "接送", amount: 1200, currency: "TWD", paidBy: { m2: 1200 }, split: { mode: "all", members: ["m1", "m2", "m3"] } },
        ];
        doc.settlement = {
            currency: "TWD",
            byCurrency: false,
            paid: [
                { id: "t1", from: "m2", to: "m1", amount: 500, currency: "TWD" },
                { id: "t2", from: "m3", to: "m2", amount: 1000, currency: "JPY" },
            ],
        };
        return doc;
    };

    it("有匯率時更換為整數或小數結算幣別，匯率與結餘一致並刪除新幣別鍵", () => {
        const cases: { target: string; r: number; tol: number }[] = [
            { target: "JPY", r: 0.21, tol: 3 },
            { target: "USD", r: 32.1, tol: 0.05 },
        ];
        for (const { target, r, tol } of cases) {
            const doc = richDoc();
            // 移除目標幣別上原本就與匯率不同的覆寫值；刪除覆寫欄位的行為由後續測試驗證
            doc.expenses = doc.expenses.map((e) =>
                e.currency === target ? { ...e, rate: undefined, settledAmount: undefined } : e,
            );
            const y = makeDoc(doc);
            const before = settle(readDoc(y));
            const res = updateSettlement(y, "tester", { currency: target });
            expect(res).toEqual({ ok: true });

            const afterDoc = readDoc(y);
            expect(afterDoc.settlement.currency).toBe(target);
            expect(target in afterDoc.trip.rates).toBe(false);
            expect(afterDoc.trip.rates.TWD).toBeCloseTo(1 / r, 10);
            const other = target === "JPY" ? "USD" : "JPY";
            const otherRate = target === "JPY" ? 32.1 : 0.21;
            expect(afterDoc.trip.rates[other]).toBeCloseTo(otherRate / r, 10);

            const after = settle(afterDoc);
            for (const m of afterDoc.members) {
                expect(Math.abs(net(after, m.id) - net(before, m.id) / r)).toBeLessThanOrEqual(tol);
            }
        }
    });

    it("來回切換結算幣別（TWD → JPY → TWD 與 TWD → USD → TWD）後匯率與結餘回到原本數值", () => {
        for (const target of ["JPY", "USD"]) {
            const doc = richDoc();
            // 移除會因切換到目標幣別而被刪除的差異覆寫值，驗證純匯率換算可完整來回
            doc.expenses = doc.expenses.map((e) =>
                e.currency === target ? { ...e, rate: undefined, settledAmount: undefined } : e,
            );
            const y = makeDoc(doc);
            const beforeDoc = readDoc(y);
            const before = settle(beforeDoc);

            expect(updateSettlement(y, "tester", { currency: target })).toEqual({ ok: true });
            expect(updateSettlement(y, "tester", { currency: "TWD" })).toEqual({ ok: true });

            const afterDoc = readDoc(y);
            expect(afterDoc.settlement.currency).toBe("TWD");
            expect("TWD" in afterDoc.trip.rates).toBe(false);
            expect(afterDoc.trip.rates.JPY).toBeCloseTo(beforeDoc.trip.rates.JPY, 10);
            expect(afterDoc.trip.rates.USD).toBeCloseTo(beforeDoc.trip.rates.USD, 10);

            const after = settle(afterDoc);
            for (const m of afterDoc.members) {
                expect(Math.abs(net(after, m.id) - net(before, m.id))).toBeLessThanOrEqual(2);
            }
        }
    });

    it("帳目自訂 rate 與 settledAmount 依新幣別換算四捨五入，同幣別帳目刪除覆寫欄位", () => {
        const yJpy = makeDoc(richDoc());
        expect(updateSettlement(yJpy, "tester", { currency: "JPY" })).toEqual({ ok: true });
        const jpyExp = readDoc(yJpy).expenses;
        expect(jpyExp.find((e) => e.id === "e_jpy_card")?.rate).toBeUndefined();
        expect(jpyExp.find((e) => e.id === "e_jpy_card")?.settledAmount).toBeUndefined();
        expect(jpyExp.find((e) => e.id === "e_usd")?.rate).toBeCloseTo(32.5 / 0.21, 10);
        expect(jpyExp.find((e) => e.id === "e_usd")?.settledAmount).toBe(4643);

        const yUsd = makeDoc(richDoc());
        expect(updateSettlement(yUsd, "tester", { currency: "USD" })).toEqual({ ok: true });
        const usdExp = readDoc(yUsd).expenses;
        expect(usdExp.find((e) => e.id === "e_usd")?.rate).toBeUndefined();
        expect(usdExp.find((e) => e.id === "e_usd")?.settledAmount).toBeUndefined();
        expect(usdExp.find((e) => e.id === "e_jpy_card")?.rate).toBeCloseTo(0.22 / 32.1, 10);
        expect(usdExp.find((e) => e.id === "e_jpy_card")?.settledAmount).toBe(50.47);

        // 確認負零會正規化為 0
        const tinyDoc = richDoc();
        tinyDoc.expenses = [{ id: "e_neg", title: "折讓", amount: 1, currency: "TWD", paidBy: { m1: 1 }, split: { mode: "all", members: ["m1"] }, settledAmount: -0.0001 }];
        const yNeg = makeDoc(tinyDoc);
        expect(updateSettlement(yNeg, "tester", { currency: "JPY" })).toEqual({ ok: true });
        expect(Object.is(readDoc(yNeg).expenses[0].settledAmount, 0)).toBe(true);
    });

    it("只改 byCurrency 或傳入相同幣別時，匯率與所有帳目完全不變", () => {
        const y = makeDoc(richDoc());
        const before = readDoc(y);
        expect(updateSettlement(y, "tester", { byCurrency: true })).toEqual({ ok: true });
        let cur = readDoc(y);
        expect(cur.settlement.byCurrency).toBe(true);
        expect(cur.trip.rates).toEqual(before.trip.rates);
        expect(cur.expenses).toEqual(before.expenses);

        expect(updateSettlement(y, "tester", { currency: "TWD", byCurrency: false })).toEqual({ ok: true });
        cur = readDoc(y);
        expect(cur.settlement.byCurrency).toBe(false);
        expect(cur.trip.rates).toEqual(before.trip.rates);
        expect(cur.expenses).toEqual(before.expenses);
    });

    it("缺少新幣別匯率時依方案 A 處理：有匯率或帳目覆寫就拒絕，兩者皆空才允許", () => {
        // (a) trip.rates 已有匯率但缺 EUR
        const yWithRates = makeDoc(richDoc());
        const undoA = createUndoManager(yWithRates);
        const snapA = JSON.stringify(readDoc(yWithRates));
        expect(updateSettlement(yWithRates, "tester", { currency: "EUR" })).toEqual({ ok: false, reason: "missing_rate" });
        expect(JSON.stringify(readDoc(yWithRates))).toBe(snapA);
        expect(undoA.canUndo()).toBe(false);
        expect(logArray(yWithRates).length).toBe(0);

        // (b) trip.rates 為空，但有帳目填 settledAmount 或 rate
        for (const override of [{ settledAmount: 500 }, { rate: 30 }]) {
            const doc = richDoc();
            doc.trip.rates = {};
            doc.expenses = [{ id: "e1", title: "刷卡", amount: 10, currency: "USD", paidBy: { m1: 10 }, split: { mode: "all", members: ["m1"] }, ...override }];
            const y = makeDoc(doc);
            const undo = createUndoManager(y);
            const snap = JSON.stringify(readDoc(y));
            expect(updateSettlement(y, "tester", { currency: "EUR" })).toEqual({ ok: false, reason: "missing_rate" });
            expect(JSON.stringify(readDoc(y))).toBe(snap);
            expect(undo.canUndo()).toBe(false);
            expect(logArray(y).length).toBe(0);
        }

        // (c) trip.rates 為空且沒有帳目自訂欄位時允許直接切換
        const emptyDoc = richDoc();
        emptyDoc.trip.rates = {};
        emptyDoc.expenses = [{ id: "e1", title: "午餐", amount: 300, currency: "TWD", paidBy: { m1: 300 }, split: { mode: "all", members: ["m1"] } }];
        const yEmpty = makeDoc(emptyDoc);
        expect(updateSettlement(yEmpty, "tester", { currency: "EUR" })).toEqual({ ok: true });
        expect(readDoc(yEmpty).settlement.currency).toBe("EUR");
    });

    it("更換結算幣別後執行一次 undo，完整恢復 settlement、trip.rates 與所有帳目", () => {
        const y = makeDoc(richDoc());
        const undo = createUndoManager(y);
        const before = readDoc(y);

        expect(updateSettlement(y, "tester", { currency: "JPY" })).toEqual({ ok: true });
        expect(readDoc(y).settlement.currency).toBe("JPY");
        expect(undo.canUndo()).toBe(true);

        undo.undo();
        expect(readDoc(y)).toEqual(before);
    });
});
