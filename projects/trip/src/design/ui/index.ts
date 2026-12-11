// 旅攜歸的元件（和畫布的「元件總覽」看板一樣）。之後的頁面都用這些元件組合，謹慎新增元件。
//
// 共用：電腦和手機的互動一樣，只有樣子
//   import { Button, Tag, MetaLine } from "./ui";
// 電腦、手機：互動不一樣（滑鼠滑過或手指操作），各有一個版本，名稱相同
//   import { TopBar, DateStrip } from "./ui/desktop";   電腦版頁面
//   import { TopBar, DateStrip, BottomSheet } from "./ui/phone";   手機版頁面

export { default as Icon } from "./Icon.svelte";
export { default as Tag } from "./Tag.svelte";
export { default as MetaLine } from "./MetaLine.svelte";
export { default as Button } from "./Button.svelte";
export { default as IconButton } from "./IconButton.svelte";
export { default as ChoiceChip } from "./ChoiceChip.svelte";
export { default as Segmented } from "./Segmented.svelte";
export { default as MapView } from "./MapView.svelte";
export { default as TimelineRow } from "./TimelineRow.svelte";
// 編輯和刪除（電腦：只亮圖示）；行程卡（包括景點池）、行程詳情的每一列、交通都用這一個
export { default as RowActions } from "./RowActions.svelte";
// 行程卡（行程表的每一組、景點池的每一個景點）：拖動、編輯和刪除、手機往左滑、陰影、按下的淡色都在這裡
export { default as TripCard } from "./TripCard.svelte";
// 拖移改變順序（電腦用滑鼠按住拖、手機長按）：use:reorder={{ onMove }}
export { reorder } from "./reorder";

// 目前還是一個元件、用 phone 參數切換互動；之後做手機的景點池左滑、詳情列左滑時，再拆成電腦和手機兩個版本
export { default as TimelineBlock } from "./TimelineBlock.svelte";
export { default as ItemDetail } from "./ItemDetail.svelte";
