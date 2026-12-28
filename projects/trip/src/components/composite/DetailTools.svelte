<script lang="ts">
    import { GlassSurface, IconButton } from "@toolbox/shared/ui";
    import { fadeZoom } from "@toolbox/shared/ui/motion";
    import { ic } from "@toolbox/shared/icons";
    import type { ItemForm } from "../../design/itemForm.svelte";

    // 行程詳情的圖示按鈕（維持原本 IconButton 圓角矩形 --radius-s）：放在地圖下方 ItemDetail 頂端（檢視時 .closebar、編輯時 .editbar），地圖上的「導航」（MapView 的 nav）在編輯期間維持顯示
    //   檢視時是「編輯」和「關閉詳細資訊」；編輯時換成「取消」和「儲存／加入」（主色黃）。內容有錯時也可以按「儲存」，游標會移到有錯的欄位
    //   glass：下方有內容捲過去時，才顯示同心圓角（--radius-m = --radius-s + --space-1）的毛玻璃底層（GlassSurface），按鈕同時切換為透明底
    let {
        form = null,
        saveLabel,
        glass = false,
        onedit,
        onsave,
        oncancel,
        onclose,
    }: {
        form?: ItemForm | null;
        saveLabel?: string;
        glass?: boolean;
        onedit?: () => void;
        onsave?: () => void;
        oncancel?: () => void;
        onclose?: () => void;
    } = $props();
</script>

{#if form || onedit || onclose}
    <div class="tools" class:glass>
        <GlassSurface shadow="bar" radius="var(--radius-m)" class="bg">{""}</GlassSurface>
        {#if form}
            <div class="group" in:fadeZoom={{ from: 1 }}>
                <IconButton icon={ic.close} label="取消" size="sm" filled={!glass} onclick={oncancel} />
                <IconButton icon={ic.check} label={saveLabel ?? (form.isCreate ? "加入" : "儲存")} size="sm" tone="primary" onclick={onsave} />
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
