// 將舊版 Item.flight / Item.flightInfo 自動轉換為新版 Item.transit（純函式與 Yjs 原地轉換，冪等且不汙染復原紀錄）。
import * as Y from "yjs";
import { AIRPORTS, normalizeFlightNumber, normalizeIata } from "./airports";
import type { Transit, TransitMode, TransitShow } from "./schema";
import { cleanTransit } from "./transit";
import { mapFrom, rootMap } from "./ydoc";

const CN_DIGIT: Record<string, string> = {
    一: "1",
    二: "2",
    三: "3",
    四: "4",
    五: "5",
    六: "6",
    七: "7",
    八: "8",
    九: "9",
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHOW_SET = new Set<TransitShow>(["depart", "arrive", "both"]);
const MODE_SET = new Set<TransitMode>(["flight", "shinkansen", "train", "ferry", "other"]);

function extractTerminalToken(name: string): string | undefined {
    const mZhNum = /第\s*([0-9]+[A-Za-z]?)\s*航廈/.exec(name);
    if (mZhNum) return `T${mZhNum[1].toUpperCase()}`;
    const mZhWord = /第\s*([一二三四五六七八九])\s*航廈/.exec(name);
    if (mZhWord) return `T${CN_DIGIT[mZhWord[1]]}`;
    const mShort = /(?:^|[\s（(])T\s*([0-9]+[A-Za-z]?)(?:$|[\s）)])/i.exec(name);
    if (mShort) return `T${mShort[1].toUpperCase()}`;
    const mEn = /Terminal\s*([0-9]+[A-Za-z]?)/i.exec(name);
    if (mEn) return `T${mEn[1].toUpperCase()}`;
    return undefined;
}

/** 從舊版機場名稱（如「成田機場第 2 航廈」、「桃園國際機場第一航廈」）推測 IATA 代碼與航廈。 */
export function inferAirportFromName(name?: string): { code: string; terminal?: string } | undefined {
    const raw = (name ?? "").trim();
    if (!raw) return undefined;
    const terminal = extractTerminalToken(raw);
    const normalized = raw
        .replace(/國際機場/g, "機場")
        .replace(/台北松山/g, "松山")
        .replace(/東京國際/g, "羽田")
        .replace(/新加坡樟宜/g, "樟宜");

    // 明確指明愛媛時才對應 MYJ；單寫「松山機場」對應台北 TSA
    if (normalized.includes("松山") && normalized.includes("愛媛")) {
        return { code: "MYJ", ...(terminal ? { terminal } : {}) };
    }
    if (normalized.includes("松山機場")) {
        return { code: "TSA", ...(terminal ? { terminal } : {}) };
    }

    // 優先比對完整中文名稱（較長的名稱優先，避免短詞誤配）
    const byNameLen = [...AIRPORTS]
        .filter((a) => !a.name.includes("（"))
        .sort((a, b) => b.name.length - a.name.length);
    for (const a of byNameLen) {
        const base = a.name.replace(/國際機場/g, "機場");
        if (normalized.includes(base)) {
            return { code: a.code, ...(terminal ? { terminal } : {}) };
        }
    }

    // 最後檢查是否含獨立的三碼大寫英文 IATA 代碼
    const upper = raw.toUpperCase();
    for (const m of upper.matchAll(/\b([A-Z]{3})\b/g)) {
        const code = m[1];
        if (AIRPORTS.some((a) => a.code === code)) {
            return { code, ...(terminal ? { terminal } : {}) };
        }
    }
    return undefined;
}

/** 將單筆舊版含 flight 的項目物件轉成含 transit 的物件；不需要轉換時回傳 null。 */
export function migrateLegacyFlightItem(
    rawItem: Record<string, unknown>,
    dayDate: string | undefined,
    placeById: Map<string, { name?: string }>,
): Record<string, unknown> | null {
    if (rawItem.transit !== undefined && rawItem.transit !== null) return null;
    const rawFlight = typeof rawItem.flight === "string" ? rawItem.flight : "";
    if (!SHOW_SET.has(rawFlight as TransitShow)) return null;
    const show = rawFlight as TransitShow;

    const info =
        rawItem.flightInfo && typeof rawItem.flightInfo === "object" && !Array.isArray(rawItem.flightInfo)
            ? (rawItem.flightInfo as Record<string, unknown>)
            : {};

    const rawMode = typeof info.mode === "string" ? info.mode : "flight";
    const mode: TransitMode = MODE_SET.has(rawMode as TransitMode) ? (rawMode as TransitMode) : "flight";

    let number = typeof info.number === "string" ? normalizeFlightNumber(info.number) || undefined : undefined;
    let from = typeof info.from === "string" ? (mode === "flight" ? normalizeIata(info.from) : info.from.trim()) || undefined : undefined;
    let to = typeof info.to === "string" ? (mode === "flight" ? normalizeIata(info.to) : info.to.trim()) || undefined : undefined;
    let fromTerminal = typeof info.fromTerminal === "string" ? info.fromTerminal.trim() || undefined : undefined;
    let toTerminal = typeof info.toTerminal === "string" ? info.toTerminal.trim() || undefined : undefined;
    const legacyTerminal = typeof info.terminal === "string" ? info.terminal.trim() || undefined : undefined;
    if (legacyTerminal) {
        if (show === "arrive" && !toTerminal) toTerminal = legacyTerminal;
        else if (show === "depart" && !fromTerminal) fromTerminal = legacyTerminal;
    }

    const title = typeof rawItem.title === "string" ? rawItem.title : undefined;
    const placeId = typeof rawItem.place === "string" ? rawItem.place : undefined;
    const placeName = placeId ? placeById.get(placeId)?.name : undefined;

    if (mode === "flight") {
        if (show === "arrive" && !to) {
            const inferred = inferAirportFromName(title || placeName);
            if (inferred) {
                to = inferred.code;
                if (!toTerminal && inferred.terminal) toTerminal = inferred.terminal;
            }
        } else if (show === "depart" && !from) {
            const inferred = inferAirportFromName(title || placeName);
            if (inferred) {
                from = inferred.code;
                if (!fromTerminal && inferred.terminal) fromTerminal = inferred.terminal;
            }
        }
    }

    const validDate = dayDate && DATE_RE.test(dayDate) ? dayDate : undefined;
    const start = typeof rawItem.start === "string" && rawItem.start.trim() ? rawItem.start.trim() : undefined;
    const end = typeof rawItem.end === "string" && rawItem.end.trim() ? rawItem.end.trim() : undefined;
    let departDate = typeof info.departDate === "string" ? info.departDate : undefined;
    let departTime = typeof info.departTime === "string" ? info.departTime : undefined;
    let arriveDate = typeof info.arriveDate === "string" ? info.arriveDate : undefined;
    let arriveTime = typeof info.arriveTime === "string" ? info.arriveTime : undefined;

    if (show === "arrive") {
        if (validDate && !arriveDate) arriveDate = validDate;
        if (start && !arriveTime) arriveTime = start;
    } else if (show === "depart") {
        if (validDate && !departDate) departDate = validDate;
        if (start && !departTime) departTime = start;
        if (end && !arriveTime) arriveTime = end;
    } else {
        if (validDate && !departDate) departDate = validDate;
        if (start && !departTime) departTime = start;
        if (validDate && !arriveDate) arriveDate = validDate;
        if (end && !arriveTime) arriveTime = end;
    }

    const transit: Transit = cleanTransit({
        mode,
        show,
        number,
        from,
        fromTerminal,
        to,
        toTerminal,
        departDate,
        departTime,
        arriveDate,
        arriveTime,
    })!;

    const { flight: _f, flightInfo: _fi, ...rest } = rawItem;
    return { ...rest, transit };
}

/** 純函式（不修改原物件）：把整份 raw TripDoc 的舊版 flight / flightInfo 轉成 transit。 */
export function migrateLegacyFlights(raw: unknown): unknown {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const doc = raw as Record<string, unknown>;
    if (!Array.isArray(doc.days)) return raw;

    const placeById = new Map<string, { name?: string }>();
    if (Array.isArray(doc.places)) {
        for (const p of doc.places) {
            if (p && typeof p === "object" && typeof (p as Record<string, unknown>).id === "string") {
                const rec = p as Record<string, unknown>;
                placeById.set(rec.id as string, { name: typeof rec.name === "string" ? rec.name : undefined });
            }
        }
    }

    let changed = false;
    const nextDays = doc.days.map((d) => {
        if (!d || typeof d !== "object" || Array.isArray(d)) return d;
        const day = d as Record<string, unknown>;
        if (!Array.isArray(day.items)) return d;
        const dayDate = typeof day.date === "string" ? day.date : undefined;
        let dayChanged = false;
        const nextItems = day.items.map((it) => {
            if (!it || typeof it !== "object" || Array.isArray(it)) return it;
            const migrated = migrateLegacyFlightItem(it as Record<string, unknown>, dayDate, placeById);
            if (!migrated) return it;
            dayChanged = true;
            return migrated;
        });
        if (!dayChanged) return d;
        changed = true;
        return { ...day, items: nextItems };
    });

    return changed ? { ...doc, days: nextDays } : raw;
}

/** 冪等原地轉換 Y.Doc 內的舊版 flight / flightInfo，預設使用獨立 auto origin 不進入復原紀錄。 */
export function writeMigrateLegacyFlights(doc: Y.Doc, origin: object = { auto: true }): boolean {
    const r = rootMap(doc);
    const daysArr = r.get("days");
    if (!(daysArr instanceof Y.Array)) return false;

    const placeById = new Map<string, { name?: string }>();
    const placesArr = r.get("places");
    if (placesArr instanceof Y.Array) {
        for (const p of placesArr) {
            if (p instanceof Y.Map) {
                const id = p.get("id");
                const name = p.get("name");
                if (typeof id === "string") placeById.set(id, { name: typeof name === "string" ? name : undefined });
            }
        }
    }

    const pending: { map: Y.Map<unknown>; transit: Transit }[] = [];
    for (const d of daysArr) {
        if (!(d instanceof Y.Map)) continue;
        const itemsArr = d.get("items");
        if (!(itemsArr instanceof Y.Array)) continue;
        const dateVal = d.get("date");
        const dayDate = typeof dateVal === "string" ? dateVal : undefined;
        for (const it of itemsArr) {
            if (!(it instanceof Y.Map)) continue;
            if (it.has("transit") && it.get("transit") !== undefined && it.get("transit") !== null) continue;
            const f = it.get("flight");
            if (typeof f !== "string" || !SHOW_SET.has(f as TransitShow)) continue;
            const migrated = migrateLegacyFlightItem(it.toJSON() as Record<string, unknown>, dayDate, placeById);
            if (migrated?.transit) {
                pending.push({ map: it, transit: migrated.transit as Transit });
            }
        }
    }

    if (!pending.length) return false;
    doc.transact(() => {
        for (const { map, transit } of pending) {
            map.set("transit", mapFrom(transit as unknown as Record<string, unknown>));
            map.delete("flight");
            map.delete("flightInfo");
        }
    }, origin);
    return true;
}
