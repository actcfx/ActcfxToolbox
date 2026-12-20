<script lang="ts">
    // 標籤：粉彩底＋黑字（深色模式是暗底＋淺灰字），字重 450；固定高度，文字用 .t（text-box）置中
    let { label, bg, size = "sm" }: { label: string; bg: string; size?: "sm" | "md" } = $props();
</script>

<span class="tag" class:md={size === "md"} style:background={bg}><span class="t">{label}</span></span>

<style>
    /* 外層用區塊的 flex（不是 inline-flex）：行內元素會被行高撐開，標籤會往下偏，和旁邊的小字對不齊 */
    .tag {
        display: flex;
        flex: none;
        width: fit-content;
        align-items: center;
        box-sizing: border-box;
        height: 16px;
        padding: 0 8px;
        border-radius: 999px;
        font-size: 12px;
        line-height: 16px;
        font-weight: var(--regular);
        white-space: nowrap;
        color: var(--tag-ink);
    }
    .md {
        height: 20px;
        padding: 0 8px;
        font-size: 12px;
    }
</style>
