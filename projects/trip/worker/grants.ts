// 給 AI 應用程式的授權（grant）。每個行程的授權存在它自己的 TripRoom，預設只能讀取，可編輯連結建立時可以選修改權限，可以單獨撤銷。
// 只使用 SQL，不依賴 Durable Object，所以可以直接測試。
import type { Role } from "./room";

const DAY = 24 * 60 * 60 * 1000;
/** 這麼久沒有使用的授權會失效 */
export const IDLE_LIMIT = 90 * DAY;
/** 每個行程的授權數量，用可編輯和唯讀的 key 建立的分開計算，所以唯讀的 key 不會占滿全部的名額 */
export const MAX_GRANTS = 20;
export const MAX_CLIENT = 100;
export const MAX_HOST = 255;

export type GrantPerm = "read" | "write";

/** 授權清單的一筆資料，不包括密鑰和它的 hash */
export interface Grant {
    id: string;
    client: string;
    host: string;
    created: number;
    /** 最後一次使用的時間，每天最多更新一次；null 是還沒有使用過 */
    used: number | null;
    /** 用哪一種 key 建立的 */
    role: Role;
    /** AI 在這個行程的權限：read 只能讀取，write 可以修改 */
    perm: GrantPerm;
}

/** 驗證密鑰後回傳的授權身分與權限 */
export interface GrantAuth {
    id: string;
    client: string;
    host: string;
    perm: GrantPerm;
}

/** Durable Object 的 ctx.storage.sql 用到的部分 */
export interface Sql {
    exec(query: string, ...values: (string | number | null)[]): { toArray(): Record<string, unknown>[] };
}

/** 256 bits 的隨機密鑰 */
export function newSecret(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 去掉看不見的字元，避免名稱看起來是空白，或看起來和實際不同 */
export function cleanName(text: string): string {
    return text.replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu, "").trim();
}

/** 檢查建立授權時送來的資料，不正確時回傳 undefined。host 可以有埠號（例如 localhost:8080）；perm 預設是 read */
export function readClient(body: unknown): { client: string; host: string; perm: GrantPerm } | undefined {
    const { client, host, perm } = (body ?? {}) as Record<string, unknown>;
    if (typeof client !== "string" || typeof host !== "string") return undefined;
    if (perm !== undefined && perm !== "read" && perm !== "write") return undefined;
    const name = cleanName(client);
    if (!name || name.length > MAX_CLIENT || host.length > MAX_HOST) return undefined;
    if (!/^([a-z0-9.-]+|\[[0-9a-f:]+\])(:\d{1,5})?$/i.test(host)) return undefined;
    return { client: name, host: host.toLowerCase(), perm: perm ?? "read" };
}

export class GrantTable {
    #sql: Sql;

    constructor(sql: Sql) {
        this.#sql = sql;
        sql.exec(
            "CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, client TEXT NOT NULL, host TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER, role TEXT NOT NULL, perm TEXT NOT NULL DEFAULT 'read')",
        );
        const cols = sql.exec("PRAGMA table_info(grants)").toArray();
        if (!cols.some((c) => c.name === "perm")) {
            sql.exec("ALTER TABLE grants ADD COLUMN perm TEXT NOT NULL DEFAULT 'read'");
        }
    }

    /** 刪除太久沒有使用的授權。每次使用這個資料表時先執行，所以不需要定時清理 */
    #clean(now: number) {
        this.#sql.exec("DELETE FROM grants WHERE COALESCE(used, created) <= ?", now - IDLE_LIMIT);
    }

    /** 新增一個授權，回傳它的 id；名額已滿時回傳 undefined。只有可編輯的 key 可以建立 write 授權 */
    add(role: Role, hash: string, client: string, host: string, now: number, perm: GrantPerm = "read"): string | undefined {
        this.#clean(now);
        const { n } = this.#sql.exec("SELECT COUNT(*) AS n FROM grants WHERE role = ?", role).toArray()[0];
        if ((n as number) >= MAX_GRANTS) return undefined;
        const effectivePerm: GrantPerm = role === "edit" && perm === "write" ? "write" : "read";
        const id = crypto.randomUUID();
        this.#sql.exec(
            "INSERT INTO grants (id, hash, client, host, created, role, perm) VALUES (?, ?, ?, ?, ?, ?, ?)",
            id,
            hash,
            client,
            host,
            now,
            role,
            effectivePerm,
        );
        return id;
    }

    /** 可編輯的 key 看得到全部的授權，唯讀的 key 只看得到用唯讀的 key 建立的。新的在前 */
    list(role: Role, now: number): Grant[] {
        this.#clean(now);
        return this.#sql
            .exec("SELECT id, client, host, created, used, role, perm FROM grants WHERE role = 'view' OR ? = 'edit' ORDER BY created DESC, rowid DESC", role)
            .toArray()
            .map((row) => ({
                ...(row as unknown as Grant),
                perm: row.perm === "write" ? "write" : "read",
            }));
    }

    /** 撤銷一個看得到的授權。不存在和看不到的都回傳 false */
    revoke(role: Role, id: string): boolean {
        return this.#sql.exec("DELETE FROM grants WHERE id = ? AND (role = 'view' OR ? = 'edit') RETURNING id", id, role).toArray().length > 0;
    }

    /** 這個授權現在可以使用嗎。可以的話，順便記錄使用的時間並回傳授權身分與權限 */
    use(hash: string, now: number): GrantAuth | undefined {
        this.#clean(now);
        const row = this.#sql
            .exec("SELECT id, client, host, used, perm FROM grants WHERE hash = ?", hash)
            .toArray()[0] as { id: string; client: string; host: string; used: number | null; perm: string } | undefined;
        if (!row) return undefined;
        if (row.used === null || now - row.used >= DAY) {
            this.#sql.exec("UPDATE grants SET used = ? WHERE id = ?", now, row.id);
        }
        return {
            id: row.id,
            client: row.client,
            host: row.host,
            perm: row.perm === "write" ? "write" : "read",
        };
    }
}
