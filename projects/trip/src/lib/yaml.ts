// YAML 匯入匯出。匯出時欄位順序固定、省略空值，方便人和 AI 閱讀與修改。
import { Document, parseDocument, visit } from "yaml";
import { SCHEMA_VERSION, validate, type TripDoc } from "./schema";
import { foldClear } from "./clear";
import { migrateLegacyFlights } from "./migrateTransit";
import { withoutPayments } from "./payment";

const HEADER = `# 旅攜歸 行程檔（schemaVersion ${SCHEMA_VERSION}）
# 格式說明：https://tool.actcfx.net/trip/trip.schema.json
# 修改規則：保留每個項目的 id（新增的項目可以自己取一個新 id）；時間用 HH:MM；日期用 YYYY-MM-DD。
`;

/** 去掉 undefined、空陣列、空物件，讓 YAML 比較短 */
function prune(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(prune);
    if (v && typeof v === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) {
            const p = prune(x);
            if (p === undefined || p === null || p === "") continue;
            if (Array.isArray(p) && !p.length && k !== "items") continue;
            if (p && typeof p === "object" && !Array.isArray(p) && !Object.keys(p).length && k !== "rates") continue;
            out[k] = p;
        }
        return out;
    }
    return v;
}

const ORDER = ["schemaVersion", "trip", "members", "places", "pool", "stays", "bookings", "days", "expenses", "settlement"];

/** 匯出的檔案一律沒有收款方式 */
export function toYaml(doc: TripDoc): string {
    const pruned = prune(withoutPayments(doc)) as Record<string, unknown>;
    const ordered: Record<string, unknown> = {};
    for (const k of ORDER) if (k in pruned) ordered[k] = pruned[k];
    for (const k of Object.keys(pruned)) if (!(k in ordered)) ordered[k] = pruned[k];
    const ydoc = new Document(ordered);
    // 時間和日期加上引號：YAML 1.1 的工具（例如 PyYAML）會把 09:30 當成數字、把日期當成時間
    visit(ydoc, {
        Scalar(_key, node) {
            if (typeof node.value === "string" && /^(\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2})$/.test(node.value)) {
                node.type = "QUOTE_DOUBLE";
            }
        },
    });
    return HEADER + ydoc.toString({ lineWidth: 0, indent: 2 });
}

export interface ParseError {
    path?: string;
    line?: number;
    message: string;
}

/** 去掉貼上內容外層的 Markdown 程式碼區塊標記（例如 ```yaml ... ```） */
export function stripYamlFence(raw: string): string {
    const trimmed = raw.trim();
    const match = /^```(?:ya?ml)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(trimmed);
    return match ? match[1] : trimmed;
}

export function parseYaml(text: string): { ok: true; doc: TripDoc } | { ok: false; errors: ParseError[] } {
    const ydoc = parseDocument(text, { prettyErrors: true });
    if (ydoc.errors.length) {
        return {
            ok: false,
            errors: ydoc.errors.map((e) => ({ line: e.linePos?.[0]?.line, message: e.message })),
        };
    }
    // YAML 1.2 會把 09:30 當字串，但把日期留成字串；這裡用 JSON 形式再驗證
    const data = ydoc.toJS({ maxAliasCount: 100 });
    const r = validate(migrateLegacyFlights(normalize(data)));
    if (r.ok) return { ok: true, doc: foldClear(r.doc) };
    return {
        ok: false,
        errors: r.errors.map((e) => ({ path: e.path, line: lineOf(ydoc, e.path), message: e.message })),
    };
}

/** AI 常見的小差異：數字形式的時間（930）、Date 物件 */
function normalize(v: unknown): unknown {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === "string" && /^\d:\d{2}$/.test(v)) return `0${v}`;
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) out[k] = normalize(x);
        return out;
    }
    return v;
}

function lineOf(ydoc: ReturnType<typeof parseDocument>, path: string): number | undefined {
    if (!path) return undefined;
    const keys = path.split(".").map((k) => (/^\d+$/.test(k) ? Number(k) : k));
    for (let n = keys.length; n > 0; n--) {
        const node = ydoc.getIn(keys.slice(0, n), true) as { range?: [number, number] } | undefined;
        if (node && typeof node === "object" && node.range) {
            const before = String(ydoc.toString()).slice(0, node.range[0]);
            return before.split("\n").length;
        }
    }
    return undefined;
}

export interface DiffLine {
    kind: "add" | "remove" | "change";
    path: string;
    label: string;
}

/** 匯入前的差異預覽：列出新增、刪除、修改了哪些東西 */
export function diffDocs(a: TripDoc, b: TripDoc): DiffLine[] {
    const out: DiffLine[] = [];
    const lists = ["members", "places", "pool", "stays", "bookings", "expenses"] as const;
    const placeNames = new Map<string, string>();
    for (const p of a.places) placeNames.set(p.id, p.name);
    for (const p of b.places) placeNames.set(p.id, p.name);
    const placeLabel = (placeId: unknown) =>
        typeof placeId === "string" ? (placeNames.get(placeId) ?? placeId) : undefined;
    const name = (o: Record<string, unknown>) =>
        String(o.name ?? o.title ?? placeLabel(o.place) ?? o.id ?? "");
    const itemName = (x: { title?: string; place?: string; id: string }) =>
        x.title ?? placeLabel(x.place) ?? x.id;
    for (const k of lists) {
        const ma = new Map((a[k] as unknown as Record<string, unknown>[]).map((x) => [x.id as string, x]));
        const mb = new Map((b[k] as unknown as Record<string, unknown>[]).map((x) => [x.id as string, x]));
        for (const [id, x] of mb) {
            if (!ma.has(id)) out.push({ kind: "add", path: `${k}.${id}`, label: name(x) });
            else if (JSON.stringify(ma.get(id)) !== JSON.stringify(x)) {
                out.push({ kind: "change", path: `${k}.${id}`, label: `${name(x)}（${changedKeys(ma.get(id)!, x).join("、")}）` });
            }
        }
        for (const [id, x] of ma) if (!mb.has(id)) out.push({ kind: "remove", path: `${k}.${id}`, label: name(x) });
    }
    const da = new Map(a.days.map((d) => [d.date, d]));
    const db = new Map(b.days.map((d) => [d.date, d]));
    for (const [date, d] of db) {
        const old = da.get(date);
        if (!old) {
            out.push({ kind: "add", path: `days.${date}`, label: `${date}（${d.items.length} 個項目）` });
            continue;
        }
        const ia = new Map(old.items.map((x) => [x.id, x]));
        const ib = new Map(d.items.map((x) => [x.id, x]));
        for (const [id, x] of ib) {
            if (!ia.has(id)) out.push({ kind: "add", path: `days.${date}.${id}`, label: `${date} ${itemName(x)}` });
            else if (JSON.stringify(ia.get(id)) !== JSON.stringify(x)) {
                out.push({ kind: "change", path: `days.${date}.${id}`, label: `${date} ${itemName(x)}（${changedKeys(ia.get(id) as never, x as never).join("、")}）` });
            }
        }
        for (const [id, x] of ia) if (!ib.has(id)) out.push({ kind: "remove", path: `days.${date}.${id}`, label: `${date} ${itemName(x)}` });
        const orderA = old.items.map((x) => x.id).filter((id) => ib.has(id));
        const orderB = d.items.map((x) => x.id).filter((id) => ia.has(id));
        if (orderA.join() !== orderB.join()) out.push({ kind: "change", path: `days.${date}`, label: `${date} 的順序` });
        const rest = (x: typeof d) => JSON.stringify({ ...x, items: undefined });
        if (rest(old) !== rest(d)) out.push({ kind: "change", path: `days.${date}`, label: `${date} 的設定` });
    }
    for (const [date] of da) if (!db.has(date)) out.push({ kind: "remove", path: `days.${date}`, label: date });
    for (const k of ["trip", "settlement"] as const) {
        if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) {
            out.push({ kind: "change", path: k, label: `${k === "trip" ? "行程設定" : "結算設定"}（${changedKeys(a[k] as never, b[k] as never).join("、")}）` });
        }
    }
    return out;
}

function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    // 收款方式只列出名稱
    return [...keys].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => (k === "payment" || k === "paymentEnc" ? "收款方式" : k));
}
