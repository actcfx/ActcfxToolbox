// 常用機場字典（離線查詢、IATA 代碼轉換顯示名稱、座標與 IANA 時區）。
export interface AirportEntry {
    code: string;
    name: string;
    city: string;
    lat: number;
    lng: number;
    tz: string;
    en?: string;
}

export const AIRPORTS: AirportEntry[] = [
    // Taiwan
    { code: "TPE", name: "桃園機場", city: "台北", lat: 25.0777, lng: 121.2328, tz: "Asia/Taipei", en: "Taoyuan Taipei Taiwan" },
    { code: "TSA", name: "松山機場", city: "台北", lat: 25.0694, lng: 121.5525, tz: "Asia/Taipei", en: "Songshan Taipei" },
    { code: "KHH", name: "高雄機場", city: "高雄", lat: 22.5771, lng: 120.35, tz: "Asia/Taipei", en: "Kaohsiung Siaogang" },
    { code: "RMQ", name: "台中機場", city: "台中", lat: 24.2647, lng: 120.6206, tz: "Asia/Taipei", en: "Taichung Ching Chuan Kang" },
    { code: "TNN", name: "台南機場", city: "台南", lat: 22.9504, lng: 120.2058, tz: "Asia/Taipei", en: "Tainan" },
    { code: "MZG", name: "澎湖機場", city: "澎湖", lat: 23.5687, lng: 119.6283, tz: "Asia/Taipei", en: "Penghu Magong" },
    { code: "KNH", name: "金門機場", city: "金門", lat: 24.4279, lng: 118.3592, tz: "Asia/Taipei", en: "Kinmen" },
    { code: "LZN", name: "南竿機場", city: "馬祖", lat: 26.1598, lng: 119.9583, tz: "Asia/Taipei", en: "Matsu Nangan" },

    // Japan (major + regional)
    { code: "NRT", name: "成田機場", city: "東京", lat: 35.772, lng: 140.3929, tz: "Asia/Tokyo", en: "Narita Tokyo" },
    { code: "HND", name: "羽田機場", city: "東京", lat: 35.5494, lng: 139.7798, tz: "Asia/Tokyo", en: "Haneda Tokyo" },
    { code: "KIX", name: "關西機場", city: "大阪", lat: 34.4347, lng: 135.2442, tz: "Asia/Tokyo", en: "Kansai Osaka" },
    { code: "ITM", name: "伊丹機場", city: "大阪", lat: 34.7855, lng: 135.438, tz: "Asia/Tokyo", en: "Itami Osaka" },
    { code: "UKB", name: "神戶機場", city: "神戶", lat: 34.6328, lng: 135.2239, tz: "Asia/Tokyo", en: "Kobe" },
    { code: "NGO", name: "中部國際機場", city: "名古屋", lat: 34.8584, lng: 136.8054, tz: "Asia/Tokyo", en: "Chubu Centrair Nagoya" },
    { code: "FUK", name: "福岡機場", city: "福岡", lat: 33.5859, lng: 130.4507, tz: "Asia/Tokyo", en: "Fukuoka" },
    { code: "CTS", name: "新千歲機場", city: "札幌", lat: 42.7752, lng: 141.6923, tz: "Asia/Tokyo", en: "New Chitose Sapporo" },
    { code: "HKD", name: "函館機場", city: "函館", lat: 41.77, lng: 140.8222, tz: "Asia/Tokyo", en: "Hakodate" },
    { code: "AKJ", name: "旭川機場", city: "旭川", lat: 43.6708, lng: 142.4475, tz: "Asia/Tokyo", en: "Asahikawa" },
    { code: "SDJ", name: "仙台機場", city: "仙台", lat: 38.1397, lng: 140.917, tz: "Asia/Tokyo", en: "Sendai" },
    { code: "OKA", name: "那霸機場", city: "沖繩", lat: 26.1958, lng: 127.6459, tz: "Asia/Tokyo", en: "Naha Okinawa" },
    { code: "ISG", name: "石垣機場", city: "石垣", lat: 24.3964, lng: 124.245, tz: "Asia/Tokyo", en: "Ishigaki" },
    { code: "MMY", name: "宮古機場", city: "宮古島", lat: 24.7828, lng: 125.295, tz: "Asia/Tokyo", en: "Miyako" },
    { code: "KOJ", name: "鹿兒島機場", city: "鹿兒島", lat: 31.8034, lng: 130.7194, tz: "Asia/Tokyo", en: "Kagoshima" },
    { code: "KMJ", name: "熊本機場", city: "熊本", lat: 32.8373, lng: 130.8551, tz: "Asia/Tokyo", en: "Kumamoto" },
    { code: "NGS", name: "長崎機場", city: "長崎", lat: 32.9169, lng: 129.9136, tz: "Asia/Tokyo", en: "Nagasaki" },
    { code: "OIT", name: "大分機場", city: "大分", lat: 33.4794, lng: 131.7372, tz: "Asia/Tokyo", en: "Oita" },
    { code: "KMI", name: "宮崎機場", city: "宮崎", lat: 31.8772, lng: 131.4486, tz: "Asia/Tokyo", en: "Miyazaki" },
    { code: "HIJ", name: "廣島機場", city: "廣島", lat: 34.4361, lng: 132.9194, tz: "Asia/Tokyo", en: "Hiroshima" },
    { code: "TAK", name: "高松機場", city: "高松", lat: 34.2142, lng: 134.0156, tz: "Asia/Tokyo", en: "Takamatsu" },
    { code: "MYJ", name: "松山機場（愛媛）", city: "松山", lat: 33.8272, lng: 132.6997, tz: "Asia/Tokyo", en: "Matsuyama Ehime" },
    { code: "KMQ", name: "小松機場", city: "金澤", lat: 36.3946, lng: 136.4065, tz: "Asia/Tokyo", en: "Komatsu Kanazawa" },
    { code: "TOY", name: "富山機場", city: "富山", lat: 36.6483, lng: 137.1875, tz: "Asia/Tokyo", en: "Toyama" },
    { code: "KIJ", name: "新潟機場", city: "新潟", lat: 37.9558, lng: 139.1114, tz: "Asia/Tokyo", en: "Niigata" },
    { code: "AOJ", name: "青森機場", city: "青森", lat: 40.7333, lng: 140.6886, tz: "Asia/Tokyo", en: "Aomori" },
    { code: "HNA", name: "花卷機場", city: "岩手", lat: 39.4286, lng: 141.1353, tz: "Asia/Tokyo", en: "Hanamaki Iwate" },
    { code: "OKJ", name: "岡山機場", city: "岡山", lat: 34.7569, lng: 133.8553, tz: "Asia/Tokyo", en: "Okayama" },
    { code: "FSZ", name: "靜岡機場", city: "靜岡", lat: 34.7961, lng: 138.1894, tz: "Asia/Tokyo", en: "Shizuoka" },
    { code: "YGJ", name: "米子機場", city: "鳥取", lat: 35.4922, lng: 133.2364, tz: "Asia/Tokyo", en: "Yonago Tottori" },
    { code: "KCZ", name: "高知機場", city: "高知", lat: 33.5461, lng: 133.6694, tz: "Asia/Tokyo", en: "Kochi" },
    { code: "TKS", name: "德島機場", city: "德島", lat: 34.1328, lng: 134.6067, tz: "Asia/Tokyo", en: "Tokushima" },
    { code: "UBJ", name: "山口宇部機場", city: "山口", lat: 33.93, lng: 131.2786, tz: "Asia/Tokyo", en: "Yamaguchi Ube" },
    { code: "MMB", name: "女滿別機場", city: "網走", lat: 43.8806, lng: 144.1642, tz: "Asia/Tokyo", en: "Memanbetsu Abashiri" },
    { code: "KUH", name: "釧路機場", city: "釧路", lat: 43.041, lng: 144.193, tz: "Asia/Tokyo", en: "Kushiro" },
    { code: "OBO", name: "帶廣機場", city: "帶廣", lat: 42.7333, lng: 143.2172, tz: "Asia/Tokyo", en: "Obihiro" },

    // Korea
    { code: "ICN", name: "仁川機場", city: "首爾", lat: 37.4602, lng: 126.4407, tz: "Asia/Seoul", en: "Incheon Seoul" },
    { code: "GMP", name: "金浦機場", city: "首爾", lat: 37.5583, lng: 126.7906, tz: "Asia/Seoul", en: "Gimpo Seoul" },
    { code: "PUS", name: "金海機場", city: "釜山", lat: 35.1795, lng: 128.9382, tz: "Asia/Seoul", en: "Gimhae Busan" },
    { code: "CJU", name: "濟州機場", city: "濟州", lat: 33.5113, lng: 126.493, tz: "Asia/Seoul", en: "Jeju" },
    { code: "TAE", name: "大邱機場", city: "大邱", lat: 35.8941, lng: 128.6589, tz: "Asia/Seoul", en: "Daegu" },
    { code: "CJJ", name: "清州機場", city: "清州", lat: 36.7166, lng: 127.4991, tz: "Asia/Seoul", en: "Cheongju" },

    // Hong Kong, Macau & China
    { code: "HKG", name: "香港機場", city: "香港", lat: 22.308, lng: 113.9185, tz: "Asia/Hong_Kong", en: "Hong Kong Chek Lap Kok" },
    { code: "MFM", name: "澳門機場", city: "澳門", lat: 22.1496, lng: 113.5915, tz: "Asia/Macau", en: "Macau" },
    { code: "PVG", name: "浦東機場", city: "上海", lat: 31.1443, lng: 121.8083, tz: "Asia/Shanghai", en: "Shanghai Pudong" },
    { code: "SHA", name: "虹橋機場", city: "上海", lat: 31.1979, lng: 121.3363, tz: "Asia/Shanghai", en: "Shanghai Hongqiao" },
    { code: "PEK", name: "首都機場", city: "北京", lat: 40.0799, lng: 116.6031, tz: "Asia/Shanghai", en: "Beijing Capital" },
    { code: "PKX", name: "大興機場", city: "北京", lat: 39.5098, lng: 116.4105, tz: "Asia/Shanghai", en: "Beijing Daxing" },
    { code: "CAN", name: "白雲機場", city: "廣州", lat: 23.3924, lng: 113.2988, tz: "Asia/Shanghai", en: "Guangzhou Baiyun" },
    { code: "SZX", name: "寶安機場", city: "深圳", lat: 22.6393, lng: 113.8107, tz: "Asia/Shanghai", en: "Shenzhen Baoan" },
    { code: "TFU", name: "天府機場", city: "成都", lat: 30.3125, lng: 104.4414, tz: "Asia/Shanghai", en: "Chengdu Tianfu" },
    { code: "CTU", name: "雙流機場", city: "成都", lat: 30.5785, lng: 103.9471, tz: "Asia/Shanghai", en: "Chengdu Shuangliu" },
    { code: "CKG", name: "江北機場", city: "重慶", lat: 29.7192, lng: 106.6417, tz: "Asia/Shanghai", en: "Chongqing Jiangbei" },
    { code: "XMN", name: "高崎機場", city: "廈門", lat: 24.544, lng: 118.1277, tz: "Asia/Shanghai", en: "Xiamen Gaoqi" },
    { code: "HGH", name: "蕭山機場", city: "杭州", lat: 30.2295, lng: 120.4344, tz: "Asia/Shanghai", en: "Hangzhou Xiaoshan" },
    { code: "NKG", name: "祿口機場", city: "南京", lat: 31.742, lng: 118.862, tz: "Asia/Shanghai", en: "Nanjing Lukou" },

    // Southeast Asia
    { code: "SIN", name: "樟宜機場", city: "新加坡", lat: 1.3644, lng: 103.9915, tz: "Asia/Singapore", en: "Singapore Changi" },
    { code: "BKK", name: "素萬那普機場", city: "曼谷", lat: 13.69, lng: 100.7501, tz: "Asia/Bangkok", en: "Bangkok Suvarnabhumi" },
    { code: "DMK", name: "廊曼機場", city: "曼谷", lat: 13.9126, lng: 100.6068, tz: "Asia/Bangkok", en: "Bangkok Don Mueang" },
    { code: "CNX", name: "清邁機場", city: "清邁", lat: 18.7668, lng: 98.9626, tz: "Asia/Bangkok", en: "Chiang Mai" },
    { code: "HKT", name: "普吉機場", city: "普吉島", lat: 8.1132, lng: 98.3169, tz: "Asia/Bangkok", en: "Phuket" },
    { code: "SGN", name: "新山一機場", city: "胡志明市", lat: 10.8188, lng: 106.652, tz: "Asia/Ho_Chi_Minh", en: "Ho Chi Minh Tan Son Nhat" },
    { code: "HAN", name: "內排機場", city: "河內", lat: 21.2212, lng: 105.8072, tz: "Asia/Ho_Chi_Minh", en: "Hanoi Noi Bai" },
    { code: "DAD", name: "峴港機場", city: "峴港", lat: 16.0439, lng: 108.1994, tz: "Asia/Ho_Chi_Minh", en: "Da Nang" },
    { code: "PQC", name: "富國島機場", city: "富國島", lat: 10.1698, lng: 103.9931, tz: "Asia/Ho_Chi_Minh", en: "Phu Quoc" },
    { code: "KUL", name: "吉隆坡機場", city: "吉隆坡", lat: 2.7456, lng: 101.7099, tz: "Asia/Kuala_Lumpur", en: "Kuala Lumpur" },
    { code: "PEN", name: "檳城機場", city: "檳城", lat: 5.2971, lng: 100.2769, tz: "Asia/Kuala_Lumpur", en: "Penang" },
    { code: "BKI", name: "亞庇機場", city: "沙巴", lat: 5.9372, lng: 116.0512, tz: "Asia/Kuching", en: "Kota Kinabalu Sabah" },
    { code: "MNL", name: "尼諾伊艾奎諾機場", city: "馬尼拉", lat: 14.5086, lng: 121.0194, tz: "Asia/Manila", en: "Manila Ninoy Aquino" },
    { code: "CEB", name: "麥克坦宿霧機場", city: "宿霧", lat: 10.3075, lng: 123.9794, tz: "Asia/Manila", en: "Cebu Mactan" },
    { code: "CRK", name: "克拉克機場", city: "克拉克", lat: 15.186, lng: 120.5603, tz: "Asia/Manila", en: "Clark" },
    { code: "DPS", name: "伍拉賴機場", city: "峇里島", lat: -8.7482, lng: 115.1672, tz: "Asia/Makassar", en: "Bali Denpasar Ngurah Rai" },
    { code: "CGK", name: "蘇加諾哈達機場", city: "雅加達", lat: -6.1256, lng: 106.6559, tz: "Asia/Jakarta", en: "Jakarta Soekarno Hatta" },
    { code: "PNH", name: "金邊機場", city: "金邊", lat: 11.5466, lng: 104.8441, tz: "Asia/Phnom_Penh", en: "Phnom Penh" },
    { code: "REP", name: "吳哥機場", city: "暹粒", lat: 13.3694, lng: 104.2225, tz: "Asia/Phnom_Penh", en: "Siem Reap Angkor" },

    // Oceania
    { code: "SYD", name: "雪梨機場", city: "雪梨", lat: -33.9399, lng: 151.1753, tz: "Australia/Sydney", en: "Sydney Kingsford Smith" },
    { code: "MEL", name: "墨爾本機場", city: "墨爾本", lat: -37.669, lng: 144.841, tz: "Australia/Melbourne", en: "Melbourne Tullamarine" },
    { code: "BNE", name: "布里斯本機場", city: "布里斯本", lat: -27.3842, lng: 153.1175, tz: "Australia/Brisbane", en: "Brisbane" },
    { code: "AKL", name: "奧克蘭機場", city: "奧克蘭", lat: -37.0082, lng: 174.785, tz: "Pacific/Auckland", en: "Auckland" },
    { code: "CHC", name: "基督城機場", city: "基督城", lat: -43.4894, lng: 172.5322, tz: "Pacific/Auckland", en: "Christchurch" },
    { code: "PER", name: "伯斯機場", city: "伯斯", lat: -31.9403, lng: 115.9669, tz: "Australia/Perth", en: "Perth" },

    // North America
    { code: "LAX", name: "洛杉磯機場", city: "洛杉磯", lat: 33.9416, lng: -118.4085, tz: "America/Los_Angeles", en: "Los Angeles" },
    { code: "SFO", name: "舊金山機場", city: "舊金山", lat: 37.6213, lng: -122.379, tz: "America/Los_Angeles", en: "San Francisco" },
    { code: "SEA", name: "西雅圖機場", city: "西雅圖", lat: 47.4502, lng: -122.3088, tz: "America/Los_Angeles", en: "Seattle Tacoma" },
    { code: "ONT", name: "安大略機場", city: "安大略", lat: 34.056, lng: -117.6012, tz: "America/Los_Angeles", en: "Ontario California" },
    { code: "JFK", name: "甘迺迪機場", city: "紐約", lat: 40.6413, lng: -73.7781, tz: "America/New_York", en: "New York JFK Kennedy" },
    { code: "EWR", name: "紐華克機場", city: "紐約", lat: 40.6895, lng: -74.1745, tz: "America/New_York", en: "Newark Liberty" },
    { code: "ORD", name: "歐海爾機場", city: "芝加哥", lat: 41.9742, lng: -87.9073, tz: "America/Chicago", en: "Chicago O'Hare" },
    { code: "DFW", name: "達拉斯機場", city: "達拉斯", lat: 32.8998, lng: -97.0403, tz: "America/Chicago", en: "Dallas Fort Worth" },
    { code: "IAH", name: "休士頓機場", city: "休士頓", lat: 29.9902, lng: -95.3368, tz: "America/Chicago", en: "Houston George Bush" },
    { code: "IAD", name: "杜勒斯機場", city: "華盛頓", lat: 38.9531, lng: -77.4565, tz: "America/New_York", en: "Washington Dulles" },
    { code: "BOS", name: "波士頓機場", city: "波士頓", lat: 42.3656, lng: -71.0096, tz: "America/New_York", en: "Boston Logan" },
    { code: "HNL", name: "檀香山機場", city: "夏威夷", lat: 21.3187, lng: -157.9225, tz: "Pacific/Honolulu", en: "Honolulu Hawaii" },
    { code: "YVR", name: "溫哥華機場", city: "溫哥華", lat: 49.1967, lng: -123.1815, tz: "America/Vancouver", en: "Vancouver" },
    { code: "YYZ", name: "皮爾遜機場", city: "多倫多", lat: 43.6777, lng: -79.6248, tz: "America/Toronto", en: "Toronto Pearson" },

    // Europe & Middle East
    { code: "LHR", name: "希斯洛機場", city: "倫敦", lat: 51.47, lng: -0.4543, tz: "Europe/London", en: "London Heathrow" },
    { code: "LGW", name: "蓋威克機場", city: "倫敦", lat: 51.1537, lng: -0.1821, tz: "Europe/London", en: "London Gatwick" },
    { code: "CDG", name: "戴高樂機場", city: "巴黎", lat: 49.0097, lng: 2.5479, tz: "Europe/Paris", en: "Paris Charles de Gaulle" },
    { code: "AMS", name: "史基浦機場", city: "阿姆斯特丹", lat: 52.3105, lng: 4.7683, tz: "Europe/Amsterdam", en: "Amsterdam Schiphol" },
    { code: "FRA", name: "法蘭克福機場", city: "法蘭克福", lat: 50.0379, lng: 8.5622, tz: "Europe/Berlin", en: "Frankfurt" },
    { code: "MUC", name: "慕尼黑機場", city: "慕尼黑", lat: 48.3538, lng: 11.7861, tz: "Europe/Berlin", en: "Munich" },
    { code: "VIE", name: "維也納機場", city: "維也納", lat: 48.1103, lng: 16.5697, tz: "Europe/Vienna", en: "Vienna" },
    { code: "ZRH", name: "蘇黎世機場", city: "蘇黎世", lat: 47.4647, lng: 8.5492, tz: "Europe/Zurich", en: "Zurich" },
    { code: "FCO", name: "菲烏米奇諾機場", city: "羅馬", lat: 41.8003, lng: 12.2389, tz: "Europe/Rome", en: "Rome Fiumicino" },
    { code: "MXP", name: "馬爾彭薩機場", city: "米蘭", lat: 45.6306, lng: 8.7281, tz: "Europe/Rome", en: "Milan Malpensa" },
    { code: "MAD", name: "馬德里機場", city: "馬德里", lat: 40.4983, lng: -3.5676, tz: "Europe/Madrid", en: "Madrid Barajas" },
    { code: "BCN", name: "巴塞隆納機場", city: "巴塞隆納", lat: 41.2974, lng: 2.0833, tz: "Europe/Madrid", en: "Barcelona El Prat" },
    { code: "PRG", name: "布拉格機場", city: "布拉格", lat: 50.1008, lng: 14.26, tz: "Europe/Prague", en: "Prague Vaclav Havel" },
    { code: "IST", name: "伊斯坦堡機場", city: "伊斯坦堡", lat: 41.2753, lng: 28.7519, tz: "Europe/Istanbul", en: "Istanbul" },
    { code: "DXB", name: "杜拜機場", city: "杜拜", lat: 25.2532, lng: 55.3657, tz: "Asia/Dubai", en: "Dubai" },
    { code: "DOH", name: "哈馬德機場", city: "杜哈", lat: 25.2731, lng: 51.6081, tz: "Asia/Qatar", en: "Doha Hamad" },
    { code: "AUH", name: "阿布達比機場", city: "阿布達比", lat: 24.433, lng: 54.6511, tz: "Asia/Dubai", en: "Abu Dhabi Zayed" },
    { code: "HEL", name: "赫爾辛基機場", city: "赫爾辛基", lat: 60.3172, lng: 24.9633, tz: "Europe/Helsinki", en: "Helsinki Vantaa" },
    { code: "CPH", name: "哥本哈根機場", city: "哥本哈根", lat: 55.618, lng: 12.6508, tz: "Europe/Copenhagen", en: "Copenhagen" },
    { code: "ARN", name: "阿蘭達機場", city: "斯德哥爾摩", lat: 59.6519, lng: 17.9186, tz: "Europe/Stockholm", en: "Stockholm Arlanda" },
    { code: "LIS", name: "里斯本機場", city: "里斯本", lat: 38.7742, lng: -9.1342, tz: "Europe/Lisbon", en: "Lisbon" },
    { code: "DUB", name: "都柏林機場", city: "都柏林", lat: 53.4213, lng: -6.2701, tz: "Europe/Dublin", en: "Dublin" },
    { code: "BRU", name: "布魯塞爾機場", city: "布魯塞爾", lat: 50.901, lng: 4.4844, tz: "Europe/Brussels", en: "Brussels" },
    { code: "WAW", name: "華沙機場", city: "華沙", lat: 52.1657, lng: 20.9671, tz: "Europe/Warsaw", en: "Warsaw Chopin" },
    { code: "ATH", name: "雅典機場", city: "雅典", lat: 37.9364, lng: 23.9445, tz: "Europe/Athens", en: "Athens" },
];

const AIRPORT_MAP = new Map<string, AirportEntry>(AIRPORTS.map((a) => [a.code, a]));

export function normalizeIata(raw?: string): string {
    return (raw ?? "").trim().toUpperCase();
}

export function isValidIataInput(raw: string): boolean {
    const trimmed = raw.trim();
    return !trimmed || /^[A-Za-z]{3}$/.test(trimmed);
}

export function normalizeFlightNumber(raw?: string): string {
    return (raw ?? "").trim().replace(/\s+/g, "").toUpperCase();
}

export function formatTerminal(raw?: string): string {
    const t = (raw ?? "").trim();
    if (!t) return "";
    const mShort = /^T\s*(\d+[A-Za-z]?)$/i.exec(t);
    if (mShort) return `第 ${mShort[1].toUpperCase()} 航廈`;
    const mNum = /^(\d+)$/.exec(t);
    if (mNum) return `第 ${mNum[1]} 航廈`;
    const mZh = /^第\s*(\d+[A-Za-z]?)\s*航廈$/.exec(t);
    if (mZh) return `第 ${mZh[1].toUpperCase()} 航廈`;
    return t;
}

export function airportByCode(code?: string): AirportEntry | undefined {
    const normalized = normalizeIata(code);
    return normalized ? AIRPORT_MAP.get(normalized) : undefined;
}

export function formatAirportName(code?: string, terminal?: string): string {
    const c = normalizeIata(code);
    if (!c) return "";
    const entry = airportByCode(c);
    const base = entry ? entry.name : c;
    const term = formatTerminal(terminal);
    if (!term) return base;
    if (entry && /^第\s*\S+\s*航廈$/.test(term)) return `${base}${term}`;
    return `${base} ${term}`;
}

export function searchAirports(query: string, limit = 6): AirportEntry[] {
    const q = query.trim();
    if (!q) return [];
    const qUpper = q.toUpperCase();
    const qLower = q.toLowerCase();
    const ranked: { rank: number; idx: number; entry: AirportEntry }[] = [];
    for (let idx = 0; idx < AIRPORTS.length; idx++) {
        const entry = AIRPORTS[idx];
        let rank = -1;
        if (entry.code === qUpper) rank = 0;
        else if (entry.code.startsWith(qUpper)) rank = 1;
        else if (entry.name.includes(q) || entry.city.includes(q)) rank = 2;
        else if (entry.en?.toLowerCase().includes(qLower)) rank = 3;
        if (rank >= 0) ranked.push({ rank, idx, entry });
    }
    ranked.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
    return ranked.slice(0, limit).map((r) => r.entry);
}
