<script lang="ts">
    import { Button, Icon, ListRow } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { formatGrantError, type GrantInfo } from "../../lib/store.svelte";

    // 開發者選項面板（從「更多」打開）：顯示開發者使用警告、已連接的 AI 應用程式清單（撤銷授權），以及唯讀的 MCP 端點。
    let {
        phone = false,
        shared,
        readonly,
        mcpUrl,
        onLoadGrants,
        onRevokeGrant,
        onOpenShare,
    }: {
        phone?: boolean;
        shared: boolean;
        readonly: boolean;
        mcpUrl?: string;
        onLoadGrants?: () => Promise<GrantInfo[]>;
        onRevokeGrant?: (id: string) => Promise<boolean>;
        onOpenShare?: () => void;
    } = $props();

    let copied = $state(false);
    let grants = $state<GrantInfo[]>([]);
    let loadingGrants = $state(false);
    let grantsErr = $state("");
    let grantsLoaded = $state(false);
    let confirmGrantId = $state("");
    let revokingId = $state("");
    let revokeErr = $state("");
    let grantsRequested = false;
    let grantsSeq = 0;

    async function refreshGrants() {
        if (!shared || !onLoadGrants) return;
        const seq = ++grantsSeq;
        loadingGrants = true;
        grantsErr = "";
        try {
            const list = await onLoadGrants();
            if (seq !== grantsSeq) return;
            grants = list;
            grantsLoaded = true;
        } catch (e) {
            if (seq !== grantsSeq) return;
            grantsErr = formatGrantError("list", e);
        } finally {
            if (seq === grantsSeq) loadingGrants = false;
        }
    }

    $effect(() => {
        if (shared && onLoadGrants) {
            if (!grantsRequested) {
                grantsRequested = true;
                void refreshGrants();
            }
        } else {
            grantsSeq++;
            grantsRequested = false;
            grantsLoaded = false;
            loadingGrants = false;
            grants = [];
            grantsErr = "";
            confirmGrantId = "";
            revokingId = "";
            revokeErr = "";
        }
    });

    async function handleRevokeGrant(id: string) {
        if (!onRevokeGrant || revokingId) return;
        revokingId = id;
        revokeErr = "";
        try {
            const ok = await onRevokeGrant(id);
            if (ok) {
                grants = grants.filter((g) => g.id !== id);
                confirmGrantId = "";
                revokeErr = "";
            } else {
                revokeErr = "撤銷授權失敗，請稍後再試。";
            }
        } catch (e) {
            revokeErr = formatGrantError("revoke", e);
        } finally {
            revokingId = "";
        }
    }

    function formatDate(ms: number): string {
        const d = new Date(ms);
        if (Number.isNaN(d.getTime())) return "";
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
    }

    async function copyMcp(text: string) {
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
        copied = true;
        window.setTimeout(() => {
            copied = false;
        }, 1800);
    }
</script>

<div class="devsheet" class:phone>
    <div class="warnbar" role="note">
        <span class="warnico" aria-hidden="true"><Icon d={ic.warn} size={16} /></span>
        <span>僅供開發者與進階使用者使用。透過 MCP 連接第三方 AI 應用程式並同意授權後，對方可依你設定的權限讀取或修改勾選的行程（每次修改前會自動建立快照）；不再使用時，請隨時在下方撤銷授權。</span>
    </div>

    {#if !shared}
        <section class="card localcard">
            <p class="desc">這份行程目前只儲存在這台裝置，開啟雲端共用後才能透過 MCP 連接 AI 應用程式。</p>
            {#if onOpenShare}
                <Button variant="primary" size={phone ? "lg" : "md"} label="前往開啟共用與同步" onclick={onOpenShare} />
            {/if}
        </section>
    {:else}
        <section class="card grantcard">
            <div class="granthead">
                <h3>已連接的 AI 應用程式</h3>
                {#if grantsLoaded && !grantsErr}
                    <span class="sub">{readonly ? "僅顯示透過唯讀連結建立的授權" : `已連接 ${grants.length} 個`}</span>
                {/if}
            </div>
            {#if loadingGrants && !grantsLoaded}
                <p class="empty">載入中…</p>
            {:else if grantsErr}
                <div class="granterr">
                    <p class="err" role="alert">{grantsErr}</p>
                    <Button variant="soft" size="sm" label="重試" onclick={() => void refreshGrants()} />
                </div>
            {:else if grants.length === 0}
                <div class="grantempty">目前沒有已連接的 AI 應用程式</div>
            {:else}
                <div class="grantlist">
                    {#each grants as g (g.id)}
                        <ListRow
                            title={g.client}
                            sub={`${g.host} ・ 建立：${formatDate(g.created)} ・ 最近使用：${g.used ? formatDate(g.used) : "尚未使用"}`}
                            tags={[
                                g.perm === "write"
                                    ? { label: "可修改", bg: "var(--tag-pitfall)" }
                                    : { label: "只能讀取", bg: "var(--tag-other)" },
                                g.role === "edit"
                                    ? { label: "可編輯連結", bg: "var(--tag-booked)" }
                                    : { label: "唯讀連結", bg: "var(--tag-other)" },
                            ]}
                        >
                            {#snippet actions()}
                                {#if confirmGrantId !== g.id}
                                    <Button
                                        variant="soft"
                                        tone="warn"
                                        size="sm"
                                        label="撤銷"
                                        disabled={revokingId === g.id}
                                        onclick={() => {
                                            revokeErr = "";
                                            confirmGrantId = g.id;
                                        }}
                                    />
                                {/if}
                            {/snippet}
                            {#if confirmGrantId === g.id}
                                <div class="grantask">
                                    <p class="grantasktext">撤銷後，{g.client}（{g.host}）在下一個請求就無法再存取這份行程。</p>
                                    {#if revokeErr}<p class="err" role="alert">{revokeErr}</p>{/if}
                                    <div class="grantaskbtns">
                                        <Button
                                            variant="plain"
                                            size="sm"
                                            label="取消"
                                            disabled={revokingId === g.id}
                                            onclick={() => {
                                                revokeErr = "";
                                                confirmGrantId = "";
                                            }}
                                        />
                                        <Button
                                            variant="soft"
                                            tone="warn"
                                            size="sm"
                                            label={revokingId === g.id ? "撤銷中…" : "撤銷授權"}
                                            disabled={revokingId === g.id}
                                            onclick={() => void handleRevokeGrant(g.id)}
                                        />
                                    </div>
                                </div>
                            {/if}
                        </ListRow>
                    {/each}
                </div>
            {/if}
        </section>

        {#if mcpUrl}
            <section class="card mcpcard">
                <div class="linkmeta">
                    <strong>MCP 端點</strong>
                    <span>提供給支援 MCP 的 AI 應用程式連接</span>
                </div>
                <div class="copyrow">
                    <input
                        class="urlinput"
                        type="text"
                        readonly
                        aria-label="MCP 端點"
                        value={mcpUrl}
                        onclick={(e) => e.currentTarget.select()}
                    />
                    <Button
                        variant="soft"
                        size={phone ? "md" : "sm"}
                        label={copied ? "已複製" : "複製"}
                        onclick={() => void copyMcp(mcpUrl)}
                    />
                </div>
            </section>
        {/if}
    {/if}
</div>

<style>
    .devsheet {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        color: var(--ink);
    }
    .warnbar {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-s);
        background: color-mix(in srgb, var(--tag-pitfall) 55%, var(--card));
        color: var(--warn);
        font-size: var(--text-xs);
        line-height: var(--line-xs);
    }
    .warnico {
        flex: none;
        display: flex;
        align-items: center;
        height: var(--line-xs);
    }
    .card {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-m);
        background: var(--card);
    }
    .localcard {
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-4);
        text-align: center;
    }
    .grantcard {
        gap: var(--space-3);
    }
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--bold);
    }
    .desc,
    .sub,
    .empty {
        margin: 0;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .err {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--warn);
    }
    .granthead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .grantlist {
        display: flex;
        flex-direction: column;
        gap: var(--space-row);
        --row-bg: var(--sub);
    }
    .granterr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .grantempty {
        padding: var(--space-3);
        border-radius: var(--radius-s);
        background: var(--sub);
        text-align: center;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink2);
    }
    .grantask {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .grantasktext {
        margin: 0;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--ink);
    }
    .grantaskbtns {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
    }
    .linkmeta {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .linkmeta strong {
        font-size: var(--text-xs);
    }
    .linkmeta span {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .copyrow {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .urlinput {
        flex: 1;
        min-width: 0;
        height: var(--control-s);
        padding: 0 var(--space-2);
        border: 0;
        border-radius: var(--radius-s);
        background: var(--sub);
        color: var(--ink);
        font-size: var(--text-xs);
        font-variant-numeric: tabular-nums;
    }
    .phone .urlinput {
        height: var(--control-icon);
        font-size: var(--text-xs);
    }
</style>
