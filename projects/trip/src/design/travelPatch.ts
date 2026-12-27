// 交通編輯表單的資料轉換與純邏輯：頂層交通分類、大眾運輸多段路線、轉乘／直通運轉限制與自動加總。
import type { IconName } from "@toolbox/shared/icons";
import { minutesOk } from "@toolbox/shared/ui/numberInput";
import { calcDurationMin, calcEndTime, formatTimeMin, normalizeTime, parseTimeMin, rollPastMidnight } from "@toolbox/shared/ui/timeInput";
import { MAX_HOUR } from "./clock";
import { buildGoogleMapsDirectionsUrl, type DirectionsPoint } from "../lib/mapsApi";
import type { Leg, NextTrain, TransitStepMode, TravelInfo, TravelLink, TravelMeta, TravelMode, TravelStep } from "./types";
import { durText } from "./timeline";

export type { TravelMode };

export const TRAVEL_MODES: TravelMode[] = ["大眾運輸", "步行", "開車", "飛機"];

export const MODE_TO_ICON: Record<TravelMode, IconName> = {
    大眾運輸: "tram",
    步行: "walk",
    開車: "car",
    飛機: "plane",
};

export const TRANSIT_STEP_MODES: TransitStepMode[] = ["電車", "地鐵", "新幹線", "火車", "公車", "計程車", "步行", "飛機"];

export const STEP_MODE_TO_ICON: Record<TransitStepMode, IconName> = {
    電車: "tram",
    地鐵: "tram",
    新幹線: "tram",
    火車: "tram",
    公車: "tram",
    計程車: "car",
    步行: "walk",
    飛機: "plane",
};

export const SCHEDULED_STEP_MODES: ReadonlySet<TransitStepMode> = new Set([
    "電車",
    "地鐵",
    "新幹線",
    "火車",
    "公車",
    "飛機",
]);

export const RAIL_DIRECT_MODES: ReadonlySet<TransitStepMode> = new Set(["電車", "地鐵"]);

/**
 * 判斷分段交通工具是否屬於可填寫車種、車次與時刻表的排班工具。
 */
export function isScheduledStepMode(mode: TransitStepMode): boolean {
    return SCHEDULED_STEP_MODES.has(mode);
}

/**
 * 判斷分段是否屬於乘車或乘機運具（排除步行）。
 */
export function isVehicleStepMode(mode: TransitStepMode): boolean {
    return mode !== "步行";
}

/**
 * 判斷相鄰兩段之間允許顯示的銜接方式：步行相鄰無銜接；兩段運具間允許轉乘；電車與地鐵互轉（含同運具）允許直通運轉。
 */
export function allowedLinkKinds(prevMode: TransitStepMode, curMode: TransitStepMode): { transfer: boolean; direct: boolean } {
    const transfer = isVehicleStepMode(prevMode) && isVehicleStepMode(curMode);
    const direct = RAIL_DIRECT_MODES.has(prevMode) && RAIL_DIRECT_MODES.has(curMode);
    return { transfer, direct };
}

/**
 * 格式化單一分段顯示標題：既有電車圖示且已填入路線、車種或車次時，省略多餘的「電車」前綴。
 */
export function formatStepTitle(step: { mode: TransitStepMode; line?: string; trainType?: string; trainNo?: string }): string {
    const line = (step.line || "").trim();
    const trainType = (step.trainType || "").trim();
    const trainNo = (step.trainNo || "").trim();
    const details = [line, trainType, trainNo].filter(Boolean);
    if (step.mode === "電車" && details.length > 0) {
        return details.join(" ");
    }
    return [step.mode, ...details].join(" ");
}

export interface TravelLinkDraft {
    kind: "transfer" | "direct";
    station: string;
    minutes: string;
}

export interface NextTrainDraft {
    depart: string;
    arrive: string;
    trainType: string;
    trainNo: string;
}

export interface TravelStepDraft {
    mode: TransitStepMode;
    minutes: string;
    depart: string;
    arrive: string;
    line: string;
    trainType: string;
    trainNo: string;
    from: string;
    to: string;
    nextTrains: NextTrainDraft[];
    note: string;
    link: TravelLinkDraft;
}

export interface TravelEditorDraft {
    from: string;
    to: string;
    mode: TravelMode;
    minutes: string;
    depart: string;
    arrive: string;
    steps: TravelStepDraft[];
    autoText: string;
    pinned: boolean;
    source?: "google" | "navitime" | "estimate" | "unavailable";
    reason?: string;
    originPoint?: DirectionsPoint;
    destPoint?: DirectionsPoint;
}

export interface TravelEditorResult {
    mode: TravelMode;
    minutes: number;
    depart: string;
    arrive: string;
    steps: TravelStep[];
    auto?: boolean;
}

function cleanTimeStr(raw?: string): string {
    const trimmed = (raw || "").trim();
    if (!trimmed) return "";
    const norm = normalizeTime(trimmed, MAX_HOUR);
    return norm.valid ? norm.value : trimmed;
}

/**
 * 計算單一分段的實際分鐘數（優先採用已填數字，否則由出發與抵達時間推算）。
 */
export function stepEffectiveMinutes(step: { minutes?: number | string; depart?: string; arrive?: string }): number {
    if (typeof step.minutes === "number") {
        if (Number.isFinite(step.minutes) && step.minutes >= 0) return Math.round(step.minutes);
    } else if (typeof step.minutes === "string" && step.minutes.trim() !== "") {
        const n = Number(step.minutes);
        if (Number.isFinite(n) && n >= 0) return Math.round(n);
    }
    if (step.depart && step.arrive) {
        const calc = calcDurationMin(cleanTimeStr(step.depart), cleanTimeStr(step.arrive));
        if (calc !== null && calc >= 0) return calc;
    }
    return 0;
}

/**
 * 計算段落之間銜接的分鐘數（只有轉乘會計入時間，直通運轉一律為 0）。
 */
export function linkEffectiveMinutes(link?: { kind: "transfer" | "direct"; minutes?: number | string }): number {
    if (!link || link.kind !== "transfer") return 0;
    const raw =
        typeof link.minutes === "number"
            ? link.minutes
            : link.minutes !== undefined && link.minutes.trim() !== ""
              ? Number(link.minutes)
              : NaN;
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
}

/** 轉乘時間可以儲存；步行相鄰或直通運轉時沒有這個欄位 */
export function linkMinutesOk(prevMode: TransitStepMode, curMode: TransitStepMode, link: TravelLinkDraft): boolean {
    const allowed = allowedLinkKinds(prevMode, curMode);
    return !allowed.transfer || (allowed.direct && link.kind === "direct") || minutesOk(link.minutes);
}

/**
 * 依相鄰運具規則正規化兩段間的銜接設定；步行相鄰時回傳 undefined，不允許直通運轉時改為轉乘。
 */
export function normalizeLinkForPair(
    prevMode: TransitStepMode,
    curMode: TransitStepMode,
    link?: TravelLink | TravelLinkDraft,
): TravelLink | undefined {
    const allowed = allowedLinkKinds(prevMode, curMode);
    if (!allowed.transfer) return undefined;
    const kind: "transfer" | "direct" = link?.kind === "direct" && allowed.direct ? "direct" : "transfer";
    const station = (link?.station || "").trim();
    const min = kind === "transfer" ? linkEffectiveMinutes({ kind, minutes: link?.minutes }) : 0;
    const out: TravelLink = { kind };
    if (station) out.station = station;
    if (kind === "transfer" && min > 0) out.minutes = min;
    return out;
}

/**
 * 加總所有分段的搭乘時間與合法的段間轉乘時間（步行相鄰或直通運轉不計轉乘時間）。
 */
export function calcStepsTotalMinutes(
    steps: Array<{
        mode?: TransitStepMode;
        minutes?: number | string;
        depart?: string;
        arrive?: string;
        link?: { kind: "transfer" | "direct"; minutes?: number | string };
    }>,
): number {
    return steps.reduce((sum, s, i) => {
        let linkMin = 0;
        if (i > 0) {
            const prevMode = steps[i - 1]?.mode;
            const curMode = s.mode;
            if (prevMode && curMode) {
                const allowed = allowedLinkKinds(prevMode, curMode);
                if (allowed.transfer) {
                    const effKind = s.link?.kind === "direct" && allowed.direct ? "direct" : "transfer";
                    linkMin = linkEffectiveMinutes({ kind: effKind, minutes: s.link?.minutes });
                }
            } else {
                linkMin = linkEffectiveMinutes(s.link);
            }
        }
        return sum + stepEffectiveMinutes(s) + linkMin;
    }, 0);
}

/**
 * 格式化兩段之間的轉乘或直通運轉前綴文字。
 */
export function formatLinkPrefix(link?: TravelLink): string {
    if (!link) return "";
    const station = (link.station || "").trim();
    if (link.kind === "direct") {
        return station ? `直通運轉（${station}）` : "直通運轉";
    }
    const min = link.minutes && link.minutes > 0 ? Math.round(link.minutes) : 0;
    if (station && min > 0) return `${station}轉乘 ${durText(min)}`;
    if (station) return `${station}轉乘`;
    if (min > 0) return `轉乘 ${durText(min)}`;
    return "";
}

/**
 * 將單一下班車資訊轉為表單草稿。
 */
export function nextTrainToDraft(nt?: NextTrain | null): NextTrainDraft {
    return {
        depart: nt?.depart ?? "",
        arrive: nt?.arrive ?? "",
        trainType: nt?.trainType ?? "",
        trainNo: nt?.trainNo ?? "",
    };
}

/**
 * 格式化單一分段的起點與終點摘要。
 */
export function formatStepRoute(from?: string, to?: string): string {
    const f = (from || "").trim();
    const t = (to || "").trim();
    if (f && t) return `${f} → ${t}`;
    if (f) return `從 ${f}`;
    if (t) return `至 ${t}`;
    return "";
}

/**
 * 格式化單一備用下班車顯示文字（時間區間＋車種＋車次）。
 */
export function formatNextTrain(nt: NextTrain): string {
    const depart = cleanTimeStr(nt.depart);
    const arrive = cleanTimeStr(nt.arrive);
    const trainType = (nt.trainType || "").trim();
    const trainNo = (nt.trainNo || "").trim();
    const span = depart && arrive ? spanText(depart, arrive) : depart || (arrive ? `${arrive} 抵達` : "");
    const trainLabel = [trainType, trainNo].filter(Boolean).join(" ");
    return [span, trainLabel].filter(Boolean).join(" ");
}

/**
 * 將單一結構化分段轉為表單編輯草稿。
 */
export function stepToDraft(step?: TravelStep | null): TravelStepDraft {
    const mode: TransitStepMode = step?.mode && TRANSIT_STEP_MODES.includes(step.mode) ? step.mode : "電車";
    const depart = step?.depart ?? "";
    const arrive = step?.arrive ?? "";
    const calcMin = depart && arrive ? calcDurationMin(depart, arrive) : null;
    const minutes =
        calcMin !== null && (step?.minutes === undefined || calcMin === step.minutes)
            ? ""
            : step?.minutes !== undefined
              ? String(step.minutes)
              : "";
    const kind = step?.link?.kind === "direct" ? "direct" : "transfer";
    return {
        mode,
        minutes,
        depart,
        arrive,
        line: step?.line ?? "",
        trainType: step?.trainType ?? "",
        trainNo: step?.trainNo ?? "",
        from: step?.from ?? "",
        to: step?.to ?? "",
        nextTrains: (step?.nextTrains ?? []).map((nt) => nextTrainToDraft(nt)),
        note: step?.note ?? "",
        link: {
            kind,
            station: step?.link?.station ?? "",
            minutes: kind === "transfer" && step?.link?.minutes && step.link.minutes > 0 ? String(step.link.minutes) : "",
        },
    };
}

function normalizeNextTrain(nt: NextTrain | NextTrainDraft): NextTrain | null {
    const depart = cleanTimeStr(nt.depart);
    const arrive = cleanTimeStr(nt.arrive);
    const trainType = (nt.trainType || "").trim();
    const trainNo = (nt.trainNo || "").trim();
    const out: NextTrain = {};
    if (depart) out.depart = depart;
    if (arrive) out.arrive = arrive;
    if (trainType) out.trainType = trainType;
    if (trainNo) out.trainNo = trainNo;
    return Object.keys(out).length ? out : null;
}

function normalizeStepData(
    input: {
        mode: TransitStepMode;
        minutes?: number | string;
        depart?: string;
        arrive?: string;
        line?: string;
        trainType?: string;
        trainNo?: string;
        from?: string;
        to?: string;
        nextTrains?: Array<NextTrain | NextTrainDraft>;
        note?: string;
        link?: TravelLink | TravelLinkDraft;
    },
    prevMode: TransitStepMode | null,
): TravelStep {
    const mode: TransitStepMode = TRANSIT_STEP_MODES.includes(input.mode) ? input.mode : "電車";
    const depart = cleanTimeStr(input.depart);
    const arrive = cleanTimeStr(input.arrive);
    const minutes = stepEffectiveMinutes({ minutes: input.minutes, depart, arrive });
    const scheduled = isScheduledStepMode(mode);
    const line = scheduled ? (input.line || "").trim() : "";
    const trainType = scheduled ? (input.trainType || "").trim() : "";
    const trainNo = scheduled ? (input.trainNo || "").trim() : "";
    const nextTrains = scheduled
        ? (input.nextTrains ?? []).map((nt) => normalizeNextTrain(nt)).filter((nt): nt is NextTrain => nt !== null)
        : [];
    const from = (input.from || "").trim();
    const to = (input.to || "").trim();
    const note = (input.note || "").trim();

    const out: TravelStep = { mode };
    const hasExplicitMin =
        typeof input.minutes === "number"
            ? Number.isFinite(input.minutes)
            : typeof input.minutes === "string" && input.minutes.trim() !== "";
    if (minutes > 0 || hasExplicitMin) out.minutes = minutes;
    if (depart) out.depart = depart;
    if (arrive) out.arrive = arrive;
    if (line) out.line = line;
    if (trainType) out.trainType = trainType;
    if (trainNo) out.trainNo = trainNo;
    if (from) out.from = from;
    if (to) out.to = to;
    if (nextTrains.length) out.nextTrains = nextTrains;
    if (note) out.note = note;
    if (prevMode) {
        const cleaned = normalizeLinkForPair(prevMode, mode, input.link);
        if (cleaned) out.link = cleaned;
    }
    return out;
}

/**
 * 將分段編輯草稿轉為儲存用結構化分段資料。
 */
export function draftToStep(draft: TravelStepDraft, prevMode: TransitStepMode | null): TravelStep {
    return normalizeStepData(draft, prevMode);
}

/**
 * 將現有交通資料轉為編輯表單初始值。
 */
export function travelToDraft(
    from: string,
    to: string,
    travel: TravelInfo | undefined,
    pinned: boolean,
    autoText: string,
    meta?: TravelMeta,
    fallbackMode: TravelMode = "大眾運輸",
): TravelEditorDraft {
    const mode = travel?.mode ?? fallbackMode;
    const travelMin = travel && travel.minutes > 0 ? String(travel.minutes) : "";
    const steps = (meta?.steps ?? []).map((s) => stepToDraft(s));
    const depart = meta?.depart ?? travel?.depart ?? "";
    const arrive = meta?.arrive ?? "";
    const calcMin = depart && arrive ? calcDurationMin(depart, arrive) : null;
    const minutes =
        steps.length > 0
            ? travelMin
            : calcMin !== null && (!travelMin || calcMin === Number(travelMin))
              ? ""
              : travelMin;
    return {
        from,
        to,
        mode,
        minutes,
        depart,
        arrive,
        steps,
        autoText,
        pinned,
        ...(!pinned && meta?.source ? { source: meta.source } : {}),
        ...(!pinned && meta?.reason ? { reason: meta.reason } : {}),
    };
}

/**
 * 跨過半夜的分段：比前一個時間早的凌晨時間當成隔天（23:50 出發、00:20 抵達 → 24:20），一段接著一段往下看。
 */
export function rollStepTimes<N extends { depart?: string; arrive?: string }, S extends { depart?: string; arrive?: string; nextTrains?: N[] }>(steps: S[]): S[] {
    let prev = "";
    const roll = (base: string, t?: string) => (t ? rollPastMidnight(base, t) : t);
    return steps.map((s) => {
        const depart = roll(prev, s.depart);
        const arrive = roll(depart || prev, s.arrive);
        const nextTrains = s.nextTrains?.map((nt) => {
            const nd = roll(depart || prev, nt.depart);
            return { ...nt, ...(nd ? { depart: nd } : {}), ...(nt.arrive ? { arrive: roll(nd || depart || prev, nt.arrive) } : {}) };
        });
        prev = arrive || depart || prev;
        return { ...s, ...(depart ? { depart } : {}), ...(arrive ? { arrive } : {}), ...(nextTrains ? { nextTrains } : {}) };
    });
}

// 顯示用：抵達比出發早就是隔天（夜車 23:00 → 07:00 是 31:00，顯示成 07:00 隔天）
function spanText(depart: string, arrive: string): string {
    const d = parseTimeMin(depart);
    const a = parseTimeMin(arrive);
    return `${depart}–${d !== null && a !== null && a < d ? formatTimeMin(a + 1440) : arrive}`;
}

function formatTimeSpan(depart: string | undefined, arrive: string | undefined, minutes: number): string {
    if (depart && arrive) return spanText(depart, arrive);
    if (depart && Number.isFinite(minutes) && minutes > 0) {
        const autoArr = calcEndTime(depart, String(Math.round(minutes)));
        return autoArr ? `${depart}–${autoArr}` : `${depart} 出發`;
    }
    if (depart) return `${depart} 出發`;
    if (arrive) return `${arrive} 抵達`;
    return "";
}

/**
 * 依交通方式與結構化分段或起訖時間合成時間軸展開用的交通列表（每段一列）。
 */
export function buildTravelLegs(mode: TravelMode, minutes: number, meta?: TravelMeta): Leg[] | undefined {
    const steps = meta?.steps;
    if (mode === "大眾運輸" && steps?.length) {
        return steps.map((s, i): Leg => {
            const sm = stepEffectiveMinutes(s);
            const head = formatStepTitle(s);
            const routeText = formatStepRoute(s.from, s.to);
            const parts: string[] = [];
            if (head) parts.push(head);
            if (routeText) parts.push(routeText);
            const span = formatTimeSpan(s.depart, s.arrive, sm);
            if (span) parts.push(span);
            if (sm > 0) parts.push(durText(sm));
            if (s.note) parts.push(s.note);
            const nextTexts = (s.nextTrains ?? []).map((nt) => formatNextTrain(nt)).filter(Boolean);
            if (nextTexts.length) parts.push(`下班車 ${nextTexts.join(" / ")}`);
            const body = parts.join("・");
            const effLink = i > 0 ? normalizeLinkForPair(steps[i - 1].mode, s.mode, s.link) : undefined;
            const prefix = formatLinkPrefix(effLink);
            return [STEP_MODE_TO_ICON[s.mode], prefix ? `${prefix} → ${body}` : body];
        });
    }
    if (meta?.depart || meta?.arrive) {
        const span = formatTimeSpan(meta.depart, meta.arrive, minutes);
        const parts = [mode, span, Number.isFinite(minutes) && minutes > 0 ? durText(Math.round(minutes)) : ""].filter(Boolean);
        return [[MODE_TO_ICON[mode], parts.join("・")]];
    }
    return undefined;
}

export interface TravelDetailNextTrain {
    span: string;
    label: string;
}

export interface TravelDetailStep {
    mode: TransitStepMode;
    iconName: IconName;
    title: string;
    route: string;
    timeSpan: string;
    duration: string;
    note: string;
    nextTrains: TravelDetailNextTrain[];
    link?: { kind: "transfer" | "direct"; station: string; duration: string; label: string };
}

export interface TravelDetailData {
    from: string;
    to: string;
    mode: TravelMode;
    iconName: IconName;
    duration: string;
    timeSpan: string;
    pinned: boolean;
    autoText: string;
    source?: "google" | "navitime" | "estimate" | "unavailable";
    reason?: string;
    unavailable?: boolean;
    mapsUrl?: string;
    steps: TravelDetailStep[];
    legs: Leg[];
}

export function travelSourceText(
    source?: "google" | "navitime" | "estimate" | "unavailable",
    mode?: TravelMode,
): string {
    if (source === "google") return "Google 地圖路線計算";
    if (source === "navitime") return "NAVITIME 平均時間估算（不含時刻表與公車）";
    if (source === "estimate") {
        return mode === "大眾運輸" ? "本機估算時間（未取得大眾運輸路線）" : "本機估算時間（未取得地圖路線）";
    }
    return "";
}

/**
 * 將交通編輯草稿與時間軸分段資訊整理為詳細資訊檢視用資料。
 */
export function buildTravelDetail(draft: TravelEditorDraft, legs?: Leg[]): TravelDetailData {
    const source = draft.pinned ? undefined : draft.source;
    const reason = draft.pinned ? undefined : draft.reason;
    const unavailable = !draft.pinned && (draft.source === "unavailable" || !!draft.reason);
    const mapsUrl = buildGoogleMapsDirectionsUrl(
        draft.originPoint ?? (draft.from ? { name: draft.from } : undefined),
        draft.destPoint ?? (draft.to ? { name: draft.to } : undefined),
        draft.mode,
    );
    const hasSteps = draft.mode === "大眾運輸" && draft.steps.length > 0;
    if (hasSteps) {
        const steps: TravelDetailStep[] = draft.steps.map((s, i) => {
            const effMin = stepEffectiveMinutes(s);
            const dep = cleanTimeStr(s.depart);
            const arr = cleanTimeStr(s.arrive);
            const effLink = i > 0 ? normalizeLinkForPair(draft.steps[i - 1].mode, s.mode, s.link) : undefined;
            const scheduled = isScheduledStepMode(s.mode);
            const nextTrains: TravelDetailNextTrain[] = scheduled
                ? (s.nextTrains ?? [])
                      .map((nt) => normalizeNextTrain(nt))
                      .filter((nt): nt is NextTrain => nt !== null)
                      .map((nt) => ({
                          span:
                              nt.depart && nt.arrive
                                  ? spanText(nt.depart, nt.arrive)
                                  : nt.depart || (nt.arrive ? `${nt.arrive} 抵達` : ""),
                          label: [nt.trainType, nt.trainNo].filter(Boolean).join(" "),
                      }))
                : [];
            return {
                mode: s.mode,
                iconName: STEP_MODE_TO_ICON[s.mode],
                title: formatStepTitle(s),
                route: formatStepRoute(s.from, s.to),
                timeSpan: formatTimeSpan(dep, arr, effMin),
                duration: effMin > 0 ? durText(effMin) : "",
                note: (s.note || "").trim(),
                nextTrains,
                link: effLink
                    ? (() => {
                          const station = (effLink.station || "").trim();
                          const duration =
                              effLink.kind === "transfer" && effLink.minutes && effLink.minutes > 0
                                  ? durText(Math.round(effLink.minutes))
                                  : "";
                          const label =
                              effLink.kind === "direct"
                                  ? station
                                      ? `直通運轉（${station}）`
                                      : "直通運轉"
                                  : [station, duration].filter(Boolean).join(" ");
                          return {
                              kind: effLink.kind,
                              station,
                              duration,
                              label,
                          };
                      })()
                    : undefined,
            };
        });
        const totalMin = calcStepsTotalMinutes(draft.steps);
        const firstDep = cleanTimeStr(draft.steps[0]?.depart);
        let timeSpan = "";
        if (firstDep) {
            const lastArr = cleanTimeStr(draft.steps[draft.steps.length - 1]?.arrive);
            const computedArr = lastArr || (totalMin > 0 ? calcEndTime(firstDep, String(totalMin)) : "");
            timeSpan = computedArr ? spanText(firstDep, computedArr) : `${firstDep} 出發`;
        }
        return {
            from: draft.from,
            to: draft.to,
            mode: draft.mode,
            iconName: MODE_TO_ICON[draft.mode],
            duration: totalMin > 0 ? durText(totalMin) : "",
            timeSpan,
            pinned: draft.pinned,
            autoText: draft.autoText,
            ...(source ? { source } : {}),
            ...(reason ? { reason } : {}),
            ...(unavailable ? { unavailable: true } : {}),
            ...(mapsUrl ? { mapsUrl } : {}),
            steps,
            legs: legs ?? [],
        };
    }

    const totalMin = stepEffectiveMinutes({ minutes: draft.minutes, depart: draft.depart, arrive: draft.arrive });
    const dep = cleanTimeStr(draft.depart);
    const arr = cleanTimeStr(draft.arrive);
    return {
        from: draft.from,
        to: draft.to,
        mode: draft.mode,
        iconName: MODE_TO_ICON[draft.mode],
        duration: totalMin > 0 ? durText(totalMin) : "",
        timeSpan: formatTimeSpan(dep, arr, totalMin),
        pinned: draft.pinned,
        autoText: draft.autoText,
        ...(source ? { source } : {}),
        ...(reason ? { reason } : {}),
        ...(unavailable ? { unavailable: true } : {}),
        ...(mapsUrl ? { mapsUrl } : {}),
        steps: [],
        legs: legs ?? [],
    };
}

/**
 * 將交通編輯送出結果轉為套用至行程的欄位更新。
 */
export function travelResultToUpdate(
    res: TravelEditorResult,
): { travel?: TravelInfo; travelPinned: boolean; travelMeta?: TravelMeta; legs?: Leg[] } {
    if (res.mode === "大眾運輸" && res.steps.length > 0) {
        const cleanSteps = res.steps.map((s, i) => normalizeStepData(s, i > 0 ? res.steps[i - 1].mode : null));
        const totalMin = calcStepsTotalMinutes(cleanSteps);
        const travelMeta: TravelMeta = { steps: cleanSteps };
        return {
            travel: totalMin > 0 ? { mode: res.mode, minutes: totalMin } : undefined,
            travelPinned: true,
            travelMeta,
            legs: buildTravelLegs(res.mode, totalMin, travelMeta),
        };
    }

    const depart = cleanTimeStr(res.depart);
    const arrive = cleanTimeStr(res.arrive);
    const cleanMeta: TravelMeta = {};
    if (depart) cleanMeta.depart = depart;
    if (arrive) cleanMeta.arrive = arrive;
    const travelMeta = Object.keys(cleanMeta).length ? cleanMeta : undefined;
    const min = Math.max(0, Math.round(res.minutes));
    return {
        travel: min > 0 ? { mode: res.mode, minutes: min } : undefined,
        travelPinned: true,
        travelMeta,
        legs: buildTravelLegs(res.mode, min, travelMeta),
    };
}
