// 短網址和分享題目的資料表。只使用 SQL，不依賴 Durable Object，所以可以直接測試。
export type Kind = "url" | "quiz";
export type Row = { code: string; value: string; created: number };

type Value = string | number | null;
/** Durable Object 的 ctx.storage.sql 用到的部分 */
export interface Sql {
    exec(query: string, ...values: Value[]): { toArray(): Record<string, unknown>[] };
}

// 去掉容易看錯的 i、l、o、0、1
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

function newCode(): string {
    let code = "";
    while (code.length < 6) {
        // 248 是 31 的倍數，超過的數字不用，每個字出現的機會才會相同
        for (const n of crypto.getRandomValues(new Uint8Array(8))) if (n < 248 && code.length < 6) code += LETTERS[n % LETTERS.length];
    }
    return code;
}

export class LinkTable {
    #sql: Sql;

    constructor(sql: Sql) {
        this.#sql = sql;
        sql.exec("CREATE TABLE IF NOT EXISTS links (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER, UNIQUE (kind, hash))");
    }

    /** 相同的內容已經有代碼時，回傳那個代碼 */
    find(kind: Kind, hash: string): string | undefined {
        return this.#sql.exec("SELECT code FROM links WHERE kind = ? AND hash = ?", kind, hash).toArray()[0]?.code as string | undefined;
    }

    /** 重新計算保留時間 */
    renew(code: string, expires: number): void {
        this.#sql.exec("UPDATE links SET expires = ? WHERE code = ?", expires, code);
    }

    /** 新增一筆。expires 是 null 時一直保留 */
    add(kind: Kind, value: string, hash: string, now: number, expires: number | null = null): string {
        let code = newCode();
        while (this.#sql.exec("SELECT 1 FROM links WHERE code = ?", code).toArray().length) code = newCode();
        this.#sql.exec("INSERT INTO links (code, kind, value, hash, created, expires) VALUES (?, ?, ?, ?, ?, ?)", code, kind, value, hash, now, expires);
        return code;
    }

    /**
     * 用自訂的代碼新增網址。代碼已經有其他內容時不覆蓋，回傳 false；原本就是這個網址時也算成功。
     * 過期的題目在刪除之前仍然占用代碼。
     */
    addCustom(code: string, url: string, now: number): boolean {
        const old = this.#sql.exec("SELECT kind, value FROM links WHERE code = ?", code).toArray()[0];
        if (old) return old.kind === "url" && old.value === url;
        // hash 欄位不放網址的 SHA-256：同一個網址可以有很多個自訂的代碼，find 也只會找到隨機的代碼
        this.#sql.exec("INSERT INTO links (code, kind, value, hash, created) VALUES (?, 'url', ?, ?, ?)", code, url, `code:${code}`, now);
        return true;
    }

    /** 過期的內容當成沒有 */
    get(code: string, now: number): { kind: Kind; value: string } | undefined {
        return this.#sql.exec("SELECT kind, value FROM links WHERE code = ? AND (expires IS NULL OR expires > ?)", code, now).toArray()[0] as { kind: Kind; value: string } | undefined;
    }

    /** 全部的短網址，新的在前。不包含分享的題目 */
    urls(): Row[] {
        return this.#sql.exec("SELECT code, value, created FROM links WHERE kind = 'url' ORDER BY id DESC").toArray() as Row[];
    }

    /** 刪除一個短網址。分享的題目不能從這裡刪除 */
    removeUrl(code: string): boolean {
        return this.#sql.exec("DELETE FROM links WHERE code = ? AND kind = 'url' RETURNING code", code).toArray().length > 0;
    }

    /** 某個時間以後建立了幾份題目 */
    quizzesSince(time: number): number {
        return this.#sql.exec("SELECT COUNT(*) AS n FROM links WHERE kind = 'quiz' AND created > ?", time).toArray()[0].n as number;
    }

    /** 刪除過期的內容，回傳還有沒有會過期的內容 */
    clean(now: number): boolean {
        this.#sql.exec("DELETE FROM links WHERE expires <= ?", now);
        return this.#sql.exec("SELECT 1 FROM links WHERE expires IS NOT NULL LIMIT 1").toArray().length > 0;
    }
}

/** 限制每個來源在一段時間裡的次數。只記在記憶體，不儲存來源的 IP */
export class Limiter {
    #max: number;
    #window: number;
    #hits = new Map<string, { n: number; until: number }>();

    constructor(max: number, window: number) {
        this.#max = max;
        this.#window = window;
    }

    /** 這個來源的次數用完了嗎 */
    full(key: string, now: number): boolean {
        const hit = this.#hits.get(key);
        return !!hit && hit.until > now && hit.n >= this.#max;
    }

    hit(key: string, now: number): void {
        for (const [k, h] of this.#hits) if (h.until <= now) this.#hits.delete(k);
        const hit = this.#hits.get(key);
        if (hit) hit.n++;
        else this.#hits.set(key, { n: 1, until: now + this.#window });
    }
}
