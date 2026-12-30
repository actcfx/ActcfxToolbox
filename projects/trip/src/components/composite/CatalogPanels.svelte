<script lang="ts">
    // 元件列表的「行程管理與分帳」：用一份只存在這個頁面的範例行程（Yjs 文件）畫出各個面板。
    // 按鈕照常運作（新增、刪除、切換、輸入都會改變畫面），但不連線、不跳轉、不打開其他面板：
    // 會打開別的面板的參數傳空函式，會連伺服器的參數回傳假資料。
    import * as Y from "yjs";
    import { tick, type Snippet } from "svelte";
    import Spec from "@toolbox/shared/Spec.svelte";
    import { Button, ChoiceChip, IconButton, ListRow } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import TripForm from "./TripForm.svelte";
    import TripHome from "./TripHome.svelte";
    import ShareSheet from "./ShareSheet.svelte";
    import HistorySheet from "./HistorySheet.svelte";
    import DataSheet from "./DataSheet.svelte";
    import DeveloperSheet from "./DeveloperSheet.svelte";
    import ExpenseEditor from "./ExpenseEditor.svelte";
    import CategoryRings from "./CategoryRings.svelte";
    import CostFlow from "./CostFlow.svelte";
    import DebtCard from "./DebtCard.svelte";
    import Payers from "./Payers.svelte";
    import PaymentField from "./PaymentField.svelte";
    import Money from "./Money.svelte";
    import Person from "./Person.svelte";
    import ReceiptFoot from "./ReceiptFoot.svelte";
    import SplitDetail, { type SplitView } from "./SplitDetail.svelte";
    import SplitPanel from "./SplitPanel.svelte";
    import SplitSettings from "./SplitSettings.svelte";
    import StateCard from "./StateCard.svelte";
    import StayEditor from "./StayEditor.svelte";
    import StaySheet from "./StaySheet.svelte";
    import { sampleTrip } from "../../lib/sample";
    import { formatMoney, minimalTransfers, type SettlementResult } from "../../lib/split";
    import { moneyFit, type CategoryCost, type Debt, type MoneyValue } from "../../design/splitView";
    import { importPlain, logArray, type LogEntry } from "../../lib/ydoc";
    import {
        addExpense,
        addMember,
        addTransfer,
        importDocYaml,
        readDoc,
        removeExpense,
        removeMember,
        updateMember,
        removeTransfer,
        replaceExpense,
        restoreDocSnapshot,
        setTransferMethod,
        updateSettlement,
        updateTrip,
    } from "../../lib/ops";
    import type { PaymentView } from "../../lib/payment";
    import { memberColor } from "../../lib/members";
    import type { Member, PayMethod, TripDoc } from "../../lib/schema";
    import { formatDayLabel } from "../../design/docAdapter";
    import { applyCreateStayInDoc, applyDeleteStayInDoc, applyUpdateStayInDoc } from "../../design/stayOps";
    import { stayToDraft, type StayEditorResult } from "../../design/stayPatch";
    import type { TripEntry } from "../../lib/trips";
    import type { GrantInfo, Peer, SnapshotMeta, SyncStatus } from "../../lib/store.svelte";
    import { diffDocs, type DiffLine } from "../../lib/yaml";

    const WHO = "示範";
    const noop = () => {};

    // ── 範例行程：所有修改都走真的 ops，所以變更紀錄、分帳計算都和 App 一樣 ──
    const ydoc = new Y.Doc();
    const demoTrip = sampleTrip();
    demoTrip.expenses[0] = { ...demoTrip.expenses[0], time: "19:30", shop: "淺草今半" };
    demoTrip.expenses[3] = { ...demoTrip.expenses[3], day: "2027-03-01", time: "25:30", shop: "淺草居酒屋" };
    importPlain(ydoc, demoTrip);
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
    const peers = $derived<Peer[]>(memberList.slice(1).map((m, i) => ({ clientId: i + 1, name: m.name, color: m.color })));
    const demoLinks = { edit: "https://tool.actcfx.net/trip/#/k/demo.edit", view: "https://tool.actcfx.net/trip/#/k/demo.view", calendar: "https://tool.actcfx.net/trip/api/cal/demo.view.ics" };
    const who = $derived(me?.startsWith("name:") ? me.slice(5) : (doc.members.find((m) => m.id === me)?.name ?? "訪客"));
    const share = {
        onStartShare: async () => void (shared = true),
        onLoadViewKey: async () => {},
        onSelectMember: (id: string | undefined) => void (me = id),
        onSetNickname: (name: string) => {
            const clean = name.trim();
            me = clean ? (doc.members.find((m) => m.name === clean)?.id ?? run(addMember, clean)) : undefined;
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
        onRenameMember: (id: string, name: string) => void (name.trim() && run(updateMember, id, { name: name.trim() })),
        onSetPayment: (id: string, text: string) => run(updateMember, id, { payment: text || null }),
        onSaveExpense: (exp: Parameters<typeof addExpense>[2] & { id?: string }) => {
            if (exp.id && doc.expenses.some((x) => x.id === exp.id)) run(replaceExpense, exp as Parameters<typeof replaceExpense>[2]);
            else {
                const { id: _ignored, ...rest } = exp;
                run(addExpense, rest);
            }
        },
        onDeleteExpense: (id: string) => run(removeExpense, id),
        onUpdateSettlement: (patch: { currency?: string; byCurrency?: boolean }) => run(updateSettlement, patch),
        onRecordTransfer: (t: Parameters<typeof addTransfer>[2]) => run(addTransfer, t, `還錢 ${formatMoney(t.amount, t.currency)}`),
        onDeleteTransfer: (id: string) => run(removeTransfer, id),
        onChangeMethod: (key: string, method: PayMethod | null) => run(setTransferMethod, key, method),
        onUpdateRate: (currency: string, rate: number | null) => {
            const code = currency.trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(code)) return;
            const rates: Record<string, number> = { ...doc.trip.rates };
            if (rate === null || !Number.isFinite(rate) || rate <= 0) delete rates[code];
            else rates[code] = rate;
            run(updateTrip, { rates }, `更新 ${code} 匯率`);
        },
        onRefreshRates: async (_extra?: string[]) => ({ ok: false, error: "元件列表不連線，不會更新匯率" }),
    };

    // 收款方式。「無法讀取」是 http 的網頁，或金鑰不同的舊唯讀連結
    const memberPayments = $derived<Record<string, PaymentView>>(Object.fromEntries(doc.members.flatMap((m) => (m.payment ? [[m.id, { text: m.payment, sealed: true }]] : []))));
    const lockedPayments = $derived<Record<string, PaymentView>>(Object.fromEntries(doc.members.map((m) => [m.id, { text: "", state: "locked" }])));

    // ── 結算的詳細：三種內容。還錢紀錄用一份加上紀錄的範例資料 ──
    let detailKind = $state<SplitView["kind"] | "unreadable">("transfer");
    const DETAIL_KINDS: [typeof detailKind, string][] = [["transfer", "欠錢還錢"], ["unreadable", "無法讀取收款方式"], ["member", "每個人的花費"], ["record", "還錢紀錄"]];
    const splitView = $derived<SplitView>(
        detailKind === "transfer" || detailKind === "unreadable"
            ? { kind: "transfer", currency: "TWD", from: "m2", to: "m1" }
            : detailKind === "member"
              ? { kind: "member", currency: "TWD", member: "m2" }
              : { kind: "record", key: "demo-paid", from: "m2", to: "m1" },
    );
    let demoMethod = $state<PayMethod | undefined>("transfer");
    const detailDoc = $derived<TripDoc>(
        detailKind === "record" || detailKind === "member" ? { ...doc, settlement: { ...doc.settlement, paid: [{ id: "demo-paid", from: "m2", to: "m1", amount: 500, currency: "TWD", date: "2027-03-02", method: demoMethod }] } } : doc,
    );

    // ── 帳目表單：「還沒有儲存」是有修改時想關閉表單的樣子，改任何一個欄位就換回來 ──
    let expenseKind = $state<"edit" | "new" | "ask">("edit");
    let asking = $state([false, false]);
    const EXPENSE_KINDS: [typeof expenseKind, string][] = [["edit", "編輯"], ["new", "新增"], ["ask", "還沒有儲存"]];
    async function pickExpense(kind: typeof expenseKind) {
        expenseKind = kind;
        await tick();
        // 分別修改，不換掉整個陣列：表單的 effect 會讀到陣列，換掉時會再把它設回 false
        asking[0] = asking[1] = kind === "ask";
    }

    // ── 分帳設定：缺少匯率時，加上一筆沒有匯率的歐元帳目 ──
    let settingsKind = $state<"edit" | "missing" | "unreadable" | "view">("edit");
    const SETTINGS_KINDS: [typeof settingsKind, string][] = [["edit", "可以修改"], ["missing", "缺少匯率"], ["unreadable", "無法讀取收款方式"], ["view", "唯讀"]];
    const settingsDoc = $derived<TripDoc>(
        settingsKind === "missing" && !doc.trip.rates.EUR
            ? { ...doc, expenses: [...doc.expenses, { id: "demo-eur", title: "伴手禮", amount: 30, currency: "EUR", paidBy: { m1: 30 }, split: { mode: "all", members: ["m1", "m2"] } }] }
            : doc,
    );

    // ── 首頁：打開底部面板時，黃色的按鈕變成灰色 ──
    let homeCovered = $state(false);

    // ── 分帳裡的人和收款方式 ──
    const people: Member[] = [
        { id: "a", name: "小明" },
        { id: "b", name: "小華" },
        { id: "c", name: "小美" },
        { id: "d", name: "名稱很長的朋友，放不下時用省略號" },
    ];
    let payments = $state<Record<string, string>>({ a: "", b: "000-000000000000", c: "", d: "LINE Pay：範例" });
    const setPayment = (id: string, text: string) => void (payments[id] = text);

    // ── 每個人的花費的流向圖。點人只換選到的人 ──
    let flowPicked = $state("");
    // [成員, 付款, 花費, 還錢減去收到的錢]
    const flowGroup = (rows: [string, number, number, number?][], currency = "TWD"): SettlementResult => {
        const balances = rows.map(([member, paid, spent, repaid = 0]) => ({ member, paid, spent, repaid, net: paid + repaid - spent }));
        return { currency, balances, transfers: minimalTransfers(balances, currency) };
    };
    const FLOWS: { note: string; small?: boolean; people?: Member[]; group: SettlementResult }[] = [
        { note: "小華還了 500", group: flowGroup([["a", 7506, 4527, -500], ["b", 2523, 4640, 500], ["d", 3069, 3931]]) },
        { note: "還清以後沒有深色的線", group: flowGroup([["a", 7506, 4527, -2979], ["b", 2523, 4640, 2117], ["d", 3069, 3931, 862]]) },
        { note: "各幣別分開。小明收到的錢比付的多", small: true, group: flowGroup([["a", 0, 400, -500], ["b", 1200, 400, 500], ["c", 0, 400]]) },
        { note: "金額差很多", small: true, group: flowGroup([["a", 1234567, 1234000], ["b", 0, 467], ["c", 0, 100]]) },
        { note: "一個人", small: true, group: flowGroup([["a", 1200, 1200]]) },
        { note: "還沒有花費", group: flowGroup([["a", 0, 0], ["b", 0, 0]]) },
    ];
    const crowd: Member[] = ["小明", "小華", "小美", "阿德", "小芳", "阿強", "小玲", "大偉"].map((name, i) => ({ id: `p${i}`, name }));
    const crowdGroup = flowGroup(crowd.map((m, i) => [m.id, [9600, 5200, 0, 1800, 0, 0, 240, 0][i], [2400, 2360, 2360, 2360, 2360, 2360, 2360, 280][i]]));
    const demoDebts: Debt[] = [[500, 1617, "b", "a"], [0, 862, "c", "a"], [300, 1234567, "d", "b"]].map(([repaid, open, from, to]) => ({ from, to, currency: "TWD", open, repaid, all: (open as number) + (repaid as number) }) as Debt);
    const demoCategories: CategoryCost[] = [
        ["住宿", 18000, "44%"], ["餐飲", 11200, "27%"], ["交通", 6100, "15%"], ["購物", 3300, "8%"], ["門票", 1700, "4%"], ["其他", 700, "2%"], ["租借", 100, "<1%"],
    ].map(([category, amount, percent]) => ({ category, amount, percent, share: (amount as number) / 41100 }) as CategoryCost);
    // 每一筆帳目的時間、店名、付款人和分類（涵蓋全部填寫、只填時間、只填店名與舊資料）
    const demoPaid: { title: string; lead?: string; ids: string[]; note: string; tag?: string }[] = [
        { title: "壽喜燒晚餐", lead: "19:30 · 淺草今半", ids: ["a"], note: "餐飲" },
        { title: "淺草午餐", lead: "12:15", ids: ["a"], note: "餐飲" },
        { title: "計程車", lead: "東京晴空塔", ids: ["a", "b"], note: "交通", tag: "部分人平分" },
        { title: "民宿", ids: ["a", "b", "c", "d", "e"], note: "住宿", tag: "各自金額" },
    ];

    // ── 上下對齊的金額：不同的幣別、負數、粗體和沒有符號的幣別 ──
    const moneyRows: (MoneyValue & { label: string; strong?: boolean })[] = [
        { label: "晚餐", amount: 18000, currency: "JPY" },
        { label: "計程車", amount: 336, currency: "TWD" },
        { label: "已付", amount: -7506, currency: "TWD" },
        { label: "纜車", amount: 45.5, currency: "CHF" },
        { label: "應收", amount: 2479, currency: "TWD", strong: true },
    ];
    const twd = moneyRows.filter((r) => r.currency === "TWD");

    // ── 收據的合計：上面的內容可以比面板短或長 ──
    let receiptLong = $state(false);
    const receiptRows = $derived(Array.from({ length: receiptLong ? 14 : 3 }, (_, i) => ({ label: `帳目 ${i + 1}`, amount: 120 * (i + 1) ** 2 })));
    const receiptSum = $derived(receiptRows.reduce((n, r) => n + r.amount, 0));
    const receiptFit = $derived(moneyFit([...receiptRows.map((r) => r.amount), receiptSum, -500, receiptSum - 500].map((amount) => ({ amount, currency: "TWD" }))));

    // ── 開發者選項：授權清單是假資料，撤銷只改這個面板 ──
    let devKind = $state<"grants" | "empty" | "local">("grants");
    const DEV_KINDS: [typeof devKind, string][] = [["grants", "已連接"], ["empty", "沒有連接"], ["local", "還沒有共用"]];
    const demoGrants: GrantInfo[] = [
        { id: "g1", client: "範例助理", host: "assistant.example.com", created: now - 6 * 86_400_000, used: now - 86_400_000, role: "edit", perm: "write" },
        { id: "g2", client: "範例編輯器", host: "editor.example.com", created: now - 2 * 86_400_000, used: null, role: "view", perm: "read" },
    ];
    const developer = {
        onLoadGrants: async () => (devKind === "grants" ? [...demoGrants] : []),
        onRevokeGrant: async (_id: string) => true,
    };

    const memberList = $derived(doc.members.map((m) => ({ id: m.id, name: m.name, color: memberColor(doc.members, m.id) })));
    const status = $derived<SyncStatus>(shared ? "connected" : "local");
</script>

<div class="grid two">
    {#snippet both(name: string, title: string, desc: string, controls?: Snippet)}
        <section class="card wide" data-comp={name}>
            <h3 class="catalog-h3">{title} {name}</h3>
            <p class="catalog-file"><code>projects/trip/src/components/composite/{name}.svelte</code></p>
            <p class="catalog-p">{desc}</p>
            {@render controls?.()}
            <div class="grid two">
                <Spec name={name} wide><div class="panelbox">{@render body(name, false)}</div></Spec>
                <Spec name={name} variant="phone" wide><div class="phone frame"><div class="panelphone">{@render body(name, true)}</div></div></Spec>
            </div>
        </section>
    {/snippet}

    {#snippet body(name: string, phone: boolean)}
        {#if name === "TripHome"}
            <div class="homebox" class:phone><TripHome {phone} covered={homeCovered} {entries} {...tripHome} /></div>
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
        {:else if name === "ExpenseEditor"}
            {#key expenseKind}<ExpenseEditor {phone} {doc} expense={expenseKind === "new" ? undefined : start.expenses[3]} bind:asking={asking[phone ? 1 : 0]} onsave={noop} oncancel={noop} ondelete={expenseKind === "new" ? undefined : noop} />{/key}
        {:else if name === "SplitSettings"}
            <SplitSettings {phone} doc={settingsDoc} readonly={settingsKind === "view"} missing={settingsKind === "missing" && !doc.trip.rates.EUR ? ["EUR"] : []} payments={settingsKind === "unreadable" ? lockedPayments : memberPayments} {...split} />
        {:else if name === "SplitDetail"}
            {#key detailKind}<SplitDetail {phone} doc={detailDoc} readonly={false} view={splitView} payments={detailKind === "unreadable" ? lockedPayments : memberPayments} {...split} onRecordTransfer={noop} onDeleteTransfer={noop} onChangeMethod={(_key, method) => (demoMethod = method ?? undefined)} onclose={noop} />{/key}
        {:else if name === "DeveloperSheet"}
            {#key devKind}<DeveloperSheet {phone} shared={devKind !== "local"} readonly={false} mcpUrl="https://example.com/trip/api/mcp" {...developer} onOpenShare={noop} />{/key}
        {:else}
            <SplitPanel {phone} {doc} readonly={false} me={me ?? doc.members[0]?.id} popups={false} {...split} />
        {/if}
    {/snippet}

    {#snippet homeKinds()}
        <div class="demo"><ChoiceChip label="打開面板時" size="sm" on={homeCovered} onclick={() => (homeCovered = !homeCovered)} /></div>
    {/snippet}
    {@render both("TripHome", "旅攜歸的首頁", "這台裝置上的旅程，最近打開的在最前面。全部移除後顯示建立旅程的按鈕。", homeKinds)}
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
    {#snippet devKinds()}
        <div class="demo">{#each DEV_KINDS as [kind, label] (kind)}<ChoiceChip {label} size="sm" on={devKind === kind} onclick={() => (devKind = kind)} />{/each}</div>
    {/snippet}
    {@render both("DeveloperSheet", "開發者選項", "已連接的 AI 應用程式和 MCP 端點。撤銷前先確認，這裡的授權是範例資料。", devKinds)}
    {@render both("SplitPanel", "分帳", "左邊是花費明細，右邊是總花費、報表和欠錢還錢；電腦版新增或編輯帳目開在花費明細右側並把結算往右擠，結算詳細與分帳設定使用對話框；手機排成一欄，沒有報表。這裡不打開面板，詳細、表單和設定在下面。")}
    {#snippet detailKinds()}
        <div class="demo">{#each DETAIL_KINDS as [kind, label] (kind)}<ChoiceChip {label} size="sm" on={detailKind === kind} onclick={() => (detailKind = kind)} />{/each}</div>
    {/snippet}
    {@render both("SplitDetail", "結算的詳細", "點欠錢還錢、每個人的花費和還錢紀錄後打開，各有一種內容。銀行代號和帳戶分開複製，還錢方式可以不選，再點一下是取消。「還錢」和「取消還錢」不會儲存。", detailKinds)}
    <section class="card wide" data-comp="Person">
        <h3 class="catalog-h3">分帳的成員 Person</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/Person.svelte</code></p>
        <p class="catalog-p">頭像（<code class="catalog-code">Avatar</code>）和名稱。沒有設定顏色的成員，依順序使用固定的顏色。</p>
        <div class="grid two">
            <Spec name="Person" wide><div class="people">{#each people.slice(0, 3) as m (m.id)}<Person members={people} id={m.id} />{/each}</div></Spec>
            <Spec name="Person" variant="face" note="旁邊已經有名稱時，例如選項的前面" wide><div class="people">{#each people as m (m.id)}<Person members={people} id={m.id} face />{/each}</div></Spec>
            <Spec name="Person" note="名稱比位置長" wide><div class="narrow"><Person members={people} id="d" /></div></Spec>
        </div>
    </section>

    {#snippet row(label: string, value: MoneyValue, fit: ReturnType<typeof moneyFit>, strong = false, bare = false)}
        <div class="moneyrow" class:strong><span>{label}</span><Money {...value} {fit} {strong} {bare} /></div>
    {/snippet}
    <section class="card wide" data-comp="Money">
        <h3 class="catalog-h3">金額 Money</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/Money.svelte</code></p>
        <p class="catalog-p">代碼、符號和數字，至少兩位小數。同一區用同一個 <code class="catalog-code">fit</code>（<code class="catalog-code">moneyFit</code>），上下就會對齊。</p>
        <div class="grid two">
            <Spec name="Money" variant="fit strong" wide><div class="stack">{#each moneyRows as r (r.label)}{@render row(r.label, { amount: r.amount, currency: r.currency }, moneyFit(moneyRows), r.strong)}{/each}</div></Spec>
            <Spec name="Money" variant="fit bare" note="只有一種幣別時" wide><div class="stack">{#each twd as r (r.label)}{@render row(r.label, { amount: r.amount, currency: r.currency }, moneyFit(twd), r.strong, true)}{/each}</div></Spec>
            <Spec name="Money" variant="plain" note="標題已經寫了幣別的表格" wide><Money amount={860} currency="JPY" plain /></Spec>
            <Spec name="Money" note="單獨的金額" wide><Money amount={860} currency="JPY" /></Spec>
        </div>
    </section>

    <section class="card wide" data-comp="CostFlow">
        <h3 class="catalog-h3">每個人的花費 CostFlow</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/CostFlow.svelte</code></p>
        <p class="catalog-p">電腦的分帳報表，一個幣別一張圖。左邊是付款的人，右邊是花費的人，線的粗細是金額。淺色是付自己的，深色是幫別人付、還沒拿回來的。每個人至少有一個標籤的高度，人多時圖會變高。{flowPicked ? `打開${[...people, ...crowd].find((m) => m.id === flowPicked)?.name}的詳細。` : ""}</p>
        <div class="grid two">
            {#each FLOWS as x (x.note)}
                <Spec name="CostFlow" variant={x.small ? "small" : undefined} note={x.note} wide><div class="panelbox"><CostFlow members={people} group={x.group} small={x.small} onopen={(id) => (flowPicked = id)} /></div></Spec>
            {/each}
            <Spec name="CostFlow" note="八個人" wide><div class="panelbox"><CostFlow members={crowd} group={crowdGroup} onopen={(id) => (flowPicked = id)} /></div></Spec>
        </div>
    </section>

    {#snippet debtCards()}<div class="cards">{#each demoDebts as d (d.from)}<DebtCard members={people} debt={d} fit={moneyFit(demoDebts.map((x) => ({ amount: x.open, currency: x.currency })))} onclick={noop} />{/each}</div>{/snippet}
    <section class="card wide" data-comp="DebtCard">
        <h3 class="catalog-h3">欠錢還錢 DebtCard</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/DebtCard.svelte</code></p>
        <p class="catalog-p">一筆欠款一張 <code class="catalog-code">ListRow</code>（<code class="catalog-code">entry</code>），進度條放在 <code class="catalog-code">below</code>。放不下一行時，欠的金額換到第二行。</p>
        <div class="grid two">
            <Spec name="DebtCard" wide><div class="panelbox fillrows">{@render debtCards()}</div></Spec>
            <Spec name="DebtCard" variant="phone" wide><div class="phone frame"><div class="panelphone">{@render debtCards()}</div></div></Spec>
        </div>
    </section>

    <section class="card wide" data-comp="CategoryRings">
        <h3 class="catalog-h3">分類的花費 CategoryRings</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/CategoryRings.svelte</code></p>
        <p class="catalog-p">電腦的分帳報表，由多到少。一個分類固定一個顏色（<code class="catalog-code">--cat-*</code>），自訂的分類是灰色。</p>
        <Spec name="CategoryRings" wide><div class="panelbox"><CategoryRings costs={demoCategories} currency="TWD" /></div></Spec>
    </section>

    {#snippet paidRows(phone: boolean)}
        <div class="stack">
            {#each demoPaid as e (e.title)}
                {#snippet remove()}<IconButton icon={ic.trash} label="刪除 {e.title}" />{/snippet}
                <ListRow variant="entry" title={e.title} actions={phone ? undefined : remove} tags={e.tag ? [{ label: e.tag, bg: "var(--tag-other)" }] : []} value="JPY ¥3,200.00" strong onclick={noop}>
                    {#snippet sub()}<Payers members={[...people, { id: "e", name: "小強" }]} ids={e.ids} lead={e.lead} note={e.note} />{/snippet}
                </ListRow>
            {/each}
        </div>
    {/snippet}
    <section class="card wide" data-comp="Payers">
        <h3 class="catalog-h3">付款人 Payers</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/Payers.svelte</code></p>
        <p class="catalog-p">花費明細的第二行：選填的時間與店名、付款人的頭像和分類，放在 <code class="catalog-code">ListRow</code> 的 <code class="catalog-code">sub</code>。超過 4 個人時只列出前 3 個。</p>
        <div class="grid two">
            <Spec name="Payers" wide><div class="framebg demo">{@render paidRows(false)}</div></Spec>
            <Spec name="Payers" variant="phone" wide><div class="phone frame"><div class="panelphone">{@render paidRows(true)}</div></div></Spec>
        </div>
    </section>

    {#snippet receipt()}
        <div class="stack">
            {#each receiptRows as r (r.label)}{@render row(r.label, { amount: r.amount, currency: "TWD" }, receiptFit)}{/each}
            <ReceiptFoot>
                {@render row("花費", { amount: receiptSum, currency: "TWD" }, receiptFit)}
                {@render row("已付", { amount: -500, currency: "TWD" }, receiptFit)}
                {@render row("欠", { amount: receiptSum - 500, currency: "TWD" }, receiptFit, true)}
            </ReceiptFoot>
        </div>
    {/snippet}
    <section class="card wide" data-comp="ReceiptFoot">
        <h3 class="catalog-h3">收據的合計 ReceiptFoot</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/ReceiptFoot.svelte</code></p>
        <p class="catalog-p">放在對話框和底部面板內容的最後面，左、右和下面都到面板的邊緣。</p>
        <div class="demo"><ChoiceChip label="很多筆帳目" size="sm" on={receiptLong} onclick={() => (receiptLong = !receiptLong)} /></div>
        <div class="grid two">
            <Spec name="ReceiptFoot" wide><div class="panelbox receiptbox">{@render receipt()}</div></Spec>
            <Spec name="ReceiptFoot" variant="phone" wide><div class="phone frame"><div class="panelphone">{@render receipt()}</div></div></Spec>
        </div>
    </section>

    <section class="card wide" data-comp="PaymentField">
        <h3 class="catalog-h3">收款方式 PaymentField</h3>
        <p class="catalog-file"><code>projects/trip/src/components/composite/PaymentField.svelte</code></p>
        <p class="catalog-p">放在分帳設定和欠錢還錢的詳細。離開兩個欄位以後儲存成一個值，都清空就是刪除；只填一個欄位或內容不對時不儲存。原本的內容不是「代號-帳戶」時，整段放在帳戶。</p>
        {#snippet payFields(phone: boolean)}
            <div class="stack">{#each people as m (m.id)}<PaymentField {phone} id={m.id} name={m.name} value={payments[m.id]} unreadable={m.id === "c" && !payments.c} onsave={setPayment} />{/each}</div>
        {/snippet}
        <div class="grid two">
            <Spec name="PaymentField" note="空的、已填寫、無法讀取、其他格式的內容" wide><div class="panelbox">{@render payFields(false)}</div></Spec>
            <Spec name="PaymentField" variant="phone" note="空的、已填寫、無法讀取、其他格式的內容" wide><div class="phone frame"><div class="panelphone">{@render payFields(true)}</div></div></Spec>
        </div>
    </section>

    {#snippet expenseKinds()}
        <div class="demo">{#each EXPENSE_KINDS as [kind, label] (kind)}<ChoiceChip {label} size="sm" on={expenseKind === kind} onclick={() => void pickExpense(kind)} />{/each}</div>
    {/snippet}
    {@render both("ExpenseEditor", "帳目表單", "新增和編輯帳目共用。常用的欄位在前面（名稱留空時使用店名，店名可自行輸入或從旅程地點選擇，日期旁可填時間），匯率、實扣金額和備註在後面。「各付各的」在付款人的最後面，選了以後每個人各填金額。這裡的按鈕不會儲存。", expenseKinds)}
    {#snippet settingsKinds()}
        <div class="demo">{#each SETTINGS_KINDS as [kind, label] (kind)}<ChoiceChip {label} size="sm" on={settingsKind === kind} onclick={() => (settingsKind = kind)} />{/each}</div>
    {/snippet}
    {@render both("SplitSettings", "分帳設定", "結算幣別、結算方式、匯率和成員，修改後馬上生效。「更新匯率」不連線。", settingsKinds)}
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
        --body-l: var(--space-4);
        --body-r: var(--space-4);
        padding: var(--space-4);
        border-radius: var(--radius-l);
        background-color: var(--panel);
        box-shadow: var(--card-shadow);
    }
    .receiptbox {
        height: 320px;
    }
    .moneyrow {
        display: flex;
        justify-content: space-between;
        gap: var(--space-4);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .moneyrow.strong {
        font-weight: var(--bold);
    }
    .people {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-3);
    }
    .cards {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .fillrows {
        --row-bg: var(--fill);
    }
    .narrow {
        display: flex;
        max-width: 160px;
    }
    /* 和 App 一樣用 flex 置中，卡片才會跟著縮小 */
    .statebox {
        display: flex;
        justify-content: center;
    }
    /* 捲動的是裡面這一層，浮在右下角的按鈕留在外框上，和底部面板一樣 */
    .panelphone {
        height: 100%;
        overflow-y: auto;
        --body-l: var(--space-4);
        --body-r: var(--space-4);
        padding: var(--space-4);
        box-sizing: border-box;
    }
    .panelphone:has(:global([data-floating])) {
        padding-bottom: calc(var(--space-4) * 2 + var(--control-l));
    }
</style>
