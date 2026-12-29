// TripDoc（schemaVersion 2）與設計介面資料格式（Day、Item、Row、Detail）之間的純轉換層。
import type { IconName } from "@toolbox/shared/icons";
import type {
    BackupItem,
    Day as SchemaDay,
    InfoEntry,
    Item as SchemaItem,
    Place as SchemaPlace,
    PoolEntry,
    StepMode,
    SubItem,
    Tip,
    Travel as SchemaTravel,
    TravelMode as SchemaTravelMode,
    TravelStep as SchemaTravelStep,
    TripDoc,
} from "../lib/schema";
import type { Backup, Day, Detail, Item, Leg, Sub, TransitStepMode, TravelInfo, TravelMeta, TravelMode, TravelStep } from "./types";
import { addMin, poolRow, toMin, type Row } from "./timeline";
import { calcDurationMin, parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
import { clearOf, type ItemEditorResult } from "./itemPatch";
import { buildTravelLegs, calcStepsTotalMinutes, rollStepTimes, type TravelEditorResult } from "./travelPatch";
import { lastTravelMode, modeTravelKey, travelKey, type TravelModes } from "./travel";
import {
    cleanTransit,
    shortMonthDay,
    TRANSIT_META,
    transitDisplayName,
    transitDurationMin,
    transitHasArrive,
    transitHasDepart,
} from "../lib/transit";
import { categoryOf, priorityOf } from "../lib/tagOf";
import { beforeMinutes, waitOf, waitPatch } from "../lib/wait";

type Category = NonNullable<SchemaPlace["category"]>;
type Priority = NonNullable<SchemaPlace["priority"]>;

export const CAT_TO_ZH: Record<Category, string> = {
    sight: "景點",
    food: "美食",
    shop: "購物",
    hotel: "住宿",
    transport: "交通",
    other: "其他",
};

export const ZH_TO_CAT: Record<string, Category> = {
    景點: "sight",
    美食: "food",
    購物: "shop",
    住宿: "hotel",
    交通: "transport",
    其他: "other",
};

export const PRI_TO_ZH: Record<Priority, string> = {
    must: "必去",
    want: "想去",
    maybe: "有空再去",
};

export const ZH_TO_PRI: Record<string, Priority> = {
    必去: "must",
    想去: "want",
    有空再去: "maybe",
};

export const TRAVEL_MODE_TO_ZH: Record<SchemaTravelMode, TravelMode> = {
    transit: "大眾運輸",
    walk: "步行",
    drive: "開車",
    bicycle: "大眾運輸",
    flight: "飛機",
    other: "大眾運輸",
};

export const ZH_TO_TRAVEL_MODE: Record<string, SchemaTravelMode> = {
    大眾運輸: "transit",
    步行: "walk",
    開車: "drive",
    腳踏車: "bicycle",
    飛機: "flight",
    其他: "other",
};

export const STEP_MODE_TO_ZH: Record<StepMode, TransitStepMode> = {
    train: "電車",
    subway: "地鐵",
    shinkansen: "新幹線",
    rail: "火車",
    bus: "公車",
    taxi: "計程車",
    walk: "步行",
    flight: "飛機",
};

export const ZH_TO_STEP_MODE: Record<string, StepMode> = {
    電車: "train",
    地鐵: "subway",
    新幹線: "shinkansen",
    火車: "rail",
    公車: "bus",
    計程車: "taxi",
    步行: "walk",
    飛機: "flight",
};

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;

/** 將 YYYY-MM-DD 格式化成「M/D（週幾）」。 */
export function formatDayLabel(isoDate: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
    if (!m) return isoDate;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const w = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
    return `${mo}/${d}（${w}）`;
}

/** 將起訖 YYYY-MM-DD 格式化成頂欄摘要範圍（例如「3/1–3/4」）。 */
export function formatTripRange(start: string, end: string): string {
    const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
    const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(end);
    if (!a || !b) return start && end ? `${start}–${end}` : start || "";
    return `${Number(a[2])}/${Number(a[3])}–${Number(b[2])}/${Number(b[3])}`;
}

/** 將設計介面的全場景東京五日遊範例整理成合法的 schemaVersion 2 TripDoc。 */
export function designSampleDoc(): TripDoc {
    return {
        schemaVersion: 2,
        trip: {
            title: "東京五日遊",
            start: "2027-03-01",
            end: "2027-03-05",
            timezone: "Asia/Tokyo",
            currency: "JPY",
            rates: { JPY: 0.21, USD: 32.1 },
            ratesUpdated: "2027-02-20T00:00:00Z",
            dayStart: "09:00",
            notes: "涵蓋航班、換飯店、彈性／固定／預約／結束鎖定時間、延遲勉強與來不及、多段轉乘與直通運轉、景點池全分類、地圖群聚與無座標地點、多幣別全模式分帳的全場景測試行程。",
        },
        members: [
            { id: "m1", name: "華", color: "#8575bf" },
            { id: "m2", name: "美", color: "#76b1c0" },
            { id: "m3", name: "明", color: "#e58f4e" },
        ],
        places: [
            {
                id: "p_nrt",
                name: "成田機場第 2 航廈",
                category: "transport",
                lat: 35.772,
                lng: 140.3929,
                info: [
                    { k: "航班", v: "去程 3/1 12:00 抵達・回程 3/5 11:00 起飛" },
                    { k: "地址", v: "千葉縣成田市古込 1-1" },
                ],
                tips: [{ kind: "reminder", text: "國際線起飛前 2 小時 30 分抵達" }],
            },
            {
                id: "p_hotel_asakusa",
                name: "淺草站前飯店",
                category: "hotel",
                lat: 35.7113,
                lng: 139.7963,
                info: [
                    { k: "入住", v: "3/1 15:00 起" },
                    { k: "退房", v: "3/3 11:00 前" },
                    { k: "地址", v: "東京都台東區淺草 1 丁目" },
                    { k: "訂單", v: "Trip.com・2 晚・32,000 日圓" },
                ],
                tips: [{ kind: "reminder", text: "退房後可以寄放行李到 15:00" }],
            },
            {
                id: "p_hotel_shinjuku",
                name: "新宿東口飯店",
                category: "hotel",
                lat: 35.6922,
                lng: 139.7034,
                info: [
                    { k: "入住", v: "3/3 15:00 起" },
                    { k: "退房", v: "3/5 10:00 前" },
                    { k: "地址", v: "東京都新宿區新宿 3 丁目" },
                    { k: "訂單", v: "Agoda・2 晚・36,000 日圓" },
                ],
            },
            {
                id: "p_sensoji",
                name: "淺草寺",
                category: "sight",
                priority: "must",
                lat: 35.7148,
                lng: 139.7967,
                duration: 90,
                openHours: "06:00-17:00",
                url: "https://www.senso-ji.jp/",
                info: [
                    { k: "營業時間", v: "06:00–17:00" },
                    { k: "地址", v: "東京都台東區淺草 2-3-1" },
                ],
                tips: [
                    { kind: "pitfall", text: "雷門前的人力車會主動拉客，不搭就直接說不用" },
                    { kind: "reminder", text: "開始前 10 分：準備零錢抽籤" },
                    { kind: "food", text: "仲見世通現烤人形燒與炸肉餅", source: "https://www.senso-ji.jp/" },
                ],
            },
            {
                id: "p_skytree",
                name: "東京晴空塔",
                category: "sight",
                priority: "want",
                lat: 35.7101,
                lng: 139.8107,
                duration: 120,
                queue: 30,
                openHours: "10:00-21:00",
                info: [
                    { k: "營業時間", v: "10:00–21:00" },
                    { k: "門票", v: "天望甲板 2,100 日圓起" },
                ],
                tips: [{ kind: "info", text: "網路預購可以走比較短的隊伍" }],
            },
            { id: "p_kappabashi", name: "合羽橋道具街", category: "shop", lat: 35.714, lng: 139.788, duration: 40 },
            { id: "p_ueno", name: "上野公園", category: "sight", priority: "maybe", lat: 35.7156, lng: 139.7745, duration: 60, notes: "櫻花季前晨間散步" },
            { id: "p_ameyoko", name: "阿美橫町", lat: 35.7107, lng: 139.7746, duration: 60 },
            {
                id: "p_lunch",
                name: "午餐訂位",
                category: "food",
                lat: 35.7125,
                lng: 139.776,
                duration: 60,
                info: [
                    { k: "集合地點", v: "店門口" },
                    { k: "預約方式", v: "TableCheck" },
                ],
            },
            { id: "p_ichiran", name: "一蘭拉麵 新宿", category: "food", lat: 35.6905, lng: 139.7021, duration: 40, queue: 30 },
            { id: "p_aquarium", name: "墨田水族館", category: "sight", lat: 35.7104, lng: 139.81, duration: 60 },
            {
                id: "p_kamakura",
                name: "鎌倉大佛・長谷",
                category: "sight",
                priority: "must",
                lat: 35.3167,
                lng: 139.5357,
                duration: 90,
                openHours: "08:00-17:30",
                address: "神奈川縣鎌倉市長谷 4-2-28",
                info: [
                    { k: "門票", v: "300 日圓" },
                    { k: "營業時間", v: "08:00–17:30" },
                ],
                tips: [{ kind: "food", text: "長谷站前抹茶冰淇淋與吻仔魚蓋飯" }],
            },
            {
                id: "p_enoshima",
                name: "江之島展望燈塔",
                category: "sight",
                priority: "want",
                lat: 35.2998,
                lng: 139.4801,
                duration: 90,
                queue: 15,
                address: "神奈川縣藤澤市江之島 2-3-28",
                info: [{ k: "門票", v: "海蠟燭套票 1,100 日圓" }],
            },
            {
                id: "p_yokohama",
                name: "橫濱紅磚倉庫",
                category: "shop",
                priority: "want",
                lat: 35.4526,
                lng: 139.6428,
                duration: 75,
                openHours: "11:00-20:00",
                address: "神奈川縣橫濱市中區新港 1-1",
                tips: [{ kind: "food", text: "2 號館海景早午餐與起司塔" }],
            },
            {
                id: "p_popup",
                name: "原宿快閃市集（待確認位置）",
                category: "shop",
                duration: 35,
                notes: "現場公告攤位位置，尚無座標",
            },
            {
                id: "p_shibuya_sky",
                name: "SHIBUYA SKY 展望台",
                category: "sight",
                priority: "must",
                lat: 35.6585,
                lng: 139.7022,
                duration: 60,
                openHours: "10:00-22:30",
                address: "東京都澀谷區澀谷 2-24-12",
                info: [{ k: "預約方式", v: "官網電子票（含 15 分保留）" }],
                tips: [{ kind: "pitfall", text: "頂樓禁止配戴帽子與使用腳架，需先寄物" }],
            },
            {
                id: "p_tsukiji",
                name: "築地場外市場",
                category: "food",
                priority: "must",
                lat: 35.6655,
                lng: 139.7707,
                duration: 75,
                queue: 20,
                openHours: "07:00-14:00",
                address: "東京都中央區築地 4-16-2",
            },
            {
                id: "p_locker",
                name: "東京車站一番街寄物",
                category: "other",
                lat: 35.6815,
                lng: 139.7681,
                duration: 15,
                notes: "八重洲地下中央口大型寄物櫃",
            },
        ],
        pool: [
            { id: "淺草寺", place: "p_sensoji" },
            { id: "東京晴空塔", place: "p_skytree" },
            { id: "合羽橋道具街", place: "p_kappabashi" },
            { id: "一蘭拉麵 新宿", place: "p_ichiran" },
            { id: "成田機場第 2 航廈", place: "p_nrt" },
            { id: "上野公園", place: "p_ueno" },
            { id: "墨田水族館", place: "p_aquarium" },
            { id: "築地場外市場", place: "p_tsukiji" },
            { id: "東京車站一番街寄物", place: "p_locker" },
            { id: "自由散步採買", name: "自由散步採買", duration: 60, notes: "不綁定地點的無標籤彈性採買卡片" },
        ],
        stays: [
            {
                id: "s1",
                place: "p_hotel_asakusa",
                checkIn: { date: "2027-03-01", time: "15:00" },
                checkOut: { date: "2027-03-03", time: "11:00" },
                plannedCheckIn: "14:00",
                plannedCheckOut: "11:00",
                luggage: { before: true, after: true },
                booking: "b1",
            },
            {
                id: "s2",
                place: "p_hotel_shinjuku",
                checkIn: { date: "2027-03-03", time: "15:00" },
                checkOut: { date: "2027-03-05", time: "10:00" },
                plannedCheckIn: "15:00",
                plannedCheckOut: "07:00",
                luggage: { before: true, after: false },
                booking: "b2",
            },
        ],
        bookings: [
            {
                id: "b1",
                provider: "Trip.com",
                orderNo: "JP-2027-8801",
                url: "https://www.trip.com/",
                price: 32000,
                currency: "JPY",
                notes: "含早餐",
            },
            {
                id: "b2",
                provider: "Agoda",
                orderNo: "AG-2027-9920",
                price: 36000,
                currency: "JPY",
                notes: "高樓層雙床房",
            },
            {
                id: "b3",
                provider: "SHIBUYA SKY 官網",
                orderNo: "SKY-4410",
                price: 7500,
                currency: "JPY",
                notes: "日落時段電子票",
            },
        ],
        days: [
            {
                date: "2027-03-01",
                back: {
                    stay: "s1",
                    place: "p_hotel_asakusa",
                    travel: { mode: "transit", minutes: 15, key: travelKey("東京晴空塔", "淺草站前飯店") },
                },
                items: [
                    {
                        id: "nrt",
                        place: "p_nrt",
                        transit: {
                            mode: "flight",
                            show: "arrive",
                            number: "JX800",
                            from: "TPE",
                            fromTerminal: "T1",
                            to: "NRT",
                            toTerminal: "T2",
                            arriveDate: "2027-03-01",
                            arriveTime: "12:00",
                        },
                        start: "12:00",
                        booked: true,
                        duration: 0,
                        leadTime: 0,
                        clear: { name: "入關", minutes: 60 },
                    },
                    {
                        id: "in1",
                        kind: "checkin",
                        stay: "s1",
                        place: "p_hotel_asakusa",
                        duration: 15,
                        travel: {
                            mode: "transit",
                            minutes: 60,
                            depart: "13:00",
                            key: travelKey("成田機場第 2 航廈", "淺草站前飯店"),
                            steps: [
                                { mode: "walk", minutes: 5 },
                                {
                                    mode: "train",
                                    line: "成田 Sky Access 線",
                                    trainType: "Access 特急",
                                    trainNo: "1304K",
                                    from: "成田機場第 2 航廈",
                                    to: "淺草",
                                    depart: "13:05",
                                    arrive: "13:55",
                                    minutes: 50,
                                    nextTrains: [
                                        { depart: "13:20", arrive: "14:10", trainType: "Access 特急", trainNo: "1306K" },
                                    ],
                                },
                                { mode: "walk", minutes: 5 },
                            ],
                        },
                    },
                    {
                        id: "sensoji",
                        place: "p_sensoji",
                        travel: { mode: "walk", minutes: 8, key: travelKey("淺草站前飯店", "淺草寺") },
                        subs: [
                            { id: "sub_1", time: "14:23", name: "雷門", duration: 10, note: "大燈籠前拍照，人多時往旁邊站", category: "sight" },
                            { id: "sub_2", time: "14:33", name: "仲見世通", duration: 30, note: "伴手禮、小吃", category: "shop" },
                            { id: "sub_3", time: "15:03", name: "本堂", duration: 20, note: "抽籤 100 日圓", category: "sight" },
                            { id: "sub_4", time: "15:23", name: "五重塔", duration: 10, category: "sight" },
                            { id: "sub_5", name: "淺草文化觀光中心", note: "8F 展望台，免費", category: "sight" },
                            { id: "sub_6", name: "淺草メンチ", note: "炸肉餅", category: "food" },
                            { id: "sub_7", name: "木村家本店", note: "人形燒", category: "food" },
                        ],
                        backups: [{ id: "bk_kappabashi", name: "合羽橋道具街", place: "p_kappabashi", note: "提早結束時・40 分" }],
                        reminders: [{ text: "準備零錢抽籤", at: "-10m" }],
                    },
                    {
                        id: "skytree",
                        place: "p_skytree",
                        travel: {
                            mode: "transit",
                            minutes: 15,
                            key: travelKey("淺草寺", "東京晴空塔"),
                            steps: [
                                { mode: "walk", minutes: 7 },
                                { mode: "train", line: "東武晴空塔線", from: "淺草", to: "とうきょうスカイツリー", note: "1 站", minutes: 3 },
                                { mode: "walk", minutes: 5 },
                            ],
                        },
                        subs: [
                            {
                                id: "sub_st1",
                                time: "16:38",
                                name: "天望甲板 350 m",
                                duration: 60,
                                note: "日落前後景色最好",
                                meet: "4F 天望甲板售票處",
                                via: "官網（電子票）",
                                category: "sight",
                            },
                            { id: "sub_st2", time: "17:38", name: "天望迴廊 450 m", duration: 30, note: "要另外買票", category: "sight" },
                            { id: "sub_st3", time: "18:08", name: "晴空街道", duration: 30, note: "伴手禮", category: "shop" },
                        ],
                        backups: [{ id: "bk_aquarium", name: "墨田水族館", place: "p_aquarium", note: "下雨時" }],
                    },
                ],
            },
            {
                date: "2027-03-02",
                startTime: "09:00",
                startPlace: "p_hotel_asakusa",
                back: {
                    stay: "s1",
                    place: "p_hotel_asakusa",
                    travel: { mode: "transit", minutes: 10, key: travelKey("午餐訂位", "淺草站前飯店") },
                },
                items: [
                    { id: "ueno", place: "p_ueno", delay: 30, travel: { mode: "walk", minutes: 20, key: travelKey("淺草站前飯店", "上野公園") } },
                    {
                        id: "ameyoko",
                        place: "p_ameyoko",
                        duration: 65,
                        subs: [{ id: "sub_ameyoko_1", name: "逛藥妝", duration: 5 }],
                        travel: { mode: "walk", minutes: 12, key: travelKey("上野公園", "阿美橫町") },
                    },
                    {
                        id: "lunch",
                        place: "p_lunch",
                        title: "午餐訂位",
                        start: "12:00",
                        booked: true,
                        hold: 10,
                        duration: 60,
                        leadTime: 10,
                        travel: { mode: "transit", minutes: 8, key: travelKey("阿美橫町", "午餐訂位") },
                    },
                ],
            },
            {
                date: "2027-03-03",
                startTime: "11:00",
                startPlace: "p_hotel_asakusa",
                back: {
                    stay: "s2",
                    place: "p_hotel_shinjuku",
                    travel: { mode: "walk", minutes: 5, key: travelKey("一蘭拉麵 新宿", "新宿東口飯店") },
                },
                items: [
                    {
                        id: "in2",
                        kind: "checkin",
                        stay: "s2",
                        place: "p_hotel_shinjuku",
                        start: "15:00",
                        duration: 15,
                        travel: { mode: "transit", minutes: 30, key: travelKey("淺草站前飯店", "新宿東口飯店") },
                    },
                    {
                        id: "ichiran",
                        place: "p_ichiran",
                        travel: { mode: "walk", minutes: 5, pinned: true, key: travelKey("新宿東口飯店", "一蘭拉麵 新宿") },
                    },
                ],
            },
            {
                date: "2027-03-04",
                startTime: "08:30",
                startPlace: "p_hotel_shinjuku",
                back: {
                    stay: "s2",
                    place: "p_hotel_shinjuku",
                    travel: { mode: "walk", minutes: 6, key: travelKey("新宿藥妝補貨與整理行李", "新宿東口飯店") },
                },
                items: [
                    {
                        id: "kamakura",
                        place: "p_kamakura",
                        travel: {
                            mode: "transit",
                            minutes: 72,
                            depart: "08:30",
                            arrive: "09:42",
                            key: travelKey("新宿東口飯店", "鎌倉大佛・長谷"),
                            steps: [
                                {
                                    mode: "subway",
                                    line: "東京 Metro 丸之內線",
                                    from: "新宿三丁目",
                                    to: "東京",
                                    depart: "08:30",
                                    arrive: "08:46",
                                    minutes: 16,
                                },
                                {
                                    mode: "shinkansen",
                                    line: "東海道新幹線",
                                    trainType: "こだま",
                                    trainNo: "709",
                                    from: "東京",
                                    to: "新橫濱",
                                    depart: "08:54",
                                    arrive: "09:12",
                                    minutes: 18,
                                    link: { kind: "transfer", station: "東京", minutes: 8 },
                                    nextTrains: [
                                        { depart: "09:03", arrive: "09:21", trainType: "ひかり", trainNo: "505" },
                                    ],
                                },
                                {
                                    mode: "rail",
                                    line: "JR 橫須賀線",
                                    from: "橫濱",
                                    to: "鎌倉",
                                    depart: "09:18",
                                    arrive: "09:42",
                                    minutes: 24,
                                    link: { kind: "transfer", station: "橫濱", minutes: 6 },
                                },
                            ],
                        },
                        subs: [
                            { id: "sub_k1", time: "09:50", name: "高德院大佛", duration: 40, category: "sight" },
                            { id: "sub_k2", name: "長谷寺觀音堂", duration: 30, category: "sight", note: "看海景平台" },
                        ],
                        backups: [
                            { id: "bk_k1", name: "小町通商店街", category: "shop", duration: 60, note: "下雨改逛騎樓商店街" },
                        ],
                    },
                    {
                        id: "enoshima",
                        place: "p_enoshima",
                        travel: {
                            mode: "transit",
                            minutes: 25,
                            key: travelKey("鎌倉大佛・長谷", "江之島展望燈塔"),
                            steps: [
                                { mode: "bus", line: "京急巴士", from: "長谷觀音", to: "江之島入口", minutes: 15 },
                                { mode: "walk", minutes: 10 },
                            ],
                        },
                    },
                    {
                        id: "yokohama",
                        place: "p_yokohama",
                        endPinned: true,
                        end: "15:20",
                        subs: [{ id: "sub_yokohama_1", name: "買伴手禮", duration: 10 }],
                        travel: {
                            mode: "drive",
                            minutes: 35,
                            pinned: true,
                            key: travelKey("江之島展望燈塔", "橫濱紅磚倉庫"),
                        },
                    },
                    {
                        id: "popup_shop",
                        place: "p_popup",
                        delay: 10,
                        duration: 27,
                        travel: {
                            mode: "transit",
                            minutes: 43,
                            key: travelKey("橫濱紅磚倉庫", "原宿快閃市集（待確認位置）"),
                            steps: [
                                { mode: "taxi", from: "橫濱紅磚倉庫", to: "元町・中華街", minutes: 8, note: "車站前招呼站" },
                                {
                                    mode: "train",
                                    line: "東急東橫線",
                                    trainType: "F Liner 特急",
                                    from: "元町・中華街",
                                    to: "澀谷",
                                    minutes: 28,
                                    link: { kind: "transfer", station: "元町・中華街", minutes: 4 },
                                },
                                {
                                    mode: "subway",
                                    line: "東京 Metro 副都心線",
                                    from: "澀谷",
                                    to: "明治神宮前",
                                    minutes: 3,
                                    link: { kind: "direct", station: "澀谷" },
                                },
                            ],
                        },
                    },
                    {
                        id: "shibuya_sky",
                        place: "p_shibuya_sky",
                        start: "16:45",
                        booked: true,
                        hold: 15,
                        duration: 60,
                        leadTime: 0,
                        travel: {
                            mode: "walk",
                            minutes: 10,
                            key: travelKey("原宿快閃市集（待確認位置）", "SHIBUYA SKY 展望台"),
                        },
                    },
                    {
                        id: "free_note",
                        title: "新宿藥妝補貨與整理行李",
                        category: "other",
                        duration: 45,
                        notes: "免稅結帳記得帶護照",
                        travel: {
                            mode: "transit",
                            minutes: 12,
                            key: travelKey("SHIBUYA SKY 展望台", "新宿藥妝補貨與整理行李"),
                            steps: [
                                { mode: "train", line: "JR 山手線", from: "澀谷", to: "新宿", minutes: 7 },
                                { mode: "walk", minutes: 5 },
                            ],
                        },
                    },
                ],
            },
            {
                date: "2027-03-05",
                startTime: "07:00",
                startPlace: "p_hotel_shinjuku",
                items: [
                    {
                        id: "flight",
                        place: "p_nrt",
                        transit: {
                            mode: "flight",
                            show: "depart",
                            number: "JX801",
                            from: "NRT",
                            fromTerminal: "T2",
                            to: "TPE",
                            toTerminal: "T1",
                            departDate: "2027-03-05",
                            departTime: "11:00",
                            arriveTime: "14:30",
                        },
                        start: "11:00",
                        end: "14:30",
                        endTimezone: "Asia/Taipei",
                        duration: 0,
                        leadTime: 150,
                        travel: {
                            mode: "transit",
                            minutes: 90,
                            key: travelKey("新宿東口飯店", "成田機場第 2 航廈"),
                            steps: [
                                { mode: "walk", minutes: 5 },
                                {
                                    mode: "train",
                                    line: "成田特快 N'EX",
                                    trainType: "特急",
                                    trainNo: "N'EX 9",
                                    from: "新宿",
                                    to: "成田機場第 2 航廈",
                                    depart: "07:05",
                                    arrive: "08:25",
                                    minutes: 80,
                                },
                                { mode: "walk", minutes: 5 },
                            ],
                        },
                    },
                ],
            },
        ],
        expenses: [
            {
                id: "e1",
                title: "淺草今半壽喜燒晚餐",
                amount: 18000,
                currency: "JPY",
                paidBy: { m1: 18000 },
                split: { mode: "all", members: ["m1", "m2", "m3"] },
                category: "餐飲",
                day: "2027-03-01",
            },
            {
                id: "e2",
                title: "原宿計程車分攤",
                amount: 3200,
                currency: "JPY",
                paidBy: { m2: 3200 },
                split: { mode: "some", members: ["m1", "m2"] },
                category: "交通",
                day: "2027-03-04",
            },
            {
                id: "e3",
                title: "晴空塔門票與伴手禮",
                currency: "JPY",
                split: { mode: "aa", amounts: { m1: 3100, m2: 3100, m3: 2400 } },
                category: "門票",
                day: "2027-03-01",
            },
            {
                id: "e4",
                title: "橫濱居酒屋（多人付款）",
                amount: 14500,
                currency: "JPY",
                paidBy: { m1: 10000, m3: 4500 },
                split: { mode: "exact", amounts: { m1: 4500, m2: 5000, m3: 4000 }, rest: "proportional" },
                category: "餐飲",
                day: "2027-03-04",
                notes: "多出 1,000 日圓共同小菜按比例分攤",
            },
            {
                id: "e5",
                title: "SHIBUYA SKY 電子票（刷卡）",
                amount: 7500,
                currency: "JPY",
                paidBy: { m3: 7500 },
                split: { mode: "all", members: ["m1", "m2", "m3"] },
                settledAmount: 1620,
                category: "門票",
                day: "2027-03-04",
            },
            {
                id: "e6",
                title: "海外漫遊 eSIM",
                amount: 30,
                currency: "USD",
                paidBy: { m1: 30 },
                split: { mode: "all", members: ["m1", "m2", "m3"] },
                rate: 32.5,
                category: "其他",
                day: "2027-03-01",
            },
            {
                id: "e7",
                title: "桃園機場接送",
                amount: 1200,
                currency: "TWD",
                paidBy: { m2: 1200 },
                split: { mode: "all", members: ["m1", "m2", "m3"] },
                category: "交通",
                day: "2027-03-01",
            },
        ],
        settlement: {
            currency: "TWD",
            byCurrency: false,
            paid: [{ id: "t1", from: "m2", to: "m1", amount: 500, currency: "TWD", date: "2027-03-03" }],
        },
    };
}

function schemaStepsToDesign(steps?: SchemaTravelStep[]): TravelStep[] | undefined {
    if (!steps?.length) return undefined;
    return rollStepTimes(steps).map((s) => {
        const out: TravelStep = { mode: STEP_MODE_TO_ZH[s.mode] ?? "電車" };
        if (s.minutes !== undefined) out.minutes = s.minutes;
        if (s.depart) out.depart = s.depart;
        if (s.arrive) out.arrive = s.arrive;
        if (s.line) out.line = s.line;
        if (s.trainType) out.trainType = s.trainType;
        if (s.trainNo) out.trainNo = s.trainNo;
        if (s.from) out.from = s.from;
        if (s.to) out.to = s.to;
        if (s.note) out.note = s.note;
        if (s.nextTrains?.length) {
            out.nextTrains = s.nextTrains.map((nt) => ({
                ...(nt.depart ? { depart: nt.depart } : {}),
                ...(nt.arrive ? { arrive: nt.arrive } : {}),
                ...(nt.trainType ? { trainType: nt.trainType } : {}),
                ...(nt.trainNo ? { trainNo: nt.trainNo } : {}),
            }));
        }
        if (s.link) {
            out.link = {
                kind: s.link.kind,
                ...(s.link.station ? { station: s.link.station } : {}),
                ...(s.link.minutes !== undefined ? { minutes: s.link.minutes } : {}),
            };
        }
        return out;
    });
}

function designStepsToSchema(steps?: TravelStep[]): SchemaTravelStep[] | undefined {
    if (!steps?.length) return undefined;
    return steps.map((s) => {
        const out: SchemaTravelStep = { mode: ZH_TO_STEP_MODE[s.mode] ?? "train" };
        if (s.minutes !== undefined) out.minutes = Math.max(0, Math.round(s.minutes));
        if (s.depart) out.depart = s.depart;
        if (s.arrive) out.arrive = s.arrive;
        if (s.line) out.line = s.line;
        if (s.trainType) out.trainType = s.trainType;
        if (s.trainNo) out.trainNo = s.trainNo;
        if (s.from) out.from = s.from;
        if (s.to) out.to = s.to;
        if (s.note) out.note = s.note;
        if (s.nextTrains?.length) {
            out.nextTrains = s.nextTrains.map((nt) => ({
                ...(nt.depart ? { depart: nt.depart } : {}),
                ...(nt.arrive ? { arrive: nt.arrive } : {}),
                ...(nt.trainType ? { trainType: nt.trainType } : {}),
                ...(nt.trainNo ? { trainNo: nt.trainNo } : {}),
            }));
        }
        if (s.link) {
            out.link = {
                kind: s.link.kind,
                ...(s.link.station ? { station: s.link.station } : {}),
                ...(s.link.minutes !== undefined ? { minutes: Math.max(0, Math.round(s.link.minutes)) } : {}),
            };
        }
        return out;
    });
}

function tipsToDetailParts(tips?: Tip[]): { tips: Detail["tips"]; more: Detail["more"] } {
    const outTips: Detail["tips"] = [];
    const outMore: Detail["more"] = [];
    for (const t of tips ?? []) {
        if (t.kind === "reminder") outMore.push(["bell", "提醒", t.text]);
        else outTips.push([t.kind, t.text]);
    }
    return { tips: outTips, more: outMore };
}

function buildPlaceDetail(p: SchemaPlace): Detail {
    const cat = [p.category ? CAT_TO_ZH[p.category] : "", p.priority ? PRI_TO_ZH[p.priority] : ""].filter(Boolean).join("・");
    const info: [string, string][] = (p.info ?? []).map((e) => [e.k, e.v]);
    const { tips, more } = tipsToDetailParts(p.tips);
    return { cat, subs: [], info, tips, more };
}

function buildItemDetail(
    it: SchemaItem,
    place: SchemaPlace | undefined,
    originItem: SchemaItem | undefined,
    originPlace: SchemaPlace | undefined,
    catStr: string,
): Detail {
    const subs: Sub[] = (it.subs ?? originItem?.subs ?? []).map((sb) => [
        sb.time ?? "",
        sb.name,
        sb.duration ?? 0,
        sb.note ?? "",
        sb.meet || sb.via ? { meet: sb.meet ?? "", via: sb.via ?? "" } : null,
        sb.category ? CAT_TO_ZH[sb.category] : "",
    ]);
    const backups = (it.backups ?? originItem?.backups ?? []).map((bk): Backup => {
        const cat = bk.category ? CAT_TO_ZH[bk.category] : "";
        const stay = bk.duration ?? 0;
        return cat || stay ? [bk.name, bk.note ?? "", cat, stay] : [bk.name, bk.note ?? ""];
    });
    const rawInfo = it.info ?? place?.info ?? originItem?.info ?? originPlace?.info ?? [];
    const info: [string, string][] = rawInfo.map((e) => [e.k, e.v]);
    const rawTips = it.tips ?? place?.tips ?? originItem?.tips ?? originPlace?.tips ?? [];
    const { tips, more } = tipsToDetailParts(rawTips);
    for (const rem of it.reminders ?? []) {
        more.push(["bell", "提醒", rem.text]);
    }
    return { cat: catStr, subs, info, tips, more, ...(backups.length ? { backups } : {}) };
}

/** 將儲存的交通資料轉成畫面格式。沒有時間時（0 分鐘）沒有 info；查不到路線時 info 的 minutes 是 0。 */
export function schemaTravelToDesign(
    travel: SchemaTravel,
): { info?: TravelInfo; meta?: TravelMeta; legs?: Leg[]; modeZh: TravelMode } {
    const modeZh = TRAVEL_MODE_TO_ZH[travel.mode] ?? "大眾運輸";
    const isUnavailable = !travel.pinned && (travel.source === "unavailable" || !!travel.reason);
    if (isUnavailable) {
        return {
            info: { mode: modeZh, minutes: 0 },
            meta: {
                source: "unavailable",
                ...(travel.reason ? { reason: travel.reason } : {}),
            },
            legs: undefined,
            modeZh,
        };
    }
    const steps = schemaStepsToDesign(travel.steps);
    const min = steps?.length ? calcStepsTotalMinutes(steps) : (travel.minutes ?? 0);
    const src = !travel.pinned ? travel.source : undefined;
    const meta: TravelMeta | undefined =
        travel.depart || travel.arrive || steps?.length || src
            ? {
                  ...(travel.depart ? { depart: travel.depart } : {}),
                  ...(travel.arrive ? { arrive: rollPastMidnight(travel.depart ?? "", travel.arrive) } : {}),
                  ...(steps?.length ? { steps } : {}),
                  ...(src ? { source: src } : {}),
              }
            : undefined;
    const info = min > 0 ? { mode: modeZh, minutes: min, ...(travel.depart ? { depart: travel.depart } : {}) } : undefined;
    const legs = buildTravelLegs(modeZh, min, meta);
    return { info, meta, legs, modeZh };
}

function resolvePlaceName(it: SchemaItem, placeById: Map<string, SchemaPlace>): string {
    if (it.transit) {
        const pName = it.place ? placeById.get(it.place)?.name : undefined;
        const tn = transitDisplayName(it.transit, pName || it.title);
        if (tn) return tn;
    }
    if (it.place && placeById.has(it.place)) return placeById.get(it.place)!.name;
    return (it.title || "").replace(/^(入住|退房) /, "") || it.id;
}

function resolveDisplayName(it: SchemaItem, placeById: Map<string, SchemaPlace>): string {
    const pName = it.place ? placeById.get(it.place)?.name : undefined;
    if (it.kind === "checkin") return `入住 ${it.title || pName || ""}`.trim();
    if (it.kind === "checkout") return `退房 ${it.title || pName || ""}`.trim();
    if (it.transit) return transitDisplayName(it.transit, it.title || pName) || "（未命名）";
    return it.title || pName || "（未命名）";
}

function resolveDayStart(doc: TripDoc, day: SchemaDay, di: number, placeById: Map<string, SchemaPlace>): { time: string; name: string; placeId?: string } | undefined {
    const stay = doc.stays.find((s) => s.checkIn.date < day.date && s.checkOut.date >= day.date);
    const startPlace = (day.startPlace ? placeById.get(day.startPlace) : undefined) ?? (stay ? placeById.get(stay.place) : undefined);
    const name = day.startName || startPlace?.name || "";
    if (!name && !day.startTime) return undefined;
    const time =
        day.startTime ||
        (stay && stay.checkOut.date === day.date ? stay.plannedCheckOut || stay.checkOut.time : undefined) ||
        (di > 0 || stay ? doc.trip.dayStart || "09:00" : "");
    if (!name || !time) return undefined;
    return { time, name, ...(startPlace?.id ? { placeId: startPlace.id } : {}) };
}

function resolveBackTarget(doc: TripDoc, day: SchemaDay, di: number, placeById: Map<string, SchemaPlace>): { name: string; placeId?: string } | undefined {
    if (day.back) {
        if (day.back.name) {
            return {
                name: day.back.name,
                ...(day.back.place && placeById.has(day.back.place) ? { placeId: day.back.place } : {}),
            };
        }
        if (day.back.place && placeById.has(day.back.place)) {
            const p = placeById.get(day.back.place)!;
            return { name: p.name, placeId: p.id };
        }
        if (day.back.stay) {
            const st = doc.stays.find((s) => s.id === day.back!.stay);
            if (st && placeById.has(st.place)) {
                const p = placeById.get(st.place)!;
                return { name: p.name, placeId: p.id };
            }
        }
    }
    if (di === doc.days.length - 1) return undefined;
    const nightStay = doc.stays.find((s) => s.checkIn.date <= day.date && s.checkOut.date > day.date);
    const np = nightStay ? placeById.get(nightStay.place) : undefined;
    return np ? { name: np.name, placeId: np.id } : undefined;
}

/** 行程真正結束的時間（包括結束後的附屬行程）；沒有結束時間時用開始時間 */
export const endOfViewItem = (it: {
    end?: string;
    time?: string;
    arriveTime?: string;
    transit?: Item["transit"];
    projected?: boolean;
    crossDayNote?: string;
    clear?: Item["clear"];
    delayMin?: number;
}): string => {
    const base =
        it.transit?.show === "both" && !it.projected && !it.crossDayNote && it.arriveTime
            ? it.arriveTime
            : it.end || it.time || "";
    const shifted = base && it.delayMin ? addMin(base, it.delayMin) : base;
    return it.clear && shifted ? addMin(shifted, it.clear.minutes) : shifted;
};

export interface PendingEdge {
    di: number;
    id: string;
    from: string;
    to: string;
    key: string;
    fromPlaceId?: string;
    toPlaceId?: string;
    fromItemId?: string;
    fromDayIndex?: number;
    toItemId?: string;
    mode?: SchemaTravelMode;
    departTime?: string;
}

export interface DesignView {
    trip: { title: string; range: string };
    members: { id: string; name: string; color: string }[];
    days: Day[];
    pool: Row[];
    placeDetails: Record<string, Detail>;
    pendingEdges: PendingEdge[];
}

/** 從已存檔的 TripDoc 提取所有自動計算交通結果，預先填入記憶體快取。 */
export function seedTravelCacheFromDoc(doc: TripDoc): Record<string, TravelInfo> {
    const out: Record<string, TravelInfo> = {};
    for (const d of doc.days) {
        for (const t of [...d.items.map((it) => it.travel), d.back?.travel]) {
            if (!t || t.pinned || !t.key || t.minutes === undefined || t.minutes <= 0) continue;
            const { info } = schemaTravelToDesign(t);
            if (!info) continue;
            out[t.key] = info;
            // 較早的資料和範例的鍵值沒有交通方式：同時用有方式的鍵值存一份，查詢時才找得到
            if (t.mode !== "transit" && !t.key.includes("|")) out[`${t.key}|${t.mode}`] = info;
        }
    }
    return out;
}

const DEFAULT_MEMBER_COLORS = ["#8575bf", "#76b1c0", "#e5484d", "#30a46c", "#f76b15", "#12a594"];

/** 將一份 TripDoc 轉換成電腦／手機共用介面所需的所有檢視資料與計算結果。 */
export function docToDesignView(
    doc: TripDoc,
    opts: {
        travelCache?: Record<string, TravelInfo>;
        travelPending?: Record<string, boolean>;
        /** 每一段路上次用的交通方式：儲存的交通不是這一段路時使用 */
        travelModes?: TravelModes;
        sim?: boolean;
    } = {},
): DesignView {
    const travelCache = opts.travelCache ?? {};
    const travelPending = opts.travelPending ?? {};
    const travelModes = opts.travelModes ?? {};
    const sim = !!opts.sim;

    const placeById = new Map(doc.places.map((p) => [p.id, p]));
    const itemById = new Map<string, SchemaItem>();
    for (const d of doc.days) for (const it of d.items) itemById.set(it.id, it);

    const placeDetails: Record<string, Detail> = {};
    for (const p of doc.places) {
        placeDetails[p.name] = buildPlaceDetail(p);
    }

    const pendingEdges: PendingEdge[] = [];

    // Pass 1：蒐集跨日「出發與抵達都顯示」班次的抵達投影
    const projectedByDay = new Map<number, { ownerDay: number; rawItem: SchemaItem }[]>();
    doc.days.forEach((d, depDi) => {
        for (const rawItem of d.items) {
            const tr = rawItem.transit;
            if (!tr || tr.show !== "both" || !tr.arriveDate || tr.arriveDate === d.date) continue;
            const arrDi = doc.days.findIndex((x) => x.date === tr.arriveDate);
            if (arrDi < 0 || arrDi === depDi) continue;
            const list = projectedByDay.get(arrDi) ?? [];
            list.push({ ownerDay: depDi, rawItem });
            projectedByDay.set(arrDi, list);
        }
    });

    const days: Day[] = doc.days.map((d, di) => {
        const dayN = `D${di + 1}`;
        const effStart = resolveDayStart(doc, d, di, placeById);
        const backTarget = resolveBackTarget(doc, d, di, placeById);
        const backName = backTarget?.name;
        const isLastDay = di === doc.days.length - 1;
        const checkout = !!effStart && (isLastDay || !backName || backName !== effStart.name);

        let prevEnd = effStart ? addMin(effStart.time, checkout ? 15 : 0) : "";
        let prevPlace = effStart?.name ?? "";
        let prevPlaceId = effStart?.placeId ?? "";
        let prevId = "";
        let prevDayIndex: number | undefined = undefined;
        let dirtyTime = false;

        const projectedItems: Item[] = (projectedByDay.get(di) ?? []).map(({ ownerDay, rawItem }) => {
            const tr = rawItem.transit!;
            const meta = TRANSIT_META[tr.mode];
            const ownerDayDoc = doc.days[ownerDay];
            const arrPlace = tr.toPlace ? placeById.get(tr.toPlace) : undefined;
            const fallbackPlace = arrPlace ?? (rawItem.place ? placeById.get(rawItem.place) : undefined);
            const arrName = transitDisplayName(tr, rawItem.title || arrPlace?.name, "arrive") || "（未命名）";
            const depName = transitDisplayName(tr, rawItem.title, "depart") || "";
            const arrTime = tr.arriveTime || rawItem.end || "00:00";
            const depTime = tr.departTime || rawItem.start || "";
            const depDateStr = tr.departDate || ownerDayDoc.date;
            const crossDayNote = [shortMonthDay(depDateStr), depTime, meta.departAction].filter(Boolean).join(" ");
            const transitDur = transitDurationMin(
                tr,
                ownerDayDoc.date,
                ownerDayDoc.timezone || doc.trip.timezone,
                rawItem.start,
                rawItem.end,
            );
            const clear = meta.hasClear ? clearOf(rawItem.clear?.name || meta.clearName, rawItem.clear?.minutes) : undefined;
            const originItem = rawItem.origin ? itemById.get(rawItem.origin) : undefined;
            const originPlace = originItem?.place ? placeById.get(originItem.place) : undefined;
            const detail = buildItemDetail(rawItem, fallbackPlace, originItem, originPlace, "交通");
            const uiItem: Item = {
                id: rawItem.id,
                time: arrTime,
                end: "",
                name: arrName,
                place: arrName,
                fixed: true,
                transit: tr,
                projected: true,
                ownerDay,
                departName: depName,
                arriveName: arrName,
                departTime: depTime,
                arriveTime: arrTime,
                ...(transitDur !== undefined && transitDur >= 0 ? { transitDurationMin: transitDur } : {}),
                crossDayNote,
                ...(tr.fromPlace ? { fromPlaceId: tr.fromPlace } : {}),
                ...(tr.toPlace ? { toPlaceId: tr.toPlace } : {}),
                ...(rawItem.delay ? { delayMin: rawItem.delay } : {}),
                ...(clear ? { clear } : {}),
                cat: "交通",
                detail,
            };
            const nextCursor = endOfViewItem(uiItem);
            if (nextCursor) prevEnd = nextCursor;
            prevPlace = arrName;
            prevPlaceId = tr.toPlace ?? "";
            prevId = rawItem.id;
            prevDayIndex = ownerDay;
            return uiItem;
        });

        const ownItems: Item[] = d.items.map((rawItem) => {
            const place = rawItem.place ? placeById.get(rawItem.place) : undefined;
            const originItem = rawItem.origin ? itemById.get(rawItem.origin) : undefined;
            const originPlace = originItem?.place ? placeById.get(originItem.place) : undefined;

            const tr = rawItem.transit;
            const isTransit = !!tr;
            const isStayItem = !!rawItem.kind;
            const trMeta = tr ? TRANSIT_META[tr.mode] : undefined;
            const isDep = !!tr && transitHasDepart(tr);
            const isArr = !!tr && transitHasArrive(tr);
            const isBoth = tr?.show === "both";
            const isCrossDay = !!isBoth && !!tr?.arriveDate && tr.arriveDate !== d.date;
            const sameDayBoth = !!isBoth && !isCrossDay;

            const depPlaceObj = tr?.fromPlace ? placeById.get(tr.fromPlace) : undefined;
            const arrPlaceObj = tr?.toPlace ? placeById.get(tr.toPlace) : undefined;
            const depName = tr ? transitDisplayName(tr, rawItem.title || depPlaceObj?.name || (tr.show !== "both" ? place?.name : undefined), "depart") || "（未命名）" : "";
            const arrName = tr ? transitDisplayName(tr, rawItem.title || arrPlaceObj?.name || (tr.show !== "both" ? place?.name : undefined), "arrive") || "（未命名）" : "";
            const name = tr
                ? sameDayBoth
                    ? transitDisplayName(tr, rawItem.title || place?.name, "both") || "（未命名）"
                    : isDep
                      ? depName
                      : arrName
                : resolveDisplayName(rawItem, placeById);
            const placeStr = tr
                ? isDep
                    ? depName
                    : arrName
                : resolvePlaceName(rawItem, placeById);
            const toPlaceIdForEdge = tr
                ? isDep
                    ? (tr.fromPlace ?? (!isBoth ? rawItem.place : undefined))
                    : (tr.toPlace ?? rawItem.place)
                : rawItem.place;

            const effCat = categoryOf(rawItem, originItem, place);
            const effPri = priorityOf(rawItem, originItem, place);
            const catStr = isTransit
                ? "交通"
                : isStayItem
                  ? "住宿"
                  : [effCat ? CAT_TO_ZH[effCat] : "", effPri ? PRI_TO_ZH[effPri] : ""].filter(Boolean).join("・");

            const waitMin = isTransit || isStayItem ? 0 : waitOf([rawItem, originItem], place);
            const leadMin = isDep ? beforeMinutes(rawItem, originItem, depPlaceObj ?? place) : 0;
            const durVal = rawItem.duration !== undefined ? rawItem.duration : (originItem?.duration ?? place?.duration ?? (isStayItem ? 15 : isTransit ? 0 : 60));

            // 計算這一段交通：沒有前一地點或同一地點時為空；手動 pinned 維持原樣並在換站時標示提示；自動交通依序讀儲值、快取或非同步查詢
            const st = rawItem.travel;
            const baseKey = prevPlace && placeStr && prevPlace !== placeStr ? travelKey(prevPlace, placeStr) : "";
            const stMatchesEdge =
                !!st &&
                !st.pinned &&
                (!st.key || st.key === baseKey || (!!baseKey && st.key === modeTravelKey(prevPlace, placeStr, st.mode)));
            const effMode: SchemaTravelMode = st && (st.pinned || stMatchesEdge) ? st.mode : lastTravelMode(travelModes, di, baseKey);
            const edgeKey = baseKey ? modeTravelKey(prevPlace, placeStr, effMode) : "";
            let travel: TravelInfo | undefined;
            let travelMeta: TravelMeta | undefined;
            let legs: Leg[] | undefined;
            let travelPinned = false;
            let travelKept = "";
            let travelLoading = false;

            if (!edgeKey) {
                if (st?.pinned && st.key && prevPlace) {
                    const fmt = schemaTravelToDesign(st);
                    travel = fmt.info;
                    travelMeta = fmt.meta;
                    legs = fmt.legs;
                    travelPinned = true;
                    const hintKey = `${dayN}:${rawItem.id}:${prevId}`;
                    travelKept = st.kept === hintKey ? "" : hintKey;
                }
            } else if (st?.pinned) {
                const fmt = schemaTravelToDesign(st);
                travel = fmt.info;
                travelMeta = fmt.meta;
                legs = fmt.legs;
                travelPinned = true;
                if (st.key && st.key !== edgeKey && st.key !== baseKey) {
                    const hintKey = `${dayN}:${rawItem.id}:${prevId}`;
                    travelKept = st.kept === hintKey ? "" : hintKey;
                }
            } else if (st && (st.minutes !== undefined || st.source === "unavailable" || !!st.reason) && (st.key === edgeKey || st.key === baseKey)) {
                const fmt = schemaTravelToDesign(st);
                travel = fmt.info;
                travelMeta = fmt.meta;
                legs = fmt.legs;
            } else if (sim) {
                const cached = travelCache[edgeKey] ?? (effMode === "transit" ? travelCache[baseKey] : undefined);
                travel = cached ?? { mode: TRAVEL_MODE_TO_ZH[effMode], minutes: 0 };
            } else {
                pendingEdges.push({
                    di,
                    id: rawItem.id,
                    from: prevPlace,
                    to: placeStr,
                    key: edgeKey,
                    ...(prevPlaceId ? { fromPlaceId: prevPlaceId } : {}),
                    ...(toPlaceIdForEdge ? { toPlaceId: toPlaceIdForEdge } : {}),
                    ...(prevId ? { fromItemId: prevId } : {}),
                    ...(prevDayIndex !== undefined ? { fromDayIndex: prevDayIndex } : {}),
                    toItemId: rawItem.id,
                    mode: effMode,
                    ...(prevEnd ? { departTime: prevEnd } : {}),
                });
                const cached = travelCache[edgeKey] ?? (effMode === "transit" ? travelCache[baseKey] : undefined);
                if (cached) {
                    travel = cached;
                } else if (travelPending[edgeKey]) {
                    travelLoading = true;
                } else {
                    travel = st && st.minutes !== undefined && !st.key ? schemaTravelToDesign(st).info : { mode: TRAVEL_MODE_TO_ZH[effMode], minutes: 0 };
                }
            }

            const trMin = travel?.minutes ?? 0;
            const fixed = !!rawItem.booked || tr?.show === "arrive";
            const pinned = !fixed && (!!rawItem.start || isDep);
            const isFixedTime = fixed || pinned;

            let time = rawItem.start ?? "";
            let end = rawItem.end ?? "";
            let endPinned = !!rawItem.endPinned;
            let warn: string | undefined;
            let timeLoading = false;
            let effDur = durVal;

            const departTimeVal = tr ? (tr.departTime || rawItem.start || "") : "";
            const arriveTimeVal = tr ? (tr.arriveTime || rawItem.end || "") : "";
            const transitDur = isBoth
                ? transitDurationMin(tr!, d.date, d.timezone || doc.trip.timezone, rawItem.start, rawItem.end)
                : undefined;
            const crossDayNote =
                isCrossDay && tr && trMeta
                    ? [shortMonthDay(tr.arriveDate), arriveTimeVal, trMeta.arriveAction].filter(Boolean).join(" ")
                    : undefined;

            if (tr?.show === "arrive") {
                time = arriveTimeVal || rawItem.start || "12:00";
                end = "";
                endPinned = false;
                dirtyTime = false;
            } else if (isFixedTime) {
                time = tr ? (departTimeVal || rawItem.start || "09:00") : (rawItem.start ?? "09:00");
                if (isTransit) {
                    end = "";
                    endPinned = false;
                } else if (endPinned && end) {
                    effDur = Math.max(0, toMin(end) - toMin(time));
                } else {
                    end = effDur > 0 ? addMin(time, effDur) : "";
                }
                if (travelLoading || dirtyTime) {
                    warn = undefined;
                } else if (prevEnd) {
                    // 出發的班次延誤時，提前抵達時間跟著延後
                    const delay = isTransit ? (rawItem.delay ?? 0) : 0;
                    const by = toMin(prevEnd) + trMin + waitMin + leadMin - toMin(time) - delay;
                    if (by > 0) warn = "+" + by;
                }
                dirtyTime = false;
            } else if (travelLoading || dirtyTime) {
                dirtyTime = true;
                timeLoading = true;
                warn = undefined;
            } else {
                const startT = prevEnd ? addMin(prevEnd, trMin + waitMin + leadMin) : rawItem.start || doc.trip.dayStart || "09:00";
                time = startT;
                if (endPinned && end) {
                    const stay = toMin(end) - toMin(startT);
                    if (stay < 0) {
                        end = startT;
                        effDur = 0;
                        warn = "+" + -stay;
                    } else {
                        effDur = stay;
                    }
                } else {
                    end = effDur > 0 ? addMin(startT, effDur) : "";
                    if (rawItem.delay && rawItem.delay > 0) warn = "+" + rawItem.delay;
                }
            }

            const regular = !isTransit && !isStayItem;
            const clear = tr
                ? isArr && !isCrossDay && trMeta?.hasClear
                    ? clearOf(rawItem.clear?.name || trMeta.clearName, rawItem.clear?.minutes)
                    : undefined
                : clearOf(rawItem.clear?.name, rawItem.clear?.minutes);
            const detail = buildItemDetail(rawItem, place, originItem, originPlace, catStr);

            const uiItem: Item = {
                id: rawItem.id,
                time,
                end,
                name,
                place: placeStr,
                ...(regular && waitMin > 0 ? { queueMin: waitMin } : {}),
                ...(regular && effDur > 0 ? { stayMin: effDur } : {}),
                fixed,
                ...(pinned ? { pinned: true } : {}),
                ...(endPinned ? { endPinned: true } : {}),
                ...(travelPinned ? { travelPinned: true } : {}),
                ...(travelKept ? { travelKept } : {}),
                ...(rawItem.hold !== undefined ? { hold: rawItem.hold } : {}),
                ...(travel ? { travel } : {}),
                ...(travelMeta ? { travelMeta } : {}),
                ...(legs ? { legs } : {}),
                ...(warn ? { warn } : {}),
                ...(rawItem.kind ? { stayKind: rawItem.kind } : {}),
                ...(tr ? { transit: tr } : {}),
                ...(tr && isDep ? { departName: depName, departTime: departTimeVal || time } : {}),
                ...(tr && isArr ? { arriveName: arrName, arriveTime: arriveTimeVal || (tr.show === "arrive" ? time : "") } : {}),
                ...(transitDur !== undefined && transitDur >= 0 ? { transitDurationMin: transitDur } : {}),
                ...(crossDayNote ? { crossDayNote } : {}),
                ...(tr?.fromPlace ? { fromPlaceId: tr.fromPlace } : {}),
                ...(tr?.toPlace ? { toPlaceId: tr.toPlace } : {}),
                ...(isTransit && rawItem.delay ? { delayMin: rawItem.delay } : {}),
                ...(clear ? { clear } : {}),
                ...(leadMin > 0 ? { leadMin } : {}),
                ...(catStr ? { cat: catStr } : {}),
                ...(rawItem.origin ? { origin: rawItem.origin } : {}),
                ...(travelLoading ? { travelLoading: true } : {}),
                ...(timeLoading ? { timeLoading: true } : {}),
                detail,
            };

            const nextCursor = endOfViewItem(uiItem);
            if (!timeLoading && nextCursor) prevEnd = nextCursor;
            prevPlace = sameDayBoth ? arrName : placeStr;
            prevPlaceId = sameDayBoth
                ? (tr?.toPlace ?? "")
                : isDep && tr
                  ? (tr.fromPlace ?? (!isBoth ? rawItem.place ?? "" : ""))
                  : isArr && tr
                    ? (tr.toPlace ?? rawItem.place ?? "")
                    : (rawItem.place ?? "");
            prevId = rawItem.id;
            prevDayIndex = di;
            return uiItem;
        });

        const outItems: Item[] = [...projectedItems, ...ownItems];

        // 計算這天晚上回飯店的交通與時間摘要
        const last = outItems[outItems.length - 1];
        const rawLastItem = ownItems.length
            ? d.items[d.items.length - 1]
            : projectedByDay.get(di)?.at(-1)?.rawItem;
        const lastFromDayIndex = ownItems.length ? di : projectedByDay.get(di)?.at(-1)?.ownerDay;
        const lastEnd = last ? endOfViewItem(last) : "";
        let backObj: Day["back"];
        let backLoading = false;
        let backTimeLoading = false;
        let backArrive = "";

        if (backName) {
            const bt = d.back?.travel;
            const lastPlaceStr = last?.transit && transitHasArrive(last.transit) && !last.crossDayNote ? (last.arriveName || last.place) : last?.place;
            const baseBackKey = last && lastPlaceStr && lastPlaceStr !== backName ? travelKey(lastPlaceStr, backName) : "";
            const btMatchesEdge =
                !!bt &&
                !bt.pinned &&
                (!bt.key || bt.key === baseBackKey || (!!baseBackKey && bt.key === modeTravelKey(lastPlaceStr!, backName, bt.mode)));
            const backMode: SchemaTravelMode = bt && (bt.pinned || btMatchesEdge) ? bt.mode : lastTravelMode(travelModes, di, baseBackKey);
            const modeLabel = TRAVEL_MODE_TO_ZH[backMode];
            const backEdge = baseBackKey ? modeTravelKey(lastPlaceStr!, backName, backMode) : "";

            if (bt?.pinned) {
                const fmt = schemaTravelToDesign(bt);
                const min = bt.steps?.length ? calcStepsTotalMinutes(schemaStepsToDesign(bt.steps)!) : (bt.minutes ?? 0);
                const hintKey = `${dayN}:hotel-pm:${last?.id ?? ""}`;
                const travelKept = bt.key && backEdge && bt.key !== backEdge && bt.key !== baseBackKey && bt.kept !== hintKey ? hintKey : "";
                backObj = {
                    name: backName,
                    mode: fmt.modeZh,
                    min,
                    travelPinned: true,
                    ...(fmt.meta ? { travelMeta: fmt.meta } : {}),
                    ...(fmt.legs ? { legs: fmt.legs } : {}),
                    ...(travelKept ? { travelKept } : {}),
                };
                if (last?.timeLoading || !lastEnd) backTimeLoading = true;
                else backArrive = addMin(lastEnd, min);
            } else if (backEdge && bt && (bt.minutes !== undefined || bt.source === "unavailable" || !!bt.reason) && (bt.key === backEdge || bt.key === baseBackKey)) {
                const fmt = schemaTravelToDesign(bt);
                backObj = {
                    name: backName,
                    mode: fmt.modeZh,
                    ...(bt.minutes !== undefined ? { min: bt.minutes } : {}),
                    ...(fmt.meta ? { travelMeta: fmt.meta } : {}),
                    ...(fmt.legs ? { legs: fmt.legs } : {}),
                };
                if (last?.timeLoading || !lastEnd) backTimeLoading = true;
                else backArrive = bt.minutes !== undefined ? addMin(lastEnd, bt.minutes) : lastEnd;
            } else if (backEdge) {
                const cached = travelCache[backEdge] ?? (backMode === "transit" ? travelCache[baseBackKey] : undefined);
                if (sim) {
                    if (cached) {
                        const { mode, minutes: tr } = cached;
                        if (tr <= 0) {
                            backObj = { name: backName, mode, travelMeta: { source: "unavailable" } };
                            if (lastEnd) backArrive = lastEnd;
                        } else {
                            backObj = { name: backName, mode, min: tr };
                            if (lastEnd) backArrive = addMin(lastEnd, tr);
                        }
                    } else {
                        backObj = { name: backName, mode: modeLabel, travelMeta: { source: "unavailable" } };
                        if (lastEnd) backArrive = lastEnd;
                    }
                } else {
                    const lastFromPlaceId = last?.transit
                        ? last.transit.show === "both" && !last.crossDayNote
                            ? last.toPlaceId
                            : last.projected || last.transit.show === "arrive"
                              ? (last.toPlaceId ?? rawLastItem?.place)
                              : (last.fromPlaceId ?? rawLastItem?.place)
                        : rawLastItem?.place;
                    pendingEdges.push({
                        di,
                        id: "hotel-pm",
                        from: lastPlaceStr!,
                        to: backName,
                        key: backEdge,
                        ...(lastFromPlaceId ? { fromPlaceId: lastFromPlaceId } : {}),
                        ...(backTarget?.placeId ? { toPlaceId: backTarget.placeId } : {}),
                        ...(rawLastItem?.id ? { fromItemId: rawLastItem.id } : {}),
                        ...(lastFromDayIndex !== undefined ? { fromDayIndex: lastFromDayIndex } : {}),
                        mode: backMode,
                        ...(lastEnd ? { departTime: lastEnd } : {}),
                    });
                    if (cached) {
                        const { mode, minutes: tr } = cached;
                        if (tr <= 0) {
                            backObj = { name: backName, mode, travelMeta: { source: "unavailable" } };
                            if (last?.timeLoading || !lastEnd) backTimeLoading = true;
                            else backArrive = lastEnd;
                        } else {
                            backObj = { name: backName, mode, min: tr };
                            if (last?.timeLoading || !lastEnd) backTimeLoading = true;
                            else backArrive = addMin(lastEnd, tr);
                        }
                    } else if (travelPending[backEdge]) {
                        backLoading = true;
                        backTimeLoading = true;
                        backObj = { name: backName, mode: modeLabel };
                    } else if (last?.timeLoading || !lastEnd) {
                        backTimeLoading = true;
                        backObj = { name: backName, mode: modeLabel, travelMeta: { source: "unavailable" } };
                    } else {
                        backObj = { name: backName, mode: modeLabel, travelMeta: { source: "unavailable" } };
                        backArrive = lastEnd;
                    }
                }
            } else {
                backObj = { name: backName, mode: modeLabel };
                if (lastEnd) backArrive = lastEnd;
            }
        }

        const depart = effStart ? addMin(effStart.time, checkout ? 15 : 0) : (outItems[0]?.time && addMin(outItems[0].time, outItems[0].delayMin ?? 0)) || d.startTime || doc.trip.dayStart || "09:00";
        const regularCount = outItems.filter((x) => !x.name.startsWith("入住") && !x.name.startsWith("退房")).length;

        return {
            n: dayN,
            label: formatDayLabel(d.date),
            count: regularCount,
            depart,
            ...(isLastDay || !backObj ? {} : { backTime: backArrive || depart }),
            ...(effStart ? { start: effStart } : {}),
            ...(backObj ? { back: backObj } : {}),
            ...(backLoading ? { backLoading: true } : {}),
            ...(backTimeLoading ? { backTimeLoading: true } : {}),
            items: outItems,
        };
    });

    const poolRows: Row[] = doc.pool.map((entry) => {
        const p = entry.place ? placeById.get(entry.place) : undefined;
        const name = entry.name ?? p?.name ?? "（未命名）";
        const effCat = categoryOf(entry, p);
        const effPri = priorityOf(entry, p);
        const cat = effCat ? CAT_TO_ZH[effCat] : "";
        const pri = effPri ? PRI_TO_ZH[effPri] : "";
        const dur = entry.duration ?? p?.duration;
        const queue = waitOf([entry], p);
        return poolRow(entry.id, [name, cat, pri, dur ?? 0, queue]);
    });

    return {
        trip: { title: doc.trip.title, range: formatTripRange(doc.trip.start, doc.trip.end) },
        members: doc.members.map((m, i) => ({ id: m.id, name: m.name, color: m.color ?? DEFAULT_MEMBER_COLORS[i % DEFAULT_MEMBER_COLORS.length] })),
        days,
        pool: poolRows,
        placeDetails,
        pendingEdges,
    };
}

/** 表單的子行程、備案沒有 id 和地點：同名的是原本那一筆，兩個都留著；改了名稱的只留 id；新增的給新的 id */
function keepPartRefs<T extends { id: string; name: string; place?: string }>(rows: T[], old: T[], prefix: string): T[] {
    const left = new Set(old.keys());
    const from: (T | undefined)[] = rows.map(() => undefined);
    const match = (find: (row: T, i: number) => number | undefined) =>
        rows.forEach((row, i) => {
            const at = from[i] ? undefined : find(row, i);
            if (at !== undefined && left.delete(at)) from[i] = old[at];
        });
    const same = (row: T, at: number) => left.has(at) && old[at].name.trim() === row.name;
    match((row, i) => (same(row, i) ? i : undefined));
    match((row) => [...left].find((at) => same(row, at)));
    match((_, i) => i);
    const used = new Set(from.map((x) => x?.id));
    return rows.map((row, i) => {
        const prev = from[i];
        if (prev) return { ...row, id: prev.id, ...(prev.place && prev.name.trim() === row.name ? { place: prev.place } : {}) };
        let n = i + 1;
        while (used.has(`${prefix}_${n}`)) n++;
        used.add(`${prefix}_${n}`);
        return { ...row, id: `${prefix}_${n}` };
    });
}

/** 將編輯詳情區的子項目與備註、資訊轉成 schemaVersion 2 欄位。old 是修改前的子行程和備案。 */
export function editorPartsToSchema(res: {
    subs?: ItemEditorResult["subs"];
    backups?: ItemEditorResult["backups"];
    info?: ItemEditorResult["info"];
    notes?: ItemEditorResult["notes"];
}, old: Pick<SchemaItem, "subs" | "backups"> = {}): {
    subs?: SubItem[];
    backups?: BackupItem[];
    info?: InfoEntry[];
    tips?: Tip[];
} {
    const subs: SubItem[] = (res.subs ?? [])
        .map((s) => {
            const name = s.name.trim();
            if (!name) return null;
            const time = parseTimeMin(s.time.trim()) !== null ? s.time.trim() : undefined;
            const cat = ZH_TO_CAT[s.category.trim()];
            const meet = s.meet.trim();
            const via = s.via.trim();
            const note = s.note.trim();
            const out: SubItem = { id: "", name };
            if (time) out.time = time;
            if (s.stay > 0) out.duration = s.stay;
            if (cat) out.category = cat;
            if (meet) out.meet = meet;
            if (via) out.via = via;
            if (note) out.note = note;
            return out;
        })
        .filter((x): x is SubItem => x !== null);

    const backups: BackupItem[] = (res.backups ?? [])
        .map((b) => {
            const name = b.name.trim();
            if (!name) return null;
            const cat = b.category ? ZH_TO_CAT[b.category.trim()] : undefined;
            const note = b.note.trim();
            const out: BackupItem = { id: "", name };
            if (cat) out.category = cat;
            if (b.stay) out.duration = b.stay;
            if (note) out.note = note;
            return out;
        })
        .filter((x): x is BackupItem => x !== null);

    const info: InfoEntry[] = (res.info ?? [])
        .map((f) => ({ k: f.k.trim() || "其他", v: f.v.trim() }))
        .filter((f) => !!f.v);

    const tips: Tip[] = (res.notes ?? [])
        .map((n): Tip | null => {
            const text = n.text.trim();
            if (!text) return null;
            const kind: Tip["kind"] = n.kind === "remind" ? "reminder" : n.kind;
            return { kind, text };
        })
        .filter((x): x is Tip => x !== null);

    return { subs: keepPartRefs(subs, old.subs ?? [], "sub"), backups: keepPartRefs(backups, old.backups ?? [], "bk"), info, tips };
}

/** 將 ItemEditor 送出的結果轉成可套用至 SchemaItem（以 null 表示清除該欄位）的更新補丁。 */
export function itemResultToDocPatch(
    existing: SchemaItem | null,
    resolvedPlaceName: string,
    res: ItemEditorResult,
    effStart: string,
): Record<string, unknown> {
    const cleanName = res.name.trim();
    const parts = editorPartsToSchema(res, existing ?? {});

    if (res.transit) {
        const tr = cleanTransit(res.transit)!;
        const meta = TRANSIT_META[tr.mode];
        const hasDep = transitHasDepart(tr);
        const hasArr = transitHasArrive(tr);
        const start = hasDep
            ? tr.departTime || (parseTimeMin(res.start) !== null ? res.start : existing?.start || "18:00")
            : tr.arriveTime || (parseTimeMin(res.start) !== null ? res.start : existing?.start || "12:00");
        const end = tr.show === "both" ? tr.arriveTime || null : tr.show === "depart" ? tr.arriveTime || null : null;
        const hasLocalName = tr.show === "depart" ? !!tr.from : tr.show === "arrive" ? !!tr.to : !!(tr.from || tr.to);
        return {
            title: hasLocalName ? null : cleanName || resolvedPlaceName || null,
            transit: tr,
            start,
            end,
            endPinned: null,
            endTimezone: tr.show === "both" ? null : existing?.endTimezone ?? null,
            booked: tr.show === "arrive" ? true : null,
            hold: null,
            // 延誤在另外的彈窗輸入（setDelay），編輯時保留
            ...(existing?.transit ? {} : { delay: null }),
            duration: 0,
            queue: null,
            leadTime: hasDep ? (res.lead && res.lead > 0 ? Math.round(res.lead) : 0) : 0,
            clear:
                hasArr && meta.hasClear && res.clearMin && res.clearMin > 0
                    ? { name: (res.clearName || meta.clearName || "入關").trim() || meta.clearName || "入關", minutes: Math.round(res.clearMin) }
                    : null,
            category: "transport",
            priority: null,
            noCategory: null,
            noPriority: null,
            info: parts.info ?? [],
            tips: parts.tips ?? [],
            reminders: null,
        };
    }

    const hasStart = parseTimeMin(res.start) !== null;
    const booked = hasStart && res.booked;
    const hold = booked ? (res.hold !== undefined && res.hold >= 0 ? Math.round(res.hold) : 10) : null;
    const startBase = hasStart ? res.start : effStart;
    const hasEnd = parseTimeMin(res.end) !== null;

    let endPinned = false;
    let end: string | null = null;
    let duration: number | null = null;
    if (hasEnd) {
        endPinned = true;
        end = res.end;
        const diff = startBase ? calcDurationMin(startBase, res.end) : null;
        duration = diff !== null && diff > 0 ? diff : 0;
    } else {
        duration = res.duration !== undefined && res.duration > 0 ? Math.round(res.duration) : 0;
    }

    const category = ZH_TO_CAT[res.category.trim()] ?? null;
    const priority = ZH_TO_PRI[res.priority.trim()] ?? null;
    // 編輯時清空就存成 0，否則會變回地點的預設值；新增時沒有填就用預設值
    const waitFields = res.queue !== undefined ? waitPatch(res.queue) : existing ? waitPatch(0) : { queue: null, leadTime: null };

    const patch: Record<string, unknown> = {
        start: hasStart ? res.start : null,
        end,
        endPinned: endPinned ? true : null,
        booked: booked ? true : null,
        hold,
        // 延誤在另外的彈窗輸入（setDelay），編輯時保留；改成固定時間後用不到，就清掉
        ...(!existing?.transit && !hasStart && !hasEnd ? {} : { delay: null }),
        duration,
        ...waitFields,
        category,
        priority,
        ...(category ? { noCategory: null } : {}),
        ...(priority ? { noPriority: null } : {}),
        subs: parts.subs ?? [],
        backups: parts.backups ?? [],
        info: parts.info ?? [],
        tips: parts.tips ?? [],
        reminders: null,
    };

    if (existing?.place && resolvedPlaceName && cleanName !== resolvedPlaceName) {
        patch.place = null;
        patch.title = cleanName;
    } else if (!existing?.place) {
        patch.title = cleanName;
    } else {
        // 名稱沒有改（resolvedPlaceName 是目前顯示的名稱），自己取的名稱要保留
        patch.title = existing.title || null;
    }
    return patch;
}

/** 將 TravelEditor 送出結果轉為 SchemaTravel（固定加上 pinned: true 與目前起訖邊 key）。 */
export function travelResultToDocTravel(res: TravelEditorResult, edgeKey: string): SchemaTravel {
    const mode = ZH_TO_TRAVEL_MODE[res.mode] ?? "transit";
    if (res.mode === "大眾運輸" && res.steps.length > 0) {
        const steps = designStepsToSchema(res.steps);
        const minutes = steps?.length ? calcStepsTotalMinutes(res.steps) : Math.max(0, Math.round(res.minutes));
        return {
            mode,
            minutes,
            pinned: true,
            ...(edgeKey ? { key: edgeKey } : {}),
            ...(steps?.length ? { steps } : {}),
        };
    }
    const cleanMin = Math.max(0, Math.round(res.minutes));
    return {
        mode,
        minutes: cleanMin,
        ...(res.depart ? { depart: res.depart } : {}),
        ...(res.arrive ? { arrive: res.arrive } : {}),
        pinned: true,
        ...(edgeKey ? { key: edgeKey } : {}),
    };
}

/** 將飯店編輯結果轉換成 Place 更新資料（info 與 tips）。 */
export function hotelResultToPlacePatch(res: ItemEditorResult): { info: InfoEntry[]; tips: Tip[] } {
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    return {
        info: parts.info ?? [],
        tips: parts.tips ?? [],
    };
}

/** 去掉畫面自動加在名稱前面的「入住 」「退房 」；舊資料可能存了不只一個 */
export const stripStayPrefix = (name: string): string => name.trim().replace(/^((入住|退房) )+/, "");

/** 將行程轉換成 PoolEntry 資料。有對應的地點時，自己取的名稱另外存在 name。 */
export function itemToPoolEntryData(it: SchemaItem, placeById: Map<string, SchemaPlace>): Omit<PoolEntry, "id"> {
    const p = it.place ? placeById.get(it.place) : undefined;
    const title = it.kind ? stripStayPrefix(it.title ?? "") : it.title;
    // 景點池沒有提醒（reminders）的欄位，改存成注意事項
    const tips: Tip[] | undefined = it.reminders?.length
        ? [...(it.tips ?? p?.tips ?? []), ...it.reminders.map((r) => ({ kind: "reminder" as const, text: r.text }))]
        : it.tips;
    return {
        ...(p ? { place: p.id, ...(title && title !== p.name ? { name: title } : {}) } : { name: title || "（未命名）" }),
        ...(it.category ? { category: it.category } : it.noCategory ? { noCategory: true } : {}),
        ...(it.priority ? { priority: it.priority } : it.noPriority ? { noPriority: true } : {}),
        ...(it.duration !== undefined ? { duration: it.duration } : {}),
        ...(!it.transit && it.queue !== undefined ? { queue: it.queue } : {}),
        ...(!it.transit && it.leadTime !== undefined ? { leadTime: it.leadTime } : {}),
        ...(it.info ? { info: it.info } : {}),
        ...(tips ? { tips } : {}),
        ...(it.notes ? { notes: it.notes } : {}),
    };
}

/** 行程放回景點池、池裡已經有同一筆時合併：行程的內容優先，行程沒有的內容沿用景點池的 */
export function mergeItemIntoPoolEntry(entry: PoolEntry, it: SchemaItem, placeById: Map<string, SchemaPlace>): PoolEntry {
    const own = it.place ? placeById.get(it.place) : undefined;
    // 表單儲存後，沒有內容也會存成空的清單；行程的地點本來有內容，才代表是使用者刪光的
    const pick = <T>(list: T[] | undefined, preset: T[] | undefined, kept: T[] | undefined) => (list && (list.length || preset?.length) ? list : kept);
    const place = it.place ?? entry.place;
    const data = itemToPoolEntryData({ ...it, place, info: pick(it.info, own?.info, entry.info), tips: pick(it.tips, own?.tips, entry.tips) }, placeById);
    const { name, category: _ec, noCategory: _enc, priority: _ep, noPriority: _enp, ...rest } = { ...entry, ...data };
    const catPatch = it.category
        ? { category: it.category }
        : it.noCategory
          ? { noCategory: true }
          : entry.category
            ? { category: entry.category }
            : entry.noCategory
              ? { noCategory: true }
              : {};
    const priPatch = it.priority
        ? { priority: it.priority }
        : it.noPriority
          ? { noPriority: true }
          : entry.priority
            ? { priority: entry.priority }
            : entry.noPriority
              ? { noPriority: true }
              : {};
    return { ...rest, ...catPatch, ...priPatch, ...(name && name !== (place ? placeById.get(place)?.name : undefined) ? { name } : {}) };
}

/** 將景點池表單結果轉換成 PoolEntry 資料。 */
export function poolResultToSchema(res: ItemEditorResult, resolvedPlaceId?: string): Omit<PoolEntry, "id"> {
    const cleanName = res.name.trim();
    const parts = editorPartsToSchema({ info: res.info, notes: res.notes });
    const category = ZH_TO_CAT[res.category.trim()];
    const priority = ZH_TO_PRI[res.priority.trim()];
    const out: Omit<PoolEntry, "id"> = {};
    if (resolvedPlaceId) {
        out.place = resolvedPlaceId;
        if (cleanName && cleanName !== res.place?.name) out.name = cleanName;
    } else if (cleanName) {
        out.name = cleanName;
    }
    if (category) out.category = category;
    if (priority) out.priority = priority;
    if (res.duration !== undefined && res.duration > 0) out.duration = Math.round(res.duration);
    if (res.queue !== undefined) Object.assign(out, waitPatch(res.queue));
    if (parts.info?.length) out.info = parts.info;
    if (parts.tips?.length) out.tips = parts.tips;
    return out;
}
