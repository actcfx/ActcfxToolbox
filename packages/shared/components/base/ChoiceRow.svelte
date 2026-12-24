<script lang="ts">
    import type { Snippet } from "svelte";
    import Icon from "./Icon.svelte";
    import { ic } from "../../icons";

    // 選擇題的一個選項：左邊是單選的圓或多選的方框，右邊的內容由外面傳入，可以放數學式和程式碼。
    //   外觀和 ListRow 一樣：外層用 gap: var(--space-row) 排成一組，第一列和最後一列自動加上大圓角，底色用 --row-bg。
    //   type="radio" 的一組要用相同的 name，外層用 role="radiogroup"；type="checkbox" 的外層用 role="group"。
    //   選中的選項再按一次會取消，單選也一樣；onpick 只通知按了這個選項，由外面決定新的狀態。
    let {
        type = "radio",
        name,
        checked = false,
        disabled = false,
        result,
        onpick,
        children,
    }: {
        type?: "radio" | "checkbox";
        name: string;
        checked?: boolean;
        disabled?: boolean;
        /** 批改後：只能看，不能改。right 是選對，wrong 是選錯，missed 是該選卻沒有選，none 是其他選項 */
        result?: "right" | "wrong" | "missed" | "none";
        onpick?: () => void;
        children: Snippet;
    } = $props();
</script>

<label class="row" class:on={checked} class:disabled class:readonly={!!result} class:right={result === "right"} class:wrong={result === "wrong"} class:missed={result === "missed"}>
    <!-- 單選已經選中時不會觸發 change，所以取消用 click；選取用 change，鍵盤方向鍵也有效 -->
    <input
        {type}
        {name}
        {checked}
        disabled={disabled || !!result}
        onchange={() => (type === "checkbox" || !checked) && onpick?.()}
        onclick={() => type === "radio" && checked && onpick?.()}
    />
    <span class="lead" aria-hidden="true">
        <span class="mark {type}">{#if type === "checkbox"}<Icon d={ic.check} size={16} />{/if}</span>
    </span>
    <span class="body">{@render children()}</span>
</label>

<style>
    .row {
        --cr-bg: var(--row-bg, var(--card));
        position: relative;
        display: flex;
        align-items: flex-start;
        gap: var(--space-3);
        min-height: var(--control-l);
        box-sizing: border-box;
        padding: var(--space-3) var(--space-4);
        border-radius: var(--radius-xs);
        background: var(--cr-bg);
        color: var(--ink);
        cursor: pointer;
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .row:first-child {
        border-top-left-radius: var(--radius-m);
        border-top-right-radius: var(--radius-m);
    }
    .row:last-child {
        border-bottom-left-radius: var(--radius-m);
        border-bottom-right-radius: var(--radius-m);
    }
    .row.on {
        --cr-bg: color-mix(in srgb, var(--accent) var(--if-light, 24%) var(--if-dark, 12%), var(--row-bg, var(--card)));
    }
    @media (hover: hover) {
        .row:not(.disabled, .readonly):hover {
            background: color-mix(in srgb, var(--cr-bg), var(--tint-ink) var(--tint-hover));
        }
    }
    .row:not(.disabled, .readonly):active {
        background: color-mix(in srgb, var(--cr-bg), var(--tint-ink) var(--tint-press));
    }
    .row:has(input:focus-visible) {
        outline: 2px solid currentColor;
        outline-offset: 2px;
        z-index: 1;
    }
    input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
    }
    /* 高度是一行字，選項有好幾行時對齊第一行 */
    .lead {
        flex: none;
        display: flex;
        align-items: center;
        height: var(--line-m);
    }
    .mark {
        flex: none;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        border: 2px solid var(--ink2);
        border-radius: var(--radius-xs);
        color: transparent;
        transition:
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out),
            border-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .radio {
        border-radius: var(--radius-full);
        corner-shape: round;
    }
    .on .mark {
        border-color: var(--accent);
        background: var(--accent);
        color: var(--accent-ink);
    }
    .on .radio::after {
        content: "";
        width: 8px;
        height: 8px;
        border-radius: var(--radius-full);
        corner-shape: round;
        background: currentColor;
    }
    .body {
        flex: 1;
        min-width: 0;
        font-size: var(--text-m);
        line-height: var(--line-m);
        overflow-wrap: anywhere;
    }
    /* 批改後的底色代替選取的底色 */
    .row.right {
        --cr-bg: var(--tag-info);
    }
    .row.wrong {
        --cr-bg: var(--tag-pitfall);
    }
    .row.missed {
        --cr-bg: color-mix(in srgb, var(--accent) var(--if-light, 48%) var(--if-dark, 36%), var(--fill));
    }
    .row:is(.right, .wrong, .missed) .mark {
        border-color: var(--ink);
    }
    .row.on:is(.right, .wrong) .mark {
        background: var(--ink);
        color: var(--cr-bg);
    }
    .readonly {
        cursor: default;
    }
    .disabled {
        cursor: not-allowed;
    }
    .disabled .lead,
    .disabled .body {
        opacity: 0.35;
    }
</style>
