<script lang="ts">
    import { Button, IconButton, MetaLine, Tag } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import type { Row } from "../../../projects/jp-verbs/src/pages/_types";

    // 動詞表的一列：原課次的詞（original），或縮排在它下面的跨課對照詞（comparison）。
    // 用共用元件組成：自他配對（藍）／相關詞（白底，對照列是灰底，--tag-other 在淺色模式會看不出來）是 Tag，對照詞的課次是 Button（link），類別和自他是 MetaLine。
    // 辭書形、ます形、て形和說明是資料裡的小段 HTML（振假名、定義列表），樣式在頁面的 _new.css。
    // 頁面不載入 Svelte 的互動程式（伺服器產生 HTML），展開和收起由頁面的 _new.ts 處理。
    let { row }: { row: Row } = $props();

    const pair = $derived(row.type === "comparison" && row.kind === "pair");
</script>

<div class="row {row.type}" class:pair id={row.id} data-word={row.word}>
    <div class="c dic" lang="ja">
        {#if row.type === "original" && row.kids > 0}
            <!-- 展開時箭頭朝下；收起時外層轉回朝右（_new.css） -->
            <span class="disc"><IconButton icon={ic.chev} label="收起或展開這組對照" size="sm" turn={90} /></span>
        {/if}
        <span class="w">{@html row.dic}</span>
    </div>
    <div class="c les">
        {#if row.type === "comparison"}
            <Tag label={pair ? "自他配對" : "相關詞"} bg={pair ? "var(--tag-booked)" : "var(--card)"} size="md" />
            <Button variant="link" size="sm" label="{row.lesson}課" href="#v{row.word}" />
        {:else if row.kids > 0}
            <!-- 收起時才出現，按一下展開這組對照 -->
            <span class="more"><Button variant="link" size="sm" label="{row.kids} 個對照" /></span>
        {/if}
    </div>
    <div class="c masu" lang="ja">{@html row.masu}</div>
    <div class="c te" lang="ja">{@html row.te}</div>
    <div class="c meta"><MetaLine items={[{ text: `第${row.group}類` }, { text: row.vt }]} size={12} gap={8} /></div>
    <div class="c note">{@html row.note}</div>
</div>
