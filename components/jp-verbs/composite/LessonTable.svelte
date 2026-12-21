<script lang="ts">
    import { IconButton } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import VerbEntry from "./VerbEntry.svelte";
    import type { Lesson, OriginalRow, Row } from "../../../projects/jp-verbs/src/pages/_types";

    // 一課的動詞表：課次標題（可以一次收起或展開本課全部對照）和一張卡片。
    // 每個原詞和它下面的對照詞是一組（.group）；對照詞放在 .kids 裡，收起時高度縮到 0。
    // 電腦是六欄的表格，窄的時候說明換到下一列，手機變成卡片（版面都在頁面的 _new.css）。
    let { section, lesson }: { section: string; lesson: Lesson } = $props();

    const groups = $derived.by(() => {
        const out: { head: OriginalRow; kids: Row[] }[] = [];
        for (const row of lesson.rows) {
            if (row.type === "original") out.push({ head: row, kids: [] });
            else out.at(-1)?.kids.push(row);
        }
        return out;
    });
    const hasKids = $derived(groups.some((g) => g.kids.length > 0));
</script>

<section class="lesson" id="{section}-{lesson.n}" data-title="第{lesson.n}課">
    <div class="lhead">
        <h3>第{lesson.n}課</h3>
        {#if hasKids}
            <span class="lfold"><IconButton icon={ic.chev} label="收起或展開本課全部對照" size="sm" turn={90} /></span>
        {/if}
    </div>
    <div class="table" role="table" aria-label="第{lesson.n}課動詞">
        <div class="row cols" role="row">
            <div class="c dic" role="columnheader">辭書形</div>
            <div class="c les" role="columnheader"></div>
            <div class="c masu" role="columnheader">ます形</div>
            <div class="c te" role="columnheader">て形</div>
            <div class="c meta" role="columnheader">類別</div>
            <div class="c note" role="columnheader">說明</div>
        </div>
        {#each groups as g (g.head.id)}
            <div class="group" class:parent={g.kids.length > 0}>
                <VerbEntry row={g.head} />
                {#if g.kids.length}
                    <div class="kids">
                        <div class="kids-in">
                            {#each g.kids as k (k.id)}<VerbEntry row={k} />{/each}
                        </div>
                    </div>
                {/if}
            </div>
        {/each}
    </div>
</section>
