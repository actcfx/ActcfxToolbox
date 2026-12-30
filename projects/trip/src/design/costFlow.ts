// 每個人的花費的流向圖：左邊是付款的人，右邊是花費的人，中間的線是錢從誰的手上到誰的花費。
// costFlow 只算金額，flowLayout 只算位置，畫面在 CostFlow.svelte。
import { fromMinor, paidOut, toMinor, type SettlementResult } from "../lib/split";

export interface FlowNode {
    member: string;
    /** 標籤的金額：左邊是付款（包含還錢），右邊是自己的花費 */
    amount: number;
    /** 收到的錢比付出的多時，多出來的部分。這個人不在左邊，這些錢也還沒還，所以加在右邊 */
    received: number;
    /** 直條代表的金額 */
    value: number;
}

export interface FlowBand {
    key: string;
    /** 付款的人（左邊）和花費的人（右邊） */
    from: string;
    to: string;
    amount: number;
    /** own 是付自己的，lent 是幫別人付、還沒拿回來的，kept 是對方收到的錢比付出的多、還沒還的 */
    kind: "own" | "lent" | "kept";
}

export interface CostFlow {
    payers: FlowNode[];
    spenders: FlowNode[];
    bands: FlowBand[];
}

/**
 * 一個幣別的流向。付給別人的線就是現在的欠款（settle 的 transfers），所以還清後就沒有。
 * 金額都來自結算的結果：左邊每個人的線加起來是他付的錢，右邊每個人的線加起來是他的花費。
 * 付款和總額對不上的帳目沒有欠款，直條會比線長。
 */
export function costFlow(group: SettlementResult): CostFlow {
    const c = group.currency;
    const add = (list: number[]) => fromMinor(list.reduce((a, b) => a + toMinor(b, c), 0), c);
    const people = group.balances.map((b) => ({ member: b.member, spent: b.spent, paid: paidOut(b, c) }));
    const rank = new Map(people.map((p, i) => [p.member, i]));
    const received = new Map(people.filter((p) => p.paid < 0).map((p) => [p.member, -p.paid]));

    const bands: FlowBand[] = [
        ...people.map((p) => ({ key: p.member, from: p.member, to: p.member, amount: Math.min(p.paid, p.spent), kind: "own" as const })),
        ...group.transfers.map((t) => ({ key: `${t.to}:${t.from}`, from: t.to, to: t.from, amount: t.amount, kind: received.has(t.from) ? ("kept" as const) : ("lent" as const) })),
    ]
        .filter((b) => b.amount > 0)
        // 依成員的順序排，線才不會多交叉
        .sort((a, b) => rank.get(a.from)! - rank.get(b.from)! || rank.get(a.to)! - rank.get(b.to)!);

    // 換算的四捨五入可能差一個最小單位，直條不能比線短
    const total = (end: "from" | "to", member: string) => add(bands.filter((b) => b[end] === member).map((b) => b.amount));
    return {
        payers: people.map((p) => ({ member: p.member, amount: Math.max(0, p.paid), received: 0, value: Math.max(0, p.paid, total("from", p.member)) })).filter((n) => n.value > 0),
        spenders: people
            .map((p) => {
                const more = received.get(p.member) ?? 0;
                return { member: p.member, amount: p.spent, received: more, value: Math.max(add([p.spent, more]), total("to", p.member)) };
            })
            .filter((n) => n.value > 0),
        bands,
    };
}

export interface FlowSize {
    /** 金額比較多的一邊，全部直條加起來的高度 */
    bars: number;
    /** 一個標籤（名稱和金額）的高度，和多一行「已收到」時加的高度 */
    label: number;
    line: number;
    /** 人和人之間的距離 */
    gap: number;
}

export interface FlowSpot extends FlowNode {
    /** 標籤的範圍 */
    top: number;
    height: number;
    /** 直條的範圍，在標籤的範圍裡上下置中 */
    y: number;
    h: number;
    /** 直條裡「已收到」的高度，在最下面 */
    more: number;
}

export interface FlowLine extends FlowBand {
    y1: number;
    y2: number;
    h: number;
}

/** 位置（px）。每個人至少有一個標籤的高度，所以金額很小或人很多時，標籤也不會重疊；人很多時整張圖會變高 */
export function flowLayout(flow: CostFlow, size: FlowSize): { height: number; left: FlowSpot[]; right: FlowSpot[]; lines: FlowLine[] } {
    const sum = (nodes: FlowNode[]) => nodes.reduce((a, n) => a + n.value, 0);
    const scale = size.bars / Math.max(sum(flow.payers), sum(flow.spenders), Number.MIN_VALUE);
    // 金額很小的線仍然有 1px，才看得到
    const thick = (amount: number) => Math.max(1, amount * scale);
    const place = (nodes: FlowNode[], end: "from" | "to") => {
        let top = 0;
        const spots = nodes.map((n) => {
            const bands = flow.bands.filter((b) => b[end] === n.member).reduce((a, b) => a + thick(b.amount), 0);
            const h = Math.max(thick(n.value), bands);
            const height = Math.max(h, size.label + (n.received ? size.line : 0));
            const spot = { ...n, top, height, y: top + (height - h) / 2, h, more: n.received * scale };
            top += height + size.gap;
            return spot;
        });
        return { spots, height: Math.max(0, top - size.gap) };
    };
    const left = place(flow.payers, "from"), right = place(flow.spenders, "to");
    const height = Math.max(left.height, right.height);
    // 比較矮的一邊上下置中
    const center = (side: typeof left) => side.spots.map((s) => ({ ...s, top: s.top + (height - side.height) / 2, y: s.y + (height - side.height) / 2 }));
    const l = center(left), r = center(right);
    const at = new Map([...l.map((s) => [`from:${s.member}`, s.y] as const), ...r.map((s) => [`to:${s.member}`, s.y] as const)]);
    const take = (key: string, h: number) => {
        const y = at.get(key) ?? 0;
        at.set(key, y + h);
        return y;
    };
    return { height, left: l, right: r, lines: flow.bands.map((b) => ({ ...b, h: thick(b.amount), y1: take(`from:${b.from}`, thick(b.amount)), y2: take(`to:${b.to}`, thick(b.amount)) })) };
}
