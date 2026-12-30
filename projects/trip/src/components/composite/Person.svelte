<script lang="ts">
    import { Avatar } from "@toolbox/shared/ui";
    import { memberName } from "../../lib/split";
    import type { Member } from "../../lib/schema";
    import { memberColor } from "../../lib/members";

    // 分帳裡的一個人：頭像和名稱，同一個人到處都是同樣的顏色。名稱太長時用省略號。
    //   face：只有頭像，放在已經有名稱的地方（例如標籤 ChoiceChip 的 lead）
    //   頭像只是裝飾，報讀軟體只讀名稱，才不會唸兩次
    let { members, id, face = false }: { members: Member[]; id: string; face?: boolean } = $props();

    const name = $derived(memberName(members, id));
</script>

{#snippet avatar()}<span class="face" aria-hidden="true"><Avatar {name} color={memberColor(members, id)} /></span>{/snippet}

{#if face}
    {@render avatar()}
{:else}
    <span class="person" title={name}>{@render avatar()}<span class="t">{name}</span></span>
{/if}

<style>
    .face {
        display: inline-flex;
        flex: none;
    }
    .person {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        min-width: 0;
        max-width: 100%;
    }
    .t {
        min-width: 0;
        overflow-x: clip;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
</style>
