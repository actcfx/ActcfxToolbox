<script lang="ts">
    import { editingBlocked, flushEditingOnUnload, isEditingInPlace } from "../../design/leaveEdit";
    import Desktop from "./Desktop.svelte";
    import Phone from "./Phone.svelte";
    import TripForm from "./TripForm.svelte";
    import TripHome from "./TripHome.svelte";
    import { Button } from "@toolbox/shared/ui";
    import { ModalDialog } from "@toolbox/shared/ui/desktop";
    import { BottomSheet } from "@toolbox/shared/ui/phone";
    import { appVersion } from "@toolbox/shared/appVersion";
    import { toggleTheme } from "@toolbox/shared/theme";
    import {
        activeEntry,
        canRedo,
        canUndo,
        createLocalTrip,
        deleteLocalTrip,
        effectiveSessionState,
        getStore,
        goHome,
        handleHashChange,
        initSession,
        isReadOnly,
        isStoreSynced,
        redo,
        sessionReady,
        switchTrip,
        syncTravelCacheFromActiveDoc,
        tripEntries,
        undo,
    } from "../../design/order.svelte";

    // 依網址決定畫面：沒有 hash 是首頁（旅程清單），#/k/<key> 是共用連結，#/t/<localId> 是這台裝置上的旅程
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
    // 首頁的「新旅程」表單
    let creating = $state(false);
    $effect(() => {
        if (stateKind !== "home") creating = false;
    });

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

    const createBlank = async (o: { title: string; start: string; end: string }) => void (await createLocalTrip({ ...o, template: "blank" }));
    const createSample = async () => void (await createLocalTrip({ title: "", start: "", end: "", template: "sample" }));

    // 重新整理或關閉分頁：先儲存正在編輯的內容；內容有錯時由瀏覽器詢問
    $effect(() => {
        const ask = (e: BeforeUnloadEvent) => {
            if (editingBlocked()) e.preventDefault();
            else flushEditingOnUnload();
        };
        const save = () => flushEditingOnUnload();
        window.addEventListener("beforeunload", ask);
        window.addEventListener("pagehide", save);
        return () => {
            window.removeEventListener("beforeunload", ask);
            window.removeEventListener("pagehide", save);
        };
    });

    // 全域復原／重做快捷鍵（Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl+Y）；唯讀、輸入欄位或開啟對話框時保留原本行為
    $effect(() => {
        const onKey = (e: KeyboardEvent) => {
            // 正在編輯行程時不復原，輸入框自己的復原照常可以用
            if (!(e.metaKey || e.ctrlKey) || e.altKey || isReadOnly() || isEditingInPlace()) return;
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
    {#if stateKind === "home"}
        <div class="homepage">
            <TripHome
                {phone}
                entries={tripEntries()}
                channel={appVersion.channel}
                versionTag={appVersion.tag}
                onOpen={switchTrip}
                onNew={() => (creating = true)}
                onSample={createSample}
                onDelete={deleteLocalTrip}
            />
        </div>
        {#if creating && phone}
            <BottomSheet label="建立新旅程" onclose={() => (creating = false)}>
                <div class="sheetwrap" data-modal="true">
                    <h2>建立新旅程</h2>
                    <TripForm phone onCreate={createBlank} onSample={createSample} />
                </div>
            </BottomSheet>
        {:else if creating}
            <ModalDialog title="建立新旅程" width="440px" onclose={() => (creating = false)}>
                <TripForm onCreate={createBlank} onSample={createSample} />
            </ModalDialog>
        {/if}
    {:else if stateKind === "ready" && entry}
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
                <h1>無法開啟這份旅程連結</h1>
                <p>連結可能缺少金鑰、已被更改，或伺服器上沒有這份共用旅程。</p>
                <div class="stateactions">
                    <Button variant="primary" size={phone ? "lg" : "md"} label="回到旅程清單" onclick={() => goHome(false)} />
                </div>
            </div>
        </div>
    {:else if stateKind === "waiting-sync"}
        {@const emptySynced = isStoreSynced()}
        <div class="statepage" class:phone>
            <div class="statecard">
                <h1>{emptySynced ? "這份共用旅程目前沒有內容" : "正在同步雲端旅程…"}</h1>
                <p>
                    {emptySynced
                        ? "已連線到雲端房間，但建立者尚未上傳旅程資料。"
                        : "正在從雲端房間載入最新旅程資料，請稍候。"}
                </p>
                {#if emptySynced || waitTimedOut}
                    <div class="stateactions">
                        <Button variant="soft" size={phone ? "lg" : "md"} label="回到旅程清單" onclick={() => goHome(false)} />
                    </div>
                {/if}
            </div>
        </div>
    {/if}
{/if}

<style>
    .homepage {
        height: 100dvh;
    }
    .sheetwrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        color: var(--ink);
    }
    .sheetwrap h2 {
        margin: 0;
        font-size: var(--text-l);
        line-height: var(--line-l);
        font-weight: var(--bold);
    }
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
