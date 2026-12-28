// 資訊和注意事項的選項：檢視頁原地編輯時使用
import type { SelectOption } from "@toolbox/shared/ui";
import { remindTag, tipTag } from "./tags";
import { infoIconOf } from "./timeline";

const INFO_KEYS = ["營業時間", "地址", "門票", "集合地點", "預約方式", "訂單", "航班", "入住", "退房", "交通", "其他"];
export const INFO_OPTIONS = (cur = ""): SelectOption[] =>
    (cur && !INFO_KEYS.includes(cur) ? [cur, ...INFO_KEYS] : INFO_KEYS).map((k) => ({ value: k, label: k, icon: infoIconOf(k) }));
export const NOTE_OPTIONS: SelectOption[] = [
    ...(["info", "pitfall", "food"] as const).map((k) => ({ value: k, label: tipTag[k][0], bg: tipTag[k][1] })),
    { value: "remind", label: "提醒", bg: remindTag },
];
