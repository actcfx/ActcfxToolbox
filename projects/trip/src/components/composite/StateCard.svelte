<script lang="ts">
    import type { Snippet } from "svelte";

    // 旅程還不能顯示時的狀態卡：標題、一段說明和按鈕（actions）。
    // 沒有按鈕時不要傳 actions，卡片下面才不會多出按鈕列的留白。
    let { title, text, actions }: { title: string; text: string; actions?: Snippet } = $props();
</script>

<div class="statecard">
    <h1>{title}</h1>
    <p>{text}</p>
    {#if actions}
        <div class="stateactions">{@render actions()}</div>
    {/if}
</div>

<style>
    .statecard {
        width: 100%;
        max-width: 420px;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-6);
        border-radius: var(--radius-l);
        background: var(--panel);
        box-shadow: var(--card-shadow);
    }
    /* 行高和字距要寫明：入口網站（元件總覽）的 h1 有自己的行高和字距 */
    h1 {
        margin: 0;
        font-size: var(--text-l);
        line-height: normal;
        letter-spacing: normal;
        font-weight: var(--bold);
    }
    p {
        margin: 0;
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink2);
    }
    .stateactions {
        display: flex;
        margin-top: var(--space-1);
    }
</style>
