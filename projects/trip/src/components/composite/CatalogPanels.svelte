<script lang="ts">
    // 元件列表的「行程管理與分帳」：用一份只存在這個頁面的範例行程（Yjs 文件）畫出各個面板。
    // 按鈕照常運作（新增、刪除、切換、輸入都會改變畫面），但不連線、不跳轉、不打開其他面板：
    // 會打開別的面板的參數傳空函式，會連伺服器的參數回傳假資料。
    import * as Y from "yjs";
    import Spec from "@toolbox/shared/Spec.svelte";
    import { Button } from "@toolbox/shared/ui";
    import TripForm from "./TripForm.svelte";
    import TripHome from "./TripHome.svelte";
    import ShareSheet from "./ShareSheet.svelte";
    import HistorySheet from "./HistorySheet.svelte";
    import DataSheet from "./DataSheet.svelte";
    import SplitPanel from "./SplitPanel.svelte";
    import StateCard from "./StateCard.svelte";
    import StayEditor from "./StayEditor.svelte";
    import StaySheet from "./StaySheet.svelte";
    import { sampleTrip } from "../../lib/sample";
    import { importPlain, logArray, type LogEntry } from "../../lib/ydoc";
    import {
        addExpense,
        addMember,
        addTransfer,
        importDocYaml,
        readDoc,
        removeExpense,
        removeMember,
        removeTransfer,
        replaceExpense,
        restoreDocSnapshot,
        updateSettlement,
        updateTrip,
    } from "../../lib/ops";
    import type { TripDoc } from "../../lib/schema";
    import { formatDayLabel } from "../../design/docAdapter";
    import { applyCreateStayInDoc, applyDeleteStayInDoc, applyUpdateStayInDoc } from "../../design/stayOps";
    import { stayToDraft, type StayEditorResult } from "../../design/stayPatch";
    import type { TripEntry } from "../../lib/trips";
    import type { Peer, SnapshotMeta, SyncStatus } from "../../lib/store.svelte";
    import { diffDocs, type DiffLine } from "../../lib/yaml";

    const WHO = "示範";
    const noop = () => {};

    // ── 範例行程：所有修改都走真的 ops，所以變更紀錄、分帳計算都和 App 一樣 ──
    const ydoc = new Y.Doc();
    importPlain(ydoc, sampleTrip());
    const start = readDoc(ydoc);
    let doc = $state<TripDoc>(start);
    let log = $state<LogEntry[]>(logArray(ydoc).toArray());
    ydoc.on("update", () => {
        doc = readDoc(ydoc);
        log = logArray(ydoc).toArray();
    });
    const run = <A extends unknown[], R>(fn: (d: Y.Doc, who: string, ...a: A) => R, ...a: A): R => fn(ydoc, WHO, ...a);

    // ── 首頁：點旅程和「新旅程」不會跳轉 ──
    const now = Date.now();
    let entries = $state<TripEntry[]>([
        { localId: "demo_tokyo", title: start.trip.title, start: start.trip.start, end: start.trip.end, key: "demo.edit", role: "edit", updated: now },
        { localId: "demo_osaka", title: "大阪三日", start: "2027-05-02", end: "2027-05-04", updated: now - 86_400_000 },
        { localId: "demo_view", title: "沖繩畢業旅行", start: "2027-07-10", end: "2027-07-14", key: "demo.view", role: "view", updated: now - 3 * 86_400_000 },
    ]);
    let nextTrip = 1;
    const tripForm = {
        onSample: async () => void (entries = [{ localId: `demo_new${nextTrip++}`, title: "東京五日遊", start: "2027-03-01", end: "2027-03-05", updated: Date.now() }, ...entries]),
        onCreate: async (o: { title: string; start: string; end: string }) => {
            const localId = `demo_new${nextTrip++}`;
            entries = [{ localId, title: o.title || "未命名旅程", start: o.start, end: o.end, updated: Date.now() }, ...entries];
        },
    };
    const tripHome = {
        onOpen: async () => {},
        onNew: noop,
        onSample: tripForm.onSample,
        onDelete: async (id: string) => void (entries = entries.filter((e) => e.localId !== id)),
    };

    // ── 共用與同步：「開始共用」只在這裡切換成已共用，不建立雲端房間 ──
    let shared = $state(false);
    let me = $state<string | undefined>(undefined);
    let nickname = $state("");
    const peers: Peer[] = [
        { clientId: 1, name: "美", color: "#0090ff" },
        { clientId: 2, name: "明", color: "#30a46c" },
    ];
    const demoLinks = { edit: "https://tool.actcfx.net/trip/#/k/demo.edit", view: "https://tool.actcfx.net/trip/#/k/demo.view", calendar: "https://tool.actcfx.net/trip/api/cal/demo.view.ics" };
    const who = $derived(me?.startsWith("name:") ? me.slice(5) : (doc.members.find((m) => m.id === me)?.name ?? (nickname || "訪客")));
    const share = {
        onStartShare: async () => void (shared = true),
        onLoadViewKey: async () => {},
        onSelectMember: (id: string | undefined) => void (me = id),
        onSetNickname: (name: string) => {
            nickname = name;
            me = name ? `name:${name}` : undefined;
        },
    };

    // ── 歷史紀錄：快照存在這個頁面的記憶體裡 ──
    let snaps = $state<{ meta: SnapshotMeta; data: TripDoc }[]>([
        { meta: { id: 1, at: now - 2 * 3_600_000, size: 21_302, summary: "華：新增「淺草寺」；美：修改停留時間" }, data: start },
    ]);
    const history = {
        onLoadSnapshots: async () => snaps.map((s) => s.meta).toReversed(),
        onSaveSnapshot: async () => {
            const id = snaps.length + 1;
            const recent = log.slice(-3).map((l) => `${l.who}：${l.summary}`).join("；") || "沒有修改";
            snaps = [...snaps, { meta: { id, at: Date.now(), size: JSON.stringify(doc).length, summary: recent }, data: $state.snapshot(doc) as TripDoc }];
            return true;
        },
        onPreviewDiff: async (id: number): Promise<{ diff: DiffLine[] } | null> => {
            const snap = snaps.find((s) => s.meta.id === id);
            if (!snap) return null;
            return { diff: diffDocs(doc, snap.data) };
        },
        onRestore: async (id: number) => {
            const snap = snaps.find((s) => s.meta.id === id);
            if (!snap) return false;
            restoreDocSnapshot(ydoc, WHO, snap.data, id);
            return true;
        },
    };

    // ── 匯入與匯出 ──
    const onImport = async (next: TripDoc) => {
        run(importDocYaml, next);
        return true;
    };

    // ── 住宿：和 App 一樣的修改，只改這個頁面的範例行程 ──
    let nextStay = 1;
    const stayId = (prefix: string) => `${prefix}-demo${nextStay++}`;
    const stayDays = $derived(doc.days.map((d, i) => ({ n: `D${i + 1}`, label: formatDayLabel(d.date), date: d.date })));
    const stay = {
        onCreate: (res: StayEditorResult) => void ydoc.transact(() => applyCreateStayInDoc(ydoc, res, stayId)),
        onUpdate: (id: string, res: StayEditorResult) => void ydoc.transact(() => applyUpdateStayInDoc(ydoc, id, res, stayId)),
        onDelete: (id: string) => void ydoc.transact(() => applyDeleteStayInDoc(ydoc, id)),
    };
    const demoStay = start.stays[0];
    const demoStayDraft = stayToDraft(demoStay, start.places.find((p) => p.id === demoStay.place));

    // ── 分帳：和 App 一樣的 ops；「更新匯率」不連線 ──
    const split = {
        onAddMember: (name: string) => void (name.trim() && run(addMember, name.trim())),
        onRemoveMember: (id: string) => run(removeMember, id),
        onSaveExpense: (exp: Parameters<typeof addExpense>[2] & { id?: string }) => {
            if (exp.id && doc.expenses.some((x) => x.id === exp.id)) run(replaceExpense, exp as Parameters<typeof replaceExpense>[2]);
            else {
                const { id: _ignored, ...rest } = exp;
                run(addExpense, rest);
            }
        },
        onDeleteExpense: (id: string) => run(removeExpense, id),
        onUpdateSettlement: (patch: { currency?: string; byCurrency?: boolean }) => run(updateSettlement, patch),
        onRecordTransfer: (t: Parameters<typeof addTransfer>[2]) => run(addTransfer, t, `標記已還 ${t.amount} ${t.currency}`),
        onDeleteTransfer: (id: string) => run(removeTransfer, id),
        onUpdateRate: (currency: string, rate: number | null) => {
            const code = currency.trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(code)) return;
            const rates: Record<string, number> = { ...doc.trip.rates };
            if (rate === null || !Number.isFinite(rate) || rate <= 0) delete rates[code];
            else rates[code] = rate;
            run(updateTrip, { rates }, `更新 ${code} 匯率`);
        },
        onRefreshRates: async () => ({ ok: false, error: "元件列表不連線，不會更新匯率" }),
    };

    // ShareSheet 要每個成員都有顏色：沒有設定的用固定的色表
    const PALETTE = ["#e5484d", "#0090ff", "#30a46c", "#f76b15", "#8e4ec6"];
    const memberList = $derived(doc.members.map((m, i) => ({ id: m.id, name: m.name, color: m.color ?? PALETTE[i % PALETTE.length] })));
    const status = $derived<SyncStatus>(shared ? "connected" : "local");
</script>

<div class="grid two">
    {#snippet both(name: string, title: string, desc: string)}
        <section class="card wide" data-comp={name}>
            <h3 class="catalog-h3">{title} {name}</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/{name}.svelte</code></p>
            <p class="catalog-p">{desc}</p>
            <div class="grid two">
                <Spec name={name} wide><div class="panelbox">{@render body(name, false)}</div></Spec>
                <Spec name={name} variant="phone" wide><div class="phone frame panelphone">{@render body(name, true)}</div></Spec>
            </div>
        </section>
    {/snippet}

    {#snippet body(name: string, phone: boolean)}
        {#if name === "TripHome"}
            <div class="homebox" class:phone><TripHome {phone} {entries} {...tripHome} /></div>
        {:else if name === "TripForm"}
            <TripForm {phone} {...tripForm} />
        {:else if name === "ShareSheet"}
            <ShareSheet {phone} {status} {shared} readonly={false} peers={shared ? peers : []} members={memberList} {me} {who} links={shared ? demoLinks : {}} {...share} onOpenHistory={noop} />
        {:else if name === "HistorySheet"}
            <HistorySheet {phone} {shared} readonly={false} {status} {log} {...history} onOpenShare={noop} />
        {:else if name === "StaySheet"}
            <StaySheet {phone} {doc} days={stayDays} {...stay} />
        {:else if name === "StayEditor"}
            <StayEditor {phone} draft={demoStayDraft} days={stayDays} onsave={noop} oncancel={noop} ondelete={noop} />
        {:else if name === "DataSheet"}
            <DataSheet {phone} {doc} tripId="demo" readonly={false} {onImport} />
        {:else}
            <SplitPanel {phone} {doc} readonly={false} {me} {...split} />
        {/if}
    {/snippet}

    {@render both("TripHome", "旅攜歸的首頁", "這台裝置上的旅程，最近打開的在最前面。全部移除後顯示建立旅程的按鈕。")}
    {@render both("TripForm", "建立旅程", "從首頁的「新旅程」打開。建立後會加到上面的首頁（只改這個頁面的清單）。")}

    <section class="card wide" data-comp="StateCard">
        <h3 class="catalog-h3">狀態卡 StateCard</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/StateCard.svelte</code></p>
        <p class="catalog-p">共用連結的旅程還不能顯示時，放在頁面中間。電腦和手機一樣，這裡的按鈕不會跳轉。</p>
        <div class="grid two">
            <Spec name="StateCard" wide>
                <div class="framebg statebox"><StateCard title="正在同步雲端旅程…" text="正在從雲端房間載入最新旅程資料，請稍候。" /></div>
            </Spec>
            <Spec name="StateCard" variant="actions" wide>
                <div class="framebg statebox">
                    <StateCard title="無法開啟這份旅程連結" text="連結可能缺少金鑰、已被更改，或伺服器上沒有這份共用旅程。">
                        {#snippet actions()}<Button variant="primary" label="回到旅程清單" onclick={noop} />{/snippet}
                    </StateCard>
                </div>
            </Spec>
        </div>
    </section>

    {@render both("StaySheet", "住宿管理", "列出全部的住宿，並提醒沒有住宿的夜晚和重疊的日期。可以新增、編輯和刪除（只改這個頁面的範例行程）。")}
    {@render both("StayEditor", "飯店編輯表單", "新增和編輯飯店共用：名稱（可以搜尋地點）、入住和退房、寄放行李、資訊與備註。這裡的按鈕不會儲存。")}
    {@render both("ShareSheet", "共用與同步", "區分編輯、唯讀與行事曆連結。按「開始共用」只會切換成已共用的樣子，不建立雲端房間。")}
    {@render both("HistorySheet", "歷史紀錄", "分開顯示雲端快照與本機操作。在下面的分帳新增支出後，這裡的操作紀錄會跟著增加；快照只存在這個頁面。")}
    {@render both("DataSheet", "匯入與匯出", "先檢查資料格式，再列出新舊行程的差異。匯入只改這個頁面的範例行程。")}
    {@render both("SplitPanel", "分帳", "將支出和結算分開，方便核對付款人、分攤成員與金額。「更新匯率」不連線。")}
</div>

<style>
    /* 首頁自己有頂欄和留白，抵掉外框的留白 */
    .homebox {
        height: 480px;
        margin: calc(var(--space-4) * -1);
    }
    .homebox.phone {
        height: calc(100% + var(--space-4) * 2);
    }
    .panelbox {
        max-width: 560px;
        max-height: 560px;
        overflow-y: auto;
        padding: var(--space-4);
        border-radius: var(--radius-l);
        background: var(--panel);
        box-shadow: var(--card-shadow);
    }
    /* 和 App 一樣用 flex 置中，卡片才會跟著縮小 */
    .statebox {
        display: flex;
        justify-content: center;
    }
    .panelphone {
        overflow-y: auto;
        padding: var(--space-4);
        box-sizing: border-box;
    }
</style>
