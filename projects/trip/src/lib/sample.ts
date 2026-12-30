// 範例行程：首頁「建立範例行程」和測試共用。
import type { TripDoc } from "./schema";

export function sampleTrip(): TripDoc {
    return {
        schemaVersion: 2,
        trip: {
            title: "東京四日遊（範例）",
            start: "2027-03-01",
            end: "2027-03-04",
            timezone: "Asia/Tokyo",
            currency: "JPY",
            rates: { JPY: 0.21 },
            dayStart: "09:00",
            notes: "這是範例行程，可以隨意修改或刪除。",
        },
        members: [
            { id: "m1", name: "小明" },
            { id: "m2", name: "小華", payment: "000-000000000000" },
            { id: "m3", name: "小美" },
        ],
        places: [
            { id: "p_nrt", name: "成田機場第 2 航廈", category: "transport", lat: 35.7720, lng: 140.3929, leadTime: 150 },
            { id: "p_hotel_asakusa", name: "淺草站前飯店", category: "hotel", lat: 35.7113, lng: 139.7963 },
            { id: "p_hotel_shinjuku", name: "新宿東口飯店", category: "hotel", lat: 35.6922, lng: 139.7034 },
            {
                id: "p_sensoji", name: "淺草寺", category: "sight", priority: "must", lat: 35.7148, lng: 139.7967,
                duration: 90, openHours: "06:00-17:00",
                info: [{ k: "營業時間", v: "06:00-17:00" }],
                tips: [
                    { kind: "pitfall", text: "雷門前的人力車會主動拉客，不搭就直接說不用" },
                    { kind: "food", text: "仲見世通的炸肉餅和人形燒" },
                ],
            },
            { id: "p_skytree", name: "東京晴空塔", category: "sight", priority: "want", lat: 35.7101, lng: 139.8107, duration: 120, queue: 30, openHours: "10:00-21:00" },
            { id: "p_kappabashi", name: "合羽橋道具街", category: "shop", lat: 35.7140, lng: 139.7880, duration: 40, openHours: "10:00-17:00" },
            { id: "p_cafe", name: "淺草咖啡廳", category: "food", lat: 35.7120, lng: 139.7950, duration: 30 },
            { id: "p_ueno", name: "上野公園", category: "sight", priority: "maybe", lat: 35.7156, lng: 139.7745, duration: 60 },
            { id: "p_ichiran", name: "一蘭拉麵 新宿", category: "food", lat: 35.6905, lng: 139.7021, duration: 40, queue: 30, openHours: "10:00-06:00" },
            { id: "p_aquarium", name: "墨田水族館", category: "sight", lat: 35.7104, lng: 139.8100, duration: 60, notes: "下雨時的備案" },
        ],
        pool: [
            { id: "pool_ueno", place: "p_ueno" },
            { id: "pool_kappabashi", place: "p_kappabashi" },
            { id: "pool_cafe", place: "p_cafe" },
            { id: "pool_aquarium", place: "p_aquarium" },
        ],
        stays: [
            {
                id: "s1", place: "p_hotel_asakusa",
                checkIn: { date: "2027-03-01", time: "14:00" },
                checkOut: { date: "2027-03-03", time: "11:00" },
                plannedCheckIn: "14:00",
                luggage: { before: true, after: true },
                booking: "b1",
            },
            {
                id: "s2", place: "p_hotel_shinjuku",
                checkIn: { date: "2027-03-03", time: "15:00" },
                checkOut: { date: "2027-03-04", time: "10:00" },
            },
        ],
        bookings: [{ id: "b1", provider: "trip.com", orderNo: "1234567890", price: 32000, currency: "JPY" }],
        days: [
            {
                date: "2027-03-01",
                startTime: "11:00",
                back: { stay: "s1", place: "p_hotel_asakusa", travel: { mode: "transit", minutes: 12 } },
                items: [
                    {
                        id: "i_arrive",
                        title: "抵達成田機場",
                        place: "p_nrt",
                        transit: { mode: "flight", show: "arrive", to: "NRT", toTerminal: "T2", arriveDate: "2027-03-01", arriveTime: "12:00" },
                        start: "12:00",
                        duration: 0,
                        leadTime: 0,
                        clear: { name: "入關", minutes: 60 },
                    },
                    {
                        id: "i_in1",
                        kind: "checkin",
                        stay: "s1",
                        place: "p_hotel_asakusa",
                        start: "14:00",
                        travel: {
                            mode: "transit",
                            minutes: 60,
                            depart: "13:00",
                            arrive: "14:00",
                            steps: [
                                { mode: "walk", minutes: 5 },
                                {
                                    mode: "train",
                                    line: "成田 Sky Access 線",
                                    trainType: "Access 特急",
                                    from: "成田機場第 2 航廈",
                                    to: "淺草",
                                    depart: "13:05",
                                    arrive: "13:55",
                                    minutes: 50,
                                    nextTrains: [{ depart: "13:20", arrive: "14:10", trainType: "Access 特急", trainNo: "1306K" }],
                                },
                                { mode: "walk", minutes: 5 },
                            ],
                        },
                    },
                    {
                        id: "i_sensoji",
                        place: "p_sensoji",
                        travel: { mode: "walk", minutes: 8 },
                        subs: [{ id: "sub_kaminarimon", name: "雷門", category: "sight", duration: 20, meet: "雷門前", note: "合照後進仲見世通" }],
                        backups: [
                            { id: "bk_kappabashi", name: "合羽橋道具街", place: "p_kappabashi", category: "shop", duration: 40 },
                            { id: "bk_cafe", name: "淺草咖啡廳", place: "p_cafe", category: "food", duration: 30 },
                        ],
                        reminders: [{ text: "準備零錢抽籤", at: "-10m" }],
                    },
                    {
                        id: "i_skytree",
                        place: "p_skytree",
                        travel: {
                            mode: "transit",
                            minutes: 15,
                            steps: [
                                { mode: "walk", minutes: 7 },
                                { mode: "train", line: "東武晴空塔線", from: "淺草", to: "とうきょうスカイツリー", note: "1 站", minutes: 3 },
                                { mode: "walk", minutes: 5 },
                            ],
                        },
                        backups: [{ id: "bk_aquarium", name: "墨田水族館", place: "p_aquarium", category: "sight", duration: 60 }],
                    },
                ],
            },
            { date: "2027-03-02", items: [] },
            {
                date: "2027-03-03",
                items: [
                    { id: "i_out1", kind: "checkout", stay: "s1", place: "p_hotel_asakusa", start: "11:00" },
                    { id: "i_in2", kind: "checkin", stay: "s2", place: "p_hotel_shinjuku", start: "15:00", travel: { mode: "transit", minutes: 30 } },
                    { id: "i_ichiran", place: "p_ichiran", travel: { mode: "walk", minutes: 5, pinned: true } },
                ],
            },
            {
                date: "2027-03-04",
                items: [
                    { id: "i_out2", kind: "checkout", stay: "s2", place: "p_hotel_shinjuku", start: "07:00" },
                    {
                        id: "i_flight",
                        title: "回程班機",
                        place: "p_nrt",
                        transit: { mode: "flight", show: "depart", from: "NRT", fromTerminal: "T2", departDate: "2027-03-04", departTime: "11:00", arriveTime: "14:30" },
                        start: "11:00",
                        end: "14:30",
                        endTimezone: "Asia/Taipei",
                        travel: { mode: "transit", minutes: 90 },
                    },
                ],
            },
        ],
        expenses: [
            { id: "e1", title: "晚餐", amount: 12000, currency: "JPY", paidBy: { m1: 12000 }, split: { mode: "all", members: ["m1", "m2", "m3"] }, day: "2027-03-01" },
            { id: "e2", title: "計程車", amount: 3001, currency: "JPY", paidBy: { m2: 3001 }, split: { mode: "some", members: ["m1", "m2"] } },
            { id: "e3", title: "晴空塔門票", currency: "JPY", split: { mode: "aa", amounts: { m1: 3100, m2: 3100, m3: 2100 } } },
            { id: "e4", title: "居酒屋", amount: 15400, currency: "JPY", paidBy: { m1: 15400 }, split: { mode: "exact", amounts: { m1: 5000, m2: 6000, m3: 3000 }, rest: "proportional" } },
            { id: "e5", title: "機場巴士（刷卡）", amount: 1500, currency: "JPY", paidBy: { m3: 1500 }, split: { mode: "all", members: ["m1", "m2", "m3"] }, settledAmount: 330 },
        ],
        settlement: { currency: "TWD", byCurrency: false, paid: [] },
    };
}
