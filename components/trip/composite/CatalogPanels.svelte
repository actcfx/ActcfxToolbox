<script lang="ts">
    // 元件列表的「行程管理與分帳」：用一份只存在這個頁面的範例行程（Yjs 文件）畫出各個面板。
    // 按鈕照常運作（新增、刪除、切換、輸入都會改變畫面），但不連線、不跳轉、不打開其他面板：
    // 會打開別的面板的參數傳空函式，會連伺服器的參數回傳假資料。
    import * as Y from "yjs";
    import Spec from "../../hub/composite/Spec.svelte";
    import ModalDialog from "./ModalDialog.svelte";
    import TripListSheet from "./TripListSheet.svelte";
    import ShareSheet from "./ShareSheet.svelte";
    import HistorySheet from "./HistorySheet.svelte";
    import DataSheet from "./DataSheet.svelte";
    import SplitPanel from "./SplitPanel.svelte";
    import { sampleTrip } from "../../../projects/trip/src/lib/sample";
    import { importPlain, logArray, type LogEntry } from "../../../projects/trip/src/lib/ydoc";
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
    } from "../../../projects/trip/src/lib/ops";
    import type { TripDoc } from "../../../projects/trip/src/lib/schema";
    import type { TripEntry } from "../../../projects/trip/src/lib/trips";
    import type { Peer, SnapshotMeta, SyncStatus } from "../../../projects/trip/src/lib/store.svelte";
    import { diffDocs, type DiffLine } from "../../../projects/trip/src/lib/yaml";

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

    // ── 我的行程 ──
    const now = Date.now();
    let entries = $state<TripEntry[]>([
        { localId: "demo_tokyo", title: start.trip.title, start: start.trip.start, end: start.trip.end, key: "demo.edit", role: "edit", updated: now },
        { localId: "demo_osaka", title: "大阪三日", start: "2027-05-02", end: "2027-05-04", updated: now - 86_400_000 },
        { localId: "demo_view", title: "沖繩畢業旅行", start: "2027-07-10", end: "2027-07-14", key: "demo.view", role: "view", updated: now - 3 * 86_400_000 },
    ]);
    let activeLocalId = $state("demo_tokyo");
    let nextTrip = 1;
    const tripList = {
        onSwitch: async (id: string) => void (activeLocalId = id),
        onCreate: async (o: { title: string; start: string; end: string }) => {
            const localId = `demo_new${nextTrip++}`;
            entries = [{ localId, title: o.title || "新行程", start: o.start, end: o.end, updated: Date.now() }, ...entries];
            activeLocalId = localId;
        },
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
    <section class="card wide" data-comp="ModalDialog">
        <h3 class="catalog-h3">電腦的對話框 ModalDialog</h3>
        <p class="catalog-file"><code>components/trip/composite/ModalDialog.svelte</code></p>
        <p class="catalog-p">電腦用對話框集中顯示一項工作；手機改用底部面板（BottomSheet）。這裡把對話框放在框裡，關閉按鈕不會關掉。</p>
        <div class="specs">
            <Spec name="ModalDialog" note="內容是 TripListSheet" wide>
                <div class="dialogframe">
                    <ModalDialog title="行程清單" onclose={noop}>
                        <TripListSheet {entries} {activeLocalId} {...tripList} />
                    </ModalDialog>
                </div>
            </Spec>
        </div>
    </section>

    {#snippet both(name: string, title: string, desc: string)}
        <section class="card wide" data-comp={name}>
            <h3 class="catalog-h3">{title} {name}</h3>
            <p class="catalog-file"><code>components/trip/composite/{name}.svelte</code></p>
            <p class="catalog-p">{desc}</p>
            <div class="grid two">
                <Spec name={name} wide><div class="panelbox">{@render body(name, false)}</div></Spec>
                <Spec name={name} variant="phone" wide><div class="phone frame panelphone">{@render body(name, true)}</div></Spec>
            </div>
        </section>
    {/snippet}

    {#snippet body(name: string, phone: boolean)}
        {#if name === "TripListSheet"}
            <TripListSheet {phone} {entries} {activeLocalId} {...tripList} />
        {:else if name === "ShareSheet"}
            <ShareSheet {phone} {status} {shared} readonly={false} peers={shared ? peers : []} members={memberList} {me} {who} links={shared ? demoLinks : {}} {...share} onOpenHistory={noop} />
        {:else if name === "HistorySheet"}
            <HistorySheet {phone} {shared} readonly={false} {status} {log} {...history} onOpenShare={noop} />
        {:else if name === "DataSheet"}
            <DataSheet {phone} {doc} tripId="demo" readonly={false} {onImport} />
        {:else}
            <SplitPanel {phone} {doc} readonly={false} {me} {...split} />
        {/if}
    {/snippet}

    {@render both("TripListSheet", "我的行程", "管理這台裝置上的行程。可以切換、新增和移除（只改這個頁面的清單）。")}
    {@render both("ShareSheet", "共用與同步", "區分編輯、唯讀與行事曆連結。按「開始共用」只會切換成已共用的樣子，不建立雲端房間。")}
    {@render both("HistorySheet", "歷史紀錄", "分開顯示雲端快照與本機操作。在下面的分帳新增支出後，這裡的操作紀錄會跟著增加；快照只存在這個頁面。")}
    {@render both("DataSheet", "匯入與匯出", "先檢查資料格式，再列出新舊行程的差異。匯入只改這個頁面的範例行程。")}
    {@render both("SplitPanel", "分帳", "將支出和結算分開，方便核對付款人、分攤成員與金額。「更新匯率」不連線。")}
</div>

<style>
    /* ModalDialog 的背景是 position: fixed；外層加 transform，讓它固定在這個框裡，不蓋住整頁 */
    .dialogframe {
        position: relative;
        height: 520px;
        overflow: hidden;
        border-radius: 16px;
        transform: translateZ(0);
    }
    .panelbox {
        max-width: 560px;
        max-height: 560px;
        overflow-y: auto;
        padding: 16px;
        border-radius: 16px;
        background: var(--panel);
        box-shadow: var(--card-shadow);
    }
    .panelphone {
        overflow-y: auto;
        padding: 16px;
        box-sizing: border-box;
    }
</style>
