import { tick } from "svelte";

/** 有錯不能儲存時，把游標放到第一個有錯的欄位，並捲動到看得到欄位和它下面的訊息。先等畫面更新，才包括剛剛標成有錯的欄位 */
export async function focusInvalid(root: ParentNode | null | undefined): Promise<void> {
    await tick();
    const input = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
    input?.focus({ preventScroll: true });
    input?.closest(".tf")?.scrollIntoView({ block: "nearest" });
}
