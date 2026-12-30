// 旅攜歸卡片專屬的拖移與刪除融合動畫（基礎通用動畫在 @toolbox/shared/ui/motion）：
//   liftScale       拖起來的卡片放大多少
//   shrinkToPool    拖起行程卡：浮起來的卡片變成景點池變種（時間收起、附屬行程收起、小字變化、卡片變形，同時）
//   land            放下：直接沿同一條曲線滑進新的位置（和 growIn 一致，不另外做沉下去的效果）
//   growIn          放進行程表（景點池變種 → 行程卡）：名稱對齊、向左伸出時間、向右填滿；附屬行程長出來、時間淡入
//   returnHome      沒有地方放：浮起來的卡片回到原本的位置
//   landAfterJump   手機側邊捷徑直接放開：先換到那一天或景點池，新頁滑好後（需要時先捲到新的卡片）浮起來的卡片再落進去
//   landInto        放下時選一個：growIn 或 land
//   reveal          放的位置在捲動區塊外面時捲進來（行程資訊的子行程、備案固定加在最後面）
//   shift           列表裡高度會變的項目讓開（行程資訊的區塊）
//   deleteWithMerge 刪除行程：卡片收起時後一個行程向上遞補，前後兩段交通時間往中間融合並更新為新的交通時間
import { flushSync, mount, unmount } from "svelte";
import { flushMetaLines } from "@toolbox/shared/ui";
import { FAST_MS, MOVE_MS as SHARED_MOVE_MS, SLIDE_IN_MS, SMOOTH_OUT, cssVar, reducedMotion, smoothOut } from "@toolbox/shared/ui/motion";
import TripCard from "../../components/composite/TripCard.svelte";
import type { Row } from "../timeline";

export * from "@toolbox/shared/ui/motion";

// 拖移、放下、刪除和列表排序（reflow）同時播放：都用同一條曲線（SMOOTH_OUT）和同樣的時間（MOVE_MS），卡片才不會錯開
const MOVE_MS = SHARED_MOVE_MS;
const MOVE = `${MOVE_MS}ms ${SMOOTH_OUT}`;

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
    flushMetaLines();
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
    const gx = Math.min(at.x - r.left, w - 24);
    if (reducedMotion()) {
        Object.assign(g.style, { transition: "none", width: w + "px", height: h + "px", left: at.x - gx + "px", top: at.y - h / 2 + "px" });
        g.replaceChildren();
        swap(mount(TripCard, { target: g, props: { key: "drag-ghost", row, phone, shell: true, actions: false } }));
        return "none";
    }
    const tr = MOVE;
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
    g.style.transition = sizing + ", transform " + tr;
    Object.assign(g.style, { width: w + "px", height: h + "px", left: at.x - gx + "px", top: at.y - h / 2 + "px" });
    // 時間那一欄收起、淡出（字切在欄裡面，欄變窄時不會跑出卡片外）；名稱和小字往左靠
    for (const x of copy ? copy.querySelectorAll<HTMLElement>(".time, .end, .warncol") : []) Object.assign(x.style, { transition: `opacity ${tr}`, opacity: "0", overflow: "hidden", minWidth: "0", minHeight: "0", justifySelf: "stretch", textAlign: "right" });
    if (main) {
        const mainTrans = [`grid-template-columns ${tr}`, `padding ${tr}`];
        const mainTarget: Partial<CSSStyleDeclaration> = { gridTemplateColumns: "0px 0px minmax(0, 1fr)", paddingLeft: "12px" };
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
        if (!g.isConnected || g.dataset.landing) return;
        g.replaceChildren();
        swap(mount(TripCard, { target: g, props: { key: "drag-ghost", row, phone, shell: true, actions: false } }));
    }, MOVE_MS + 30);
    return sizing;
}

// ---- 放下：直接以同一條曲線滑進新的位置（和放進行程表一樣，不做額外的沉下去效果）----
//   新的卡片先藏起來，浮起來的卡片以正常大小與一般陰影直接對齊名稱位置滑進去，滑好才顯示新的卡片
export function land(g: HTMLElement, dest: HTMLElement | null, r: DOMRect, _phone: boolean) {
    g.dataset.landing = "1";
    if (reducedMotion()) {
        g.remove();
        return;
    }
    const gr = g.getBoundingClientRect();
    const gn = g.querySelector<HTMLElement>(".ntext")?.getBoundingClientRect() ?? null;
    const dn = dest?.querySelector<HTMLElement>(".ntext")?.getBoundingClientRect() ?? null;
    // 放進沒有卡片的清單（行程資訊的子行程、備案）：移動時卡片的底色和陰影淡出，到的時候只剩文字
    const plain = !!dest?.querySelector(":scope > .row.plain");
    if (dest && (plain || !g.querySelector(".row.notime"))) {
        const clone = dest.cloneNode(true) as HTMLElement;
        clone.removeAttribute("data-drag-id");
        clone.removeAttribute("data-land-id");
        for (const x of clone.querySelectorAll(".ra, .cact")) x.remove();
        clone.style.visibility = "";
        g.replaceChildren(clone);
    }
    if (dest) dest.style.visibility = "hidden";
    const startLeft = gn && dn ? gn.left - (dn.left - r.left) : gr.left + (gr.width - r.width) / 2;
    const startTop = gn && dn ? gn.top - (dn.top - r.top) : gr.top + (gr.height - r.height) / 2;
    const dx = r.left - startLeft;
    const dy = r.top - startTop;
    const total = MOVE_MS;
    Object.assign(g.style, {
        transition: "none",
        left: startLeft + "px",
        top: startTop + "px",
        width: r.width + "px",
        height: r.height + "px",
        transform: "translate3d(0, 0, 0)",
        boxShadow: cssVar("--card-shadow", "none"),
        opacity: "1",
    });
    const card = getComputedStyle(g);
    const anim = g.animate(
        [
            { transform: "translate3d(0, 0, 0)", ...(plain ? { backgroundColor: card.backgroundColor, boxShadow: card.boxShadow } : {}) },
            { transform: `translate3d(${dx}px, ${dy}px, 0)`, ...(plain ? { backgroundColor: "transparent", boxShadow: "none" } : {}) },
        ],
        { duration: total, easing: SMOOTH_OUT, fill: "forwards" },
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

// ---- 高度會變的項目讓開（animate:shift）：和 reflow 一樣從原本的位置滑到新的位置，但不縮放（reflow 會照高度的變化壓縮裡面的字）----
export function shift(_node: Element, { from, to }: { from: DOMRect; to: DOMRect }) {
    const dy = from.top - to.top;
    if (reducedMotion() || !from.height || !to.height || Math.abs(dy) < 0.5) return { duration: 0 };
    return { duration: MOVE_MS, easing: smoothOut, css: (_t: number, u: number) => `transform: translate3d(0, ${dy * u}px, 0)` };
}

// ---- 放的位置捲進畫面（use:reveal）----
//   只捲到剛好看得到，滑鼠還是在同一個區塊上，不會因為捲動換到別的列表
export function reveal(node: HTMLElement) {
    node.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "instant" : "smooth" });
}

const activeGrowIns = new WeakMap<HTMLElement, () => void>();

// 中斷並立即收尾指定卡片（或其外層 .rows）正在進行的 growIn，清除殘留的 clip-path、內聯尺寸與暫時複製的節點
export function cancelGrowIn(el: Element | null | undefined) {
    const rows = el?.closest<HTMLElement>(".rows");
    if (rows) activeGrowIns.get(rows)?.();
}

// 檢查浮起來的卡片範圍是否超出目標元素任一會裁切的祖先容器（避免在欄位外放開時動畫被截斷）
function isClipped(G: DOMRect, el: HTMLElement): boolean {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        const cs = getComputedStyle(p);
        const clipX = /^(hidden|auto|scroll|clip)$/.test(cs.overflowX);
        const clipY = /^(hidden|auto|scroll|clip)$/.test(cs.overflowY);
        if (!clipX && !clipY) continue;
        const pr = p.getBoundingClientRect();
        if (clipX && (G.left < pr.left - 1 || G.right > pr.right + 1)) return true;
        if (clipY && (G.top < pr.top - 1 || G.bottom > pr.bottom + 1)) return true;
    }
    return false;
}

// 依照從目標往根節點的子節點索引路徑，在複製的 DOM 樹裡找到對應節點
function cloneDescendant(root: HTMLElement, target: HTMLElement, cloneRoot: HTMLElement): HTMLElement {
    const indices: number[] = [];
    for (let cur: HTMLElement | null = target; cur && cur !== root; cur = cur.parentElement) {
        const parent = cur.parentElement;
        if (!parent) break;
        indices.push([...parent.children].indexOf(cur));
    }
    let out: HTMLElement = cloneRoot;
    for (let i = indices.length - 1; i >= 0; i--) {
        const next = out.children[indices[i]] as HTMLElement | undefined;
        if (!next) break;
        out = next;
    }
    return out;
}

// ---- 放進行程表（景點池變種 → 行程卡）：新的卡片從浮起來的卡片的位置出來 ----
//   名稱和小字從浮起來的卡片上的位置，同步移到新的卡片上該在的位置（新的卡片整張移動，名稱對齊浮起來的卡片的名稱）
//   一開始只露出浮起來的卡片那麼大（從名稱左邊開始），然後向左伸出時間、向右填滿（新的卡片比較窄時，向右內縮）
//   附屬行程的列從 0 長出來；時間、+N 和小字的變化在移動後半（MOVE_MS 內完成）才出現
export function growIn(g: HTMLElement, dest: HTMLElement, rows: HTMLElement) {
    activeGrowIns.get(rows)?.();
    flushMetaLines();
    if (reducedMotion()) {
        g.remove();
        return;
    }
    const tr = MOVE;
    const total = MOVE_MS;
    const fade = Math.min(FAST_MS, total);
    const delay = total - fade;
    const fadeTr = `${fade}ms ${SMOOTH_OUT} ${delay}ms`;
    const subFadeTr = `${fade}ms ${SMOOTH_OUT} ${Math.round(delay * 0.6)}ms`;
    const G = g.getBoundingClientRect();
    const gn = (g.querySelector<HTMLElement>(".ntext") ?? g).getBoundingClientRect();
    const clipped = isClipped(G, rows);
    let animRows = rows;
    let animDest = dest;
    let fly: HTMLElement | null = null;
    if (clipped) {
        let R0 = rows.getBoundingClientRect();
        for (let p = rows.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
            if (!/^(auto|scroll)$/.test(getComputedStyle(p).overflowY)) continue;
            const sr = p.getBoundingClientRect();
            if (R0.bottom <= sr.top || R0.top >= sr.bottom) {
                rows.scrollIntoView({ block: "nearest", behavior: "instant" });
                R0 = rows.getBoundingClientRect();
            }
            break;
        }
        const rcs = getComputedStyle(rows);
        fly = rows.cloneNode(true) as HTMLElement;
        const flyDest = cloneDescendant(rows, dest, fly);
        fly.removeAttribute("data-drag-id");
        fly.removeAttribute("data-land-id");
        for (const el of fly.querySelectorAll("[data-drag-id], [data-land-id]")) {
            el.removeAttribute("data-drag-id");
            el.removeAttribute("data-land-id");
        }
        for (const el of fly.querySelectorAll(".ra, .cact")) el.remove();
        fly.setAttribute("aria-hidden", "true");
        Object.assign(fly.style, {
            position: "fixed",
            left: R0.left + "px",
            top: R0.top + "px",
            width: R0.width + "px",
            margin: "0",
            zIndex: "60",
            pointerEvents: "none",
            color: rcs.color,
            fontSize: rcs.fontSize,
            lineHeight: rcs.lineHeight,
            fontFamily: rcs.fontFamily,
        });
        (rows.closest<HTMLElement>(".phone") ?? document.body).appendChild(fly);
        rows.style.visibility = "hidden";
        animRows = fly;
        animDest = flyDest;
    }
    // 附屬行程的列：先收成 0，等一下從 0 長出來；名稱的位置照收起來的樣子算
    const subs = [...animDest.querySelectorAll<HTMLElement>(".row.wait")];
    const gap = parseFloat(animDest.style.gap) || 0;
    const full = subs.map((r) => {
        const cs = getComputedStyle(r);
        return { h: r.offsetHeight, pt: cs.paddingTop, pb: cs.paddingBottom };
    });
    for (const r of subs) Object.assign(r.style, { transition: "none", boxSizing: "border-box", overflow: "hidden", height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: `-${gap}px`, opacity: "0" });
    const R = animRows.getBoundingClientRect();
    const dn = (animDest.querySelector<HTMLElement>(".ntext") ?? animDest).getBoundingClientRect();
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
    const destLine = animDest.querySelector<HTMLElement>(".row:not(.wait) .line");
    const ghostLine = g.querySelector<HTMLElement>(".row:not(.wait) .line") ?? g.querySelector<HTMLElement>(".line");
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
    const texts = [...animDest.querySelectorAll<HTMLElement>(".row .time, .row .end, .row .warncol")];
    animRows.style.transition = "none";
    animRows.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    animRows.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round 12px)`;
    for (const e of texts) Object.assign(e.style, { transition: "none", opacity: "0", transform: "translate3d(8px, 0, 0)" });
    if (travel) Object.assign(travel.style, { transition: "none", opacity: "0" });
    void animRows.offsetWidth;
    animRows.style.transition = `transform ${tr}, clip-path ${tr}`;
    animRows.style.transform = "";
    animRows.style.clipPath = "inset(0px 0px 0px 0px round 12px)";
    subs.forEach((r, i) => Object.assign(r.style, { transition: `height ${tr}, padding ${tr}, margin ${tr}, opacity ${subFadeTr}`, height: full[i].h + "px", paddingTop: full[i].pt, paddingBottom: full[i].pb, marginTop: "0px", opacity: "" }));
    for (const e of texts) Object.assign(e.style, { transition: `opacity ${fadeTr}, transform ${fadeTr}`, opacity: "", transform: "" });
    if (travel) Object.assign(travel.style, { transition: `opacity ${fadeTr}`, opacity: "" });
    let cleaned = false;
    let timer = 0;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearTimeout(timer);
        if (fly) {
            rows.style.visibility = "";
            fly.remove();
        } else {
            animRows.style.transition = "";
            animRows.style.transform = "";
            animRows.style.clipPath = "";
            for (const e of texts) Object.assign(e.style, { transition: "", opacity: "", transform: "" });
            for (const r of subs) Object.assign(r.style, { transition: "", height: "", paddingTop: "", paddingBottom: "", marginTop: "", opacity: "", overflow: "", boxSizing: "" });
            for (const c of grown) Object.assign(c.style, { transition: "", width: "", marginRight: "", opacity: "", overflow: "", whiteSpace: "", flex: "" });
            for (const n of temp) n.remove();
        }
        if (travel) Object.assign(travel.style, { transition: "", opacity: "" });
        if (activeGrowIns.get(rows) === cleanup) activeGrowIns.delete(rows);
    };
    activeGrowIns.set(rows, cleanup);
    timer = window.setTimeout(cleanup, total + 50);
}

// ---- 沒有地方放：浮起來的卡片回到原本的位置（看不到原本的位置時淡出）----
export function returnHome(g: HTMLElement, fade: boolean) {
    g.dataset.landing = "1";
    if (reducedMotion()) {
        g.remove();
        return;
    }
    const tr = MOVE;
    Object.assign(g.style, { transition: `transform ${tr}, opacity ${tr}`, transform: "translate3d(0, 0, 0) scale(1)", opacity: fade ? "0" : "" });
    setTimeout(() => g.remove(), MOVE_MS + 50);
}

// ---- 手機側邊捷徑直接放開：呼叫前資料已經改好、頁面已經換到那一天或景點池（新頁正在滑進來） ----
//   浮起來的卡片先停在手指放開的位置，新的卡片先藏起來；新頁滑好後，新的卡片不在畫面裡就先捲過去，再用 landInto 落進新的卡片
//   可以看到的範圍：上面扣掉頂欄和日期列，下面扣掉懸浮的分頁列
const JUMP_TOP = 150;
const JUMP_BOTTOM = 120;
export function landAfterJump(g: HTMLElement, id: string, phone: boolean) {
    // 已經放開：縮成景點池變種的動畫照樣做完，但不再換成真的元件（放開後就沒有人負責卸載它）
    g.dataset.landing = "1";
    const find = () =>
        [...document.querySelectorAll<HTMLElement>(`[data-drag-id="${CSS.escape(id)}"]`)].find((el) => !el.closest(".off, .leaving, .block.hidden")) ?? null;
    let hidden: HTMLElement | null = null;
    const hide = () => {
        const d = find();
        if (!d) return;
        hidden = d.closest<HTMLElement>(".block") ?? d;
        hidden.style.visibility = "hidden";
    };
    const go = () => {
        if (hidden) hidden.style.visibility = "";
        landInto(g, id, phone);
    };
    if (reducedMotion()) {
        go();
        return;
    }
    hide();
    window.setTimeout(() => {
        if (!g.isConnected) {
            if (hidden) hidden.style.visibility = "";
            return;
        }
        if (!hidden) hide();
        const d = find();
        if (!d) return go();
        const r = d.getBoundingClientRect();
        const bottom = innerHeight - JUMP_BOTTOM;
        if (r.top >= JUMP_TOP && r.bottom <= bottom) return go();
        const maxY = Math.max(0, document.documentElement.scrollHeight - innerHeight);
        const want = scrollY + r.top - Math.max(JUMP_TOP, (JUMP_TOP + bottom - r.height) / 2);
        const y = Math.min(maxY, Math.max(0, want));
        if (Math.abs(y - scrollY) < 2) return go();
        let done = false;
        const fin = () => {
            if (done) return;
            done = true;
            removeEventListener("scrollend", fin);
            go();
        };
        addEventListener("scrollend", fin, { once: true });
        scrollTo({ top: y, behavior: "smooth" });
        window.setTimeout(fin, 500);
    }, SLIDE_IN_MS + 90);
}

// ---- 放下時選一個動畫 ----
//   放進行程表用 growIn；放進景點池（或其他卡片）用單段滑動的 land
//   先取消 dest 本身與其列表項容器正在跑的 animate:reflow，避免原本就在列表裡的卡片（例如行程卡拖回景點池）量到舊位置而錯位
export function landInto(g: HTMLElement | null, id: string, phone: boolean, fallback?: DOMRect) {
    if (!g) return;
    const key = CSS.escape(id);
    const dest = [...document.querySelectorAll<HTMLElement>(`[data-drag-id="${key}"], [data-land-id="${key}"]`)].find(
        (el) => !el.closest(".off, .leaving, .block.hidden"),
    ) ?? null;
    if (dest) {
        // 固定加在最後面的列表：還在捲過去時就放開，先捲到新的卡片再量位置
        if (dest.dataset.landId) dest.scrollIntoView({ block: "nearest", behavior: "instant" });
        for (let p: HTMLElement | null = dest; p && !p.matches(".placelist, .col, .column, .daylist, .dayblock, .detail"); p = p.parentElement) {
            for (const a of p.getAnimations()) a.cancel();
        }
        const rows = dest.closest<HTMLElement>(".rows");
        if (rows) return growIn(g, dest, rows);
    }
    const r = dest?.getBoundingClientRect() ?? fallback;
    if (!r) return g.remove();
    land(g, dest, r, phone);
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

// 每一段淡入淡出的時間點（offset）配合 SMOOTH_OUT：卡片走到定位附近時，兩段舊的交通淡出、新的淡入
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

    cancelGrowIn(blockB.querySelector(".rows"));
    if (blockC) cancelGrowIn(blockC.querySelector(".rows"));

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
    flushMetaLines();

    const connectedC = blockC && blockC.isConnected ? blockC : null;
    const blockCFinal = connectedC ? layoutPos(connectedC, list) : null;
    const tNewEl = connectedC?.querySelector<HTMLElement>(".travelrow .travel") ?? null;
    const tNewR = tNewEl ? layoutPos(tNewEl, list) : null;
    const tNewHas = !!(tNewEl && tNewEl.children.length > 0);
    const tNewText = tNewEl ? (tNewEl.textContent ?? "").replace(/\s+/g, " ").trim() : "";
    const tNewKept = connectedC?.querySelector<HTMLElement>(".travelrow .kept") ?? null;

    const t2Clone = t2El ? cloneTravel(t2El, !tNewEl) : null;

    const total = MOVE_MS;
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

    // 1. 連續虛線（bridge）：從 A 的底部（或新交通頂端）一路連到正在往上移動的 C 卡片頂緣（固定高度＋矩形裁切，不壓扁虛線也不觸發排版）
    const refT = t1R ?? tNewR ?? t2R;
    if (connectedC && tNewEl && tNewR && refT) {
        const bridgeTop = t1R ? t1R.top : tNewR.top;
        const startBottom = t2R ? t2R.top + t2R.height : (blockCR?.top ?? tNewR.top + tNewR.height);
        const startH = Math.max(0, startBottom - bridgeTop);
        const endH = Math.max(0, tNewR.top + tNewR.height - bridgeTop);
        const maxH = Math.max(startH, endH);
        const bridge = document.createElement("div");
        bridge.setAttribute("data-merge-bridge", "");
        Object.assign(bridge.style, {
            position: "absolute",
            left: `${refT.left}px`,
            top: `${bridgeTop}px`,
            width: "2px",
            height: `${maxH}px`,
            borderLeft: "2px dotted var(--sep)",
            boxSizing: "border-box",
            zIndex: "1",
        });
        overlay.appendChild(bridge);
        tNewEl.style.borderLeftColor = "transparent";
        anims.push(
            bridge.animate(
                [
                    { clipPath: `inset(0px 0px ${Math.max(0, maxH - startH)}px 0px)` },
                    { clipPath: `inset(0px 0px ${Math.max(0, maxH - endH)}px 0px)` },
                ],
                { duration: total, easing: SMOOTH_OUT, fill: "forwards" },
            ),
        );
    }

    // 2. 被刪除的卡片 B：保持固定尺寸搭配底部裁切收起，避免觸發排版或與向上遞補的 C 重疊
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
                    { clipPath: "inset(0px 0px 0px 0px)", opacity: 1 },
                    { clipPath: `inset(0px 0px ${rowsBR.height}px 0px)`, opacity: 0 },
                ],
                { duration: collapseDur, easing: SMOOTH_OUT, fill: "forwards" },
            ),
        );
    }

    // 相同地點相鄰時只需維持原本那段交通文字，不用重複淡出再淡入
    const keepT1 = !t2Has && t1Has && tNewHas && t1Text === tNewText;
    const keepT2 = !t1Has && t2Has && tNewHas && t2Text === tNewText;
    const mergeY = tNewR ? tNewR.top + tNewR.height / 2 : t1R ? t1R.top + t1R.height / 2 : 0;

    // 3. 上方交通 t1：若後面還有 C，微向下迎接後收向匯合中點並微縮淡出；若沒有 C，直接隨底部裁切收起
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
                        { clipPath: "inset(0px 0px 0px 0px)", opacity: t1Op },
                        { clipPath: `inset(0px 0px ${t1R.height}px 0px)`, opacity: 0 },
                    ],
                    { duration: collapseDur, easing: SMOOTH_OUT, fill: "forwards" },
                ),
            );
        } else if (t1Has) {
            if (keepT1) {
                anims.push(
                    t1Wrap.animate(
                        [
                            { opacity: t1Op, offset: 0 },
                            { opacity: t1Op, offset: 0.45 },
                            { opacity: 0, offset: 0.63 },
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
                            { transform: "translate3d(0, 0, 0) scale(1)", opacity: t1Op, easing: SMOOTH_OUT, offset: 0 },
                            { transform: "translate3d(0, 4px, 0) scale(1)", opacity: t1Op, easing: SMOOTH_OUT, offset: 0.17 },
                            { transform: `translate3d(0, ${toMergeY}px, 0) scale(0.88)`, opacity: 0, offset: 0.5 },
                            { transform: `translate3d(0, ${toMergeY}px, 0) scale(0.88)`, opacity: 0, offset: 1 },
                        ],
                        { duration: total, fill: "forwards" },
                    ),
                );
            }
        }
    }

    // 4. 下方交通 t2：隨 C 同步向上滑行，接近匯合點後微縮淡出融入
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
                { duration: total, easing: SMOOTH_OUT, fill: "forwards" },
            ),
        );
        if (!tNewEl) {
            anims.push(
                t2Inner.animate(
                    [
                        { transform: "scale(1)", opacity: t2Op, offset: 0 },
                        { transform: "scale(1)", opacity: t2Op, offset: 0.09 },
                        { transform: "scale(0.88)", opacity: 0, offset: 0.48 },
                        { transform: "scale(0.88)", opacity: 0, offset: 1 },
                    ],
                    { duration: total, fill: "forwards" },
                ),
            );
        } else {
            anims.push(
                t2Inner.animate(
                    [
                        { transform: "scale(1)", opacity: t2Op, offset: 0 },
                        { transform: "scale(1)", opacity: t2Op, offset: 0.1 },
                        { transform: "scale(0.88)", opacity: 0, offset: 0.36 },
                        { transform: "scale(0.88)", opacity: 0, offset: 1 },
                    ],
                    { duration: total, fill: "forwards" },
                ),
            );
        }
    }

    // 5. 新的交通時間（tNew 與保留提示 .kept）：舊的文字淡完後，從匯合點放大淡入浮現（同時出現時文字會疊在一起）
    if (tNewEl && (tNewHas || tNewKept) && !keepT2) {
        if (tNewHas) tNewTargets.push(...([...tNewEl.children] as HTMLElement[]));
        if (tNewKept) tNewTargets.push(tNewKept);
        const tIn0 = keepT1 ? 0.4 : 0.34;
        const tIn1 = keepT1 ? 0.63 : 0.66;
        for (const el of tNewTargets) {
            el.style.transformOrigin = "left center";
            anims.push(
                el.animate(
                    [
                        { opacity: 0, transform: keepT1 ? "scale(1)" : "scale(0.86)", offset: 0 },
                        { opacity: 0, transform: keepT1 ? "scale(1)" : "scale(0.86)", easing: SMOOTH_OUT, offset: tIn0 },
                        { opacity: 1, transform: "scale(1)", offset: tIn1 },
                        { opacity: 1, transform: "scale(1)", offset: 1 },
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
