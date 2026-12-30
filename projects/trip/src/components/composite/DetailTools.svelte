<script lang="ts">
    import { Button, GlassSurface, IconButton } from "@toolbox/shared/ui";
    import { fadeZoom } from "@toolbox/shared/ui/motion";
    import { ic } from "@toolbox/shared/icons";
    import FloatingActions from "./FloatingActions.svelte";

    // 手機（phone）：詳情和每一個表單共用，浮在底部面板的右下角。檢視時是「關閉」和「編輯」的圖示按鈕，編輯時原地換成「取消」和「儲存／加入」的文字按鈕，高度都是 44px
    //   沒有 form 物件的表單（交通）用 editing，並由 saveDisabled 決定能不能儲存
    // 電腦：行程詳情的圖示按鈕（維持原本 IconButton 圓角矩形 --radius-s）：放在地圖下方 ItemDetail 頂端（檢視時 .closebar、編輯時 .editbar），地圖上的「導航」（MapView 的 nav）在編輯期間維持顯示
    //   檢視時是「編輯」和「關閉詳細資訊」；編輯時換成「取消」和「儲存／加入」（主色黃）。內容有錯時也可以按「儲存」，游標會移到有錯的欄位
    //   glass：下方有內容捲過去時，才顯示同心圓角（--radius-m = --radius-s + --space-1）的毛玻璃底層（GlassSurface），按鈕同時切換為透明底
    let {
        phone = false,
        form = null,
        editing = !!form,
        saveLabel,
        saveDisabled = false,
        glass = false,
        onedit,
        onsave,
        oncancel,
        onclose,
    }: {
        phone?: boolean;
        form?: { isCreate?: boolean } | null;
        editing?: boolean;
        saveLabel?: string;
        saveDisabled?: boolean;
        glass?: boolean;
        onedit?: () => void;
        onsave?: () => void;
        oncancel?: () => void;
        onclose?: () => void;
    } = $props();

    const save = $derived(saveLabel ?? (form?.isCreate ? "加入" : "儲存"));
</script>

{#if phone}
    {#if editing ? oncancel || onsave : onclose || onedit}
        <FloatingActions sheet>
            {#if editing}
                {#if oncancel}<Button variant="soft" size="lg" label="取消" onclick={oncancel} />{/if}
                {#if onsave}<Button variant="floating" size="lg" label={save} disabled={saveDisabled} onclick={onsave} />{/if}
            {:else}
                {#if onclose}<IconButton icon={ic.close} label="關閉" size="lg" onclick={onclose} />{/if}
                {#if onedit}<IconButton icon={ic.edit} label="編輯" size="lg" tone="primary" onclick={onedit} />{/if}
            {/if}
        </FloatingActions>
    {/if}
{:else if form || onedit || onclose}
    <div class="tools" class:glass>
        <GlassSurface shadow="bar" radius="var(--radius-m)" class="bg">{""}</GlassSurface>
        {#if form}
            <div class="group" in:fadeZoom={{ from: 1 }}>
                <IconButton icon={ic.close} label="取消" size="sm" filled={!glass} onclick={oncancel} />
                <IconButton icon={ic.check} label={save} size="sm" tone="primary" onclick={onsave} />
            </div>
        {:else}
            <div class="group" in:fadeZoom={{ from: 1 }}>
                {#if onedit}<IconButton icon={ic.edit} label="編輯" size="sm" filled={!glass} onclick={onedit} />{/if}
                {#if onclose}<IconButton icon={ic.close} label="關閉詳細資訊" size="sm" filled={!glass} onclick={onclose} />{/if}
            </div>
        {/if}
    </div>
{/if}

<style>
    .tools {
        position: relative;
        display: inline-flex;
        align-items: center;
        padding: var(--space-1);
        margin: calc(var(--space-1) * -1);
        pointer-events: auto;
    }
    .tools > :global(.glass.bg) {
        position: absolute;
        inset: 0;
        pointer-events: none;
        opacity: 0;
        transition: opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .tools.glass > :global(.glass.bg) {
        opacity: 1;
    }
    @media (prefers-reduced-motion: reduce) {
        .tools > :global(.glass.bg) {
            transition: none;
        }
    }
    .group {
        position: relative;
        z-index: 1;
        display: flex;
        gap: var(--space-1);
    }
</style>
