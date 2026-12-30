import { describe, expect, it } from "vitest";
import type { Expense, Transfer, TripDoc } from "../src/lib/schema";
import { paidOut, settle } from "../src/lib/split";
import { costFlow, flowLayout, type CostFlow } from "../src/design/costFlow";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `m${i + 1}`);
const doc = (people: string[], expenses: Expense[], paid: Transfer[] = [], byCurrency = false) =>
    ({
        trip: { currency: "JPY", rates: { JPY: 0.2137, USD: 31.77 } },
        members: people.map((id) => ({ id, name: id })),
        expenses,
        settlement: { currency: "TWD", byCurrency, paid },
    }) as unknown as TripDoc;
const even = (id: string, currency: string, amount: number, payer: string, members: string[]): Expense => ({ id, title: id, amount, currency, paidBy: { [payer]: amount }, split: { mode: "all", members } });
const flows = (d: TripDoc) => settle(d).groups.map((group) => ({ group, flow: costFlow(group) }));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const names = (flow: CostFlow) => ({ left: flow.payers.map((n) => n.member), right: flow.spenders.map((n) => n.member), lines: flow.bands.map((b) => [b.from, b.to, b.amount, b.kind]) });

/** 每一個數字都和結算的結果一致 */
function check(d: TripDoc, name: string) {
    for (const { group, flow } of flows(d)) {
        // 沒有付款的帳目或金額對不上時，淨額加起來不是 0，線會比直條少
        const matched = Math.abs(sum(group.balances.map((b) => b.net))) < 1e-6;
        const unit = group.currency === "USD" ? 0.01 : 1;
        // 深色的線就是還沒還的欠款
        expect(flow.bands.filter((b) => b.kind !== "own").map((b) => `${b.to}>${b.from}:${b.amount}`).sort(), name).toEqual(group.transfers.map((t) => `${t.from}>${t.to}:${t.amount}`).sort());
        for (const b of group.balances) {
            const paid = paidOut(b, group.currency);
            const left = flow.payers.find((n) => n.member === b.member), right = flow.spenders.find((n) => n.member === b.member);
            if (paid > 0) expect(left?.amount, name).toBe(paid);
            if (b.spent > 0) expect(right?.amount, name).toBe(b.spent);
            if (paid < 0) {
                expect(left?.amount ?? 0, name).toBe(0);
                expect(right?.received, name).toBe(-paid);
            }
            for (const [node, end] of [[left, "from"], [right, "to"]] as const) {
                if (!node) continue;
                const lines = sum(flow.bands.filter((x) => x[end] === b.member).map((x) => x.amount));
                expect(node.value, name).toBeGreaterThanOrEqual(lines - 1e-6);
                // 換算的四捨五入最多差每筆一個最小單位
                if (matched) expect(node.value - lines, name).toBeLessThanOrEqual(unit * d.expenses.length + 1e-6);
            }
        }
    }
}

describe("每個人的花費的流向", () => {
    it("淺色是付自己的，深色是幫別人付、還沒拿回來的；兩邊加起來都是總花費", () => {
        const people = ["a", "b", "c"];
        const d = doc(people, [even("x", "TWD", 900, "a", people), even("y", "TWD", 300, "b", people)], [{ id: "t", from: "c", to: "a", amount: 100, currency: "TWD" }]);
        const [{ flow, group }] = flows(d);
        expect(names(flow)).toEqual({
            left: ["a", "b", "c"],
            right: ["a", "b", "c"],
            lines: [["a", "a", 400, "own"], ["a", "b", 100, "lent"], ["a", "c", 300, "lent"], ["b", "b", 300, "own"], ["c", "c", 100, "own"]],
        });
        expect(flow.payers.map((n) => n.amount)).toEqual([800, 300, 100]);
        expect(sum(flow.payers.map((n) => n.value))).toBe(1200);
        expect(sum(flow.spenders.map((n) => n.value))).toBe(1200);
        expect(settle(d).total).toBe(1200);
        check(d, "basic");
        expect(group.transfers).toHaveLength(2);
    });

    it("還清以後只剩付自己的線", () => {
        const people = ["a", "b"];
        const [{ flow }] = flows(doc(people, [even("x", "TWD", 900, "a", people)], [{ id: "t", from: "b", to: "a", amount: 450, currency: "TWD" }]));
        expect(names(flow).lines).toEqual([["a", "a", 450, "own"], ["b", "b", 450, "own"]]);
    });

    it("收到的錢比付出的多的人不在左邊，收到的錢加在右邊", () => {
        const people = ["a", "b", "c"];
        // a 沒有付過台幣，b 還了 500 給 a
        const d = doc(people, [even("x", "TWD", 1200, "b", people)], [{ id: "t", from: "b", to: "a", amount: 500, currency: "TWD" }], true);
        const [{ flow }] = flows(d);
        expect(names(flow)).toEqual({ left: ["b"], right: ["a", "b", "c"], lines: [["b", "a", 900, "kept"], ["b", "b", 400, "own"], ["b", "c", 400, "lent"]] });
        expect(flow.spenders[0]).toEqual({ member: "a", amount: 400, received: 500, value: 900 });
        expect(flow.payers[0].amount).toBe(1700);
        expect(sum(flow.spenders.map((n) => n.value))).toBe(1700);
        check(d, "kept");
    });

    it("一個人、沒有花費的人、完全沒有花費", () => {
        expect(names(flows(doc(["a"], [even("x", "TWD", 100, "a", ["a"])]))[0].flow)).toEqual({ left: ["a"], right: ["a"], lines: [["a", "a", 100, "own"]] });
        // b 只付款，c 都沒有
        const [{ flow }] = flows(doc(["a", "b", "c"], [even("x", "TWD", 100, "b", ["a"])]));
        expect(names(flow)).toEqual({ left: ["b"], right: ["a"], lines: [["b", "a", 100, "lent"]] });
        expect(names(flows(doc(["a", "b"], []))[0].flow)).toEqual({ left: [], right: [], lines: [] });
    });

    it("沒有填付款人的帳目：右邊有花費，沒有線", () => {
        const [{ flow }] = flows(doc(["a", "b"], [{ ...even("x", "TWD", 100, "a", ["a", "b"]), paidBy: undefined }]));
        expect(names(flow)).toEqual({ left: [], right: ["a", "b"], lines: [] });
        expect(flowLayout(flow, { bars: 200, label: 48, line: 20, gap: 12 }).right.map((n) => n.h)).toEqual([100, 100]);
    });

    it("每一種分攤方式、匯率、還錢和十個人，金額都和結算一致", () => {
        let seed = 7;
        const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
        const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
        for (let n = 0; n < 200; n++) {
            const people = ids(1 + (n % 10));
            const currencies = ["TWD", "JPY", "USD"];
            const expenses = Array.from({ length: 1 + (n % 7) }, (_, i): Expense => {
                const currency = pick(currencies), amount = currency === "USD" ? Math.round(rand() * 9999) / 100 : Math.round(rand() * 9999);
                const some = people.filter(() => rand() < 0.6);
                const members = some.length ? some : people;
                const id = `e${i}`, base = { id, title: id, currency };
                const each = Object.fromEntries(members.map((m) => [m, Math.round(rand() * 500)]));
                switch (i % 4) {
                    case 0: return { ...base, amount, paidBy: { [pick(people)]: amount }, split: { mode: "all", members: people } };
                    case 1: return { ...base, amount, paidBy: { [pick(people)]: amount }, split: { mode: "some", members } };
                    case 2: return { ...base, split: { mode: "aa", amounts: each } };
                    default: return { ...base, amount: sum(Object.values(each)) + 10, paidBy: { [pick(people)]: sum(Object.values(each)) + 10 }, split: { mode: "exact", amounts: each, rest: pick(["equal", "proportional"] as const) } };
                }
            });
            const paid = people.length < 2 ? [] : Array.from({ length: n % 4 }, (_, i): Transfer => {
                const from = pick(people);
                return { id: `t${i}`, from, to: pick(people.filter((m) => m !== from)), amount: Math.round(rand() * 3000), currency: pick(currencies) };
            });
            for (const byCurrency of [false, true]) check(doc(people, expenses, paid, byCurrency), `${n} ${byCurrency}`);
        }
    });
});

describe("流向圖的位置", () => {
    const size = { bars: 200, label: 48, line: 20, gap: 12 };
    const layouts = [2, 3, 8, 12].map((n) => {
        const people = ids(n);
        const d = doc(people, [even("x", "TWD", 99999, "m1", people), even("y", "TWD", 1, "m2", ["m2"])], [{ id: "t", from: "m2", to: "m1", amount: 7, currency: "TWD" }]);
        return flowLayout(costFlow(settle(d).groups[0]), size);
    });

    it("每個人至少有標籤的高度，彼此不重疊，都在圖的裡面", () => {
        for (const map of layouts) {
            for (const side of [map.left, map.right]) {
                side.forEach((s, i) => {
                    expect(s.height).toBeGreaterThanOrEqual(size.label);
                    expect(s.y).toBeGreaterThanOrEqual(s.top - 1e-6);
                    expect(s.y + s.h).toBeLessThanOrEqual(s.top + s.height + 1e-6);
                    if (i) expect(s.top - (side[i - 1].top + side[i - 1].height)).toBeCloseTo(size.gap, 6);
                });
                expect(side[0].top).toBeGreaterThanOrEqual(-1e-6);
                expect(side.at(-1)!.top + side.at(-1)!.height).toBeLessThanOrEqual(map.height + 1e-6);
            }
        }
    });

    it("線的兩端都在直條的範圍裡，同一條直條上的線不重疊，很小的金額仍然有 1px", () => {
        for (const map of layouts) {
            for (const [side, end, y] of [[map.left, "from", "y1"], [map.right, "to", "y2"]] as const) {
                for (const s of side) {
                    let at = s.y;
                    for (const l of map.lines.filter((x) => x[end] === s.member)) {
                        expect(l[y]).toBeCloseTo(at, 6);
                        expect(l.h).toBeGreaterThanOrEqual(1);
                        at += l.h;
                    }
                    expect(at).toBeLessThanOrEqual(s.y + s.h + 1e-6);
                }
            }
        }
    });
});
