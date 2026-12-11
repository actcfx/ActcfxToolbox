// 兩個地點之間的交通（模板：還沒有接地圖）。
// 之後換成 Google Maps Routes API（伺服器代理，見 projects/trip/worker）或 Apple MapKit JS 的路線時間；
// 同步預覽介面不變（estimateTravel），正式更新時間用非同步的 fetchTravel 模擬網路延遲。
const TRAVEL_DELAY = 700;

export const travelKey = (from: string, to: string) => from + "→" + to;

export function travelDelay() {
    if (typeof location !== "undefined") {
        const raw = new URLSearchParams(location.search).get("travelDelay");
        if (raw !== null && raw !== "") {
            const ms = Number(raw);
            if (Number.isFinite(ms) && ms >= 0) return ms;
        }
    }
    return TRAVEL_DELAY;
}

export function estimateTravel(from: string, to: string): string {
    if (!from || !to || from === to) return "";
    let h = 0;
    for (const ch of travelKey(from, to)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const min = 6 + (h % 30);
    return (min <= 15 ? "步行 " : "大眾運輸 ") + min + " 分";
}

// 非同步取得兩點間的交通時間：之後接上真正的 Google Maps API 時只須替換這裡的實作
export function fetchTravel(from: string, to: string): Promise<string> {
    const val = estimateTravel(from, to);
    const ms = travelDelay();
    if (!val || ms <= 0) return Promise.resolve(val);
    return new Promise((resolve) => setTimeout(() => resolve(val), ms));
}
