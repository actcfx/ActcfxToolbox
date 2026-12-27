// 短網址和分享的題目都存在同一個 Durable Object（名稱是 main）的 SQLite。
import { DurableObject } from "cloudflare:workers";
import { Limiter, LinkTable, type Row } from "./table.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const KEEP_QUIZ = 365 * DAY;
/** 每個來源每分鐘可以新增幾份題目、輸入錯誤幾次密碼 */
const PER_MINUTE = 10;
/** 全部的來源加起來，每天可以新增幾份題目：一份最大 100 KB，保留 1 年也不會超過 4 GB */
const QUIZZES_PER_DAY = 100;

async function sha256(text: string): Promise<string> {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class LinkStore extends DurableObject<Env> {
    #table = new LinkTable(this.ctx.storage.sql);
    #quizzes = new Limiter(PER_MINUTE, MINUTE);
    #logins = new Limiter(PER_MINUTE, MINUTE);

    /** 記錄登入的結果。錯誤太多次時回傳 false，這時密碼正確也不能登入。檢查和記錄在同一步，同時送出很多次也不能多猜 */
    login(correct: boolean, ip: string): boolean {
        const now = Date.now();
        if (this.#logins.full(ip, now)) return false;
        if (!correct) this.#logins.hit(ip, now);
        return true;
    }

    async addUrl(url: string): Promise<string> {
        const hash = await sha256(url);
        return this.#table.find("url", hash) ?? this.#table.add("url", url, hash, Date.now());
    }

    /** 用自訂的代碼新增網址。代碼已經有其他內容時回傳 false */
    addCustomUrl(code: string, url: string): boolean {
        return this.#table.addCustom(code, url, Date.now());
    }

    /** 新增一份題目，保留 1 年。相同的題目用原本的代碼，並重新計算 1 年。次數用完時回傳 null */
    async addQuiz(source: string, ip: string): Promise<string | null> {
        const hash = await sha256(source);
        const now = Date.now();
        if (this.#quizzes.full(ip, now)) return null;
        this.#quizzes.hit(ip, now);
        const old = this.#table.find("quiz", hash);
        if (old) {
            this.#table.renew(old, now + KEEP_QUIZ);
            return old;
        }
        if (this.#table.quizzesSince(now - DAY) >= QUIZZES_PER_DAY) return null;
        const code = this.#table.add("quiz", source, hash, now, now + KEEP_QUIZ);
        if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + DAY);
        return code;
    }

    read(code: string) {
        return this.#table.get(code, Date.now());
    }

    urls(): Row[] {
        return this.#table.urls();
    }

    removeUrl(code: string): boolean {
        return this.#table.removeUrl(code);
    }

    /** 每天刪除過期的題目 */
    async alarm() {
        const now = Date.now();
        if (this.#table.clean(now)) await this.ctx.storage.setAlarm(now + DAY);
    }
}
