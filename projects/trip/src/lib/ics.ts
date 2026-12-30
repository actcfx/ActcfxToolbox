// 匯出行事曆（.ics，RFC 5545）。時間一律寫成 UTC，所以任何時區的行事曆都會顯示正確的當地時間。
// 瀏覽器（下載）和 Worker（訂閱網址）共用這個檔案。
import { TRANSIT_META, transitAirportCoords, transitSummaryMeta } from "./transit";
import type { TripDoc } from "./schema";
import { MODE_LABEL, TIP_LABEL } from "./schema";
import { tripTimeline } from "./timeline";
import { formatDuration, formatTime, parseOffset } from "./time";
import { mapsPlaceUrl } from "./links";

function utc(epoch: number): string {
    return new Date(epoch).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function esc(s: string): string {
    return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** 每行最多 75 個位元組，超過要折行（續行以空白開頭） */
function fold(line: string): string {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out: string[] = [];
    let cur = "";
    let size = 0;
    for (const ch of line) {
        const n = enc.encode(ch).length;
        if (size + n > (out.length ? 74 : 75)) {
            out.push(cur);
            cur = "";
            size = 0;
        }
        cur += ch;
        size += n;
    }
    out.push(cur);
    return out.join("\r\n ");
}

function alarm(minutesBefore: number, text: string): string[] {
    const sign = minutesBefore >= 0 ? "-" : "";
    return ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(text)}`, `TRIGGER:${sign}PT${Math.abs(Math.round(minutesBefore))}M`, "END:VALARM"];
}

export interface IcsOptions {
    tripId?: string;
    /** 每個項目開始前的提醒分鐘數；undefined 表示不加預設提醒 */
    defaultAlarm?: number;
    now?: number;
}

export function toIcs(doc: TripDoc, opts: IcsOptions = {}): string {
    const stamp = utc(opts.now ?? Date.now());
    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//tool.actcfx.net//trip//ZH",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        `X-WR-CALNAME:${esc(doc.trip.title)}`,
        `X-WR-TIMEZONE:${doc.trip.timezone}`,
    ];
    const stays = new Map(doc.stays.map((s) => [s.id, s]));
    for (const day of tripTimeline(doc)) {
        for (const s of day.slots) {
            if (s.skipped) continue;
            const desc: string[] = [];
            if (s.travel) desc.push(`交通：${MODE_LABEL[s.item.travel?.mode ?? "transit"]} ${formatDuration(s.travel)}（${formatTime(s.depart, false)} 出發）`);
            if (s.item.transit) {
                const line = transitSummaryMeta(s.item.transit).join("・");
                if (line) desc.push(`${TRANSIT_META[s.item.transit.mode].label}：${line}`);
            }
            if (s.leadTime) desc.push(`提前 ${formatDuration(s.leadTime)} 抵達`);
            if (s.queue) desc.push(`等候 ${formatDuration(s.queue)}`);
            if (s.item.kind && s.item.stay) {
                const st = stays.get(s.item.stay);
                if (st) desc.push(s.item.kind === "checkin" ? `規定入住時間 ${st.checkIn.time}` : `規定退房時間 ${st.checkOut.time}`);
            }
            for (const t of s.item.tips ?? s.place?.tips ?? []) desc.push(`【${TIP_LABEL[t.kind]}】${t.text}`);
            if (s.item.clear) desc.push(`結束後行程：${s.item.clear.name} ${formatDuration(s.item.clear.minutes)}`);
            if (s.item.notes) desc.push(s.item.notes);
            if (s.place?.notes) desc.push(s.place.notes);
            const url = s.place ? mapsPlaceUrl(s.place) : undefined;
            const ev = [
                "BEGIN:VEVENT",
                `UID:${s.item.id}-${s.date}@tool.actcfx.net${opts.tripId ? `/${opts.tripId}` : ""}`,
                `DTSTAMP:${stamp}`,
                `DTSTART:${utc(s.beginAt)}`,
                `DTEND:${utc(Math.max(s.endAt, s.beginAt + 60_000))}`,
                `SUMMARY:${esc(s.label)}`,
            ];
            const fallbackAirport = s.item.transit
                ? transitAirportCoords(s.item.transit, s.item.transit.show === "both" ? "depart" : undefined)
                : undefined;
            const loc = s.place?.address || s.place?.name || fallbackAirport?.name;
            const lat = s.place?.lat ?? fallbackAirport?.lat;
            const lng = s.place?.lng ?? fallbackAirport?.lng;
            if (loc) ev.push(`LOCATION:${esc(loc)}`);
            if (lat !== undefined && lng !== undefined) ev.push(`GEO:${lat};${lng}`);
            if (url) ev.push(`URL:${url}`);
            if (desc.length) ev.push(`DESCRIPTION:${esc(desc.join("\n"))}`);
            // 出發提醒：要移動或要提前抵達、等候的項目
            const leave = (s.beginAt - s.departAt) / 60_000;
            if (leave > 0 && (s.travel || s.leadTime || s.queue)) ev.push(...alarm(leave + 5, `該出發去 ${s.label}`));
            for (const r of s.item.reminders ?? []) ev.push(...alarm(-(parseOffset(r.at) ?? 0), r.text));
            if (s.item.kind === "checkout") ev.push(...alarm(30, "準備退房"));
            if (opts.defaultAlarm !== undefined && !(leave > 0 && (s.travel || s.leadTime || s.queue))) ev.push(...alarm(opts.defaultAlarm, s.label));
            ev.push("END:VEVENT");
            lines.push(...ev);
        }
    }
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
}
