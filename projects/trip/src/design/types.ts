// 畫面使用的資料格式。資料由 docAdapter.ts 從 Yjs 文件轉換而來。
// 時間長度都存成分鐘數，顯示時才轉成文字，不從文字反推數字。

import type { IconName } from "@toolbox/shared/icons";
import type { Transit } from "../lib/schema";
import type { tipTag } from "./tags";

export type Leg = [IconName, string];

export type TravelMode = "大眾運輸" | "步行" | "開車" | "飛機";

// 一段交通：minutes 是 0 表示查不到時間（顯示「？」）；畫面上的文字用 timeline.ts 的 travelText 產生
export interface TravelInfo {
    mode: TravelMode;
    minutes: number;
    depart?: string;
}

export type TransitStepMode = "電車" | "地鐵" | "新幹線" | "火車" | "公車" | "計程車" | "步行" | "飛機";

export interface TravelLink {
    kind: "transfer" | "direct";
    station?: string;
    minutes?: number;
}

export interface NextTrain {
    depart?: string;
    arrive?: string;
    trainType?: string;
    trainNo?: string;
}

export interface TravelStep {
    mode: TransitStepMode;
    minutes?: number;
    depart?: string;
    arrive?: string;
    line?: string;
    trainType?: string;
    trainNo?: string;
    from?: string;
    to?: string;
    nextTrains?: NextTrain[];
    note?: string;
    // 與前一段之間的銜接狀態（第 0 段不適用）
    link?: TravelLink;
}

export interface TravelMeta {
    depart?: string;
    arrive?: string;
    steps?: TravelStep[];
    source?: "google" | "navitime" | "estimate" | "unavailable";
    reason?: string;
}

export interface Anchor {
    kind: "hotel" | "airport";
    name: string;
    pos: "before" | "after";
}

export interface Item {
    id: string;
    time: string;
    end: string;
    name: string;
    place?: string;
    // 排隊、停留的分鐘數；班機、入住和退房沒有這兩個欄位
    queueMin?: number;
    stayMin?: number;
    // 預定：訂好的開始時間（不會跟著延後）
    fixed: boolean;
    // 手動調整過時間：變成固定時間（和預定一樣不會跟著重新計算、顯示成藍色），但不是預定
    pinned?: boolean;
    // 手動設定過結束時間：結束時間固定，由開始時間往回推算停留長度
    endPinned?: boolean;
    // 手動調整過交通：改變行程時不重新計算（顯示成藍色）
    travelPinned?: boolean;
    // 交通是手動調整過的，但前一個地點換了（沒有跟著重新計算）：交通旁邊出現提示。值是這次改變的 key（按「保留」後記住，不再提示）
    travelKept?: string;
    // 預定的保留時間（分鐘），沒寫就是 10 分鐘：晚到這麼多以內還來得及（顯示「勉強」）
    hold?: number;
    travel?: TravelInfo;
    travelMeta?: TravelMeta;
    legs?: Leg[];
    warn?: string;
    anchor?: Anchor;
    // 入住或退房項目
    stayKind?: "checkin" | "checkout";
    // 交通班次（班機、新幹線、電車、船、其他）
    transit?: Transit;
    departName?: string;
    arriveName?: string;
    departTime?: string;
    arriveTime?: string;
    transitDurationMin?: number;
    projected?: boolean;
    ownerDay?: number;
    crossDayNote?: string;
    fromPlaceId?: string;
    toPlaceId?: string;
    // 交通班次延誤的分鐘數：time 還是原定的時間。抵達：後面的行程從延誤後的時間開始算；出發：提前抵達時間跟著延後
    delayMin?: number;
    // 所有行程都可以有（不只班機）：
    //   leadMin 要提前幾分鐘到（班機是提前到機場），放在行程前面，顯示開始時間
    //   clear 結束後的附屬行程（例如入關 60 分鐘），放在行程後面，顯示結束時間
    clear?: { name: string; minutes: number };
    leadMin?: number;
    // 類別、優先度（例如「景點・必去」）：沒有這個欄位時用 detail 的類別
    cat?: string;
    // 複製出的行程用來承接原本的詳情與標籤
    origin?: string;
    // 交通正在向地圖服務查詢中；timeLoading 表示這筆行程的時間受前面計算中的交通影響、等待更新
    travelLoading?: boolean;
    timeLoading?: boolean;
    // 行程的詳細資訊（子行程、備案、資訊、備註與注意事項）
    detail?: Detail;
}

export interface Day {
    n: string;
    label: string;
    // 行程數（不包括入住和退房）
    count: number;
    // 出發的時間，和晚上回到飯店的時間（不回飯店時沒有）
    depart: string;
    backTime?: string;
    // 早上離開的飯店；time 是出發（退房那天是開始退房）的時間
    start?: { time: string; name: string };
    back?: { name: string; mode: TravelMode; min?: number; travelPinned?: boolean; travelMeta?: TravelMeta; legs?: Leg[]; travelKept?: string };
    // 回飯店的交通正在計算中，或因前一個行程時間尚未確定而等待更新抵達時間
    backLoading?: boolean;
    backTimeLoading?: boolean;
    items: Item[];
}

// 子行程 [時間（可以空白）, 名稱, 停留（分鐘，0 是沒有填）, 說明, 預定（集合地點、預約方式，沒有就是 null）, 類別]；美食也是子行程，通常沒有時間
export type Sub = [string, string, number, string, { meet: string; via: string } | null, string];

// 備案：下雨、提早結束、沒開時可以改去的地方 [名稱, 說明, 類別（選填）, 停留分鐘數（選填）]
export type Backup = [string, string, string?, number?];

export interface Detail {
    cat: string;
    subs: Sub[];
    info: [string, string][];
    tips: [keyof typeof tipTag, string][];
    more: [IconName, string, string][];
    backups?: Backup[];
}
