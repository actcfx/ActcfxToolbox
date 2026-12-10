<script lang="ts">
    import Sheet from "./Sheet.svelte";
    import ThemeToggle from "./ThemeToggle.svelte";
    import { loadEntries, newLocalId, pendingInit, removeEntry, saveEntry, type TripEntry } from "../lib/trips";
    import { createTrip } from "../lib/ops";
    import { importPlain } from "../lib/ydoc";
    import { sampleTrip } from "../lib/sample";
    import { parseYaml } from "../lib/yaml";
    import { formatDate, addDays } from "../lib/time";
    import { COMMON_CURRENCIES, allTimezones, deviceTimezone, guessCurrency } from "../lib/options";

    let { error = "" }: { error?: string } = $props();

    let entries = $state<TripEntry[]>(loadEntries());
    let creating = $state(false);
    let importing = $state(false);
    let linkText = $state("");
    let linkError = $state("");

    const today = new Date().toISOString().slice(0, 10);
    let form = $state({
        title: "",
        start: addDays(today, 30),
        end: addDays(today, 34),
        timezone: "Asia/Tokyo",
        currency: "JPY",
        settlementCurrency: "TWD",
        members: "",
    });
    let currencyTouched = false;
    const timezones = allTimezones();

    function open(e: TripEntry) {
        location.hash = `#/t/${encodeURIComponent(e.localId)}`;
    }

    function start(title: string, init: (doc: import("yjs").Doc) => void, extra: Partial<TripEntry> = {}) {
        const e: TripEntry = { localId: newLocalId(), title, updated: Date.now(), ...extra };
        pendingInit.set(e.localId, init);
        saveEntry(e);
        open(e);
    }

    function create(ev: SubmitEvent) {
        ev.preventDefault();
        const t = { ...form, title: form.title.trim() || "新的旅行" };
        if (t.end < t.start) t.end = t.start;
        const members = t.members.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
        if (!members.length) members.push("我");
        start(t.title, (doc) => createTrip(doc, members[0], { ...t, members }), { start: t.start, end: t.end });
    }

    function sample() {
        const s = sampleTrip();
        start(s.trip.title, (doc) => importPlain(doc, s), { start: s.trip.start, end: s.trip.end });
    }

    let yamlText = $state("");
    let yamlErrors = $state<string[]>([]);
    async function importFile(ev: Event) {
        const f = (ev.target as HTMLInputElement).files?.[0];
        if (f) yamlText = await f.text();
    }
    function doImport() {
        const r = parseYaml(yamlText);
        if (!r.ok) {
            yamlErrors = r.errors.map((e) => `${e.line ? `第 ${e.line} 行` : ""}${e.path ? `（${e.path}）` : ""}：${e.message}`);
            return;
        }
        const d = r.doc;
        start(d.trip.title, (doc) => importPlain(doc, d), { start: d.trip.start, end: d.trip.end });
    }

    function openLink(ev: SubmitEvent) {
        ev.preventDefault();
        const m = /#\/k\/([^\s]+)/.exec(linkText) ?? /^([a-z0-9]{10,32}\.[a-z0-9]{16,})$/.exec(linkText.trim());
        if (!m) {
            linkError = "看不懂這個連結，請貼上完整的行程網址。";
            return;
        }
        location.hash = `#/k/${m[1]}`;
    }

    function forget(e: TripEntry) {
        const msg = e.key
            ? `從這台裝置的清單移除「${e.title}」？\n共用的行程仍然保留在伺服器上，之後可以用連結再打開。`
            : `刪除「${e.title}」？\n這份行程只存在這台裝置上，刪除後無法復原。`;
        if (!confirm(msg)) return;
        removeEntry(e.localId);
        try {
            indexedDB.deleteDatabase(`trip:${e.localId}`);
        } catch {
            // ignore
        }
        entries = loadEntries();
    }

    const range = (e: TripEntry) => (e.start && e.end ? `${formatDate(e.start)} ～ ${formatDate(e.end)}` : "");
</script>

<div class="page">
    <header class="top spread">
        <a class="home" href="/">← 回到首頁</a>
        <ThemeToggle />
    </header>
    <main>
        <h1>旅攜歸</h1>
        <p class="muted">景點池、彈性行程、交通時間、飯店、分帳、提醒，可以多人同步編輯，也可以匯出 YAML 給 AI 修改。</p>

        {#if error}<p class="note bad">{error}</p>{/if}

        <div class="actions">
            <button class="primary" onclick={() => (creating = true)}>＋ 新的行程</button>
            <button onclick={() => (importing = true)}>匯入 YAML</button>
            <button onclick={sample}>建立範例行程</button>
        </div>

        <section>
            <h2 class="section-title">我的行程</h2>
            {#if entries.length}
                <ul class="list trips">
                    {#each entries as e (e.localId)}
                        <li class="card trip">
                            <button class="ghost open" onclick={() => open(e)}>
                                <span class="title">{e.title}</span>
                                <span class="small muted">{range(e)}</span>
                                <span class="row">
                                    {#if e.key}<span class="chip accent">{e.role === "view" ? "共用・唯讀" : "共用"}</span>{:else}<span class="chip">只在這台裝置</span>{/if}
                                </span>
                            </button>
                            <button class="ghost icon" aria-label={`移除 ${e.title}`} title="從清單移除" onclick={() => forget(e)}>🗑</button>
                        </li>
                    {/each}
                </ul>
            {:else}
                <p class="empty">還沒有行程。建立一個新的，或先看看範例行程。</p>
            {/if}
        </section>

        <section>
            <h2 class="section-title">打開別人分享的行程</h2>
            <form class="row" onsubmit={openLink}>
                <input class="grow" placeholder="貼上行程連結" bind:value={linkText} aria-label="行程連結" />
                <button type="submit">打開</button>
            </form>
            {#if linkError}<p class="note bad small">{linkError}</p>{/if}
        </section>

        <p class="tiny faint">
            行程資料存在這台裝置的瀏覽器裡。按「共用」之後才會上傳到伺服器，拿到連結的人可以一起編輯。
            iPhone 建議用 Safari「加入主畫面」，資料比較不會被系統清掉。
        </p>
    </main>
</div>

{#if creating}
    <Sheet title="新的行程" onclose={() => (creating = false)}>
        <form id="create" class="stack" onsubmit={create}>
            <label>名稱 <input bind:value={form.title} placeholder="例如：東京五日遊" /></label>
            <div class="field-row">
                <label>出發日期 <input type="date" bind:value={form.start} required /></label>
                <label>回程日期 <input type="date" bind:value={form.end} min={form.start} required /></label>
            </div>
            <label
                >目的地時區
                <input
                    list="tz-list"
                    bind:value={form.timezone}
                    onchange={() => {
                        if (!currencyTouched) form.currency = guessCurrency(form.timezone);
                    }}
                />
            </label>
            <datalist id="tz-list">
                {#each timezones as tz}<option value={tz}></option>{/each}
            </datalist>
            <div class="field-row">
                <label>當地幣別 <input list="cur-list" bind:value={form.currency} oninput={() => (currencyTouched = true)} maxlength="3" /></label>
                <label>結算幣別 <input list="cur-list" bind:value={form.settlementCurrency} maxlength="3" /></label>
            </div>
            <datalist id="cur-list">
                {#each COMMON_CURRENCIES as c}<option value={c}></option>{/each}
            </datalist>
            <label>成員（用逗號分開，第一個是你） <input bind:value={form.members} placeholder="小明, 小華, 小美" /></label>
            <p class="tiny faint">這台裝置的時區：{deviceTimezone()}。行程裡的時間一律以目的地時區顯示。</p>
        </form>
        {#snippet footer()}
            <button onclick={() => (creating = false)}>取消</button>
            <button class="primary" type="submit" form="create">建立</button>
        {/snippet}
    </Sheet>
{/if}

{#if importing}
    <Sheet title="從 YAML 建立行程" onclose={() => (importing = false)}>
        <div class="stack">
            <label>選擇檔案 <input type="file" accept=".yaml,.yml,text/yaml,text/plain" onchange={importFile} /></label>
            <label>或貼上 YAML <textarea rows="10" bind:value={yamlText} spellcheck="false"></textarea></label>
            {#each yamlErrors as e}<p class="note bad small">{e}</p>{/each}
        </div>
        {#snippet footer()}
            <button onclick={() => (importing = false)}>取消</button>
            <button class="primary" disabled={!yamlText.trim()} onclick={doImport}>建立</button>
        {/snippet}
    </Sheet>
{/if}

<style>
    .page {
        min-height: 100svh;
        padding: calc(8px + var(--safe-top)) calc(16px + var(--safe-right)) calc(24px + var(--safe-bottom)) calc(16px + var(--safe-left));
    }
    .top {
        max-width: 760px;
        margin: 0 auto;
    }
    .home {
        font-size: 0.9rem;
        text-decoration: none;
    }
    main {
        max-width: 760px;
        margin: 0 auto;
        display: grid;
        gap: 20px;
        padding-top: 8px;
    }
    h1 {
        font-size: 1.8rem;
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    .trips {
        display: grid;
        gap: 8px;
    }
    .trip {
        display: flex;
        align-items: center;
        padding: 4px;
    }
    .open {
        flex: 1;
        display: grid;
        justify-items: start;
        text-align: left;
        gap: 2px;
        padding: 8px 10px;
        white-space: normal;
    }
    .title {
        font-weight: 700;
        font-size: 1.05rem;
    }
</style>
