<script lang="ts">
    import Desktop from "./Desktop.svelte";
    import Phone from "./Phone.svelte";
    import { Button } from "@toolbox/shared/ui";
    import { toggleTheme } from "@toolbox/shared/theme";
    import {
        activeEntry,
        canRedo,
        canUndo,
        effectiveSessionState,
        getStore,
        handleHashChange,
        initSession,
        isReadOnly,
        isStoreSynced,
        openFirstLocalOrSample,
        redo,
        sessionReady,
        syncTravelCacheFromActiveDoc,
        undo,
    } from "../../design/order.svelte";

    // 啟動本機 IndexedDB 與 Yjs 文件（含 #/k/<key> 共用連結與 #/t/<localId> 本機切換）
    if (typeof window !== "undefined") void initSession();

    // 監聽網址 hash 變化，支援在同一個分頁切換或開啟共用連結
    $effect(() => {
        const onHash = () => void handleHashChange();
        window.addEventListener("hashchange", onHash);
        return () => window.removeEventListener("hashchange", onHash);
    });

    // 寬度 760px 以下用手機版；網址加 ?layout=phone 或 ?layout=desktop 可以強制指定（方便測試）
    const forced = new URLSearchParams(location.search).get("layout");
    const mq = matchMedia("(max-width: 760px)");
    let narrow = $state(mq.matches);
    $effect(() => {
        const on = () => (narrow = mq.matches);
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    });
    const phone = $derived(forced ? forced === "phone" : narrow);

    const stateKind = $derived(effectiveSessionState());
    const entry = $derived(activeEntry());
    let waitTimedOut = $state(false);

    $effect(() => {
        const store = getStore();
        if (store?.data) syncTravelCacheFromActiveDoc();
    });

    $effect(() => {
        if (stateKind === "waiting-sync" || stateKind === "loading") {
            waitTimedOut = false;
            const id = window.setTimeout(() => (waitTimedOut = true), 3000);
            return () => clearTimeout(id);
        }
        waitTimedOut = false;
    });

    // 全域復原／重做快捷鍵（Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl+Y）；唯讀、輸入欄位或開啟對話框時保留原本行為
    $effect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!(e.metaKey || e.ctrlKey) || e.altKey || isReadOnly()) return;
            if (document.querySelector('[role="dialog"][data-modal]')) return;
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
            const k = e.key.toLowerCase();
            if (k === "z" && !e.shiftKey) {
                if (canUndo()) {
                    e.preventDefault();
                    undo();
                }
            } else if ((k === "z" && e.shiftKey) || (k === "y" && !e.shiftKey && !e.metaKey)) {
                if (canRedo()) {
                    e.preventDefault();
                    redo();
                }
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });
</script>

{#if sessionReady()}
    {#if stateKind === "ready" && entry}
        {#key entry.localId}
            {#if phone}
                <Phone onTheme={toggleTheme} />
            {:else}
                <Desktop onTheme={toggleTheme} />
            {/if}
        {/key}
    {:else if stateKind === "invalid-link" || stateKind === "denied"}
        <div class="statepage" class:phone>
            <div class="statecard">
                <h1>無法開啟這份行程連結</h1>
                <p>連結可能缺少金鑰、已被更改，或伺服器上沒有這份共用行程。</p>
                <div class="stateactions">
                    <Button variant="primary" size={phone ? "lg" : "md"} label="回到我的行程" onclick={() => void openFirstLocalOrSample()} />
                </div>
            </div>
        </div>
    {:else if stateKind === "waiting-sync"}
        {@const emptySynced = isStoreSynced()}
        <div class="statepage" class:phone>
            <div class="statecard">
                <h1>{emptySynced ? "這份共用行程目前沒有內容" : "正在同步雲端行程…"}</h1>
                <p>
                    {emptySynced
                        ? "已連線到雲端房間，但建立者尚未上傳行程資料。"
                        : "正在從雲端房間載入最新行程資料，請稍候。"}
                </p>
                {#if emptySynced || waitTimedOut}
                    <div class="stateactions">
                        <Button variant="soft" size={phone ? "lg" : "md"} label="回到我的行程" onclick={() => void openFirstLocalOrSample()} />
                    </div>
                {/if}
            </div>
        </div>
    {/if}
{/if}

<style>
    .statepage {
        min-height: 100dvh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-6);
        box-sizing: border-box;
        background: var(--bg);
        color: var(--ink);
    }
    .statecard {
        width: 100%;
        max-width: 420px;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-6);
        border-radius: var(--radius-l);
        background: var(--panel);
        box-shadow: var(--card-shadow);
    }
    .statecard h1 {
        margin: 0;
        font-size: var(--text-l);
        font-weight: var(--bold);
    }
    .statecard p {
        margin: 0;
        font-size: var(--text-s);
        line-height: var(--line-s);
        color: var(--ink2);
    }
    .stateactions {
        display: flex;
        margin-top: var(--space-1);
    }
</style>
