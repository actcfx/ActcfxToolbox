// 旅途中的提醒：什麼時候跳出什麼內容。純函式，方便測試；顯示由 AlertModal.svelte 負責。
import type { TripDoc } from "./schema";
import { MODE_LABEL, TIP_LABEL } from "./schema";
import type { TimedDay, TimedSlot } from "./timeline";
import { MIN, formatDuration, parseOffset } from "./time";

export interface AlertSettings {
    /** 目前項目結束前幾分鐘提醒 */
    beforeEnd: number;
    /** 退房前幾分鐘提醒 */
    beforeCheckout: number;
    /** 出發時間前幾分鐘提醒 */
    beforeLeave: number;
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = { beforeEnd: 10, beforeCheckout: 30, beforeLeave: 5 };

export type AlertKind = "ending" | "leave" | "start" | "reminder" | "checkout" | "late";

export interface TripAlert {
    id: string;
    kind: AlertKind;
    /** 開始顯示的時間 */
    at: number;
    /** 超過這個時間就不再跳出 */
    until: number;
    title: string;
    body: string;
    date: string;
    itemId: string;
    /** 「提早結束」按鈕：打開加碼選項 */
    offerEarly?: boolean;
}

const hhmm = (epoch: number, tz: string) =>
    new Intl.DateTimeFormat("zh-TW", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(epoch));

/** 整個行程所有的提醒（依時間排序） */
export function computeAlerts(doc: TripDoc, timeline: TimedDay[], settings: AlertSettings = DEFAULT_ALERT_SETTINGS): TripAlert[] {
    const out: TripAlert[] = [];
    const stays = new Map(doc.stays.map((s) => [s.id, s]));
    for (const day of timeline) {
        const slots = day.slots.filter((s) => !s.skipped);
        slots.forEach((s, i) => {
            const next: TimedSlot | undefined = slots[i + 1];
            const tz = s.timezone;
            const id = (k: string) => `${k}:${s.date}:${s.item.id}:${s.beginAt}`;

            // 目前項目快結束
            if (s.duration >= settings.beforeEnd + 5 && !s.item.end) {
                const nextText = next
                    ? `下一站 ${next.label}${next.travel ? `，${MODE_LABEL[next.item.travel?.mode ?? "transit"]} ${formatDuration(next.travel)}` : ""}，${hhmm(next.departAt, tz)} 出發`
                    : "這是今天最後一個行程";
                out.push({
                    id: id("ending"), kind: "ending", date: s.date, itemId: s.item.id,
                    at: s.endAt - settings.beforeEnd * MIN, until: s.endAt,
                    title: `${s.label} 還有 ${settings.beforeEnd} 分鐘結束`,
                    body: nextText,
                    offerEarly: true,
                });
            }

            // 該出發了（下一站需要移動，或要提前抵達、等候）
            if (next && (next.travel > 0 || next.leadTime > 0 || next.queue > 0) && next.departAt > s.beginAt) {
                const waitNote = next.leadTime
                    ? `，要提前 ${formatDuration(next.leadTime)} 抵達`
                    : next.queue
                      ? `，等候 ${formatDuration(next.queue)}`
                      : "";
                const fixedText = next.fixed
                    ? `（${hhmm(next.beginAt, tz)} ${next.item.end ? "出發" : "開始"}${waitNote}）`
                    : "";
                out.push({
                    id: id("leave") + ":" + next.item.id, kind: "leave", date: s.date, itemId: next.item.id,
                    at: next.departAt - settings.beforeLeave * MIN, until: next.departAt + 15 * MIN,
                    title: `${hhmm(next.departAt, tz)} 該出發去 ${next.label}`,
                    body: `${next.travel ? `${MODE_LABEL[next.item.travel?.mode ?? "transit"]}約 ${formatDuration(next.travel)}` : ""}${fixedText}`,
                });
            }

            // 項目開始：顯示提醒事項和踩雷資訊
            const tips = s.item.tips ?? s.place?.tips ?? [];
            if (tips.length) {
                out.push({
                    id: id("start"), kind: "start", date: s.date, itemId: s.item.id,
                    at: s.beginAt, until: s.beginAt + 20 * MIN,
                    title: `${s.label} 的注意事項`,
                    body: tips.map((t) => `【${TIP_LABEL[t.kind]}】${t.text}`).join("\n"),
                });
            }

            // 項目自己的提醒（例如 -30m 帶零錢）
            (s.item.reminders ?? []).forEach((r, k) => {
                const off = parseOffset(r.at) ?? 0;
                const at = s.beginAt + off * MIN;
                out.push({
                    id: id(`reminder${k}`), kind: "reminder", date: s.date, itemId: s.item.id,
                    at, until: at + 30 * MIN,
                    title: `提醒：${s.label}`,
                    body: r.text,
                });
            });

            // 退房
            if (s.item.kind === "checkout") {
                const stay = s.item.stay ? stays.get(s.item.stay) : undefined;
                const luggage = stay?.luggage?.after ? "，記得寄放行李" : "";
                out.push({
                    id: id("checkout"), kind: "checkout", date: s.date, itemId: s.item.id,
                    at: s.beginAt - settings.beforeCheckout * MIN, until: s.beginAt,
                    title: `${hhmm(s.beginAt, tz)} 退房${luggage}`,
                    body: stay ? `規定 ${stay.checkOut.time} 前退房` : "",
                });
            }

            // 時間落後：照目前的進度推算，趕不上這個固定時間項目
            const late = s.conflicts.find((c) => c.kind === "late");
            if (late && s.fixed && i > 0) {
                const prev = slots[i - 1];
                out.push({
                    id: id("late") + ":" + Math.round(s.gap), kind: "late", date: s.date, itemId: s.item.id,
                    at: prev.beginAt, until: s.beginAt,
                    title: `可能趕不上 ${s.label}（${hhmm(s.beginAt, tz)}）`,
                    body: `${late.message}。可以考慮跳過前面的項目，或換成備案。`,
                });
            }
        });
    }
    return out.sort((a, b) => a.at - b.at);
}

/** 現在應該跳出的提醒 */
export function dueAlerts(alerts: TripAlert[], now: number, dismissed: Set<string>): TripAlert[] {
    return alerts.filter((a) => a.at <= now && now < a.until && !dismissed.has(a.id));
}
