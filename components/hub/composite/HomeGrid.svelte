<script lang="ts" module>
    export interface HubPage {
        slug: string;
        title: string;
        description?: string;
        date?: string;
        tags?: string[];
    }
</script>

<script lang="ts">
    import { FilterGroup, Icon, Tag, type FilterOption } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { reflow } from "@toolbox/shared/ui/motion";

    let { pages }: { pages: HubPage[] } = $props();

    const UNTAGGED_VALUE = "__untagged__";
    const UNTAGGED_BG = "color-mix(in srgb, var(--sub-press), var(--tint-ink) 14%)";

    const FIXED_TAG_BG: Record<string, string> = {
        旅遊: "var(--tag-sight)",
        工具: "var(--tag-booked)",
        日語: "var(--tag-food)",
        學習: "var(--tag-info)",
        其他: "var(--tag-other)",
    };
    const FALLBACK_TAG_BGS = [
        "var(--tag-sight)",
        "var(--tag-food)",
        "var(--tag-shop)",
        "var(--tag-info)",
        "var(--tag-want)",
        "var(--tag-other)",
    ];

    let activeTags = $state<string[]>([]);
    const allTags = $derived.by(() => {
        const seen = new Set<string>();
        for (const p of pages) {
            for (const t of p.tags ?? []) seen.add(t);
        }
        return [...seen];
    });
    const tagIndex = $derived(new Map(allTags.map((t, i) => [t, i])));
    const tagBg = (label: string) =>
        FIXED_TAG_BG[label] ?? FALLBACK_TAG_BGS[(tagIndex.get(label) ?? 0) % FALLBACK_TAG_BGS.length];
    const visiblePages = $derived(
        activeTags.length > 0
            ? pages.filter((p) => {
                  const tags = p.tags ?? [];
                  return activeTags.some((t) =>
                      t === UNTAGGED_VALUE ? tags.length === 0 : tags.includes(t),
                  );
              })
            : pages,
    );
    const filterOptions = $derived<FilterOption[]>([
        ...allTags.map((t) => ({ value: t, label: t, bg: tagBg(t) })),
        ...(allTags.includes("其他") ? [] : [{ value: "其他", label: "其他", bg: "var(--tag-other)" }]),
        { value: UNTAGGED_VALUE, label: "無標籤", bg: UNTAGGED_BG },
    ]);
</script>

{#if pages.length > 0}
    <div class="filterbar">
        <FilterGroup bind:selected={activeTags} options={filterOptions} label="篩選標籤" />
    </div>
{/if}

<div class="grid">
    {#if pages.length === 0}
        <div class="empty">還沒有頁面。用 <code>npm run new &lt;slug&gt;</code> 建立第一個。</div>
    {:else if visiblePages.length === 0}
        <div class="empty">沒有符合篩選條件的頁面。</div>
    {/if}
    {#each visiblePages as p (p.slug)}
        <div class="cell" animate:reflow>
            <a class="card" href={`/${p.slug}/`}>
                {#if p.tags?.length}
                    <div class="tags">
                        {#each p.tags as t (t)}
                            <Tag label={t} bg={tagBg(t)} size="md" />
                        {/each}
                    </div>
                {/if}
                <h2>{p.title}</h2>
                {#if p.description}<p>{p.description}</p>{/if}
                <div class="card-foot">
                    {#if p.date}<span class="date">{p.date}</span>{/if}
                    <span class="grow"></span>
                    <span class="go" aria-hidden="true">
                        <Icon d={ic.next} size={12} stroke={1.6} />
                    </span>
                </div>
            </a>
        </div>
    {/each}
</div>

<style>
    .filterbar {
        margin-bottom: 20px;
    }
    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 20px;
    }
    .cell {
        display: flex;
    }
    .card {
        display: flex;
        flex-direction: column;
        width: 100%;
        min-height: 200px;
        padding: 24px 24px 20px;
        border-radius: 16px;
        color: var(--ink);
        background: color-mix(in srgb, var(--card), var(--tint-ink) var(--tint, 0%));
        box-shadow: var(--card-shadow);
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            box-shadow calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .card:hover {
            text-decoration: none;
            transform: translate3d(0, -4px, 0);
            box-shadow: var(--card-lift);
            --tint: var(--tint-hover);
        }
    }
    .card:active {
        text-decoration: none;
        --tint: var(--tint-press);
    }
    .card:focus-visible {
        outline: 2px solid var(--accent-text);
        outline-offset: 4px;
    }
    .tags {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-bottom: 12px;
    }
    .card h2 {
        margin: 0;
        font-size: 24px;
        font-weight: var(--bold);
        letter-spacing: -0.02em;
        line-height: 32px;
    }
    .card p {
        margin: 8px 0 0;
        font-size: 14px;
        color: var(--ink2);
        line-height: 20px;
    }
    .card-foot {
        margin-top: auto;
        padding-top: 20px;
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .date {
        font-size: 12px;
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .grow {
        flex: 1;
    }
    .go {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--accent);
        color: var(--accent-ink);
        transition:
            opacity calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        .go {
            opacity: 0;
            transform: translateX(-8px) scale(0.9);
        }
        .card:hover .go,
        .card:focus-visible .go {
            opacity: 1;
            transform: none;
        }
    }
    .empty {
        grid-column: 1 / -1;
        padding: 48px;
        text-align: center;
        color: var(--ink2);
        background: var(--card);
        border-radius: 16px;
        box-shadow: var(--card-shadow);
    }
    @media (max-width: 760px) {
        .grid {
            grid-template-columns: 1fr;
            gap: 12px;
        }
        .card {
            min-height: 0;
            padding: 20px;
        }
        .card h2 {
            font-size: 20px;
        }
    }
</style>
