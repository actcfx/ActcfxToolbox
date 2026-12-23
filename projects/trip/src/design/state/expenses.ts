// 成員、花費、還款紀錄和匯率。
import {
    addExpense,
    addMember,
    addTransfer,
    removeExpense,
    removeMember,
    removeTransfer,
    replaceExpense,
    updateSettlement,
    updateTrip,
} from "../../lib/ops";
import { memberName } from "../../lib/split";
import { apiBase } from "../../lib/store.svelte";
import type { Expense as SchemaExpense, Transfer as SchemaTransfer } from "../../lib/schema";
import { mergeFetchedRates } from "../splitForm";
import { session } from "./base.svelte";

export function addTripMember(name: string): string | undefined {
    const store = session.store;
    const clean = name.trim();
    if (!store?.data || store.readonly || !clean) return undefined;
    return store.run(addMember, clean);
}

export function removeTripMember(id: string): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    store.run(removeMember, id);
}

export function saveExpense(exp: Omit<SchemaExpense, "id"> & { id?: string }): string | undefined {
    const store = session.store;
    if (!store?.data || store.readonly) return undefined;
    if (exp.id && store.data.expenses.some((x) => x.id === exp.id)) {
        store.run(replaceExpense, exp as SchemaExpense);
        return exp.id;
    }
    const { id: _ignored, ...rest } = exp;
    return store.run(addExpense, rest);
}

export function deleteExpense(id: string): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    store.run(removeExpense, id);
}

export function setSettlementOptions(patch: { currency?: string; byCurrency?: boolean }): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    store.run(updateSettlement, patch);
}

export function recordTransfer(t: Omit<SchemaTransfer, "id">): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    const fromName = memberName(store.data.members, t.from);
    const toName = memberName(store.data.members, t.to);
    const summary = `標記已還：${fromName} → ${toName} ${t.amount} ${t.currency}`;
    store.run(addTransfer, t, summary);
}

export function deleteTransfer(id: string): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    store.run(removeTransfer, id);
}

export function updateTripRate(currency: string, rate: number | null): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    const code = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) return;
    const nextRates: Record<string, number> = { ...store.data.trip.rates };
    if (rate === null || !Number.isFinite(rate) || rate <= 0) {
        delete nextRates[code];
    } else {
        nextRates[code] = rate;
    }
    store.run(updateTrip, { rates: nextRates }, `更新 ${code} 匯率`);
}

export async function refreshExchangeRates(): Promise<{ ok: boolean; updated?: string; error?: string }> {
    const store = session.store;
    if (!store?.data || store.readonly) return { ok: false, error: "唯讀模式無法更新匯率" };
    const doc = store.data;
    const base = doc.settlement.currency || "TWD";
    try {
        const r = await fetch(`${apiBase}/rates?base=${encodeURIComponent(base)}`);
        if (!r.ok) return { ok: false, error: "無法取得最新匯率，請手動輸入或稍後再試" };
        const data = (await r.json()) as { rates?: Record<string, number>; updated?: string };
        if (!data?.rates || typeof data.rates !== "object") {
            return { ok: false, error: "匯率資料格式不正確，請稍後再試" };
        }
        const relevant = [
            doc.trip.currency,
            ...doc.expenses.map((e) => e.currency),
            ...doc.settlement.paid.map((t) => t.currency),
        ];
        const merged = mergeFetchedRates(doc.trip.rates, data.rates, base, relevant);
        const updated = data.updated ?? new Date().toISOString();
        store.run(updateTrip, { rates: merged, ratesUpdated: updated }, "更新匯率");
        return { ok: true, updated };
    } catch {
        return { ok: false, error: "無法取得最新匯率，請手動輸入或稍後再試" };
    }
}
