// 交通班次（班機、新幹線、電車、船、其他）的運具設定、名稱與航線文字、座位格式、座標與跨時區／跨日時間計算。
import type { IconName } from "@toolbox/shared/icons";
import { airportByCode, formatAirportName, normalizeFlightNumber, normalizeIata } from "./airports";
import type { Transit, TransitMode } from "./schema";
import { MIN, parseTime, zonedToEpoch } from "./time";

export interface TransitMeta {
    label: string;
    createTitle: string;
    icon: IconName;
    travelMode: "大眾運輸" | "步行" | "開車" | "飛機";
    departAction: string;
    arriveAction: string;
    lineLabel?: string;
    linePlaceholder?: string;
    typeLabel?: string;
    typePlaceholder?: string;
    numberLabel: string;
    numberPlaceholder: string;
    fromLabel: string;
    fromPlaceholder: string;
    fromSubLabel: string;
    fromSubPlaceholder: string;
    toLabel: string;
    toPlaceholder: string;
    toSubLabel: string;
    toSubPlaceholder: string;
    departTimeLabel: string;
    arriveTimeLabel: string;
    leadLabel: string;
    leadPlaceholder: string;
    leadText: string;
    clearLabel?: string;
    clearName?: string;
    clearPlaceholder?: string;
    clearIcon?: IconName;
    durationWord: string;
    hasRailFields: boolean;
    hasClear: boolean;
    usesIata: boolean;
}

export const TRANSIT_MODE_ORDER: TransitMode[] = ["flight", "shinkansen", "train", "ferry", "other"];

export const TRANSIT_META: Record<TransitMode, TransitMeta> = {
    flight: {
        label: "班機",
        createTitle: "新增班機",
        icon: "plane",
        travelMode: "飛機",
        departAction: "起飛",
        arriveAction: "降落",
        numberLabel: "航班號碼",
        numberPlaceholder: "例如：JX800",
        fromLabel: "出發機場",
        fromPlaceholder: "代碼或機場，如 TPE",
        fromSubLabel: "出發航廈",
        fromSubPlaceholder: "如 T1",
        toLabel: "抵達機場",
        toPlaceholder: "代碼或機場，如 NRT",
        toSubLabel: "抵達航廈",
        toSubPlaceholder: "如 T2",
        departTimeLabel: "起飛時間",
        arriveTimeLabel: "降落時間",
        leadLabel: "提前到機場",
        leadPlaceholder: "150",
        leadText: "到機場",
        clearLabel: "入關時間",
        clearName: "入關",
        clearPlaceholder: "60",
        clearIcon: "passport",
        durationWord: "飛行",
        hasRailFields: false,
        hasClear: true,
        usesIata: true,
    },
    shinkansen: {
        label: "新幹線",
        createTitle: "新增新幹線",
        icon: "tram",
        travelMode: "大眾運輸",
        departAction: "發車",
        arriveAction: "抵達",
        lineLabel: "路線",
        linePlaceholder: "例如：東海道新幹線",
        typeLabel: "車種",
        typePlaceholder: "例如：のぞみ",
        numberLabel: "車次",
        numberPlaceholder: "例如：25",
        fromLabel: "出發站",
        fromPlaceholder: "輸入出發站或貼上地圖網址",
        fromSubLabel: "出發月台",
        fromSubPlaceholder: "如 14 號",
        toLabel: "抵達站",
        toPlaceholder: "輸入抵達站或貼上地圖網址",
        toSubLabel: "抵達月台",
        toSubPlaceholder: "如 11 號",
        departTimeLabel: "發車時間",
        arriveTimeLabel: "抵達時間",
        leadLabel: "提前到站",
        leadPlaceholder: "15",
        leadText: "到站",
        durationWord: "車程",
        hasRailFields: true,
        hasClear: false,
        usesIata: false,
    },
    train: {
        label: "電車",
        createTitle: "新增電車",
        icon: "tram",
        travelMode: "大眾運輸",
        departAction: "發車",
        arriveAction: "抵達",
        lineLabel: "路線",
        linePlaceholder: "例如：成田特快 N'EX",
        typeLabel: "車種",
        typePlaceholder: "例如：特急",
        numberLabel: "車次",
        numberPlaceholder: "例如：9",
        fromLabel: "出發站",
        fromPlaceholder: "輸入出發站或貼上地圖網址",
        fromSubLabel: "出發月台",
        fromSubPlaceholder: "如 2 號",
        toLabel: "抵達站",
        toPlaceholder: "輸入抵達站或貼上地圖網址",
        toSubLabel: "抵達月台",
        toSubPlaceholder: "如 3 號",
        departTimeLabel: "發車時間",
        arriveTimeLabel: "抵達時間",
        leadLabel: "提前到站",
        leadPlaceholder: "10",
        leadText: "到站",
        durationWord: "車程",
        hasRailFields: true,
        hasClear: false,
        usesIata: false,
    },
    ferry: {
        label: "船",
        createTitle: "新增船班",
        icon: "route",
        travelMode: "大眾運輸",
        departAction: "開船",
        arriveAction: "靠岸",
        numberLabel: "船班名稱",
        numberPlaceholder: "例如：東京灣渡輪 101",
        fromLabel: "出發港",
        fromPlaceholder: "輸入出發港或貼上地圖網址",
        fromSubLabel: "出發碼頭",
        fromSubPlaceholder: "如 3 號",
        toLabel: "抵達港",
        toPlaceholder: "輸入抵達港或貼上地圖網址",
        toSubLabel: "抵達碼頭",
        toSubPlaceholder: "如 1 號",
        departTimeLabel: "開船時間",
        arriveTimeLabel: "靠岸時間",
        leadLabel: "提前報到",
        leadPlaceholder: "30",
        leadText: "報到",
        clearLabel: "下船／通關",
        clearName: "下船",
        clearPlaceholder: "15",
        clearIcon: "wait",
        durationWord: "航程",
        hasRailFields: false,
        hasClear: true,
        usesIata: false,
    },
    other: {
        label: "其他",
        createTitle: "新增交通班次",
        icon: "route",
        travelMode: "大眾運輸",
        departAction: "出發",
        arriveAction: "抵達",
        numberLabel: "班次或名稱",
        numberPlaceholder: "例如：高速巴士 12",
        fromLabel: "出發地",
        fromPlaceholder: "輸入出發地或貼上地圖網址",
        fromSubLabel: "乘車處",
        fromSubPlaceholder: "如南口",
        toLabel: "抵達地",
        toPlaceholder: "輸入抵達地或貼上地圖網址",
        toSubLabel: "下車處",
        toSubPlaceholder: "如北口",
        departTimeLabel: "出發時間",
        arriveTimeLabel: "抵達時間",
        leadLabel: "提前抵達",
        leadPlaceholder: "10",
        leadText: "抵達",
        durationWord: "車程",
        hasRailFields: false,
        hasClear: false,
        usesIata: false,
    },
};

export function transitStopName(mode: TransitMode, stop?: string, sub?: string): string {
    if (mode === "flight") return formatAirportName(stop, sub);
    return [stop?.trim(), sub?.trim()].filter(Boolean).join(" ");
}

export function transitCodeText(t?: Partial<Transit>): string {
    if (!t) return "";
    const mode = t.mode ?? "flight";
    if (mode === "flight") return normalizeFlightNumber(t.number);
    if (mode === "shinkansen" || mode === "train") {
        return [t.line?.trim(), t.trainType?.trim(), t.number?.trim()].filter(Boolean).join(" ");
    }
    return t.number?.trim() ?? "";
}

export function transitCarText(car?: string): string {
    const c = car?.trim() ?? "";
    if (!c) return "";
    return /^\d+$/.test(c) ? `${c} 號車` : c;
}

export function transitSeatText(t?: Partial<Transit>): string {
    if (!t) return "";
    const mode = t.mode ?? "flight";
    const seat = t.seat?.trim() ?? "";
    const car = mode === "shinkansen" || mode === "train" ? transitCarText(t.car) : "";
    if (car && seat) return `${car} ${seat}`;
    if (car) return car;
    if (seat) return `座位 ${seat}`;
    return "";
}

export function transitDisplayName(
    t?: Partial<Transit>,
    fallback?: string,
    leg?: "depart" | "arrive",
): string {
    if (!t) return fallback?.trim() ?? "";
    const mode = t.mode ?? "flight";
    const target = leg ?? t.show;
    const dep = transitStopName(mode, t.from, t.fromTerminal);
    const arr = transitStopName(mode, t.to, t.toTerminal);
    if (target === "depart" && dep) return dep;
    if (target === "arrive" && arr) return arr;
    if (target === "both") {
        if (dep && arr) return `${dep} → ${arr}`;
        if (dep) return dep;
        if (arr) return arr;
    }
    const fb = fallback?.trim();
    if (fb) return fb;
    return transitCodeText(t);
}

export function transitRouteText(t?: Partial<Transit>): string {
    if (!t) return "";
    const mode = t.mode ?? "flight";
    const from = mode === "flight" ? normalizeIata(t.from) : (t.from?.trim() ?? "");
    const to = mode === "flight" ? normalizeIata(t.to) : (t.to?.trim() ?? "");
    if (from && to) return `${from} → ${to}`;
    if (from) return `${from} 出發`;
    if (to) return `前往 ${to}`;
    return "";
}

function detailedStopLabel(mode: TransitMode, stop?: string, sub?: string): string {
    if (mode === "flight") {
        const code = normalizeIata(stop);
        if (!code) return "";
        const name = formatAirportName(code, sub);
        return airportByCode(code) ? `${name} (${code})` : name;
    }
    return transitStopName(mode, stop, sub);
}

export function transitRouteParts(t?: Partial<Transit>): { fromLabel: string; toLabel: string } {
    if (!t) return { fromLabel: "", toLabel: "" };
    const mode = t.mode ?? "flight";
    return {
        fromLabel: detailedStopLabel(mode, t.from, t.fromTerminal),
        toLabel: detailedStopLabel(mode, t.to, t.toTerminal),
    };
}

export function transitSummaryMeta(t?: Partial<Transit>): string[] {
    if (!t) return [];
    const code = transitCodeText(t);
    const route = transitRouteText(t);
    const seat = transitSeatText(t);
    return [code, route, seat].filter(Boolean);
}

export function transitAirportCoords(
    t?: Partial<Transit>,
    leg?: "depart" | "arrive",
): { lat: number; lng: number; name: string } | undefined {
    if (!t || t.mode !== "flight") return undefined;
    const which = leg ?? (t.show === "depart" ? "depart" : t.show === "arrive" ? "arrive" : undefined);
    const code = which === "depart" ? t.from : which === "arrive" ? t.to : undefined;
    const sub = which === "depart" ? t.fromTerminal : which === "arrive" ? t.toTerminal : undefined;
    const entry = airportByCode(code);
    if (!entry) return undefined;
    return { lat: entry.lat, lng: entry.lng, name: formatAirportName(entry.code, sub) };
}

export function transitHasDepart(t?: Partial<Transit>): boolean {
    return t?.show === "depart" || t?.show === "both";
}

export function transitHasArrive(t?: Partial<Transit>): boolean {
    return t?.show === "arrive" || t?.show === "both";
}

export function transitDurationMin(
    t: Partial<Transit>,
    fallbackDate: string,
    fallbackTz: string,
    startTime?: string,
    endTime?: string,
): number | undefined {
    const depTimeStr = t.departTime || startTime;
    const arrTimeStr = t.arriveTime || endTime;
    const depMin = parseTime(depTimeStr);
    const arrMin = parseTime(arrTimeStr);
    if (depMin === undefined || arrMin === undefined) return undefined;
    const depDate = t.departDate || fallbackDate;
    const arrDate = t.arriveDate || depDate;
    if (!depDate || !arrDate) return undefined;
    const mode = t.mode ?? "flight";
    const depTz = (mode === "flight" ? airportByCode(t.from)?.tz : undefined) || fallbackTz;
    const arrTz = (mode === "flight" ? airportByCode(t.to)?.tz : undefined) || fallbackTz;
    const depEpoch = zonedToEpoch(depDate, depMin, depTz);
    const arrEpoch = zonedToEpoch(arrDate, arrMin, arrTz);
    return Math.round((arrEpoch - depEpoch) / MIN);
}

/** 將「2027-03-01」格式化為「3/1」 */
export function shortMonthDay(iso?: string): string {
    if (!iso) return "";
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return `${Number(m[1])}/${Number(m[2])}`;
}

export interface RawTransitInput {
    mode?: TransitMode;
    show?: Transit["show"];
    line?: string;
    trainType?: string;
    number?: string;
    car?: string;
    seat?: string;
    from?: string;
    fromTerminal?: string;
    fromPlace?: string;
    to?: string;
    toTerminal?: string;
    toPlace?: string;
    departDate?: string;
    departTime?: string;
    arriveDate?: string;
    arriveTime?: string;
}

export function cleanTransit(input?: RawTransitInput): Transit | undefined {
    if (!input || !input.show) return undefined;
    const mode: TransitMode = input.mode ?? "flight";
    const isRail = mode === "shinkansen" || mode === "train";
    const isFlight = mode === "flight";

    const line = isRail ? input.line?.trim() || undefined : undefined;
    const trainType = isRail ? input.trainType?.trim() || undefined : undefined;
    const car = isRail ? input.car?.trim() || undefined : undefined;
    const number = isFlight ? normalizeFlightNumber(input.number) || undefined : input.number?.trim() || undefined;
    const seat = input.seat?.trim() || undefined;

    const fromRaw = isFlight ? normalizeIata(input.from) : (input.from?.trim() ?? "");
    const toRaw = isFlight ? normalizeIata(input.to) : (input.to?.trim() ?? "");
    const from = isFlight ? (/^[A-Z]{3}$/.test(fromRaw) ? fromRaw : undefined) : fromRaw || undefined;
    const to = isFlight ? (/^[A-Z]{3}$/.test(toRaw) ? toRaw : undefined) : toRaw || undefined;

    const fromTerminal = input.fromTerminal?.trim() || undefined;
    const toTerminal = input.toTerminal?.trim() || undefined;
    const fromPlace = input.fromPlace?.trim() || undefined;
    const toPlace = input.toPlace?.trim() || undefined;
    const departDate = input.departDate?.trim() || undefined;
    const departTime = input.departTime?.trim() || undefined;
    const arriveDate = input.arriveDate?.trim() || undefined;
    const arriveTime = input.arriveTime?.trim() || undefined;

    return {
        mode,
        show: input.show,
        ...(line ? { line } : {}),
        ...(trainType ? { trainType } : {}),
        ...(number ? { number } : {}),
        ...(car ? { car } : {}),
        ...(seat ? { seat } : {}),
        ...(from ? { from } : {}),
        ...(fromTerminal ? { fromTerminal } : {}),
        ...(fromPlace ? { fromPlace } : {}),
        ...(to ? { to } : {}),
        ...(toTerminal ? { toTerminal } : {}),
        ...(toPlace ? { toPlace } : {}),
        ...(departDate ? { departDate } : {}),
        ...(departTime ? { departTime } : {}),
        ...(arriveDate ? { arriveDate } : {}),
        ...(arriveTime ? { arriveTime } : {}),
    };
}
