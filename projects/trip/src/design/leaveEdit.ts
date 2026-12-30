// 正在編輯的表單在這裡登記：回首頁、換旅程、重新整理之前，由這裡先離開編輯
export interface Editing {
    /** 有修改就儲存並離開；內容有錯時留在編輯，回傳 false */
    leave: () => boolean;
    /** 有還沒儲存的修改，而且內容有錯，不能儲存 */
    blocked: () => boolean;
    active: () => boolean;
    /** 重新整理或關閉分頁前先暫存再寫入，不清除暫存以免非同步寫入遭中斷 */
    flushOnUnload?: () => void;
}
const entries = new Set<Editing>();

export function registerEditing(e: Editing): () => void {
    entries.add(e);
    return () => {
        entries.delete(e);
    };
}
export const leaveEditing = (): boolean => {
    for (const e of entries) if (!e.leave()) return false;
    return true;
};
export const editingBlocked = (): boolean => [...entries].some((e) => e.blocked());
export const isEditingInPlace = (): boolean => [...entries].some((e) => e.active());
export const flushEditingOnUnload = (): void => {
    for (const e of entries) e.flushOnUnload?.();
};
