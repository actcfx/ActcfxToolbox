// 成員、花費、還錢紀錄和匯率。
import {
    addExpense,
    addMember,
    addTransfer,
    removeExpense,
    removeMember,
    removeTransfer,
    replaceExpense,
    setTransferMethod,
    updateMember,
    updateSettlement,
    updateTrip,
    type UpdateSettlementResult,
} from "../../lib/ops";
import { formatMoney, memberName, PAY_METHOD_LABEL } from "../../lib/split";
import { apiBase } from "../../lib/store.svelte";
import { PAYMENT_MAX, type Expense as SchemaExpense, type PayMethod, type Transfer as SchemaTransfer } from "../../lib/schema";
import { mergeFetchedRates } from "../splitForm";
import { session } from "./base.svelte";

export function addTripMember(name: string): string | undefined {
    const store = session.store;
    const clean = name.trim();
    if (!store?.data || store.readonly || !clean) return undefined;
    return store.run(addMember, clean);
}

export function renameTripMember(id: string, name: string): void {
    const store = session.store;
    const clean = name.trim();
    if (!store?.data || store.readonly || !clean) return;
    const now = store.data.members.find((m) => m.id === id);
    if (now && now.name !== clean) store.run(updateMember, id, { name: clean });
}

/** 收款方式：空白是刪除。回傳 false 是這個網頁不能加密，沒有儲存 */
export async function setMemberPayment(id: string, text: string): Promise<boolean> {
    const clean = text.trim();
    if (clean.length > PAYMENT_MAX) return true;
    return (await session.store?.setPayment(id, clean)) ?? true;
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

export function setSettlementOptions(patch: { currency?: string; byCurrency?: boolean }): UpdateSettlementResult | undefined {
    const store = session.store;
    if (!store?.data || store.readonly) return undefined;
    return store.run(updateSettlement, patch);
}

export function recordTransfer(t: Omit<SchemaTransfer, "id">): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    const fromName = memberName(store.data.members, t.from);
    const toName = memberName(store.data.members, t.to);
    const summary = `還錢：${fromName} → ${toName} ${formatMoney(t.amount, t.currency)}`;
    store.run(addTransfer, t, summary);
}

export function deleteTransfer(id: string): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    store.run(removeTransfer, id);
}

/** key 是還錢紀錄的編號（recordKey） */
export function changeTransferMethod(key: string, method: PayMethod | null): void {
    const store = session.store;
    if (!store?.data || store.readonly) return;
    store.run(setTransferMethod, key, method, method ? `還錢方式改成${PAY_METHOD_LABEL[method]}` : "清除還錢方式");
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

/** extra：還沒有用到，但是需要匯率的幣別（等待更換的結算幣別） */
export async function refreshExchangeRates(extra: string[] = []): Promise<{ ok: boolean; updated?: string; error?: string }> {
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
            ...extra,
        ];
        const merged = mergeFetchedRates(doc.trip.rates, data.rates, base, relevant);
        const updated = data.updated ?? new Date().toISOString();
        store.run(updateTrip, { rates: merged, ratesUpdated: updated }, "更新匯率");
        return { ok: true, updated };
    } catch {
        return { ok: false, error: "無法取得最新匯率，請手動輸入或稍後再試" };
    }
}
