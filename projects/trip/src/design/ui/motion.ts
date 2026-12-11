// 共用的動畫（所有的變種都在這裡，改動畫只要改這個檔案）。曲線和時間和 tokens.css 的 --ease、--ease-time 一樣
//   reflow       排序：列表裡的項目換位置時，從原本的位置滑到新的位置（有 key 的 each，animate:reflow）
//   liftScale    拖起來的卡片放大多少
//   shrinkToPool 拖起行程卡：浮起來的卡片變成景點池變種（時間收起、附屬行程收起、小字變化、卡片變形，同時）
//   land         放下：先移過去（還是浮起來的樣子），再沉下去
//   growIn       放進行程表（景點池變種 → 行程卡）：名稱對齊、向左伸出時間、向右填滿；附屬行程長出來、時間淡入
//   returnHome      沒有地方放：浮起來的卡片回到原本的位置
//   landInto        放下時選一個：growIn 或 land
//   deleteWithMerge 刪除行程：卡片收起時後一個行程向上遞補，前後兩段交通時間往中間融合並更新為新的交通時間
//   slideIn / slideOut / slideAway / slideBack  手機換頁和換日期：左右水平滑動（沒有淡入淡出）
// 浮起來的卡片（ghost）是複製出來放在最上層的，不是 Svelte 管的元件，這些動畫直接改它的樣式；
// 新的卡片（dest）是 Svelte 畫的，只暫時加樣式，做完就拿掉
import { flushSync, mount, unmount } from "svelte";
import { flip } from "svelte/animate";
import { easeTime, springEase, springOut } from "./spring";
import TripCard from "./TripCard.svelte";
import type { Row } from "../timeline";

export const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
// 曲線（CSS 的 linear()）、時間（毫秒）、「時間 曲線」（transition 用）
const ease = () => cssVar("--ease", "ease-out");
const dur = () => (parseFloat(cssVar("--ease-time", "0.47s")) || 0.47) * 1000;
const easeOf = () => `${cssVar("--ease-time", "0.47s")} ${ease()}`;

// 排序：列表的順序改變時，每一個項目從原本的位置滑到新的位置
//   用法：{#each items as it (it.id)}<div animate:reflow>…</div>{/each}
export function reflow(node: Element, rects: { from: DOMRect; to: DOMRect }) {
    if (!rects.from.height || !rects.to.height) return { duration: 0 };
    return flip(node, rects, { duration: easeTime(), easing: springEase });
}

// 拖起來的卡片放大多少：電腦 1.05（比較明顯），手機 1.03（卡片已經很寬）
export const liftScale = (phone: boolean) => (phone ? 1.03 : 1.05);

// ---- 小字那行（MetaLine 的 .line）的變化：標籤和文字一段一段比，多的收起、少的展開 ----
//   tr：transition 的時間和曲線（可以加延遲）；用負的右邊距抵掉段和段之間的間距，收完、展開時不會跳
const partsOf = (line: HTMLElement) => [...line.children].filter((c) => (c as HTMLElement).style.display !== "none") as HTMLElement[];
const textOf = (c: HTMLElement) => (c.textContent ?? "").trim();
const isTag = (c: HTMLElement) => !c.classList.contains("item");
function collapsePart(c: HTMLElement, tr: string, gap: number) {
    Object.assign(c.style, { width: c.offsetWidth + "px", overflow: "hidden", whiteSpace: "nowrap", flex: "none" });
    void c.offsetWidth;
    Object.assign(c.style, { transition: `width ${tr}, margin ${tr}, opacity ${tr}`, width: "0px", marginRight: `-${gap}px`, opacity: "0" });
}
function expandPart(c: HTMLElement, tr: string, gap: number) {
    const w = c.offsetWidth;
    Object.assign(c.style, { transition: "none", overflow: "hidden", whiteSpace: "nowrap", flex: "none", width: "0px", marginRight: `-${gap}px`, opacity: "0" });
    void c.offsetWidth;
    Object.assign(c.style, { transition: `width ${tr}, margin ${tr}, opacity ${tr}`, width: w + "px", marginRight: "0px", opacity: "1" });
}
// line 變成 want（標籤的字、文字）：多的收起；少的照 from（另一張卡片的那一行）裡同樣的段複製進來再展開
function morphLine(line: HTMLElement, want: { tags: string[]; items: string[] }, from: HTMLElement[], tr: string) {
    const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
    const parts = partsOf(line);
    const has = (c: HTMLElement) => (isTag(c) ? want.tags : want.items).includes(textOf(c));
    for (const c of parts) if (!has(c)) collapsePart(c, tr, gap);
    const added: HTMLElement[] = [];
    for (const f of from) {
        const t = textOf(f);
        if (parts.some((c) => isTag(c) === isTag(f) && textOf(c) === t)) continue;
        if (!(isTag(f) ? want.tags : want.items).includes(t)) continue;
        const n = f.cloneNode(true) as HTMLElement;
        n.removeAttribute("style");
        // 標籤放在最後一個標籤後面，文字放在最後
        const lastTag = [...parts, ...added].filter(isTag).pop();
        if (isTag(n) && lastTag) lastTag.after(n);
        else line.appendChild(n);
        expandPart(n, tr, gap);
        added.push(n);
    }
}

// ---- 拖起行程卡：浮起來的卡片從原本的卡片（r）縮成景點池變種，一個動畫同時做（同一條曲線、同樣的時間）----
//   時間那一欄收起（寬度變成 0、淡出），附屬行程的列收起（高度變成 0），名稱和小字往左靠，小字那行變成景點池變種的樣子，
//   卡片變成景點池的卡片的大小（寬度是景點池的卡片的寬度，跟著版面；高度照景點池變種的內容）；手指（滑鼠）抓的位置不變
//   g：浮起來的卡片（外層，裡面是原本的卡片的複製）；at：手指的位置；swap：做完後換成真的景點池變種（回傳 mount 的元件）
//   回傳：大小變化的 transition（拖動中更新位置時要保留它，不然會打斷）
export function shrinkToPool(g: HTMLElement, r: DOMRect, at: { x: number; y: number }, row: Row, swap: (card: ReturnType<typeof mount>) => void, phone = false) {
    const w = phone
        ? (document.querySelector<HTMLElement>(".phone .page:not(.off):not(.leaving) .placelist [data-drag-id]")?.offsetWidth || r.width)
        : (document.querySelector<HTMLElement>(".placelist [data-drag-id]")?.offsetWidth || 280);
    // 景點池變種的高度和小字那一行：先放在畫面外畫一次（讓它跑完：小字只排一行，放不下的段會藏起來），再量
    const probe = document.createElement("div");
    Object.assign(probe.style, { position: "fixed", left: "-9999px", top: "0", width: w + "px", visibility: "hidden" });
    (g.parentElement ?? document.body).appendChild(probe);
    const pc = mount(TripCard, { target: probe, props: { key: "drag-probe", row, phone, shell: true, actions: false } });
    flushSync();
    const h = probe.offsetHeight;
    const probeLine = probe.querySelector<HTMLElement>(".line");
    const poolParts = probeLine ? partsOf(probeLine).map((c) => c.cloneNode(true) as HTMLElement) : [];
    const probeRow = probe.querySelector<HTMLElement>(".row");
    const probeCs = probeRow ? getComputedStyle(probeRow) : null;
    const probeFirstTrack = probeCs ? probeCs.gridTemplateRows.trim().split(/\s+/)[0] || "" : "";
    const probeRowH = probeFirstTrack.endsWith("px") ? probeFirstTrack : "";
    const probeBg = probeCs?.backgroundColor ?? "";
    unmount(pc);
    probe.remove();
    const tr = easeOf();
    const copy = g.firstElementChild as HTMLElement | null;
    const rows = copy ? [...copy.querySelectorAll<HTMLElement>(".row")] : [];
    const main = rows.find((x) => !x.classList.contains("wait")) ?? null;
    const subs = rows.filter((x) => x !== main);
    const targetHasLine = row.meta.length > 0 || (row.tags?.length ?? 0) > 0;
    const mainCs = main ? getComputedStyle(main) : null;
    const mainRows = mainCs && mainCs.gridTemplateRows !== "none" ? mainCs.gridTemplateRows.trim().split(/\s+/).filter(Boolean) : [];
    const fallbackRowH = mainRows[0] || "";
    const targetRowH = probeRowH || fallbackRowH;
    const collapseRow2 = !!(main && mainCs && !targetHasLine && mainRows.length >= 2 && targetRowH);
    const mainBgChanged = !!(main && mainCs && probeBg && probeBg !== mainCs.backgroundColor);
    const nicons = main && !row.icon ? [...main.querySelectorAll<HTMLElement>(".nicon")] : [];
    // 起點：照現在的樣子寫死，等一下才有東西可以動畫
    for (const x of subs) Object.assign(x.style, { height: x.offsetHeight + "px", overflow: "hidden", boxSizing: "border-box" });
    for (const x of nicons) Object.assign(x.style, { width: x.offsetWidth + "px", overflow: "hidden" });
    const gapHost = copy?.querySelector<HTMLElement>(".slide") ?? copy;
    if (gapHost && subs.length) Object.assign(gapHost.style, { transition: `gap ${tr}`, gap: "0px" });
    if (main && mainCs) {
        Object.assign(main.style, { gridTemplateColumns: mainCs.gridTemplateColumns, paddingLeft: mainCs.paddingLeft });
        if (collapseRow2) Object.assign(main.style, { gridTemplateRows: mainRows.join(" "), rowGap: mainCs.rowGap, boxSizing: "border-box", height: main.offsetHeight + "px" });
        if (mainBgChanged) main.style.backgroundColor = mainCs.backgroundColor;
    }
    if (copy) copy.style.width = "100%";
    void g.offsetWidth;
    const sizing = ["width", "height", "left", "top"].map((p) => p + " " + tr).join(", ");
    const gx = Math.min(at.x - r.left, w - 24);
    g.style.transition = sizing + ", transform " + tr;
    Object.assign(g.style, { width: w + "px", height: h + "px", left: at.x - gx + "px", top: at.y - h / 2 + "px" });
    // 時間那一欄收起、淡出（字切在欄裡面，欄變窄時不會跑出卡片外）；名稱和小字往左靠
    for (const x of copy ? copy.querySelectorAll<HTMLElement>(".time, .end, .warncol") : []) Object.assign(x.style, { transition: `opacity ${tr}`, opacity: "0", overflow: "hidden", minWidth: "0", minHeight: "0", justifySelf: "stretch", textAlign: "right" });
    if (main) {
        const mainTrans = [`grid-template-columns ${tr}`, `padding ${tr}`];
        const mainTarget: Partial<CSSStyleDeclaration> = { gridTemplateColumns: "0px 0px minmax(0, 1fr)", paddingLeft: "14px" };
        if (collapseRow2) {
            mainTrans.push(`grid-template-rows ${tr}`, `row-gap ${tr}`, `height ${tr}`);
            mainTarget.gridTemplateRows = [targetRowH, ...mainRows.slice(1).map(() => "0px")].join(" ");
            mainTarget.rowGap = "0px";
            mainTarget.height = h + "px";
        }
        if (mainBgChanged) {
            mainTrans.push(`background-color ${tr}`);
            mainTarget.backgroundColor = probeBg;
        }
        mainTarget.transition = mainTrans.join(", ");
        Object.assign(main.style, mainTarget);
        for (const x of main.querySelectorAll<HTMLElement>(".name, .meta")) {
            const collapseMeta = collapseRow2 && x.classList.contains("meta");
            Object.assign(
                x.style,
                collapseMeta
                    ? { transition: `margin ${tr}, opacity ${tr}`, marginLeft: "0px", opacity: "0", overflow: "hidden", minHeight: "0" }
                    : { transition: `margin ${tr}`, marginLeft: "0px" },
            );
        }
        for (const x of nicons) {
            Object.assign(x.style, { transition: `width ${tr}, margin ${tr}, opacity ${tr}`, width: "0px", opacity: "0" });
            x.style.setProperty("margin-left", "0px", "important");
            x.style.setProperty("margin-right", "0px", "important");
        }
    }
    // 附屬行程的列收起
    for (const x of subs) Object.assign(x.style, { transition: `height ${tr}, padding ${tr}, opacity ${tr}`, height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: "0" });
    // 小字那行：景點池變種沒有的（例如「預定」標籤）收起，有的展開
    const line = main?.querySelector<HTMLElement>(".line");
    if (line) morphLine(line, { tags: (row.tags ?? []).map((t) => t.label), items: row.meta }, poolParts, tr);
    // 做完後換成真的景點池變種（看起來一樣）；已經放開（g 不在畫面上）就不用
    setTimeout(() => {
        if (!g.isConnected) return;
        g.replaceChildren();
        swap(mount(TripCard, { target: g, props: { key: "drag-ghost", row, phone, shell: true, actions: false } }));
    }, dur() + 30);
    return sizing;
}

// ---- 放下：先移過去，再沉下去 ----
//   分兩段（同一條曲線，總長和 --ease-time 一樣）：先移到新的卡片的位置（還是浮起來的大小和陰影，大小變成新的卡片的大小），再沉下去（縮回原本大小、陰影變小）。
//   新的卡片整張先藏起來（不只裡面的字，不然卡片的底色和陰影會先出現），沉好了才換成它
export function land(g: HTMLElement, dest: HTMLElement | null, r: DOMRect, phone: boolean) {
    if (dest) dest.style.visibility = "hidden";
    const top = parseFloat(g.style.top);
    const left = parseFloat(g.style.left);
    const sc = new DOMMatrix(getComputedStyle(g).transform).a || 1;
    const dx = r.left - left;
    const dy = r.top - top;
    const total = dur();
    const lifted = cssVar(phone ? "--card-lift" : "--card-float", "none");
    const from = { transform: getComputedStyle(g).transform, width: g.offsetWidth + "px", height: g.offsetHeight + "px", boxShadow: lifted };
    g.style.transition = "none";
    const anim = g.animate(
        [
            { ...from, easing: ease(), offset: 0 },
            { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sc})`, width: r.width + "px", height: r.height + "px", boxShadow: lifted, easing: ease(), offset: 0.5 },
            { transform: `translate3d(${dx}px, ${dy}px, 0) scale(1)`, width: r.width + "px", height: r.height + "px", boxShadow: cssVar("--card-shadow", "none"), offset: 1 },
        ],
        { duration: total, fill: "forwards" },
    );
    let finished = false;
    const done = () => {
        if (finished) return;
        finished = true;
        if (dest) dest.style.visibility = "";
        g.remove();
    };
    anim.onfinish = done;
    setTimeout(done, total + 300);
}

// ---- 放進行程表（景點池變種 → 行程卡）：新的卡片從浮起來的卡片的位置出來 ----
//   名稱和小字從浮起來的卡片上的位置，同步移到新的卡片上該在的位置（新的卡片整張移動，名稱對齊浮起來的卡片的名稱）
//   一開始只露出浮起來的卡片那麼大（從名稱左邊開始），然後向左伸出時間、向右填滿（新的卡片比較窄時，向右內縮）
//   附屬行程的列從 0 長出來；時間、+N 和小字的變化在移動後半（--ease-time 內完成）才出現
export function growIn(g: HTMLElement, dest: HTMLElement, rows: HTMLElement) {
    const tr = easeOf();
    const total = dur();
    const fade = Math.min(250, total);
    const delay = total - fade;
    const fadeTr = `${fade}ms var(--ease) ${delay}ms`;
    const subFadeTr = `${fade}ms var(--ease) ${Math.round(delay * 0.6)}ms`;
    // 附屬行程的列：先收成 0，等一下從 0 長出來；名稱的位置照收起來的樣子算
    const subs = [...dest.querySelectorAll<HTMLElement>(".row.wait")];
    const gap = parseFloat(dest.style.gap) || 0;
    const full = subs.map((r) => {
        const cs = getComputedStyle(r);
        return { h: r.offsetHeight, pt: cs.paddingTop, pb: cs.paddingBottom };
    });
    for (const r of subs) Object.assign(r.style, { transition: "none", boxSizing: "border-box", overflow: "hidden", height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: `-${gap}px`, opacity: "0" });
    const G = g.getBoundingClientRect();
    const R = rows.getBoundingClientRect();
    const gn = (g.querySelector<HTMLElement>(".ntext") ?? g).getBoundingClientRect();
    const dn = (dest.querySelector<HTMLElement>(".ntext") ?? dest).getBoundingClientRect();
    g.remove();
    const dx = gn.left - dn.left;
    const dy = gn.top - dn.top;
    // 一開始看得到的範圍（新的卡片上的座標）：名稱左邊開始，大小和浮起來的卡片名稱以後的部分一樣
    const visTop = dn.top - (gn.top - G.top);
    const left = Math.max(0, dn.left - R.left);
    const right = Math.max(0, R.right - (dn.left + (G.right - gn.left)));
    const top = Math.max(0, visTop - R.top);
    const bottom = Math.max(0, R.bottom - (visTop + G.height));
    const travel = rows.parentElement?.querySelector<HTMLElement>(".travelrow");
    // 小字那行：浮起來的卡片上沒有的段（例如「預定」）展開，新的卡片沒有的段收起（暫時複製進來，做完拿掉），和時間同時
    const destLine = dest.querySelector<HTMLElement>(".row:not(.wait) .line");
    const ghostLine = g.querySelector<HTMLElement>(".line");
    const metaTr = fadeTr;
    const temp: HTMLElement[] = [];
    let grown: HTMLElement[] = [];
    if (destLine && ghostLine) {
        const gp = partsOf(ghostLine);
        const want = { tags: gp.filter(isTag).map(textOf), items: gp.filter((c) => !isTag(c)).map(textOf) };
        const dp = partsOf(destLine);
        grown = dp.filter((c) => !(isTag(c) ? want.tags : want.items).includes(textOf(c)));
        const lg = parseFloat(getComputedStyle(destLine).columnGap) || 0;
        for (const f of gp) {
            if (dp.some((c) => isTag(c) === isTag(f) && textOf(c) === textOf(f))) continue;
            const n = f.cloneNode(true) as HTMLElement;
            n.removeAttribute("style");
            destLine.appendChild(n);
            temp.push(n);
        }
        for (const c of grown) expandPart(c, metaTr, lg);
        for (const n of temp) collapsePart(n, metaTr, lg);
    }
    // 浮起來的卡片上沒有的字：時間、+N（一邊淡入，一邊從名稱那邊往左伸出來）；上面的交通淡入
    const texts = [...dest.querySelectorAll<HTMLElement>(".row .time, .row .end, .row .warncol")];
    rows.style.transition = "none";
    rows.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    rows.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round 12px)`;
    for (const e of texts) Object.assign(e.style, { transition: "none", opacity: "0", transform: "translate3d(10px, 0, 0)" });
    if (travel) Object.assign(travel.style, { transition: "none", opacity: "0" });
    void rows.offsetWidth;
    rows.style.transition = `transform ${tr}, clip-path ${tr}`;
    rows.style.transform = "";
    rows.style.clipPath = "inset(0px 0px 0px 0px round 12px)";
    subs.forEach((r, i) => Object.assign(r.style, { transition: `height ${tr}, padding ${tr}, margin ${tr}, opacity ${subFadeTr}`, height: full[i].h + "px", paddingTop: full[i].pt, paddingBottom: full[i].pb, marginTop: "0px", opacity: "" }));
    for (const e of texts) Object.assign(e.style, { transition: `opacity ${fadeTr}, transform ${fadeTr}`, opacity: "", transform: "" });
    if (travel) Object.assign(travel.style, { transition: `opacity ${fadeTr}`, opacity: "" });
    setTimeout(() => {
        rows.style.transition = "";
        rows.style.clipPath = "";
        for (const e of [...texts, ...(travel ? [travel] : [])]) e.style.transition = "";
        for (const r of subs) Object.assign(r.style, { transition: "", height: "", paddingTop: "", paddingBottom: "", marginTop: "", overflow: "", boxSizing: "" });
        for (const c of grown) Object.assign(c.style, { transition: "", width: "", marginRight: "", opacity: "", overflow: "", whiteSpace: "", flex: "" });
        for (const n of temp) n.remove();
    }, total + 50);
}

// ---- 沒有地方放：浮起來的卡片回到原本的位置（看不到原本的位置時淡出）----
export function returnHome(g: HTMLElement, fade: boolean) {
    const tr = easeOf();
    Object.assign(g.style, { transition: `transform ${tr}, opacity ${tr}`, transform: "translate3d(0, 0, 0) scale(1)", opacity: fade ? "0" : "" });
    setTimeout(() => g.remove(), dur() + 50);
}

// ---- 手機側邊捷徑直接放開：浮起來的卡片縮進那個圖示或天數裡 ----
export function flyIntoDock(g: HTMLElement, rect: DOMRect) {
    if (reducedMotion()) {
        g.remove();
        return;
    }
    const cs = getComputedStyle(g);
    const fromTransform = cs.transform === "none" ? "translate3d(0, 0, 0)" : cs.transform;
    const fromOpacity = cs.opacity || "1";
    const gr = g.getBoundingClientRect();
    const dx = rect.left + rect.width / 2 - (gr.left + gr.width / 2);
    const dy = rect.top + rect.height / 2 - (gr.top + gr.height / 2);
    const m = new DOMMatrix(fromTransform);
    const total = Math.min(360, dur());
    Object.assign(g.style, { transition: "none", left: cs.left, top: cs.top, width: cs.width, height: cs.height });
    const anim = g.animate(
        [
            { transform: fromTransform, opacity: fromOpacity },
            { transform: `translate3d(${m.m41 + dx}px, ${m.m42 + dy}px, 0) scale(0.16)`, opacity: "0" },
        ],
        { duration: total, easing: ease(), fill: "forwards" },
    );
    let finished = false;
    const done = () => {
        if (finished) return;
        finished = true;
        g.remove();
    };
    anim.onfinish = done;
    setTimeout(done, total + 150);
}

// ---- 放下時選一個動畫 ----
//   景點池變種（沒有時間）放進行程表用 growIn；其他用 land（拖起的行程卡已經縮成景點池變種，放進景點池用 land 就好）
//   id：新的卡片的 data-drag-id；fallback：找不到新的卡片時滑到這裡
export function landInto(g: HTMLElement | null, id: string, phone: boolean, fallback?: DOMRect) {
    if (!g) return;
    const dest = [...document.querySelectorAll<HTMLElement>(`[data-drag-id="${CSS.escape(id)}"]`)].find(
        (el) => !el.closest(".off, .leaving, .block.hidden"),
    ) ?? null;
    if (dest) {
        const fromPool = !!g.querySelector(".row.notime");
        const rows = dest.closest<HTMLElement>(".rows");
        if (rows && fromPool) return growIn(g, dest, rows);
    }
    const r = dest?.getBoundingClientRect() ?? fallback;
    if (!r) return g.remove();
    land(g, dest, r, phone);
}

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function restoreLeavingSlots(node: HTMLElement) {
    for (const s of node.querySelectorAll<HTMLElement>("[data-leaving-slot]")) {
        s.removeAttribute("data-leaving-slot");
        s.setAttribute("data-drop-slot", "");
        s.style.visibility = "";
    }
}

function hideLeavingSlots(node: HTMLElement) {
    for (const s of node.querySelectorAll<HTMLElement>("[data-drop-slot]")) {
        s.removeAttribute("data-drop-slot");
        s.setAttribute("data-leaving-slot", "");
        s.style.visibility = "hidden";
    }
}

// ---- 手機換頁、換日期：水平左右滑動（沒有淡入淡出）----
//   dir：1 往後（從右進、往左出），-1 往前（從左進、往右出），0 不滑
export function slideIn(node: HTMLElement, dir: number) {
    node.classList.remove("leaving");
    node.style.top = "";
    if (node.classList.contains("day-pane")) node.classList.add("page-in");
    restoreLeavingSlots(node);
    if (!dir || reducedMotion()) return { duration: 0 };
    return {
        duration: easeTime(),
        easing: springEase,
        css: (_t: number, u: number) => `transform: translate3d(${u * dir * 100}%, 0, 0)`,
    };
}

export function slideOut(node: HTMLElement, opts: number | { dir: number; top?: number }) {
    const dir = typeof opts === "number" ? opts : opts.dir;
    const top = typeof opts === "number" ? 0 : (opts.top ?? 0);
    node.classList.add("leaving");
    node.classList.remove("page-in");
    node.style.top = top ? `${top}px` : "";
    hideLeavingSlots(node);
    if (!dir || reducedMotion()) return { duration: 0 };
    return {
        duration: easeTime(),
        easing: springOut,
        css: (_t: number, u: number) => `pointer-events: none; transform: translate3d(${-u * dir * 100}%, 0, 0)`,
    };
}

const slideAnims = new WeakMap<HTMLElement, { anim: Animation; token: number }>();
let slideToken = 0;

function cancelSlide(node: HTMLElement) {
    const cur = slideAnims.get(node);
    if (!cur) return;
    cur.token = -1;
    cur.anim.cancel();
    slideAnims.delete(node);
}

// 拖移中的景點池頁（keepPool 留在 DOM 裡）：切出去和切回來時用同一條曲線水平滑動
export function slideAway(node: HTMLElement, dir: number, top: number, onDone: () => void) {
    cancelSlide(node);
    node.classList.add("leaving");
    node.style.top = top ? `${top}px` : "";
    if (!dir || reducedMotion()) {
        node.classList.remove("leaving");
        node.style.top = "";
        onDone();
        return;
    }
    const token = ++slideToken;
    const total = dur();
    const anim = node.animate(
        [{ transform: "translate3d(0, 0, 0)" }, { transform: `translate3d(${-dir * 100}%, 0, 0)` }],
        { duration: total, easing: ease(), fill: "forwards" },
    );
    slideAnims.set(node, { anim, token });
    let finished = false;
    const done = () => {
        if (finished) return;
        finished = true;
        if (slideAnims.get(node)?.token !== token) return;
        slideAnims.delete(node);
        onDone();
        anim.cancel();
        node.classList.remove("leaving");
        node.style.top = "";
    };
    anim.onfinish = done;
    setTimeout(done, total + 100);
}

export function slideBack(node: HTMLElement, dir: number) {
    cancelSlide(node);
    node.classList.remove("leaving", "off");
    node.style.top = "";
    if (!dir || reducedMotion()) return;
    const token = ++slideToken;
    const anim = node.animate(
        [{ transform: `translate3d(${dir * 100}%, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        { duration: dur(), easing: ease() },
    );
    slideAnims.set(node, { anim, token });
    anim.onfinish = () => {
        if (slideAnims.get(node)?.token === token) slideAnims.delete(node);
    };
}

// ---- 刪除行程：前後兩段交通時間融合 ----
//   B（被刪）收起時，C（後一個行程）以 reflow 向上遞補，原本接在 A-B（t1）與 B-C（t2）之間的兩段交通時間
//   跟著匯聚、淡出柔化並融合成新的 A-C 交通時間（tNew）；連接 A 與移動中 C 的垂直虛線保持連續不斷開。
type Box = { left: number; top: number; width: number; height: number };

const activeMerges = new WeakMap<HTMLElement, () => void>();

// 讀取不受 flip（animate:reflow）transform 影響的最終排版座標
function layoutPos(el: HTMLElement, root: HTMLElement): Box {
    let left = 0;
    let top = 0;
    let cur: HTMLElement | null = el;
    while (cur && cur !== root) {
        left += cur.offsetLeft;
        top += cur.offsetTop;
        const op = cur.offsetParent as HTMLElement | null;
        if (!op || (op !== root && !root.contains(op))) break;
        if (op !== root) {
            left += op.clientLeft;
            top += op.clientTop;
        }
        cur = op;
    }
    return { left, top, width: el.offsetWidth, height: el.offsetHeight };
}

function relRect(el: HTMLElement, root: HTMLElement, rootR: DOMRect): Box {
    const r = el.getBoundingClientRect();
    return {
        left: r.left - rootR.left - root.clientLeft,
        top: r.top - rootR.top - root.clientTop,
        width: r.width,
        height: r.height,
    };
}

// 複製交通列以保留圖示與文字對齊，並隱藏自身左框線改由統一的 bridge 畫出連續虛線
function cloneTravel(el: HTMLElement, keepBorder = false) {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.classList.remove("can");
    if ("tabIndex" in copy) copy.tabIndex = -1;
    copy.setAttribute("aria-hidden", "true");
    Object.assign(copy.style, {
        margin: "0",
        pointerEvents: "none",
        width: "100%",
        height: "100%",
        ...(keepBorder ? {} : { borderLeftColor: "transparent" }),
    });
    return copy;
}

export function deleteWithMerge(di: number, id: string, mutate: () => void) {
    if (reducedMotion()) {
        mutate();
        return;
    }
    const esc = CSS.escape(id);
    const list = [...document.querySelectorAll<HTMLElement>(`[data-day="${di}"]`)].find(
        (el) => !el.closest(".leaving, .off") && !!el.querySelector(`[data-drag-id="${esc}"]`),
    );
    const cardEl = list?.querySelector<HTMLElement>(`[data-drag-id="${esc}"]`);
    const blockB = cardEl?.closest<HTMLElement>(".block");
    const wrapB = blockB?.parentElement;
    if (!list || !blockB || !wrapB || wrapB.parentElement !== list) {
        mutate();
        return;
    }

    activeMerges.get(list)?.();
    if (getComputedStyle(list).position === "static") list.style.position = "relative";

    let nextWrap = wrapB.nextElementSibling as HTMLElement | null;
    let blockC: HTMLElement | null = null;
    while (nextWrap) {
        const cand = nextWrap.querySelector<HTMLElement>(":scope > .block:not(.hidden):not(.slotblock)");
        if (cand) {
            blockC = cand;
            break;
        }
        nextWrap = nextWrap.nextElementSibling as HTMLElement | null;
    }

    const listR = list.getBoundingClientRect();
    const rowsB = blockB.querySelector<HTMLElement>(".rows");
    const rowsBR = rowsB ? relRect(rowsB, list, listR) : null;
    const rowsBClone = rowsB ? (rowsB.cloneNode(true) as HTMLElement) : null;
    if (rowsBClone) {
        for (const el of rowsBClone.querySelectorAll("[data-drag-id]")) el.removeAttribute("data-drag-id");
        for (const el of rowsBClone.querySelectorAll(".cact")) el.remove();
    }

    const t1El = blockB.querySelector<HTMLElement>(".travelrow .travel");
    const t1Has = !!(t1El && t1El.children.length > 0);
    const t1Op = t1El ? parseFloat(getComputedStyle(t1El).opacity) || 1 : 1;
    const t1Text = t1El ? (t1El.textContent ?? "").replace(/\s+/g, " ").trim() : "";
    const t1R = t1El ? relRect(t1El, list, listR) : null;
    const t1Clone = t1El ? cloneTravel(t1El, !blockC) : null;

    const t2El = blockC?.querySelector<HTMLElement>(".travelrow .travel") ?? null;
    const t2Has = !!(t2El && t2El.children.length > 0);
    const t2Op = t2El ? parseFloat(getComputedStyle(t2El).opacity) || 1 : 1;
    const t2Text = t2El ? (t2El.textContent ?? "").replace(/\s+/g, " ").trim() : "";
    const t2R = t2El ? relRect(t2El, list, listR) : null;
    const blockCR = blockC ? relRect(blockC, list, listR) : null;

    flushSync(() => {
        mutate();
    });

    const connectedC = blockC && blockC.isConnected ? blockC : null;
    const blockCFinal = connectedC ? layoutPos(connectedC, list) : null;
    const tNewEl = connectedC?.querySelector<HTMLElement>(".travelrow .travel") ?? null;
    const tNewR = tNewEl ? layoutPos(tNewEl, list) : null;
    const tNewHas = !!(tNewEl && tNewEl.children.length > 0);
    const tNewText = tNewEl ? (tNewEl.textContent ?? "").replace(/\s+/g, " ").trim() : "";
    const tNewKept = connectedC?.querySelector<HTMLElement>(".travelrow .kept") ?? null;

    const t2Clone = t2El ? cloneTravel(t2El, !tNewEl) : null;

    const total = dur();
    const springEaseName = ease();
    const collapseDur = Math.round(total * 0.58);

    const overlay = document.createElement("div");
    overlay.setAttribute("data-travel-merge", "");
    Object.assign(overlay.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
        overflow: "visible",
    });
    list.appendChild(overlay);

    const anims: Animation[] = [];
    const tNewTargets: HTMLElement[] = [];

    // 1. 連續虛線（bridge）：從 A 的底部（或新交通頂端）一路連到正在往上移動的 C 卡片頂緣
    const refT = t1R ?? tNewR ?? t2R;
    if (connectedC && tNewEl && tNewR && refT) {
        const bridgeTop = t1R ? t1R.top : tNewR.top;
        const startBottom = t2R ? t2R.top + t2R.height : (blockCR?.top ?? tNewR.top + tNewR.height);
        const startH = Math.max(0, startBottom - bridgeTop);
        const endH = Math.max(0, tNewR.top + tNewR.height - bridgeTop);
        const bridge = document.createElement("div");
        bridge.setAttribute("data-merge-bridge", "");
        Object.assign(bridge.style, {
            position: "absolute",
            left: `${refT.left}px`,
            top: `${bridgeTop}px`,
            width: "2px",
            height: `${startH}px`,
            borderLeft: "2px dotted var(--sep)",
            boxSizing: "border-box",
            zIndex: "1",
        });
        overlay.appendChild(bridge);
        tNewEl.style.borderLeftColor = "transparent";
        anims.push(
            bridge.animate(
                [{ height: `${startH}px` }, { height: `${endH}px` }],
                { duration: total, easing: springEaseName, fill: "forwards" },
            ),
        );
    }

    // 2. 被刪除的卡片 B：快速向上收起高度，避免與向上遞補的 C 重疊
    if (rowsBClone && rowsBR) {
        Object.assign(rowsBClone.style, {
            position: "absolute",
            left: `${rowsBR.left}px`,
            top: `${rowsBR.top}px`,
            width: `${rowsBR.width}px`,
            height: `${rowsBR.height}px`,
            boxSizing: "border-box",
            overflow: "hidden",
            zIndex: "2",
            pointerEvents: "none",
        });
        overlay.appendChild(rowsBClone);
        anims.push(
            rowsBClone.animate(
                [
                    { height: `${rowsBR.height}px`, opacity: 1 },
                    { height: "0px", opacity: 0 },
                ],
                { duration: collapseDur, easing: springEaseName, fill: "forwards" },
            ),
        );
    }

    // 相同地點相鄰時只需維持原本那段交通文字，不用重複淡出再淡入
    const keepT1 = !t2Has && t1Has && tNewHas && t1Text === tNewText;
    const keepT2 = !t1Has && t2Has && tNewHas && t2Text === tNewText;
    const mergeY = tNewR ? tNewR.top + tNewR.height / 2 : t1R ? t1R.top + t1R.height / 2 : 0;

    // 3. 上方交通 t1：若後面還有 C，微向下迎接後收向匯合中點並柔化；若沒有 C，直接隨虛線收起
    if (t1Clone && t1R) {
        const t1Wrap = document.createElement("div");
        t1Wrap.setAttribute("data-merge-t1", "");
        Object.assign(t1Wrap.style, {
            position: "absolute",
            left: `${t1R.left}px`,
            top: `${t1R.top}px`,
            width: `${t1R.width}px`,
            height: `${t1R.height}px`,
            overflow: "hidden",
            transformOrigin: "18px center",
            zIndex: "3",
        });
        t1Wrap.appendChild(t1Clone);
        overlay.appendChild(t1Wrap);

        if (!connectedC) {
            anims.push(
                t1Wrap.animate(
                    [
                        { height: `${t1R.height}px`, opacity: t1Op },
                        { height: "0px", opacity: 0 },
                    ],
                    { duration: collapseDur, easing: springEaseName, fill: "forwards" },
                ),
            );
        } else if (t1Has) {
            if (keepT1) {
                anims.push(
                    t1Wrap.animate(
                        [
                            { opacity: t1Op, offset: 0 },
                            { opacity: t1Op, offset: 0.55 },
                            { opacity: 0, offset: 0.85 },
                            { opacity: 0, offset: 1 },
                        ],
                        { duration: total, fill: "forwards" },
                    ),
                );
            } else {
                const t1MidY = t1R.top + t1R.height / 2;
                const toMergeY = mergeY - t1MidY;
                anims.push(
                    t1Wrap.animate(
                        [
                            { transform: "translate3d(0, 0, 0) scale(1)", opacity: t1Op, filter: "blur(0px)", easing: springEaseName, offset: 0 },
                            { transform: "translate3d(0, 5px, 0) scale(1)", opacity: t1Op, filter: "blur(0px)", easing: springEaseName, offset: 0.24 },
                            { transform: `translate3d(0, ${toMergeY}px, 0) scale(0.88)`, opacity: 0, filter: "blur(3px)", offset: 0.62 },
                            { transform: `translate3d(0, ${toMergeY}px, 0) scale(0.88)`, opacity: 0, filter: "blur(3px)", offset: 1 },
                        ],
                        { duration: total, fill: "forwards" },
                    ),
                );
            }
        }
    }

    // 4. 下方交通 t2：隨 C 同步向上滑行，接近匯合點後柔化融入
    if (t2Clone && t2R && t2Has && !keepT2) {
        const t2Carrier = document.createElement("div");
        t2Carrier.setAttribute("data-merge-t2", "");
        Object.assign(t2Carrier.style, {
            position: "absolute",
            left: `${t2R.left}px`,
            top: `${t2R.top}px`,
            width: `${t2R.width}px`,
            height: `${t2R.height}px`,
            zIndex: "3",
        });
        const t2Inner = document.createElement("div");
        Object.assign(t2Inner.style, {
            width: "100%",
            height: "100%",
            transformOrigin: "18px center",
        });
        t2Inner.appendChild(t2Clone);
        t2Carrier.appendChild(t2Inner);
        overlay.appendChild(t2Carrier);

        const dyC = blockCFinal && blockCR ? blockCFinal.top - blockCR.top : 0;
        const dy2 = tNewR ? mergeY - (t2R.top + t2R.height / 2) : dyC;
        anims.push(
            t2Carrier.animate(
                [{ transform: "translate3d(0, 0, 0)" }, { transform: `translate3d(0, ${dy2}px, 0)` }],
                { duration: total, easing: springEaseName, fill: "forwards" },
            ),
        );
        if (!tNewEl) {
            anims.push(
                t2Inner.animate(
                    [
                        { transform: "scale(1)", opacity: t2Op, filter: "blur(0px)", offset: 0 },
                        { transform: "scale(1)", opacity: t2Op, filter: "blur(0px)", offset: 0.15 },
                        { transform: "scale(0.88)", opacity: 0, filter: "blur(3px)", offset: 0.6 },
                        { transform: "scale(0.88)", opacity: 0, filter: "blur(3px)", offset: 1 },
                    ],
                    { duration: total, fill: "forwards" },
                ),
            );
        } else {
            anims.push(
                t2Inner.animate(
                    [
                        { transform: "scale(1)", opacity: t2Op, filter: "blur(0px)", offset: 0 },
                        { transform: "scale(1)", opacity: t2Op, filter: "blur(0px)", offset: 0.24 },
                        { transform: "scale(0.88)", opacity: 0, filter: "blur(3px)", offset: 0.62 },
                        { transform: "scale(0.88)", opacity: 0, filter: "blur(3px)", offset: 1 },
                    ],
                    { duration: total, fill: "forwards" },
                ),
            );
        }
    }

    // 5. 新的交通時間（tNew 與保留提示 .kept）：從匯合點浮現
    if (tNewEl && (tNewHas || tNewKept) && !keepT2) {
        if (tNewHas) tNewTargets.push(...([...tNewEl.children] as HTMLElement[]));
        if (tNewKept) tNewTargets.push(tNewKept);
        const tIn0 = keepT1 ? 0.5 : 0.34;
        const tIn1 = keepT1 ? 0.85 : 0.88;
        for (const el of tNewTargets) {
            el.style.transformOrigin = "left center";
            anims.push(
                el.animate(
                    [
                        { opacity: 0, transform: keepT1 ? "scale(1)" : "scale(0.86)", filter: keepT1 ? "blur(0px)" : "blur(3px)", offset: 0 },
                        { opacity: 0, transform: keepT1 ? "scale(1)" : "scale(0.86)", filter: keepT1 ? "blur(0px)" : "blur(3px)", easing: springEaseName, offset: tIn0 },
                        { opacity: 1, transform: "scale(1)", filter: "blur(0px)", offset: tIn1 },
                        { opacity: 1, transform: "scale(1)", filter: "blur(0px)", offset: 1 },
                    ],
                    { duration: total, fill: "forwards" },
                ),
            );
        }
    }

    let cleaned = false;
    let timer = 0;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearTimeout(timer);
        for (const a of anims) a.cancel();
        if (tNewEl) tNewEl.style.borderLeftColor = "";
        for (const el of tNewTargets) el.style.transformOrigin = "";
        overlay.remove();
        if (activeMerges.get(list) === cleanup) activeMerges.delete(list);
    };
    activeMerges.set(list, cleanup);
    timer = window.setTimeout(cleanup, total + 60);
}
