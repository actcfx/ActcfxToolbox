// 電腦版和手機版共用的畫面狀態：視窗變寬變窄、換版面時（Desktop ↔ Phone）接著用，打開的行程資訊、哪一天、總覽或單日都留著
export const shared = $state({
    tab: "trip",
    view: "day" as "day" | "overview",
    day: 0,
    // 打開資訊的行程（電腦的右邊面板或浮窗、手機的底部面板）
    item: "",
    filter: [] as string[],
    poolQuery: "",
    travelAll: false,
    late: {} as Record<string, boolean>,
});
