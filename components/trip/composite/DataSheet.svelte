<script lang="ts">
    import { Button, Segmented, Tag } from "@toolbox/shared/ui";
    import { aiPrompt } from "../../../projects/trip/src/lib/ai";
    import { toIcs } from "../../../projects/trip/src/lib/ics";
    import { toKml } from "../../../projects/trip/src/lib/links";
    import type { TripDoc } from "../../../projects/trip/src/lib/schema";
    import { diffDocs, parseYaml, stripYamlFence, toYaml, type DiffLine, type ParseError } from "../../../projects/trip/src/lib/yaml";

    // 匯入與匯出面板：支援 YAML、複製給 AI 修改、行事曆（.ics）、Google My Maps（.kml），以及匯入前驗證與差異預覽。
    let {
        phone = false,
        doc,
        tripId,
        calendarUrl,
        readonly,
        onImport,
    }: {
        phone?: boolean;
        doc: TripDoc;
        tripId?: string;
        calendarUrl?: string;
        readonly: boolean;
        onImport: (next: TripDoc) => Promise<boolean>;
    } = $props();

    let mode = $state<"export" | "import">("export");
    let showYamlPreview = $state(false);
    let copied = $state<"" | "yaml" | "ai" | "cal">("");

    let importText = $state("");
    let fileInput = $state<HTMLInputElement | undefined>();
    let parseErrors = $state<ParseError[]>([]);
    let diffLines = $state<DiffLine[] | null>(null);
    let parsedDoc = $state<TripDoc | null>(null);
    let importing = $state(false);
    let importMsg = $state("");

    const yamlText = $derived(toYaml(doc));
    const safeFileBase = $derived((doc.trip.title || "trip").replace(/[\\/:*?"<>|]+/g, "_").trim() || "trip");

    function downloadText(filename: string, content: string, mime: string) {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function copyText(kind: "yaml" | "ai" | "cal", text: string) {
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
        }
        copied = kind;
        window.setTimeout(() => {
            if (copied === kind) copied = "";
        }, 1800);
    }

    async function handleFilePick(e: Event) {
        const input = e.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        importText = await file.text();
        parseErrors = [];
        diffLines = null;
        parsedDoc = null;
        importMsg = "";
        input.value = "";
    }

    function runPreview() {
        importMsg = "";
        parseErrors = [];
        diffLines = null;
        parsedDoc = null;
        const clean = stripYamlFence(importText);
        if (!clean) {
            parseErrors = [{ message: "請先貼上 YAML 內容或選擇檔案" }];
            return;
        }
        const res = parseYaml(clean);
        if (!res.ok) {
            parseErrors = res.errors;
            return;
        }
        parsedDoc = res.doc;
        diffLines = diffDocs(doc, res.doc);
    }

    async function applyImport() {
        if (!parsedDoc || readonly || importing) return;
        importing = true;
        importMsg = "";
        try {
            const ok = await onImport(parsedDoc);
            if (ok) {
                importText = "";
                parsedDoc = null;
                diffLines = null;
                parseErrors = [];
                importMsg = "已成功匯入行程（可使用復原回復）";
            } else {
                parseErrors = [{ message: "目前無法匯入行程，請確認權限。" }];
            }
        } finally {
            importing = false;
        }
    }

    const diffLabel = { add: "新增", change: "修改", remove: "刪除" } as const;
    const diffBg = {
        add: "var(--tag-sight)",
        change: "var(--tag-food)",
        remove: "var(--tag-must)",
    } as const;
</script>

<div class="datasheet" class:phone>
    <Segmented
        width="100%"
        options={[
            { label: "匯出", on: mode === "export", pick: () => (mode = "export") },
            { label: "匯入", on: mode === "import", pick: () => (mode = "import") },
        ]}
    />

    {#if mode === "export"}
        <section class="card">
            <div class="row">
                <div class="info">
                    <strong>YAML 行程檔</strong>
                    <p>完整備份行程結構（schemaVersion 2），可隨時匯入還原。</p>
                </div>
                <div class="btns">
                    <Button
                        variant="soft"
                        size={phone ? "md" : "sm"}
                        label={copied === "yaml" ? "已複製" : "複製 YAML"}
                        onclick={() => void copyText("yaml", yamlText)}
                    />
                    <Button
                        variant="primary"
                        size={phone ? "md" : "sm"}
                        label="下載 .yaml"
                        onclick={() => downloadText(`${safeFileBase}.yaml`, yamlText, "application/yaml;charset=utf-8")}
                    />
                </div>
            </div>
        </section>

        <section class="card">
            <div class="row">
                <div class="info">
                    <strong>複製給 AI 修改</strong>
                    <p>附帶完整格式說明與目前 YAML，AI 回傳後直接貼進「匯入」。</p>
                </div>
                <div class="btns">
                    <Button
                        variant="soft"
                        size={phone ? "md" : "sm"}
                        label={copied === "ai" ? "已複製" : "複製 AI 提示詞"}
                        onclick={() => void copyText("ai", aiPrompt(yamlText))}
                    />
                </div>
            </div>
        </section>

        <section class="card">
            <div class="row">
                <div class="info">
                    <strong>行事曆（.ics）</strong>
                    <p>匯入 Apple、Google 或 Outlook 行事曆，含出發提醒。</p>
                </div>
                <div class="btns">
                    {#if calendarUrl}
                        <Button
                            variant="soft"
                            size={phone ? "md" : "sm"}
                            label={copied === "cal" ? "已複製" : "複製訂閱網址"}
                            onclick={() => void copyText("cal", calendarUrl)}
                        />
                    {/if}
                    <Button
                        variant="soft"
                        size={phone ? "md" : "sm"}
                        label="下載 .ics"
                        onclick={() => downloadText(`${safeFileBase}.ics`, toIcs(doc, { tripId }), "text/calendar;charset=utf-8")}
                    />
                </div>
            </div>
        </section>

        <section class="card">
            <div class="row">
                <div class="info">
                    <strong>Google My Maps（.kml）</strong>
                    <p>將每天景點與景點池匯入 Google My Maps 查看圖層。</p>
                </div>
                <div class="btns">
                    <Button
                        variant="soft"
                        size={phone ? "md" : "sm"}
                        label="下載 .kml"
                        onclick={() => downloadText(`${safeFileBase}.kml`, toKml(doc), "application/vnd.google-earth.kml+xml;charset=utf-8")}
                    />
                </div>
            </div>
        </section>

        <section class="card">
            <div class="previewhead">
                <strong>預覽目前 YAML</strong>
                <Button
                    variant="plain"
                    size="sm"
                    label={showYamlPreview ? "收合" : "展開"}
                    onclick={() => (showYamlPreview = !showYamlPreview)}
                />
            </div>
            {#if showYamlPreview}
                <pre class="yamlpre">{yamlText}</pre>
            {/if}
        </section>
    {:else if readonly}
        <section class="card">
            <p class="notice">目前為唯讀權限，無法匯入覆蓋行程。</p>
        </section>
    {:else}
        <section class="card">
            <div class="importhead">
                <strong>貼上 YAML 或選擇檔案</strong>
                <div>
                    <input
                        type="file"
                        accept=".yaml,.yml,.txt"
                        class="hiddenfile"
                        bind:this={fileInput}
                        onchange={(e) => void handleFilePick(e)}
                    />
                    <Button variant="soft" size="sm" label="選擇 .yaml 檔案" onclick={() => fileInput?.click()} />
                </div>
            </div>
            <textarea
                class="yamlarea"
                rows="8"
                aria-label="YAML 內容"
                placeholder="在此貼上完整 YAML（支援 AI 回傳的 ```yaml 程式碼區塊）"
                bind:value={importText}
                oninput={() => {
                    parseErrors = [];
                    diffLines = null;
                    parsedDoc = null;
                    importMsg = "";
                }}
            ></textarea>
            <div class="btns">
                <Button variant="soft" size={phone ? "md" : "sm"} label="檢查並預覽差異" onclick={runPreview} />
                {#if parsedDoc && diffLines !== null}
                    <Button
                        variant="primary"
                        size={phone ? "md" : "sm"}
                        label={importing ? "匯入中…" : "套用匯入（可用復原回復）"}
                        disabled={importing}
                        onclick={() => void applyImport()}
                    />
                {/if}
            </div>

            {#if importMsg}
                <p class="okmsg">{importMsg}</p>
            {/if}

            {#if parseErrors.length > 0}
                <div class="errbox" role="alert">
                    <strong>YAML 格式錯誤：</strong>
                    {#each parseErrors as err, i (i)}
                        <p>
                            {#if err.line}第 {err.line} 行：{/if}{#if err.path}{err.path}: {/if}{err.message}
                        </p>
                    {/each}
                </div>
            {/if}

            {#if diffLines !== null}
                <div class="diffbox">
                    <strong>差異預覽（{diffLines.length} 項變更）</strong>
                    {#if diffLines.length === 0}
                        <p class="hint">與目前行程完全相同。</p>
                    {:else}
                        <div class="difflist">
                            {#each diffLines as d, i (i + ":" + d.path)}
                                <div class="diffrow">
                                    <Tag label={diffLabel[d.kind]} bg={diffBg[d.kind]} size="sm" />
                                    <span class="dlabel">{d.label}</span>
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>
            {/if}
        </section>
    {/if}
</div>

<style>
    .datasheet {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-radius: 12px;
        background: var(--chip);
    }
    .row {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .info strong {
        font-size: 14px;
        font-weight: var(--bold);
    }
    .info p {
        margin: 2px 0 0;
        font-size: 12px;
        color: var(--ink2);
    }
    .btns {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    .previewhead,
    .importhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
    }
    .hiddenfile {
        display: none;
    }
    .yamlpre {
        margin: 0;
        max-height: 260px;
        overflow: auto;
        padding: 8px;
        border-radius: 8px;
        background: var(--panel);
        font-size: 12px;
        line-height: 16px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        white-space: pre;
    }
    .yamlarea {
        width: 100%;
        box-sizing: border-box;
        border: 0;
        border-radius: 8px;
        background: var(--panel);
        color: var(--ink);
        padding: 8px;
        font-size: 12px;
        line-height: 16px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        resize: vertical;
    }
    .phone .yamlarea {
        font-size: 14px;
    }
    .yamlarea:focus {
        outline: 1.5px solid var(--sec);
    }
    .errbox {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 8px;
        border-radius: 8px;
        background: var(--warn-bg, rgba(229, 72, 77, 0.12));
        color: var(--warn);
        font-size: 12px;
    }
    .errbox p {
        margin: 0;
    }
    .diffbox {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding-top: 4px;
        border-top: 1px solid var(--sep);
        font-size: 12px;
    }
    .difflist {
        max-height: 220px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .diffrow {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
    }
    .dlabel {
        min-width: 0;
        word-break: break-word;
    }
    .notice,
    .hint {
        margin: 0;
        font-size: 12px;
        color: var(--ink2);
    }
    .okmsg {
        margin: 0;
        font-size: 12px;
        color: var(--sec);
    }
</style>
