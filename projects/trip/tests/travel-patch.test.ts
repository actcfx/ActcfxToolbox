import { describe, expect, it } from "vitest";
import {
    allowedLinkKinds,
    buildTravelDetail,
    buildTravelLegs,
    calcStepsTotalMinutes,
    draftToStep,
    formatLinkPrefix,
    formatNextTrain,
    formatStepRoute,
    formatStepTitle,
    formatTravelString,
    parseTravelString,
    stepEffectiveMinutes,
    stepToDraft,
    travelResultToUpdate,
    travelToDraft,
} from "../src/design/travelPatch";

describe("travelPatch", () => {
    it("parses and formats top-level travel strings across 4 modes", () => {
        expect(parseTravelString("")).toEqual({ mode: "大眾運輸", minutes: "", depart: "" });
        expect(parseTravelString("步行 8 分")).toEqual({ mode: "步行", minutes: "8", depart: "" });
        expect(parseTravelString("大眾運輸 1 小時・13:00 出發")).toEqual({
            mode: "大眾運輸",
            minutes: "60",
            depart: "13:00",
        });
        expect(parseTravelString("開車 1 小時 30 分")).toEqual({ mode: "開車", minutes: "90", depart: "" });
        expect(parseTravelString("飛機 2 小時 15 分")).toEqual({ mode: "飛機", minutes: "135", depart: "" });

        expect(formatTravelString("步行", 0)).toBe("");
        expect(formatTravelString("步行", -5)).toBe("");
        expect(formatTravelString("開車", 12)).toBe("開車 12 分");
        expect(formatTravelString("大眾運輸", 80)).toBe("大眾運輸 1 小時 20 分");
    });

    it("enforces vehicle-only transfers, rail-only direct links, and formats route and next trains", () => {
        expect(allowedLinkKinds("步行", "電車")).toEqual({ transfer: false, direct: false });
        expect(allowedLinkKinds("電車", "步行")).toEqual({ transfer: false, direct: false });
        expect(allowedLinkKinds("新幹線", "地鐵")).toEqual({ transfer: true, direct: false });
        expect(allowedLinkKinds("地鐵", "計程車")).toEqual({ transfer: true, direct: false });
        expect(allowedLinkKinds("電車", "地鐵")).toEqual({ transfer: true, direct: true });
        expect(allowedLinkKinds("電車", "電車")).toEqual({ transfer: true, direct: true });
        expect(allowedLinkKinds("地鐵", "地鐵")).toEqual({ transfer: true, direct: true });

        expect(formatStepTitle({ mode: "電車", line: "東武晴空塔線" })).toBe("東武晴空塔線");
        expect(formatStepTitle({ mode: "電車", line: "成田 Sky Access 線", trainType: "Access 特急", trainNo: "1304K" })).toBe(
            "成田 Sky Access 線 Access 特急 1304K",
        );
        expect(formatStepTitle({ mode: "地鐵", line: "都營淺草線" })).toBe("地鐵 都營淺草線");
        expect(formatStepTitle({ mode: "電車" })).toBe("電車");
        expect(formatStepTitle({ mode: "新幹線", line: "東海道新幹線", trainType: "のぞみ", trainNo: "25 號" })).toBe(
            "新幹線 東海道新幹線 のぞみ 25 號",
        );

        expect(formatStepRoute("淺草", "押上")).toBe("淺草 → 押上");
        expect(formatStepRoute("淺草", "")).toBe("從 淺草");
        expect(formatStepRoute("", "押上")).toBe("至 押上");
        expect(formatStepRoute("", "")).toBe("");

        expect(formatNextTrain({ depart: "1320", arrive: "1410", trainType: "特急", trainNo: "1306K" })).toBe(
            "13:20–14:10 特急 1306K",
        );
        expect(formatNextTrain({ depart: "13:35" })).toBe("13:35");
        expect(formatNextTrain({ arrive: "14:10", trainNo: "27 號" })).toBe("14:10 抵達 27 號");
    });

    it("sums step durations and legal transfer times while ignoring walking links and direct link minutes", () => {
        expect(stepEffectiveMinutes({ depart: "13:05", arrive: "13:55" })).toBe(50);
        expect(stepEffectiveMinutes({ minutes: 12, depart: "13:05", arrive: "13:55" })).toBe(12);

        const total = calcStepsTotalMinutes([
            { mode: "新幹線", depart: "13:05", arrive: "13:55", link: { kind: "transfer", minutes: 99 } },
            { mode: "地鐵", minutes: 10, link: { kind: "direct", minutes: 5 } },
            { mode: "電車", minutes: 15, link: { kind: "direct", minutes: 8 } },
            { mode: "步行", minutes: 5, link: { kind: "transfer", minutes: 12 } },
        ]);
        expect(total).toBe(85);

        expect(formatLinkPrefix({ kind: "transfer", station: "東京站", minutes: 5 })).toBe("東京站轉乘 5 分");
        expect(formatLinkPrefix({ kind: "transfer", station: "淺草站" })).toBe("淺草站轉乘");
        expect(formatLinkPrefix({ kind: "transfer" })).toBe("");
        expect(formatLinkPrefix({ kind: "direct", station: "押上站" })).toBe("直通運轉（押上站）");
        expect(formatLinkPrefix({ kind: "direct" })).toBe("直通運轉");
    });

    it("converts multi-step drafts cleanly with auto-duration clearing, route separation, and nextTrains", () => {
        const stepDraft = stepToDraft({
            mode: "新幹線",
            line: "東海道新幹線",
            trainType: "のぞみ",
            trainNo: "25 號",
            from: "東京",
            to: "新大阪",
            depart: "13:05",
            arrive: "13:55",
            minutes: 50,
            note: "第 16 月台",
            nextTrains: [
                { depart: "13:20", arrive: "14:10", trainType: "のぞみ", trainNo: "27 號" },
                { depart: "", arrive: "", trainType: "", trainNo: "" },
            ],
        });
        expect(stepDraft.minutes).toBe("");
        expect(stepDraft.line).toBe("東海道新幹線");
        expect(draftToStep(stepDraft, null)).toEqual({
            mode: "新幹線",
            line: "東海道新幹線",
            trainType: "のぞみ",
            trainNo: "25 號",
            from: "東京",
            to: "新大阪",
            depart: "13:05",
            arrive: "13:55",
            minutes: 50,
            note: "第 16 月台",
            nextTrains: [{ depart: "13:20", arrive: "14:10", trainType: "のぞみ", trainNo: "27 號" }],
        });

        const taxiDraft = stepToDraft({
            mode: "計程車",
            line: "ignore",
            from: "淺草站",
            to: "飯店",
            minutes: 5,
            note: "走東口",
            nextTrains: [{ depart: "14:00", trainNo: "ignore" }],
        });
        expect(draftToStep(taxiDraft, null)).toEqual({
            mode: "計程車",
            from: "淺草站",
            to: "飯店",
            minutes: 5,
            note: "走東口",
        });

        const draft = travelToDraft(
            "成田機場第 2 航廈",
            "淺草站前飯店",
            "大眾運輸 1 小時",
            false,
            "大眾運輸 1 小時",
            {
                steps: [
                    { mode: "步行", minutes: 5 },
                    { mode: "電車", line: "成田 Sky Access 線", trainType: "Access 特急", from: "機場", to: "淺草", minutes: 50 },
                    { mode: "步行", minutes: 5 },
                ],
            },
        );
        expect(draft.mode).toBe("大眾運輸");
        expect(draft.steps).toHaveLength(3);
        expect(draft.steps[1].line).toBe("成田 Sky Access 線");
        expect(draft.steps[1].trainType).toBe("Access 特急");
        expect(draft.steps[1].from).toBe("機場");
        expect(draft.steps[1].to).toBe("淺草");

        const fallbackDraft = travelToDraft("阿美橫町", "淺草站前飯店", "", false, "步行 15 分", undefined, "步行");
        expect(fallbackDraft.mode).toBe("步行");
        expect(fallbackDraft.steps).toEqual([]);
    });

    it("builds multi-leg summaries, detail models, downgrades invalid direct links, and strips walking links", () => {
        const transitUpdate = travelResultToUpdate({
            mode: "大眾運輸",
            minutes: 0,
            depart: "",
            arrive: "",
            steps: [
                {
                    mode: "新幹線",
                    line: " 東海道新幹線 ",
                    trainType: " のぞみ ",
                    trainNo: " 25 號 ",
                    from: " 東京 ",
                    to: " 新大阪 ",
                    depart: "13:05",
                    arrive: "13:55",
                    minutes: 50,
                    note: " 走中央口 ",
                    nextTrains: [
                        { depart: "13:20", arrive: "14:10", trainType: " のぞみ ", trainNo: " 27 號 " },
                    ],
                    link: { kind: "transfer", station: "忽略", minutes: 10 },
                },
                {
                    mode: "地鐵",
                    line: "銀座線",
                    minutes: 10,
                    link: { kind: "direct", station: " 東京站 ", minutes: 5 },
                },
                {
                    mode: "電車",
                    line: "成田 Sky Access 線",
                    trainType: "Access 特急",
                    trainNo: "1304K",
                    minutes: 15,
                    link: { kind: "direct", station: " 押上站 ", minutes: 9 },
                },
                {
                    mode: "步行",
                    minutes: 5,
                    link: { kind: "transfer", station: "淺草口", minutes: 4 },
                },
            ],
        });
        expect(transitUpdate.travel).toBe("大眾運輸 1 小時 25 分");
        expect(transitUpdate.travelPinned).toBe(true);
        expect(transitUpdate.travelMeta?.steps?.[0].link).toBeUndefined();
        expect(transitUpdate.travelMeta?.steps?.[1].link).toEqual({ kind: "transfer", station: "東京站", minutes: 5 });
        expect(transitUpdate.travelMeta?.steps?.[2].link).toEqual({ kind: "direct", station: "押上站" });
        expect(transitUpdate.travelMeta?.steps?.[3].link).toBeUndefined();
        expect(transitUpdate.legs).toEqual([
            ["tram", "新幹線 東海道新幹線 のぞみ 25 號・東京 → 新大阪・13:05–13:55・50 分・走中央口・下班車 13:20–14:10 のぞみ 27 號"],
            ["tram", "東京站轉乘 5 分 → 地鐵 銀座線・10 分"],
            ["tram", "直通運轉（押上站） → 成田 Sky Access 線 Access 特急 1304K・15 分"],
            ["walk", "步行・5 分"],
        ]);

        const detailFromSteps = buildTravelDetail(
            travelToDraft("東京", "押上", transitUpdate.travel, true, "大眾運輸 1 小時", transitUpdate.travelMeta),
            transitUpdate.legs,
        );
        expect(detailFromSteps).toMatchObject({
            from: "東京",
            to: "押上",
            mode: "大眾運輸",
            duration: "1 小時 25 分",
            timeSpan: "13:05–14:30",
            pinned: true,
        });
        expect(detailFromSteps.steps[0]).toMatchObject({
            title: "新幹線 東海道新幹線 のぞみ 25 號",
            route: "東京 → 新大阪",
            timeSpan: "13:05–13:55",
            duration: "50 分",
            note: "走中央口",
            nextTrains: [{ span: "13:20–14:10", label: "のぞみ 27 號" }],
        });
        expect(detailFromSteps.steps[1].link).toEqual({
            kind: "transfer",
            station: "東京站",
            duration: "5 分",
            label: "東京站 5 分",
        });
        expect(detailFromSteps.steps[2].link).toEqual({
            kind: "direct",
            station: "押上站",
            duration: "",
            label: "直通運轉（押上站）",
        });

        const unscheduledStepLegs = buildTravelLegs("大眾運輸", 20, {
            steps: [
                { mode: "電車", line: "銀座線", minutes: 5 },
                { mode: "計程車", from: "淺草站", to: "飯店", minutes: 15, link: { kind: "transfer", station: "淺草站" } },
            ],
        });
        expect(unscheduledStepLegs).toEqual([
            ["tram", "銀座線・5 分"],
            ["car", "淺草站轉乘 → 計程車・淺草站 → 飯店・15 分"],
        ]);

        const carUpdate = travelResultToUpdate({
            mode: "開車",
            minutes: 25,
            depart: "09:10",
            arrive: "",
            steps: [{ mode: "電車", minutes: 15 }],
        });
        expect(carUpdate).toEqual({
            travel: "開車 25 分",
            travelPinned: true,
            travelMeta: { depart: "09:10" },
            legs: [["car", "開車・09:10–09:35・25 分"]],
        });

        const bareWalkUpdate = travelResultToUpdate({
            mode: "步行",
            minutes: 10,
            depart: " ",
            arrive: " ",
            steps: [],
        });
        expect(bareWalkUpdate).toEqual({
            travel: "步行 10 分",
            travelPinned: true,
            travelMeta: undefined,
            legs: undefined,
        });
    });

    it("preserves auto travel source, clears source when pinned, and builds directions mapsUrl", () => {
        for (const src of ["google", "navitime", "estimate"] as const) {
            const draft = travelToDraft("淺草寺", "東京晴空塔", "大眾運輸 18 分", false, "大眾運輸 18 分", { source: src });
            expect(draft.source).toBe(src);
            const detail = buildTravelDetail({
                ...draft,
                originPoint: { name: "淺草寺", placeId: "ChIJasakusa" },
                destPoint: { name: "東京晴空塔", lat: 35.7101, lng: 139.8107 },
            });
            expect(detail.source).toBe(src);
            expect(detail.mapsUrl).toBe(
                "https://www.google.com/maps/dir/?api=1&origin=%E6%B7%BA%E8%8D%89%E5%AF%BA&origin_place_id=ChIJasakusa&destination=35.7101%2C139.8107&travelmode=transit",
            );
        }

        const pinnedDraft = travelToDraft("淺草寺", "東京晴空塔", "大眾運輸 18 分", true, "大眾運輸 18 分", {
            source: "navitime",
        });
        expect(pinnedDraft.source).toBeUndefined();
        const pinnedDetail = buildTravelDetail(pinnedDraft);
        expect(pinnedDetail.source).toBeUndefined();
        expect(pinnedDetail.mapsUrl).toContain("https://www.google.com/maps/dir/?api=1");

        const flightDetail = buildTravelDetail(travelToDraft("桃園機場", "成田機場", "飛機 3 小時", false, ""));
        expect(flightDetail.mapsUrl).toBeUndefined();

        const unavailDraft = travelToDraft("淺草寺", "秘密景點", "大眾運輸 ？", false, "", {
            source: "unavailable",
            reason: "終點缺少地址或座標，無法計算路線",
        });
        expect(unavailDraft.source).toBe("unavailable");
        expect(unavailDraft.reason).toBe("終點缺少地址或座標，無法計算路線");
        const unavailDetail = buildTravelDetail(unavailDraft);
        expect(unavailDetail.unavailable).toBe(true);
        expect(unavailDetail.reason).toBe("終點缺少地址或座標，無法計算路線");

        const pinnedUnavailDraft = travelToDraft("淺草寺", "秘密景點", "大眾運輸 15 分", true, "", {
            source: "unavailable",
            reason: "終點缺少地址或座標，無法計算路線",
        });
        expect(pinnedUnavailDraft.source).toBeUndefined();
        expect(pinnedUnavailDraft.reason).toBeUndefined();
        const pinnedUnavailDetail = buildTravelDetail(pinnedUnavailDraft);
        expect(pinnedUnavailDetail.unavailable).toBeUndefined();
        expect(pinnedUnavailDetail.reason).toBeUndefined();
    });
});
