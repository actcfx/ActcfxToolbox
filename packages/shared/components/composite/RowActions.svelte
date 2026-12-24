<script lang="ts">
    import Icon from "../base/Icon.svelte";
    import { ic } from "../../icons";

    // 延誤、複製、編輯和刪除（共用元件，電腦用）：行程卡（包括景點池）、子行程、備案、資訊、注意事項、交通都用這一個。
    // 和注意事項一樣只亮圖示：平常灰色，滑到某一個圖示上只有那個圖示變深，按下時變淡；沒有灰底方框（不會碰到卡片的陰影）。
    // 什麼時候出現（滑過一列或一張卡片）由外層決定；手機不用這個，改用往左滑
    // add：只有「＋」（資訊、注意事項的標題旁，新增一列），樣子和編輯、刪除一樣
    let {
        what = "",
        editOnly = false,
        add = false,
        size = "md",
        oncopy,
        ondelay,
        onedit,
        ondelete,
        onadd,
    }: { what?: string; editOnly?: boolean; add?: boolean; size?: "sm" | "md"; oncopy?: () => void; ondelay?: () => void; onedit?: () => void; ondelete?: () => void; onadd?: () => void } = $props();

    // md：按鈕和只有一行字的行程列一樣高（44px），含複製時每個寬 40px、再加上延誤時 32px；sm：放在一行文字旁邊（交通），28px、圖示 16px
    const box = $derived(size === "sm" ? "var(--control-xs)" : "var(--control-l)");
    const bw = $derived(size === "sm" ? "var(--control-xs)" : ondelay ? "var(--control-s)" : oncopy ? "var(--control-icon)" : "var(--control-l)");
    const glyph = $derived(size === "sm" ? 16 : 20);

    function stop(e: MouseEvent, fn?: () => void) {
        e.stopPropagation();
        fn?.();
    }
</script>

<!-- 安全區：整個方框（按鈕和旁邊的留白）都擋掉點擊，點這裡不會點到外面的卡片；
     外面的卡片按下時的效果也要排除這裡（:active:not(:has(.ra:active))），效果和行為一致 -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<span class="ra" onclick={(e) => e.stopPropagation()}>
    {#if add}
        <button style:width={bw} style:height={box} aria-label={"新增" + what} title={"新增" + what} onclick={(e) => stop(e, onadd)}><Icon d={ic.plus} size={glyph} /></button>
    {:else}
        {#if ondelay}
            <button style:width={bw} style:height={box} aria-label={"延誤" + what} title={what + "延誤"} onclick={(e) => stop(e, ondelay)}><Icon d={ic.clock} size={glyph} /></button>
        {/if}
        {#if oncopy}
            <button style:width={bw} style:height={box} aria-label={"複製" + what} title={"複製" + what} onclick={(e) => stop(e, oncopy)}><Icon d={ic.copy} size={glyph} /></button>
        {/if}
        <button class="edit" style:width={bw} style:height={box} aria-label={"編輯" + what} title={"編輯" + what} onclick={(e) => stop(e, onedit)}><Icon d={ic.edit} size={glyph} /></button>
        {#if !editOnly}
            <button style:width={bw} style:height={box} aria-label={"刪除" + what} title={"刪除" + what} onclick={(e) => stop(e, ondelete)}><Icon d={ic.trash} size={glyph} /></button>
        {/if}
    {/if}
</span>

<style>
    .ra {
        display: flex;
        align-items: center;
        padding: 0 var(--space-1);
        cursor: default;
    }
    button {
        flex: none;
        padding: 0;
        border: 0;
        background: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
        cursor: pointer;
        transition: color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    button.edit {
        color: var(--edit-color, var(--ink2));
        opacity: var(--edit-op, 1);
    }
    @media (hover: hover) {
        button:hover {
            color: var(--ink);
        }
    }
    button:active {
        opacity: 0.6;
    }
    button:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: -4px;
        border-radius: var(--radius-s);
    }
</style>
