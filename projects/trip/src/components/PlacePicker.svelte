<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import { useTrip, useUI } from "../lib/context";
    import { addItem } from "../lib/ops";
    import { CATEGORY_LABEL, PRIORITY_LABEL } from "../lib/schema";
    import { formatDate } from "../lib/time";

    let { date, index, onclose }: { date: string; index?: number; onclose: () => void } = $props();
    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    let q = $state("");
    let title = $state("");
    let start = $state("");
    let showUsed = $state(false);

    const used = $derived(new Set(data.days.flatMap((d) => d.items.map((i) => i.place).filter(Boolean))));
    const list = $derived(
        data.places
            .filter((p) => p.category !== "hotel")
            .filter((p) => showUsed || !used.has(p.id))
            .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()))
            .sort((a, b) => ["must", "want", "maybe", undefined].indexOf(a.priority) - ["must", "want", "maybe", undefined].indexOf(b.priority)),
    );

    function add(place?: string) {
        store.run(addItem, date, { ...(place ? { place } : { title: title.trim() || "新項目" }), ...(start ? { start } : {}) }, index);
        onclose();
    }
</script>

<Sheet title={`加入 ${formatDate(date)}`} {onclose}>
    <div class="stack">
        <div class="row">
            <input class="grow" placeholder="搜尋景點池" bind:value={q} />
            <label class="inline small nowrap"><input type="checkbox" bind:checked={showUsed} /> 含已排入</label>
        </div>
        <ul class="list picks">
            {#each list as p (p.id)}
                <li>
                    <button class="pick" onclick={() => add(p.id)}>
                        <span class="grow">{p.name}</span>
                        <span class="chip">{CATEGORY_LABEL[p.category]}</span>
                        {#if p.priority}<span class="chip accent">{PRIORITY_LABEL[p.priority]}</span>{/if}
                        {#if used.has(p.id)}<span class="chip">已排入</span>{/if}
                    </button>
                </li>
            {:else}
                <li class="empty">景點池裡沒有符合的地點。</li>
            {/each}
        </ul>
        <button onclick={() => { onclose(); ui.newPlace = { name: q }; }}>＋ 新增地點到景點池</button>
        <div class="section-title">或加入自由項目（不在景點池）</div>
        <div class="row">
            <input class="grow" placeholder="例如：午餐、搭新幹線" bind:value={title} />
            <input type="time" bind:value={start} style="width: 8em" aria-label="固定時間（選填）" />
            <button onclick={() => add()} disabled={!title.trim()}>加入</button>
        </div>
    </div>
</Sheet>

<style>
    .picks {
        display: grid;
        gap: 4px;
        max-height: 45dvh;
        overflow: auto;
    }
    .pick {
        width: 100%;
        justify-content: flex-start;
        text-align: left;
        white-space: normal;
    }
</style>
