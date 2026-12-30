<script lang="ts">
    import { Avatar } from "@toolbox/shared/ui";
    import { memberColor } from "../../lib/members";
    import type { Member } from "../../lib/schema";
    import { memberName } from "../../lib/split";

    // 花費卡的第二行：付款人的頭像，後面是分類。放在 ListRow（variant="entry"）的 sub。
    //   超過 4 個人時只列出前 3 個，後面寫還有幾個人，卡片才不會變高。報讀軟體讀全部的名稱。
    let { members, ids, note = "" }: { members: Member[]; ids: string[]; note?: string } = $props();

    const MAX = 4;
    const shown = $derived(ids.length > MAX ? ids.slice(0, MAX - 1) : ids);
    const rest = $derived(ids.slice(shown.length));
    const names = (list: string[]) => list.map((id) => memberName(members, id)).join("、");
</script>

<span class="by">
    <span class="faces" role="img" aria-label="{names(ids)} 付款">
        {#each shown as id (id)}<Avatar name={memberName(members, id)} color={memberColor(members, id)} />{/each}
        {#if rest.length}<span title={names(rest)}>+{rest.length}</span>{/if}
    </span>
    {#if note}<span>{note}</span>{/if}
</span>

<style>
    /* ListRow 的補充資訊只算字的高度，頭像比字高的部分上下平分，卡片的高度和只有文字時一樣 */
    .by {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin-block: calc((1cap - var(--line-s)) / 2);
    }
    .faces {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--space-1);
    }
</style>
