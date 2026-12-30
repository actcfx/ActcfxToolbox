// 「複製給 AI」：說明 + 目前的 YAML。外部 AI 改完後，把 YAML 貼回「匯入」。
export const AI_GUIDE = `以下是一份旅行行程（YAML）。請依照我的要求修改，並回傳「完整的」YAML（不要只回傳修改的部分，也不要加說明文字）。

格式規則：
- schemaVersion 請維持 2，保留所有既有項目的 id，不要改動；新增項目時自己取一個不重複的新 id（例如 p_ueno、pool_ueno、i_day2_lunch）。
- 日期用 "YYYY-MM-DD"，時間用 "HH:MM"，都加上雙引號。
- 半夜過後仍屬於前一天的行程，時間繼續往上加：隔天凌晨 1:30 寫成 "25:30"，最多到 "29:59"。可以這樣寫的有 items、subs、travel 和 expenses 的時間；住宿（stays）、startTime 和 dayStart 只用 "00:00" 到 "23:59"。
- places 是整份行程共用的地點主檔；pool 是尚未排進日程的景點池卡片清單（排入某日後請從 pool 移除）。
- days[].items 是每天的行程，place 欄位填 places 的 id；morning 出發地點可用 startPlace 覆寫，晚上回飯店設定放在 back（{ stay, place, travel }）。
- 有 start 的項目是固定或手動時間（搭配 booked: true 表示已預約與 hold 保留分鐘數）；沒有 start 的項目會依前一項結束時間加上 travel 交通時間自動推算，不要隨便加 start。
- 交通班次項目使用 transit（{ mode: "flight"|"shinkansen"|"train"|"ferry"|"other", show: "depart"|"arrive"|"both", line?: 路線（新幹線、電車）, trainType?: 車種（新幹線、電車）, number?: 航班號碼／車次／船班名稱, car?: 車廂（新幹線、電車）, seat?: 座位, from?: 出發 IATA 三碼或站／港名稱, fromTerminal?: 出發航廈／月台／碼頭, fromPlace?: places id, to?: 抵達 IATA 三碼或站／港名稱, toTerminal?: 抵達航廈／月台／碼頭, toPlace?: places id, departDate?: "YYYY-MM-DD", departTime?: "HH:MM", arriveDate?: "YYYY-MM-DD", arriveTime?: "HH:MM" }）；前端會自動轉換為機場名稱、航線與跨日抵達投影。
- duration（停留）、queue（一般行程和景點池的等候時間，含排隊與提前抵達）、leadTime（只有班機使用，提前到機場的時間）、clear.minutes（班機結束後的附屬行程，例如入關）、travel.minutes 的單位都是分鐘。
- 交通（travel）放在「目的地」那個項目上；手動設定的交通請加 pinned: true，多段大眾運輸明細放在 travel.steps[]（segment 間可用 link 設定 transfer 轉乘或 direct 直通運轉）。
- 子行程放在 subs[]、備案或提早結束可去地點放在 backups[]（兩者都要填 name，有對應的地點時 place 填 places 的 id）、補充鍵值資訊放在 info[]、提醒／踩雷放在 tips[]。
- stays 是住宿；入住、退房項目（kind: checkin / checkout）由程式自動產生，不要手動新增或刪除，改 stays 就好。
- 項目或景點池卡片設了 noCategory: true / noPriority: true 時，會隱藏從 place 或 origin 沿用的分類／優先度。
- tips 的 kind：reminder（提醒）、food（美食）、pitfall（踩雷）、info（資訊）。有來源時填 source 網址。
- 分帳（expenses）的 split.mode：all（大家平分）、some（部分人平分）、aa（各付各的）、exact（各自金額）。expenses 可以選填 day（日期）、time（"HH:MM"，00:00–29:59）和 shop（店名或消費地點）。
- 還錢紀錄（settlement.paid）的 method 是還錢方式，可以不填：cash（現金）、transfer（轉帳）、mobile（行動支付）、other（其他）。不要寫帳號。
- 不確定的資訊（營業時間、價格）請寫在 notes，並註明需要確認。
- 完整格式：https://tool.actcfx.net/trip/trip.schema.json

我的要求：
（在這裡寫你要 AI 做什麼，例如「第二天下午加入兩個淺草附近的甜點店，並在景點池補上營業時間」）

目前的行程：
`;

export function aiPrompt(yaml: string): string {
    return `${AI_GUIDE}\n\`\`\`yaml\n${yaml}\`\`\`\n`;
}
