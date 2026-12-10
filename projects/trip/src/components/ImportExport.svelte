<script lang="ts">
    import { useTrip } from "../lib/context";
    import { toYaml, parseYaml, diffDocs, type DiffLine } from "../lib/yaml";
    import { aiPrompt } from "../lib/ai";
    import { toIcs } from "../lib/ics";
    import { toKml } from "../lib/links";
    import { importPlain } from "../lib/ydoc";
    import { LOCAL_ORIGIN, commit, syncStayItems } from "../lib/ops";
    import type { TripDoc } from "../lib/schema";

    const store = useTrip();
    const data = $derived(store.data!);
    const ro = store.readonly;
    let msg = $state("");
    let text = $state("");
    let errors = $state<string[]>([]);
    let pending = $state<{ doc: TripDoc; diff: DiffLine[] } | undefined>();

    const slug = $derived(data.trip.title.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 40) || "trip");

    function download(content: string, name: string, type: string) {
        const blob = new Blob([content], { type });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    async function copy(content: string, what: string) {
        try {
            await navigator.clipboard.writeText(content);
            msg = `已複製${what}`;
        } catch {
            msg = "無法複製，請改用下載。";
        }
        setTimeout(() => (msg = ""), 3000);
    }

    async function readFile(e: Event) {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) text = await f.text();
    }

    function check() {
        errors = [];
        pending = undefined;
        // 貼上的內容可能包含 AI 回覆的 ```yaml 區塊
        const m = /```(?:ya?ml)?\s*\n([\s\S]*?)```/.exec(text);
        const r = parseYaml(m ? m[1] : text);
        if (!r.ok) {
            errors = r.errors.map((e) => `${e.line ? `第 ${e.line} 行` : ""}${e.path ? `（${e.path}）` : ""}：${e.message}`);
            return;
        }
        pending = { doc: r.doc, diff: diffDocs(data, r.doc) };
    }

    function apply() {
        if (!pending) return;
        const doc = pending.doc;
        const n = pending.diff.length;
        commit(store.doc, store.who, `匯入 YAML（${n} 處變更）`, () => importPlain(store.doc, doc), LOCAL_ORIGIN);
        // AI 可能改了住宿，讓入住、退房項目和住宿一致
        store.run(syncStayItems);
        pending = undefined;
        text = "";
        msg = `已匯入 ${n} 處變更。可以用上方的「復原」還原。`;
    }

    const schemaUrl = `${import.meta.env.BASE_URL}trip.schema.json`;
    const isIOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
    const calUrl = $derived(store.links().calendar);
</script>

<div class="stack">
    <section class="stack">
        <div class="section-title">給 AI 修改</div>
        <p class="tiny muted">複製「說明 + 目前的行程」，貼到 ChatGPT、Claude 等 AI，寫下你的要求。AI 回傳的 YAML 貼到下面的「匯入」。</p>
        <div class="row">
            <button class="primary" onclick={() => copy(aiPrompt(toYaml(data)), "給 AI 的說明和行程")}>複製給 AI</button>
            <button onclick={() => copy(toYaml(data), " YAML")}>只複製 YAML</button>
            <button onclick={() => download(toYaml(data), `${slug}.yaml`, "text/yaml")}>下載 YAML</button>
        </div>
        <a class="tiny" href={schemaUrl} target="_blank" rel="noopener">格式說明（JSON Schema）</a>
    </section>

    {#if !ro}
        <section class="stack">
            <div class="section-title">匯入 YAML</div>
            <input type="file" accept=".yaml,.yml,text/yaml,text/plain" onchange={readFile} />
            <textarea rows="8" bind:value={text} spellcheck="false" placeholder="貼上 YAML（可以直接貼 AI 的整段回覆）"></textarea>
            <button onclick={check} disabled={!text.trim()}>檢查並預覽變更</button>
            {#each errors as e}<p class="note bad small">{e}</p>{/each}
            {#if pending}
                <div class="card diff">
                    {#if pending.diff.length}
                        <div class="section-title">{pending.diff.length} 處變更</div>
                        <ul class="list">
                            {#each pending.diff as d}
                                <li class="small d-{d.kind}">{d.kind === "add" ? "＋ 新增" : d.kind === "remove" ? "－ 刪除" : "～ 修改"} {d.label}</li>
                            {/each}
                        </ul>
                        <div class="row">
                            <button class="primary" onclick={apply}>套用</button>
                            <button onclick={() => (pending = undefined)}>取消</button>
                        </div>
                    {:else}
                        <p class="small">和目前的行程完全相同，沒有需要匯入的變更。</p>
                    {/if}
                </div>
            {/if}
        </section>
    {/if}

    <section class="stack">
        <div class="section-title">匯出</div>
        <div class="row">
            {#if calUrl && isIOS}
                <a class="btn" href={calUrl}>加入 iPhone 行事曆（.ics）</a>
            {:else}
                <button onclick={() => download(toIcs(data, { tripId: store.entry.localId }), `${slug}.ics`, "text/calendar")}>行事曆（.ics）</button>
            {/if}
            <button onclick={() => download(toKml(data), `${slug}.kml`, "application/vnd.google-earth.kml+xml")}>地圖（KML）</button>
        </div>
        <p class="tiny faint">KML 可以匯入 Google My Maps（我的地圖），在手機的 Google Maps 裡看整趟行程。{#if isIOS && !calUrl}iPhone 下載 .ics 後，從「檔案」打開加入行事曆；共用行程可以直接訂閱。{/if}</p>
    </section>
    {#if msg}<p class="note ok small">{msg}</p>{/if}
</div>

<style>
    .diff {
        padding: 10px;
        display: grid;
        gap: 6px;
        max-height: 50dvh;
        overflow: auto;
    }
    .d-add {
        color: var(--ok);
    }
    .d-remove {
        color: var(--bad);
    }
    textarea {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: max(16px, 0.85rem);
    }
</style>
