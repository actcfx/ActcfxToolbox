// 正在編輯的表單在這裡登記：回首頁、換旅程、重新整理之前，由這裡先離開編輯
export interface Editing {
    /** 有修改就儲存並離開；內容有錯時留在編輯，回傳 false */
    leave: () => boolean;
    /** 有還沒儲存的修改，而且內容有錯，不能儲存 */
    blocked: () => boolean;
    active: () => boolean;
}
let current: Editing | null = null;

export function registerEditing(e: Editing): () => void {
    current = e;
    return () => {
        if (current === e) current = null;
    };
}
export const leaveEditing = (): boolean => current?.leave() ?? true;
export const editingBlocked = (): boolean => current?.blocked() ?? false;
export const isEditingInPlace = (): boolean => current?.active() ?? false;
