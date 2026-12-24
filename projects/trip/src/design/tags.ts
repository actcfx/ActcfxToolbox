// 標籤的文字和顏色。

// 標籤顏色（白字）；住宿、交通沒有標籤
export const catTag: Record<string, string> = { 景點: "var(--tag-sight)", 美食: "var(--tag-food)", 購物: "var(--tag-shop)", 其他: "var(--tag-other)" };
// 預定（行程本身有訂好的時間，或裡面有預定子行程）、提醒（注意事項）
export const bookedTag = "var(--tag-booked)";
export const remindTag = "var(--tag-other)";
export const priorityTag: Record<string, string> = { 必去: "var(--tag-must)", 想去: "var(--tag-want)" };

// 注意事項的種類：標籤文字和顏色
export const tipTag = {
    pitfall: ["踩雷", "var(--tag-pitfall)"],
    food: ["美食", "var(--tag-food)"],
    info: ["資訊", "var(--tag-info)"],
} as const;
