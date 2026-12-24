<script lang="ts" module>
    export interface HubPage {
        slug: string;
        title: string;
        description?: string;
        date?: string;
        tags?: string[];
        /** 只有自己使用：卡片顯示「尚未開放」，點了才輸入密碼。值是檢查密碼的 API（GET，在 /<slug>/ 底下） */
        private?: string;
    }
</script>

<script lang="ts">
    import { flushSync } from "svelte";
    import { Button, FilterGroup, Icon, Tag, TextField, type FilterOption } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { reflow } from "@toolbox/shared/ui/motion";
    import { callApi, messageOf, savedPassword, savePassword } from "@toolbox/shared/ui/password";

    let { pages }: { pages: HubPage[] } = $props();

    // 只有自己使用的專案：signedIn 是這台裝置記住密碼的專案，asking 是正在輸入密碼的專案
    let signedIn = $state<string[]>([]);
    let asking = $state("");
    let password = $state("");
    let error = $state("");
    let busy = $state(false);
    let phone = $state(false);
    let form: HTMLFormElement | undefined = $state();

    function close() {
        asking = password = error = "";
        busy = false;
    }
    // pageshow：從專案按「上一頁」回來時，瀏覽器會還原離開前的畫面，所以要再檢查一次
    function refresh() {
        signedIn = pages.filter((p) => p.private && savedPassword(p.slug)).map((p) => p.slug);
        close();
    }
    $effect(refresh);
    function ask(slug: string) {
        phone = matchMedia("(max-width: 760px)").matches;
        // 關掉時，瀏覽器會補送一次 change，把輸入過的字寫回來，所以打開時才清空
        password = "";
        flushSync(() => (asking = slug));
        form?.querySelector("input")?.focus(); // 在點擊的當下聚焦，手機才會打開鍵盤
    }
    /** 沒有輸入就點其他地方：關掉。切換到其他 App（例如去複製密碼）時不關 */
    function leave(e: FocusEvent) {
        if (!password && document.hasFocus() && !form?.contains(e.relatedTarget as Node | null)) close();
    }
    async function login(e: SubmitEvent, p: HubPage) {
        e.preventDefault();
        if (busy || !password) return;
        busy = true;
        try {
            await callApi(`/${p.slug}/${p.private}`, password);
            savePassword(p.slug, password);
            location.href = `/${p.slug}/`;
        } catch (e) {
            error = messageOf(e);
            busy = false;
        }
    }

    const UNTAGGED_VALUE = "__untagged__";
    const UNTAGGED_BG = "var(--tag-none)";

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

<svelte:window onpageshow={(e) => e.persisted && refresh()} />

{#snippet about(p: HubPage)}
    {#if p.tags?.length}
        <div class="tags">
            {#each p.tags as t (t)}
                <Tag label={t} bg={tagBg(t)} size="md" />
            {/each}
        </div>
    {/if}
    <h2>{p.title}</h2>
    {#if p.description}<p>{p.description}</p>{/if}
{/snippet}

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
            {#if p.private && !signedIn.includes(p.slug)}
                <div class="card closed">
                    {@render about(p)}
                    {#if asking === p.slug}
                        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                        <form
                            class="card-foot"
                            bind:this={form}
                            onsubmit={(e) => login(e, p)}
                            onfocusout={leave}
                            onkeydown={(e) => e.key === "Escape" && close()}
                        >
                            <div class="grow"><TextField type="password" label="密碼" placeholder="密碼" {phone} bind:value={password} invalid={!!error} hint={error} oninput={() => (error = "")} /></div>
                            <Button label="登入" size={phone ? "lg" : "md"} disabled={busy || !password} onclick={() => form?.requestSubmit()} />
                        </form>
                    {:else}
                        <div class="card-foot"><button class="soon" onclick={() => ask(p.slug)}>尚未開放</button></div>
                    {/if}
                </div>
            {:else}
                <a class="card" href={`/${p.slug}/`}>
                    {@render about(p)}
                    <div class="card-foot">
                        {#if p.date}<span class="date">{p.date}</span>{/if}
                        <span class="grow"></span>
                        <span class="go" aria-hidden="true">
                            <Icon d={ic.next} size={12} stroke={1.6} />
                        </span>
                    </div>
                </a>
            {/if}
        </div>
    {/each}
</div>

<style>
    .filterbar {
        margin-bottom: var(--space-5);
    }
    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: var(--space-5);
    }
    .cell {
        display: flex;
    }
    .card {
        display: flex;
        flex-direction: column;
        width: 100%;
        min-height: 200px;
        /* 最下面一行的行高本身留了 8px，所以下面少 8px，看起來和其他三邊一樣 */
        padding: var(--space-6) var(--space-6) var(--space-4);
        border-radius: var(--radius-l);
        color: var(--ink);
        background: color-mix(in srgb, var(--card), var(--tint-ink) var(--tint, 0%));
        box-shadow: var(--card-shadow);
        transition:
            transform calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            box-shadow calc(0.25s * var(--motion-scale, 1)) var(--ease-smooth-out),
            background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        a.card:hover {
            text-decoration: none;
            transform: translate3d(0, -4px, 0);
            box-shadow: var(--card-lift);
            --tint: var(--tint-hover);
        }
    }
    a.card:active {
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
        gap: var(--space-1);
        margin-bottom: var(--space-3);
    }
    .card h2 {
        margin: 0;
        font-size: var(--text-h2);
        font-weight: var(--bold);
        letter-spacing: -0.02em;
        line-height: var(--line-h2);
    }
    .card p {
        margin: var(--space-2) 0 0;
        font-size: var(--text-s);
        color: var(--ink2);
        line-height: var(--line-s);
    }
    .card-foot {
        margin-top: auto;
        padding-top: var(--space-5);
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    form.card-foot {
        align-items: flex-start;
    }
    /* 尚未開放：卡片不浮起，內容變淡 */
    .closed {
        background: color-mix(in srgb, var(--card) 48%, transparent);
        box-shadow: none;
    }
    .closed .tags,
    .closed h2,
    .closed > p {
        opacity: 0.35;
    }
    /* 看起來是一般的文字，實際上是按鈕；高度和密碼欄位相同，換成欄位時卡片不會變高 */
    .soon {
        height: var(--control-m);
        padding: 0;
        border: 0;
        border-radius: var(--radius-xs);
        background: none;
        color: var(--ink2);
        font: inherit;
        cursor: default;
    }
    .soon:focus-visible {
        outline: 2px solid var(--accent-text);
        outline-offset: 2px;
    }
    .date {
        font-size: var(--text-xs);
        color: var(--ink2);
        font-variant-numeric: tabular-nums;
    }
    .grow {
        flex: 1;
        min-width: 0;
    }
    .go {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        corner-shape: round;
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
        padding: var(--space-12);
        text-align: center;
        color: var(--ink2);
        background: var(--card);
        border-radius: var(--radius-l);
        box-shadow: var(--card-shadow);
    }
    @media (max-width: 760px) {
        .grid {
            grid-template-columns: 1fr;
            gap: var(--space-3);
        }
        .card {
            min-height: 0;
            padding: var(--space-5);
        }
        .card h2 {
            font-size: var(--text-h3);
        }
        .soon {
            height: var(--control-l);
        }
    }
</style>
