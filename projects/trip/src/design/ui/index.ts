// 旅攜歸的元件：共用的基礎元件已集中至 @toolbox/shared/ui，這裡再補上行程專屬元件；
// 電腦與手機共用同一套程式並以 `phone` 變體切換，平台專屬元件分別在 @toolbox/shared/ui/desktop、@toolbox/shared/ui/phone 與 ./phone。
export * from "@toolbox/shared/ui";

export { default as MapView } from "../../../../../components/trip/composite/MapView.svelte";
export { default as TimelineRow } from "../../../../../components/trip/composite/TimelineRow.svelte";
// 行程卡（行程表的每一組、景點池的每一個景點）：拖動、編輯和刪除、手機往左滑、陰影、按下的淡色都在這裡
export { default as TripCard } from "../../../../../components/trip/composite/TripCard.svelte";
// 拖移改變順序（電腦用滑鼠按住拖、手機長按）：use:reorder={{ onMove }}
export { reorder } from "./reorder";

// 行程領域含 phone 變體（電腦／手機各自原生排版或互動，結構同源）
export { default as TopBar } from "../../../../../components/trip/composite/TopBar.svelte";
export { default as DateStrip } from "../../../../../components/trip/composite/DateStrip.svelte";
export { default as TimelineBlock } from "../../../../../components/trip/composite/TimelineBlock.svelte";
export { default as ItemDetail } from "../../../../../components/trip/composite/ItemDetail.svelte";
export { default as ItemEditor } from "../../../../../components/trip/composite/ItemEditor.svelte";
export { default as TravelDetail } from "../../../../../components/trip/composite/TravelDetail.svelte";
export { default as TravelEditor } from "../../../../../components/trip/composite/TravelEditor.svelte";
export { default as ModalDialog } from "../../../../../components/trip/composite/ModalDialog.svelte";
export { default as ShareSheet } from "../../../../../components/trip/composite/ShareSheet.svelte";
export { default as TripListSheet } from "../../../../../components/trip/composite/TripListSheet.svelte";
export { default as HistorySheet } from "../../../../../components/trip/composite/HistorySheet.svelte";
export { default as SplitPanel } from "../../../../../components/trip/composite/SplitPanel.svelte";
export { default as DataSheet } from "../../../../../components/trip/composite/DataSheet.svelte";
