// 每份行程是一個 Durable Object（名稱是 tripId），資料存在它自己的 SQLite：
// - doc：目前的 Yjs 狀態
// - snapshots：定時快照與 AI 修改前備份（變更歷史，可以預覽和還原）
// - meta：可編輯 key（edit）和唯讀 key 的 SHA-256。唯讀 key 從可編輯 key 計算（見 key.ts 的 viewSecretOf）；
//   view 是建立行程時的唯讀 key，和計算出來的不同時，計算出來的另外存在 sharedView，兩個都有效
// - grants：給 AI 應用程式的授權，只存密鑰的 SHA-256（見 grants.ts）
// WebSocket 同步用 y-partyserver（僅限可編輯 key）；唯讀通知用獨立的 /watch WebSocket（只送出 "changed"，不接觸完整 Y.Doc）。
import { YServer } from "y-partyserver";
import type { Connection, ConnectionContext } from "partyserver";
import * as Y from "yjs";
import { AUTO_ORIGIN, readDoc } from "../src/lib/ops";
import { writeMigrateLegacyFlights } from "../src/lib/migrateTransit";
import { toIcs } from "../src/lib/ics";
import { dropPlainPayments } from "../src/lib/paymentDoc";
import { readJson } from "./body";
import { encodeCurrentTrip } from "./grant-state";
import { GrantTable, newSecret, readClient } from "./grants";
import { viewSecretOf } from "./key";
import { applyTripMutation, docRev, dryRunMutation, MutateError, MutateRequest } from "./mutate";
import { dayDetail } from "./view";

export type Role = "edit" | "view";

const SNAPSHOT_EVERY = 10 * 60 * 1000;
const MAX_SNAPSHOTS = 300;
const MAX_GRANT_BODY = 4 * 1024;
export const MAX_MUTATE_BODY = 128 * 1024;

export async function sha256(s: string): Promise<string> {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 不存在的行程、錯誤的 key 和失效的授權，回應都相同 */
const denied = () => Response.json({ error: "invalid key" }, { status: 403, headers: { "cache-control": "no-store" } });
const needEditKey = () => Response.json({ error: "need edit key" }, { status: 403, headers: { "cache-control": "no-store" } });
const VIEW_SOCKET_TAG = "view";
const WS_OPEN = 1;

interface ConnState {
    role: Role | "denied";
}

export class TripRoom extends YServer<Env> {
    static options = { hibernate: true };
    static callbackOptions = { debounceWait: 2000, debounceMaxWait: 10000, timeout: 5000 };

    #ready = false;
    #grants!: GrantTable;

    /** 行程存在嗎。存在時補上缺少的資料表；不存在時不建立任何資料，所以亂猜的 id 不會留下東西 */
    #open(): boolean {
        if (this.#ready) return true;
        const sql = this.ctx.storage.sql;
        if (!sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length) return false;
        if (!sql.exec("SELECT 1 FROM meta WHERE k = 'edit'").toArray().length) return false;
        this.#migrate();
        return true;
    }

    #migrate() {
        const sql = this.ctx.storage.sql;
        sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)");
        sql.exec("CREATE TABLE IF NOT EXISTS doc (id INTEGER PRIMARY KEY, data BLOB, updated INTEGER)");
        sql.exec("CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, size INTEGER, data BLOB, summary TEXT)");
        this.#grants = new GrantTable(sql);
        this.#ready = true;
    }

    #meta(k: string): string | undefined {
        if (!this.#open()) return undefined;
        const row = this.ctx.storage.sql.exec<{ v: string }>("SELECT v FROM meta WHERE k = ?", k).toArray()[0];
        return row?.v;
    }

    async role(secret: string | null): Promise<Role | undefined> {
        if (!secret) return undefined;
        const h = await sha256(secret);
        if (h === this.#meta("edit")) return "edit";
        if (this.#isViewHash(h)) return "view";
        return undefined;
    }

    #isViewHash(hash: string): boolean {
        return hash === this.#meta("view") || hash === this.#meta("sharedView");
    }

    // ── Yjs 持久化 ──

    async onLoad() {
        if (!this.#open()) return;
        const row = this.ctx.storage.sql.exec<{ data: ArrayBuffer }>("SELECT data FROM doc WHERE id = 1").toArray()[0];
        if (row?.data) {
            Y.applyUpdate(this.document, new Uint8Array(row.data));
            const dropped = dropPlainPayments(this.document);
            if (writeMigrateLegacyFlights(this.document, AUTO_ORIGIN) || dropped) {
                const migrated = this.#encode();
                this.ctx.storage.sql.exec("INSERT OR REPLACE INTO doc (id, data, updated) VALUES (1, ?, ?)", migrated, Date.now());
            }
        }
    }

    /** 目前的 Yjs 狀態。收款方式只接受密文：舊版或有問題的程式送來沒有加密的內容時，先拿掉再儲存和送出 */
    #encode(): Uint8Array {
        dropPlainPayments(this.document);
        return Y.encodeStateAsUpdate(this.document);
    }

    async onSave() {
        if (!this.#open()) return;
        const sql = this.ctx.storage.sql;
        const state = this.#encode();
        const now = Date.now();
        sql.exec("INSERT OR REPLACE INTO doc (id, data, updated) VALUES (1, ?, ?)", state, now);
        const last = sql.exec<{ at: number }>("SELECT at FROM snapshots ORDER BY id DESC LIMIT 1").toArray()[0];
        if (!last || now - last.at >= SNAPSHOT_EVERY) this.#snapshot(state, now);
        this.#notifyViewers();
    }

    #snapshot(state: Uint8Array, at: number, summaryOverride?: string): number {
        const sql = this.ctx.storage.sql;
        const log = this.document.getArray<{ who: string; summary: string }>("log");
        const recent = summaryOverride ?? log.toArray().slice(-3).map((l) => `${l.who}：${l.summary}`).join("；");
        const inserted = sql
            .exec<{ id: number }>("INSERT INTO snapshots (at, size, data, summary) VALUES (?, ?, ?, ?) RETURNING id", at, state.byteLength, state, recent)
            .toArray()[0];
        sql.exec("DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT ?)", MAX_SNAPSHOTS);
        return Number(inserted?.id ?? 0);
    }

    // ── 連線與權限 ──

    async onConnect(conn: Connection<ConnState>, ctx: ConnectionContext) {
        const url = new URL(ctx.request.url);
        const role = await this.role(url.searchParams.get("k") ?? ctx.request.headers.get("x-trip-key"));
        conn.setState({ role: role === "edit" ? "edit" : "denied" });
        if (role !== "edit") {
            conn.close(role === "view" ? 4403 : 4401, role === "view" ? "need edit key" : "invalid key");
            return;
        }
        return super.onConnect(conn, ctx);
    }

    isReadOnly(conn: Connection): boolean {
        return (conn.state as ConnState | null)?.role !== "edit";
    }

    onMessage(conn: Connection, message: string | ArrayBuffer | ArrayBufferView) {
        if ((conn.state as ConnState | null)?.role !== "edit") return;
        return super.onMessage(conn, message as never);
    }

    #isViewSocket(ws: WebSocket): boolean {
        if (typeof this.ctx.getTags === "function") return this.ctx.getTags(ws).includes(VIEW_SOCKET_TAG);
        return typeof this.ctx.getWebSockets === "function" && this.ctx.getWebSockets(VIEW_SOCKET_TAG).includes(ws);
    }

    #acceptWatchSocket(): Response {
        const pair = new WebSocketPair();
        const client = pair[0];
        const server = pair[1];
        this.ctx.acceptWebSocket(server, [VIEW_SOCKET_TAG]);
        return new Response(null, { status: 101, webSocket: client });
    }

    #notifyViewers() {
        if (typeof this.ctx.getWebSockets !== "function") return;
        for (const ws of this.ctx.getWebSockets(VIEW_SOCKET_TAG)) {
            if (ws.readyState !== undefined && ws.readyState !== WS_OPEN) continue;
            try {
                ws.send("changed");
            } catch {
                try {
                    ws.close(1011, "send failed");
                } catch {}
            }
        }
    }

    async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer | ArrayBufferView) {
        if (this.#isViewSocket(ws)) return;
        return super.webSocketMessage(ws, message);
    }

    async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
        if (this.#isViewSocket(ws)) {
            if (code !== 1005 && code !== 1006 && code !== 1015) {
                try {
                    ws.close(code, reason);
                } catch {}
            }
            return;
        }
        return super.webSocketClose(ws, code, reason, wasClean);
    }

    async webSocketError(ws: WebSocket, error: unknown) {
        if (this.#isViewSocket(ws)) return;
        return super.webSocketError(ws, error);
    }

    onCustomMessage(conn: Connection, message: string) {
        // 用戶端要求立刻存一次快照（例如還原前）
        if (message === "snapshot" && !this.isReadOnly(conn) && this.#open()) {
            this.#snapshot(this.#encode(), Date.now());
            this.sendCustomMessage(conn, "snapshot-saved");
        }
    }

    /** partyserver 第一次處理請求時會寫入行程的名稱，所以不存在的行程在那之前就拒絕，不留下任何資料 */
    async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const creating = request.method === "POST" && url.pathname === "/init";
        if (!creating && !this.#open()) return denied();
        if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
            const role = await this.role(url.searchParams.get("k") ?? request.headers.get("x-trip-key"));
            if (!role) return denied();
            if (url.pathname === "/watch") return this.#acceptWatchSocket();
            if (role !== "edit") return needEditKey();
        }
        return super.fetch(request);
    }

    // ── HTTP（由 worker/index.ts 轉過來，路徑已經去掉 /trip/api/room/<id>）──

    async onRequest(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const path = url.pathname;

        // 建立行程時設定 key 的 hash（只能設定一次）。index.ts 不接受從網路上來的 /init
        if (path === "/init" && request.method === "POST") {
            if (this.#meta("edit")) return Response.json({ error: "already exists" }, { status: 409 });
            const { edit, view } = (await request.json()) as { edit: string; view: string };
            this.#migrate();
            const sql = this.ctx.storage.sql;
            sql.exec("INSERT INTO meta (k, v) VALUES ('edit', ?), ('view', ?), ('created', ?)", edit, view, String(Date.now()));
            return Response.json({ ok: true });
        }

        // AI 的授權讀取目前的行程，不包括變更紀錄。放在另一個 header，所以其他的功能都不會接受它
        const grant = request.headers.get("x-trip-grant");
        if ((path === "/state" || path === "/info") && grant) {
            const hash = await sha256(grant);
            if (!this.#open() || !this.#grants.use(hash, Date.now())) return denied();
            return path === "/info" ? this.#info() : this.#state(encodeCurrentTrip(this.document));
        }

        if (path === "/mutate" && request.method === "POST") return this.#onMutate(request);

        if (path === "/grants" || path.startsWith("/grants/")) return this.#onGrants(request, path);

        if (path === "/view-key" && request.method === "POST") return this.#onViewKey(request);

        const role = await this.role(url.searchParams.get("k") ?? request.headers.get("x-trip-key"));
        if (!role) return denied();

        if (path === "/auth") return Response.json({ role });

        // 目前的 Yjs 狀態（二進位）：可編輯 key 拿到完整文件；唯讀 key 只拿到目前行程（不含變更紀錄與刪除歷史），收款方式是密文
        if (path === "/state") return this.#state(role === "edit" ? this.#encode() : encodeCurrentTrip(this.document, { sealed: true }));

        if (path === "/info") return this.#info();

        // 快照有以前刪除的內容，只有可編輯的 key 可以讀取
        if ((path === "/snapshots" || path.startsWith("/snapshots/")) && role !== "edit") return Response.json({ error: "need edit key" }, { status: 403 });

        if (path === "/snapshots") {
            const rows = this.ctx.storage.sql
                .exec<{ id: number; at: number; size: number; summary: string }>("SELECT id, at, size, summary FROM snapshots ORDER BY id DESC")
                .toArray();
            return Response.json(rows);
        }

        const m = /^\/snapshots\/(\d+)$/.exec(path);
        if (m) {
            const row = this.ctx.storage.sql.exec<{ data: ArrayBuffer }>("SELECT data FROM snapshots WHERE id = ?", Number(m[1])).toArray()[0];
            if (!row) return new Response("not found", { status: 404 });
            return new Response(row.data, { headers: { "content-type": "application/octet-stream" } });
        }

        if (path === "/ics") {
            const doc = readDoc(this.document);
            return new Response(toIcs(doc, { tripId: this.name }), {
                headers: {
                    "content-type": "text/calendar; charset=utf-8",
                    "content-disposition": `inline; filename="trip.ics"`,
                    "cache-control": "max-age=300",
                },
            });
        }

        if (path === "/yaml") {
            const { toYaml } = await import("../src/lib/yaml");
            return new Response(toYaml(readDoc(this.document)), { headers: { "content-type": "text/yaml; charset=utf-8" } });
        }

        return new Response("not found", { status: 404 });
    }

    /** 行程的名稱和日期 */
    #info(): Response {
        const { title, start, end } = readDoc(this.document).trip;
        return Response.json({ title, start, end }, { headers: { "cache-control": "no-store" } });
    }

    #state(state: Uint8Array): Response {
        return new Response(state, {
            headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
        });
    }

    /** MCP 寫入端點：先檢查權限與 rev，再於暫存文件試跑驗證，最後建立快照、寫入並立刻持久化 */
    async #onMutate(request: Request): Promise<Response> {
        const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
        if (!this.#open()) return denied();

        const now = Date.now();
        let who: string;
        const grant = request.headers.get("x-trip-grant");
        if (grant) {
            const auth = this.#grants.use(await sha256(grant), now);
            if (!auth || auth.perm !== "write") return denied();
            who = `${auth.client}（AI）`;
        } else {
            const role = await this.role(request.headers.get("x-trip-key"));
            if (role !== "edit") return denied();
            who = "本機 MCP（AI）";
        }

        const body = await readJson(request, MAX_MUTATE_BODY);
        if (body === undefined) return json({ error: "too large" }, 413);
        if (body === null) return json({ error: "bad_request", message: "請求內容必須是有效的 JSON。" }, 400);

        const parsed = MutateRequest.safeParse(body);
        if (!parsed.success) {
            const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}：${i.message}`).join("；");
            return json({ error: "bad_request", message: `參數格式不正確：${detail}` }, 400);
        }

        const curDoc = readDoc(this.document);
        const curRev = await docRev(curDoc);
        if (parsed.data.rev && parsed.data.rev !== curRev) {
            return json(
                {
                    error: "conflict",
                    rev: curRev,
                    message: "行程已被其他裝置修改，請重新讀取最新內容與 rev 後再試。",
                },
                409,
            );
        }

        const beforeState = this.#encode();
        let drySummary: string;
        try {
            drySummary = dryRunMutation(beforeState, who, parsed.data).summary;
        } catch (err) {
            if (err instanceof MutateError) {
                return json({ error: err.code, message: err.message, ...(err.rev ? { rev: err.rev } : {}) }, err.status);
            }
            throw err;
        }

        const snapshotId = this.#snapshot(beforeState, now, `AI 修改前備份（${who}：${drySummary}）`);
        const applied = applyTripMutation(this.document, who, parsed.data);
        const afterState = this.#encode();
        this.ctx.storage.sql.exec("INSERT OR REPLACE INTO doc (id, data, updated) VALUES (1, ?, ?)", afterState, now);
        this.#notifyViewers();

        const nextDoc = readDoc(this.document);
        const nextRev = await docRev(nextDoc);
        const warnings = [...applied.warnings];
        if (applied.deletions.length > 0) {
            warnings.push(
                `已刪除：${applied.deletions.join("、")}。請提醒使用者確認；如需復原，可在「變更紀錄與快照還原」還原寫入前快照 #${snapshotId}。`,
            );
        }
        const days = applied.affectedDays
            .map((date) => {
                const di = nextDoc.days.findIndex((d) => d.date === date);
                return di >= 0 ? dayDetail(nextDoc, di) : undefined;
            })
            .filter((d): d is NonNullable<typeof d> => Boolean(d));

        return json({
            ok: true,
            rev: nextRev,
            snapshotId,
            summary: applied.summary,
            created: applied.created,
            warnings,
            days,
        });
    }

    /** 取得唯讀 key，每次都相同。只有可編輯的 key 可以使用，而且只能放在 header，不接受網址裡的 key */
    async #onViewKey(request: Request): Promise<Response> {
        const edit = request.headers.get("x-trip-key");
        const role = await this.role(edit);
        if (!edit || !role) return denied();
        if (role !== "edit") return needEditKey();
        const view = await viewSecretOf(this.name, edit);
        const hash = await sha256(view);
        // 檢查和寫入之間沒有 await，所以同時的請求只會寫入一次
        if (!this.#isViewHash(hash)) this.ctx.storage.sql.exec("INSERT INTO meta (k, v) VALUES ('sharedView', ?)", hash);
        return Response.json({ view: `${this.name}.${view}` }, { headers: { "cache-control": "no-store" } });
    }

    /** 建立、列出和撤銷 AI 的授權。key 只能放在 header，不接受網址裡的 key */
    async #onGrants(request: Request, path: string): Promise<Response> {
        const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
        const role = await this.role(request.headers.get("x-trip-key"));
        if (!role) return denied();

        if (path === "/grants" && request.method === "GET") return json(this.#grants.list(role, Date.now()));

        if (path === "/grants" && request.method === "POST") {
            const body = await readJson(request, MAX_GRANT_BODY);
            if (body === undefined) return json({ error: "too large" }, 413);
            const info = readClient(body);
            if (!info) return json({ error: "bad request" }, 400);
            if (info.perm === "write" && role !== "edit") return json({ error: "need edit key" }, 403);
            // 密鑰只在這裡回傳一次，之後只留下 hash
            const secret = newSecret();
            const id = this.#grants.add(role, await sha256(secret), info.client, info.host, Date.now(), info.perm);
            return id ? json({ id, secret, perm: info.perm }, 201) : json({ error: "too many grants" }, 409);
        }

        if (path !== "/grants" && request.method === "DELETE" && this.#grants.revoke(role, path.slice("/grants/".length))) return json({ ok: true });
        return json({ error: "not found" }, 404);
    }
}
