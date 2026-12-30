<script lang="ts">
    import { untrack } from "svelte";
    import { Avatar, Button, ChoiceChip, Tag, TextField } from "@toolbox/shared/ui";
    import type { Peer, SyncStatus } from "../../lib/store.svelte";

    // 共用與同步面板：顯示連線狀態、線上同行者、開啟雲端共用、複製可編輯／唯讀／行事曆連結，以及設定顯示名稱。
    let {
        phone = false,
        status,
        shared,
        readonly,
        peers,
        members,
        me,
        who,
        links,
        onStartShare,
        onLoadViewKey,
        onSelectMember,
        onSetNickname,
        onOpenHistory,
    }: {
        phone?: boolean;
        status: SyncStatus;
        shared: boolean;
        readonly: boolean;
        peers: Peer[];
        members: { id: string; name: string; color: string }[];
        me?: string;
        who: string;
        links: { edit?: string; view?: string; calendar?: string };
        onStartShare: () => Promise<void>;
        onLoadViewKey: () => Promise<void>;
        onSelectMember: (id: string | undefined) => void;
        onSetNickname: (name: string) => void;
        onOpenHistory?: () => void;
    } = $props();

    let busy = $state(false);
    let err = $state("");
    let copied = $state<"" | "edit" | "view" | "calendar">("");
    // 暱稱的草稿：初始值和 me 改變時都由下面的 $effect 設定
    let nickDraft = $state("");

    $effect(() => {
        if (me?.startsWith("name:")) nickDraft = me.slice(5);
        else if (me) nickDraft = "";
    });

    const STATUS_INFO: Record<SyncStatus, { title: string; desc: string }> = {
        local: {
            title: "僅儲存在這台裝置",
            desc: "目前的修改都保存在這台裝置的離線儲存空間；開啟共用後才會同步至雲端。瀏覽器可能會清除這些資料，開啟共用後可以從連結找回。",
        },
        connecting: {
            title: "連線同步中",
            desc: "正在連接雲端房間並同步最新變更。",
        },
        connected: {
            title: "已同步",
            desc: "這份行程已連線，任何修改都會即時同步給開啟連結的同行者。",
        },
        offline: {
            title: "目前離線",
            desc: "變更會先保存在這台裝置，連線恢復後會自動補傳同步。",
        },
        denied: {
            title: "連結權限無效",
            desc: "這份連結的金鑰不正確或已失效，無法進行雲端同步。",
        },
    };

    const statusMeta = $derived(STATUS_INFO[status]);

    async function handleStartShare() {
        if (busy || readonly) return;
        busy = true;
        err = "";
        try {
            await onStartShare();
        } catch (e) {
            err = e instanceof Error ? e.message : "無法開啟雲端共用，請稍後再試";
        } finally {
            busy = false;
        }
    }

    // 打開面板時取得唯讀 key。已經有唯讀連結時先顯示它，取得失敗也不提示
    let viewErr = $state("");
    const canLoadView = $derived(shared && !readonly);
    const loadingView = $derived(canLoadView && !links.view && !viewErr);

    async function loadView() {
        viewErr = "";
        try {
            await onLoadViewKey();
        } catch (e) {
            viewErr = e instanceof Error ? e.message : "無法取得唯讀連結，請稍後再試";
        }
    }

    $effect(() => {
        if (canLoadView) void untrack(loadView);
    });

    async function copyLink(kind: "edit" | "view" | "calendar", text: string) {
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

    function applyNickname() {
        onSetNickname(nickDraft);
        // 已經選了成員，名稱顯示在上面的標籤
        if (me && !me.startsWith("name:")) nickDraft = "";
    }
</script>

<div class="sheet" class:phone>
    <section class="card statuscard">
        <div class="statusrow">
            <span class="dot {status}" aria-hidden="true"></span>
            <div class="statushead">
                <div class="titlewrap">
                    <strong>{statusMeta.title}</strong>
                    {#if readonly}<Tag label="唯讀權限" bg="var(--tag-other)" size="sm" />{/if}
                </div>
                <p class="desc">{statusMeta.desc}</p>
            </div>
        </div>
        {#if shared}
            <div class="peers">
                <span class="sub">線上同行者</span>
                {#if peers.length}
                    <div class="peerlist">
                        {#each peers as p (p.clientId)}
                            <span class="peerchip">
                                <Avatar name={p.name || "訪客"} color={p.color} />
                                <span>{p.name}</span>
                            </span>
                        {/each}
                    </div>
                {:else}
                    <span class="empty">目前只有你在線上</span>
                {/if}
            </div>
        {/if}
    </section>

    {#if !shared}
        <section class="card actioncard">
            <h3>雲端同步與共用連結</h3>
            <p class="desc">建立雲端房間後，會產生「可編輯連結」、「唯讀連結」與「行事曆訂閱網址」，可傳給同行夥伴一起規劃。</p>
            {#if err}<p class="err" role="alert">{err}</p>{/if}
            <div class="cta">
                <Button
                    variant="primary"
                    size={phone ? "lg" : "md"}
                    label={busy ? "建立中…" : "開啟雲端同步與共用"}
                    disabled={busy || readonly}
                    onclick={handleStartShare}
                />
            </div>
        </section>
    {:else}
        <section class="card linkscard">
            <h3>共用連結</h3>
            {#if !readonly && links.edit}
                <div class="linkrow">
                    <div class="linkmeta">
                        <strong>可編輯連結</strong>
                        <span>拿到連結的人都能直接修改這份行程</span>
                    </div>
                    <div class="copyrow">
                        <input
                            class="urlinput"
                            type="text"
                            readonly
                            aria-label="可編輯連結"
                            value={links.edit}
                            onclick={(e) => e.currentTarget.select()}
                        />
                        <Button
                            variant="soft"
                            size={phone ? "md" : "sm"}
                            label={copied === "edit" ? "已複製" : "複製"}
                            onclick={() => copyLink("edit", links.edit!)}
                        />
                    </div>
                </div>
            {/if}

            {#if links.view || canLoadView}
                <div class="linkrow">
                    <div class="linkmeta">
                        <strong>唯讀連結</strong>
                        <span>只能查看內容，無法修改或拖動行程</span>
                    </div>
                    <div class="copyrow">
                        {#if links.view || !viewErr}
                            <input
                                class="urlinput"
                                type="text"
                                readonly
                                aria-label="唯讀連結"
                                placeholder="載入中…"
                                value={links.view ?? ""}
                                onclick={(e) => e.currentTarget.select()}
                            />
                            <Button
                                variant="soft"
                                size={phone ? "md" : "sm"}
                                label={copied === "view" ? "已複製" : "複製"}
                                disabled={!links.view}
                                onclick={() => copyLink("view", links.view!)}
                            />
                        {:else}
                            <p class="err" role="alert">{viewErr}</p>
                            <Button variant="soft" size={phone ? "md" : "sm"} label="重試" onclick={loadView} />
                        {/if}
                    </div>
                </div>
            {/if}

            {#if links.calendar || loadingView}
                <div class="linkrow">
                    <div class="linkmeta">
                        <strong>行事曆訂閱（.ics）</strong>
                        <span>可用 Apple 或 Google 日曆訂閱</span>
                    </div>
                    <div class="copyrow">
                        <input
                            class="urlinput"
                            type="text"
                            readonly
                            aria-label="行事曆訂閱網址"
                            placeholder="載入中…"
                            value={links.calendar ?? ""}
                            onclick={(e) => e.currentTarget.select()}
                        />
                        <Button
                            variant="soft"
                            size={phone ? "md" : "sm"}
                            label={copied === "calendar" ? "已複製" : "複製"}
                            disabled={!links.calendar}
                            onclick={() => copyLink("calendar", links.calendar!)}
                        />
                    </div>
                </div>
            {/if}
        </section>
    {/if}

    <section class="card idcard">
        <div class="idhead">
            <h3>我是誰</h3>
            <span class="who">目前顯示：{who}</span>
        </div>
        {#if members.length}
            <div class="chips" role="group" aria-label="選擇行程成員">
                {#each members as m (m.id)}
                    <ChoiceChip
                        label={m.name}
                        size="sm"
                        on={me === m.id}
                        onclick={() => onSelectMember(me === m.id ? undefined : m.id)}
                    />
                {/each}
            </div>
        {/if}
        <div class="nickrow">
            <div class="nickfield">
                <TextField
                    {phone}
                    bind:value={nickDraft}
                    label="自訂顯示名稱"
                    placeholder="輸入你的名稱"
                    onkeydown={(e) => e.key === "Enter" && applyNickname()}
                />
            </div>
            <Button variant="soft" size={phone ? "lg" : "md"} label="套用" onclick={applyNickname} />
        </div>
    </section>

    {#if shared && !readonly && onOpenHistory}
        <div class="footer">
            <Button variant="soft" size={phone ? "lg" : "md"} label="查看快照歷史與還原" onclick={onOpenHistory} />
        </div>
    {/if}
</div>

<style>
    .sheet {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        color: var(--ink);
    }
    .card {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3);
        border-radius: var(--radius-m);
        background: var(--card);
    }
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--bold);
    }
    .statusrow {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
    }
    .dot {
        width: 8px;
        height: 8px;
        margin-top: var(--space-1);
        border-radius: 50%;
        corner-shape: round;
        flex: none;
        background: var(--ok);
    }
    .dot.local {
        background: var(--sep);
    }
    .dot.connecting {
        background: var(--accent);
    }
    .dot.offline {
        background: var(--ink2);
    }
    .dot.denied {
        background: var(--warn);
    }
    .statushead {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
    }
    .titlewrap {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        flex-wrap: wrap;
    }
    .desc {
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
    .copyrow .err {
        flex: 1;
    }
    .peers {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding-top: var(--space-2);
        border-top: 1px solid var(--sep);
    }
    .sub,
    .empty,
    .who {
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .peerlist {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
    }
    .peerchip {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        padding: var(--space-1) var(--space-2) var(--space-1) var(--space-1);
        border-radius: var(--radius-full);
        corner-shape: round;
        background: var(--sub);
        font-size: var(--text-xs);
    }
    .cta {
        display: flex;
    }
    .linkrow {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding-top: var(--space-2);
        border-top: 1px solid var(--sep);
    }
    .linkrow:first-of-type {
        padding-top: 0;
        border-top: 0;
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
    /* 靠右；放不下而換行時也一樣 */
    .linkmeta span {
        margin-left: auto;
        text-align: right;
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
    .urlinput::placeholder {
        color: var(--ink2);
        opacity: 1;
    }
    .phone .urlinput {
        height: 40px;
        font-size: var(--text-xs);
    }
    .idhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
    }
    .nickrow {
        display: flex;
        align-items: center;
        gap: var(--space-2);
    }
    .nickfield {
        flex: 1;
        min-width: 0;
    }
    .footer {
        display: flex;
        justify-content: flex-end;
    }
</style>
