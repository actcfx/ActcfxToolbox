import { describe, expect, it } from "vitest";
import { allocate, expenseShares, minimalTransfers, settle } from "../src/lib/split";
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
