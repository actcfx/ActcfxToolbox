// 「複製給 AI」：說明 + 目前的 YAML。外部 AI 改完後，把 YAML 貼回「匯入」。
export const AI_GUIDE = `以下是一份旅行行程（YAML）。請依照我的要求修改，並回傳「完整的」YAML（不要只回傳修改的部分，也不要加說明文字）。

格式規則：
- 保留所有既有項目的 id，不要改動；新增項目時自己取一個不重複的新 id（例如 p_ueno、i_day2_lunch）。
- 日期用 "YYYY-MM-DD"，時間用 "HH:MM"（24 小時制），都加上雙引號。
- places 是景點池（地點清單）；days[].items 是每天的行程，place 欄位填 places 的 id。
- 有 start 的項目是固定時間；沒有 start 的項目會依前一項結束時間加上交通時間自動推算，不要隨便加 start。
- duration、leadTime（提前抵達）、queue（排隊）、travel.minutes 的單位都是分鐘。
- 交通（travel）放在「目的地」那個項目上，表示從上一站到這裡。
- alternatives 是備案的 place id；ifEarly 是這一項提早結束時可以加碼去的地方。
- stays 是住宿；入住、退房項目（kind: checkin / checkout）由程式自動產生，不要手動新增或刪除，改 stays 就好。
- tips 的 kind：reminder（提醒）、food（美食）、pitfall（踩雷）、info（資訊）。有來源時填 source 網址。
- 分帳（expenses）的 split.mode：all（全部均分）、some（部分均分）、aa（各付各的）、exact（指定金額）。
- 不確定的資訊（營業時間、價格）請寫在 notes，並註明需要確認。
- 完整格式：https://tool.actcfx.net/trip/trip.schema.json

我的要求：
（在這裡寫你要 AI 做什麼，例如「第二天下午加入兩個淺草附近的甜點店，並在景點池補上營業時間」）

目前的行程：
`;

export function aiPrompt(yaml: string): string {
    return `${AI_GUIDE}\n\`\`\`yaml\n${yaml}\`\`\`\n`;
}
