// 畫面狀態（不同步）：目前看哪一天、正在編輯什麼、手機上在哪個分頁。
export type Panel = "days" | "pool" | "stays" | "money" | "map" | "more";

export class TripUI {
    /** 目前選的那天（DayBoard 的第一欄） */
    day = $state<string | undefined>(undefined);
    tab = $state<Panel>("days");
    side = $state<Exclude<Panel, "days" | "map">>("pool");
    editItem = $state<{ date: string; id: string } | undefined>(undefined);
    editPlace = $state<string | undefined>(undefined);
    newPlace = $state<{ name?: string; lat?: number; lng?: number; googlePlaceId?: string; address?: string } | undefined>(undefined);
    addTo = $state<{ date: string; index?: number } | undefined>(undefined);
    early = $state<{ date: string; id: string } | undefined>(undefined);
    /** 地圖上要強調的地點 */
    focusPlace = $state<string | undefined>(undefined);
    /** 使用者手動切換日期或捲動的時間；3 分鐘內不自動跳回今天 */
    manualAt = 0;

    pickDay(date: string) {
        this.day = date;
        this.manualAt = Date.now();
    }
}
