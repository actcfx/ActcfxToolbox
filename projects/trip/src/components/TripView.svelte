<script lang="ts">
    import { onDestroy } from "svelte";
    import { TripStore } from "../lib/store.svelte";
    import { TripUI, type Panel } from "../lib/ui.svelte";
    import { provideTrip } from "../lib/context";
    import { pendingInit, type TripEntry } from "../lib/trips";
    import { layout } from "../lib/layout.svelte";
    import { clock } from "../lib/now.svelte";
    import { prefs } from "../lib/prefs.svelte";
    import { tripTimeline, nowState } from "../lib/timeline";
    import { computeAlerts, dueAlerts, type TripAlert } from "../lib/alerts";
    import { ensureDays, addMember } from "../lib/ops";
    import ThemeToggle from "./ThemeToggle.svelte";
    import DayBoard from "./DayBoard.svelte";
    import PlacePool from "./PlacePool.svelte";
    import StayPanel from "./StayPanel.svelte";
    import ExpensePanel from "./ExpensePanel.svelte";
    import MorePanel from "./MorePanel.svelte";
    import MapPanel from "./MapPanel.svelte";
    import ItemEditor from "./ItemEditor.svelte";
    import PlaceEditor from "./PlaceEditor.svelte";
    import PlacePicker from "./PlacePicker.svelte";
    import EarlySheet from "./EarlySheet.svelte";
    import AlertModal from "./AlertModal.svelte";
    import Sheet from "./Sheet.svelte";

    let { entry }: { entry: TripEntry } = $props();

    const store = new TripStore(entry);
    const ui = new TripUI();
    provideTrip(store, ui);

    store.open().then(() => {
        const init = pendingInit.get(entry.localId);
        if (init && !store.data) {
            init(store.doc);
            pendingInit.delete(entry.localId);
            store.refresh();
        }
        if (store.data && !store.readonly) store.run(ensureDays);
        if (store.data) clock.useTimezone(store.data.trip.timezone);
        // 第一個成員預設是建立行程的人
        if (!store.me && store.data?.members.length && !store.shared) store.setMe(store.data.members[0].id);
    });
    onDestroy(() => store.destroy());

    const data = $derived(store.data);
    const timeline = $derived(data ? tripTimeline(data) : []);
    const now = $derived(data ? nowState(data, timeline, clock.now) : undefined);
    const alerts = $derived(data ? computeAlerts(data, timeline, prefs.alerts) : []);
    let dismissedTick = $state(0);
    const due = $derived.by(() => {
        dismissedTick;
        return dueAlerts(alerts, clock.now, prefs.dismissed);
    });

    // 旅途中：自動切到今天（使用者手動切換後 3 分鐘內不跳回去）
    $effect(() => {
        if (!data || !now) return;
        const dates = data.days.map((d) => d.date);
        if (!ui.day || !dates.includes(ui.day)) {
            ui.day = now.inTrip && dates.includes(now.today) ? now.today : dates[0];
            return;
        }
        if (now.inTrip && ui.day !== now.today && dates.includes(now.today) && Date.now() - ui.manualAt > 3 * 60_000) {
            ui.day = now.today;
        }
    });

    // App 在背景時用系統通知（需要使用者先允許；iOS 要先加入主畫面）
    const notified = new Set<string>();
    $effect(() => {
        for (const a of due) {
            if (notified.has(a.id)) continue;
            notified.add(a.id);
            if (document.visibilityState === "hidden" && "Notification" in window && Notification.permission === "granted") {
                try {
                    new Notification(a.title, { body: a.body, tag: a.id });
                } catch {
                    // iOS 只能從 service worker 顯示通知；這時改靠行事曆的提醒
                }
            }
        }
    });

    function dismiss(a: TripAlert) {
        prefs.dismiss(a.id);
        dismissedTick++;
    }

    // 手機分頁
    const tabs: { id: Panel; label: string; icon: string }[] = [
        { id: "days", label: "行程", icon: "🗓" },
        { id: "pool", label: "景點", icon: "📍" },
        { id: "map", label: "地圖", icon: "🗺" },
        { id: "money", label: "分帳", icon: "💰" },
        { id: "more", label: "更多", icon: "☰" },
    ];
    const sideTabs = $derived(
        [
            { id: "pool", label: "景點池" },
            { id: "stays", label: "住宿" },
            { id: "money", label: "分帳" },
            { id: "more", label: "更多" },
        ] as const,
    );

    const statusText = $derived(
        {
            local: "只在這台裝置",
            connecting: "連線中…",
            connected: store.readonly ? "已同步・唯讀" : "已同步",
            offline: "離線（恢復連線後會同步）",
            denied: "連結無效",
        }[store.status],
    );

    let newName = $state("");
    const needMe = $derived(!!data && store.shared && !store.readonly && !store.me);

    // 桌面版的欄寬可以拖曳調整
    function resize(which: "sidebar" | "map", ev: PointerEvent) {
        const startX = ev.clientX;
        const s0 = prefs.sidebar;
        const m0 = prefs.map;
        const el = ev.currentTarget as HTMLElement;
        el.setPointerCapture(ev.pointerId);
        const move = (e: PointerEvent) => {
            const dx = e.clientX - startX;
            if (which === "sidebar") prefs.sidebar = Math.min(520, Math.max(240, s0 + dx));
            else prefs.map = Math.min(900, Math.max(280, m0 - dx));
        };
        const up = () => {
            el.removeEventListener("pointermove", move);
            prefs.setWidths(prefs.sidebar, prefs.map);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up, { once: true });
    }

    function onKey(e: KeyboardEvent) {
        const t = e.target as HTMLElement;
        if (t.closest("input, textarea, select, [contenteditable]")) return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
            e.preventDefault();
            if (e.shiftKey) store.redo();
            else store.undo();
        }
    }
</script>

<svelte:window onkeydown={onKey} />

{#if !store.loaded}
    <div class="loading muted">載入中…</div>
{:else if !data}
    <div class="loading stack">
        {#if store.status === "denied"}
            <p class="note bad">連結無效，或是行程已經被刪除。</p>
        {:else if store.shared}
            <p class="muted">正在從伺服器下載行程…（{statusText}）</p>
        {:else}
            <p class="muted">這份行程是空的。</p>
        {/if}
        <a href="#/">回到行程清單</a>
    </div>
{:else}
    <div class="app mode-{layout.mode}" style:--side-w="{prefs.sidebar}px" style:--map-w="{prefs.map}px">
        <header class="bar">
            <a class="back ghost btn icon" href="#/" aria-label="回到行程清單" title="回到行程清單">‹</a>
            <div class="title grow">
                <h1>{data.trip.title}</h1>
                <div class="status small">
                    <span class="dot s-{store.status}"></span>{statusText}
                    {#if clock.simulated}<span class="chip warn">模擬時間</span>{/if}
                    {#each store.peers as p (p.clientId)}
                        <span class="peer" style:background={p.color} title={`${p.name} 正在看`}>{p.name.slice(0, 1)}</span>
                    {/each}
                </div>
            </div>
            {#if !store.readonly}
                <button class="ghost icon" onclick={() => store.undo()} disabled={!store.canUndo} title="復原（Ctrl+Z）" aria-label="復原">↶</button>
                <button class="ghost icon" onclick={() => store.redo()} disabled={!store.canRedo} title="重做（Ctrl+Shift+Z）" aria-label="重做">↷</button>
            {/if}
            <ThemeToggle />
        </header>

        {#if store.readonly}
            <div class="readonly small">這是唯讀連結：可以查看，不能修改。</div>
        {/if}

        {#if layout.phone}
            <main class="phone-main">
                {#if ui.tab === "days"}
                    <DayBoard {timeline} {now} />
                {:else if ui.tab === "pool"}
                    <div class="panel-wrap scroll">
                        <div class="seg sub-seg">
                            <button aria-pressed={ui.side !== "stays"} onclick={() => (ui.side = "pool")}>景點池</button>
                            <button aria-pressed={ui.side === "stays"} onclick={() => (ui.side = "stays")}>住宿</button>
                        </div>
                        {#if ui.side === "stays"}<StayPanel />{:else}<PlacePool />{/if}
                    </div>
                {:else if ui.tab === "map"}
                    <MapPanel {timeline} />
                {:else if ui.tab === "money"}
                    <div class="panel-wrap scroll"><ExpensePanel /></div>
                {:else}
                    <div class="panel-wrap scroll"><MorePanel /></div>
                {/if}
            </main>
            <nav class="tabbar" aria-label="分頁">
                {#each tabs as t}
                    <button class="tab" aria-current={ui.tab === t.id ? "page" : undefined} onclick={() => (ui.tab = t.id)}>
                        <span class="ti" aria-hidden="true">{t.icon}</span>
                        <span>{t.label}</span>
                    </button>
                {/each}
            </nav>
        {:else}
            <main class="cols">
                <aside class="side">
                    <div class="seg side-seg">
                        {#each sideTabs as t}
                            <button aria-pressed={ui.side === t.id} onclick={() => (ui.side = t.id)}>{t.label}</button>
                        {/each}
                    </div>
                    <div class="side-body scroll">
                        {#if ui.side === "pool"}<PlacePool />
                        {:else if ui.side === "stays"}<StayPanel />
                        {:else if ui.side === "money"}<ExpensePanel />
                        {:else}<MorePanel />{/if}
                    </div>
                </aside>
                <div class="gutter" role="separator" aria-label="調整側欄寬度" onpointerdown={(e) => resize("sidebar", e)}></div>
                <section class="board">
                    <DayBoard {timeline} {now} />
                </section>
                {#if layout.mode === "desk"}
                    <div class="gutter" role="separator" aria-label="調整地圖寬度" onpointerdown={(e) => resize("map", e)}></div>
                    <section class="map"><MapPanel {timeline} /></section>
                {/if}
            </main>
        {/if}
    </div>

    {#if ui.editItem}<ItemEditor date={ui.editItem.date} id={ui.editItem.id} {timeline} onclose={() => (ui.editItem = undefined)} />{/if}
    {#if ui.editPlace || ui.newPlace}<PlaceEditor id={ui.editPlace} draft={ui.newPlace} onclose={() => { ui.editPlace = undefined; ui.newPlace = undefined; }} />{/if}
    {#if ui.addTo}<PlacePicker date={ui.addTo.date} index={ui.addTo.index} onclose={() => (ui.addTo = undefined)} />{/if}
    {#if ui.early}<EarlySheet date={ui.early.date} id={ui.early.id} {timeline} now={clock.now} onclose={() => (ui.early = undefined)} />{/if}
    {#if due.length && !ui.editItem && !ui.early}
        <AlertModal alert={due[0]} more={due.length - 1} ondismiss={dismiss} onearly={(a) => { dismiss(a); ui.early = { date: a.date, id: a.itemId }; }} />
    {/if}

    {#if needMe}
        <Sheet title="你是哪一位？" onclose={() => store.setMe(data.members[0]?.id)}>
            <p class="muted small">變更紀錄和分帳會用這個名字。只存在這台裝置，之後可以在「更多 → 設定」修改。</p>
            <div class="stack">
                {#each data.members as m (m.id)}
                    <button onclick={() => store.setMe(m.id)}>{m.name}</button>
                {/each}
                <form class="row" onsubmit={(e) => { e.preventDefault(); if (!newName.trim()) return; const id = store.run(addMember, newName.trim()); store.setMe(id); }}>
                    <input class="grow" placeholder="都不是：輸入你的名字" bind:value={newName} />
                    <button type="submit">加入</button>
                </form>
            </div>
        </Sheet>
    {/if}
{/if}

<style>
    .loading {
        min-height: 100svh;
        display: grid;
        place-content: center;
        justify-items: center;
        padding: 24px;
    }
    .app {
        height: 100dvh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .bar {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: calc(6px + var(--safe-top)) calc(10px + var(--safe-right)) 6px calc(6px + var(--safe-left));
        background: var(--bar);
        -webkit-backdrop-filter: saturate(180%) blur(16px);
        backdrop-filter: saturate(180%) blur(16px);
        border-bottom: 1px solid var(--sep2);
        z-index: 5;
        flex: none;
    }
    .back {
        font-size: 1.6rem;
        line-height: 1;
    }
    .title h1 {
        font-size: 1.05rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .status {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--ink2);
        flex-wrap: nowrap;
        overflow: hidden;
        white-space: nowrap;
    }
    .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--ink3);
        flex: none;
    }
    .dot.s-connected {
        background: var(--ok);
    }
    .dot.s-connecting {
        background: var(--warn);
    }
    .dot.s-offline,
    .dot.s-denied {
        background: var(--bad);
    }
    .peer {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        color: #fff;
        font-size: 0.72rem;
        display: inline-grid;
        place-items: center;
        flex: none;
    }
    .readonly {
        background: var(--warn-soft);
        color: var(--warn);
        padding: 4px 12px;
        text-align: center;
        flex: none;
    }

    /* ── 桌面和平板：多欄 ── */
    .cols {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: var(--side-w) 6px minmax(0, 1fr);
    }
    .mode-desk .cols {
        grid-template-columns: var(--side-w) 6px minmax(0, 1fr) 6px var(--map-w);
    }
    .side,
    .board,
    .map {
        min-height: 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
    }
    .side {
        background: var(--panel);
        padding: 10px 0 0;
    }
    .side-seg {
        margin: 0 10px 8px;
    }
    .side-body {
        flex: 1;
        padding: 0 12px calc(16px + var(--safe-bottom)) calc(12px + var(--safe-left));
    }
    .gutter {
        cursor: col-resize;
        background: var(--sep2);
        touch-action: none;
    }
    .gutter:hover {
        background: var(--accent);
    }

    /* ── 手機：單欄 + 下方分頁 ── */
    .phone-main {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }
    .panel-wrap {
        flex: 1;
        padding: 10px calc(12px + var(--safe-right)) 16px calc(12px + var(--safe-left));
    }
    .sub-seg {
        margin-bottom: 10px;
    }
    .tabbar {
        flex: none;
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        background: var(--bar);
        -webkit-backdrop-filter: saturate(180%) blur(16px);
        backdrop-filter: saturate(180%) blur(16px);
        border-top: 1px solid var(--sep2);
        padding: 4px calc(4px + var(--safe-right)) calc(4px + var(--safe-bottom)) calc(4px + var(--safe-left));
    }
    .tab {
        border: none;
        background: transparent;
        display: grid;
        gap: 0;
        font-size: 0.72rem;
        color: var(--ink3);
        padding: 4px 0;
        min-height: 48px;
    }
    .tab .ti {
        font-size: 1.25rem;
        line-height: 1.2;
        filter: grayscale(1);
        opacity: 0.7;
    }
    .tab[aria-current="page"] {
        color: var(--accent);
        font-weight: 700;
    }
    .tab[aria-current="page"] .ti {
        filter: none;
        opacity: 1;
    }
    .mode-phone-land .phone-main {
        flex-direction: row;
    }
</style>
