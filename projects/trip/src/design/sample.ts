// 元件總覽（/components/trip/）和測試使用的範例資料，正式的畫面不使用這個檔案。

import type { Day, Detail } from "./types";

export const trip = { title: "東京四日遊", range: "3/1–3/4" };

export const details: Record<string, Detail> = {
    sensoji: {
        cat: "景點・必去",
        subs: [
            ["14:23", "雷門", 10, "大燈籠前拍照，人多時往旁邊站", null, "景點"],
            ["14:33", "仲見世通", 30, "伴手禮、小吃", null, "購物"],
            ["15:03", "本堂", 20, "抽籤 JPY 100", null, "景點"],
            ["15:23", "五重塔", 10, "", null, "景點"],
            ["", "淺草文化觀光中心", 0, "8F 展望台，免費", null, "景點"],
            ["", "淺草メンチ", 0, "炸肉餅", null, "美食"],
            ["", "木村家本店", 0, "人形燒", null, "美食"],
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
            ["16:38", "天望甲板 350 m", 60, "日落前後景色最好", { meet: "4F 天望甲板售票處", via: "官網（電子票）" }, "景點"],
            ["17:38", "天望迴廊 450 m", 30, "要另外買票", null, "景點"],
            ["18:08", "晴空街道", 30, "伴手禮", null, "購物"],
        ],
        info: [["營業時間", "10:00–21:00"], ["門票", "天望甲板 JPY 2,100 起"]],
        tips: [["info", "網路預購可以走比較短的隊伍"]],
        more: [],
        backups: [["墨田水族館", "下雨時"]],
    },
};

export const days: Day[] = [
    {
        n: "D1",
        label: "3/1（一）",
        count: 3,
        depart: "12:00",
        backTime: "18:53",
        back: { name: "淺草站前飯店", mode: "大眾運輸" },
        items: [
            { id: "nrt", transit: { mode: "flight", show: "arrive", to: "NRT", toTerminal: "T2", arriveDate: "2027-03-01", arriveTime: "12:00" }, time: "12:00", end: "", name: "成田機場第 2 航廈", place: "成田機場第 2 航廈", clear: { name: "入關", minutes: 60 }, fixed: true },
            {
                id: "in1",
                time: "14:00",
                end: "14:15",
                name: "入住 淺草站前飯店",
                fixed: false,
                travel: { mode: "大眾運輸", minutes: 60, depart: "13:00" },
                travelMeta: {
                    steps: [
                        { mode: "步行", minutes: 5 },
                        { mode: "電車", line: "成田 Sky Access 線", trainType: "Access 特急", from: "成田機場第 2 航廈", to: "淺草", depart: "13:05", arrive: "13:55", minutes: 50 },
                        { mode: "步行", minutes: 5 },
                    ],
                },
                legs: [["walk", "步行 5 分"], ["tram", "成田 Sky Access 線 Access 特急　成田機場第 2 航廈 → 淺草・13:05–13:55・50 分"], ["walk", "步行 5 分"]],
            },
            { id: "sensoji", time: "14:23", end: "15:53", name: "淺草寺", stayMin: 90, fixed: false, travel: { mode: "步行", minutes: 8 }, detail: details.sensoji },
            {
                id: "skytree",
                time: "16:38",
                end: "18:38",
                name: "東京晴空塔",
                detail: details.skytree,
                queueMin: 30,
                stayMin: 120,
                fixed: false,
                travel: { mode: "大眾運輸", minutes: 15 },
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
        count: 3,
        depart: "09:00",
        backTime: "13:10",
        back: { name: "淺草站前飯店", mode: "大眾運輸" },
        start: { time: "09:00", name: "淺草站前飯店" },
        items: [
            { id: "ueno", time: "09:20", end: "10:20", name: "上野公園", stayMin: 60, fixed: false, travel: { mode: "步行", minutes: 20 }, warn: "+30" },
            { id: "ameyoko", time: "10:32", end: "11:37", name: "阿美橫町", stayMin: 65, fixed: false, travel: { mode: "步行", minutes: 12 }, detail: { cat: "", subs: [["", "逛藥妝", 5, "", null, ""]], info: [], tips: [], more: [] } },
            { id: "lunch", time: "12:00", end: "13:00", name: "午餐訂位", fixed: true, travel: { mode: "大眾運輸", minutes: 8 }, leadMin: 10, detail: details.lunch },
        ],
    },
    {
        n: "D3",
        label: "3/3（三）",
        count: 1,
        depart: "11:15",
        backTime: "16:35",
        back: { name: "新宿東口飯店", mode: "步行" },
        start: { time: "11:00", name: "淺草站前飯店" },
        items: [
            { id: "in2", time: "15:00", end: "15:15", name: "入住 新宿東口飯店", fixed: false, pinned: true, travel: { mode: "大眾運輸", minutes: 30 } },
            { id: "ichiran", time: "15:50", end: "16:30", name: "一蘭拉麵 新宿", queueMin: 30, stayMin: 40, fixed: false, travel: { mode: "步行", minutes: 5 }, travelPinned: true },
        ],
    },
    {
        n: "D4",
        label: "3/4（四）",
        count: 1,
        depart: "07:15",
        start: { time: "07:00", name: "新宿東口飯店" },
        items: [
            { id: "flight", transit: { mode: "flight", show: "depart", from: "NRT", fromTerminal: "T2", departDate: "2027-03-04", departTime: "11:00" }, time: "11:00", end: "", name: "成田機場第 2 航廈", place: "成田機場第 2 航廈", leadMin: 150, fixed: false, travel: { mode: "大眾運輸", minutes: 90 }, warn: "+15" },
        ],
    },
];

// 飯店和機場（淺藍的地點列）的詳情
export const placeInfo: Record<string, Detail> = {
    "成田機場第 2 航廈": { cat: "交通", subs: [], tips: [], info: [["航班", "去程 3/1 12:00 抵達・回程 3/4 11:00 起飛"], ["地址", "千葉縣成田市古込 1-1"]], more: [["bell", "提醒", "國際線起飛前 2 小時 30 分抵達"]] },
    淺草站前飯店: { cat: "住宿", subs: [], tips: [], info: [["入住", "3/1 14:00 起"], ["退房", "3/3 11:00 前"], ["地址", "東京都台東區淺草 1 丁目"], ["訂單", "Trip.com・2 晚・JPY 32,000"]], more: [["bell", "提醒", "退房後可以寄放行李到 15:00"]] },
    新宿東口飯店: { cat: "住宿", subs: [], tips: [], info: [["入住", "3/3 15:00 起"], ["退房", "3/4 11:00 前"], ["地址", "東京都新宿區新宿 3 丁目"], ["訂單", "Trip.com・1 晚・JPY 18,000"]], more: [] },
};

// 景點池：名稱、分類、優先度、停留、排隊（分鐘）
export const pool: [string, string, string, number, number][] = [
    ["淺草寺", "景點", "必去", 90, 0],
    ["東京晴空塔", "景點", "想去", 120, 30],
    ["合羽橋道具街", "購物", "", 40, 0],
    ["一蘭拉麵 新宿", "美食", "", 40, 30],
    ["成田機場第 2 航廈", "交通", "", 0, 0],
    ["上野公園", "景點", "", 60, 0],
    ["墨田水族館", "景點", "", 60, 0],
];

export const members = [
    { name: "華", color: "#8575bf" },
    { name: "美", color: "#76b1c0" },
];
