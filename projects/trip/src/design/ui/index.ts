// 旅攜歸的元件：共用的基礎元件已集中至 @toolbox/shared/ui，這裡再補上行程專屬元件；
// 電腦與手機共用同一套程式並以 `phone` 變體切換，平台專屬元件分別在 @toolbox/shared/ui/desktop、@toolbox/shared/ui/phone 與 ./phone。
export * from "@toolbox/shared/ui";

export { default as MapView } from "../../components/composite/MapView.svelte";
export { default as TimelineRow } from "../../components/composite/TimelineRow.svelte";
// 行程卡（行程表的每一組、景點池的每一個景點）：拖動、編輯和刪除、手機往左滑、陰影、按下的淡色都在這裡
export { default as TripCard } from "../../components/composite/TripCard.svelte";
// 拖移改變順序（電腦用滑鼠按住拖、手機長按）：use:reorder={{ onMove }}
export { reorder } from "./reorder";

// 行程領域含 phone 變體（電腦／手機各自原生排版或互動，結構同源）
export { default as TopBar } from "../../components/composite/TopBar.svelte";
export { default as DateStrip } from "../../components/composite/DateStrip.svelte";
export { default as DayHeading } from "../../components/composite/DayHeading.svelte";
export { default as TimelineBlock } from "../../components/composite/TimelineBlock.svelte";
export { default as ItemDetail } from "../../components/composite/ItemDetail.svelte";
export { default as DelayDialog } from "../../components/composite/DelayDialog.svelte";
export { default as DeleteDialog } from "../../components/composite/DeleteDialog.svelte";
export { default as ItemEditor } from "../../components/composite/ItemEditor.svelte";
export { default as AddMenuButton } from "../../components/composite/AddMenuButton.svelte";
export { default as StayEditor } from "../../components/composite/StayEditor.svelte";
export { default as StaySheet } from "../../components/composite/StaySheet.svelte";
export { default as TravelDetail } from "../../components/composite/TravelDetail.svelte";
export { default as TravelEditor } from "../../components/composite/TravelEditor.svelte";
export { ModalDialog } from "@toolbox/shared/ui/desktop";
export { default as ShareSheet } from "../../components/composite/ShareSheet.svelte";
export { default as TripForm } from "../../components/composite/TripForm.svelte";
export { default as TripHome } from "../../components/composite/TripHome.svelte";
export { default as StateCard } from "../../components/composite/StateCard.svelte";
export { default as HistorySheet } from "../../components/composite/HistorySheet.svelte";
export { default as ExpenseEditor } from "../../components/composite/ExpenseEditor.svelte";
export { default as SplitSettings } from "../../components/composite/SplitSettings.svelte";
export { default as Money } from "../../components/composite/Money.svelte";
export { default as CostFlow } from "../../components/composite/CostFlow.svelte";
export { default as DebtCard } from "../../components/composite/DebtCard.svelte";
export { default as CategoryRings } from "../../components/composite/CategoryRings.svelte";
export { default as Payers } from "../../components/composite/Payers.svelte";
export { default as ReceiptFoot } from "../../components/composite/ReceiptFoot.svelte";
export { default as SplitPanel } from "../../components/composite/SplitPanel.svelte";
export { default as DataSheet } from "../../components/composite/DataSheet.svelte";
export { default as DeveloperSheet } from "../../components/composite/DeveloperSheet.svelte";
