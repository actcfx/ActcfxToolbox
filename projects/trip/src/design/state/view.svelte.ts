// 給畫面讀取的資料：由目前的行程文件推算出來，只能讀取。
import type { TripDoc } from "../../lib/schema";
import type { Day, Detail } from "../types";
import type { Row } from "../timeline";
import { docToDesignView } from "../docAdapter";
import { session } from "./base.svelte";
import { travelCache, travelModes, travelPending } from "./travelSync.svelte";

const designView = $derived.by(() => {
    const data = session.store?.data;
    if (!data) return null;
    return docToDesignView(data, { travelCache, travelPending, travelModes });
});

export const tripInfo = () => designView?.trip ?? { title: "東京五日遊", range: "" };
export const tripMembers = () => designView?.members ?? [];
export const placeDetails = (): Record<string, Detail> => designView?.placeDetails ?? {};
export const shownDays = (): Day[] => designView?.days ?? [];
export const shownPlaces = (): Row[] => designView?.pool ?? [];
export const rawTripDoc = (): TripDoc | undefined => session.store?.data;
export const rawMembers = () => session.store?.data?.members ?? [];
/** 成員 id → 解開的收款方式 */
export const memberPayments = () => session.store?.payments ?? {};
export const tripExpenses = () => session.store?.data?.expenses ?? [];
export const tripSettlement = () => session.store?.data?.settlement ?? { currency: "TWD", byCurrency: false, paid: [] };
export const tripMeta = () => session.store?.data?.trip;
