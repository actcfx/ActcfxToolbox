// 兩個地點之間的交通鍵值與運具型別；實際路線時間由 Google Routes / NAVITIME API 計算，不再使用假估算補值。

export const travelKey = (from: string, to: string) => from + "→" + to;
export const modeTravelKey = (from: string, to: string, mode?: string) =>
    mode && mode !== "transit" ? `${travelKey(from, to)}|${mode}` : travelKey(from, to);

export type AutoTravelMode = "walk" | "transit" | "drive" | "bicycle";

/** 去掉鍵值最後的交通方式（A→B|walk 變成 A→B） */
export const baseTravelKey = (key: string, mode: string) => (key.endsWith(`|${mode}`) ? key.slice(0, -mode.length - 1) : key);

/** 每一段路上次用的交通方式。鍵值是「天:起點→終點」和「起點→終點」（不分哪一天） */
export type TravelModes = Record<string, AutoTravelMode>;

export const dayTravelKey = (di: number, key: string) => `${di}:${key}`;

/** 這一段路上次用的交通方式：先看同一天，再看其他天，都沒有時是大眾運輸 */
export const lastTravelMode = (modes: TravelModes, di: number, key: string): AutoTravelMode =>
    modes[dayTravelKey(di, key)] ?? modes[key] ?? "transit";
