<script lang="ts">
    import ImportExport from "./ImportExport.svelte";
    import HistoryPanel from "./HistoryPanel.svelte";
    import { useTrip } from "../lib/context";
    import { addMember, removeMember, updateMember, updateTrip } from "../lib/ops";
    import { prefs } from "../lib/prefs.svelte";
    import { allTimezones } from "../lib/options";

    const store = useTrip();
    const data = $derived(store.data!);
    const ro = store.readonly;
    let section = $state<"settings" | "share" | "files" | "history">("settings");
    const links = $derived(store.links());
    let sharing = $state(false);
    let shareErr = $state("");
    let copied = $state("");
    let newMember = $state("");
    const timezones = allTimezones();

    async function share() {
        sharing = true;
        shareErr = "";
        try {
            await store.share();
        } catch (e) {
            shareErr = `${(e as Error).message}。開發時要用 npm run dev 一起啟動 API。`;
        } finally {
            sharing = false;
        }
    }

    async function copy(text: string, what: string) {
        // Safari：要在點擊事件裡直接呼叫 clipboard
        try {
            await navigator.clipboard.writeText(text);
            copied = what;
        } catch {
            prompt("複製這個連結：", text);
        }
        setTimeout(() => (copied = ""), 2000);
    }

    function setTrip(k: string, v: string) {
        store.run(updateTrip, { [k]: v || null } as never, `修改行程設定（${k}）`);
    }

    let notifyState = $state(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    async function askNotify() {
        if (typeof Notification === "undefined") return;
        notifyState = await Notification.requestPermission();
    }
    const standalone = typeof matchMedia !== "undefined" && (matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
</script>

<div class="stack">
    <div class="seg">
        <button aria-pressed={section === "settings"} onclick={() => (section = "settings")}>設定</button>
        <button aria-pressed={section === "share"} onclick={() => (section = "share")}>共用</button>
        <button aria-pressed={section === "files"} onclick={() => (section = "files")}>匯入匯出</button>
        <button aria-pressed={section === "history"} onclick={() => (section = "history")}>紀錄</button>
    </div>

    {#if section === "settings"}
        <fieldset class="stack" disabled={ro}>
            <div class="section-title">行程</div>
            <label>名稱 <input value={data.trip.title} onchange={(e) => setTrip("title", (e.target as HTMLInputElement).value)} /></label>
            <div class="field-row">
                <label>出發 <input type="date" value={data.trip.start} onchange={(e) => setTrip("start", (e.target as HTMLInputElement).value)} /></label>
                <label>回程 <input type="date" value={data.trip.end} onchange={(e) => setTrip("end", (e.target as HTMLInputElement).value)} /></label>
            </div>
            <label
                >時區
                <input list="tz-more" value={data.trip.timezone} onchange={(e) => setTrip("timezone", (e.target as HTMLInputElement).value)} />
                <datalist id="tz-more">{#each timezones as tz}<option value={tz}></option>{/each}</datalist>
            </label>
            <div class="field-row">
                <label>當地幣別 <input value={data.trip.currency} maxlength="3" onchange={(e) => setTrip("currency", (e.target as HTMLInputElement).value.toUpperCase())} /></label>
                <label>每天出門時間 <input type="time" value={data.trip.dayStart} onchange={(e) => setTrip("dayStart", (e.target as HTMLInputElement).value)} /></label>
            </div>
            <label>行程筆記 <textarea rows="3" value={data.trip.notes ?? ""} onchange={(e) => setTrip("notes", (e.target as HTMLTextAreaElement).value)}></textarea></label>
        </fieldset>

        <div class="section-title">成員</div>
        <ul class="list members">
            {#each data.members as m (m.id)}
                <li class="row">
                    <input class="grow" value={m.name} disabled={ro} onchange={(e) => store.run(updateMember, m.id, { name: (e.target as HTMLInputElement).value })} aria-label="成員名稱" />
                    {#if !ro}
                        <button
                            class="ghost icon"
                            aria-label={`移除 ${m.name}`}
                            onclick={() => {
                                const used = data.expenses.some((e) => ("members" in e.split ? e.split.members.includes(m.id) : m.id in e.split.amounts) || m.id in (e.paidBy ?? {}));
                                if (used) return alert(`${m.name} 有分帳紀錄，不能移除。`);
                                if (confirm(`移除 ${m.name}？`)) store.run(removeMember, m.id);
                            }}>✕</button
                        >
                    {/if}
                </li>
            {/each}
        </ul>
        {#if !ro}
            <form class="row" onsubmit={(e) => { e.preventDefault(); if (newMember.trim()) { store.run(addMember, newMember.trim()); newMember = ""; } }}>
                <input class="grow" placeholder="新成員名稱" bind:value={newMember} />
                <button type="submit">加入</button>
            </form>
        {/if}
        <label
            >這台裝置的使用者（變更紀錄和分帳預設用這個名字）
            <select value={store.me ?? ""} onchange={(e) => store.setMe((e.target as HTMLSelectElement).value || undefined)}>
                <option value="">（未選擇）</option>
                {#each data.members as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
            </select>
        </label>

        <div class="section-title">旅途中的提醒（只存在這台裝置）</div>
        <div class="field-row">
            <label>項目結束前（分） <input type="number" min="0" value={prefs.alerts.beforeEnd} onchange={(e) => prefs.setAlerts({ ...prefs.alerts, beforeEnd: Number((e.target as HTMLInputElement).value) || 0 })} /></label>
            <label>出發前（分） <input type="number" min="0" value={prefs.alerts.beforeLeave} onchange={(e) => prefs.setAlerts({ ...prefs.alerts, beforeLeave: Number((e.target as HTMLInputElement).value) || 0 })} /></label>
            <label>退房前（分） <input type="number" min="0" value={prefs.alerts.beforeCheckout} onchange={(e) => prefs.setAlerts({ ...prefs.alerts, beforeCheckout: Number((e.target as HTMLInputElement).value) || 0 })} /></label>
        </div>
        {#if notifyState === "unsupported"}
            <p class="tiny faint">這個瀏覽器不支援通知。{#if !standalone}iPhone 要先用 Safari「分享 → 加入主畫面」，從主畫面打開後才能使用通知。{/if}提醒也會寫進匯出的行事曆。</p>
        {:else if notifyState === "granted"}
            <p class="note ok tiny">已允許通知：App 在背景時也會跳出提醒。</p>
        {:else}
            <button onclick={askNotify}>允許通知（App 在背景時提醒）</button>
            {#if notifyState === "denied"}<p class="tiny faint">通知被拒絕了，請到瀏覽器設定打開。</p>{/if}
        {/if}
    {:else if section === "share"}
        <div class="stack">
            {#if !store.shared}
                <p class="small">這份行程目前只存在這台裝置。共用之後，拿到連結的人可以一起即時編輯，資料也會備份在伺服器上。</p>
                <button class="primary" onclick={share} disabled={sharing}>{sharing ? "建立中…" : "開始共用"}</button>
                {#if shareErr}<p class="note bad small">{shareErr}</p>{/if}
            {:else}
                {#if links.edit}
                    <div class="link card">
                        <div class="section-title">可編輯連結</div>
                        <p class="tiny muted">拿到這個連結的人可以修改行程，只分享給一起規劃的人。</p>
                        <code>{links.edit}</code>
                        <button onclick={() => copy(links.edit!, "edit")}>{copied === "edit" ? "已複製" : "複製"}</button>
                    </div>
                {/if}
                {#if links.view}
                    <div class="link card">
                        <div class="section-title">唯讀連結</div>
                        <p class="tiny muted">只能看，不能改。可以給家人或不參與規劃的朋友。</p>
                        <code>{links.view}</code>
                        <button onclick={() => copy(links.view!, "view")}>{copied === "view" ? "已複製" : "複製"}</button>
                    </div>
                {/if}
                {#if links.calendar}
                    <div class="link card">
                        <div class="section-title">行事曆訂閱</div>
                        <p class="tiny muted">在 Google 日曆（「新增其他日曆 → 透過網址」）或 iPhone 行事曆訂閱，行程改了會自動更新（更新頻率由行事曆 App 決定）。</p>
                        <code>{links.calendar}</code>
                        <div class="row">
                            <button onclick={() => copy(links.calendar!, "cal")}>{copied === "cal" ? "已複製" : "複製網址"}</button>
                            <a class="btn" href={links.calendar.replace(/^https?:/, "webcal:")}>用行事曆 App 訂閱</a>
                        </div>
                    </div>
                {/if}
            {/if}
        </div>
    {:else if section === "files"}
        <ImportExport />
    {:else}
        <HistoryPanel />
    {/if}
</div>

<style>
    fieldset {
        border: none;
        padding: 0;
        margin: 0;
        min-width: 0;
    }
    .members {
        display: grid;
        gap: 6px;
    }
    .link {
        padding: 10px;
        display: grid;
        gap: 6px;
    }
    code {
        font-size: 0.78rem;
        word-break: break-all;
        background: var(--sub);
        padding: 6px 8px;
        border-radius: 8px;
        user-select: all;
        -webkit-user-select: all;
    }
</style>
