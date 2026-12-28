<script lang="ts">
    import { Button, IconButton } from "@toolbox/shared/ui";
    import { fadeZoom } from "@toolbox/shared/ui/motion";
    import { ic } from "@toolbox/shared/icons";
    import type { ItemForm } from "../../design/itemForm.svelte";

    // 行程詳情的按鈕：放在地圖的上緣（MapView 的 tools），和「導航」同一組
    //   檢視時是「編輯」和關閉；編輯時換成「取消、儲存」，這時沒有「導航」（MapView 的 nav），畫面上只有一個黃色的按鈕。內容有錯時也可以按「儲存」，游標會移到有錯的欄位
    let {
        form = null,
        saveLabel,
        onedit,
        onsave,
        oncancel,
        onclose,
    }: { form?: ItemForm | null; saveLabel?: string; onedit?: () => void; onsave?: () => void; oncancel?: () => void; onclose?: () => void } = $props();
</script>

{#if form}
    <div class="group" in:fadeZoom={{ from: 1 }}>
        <Button variant="soft" size="sm" label="取消" onclick={oncancel} />
        <Button size="sm" label={saveLabel ?? (form.isCreate ? "加入" : "儲存")} onclick={onsave} />
    </div>
{:else}
    {#if onedit}<div class="group" in:fadeZoom={{ from: 1 }}><Button variant="soft" size="sm" label="編輯" onclick={onedit} /></div>{/if}
    {#if onclose}<div class="group last" in:fadeZoom={{ from: 1 }}><IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled onclick={onclose} /></div>{/if}
{/if}

<style>
    .group {
        display: flex;
        gap: var(--space-1);
    }
    /* 關閉排在「導航」的右邊 */
    .last {
        order: 1;
    }
</style>
