// 兩個地點之間的交通鍵值與運具型別；實際路線時間由 Google Routes / NAVITIME API 計算，不再使用假估算補值。

export const travelKey = (from: string, to: string) => from + "→" + to;
export const modeTravelKey = (from: string, to: string, mode?: string) =>
    mode && mode !== "transit" ? `${travelKey(from, to)}|${mode}` : travelKey(from, to);

export type AutoTravelMode = "walk" | "transit" | "drive" | "bicycle";
