// 成員的顏色：行程、分帳和線上的人都從這裡取得，同一個人到處都是同樣的顏色
import type { Member } from "./schema";

/** 成員沒有設定顏色時，依順序使用 */
export const DEFAULT_MEMBER_COLORS = ["#8575bf", "#76b1c0", "#e5484d", "#30a46c", "#f76b15", "#12a594"];

/** 成員的顏色：沒有設定時依順序。已經刪除的成員用第一個顏色 */
export function memberColor(members: Member[], id: string): string {
    const i = members.findIndex((m) => m.id === id);
    return members[i]?.color ?? DEFAULT_MEMBER_COLORS[Math.max(0, i) % DEFAULT_MEMBER_COLORS.length];
}
