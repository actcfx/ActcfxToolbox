// 新版面的範例資料（沒有功能的模板用），和畫布原型的內容一樣。
// 之後接上真正的資料時，這個檔案會換成從 Yjs 文件轉出來的資料。

import type { IconName } from "@toolbox/shared/icons";

export type Leg = [IconName, string];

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
    tag: string;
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
    travel: string;
    travelMeta?: TravelMeta;
    legs?: Leg[];
    warn?: string;
    anchor?: Anchor;
    // 班機：arrive 抵達（time 是降落）、depart 出發（time 是起飛）
    flight?: "arrive" | "depart";
    // 所有行程都可以有（不只班機）：
    //   lead 要提前多久到（例如「10 分」；班機是提前到機場），放在行程前面，顯示開始時間
    //   clear 結束後的附屬行程（例如「入關 1 小時」「逛藥妝 10 分」），放在行程後面，顯示結束時間
    clear?: string;
    lead?: string;
    // 類別、優先度（例如「景點・必去」）：從景點池加進來的行程用這個顯示標籤（其他行程從 details、placeInfo 找）
    cat?: string;
    // 複製出的行程用來承接原本的詳情與標籤
    origin?: string;
    // 交通正在向地圖服務查詢中；timeLoading 表示這筆行程的時間受前面計算中的交通影響、等待更新
    travelLoading?: boolean;
    timeLoading?: boolean;
    // 記憶體編輯後的行程詳細資訊覆寫（子行程、備案、資訊、備註與注意事項）
    detail?: Detail;
}

export interface Day {
    n: string;
    label: string;
    count: string;
    times: string;
    // 早上離開的飯店；time 是出發（退房那天是開始退房）的時間
    start?: { time: string; name: string };
    back?: { name: string; mode: string; min?: number; travelPinned?: boolean; travelMeta?: TravelMeta; legs?: Leg[]; travelKept?: string };
    // 回飯店的交通正在計算中，或因前一個行程時間尚未確定而等待更新抵達時間
    backLoading?: boolean;
    backTimeLoading?: boolean;
    items: Item[];
}

// 子行程 [時間（可以空白）, 名稱, 停留, 說明, 預定（集合地點、預約方式，沒有就是 null）, 類別]；美食也是子行程，通常沒有時間
export type Sub = [string, string, string, string, { meet: string; via: string } | null, string];

// 備案：下雨、提早結束、沒開時可以改去的地方 [名稱, 說明, 類別（選填）, 停留（選填）]
export type Backup = [string, string, string?, string?];

export interface Detail {
    cat: string;
    subs: Sub[];
    info: [string, string][];
    tips: [keyof typeof tipTag, string][];
    more: [IconName, string, string][];
    backups?: Backup[];
}

export const trip = { title: "東京四日遊", range: "3/1–3/4" };

export const days: Day[] = [
    {
        n: "D1",
        label: "3/1（一）",
        count: "3 個行程",
        times: "12:00 出發・18:53 回飯店",
        back: { name: "淺草站前飯店", mode: "大眾運輸" },
        items: [
            { id: "nrt", flight: "arrive", time: "12:00", end: "", name: "成田機場第 2 航廈", place: "成田機場第 2 航廈", clear: "入關 1 小時", tag: "", fixed: true, travel: "" },
            {
                id: "in1",
                time: "14:00",
                end: "14:15",
                name: "入住 淺草站前飯店",
                tag: "",
                fixed: false,
                travel: "大眾運輸 1 小時・13:00 出發",
                travelMeta: {
                    steps: [
                        { mode: "步行", minutes: 5 },
                        { mode: "電車", line: "成田 Sky Access 線", trainType: "Access 特急", from: "成田機場第 2 航廈", to: "淺草", depart: "13:05", arrive: "13:55", minutes: 50 },
                        { mode: "步行", minutes: 5 },
                    ],
                },
                legs: [["walk", "步行 5 分"], ["tram", "成田 Sky Access 線 Access 特急　成田機場第 2 航廈 → 淺草・13:05–13:55・50 分"], ["walk", "步行 5 分"]],
            },
            { id: "sensoji", time: "14:23", end: "15:53", name: "淺草寺", tag: "停留 1 小時 30 分", fixed: false, travel: "步行 8 分" },
            {
                id: "skytree",
                time: "16:38",
                end: "18:38",
                name: "東京晴空塔",
                tag: "排隊 30 分・停留 2 小時",
                fixed: false,
                travel: "大眾運輸 15 分",
                travelMeta: {
                    steps: [
                        { mode: "步行", minutes: 7 },
                        { mode: "電車", line: "東武晴空塔線", from: "淺草", to: "とうきょうスカイツリー", note: "1 站", minutes: 3 },
                        { mode: "步行", minutes: 5 },
                    ],
                },
                legs: [["walk", "步行 7 分"], ["tram", "東武晴空塔線　淺草 → とうきょうスカイツリー・1 站・3 分"], ["walk", "步行 5 分"]],
            },
        ],
    },
    {
        n: "D2",
        label: "3/2（二）",
        count: "3 個行程",
        times: "09:00 出發・13:10 回飯店",
        back: { name: "淺草站前飯店", mode: "大眾運輸" },
        start: { time: "09:00", name: "淺草站前飯店" },
        items: [
            { id: "ueno", time: "09:20", end: "10:20", name: "上野公園", tag: "停留 1 小時", fixed: false, travel: "步行 20 分", warn: "+30" },
            { id: "ameyoko", time: "10:32", end: "11:32", name: "阿美橫町", tag: "停留 1 小時", fixed: false, travel: "步行 12 分" , clear: "逛藥妝 5 分" },
            { id: "lunch", time: "12:00", end: "13:00", name: "午餐訂位", tag: "", fixed: true, travel: "大眾運輸 8 分", lead: "10 分" },
        ],
    },
    {
        n: "D3",
        label: "3/3（三）",
        count: "1 個行程",
        times: "11:15 出發・16:35 回飯店",
        back: { name: "新宿東口飯店", mode: "步行" },
        start: { time: "11:00", name: "淺草站前飯店" },
        items: [
            { id: "in2", time: "15:00", end: "15:15", name: "入住 新宿東口飯店", tag: "", fixed: false, pinned: true, travel: "大眾運輸 30 分" },
            { id: "ichiran", time: "15:50", end: "16:30", name: "一蘭拉麵 新宿", tag: "排隊 30 分・停留 40 分", fixed: false, travel: "步行 5 分", travelPinned: true },
        ],
    },
    {
        n: "D4",
        label: "3/4（四）",
        count: "1 個行程",
        times: "07:15 出發・最後一天不回飯店",
        start: { time: "07:00", name: "新宿東口飯店" },
        items: [
            { id: "flight", flight: "depart", time: "11:00", end: "", name: "成田機場第 2 航廈", place: "成田機場第 2 航廈", lead: "2 小時 30 分", tag: "", fixed: false, travel: "大眾運輸 1 小時 30 分", warn: "+15" },
        ],
    },
];

// 注意事項的種類：標籤文字和顏色
export const tipTag = {
    pitfall: ["踩雷", "var(--tag-pitfall)"],
    food: ["美食", "var(--tag-food)"],
    info: ["資訊", "var(--tag-info)"],
} as const;

export const details: Record<string, Detail> = {
    sensoji: {
        cat: "景點・必去",
        subs: [
            ["14:23", "雷門", "10 分", "大燈籠前拍照，人多時往旁邊站", null, "景點"],
            ["14:33", "仲見世通", "30 分", "伴手禮、小吃", null, "購物"],
            ["15:03", "本堂", "20 分", "抽籤 100 日圓", null, "景點"],
            ["15:23", "五重塔", "10 分", "", null, "景點"],
            ["", "淺草文化觀光中心", "", "8F 展望台，免費", null, "景點"],
            ["", "淺草メンチ", "", "炸肉餅", null, "美食"],
            ["", "木村家本店", "", "人形燒", null, "美食"],
        ],
        info: [["營業時間", "06:00–17:00"], ["地址", "東京都台東區淺草 2-3-1"]],
        tips: [["pitfall", "雷門前的人力車會主動拉客，不搭就直接說不用"]],
        more: [["bell", "提醒", "開始前 10 分：準備零錢抽籤"]],
        backups: [["合羽橋道具街", "提早結束時・40 分"]],
    },
    lunch: {
        cat: "美食",
        subs: [],
        info: [["集合地點", "店門口"], ["預約方式", "TableCheck"]],
        tips: [],
        more: [],
    },
    skytree: {
        cat: "景點・想去",
        subs: [
            ["16:38", "天望甲板 350 m", "60 分", "日落前後景色最好", { meet: "4F 天望甲板售票處", via: "官網（電子票）" }, "景點"],
            ["17:38", "天望迴廊 450 m", "30 分", "要另外買票", null, "景點"],
            ["18:08", "晴空街道", "30 分", "伴手禮", null, "購物"],
        ],
        info: [["營業時間", "10:00–21:00"], ["門票", "天望甲板 2,100 日圓起"]],
        tips: [["info", "網路預購可以走比較短的隊伍"]],
        more: [],
        backups: [["墨田水族館", "下雨時"]],
    },
};

// 飯店和機場（淺藍的地點列）的詳情
export const placeInfo: Record<string, Detail> = {
    "成田機場第 2 航廈": { cat: "交通", subs: [], tips: [], info: [["航班", "去程 3/1 12:00 抵達・回程 3/4 11:00 起飛"], ["地址", "千葉縣成田市古込 1-1"]], more: [["bell", "提醒", "國際線起飛前 2 小時 30 分抵達"]] },
    淺草站前飯店: { cat: "住宿", subs: [], tips: [], info: [["入住", "3/1 15:00 起"], ["退房", "3/3 11:00 前"], ["地址", "東京都台東區淺草 1 丁目"], ["訂單", "Trip.com・2 晚・32,000 日圓"]], more: [["bell", "提醒", "退房後可以寄放行李到 15:00"]] },
    新宿東口飯店: { cat: "住宿", subs: [], tips: [], info: [["入住", "3/3 15:00 起"], ["退房", "3/4 11:00 前"], ["地址", "東京都新宿區新宿 3 丁目"], ["訂單", "Trip.com・1 晚・18,000 日圓"]], more: [] },
};

// 景點池：名稱、分類、優先度、停留、排隊
export const pool: [string, string, string, string, string][] = [
    ["淺草寺", "景點", "必去", "1 小時 30 分", ""],
    ["東京晴空塔", "景點", "想去", "2 小時", "30 分"],
    ["合羽橋道具街", "購物", "", "40 分", ""],
    ["一蘭拉麵 新宿", "美食", "", "40 分", "30 分"],
    ["成田機場第 2 航廈", "交通", "", "", ""],
    ["上野公園", "景點", "", "1 小時", ""],
    ["墨田水族館", "景點", "", "1 小時", ""],
];

// 標籤顏色（白字）；住宿、交通沒有標籤
export const catTag: Record<string, string> = { 景點: "var(--tag-sight)", 美食: "var(--tag-food)", 購物: "var(--tag-shop)", 其他: "var(--tag-other)" };
// 預定（行程本身有訂好的時間，或裡面有預定子行程）、提醒（注意事項）
export const bookedTag = "var(--tag-booked)";
export const remindTag = "var(--tag-other)";
export const priorityTag: Record<string, string> = { 必去: "var(--tag-must)", 想去: "var(--tag-want)" };

export const members = [
    { name: "華", color: "#8575bf" },
    { name: "美", color: "#76b1c0" },
];
