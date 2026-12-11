// 手機：目前往左滑開的是哪一組（同一時間只能滑開一組）。空字串表示都沒有滑開
// reorder：正在長按拖移改變順序（ui/reorder.ts），這時不能往左滑
export const swipe = $state({ key: "", reorder: false });
