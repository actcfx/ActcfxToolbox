// AI 讀取授權的資料表：看得到的範圍、撤銷、名額、過期和輸入檢查
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { GrantTable, IDLE_LIMIT, MAX_CLIENT, MAX_GRANTS, newSecret, readClient, type Sql } from "../worker/grants";

const DAY = 24 * 60 * 60 * 1000;
let writes: string[] = [];
let grants: GrantTable;

beforeEach(() => {
    const db = new DatabaseSync(":memory:");
    writes = [];
    const sql: Sql = {
        exec: (query, ...values) => {
            if (query.startsWith("UPDATE")) writes.push(query);
            const rows = db.prepare(query).all(...values) as Record<string, unknown>[];
            return { toArray: () => rows };
        },
    };
    grants = new GrantTable(sql);
});

describe("應用程式的名稱", () => {
    const nameOf = (client: string) => readClient({ client, host: "a.com" })?.client;

    it("看起來是空白的名稱不接受", () => {
        for (const blank of ["\u3164", "\u2800", "\u115f", "\u1160\uffa0", " \u2800\u200b\u3164 ", "\ufe0f", "\u{e0100}"]) expect([blank, nameOf(blank)]).toEqual([blank, undefined]);
        expect(nameOf("\u3164Clau\u2800de\u115f")).toBe("Claude");
    });

    it("一般的 emoji 和中日韓文字可以使用", () => {
        for (const name of ["旅行小幫手", "ぽけっと旅", "여행 도우미", "Trip 🧳", "日本 🇯🇵 👍🏽"]) expect(nameOf(name)).toBe(name);
        expect(nameOf("飛行 ✈️ 家庭 👨‍👩‍👧")).toContain("✈");
    });
});

describe("AI 的讀取授權", () => {
    it("可編輯的 key 看得到全部，唯讀的 key 只看得到自己這一種；清單沒有 hash", () => {
        const e = grants.add("edit", "hash-e", "Claude", "claude.ai", 1, "write")!;
        const v = grants.add("view", "hash-v", "ChatGPT", "chatgpt.com", 2, "write")!;
        expect(grants.list("edit", 3).map((g) => g.id)).toEqual([v, e]);
        expect(grants.list("edit", 3).find((g) => g.id === e)?.perm).toBe("write");
        // 唯讀 key 即使傳 write 也會強制降為 read
        expect(grants.list("view", 3)).toEqual([{ id: v, client: "ChatGPT", host: "chatgpt.com", created: 2, used: null, role: "view", perm: "read" }]);
        expect(JSON.stringify(grants.list("edit", 3))).not.toContain("hash");
    });

    it("撤銷後馬上不能使用；唯讀的 key 不能撤銷可編輯的 key 建立的授權", () => {
        const e = grants.add("edit", "hash-e", "Claude", "claude.ai", 1, "write")!;
        const v = grants.add("view", "hash-v", "Claude", "claude.ai", 1)!;
        expect(grants.revoke("view", e)).toBe(false);
        expect(grants.use("hash-e", 2)).toMatchObject({ id: e, client: "Claude", host: "claude.ai", perm: "write" });
        expect([grants.revoke("edit", e), grants.revoke("edit", e)]).toEqual([true, false]);
        expect(grants.use("hash-e", 2)).toBeUndefined();
        expect(grants.revoke("view", v)).toBe(true);
        expect(grants.use("other", 2)).toBeUndefined();
    });

    it("使用的時間每天最多寫入一次", () => {
        grants.add("edit", "h", "Claude", "claude.ai", 0);
        for (const t of [1, 2, DAY, DAY + 1, DAY + 2]) expect(grants.use("h", t)).toBeTruthy();
        expect(writes).toHaveLength(2);
        expect(grants.list("edit", DAY + 2)[0].used).toBe(DAY + 1);
    });

    it("90 天沒有使用就失效，使用過會重新計算", () => {
        grants.add("edit", "used", "Claude", "claude.ai", 0);
        grants.add("edit", "idle", "Claude", "claude.ai", 0);
        expect(grants.use("used", 10 * DAY)).toBeTruthy();
        expect(grants.list("edit", IDLE_LIMIT - 1)).toHaveLength(2);
        expect(grants.use("idle", IDLE_LIMIT)).toBeUndefined();
        expect(grants.list("edit", IDLE_LIMIT)).toHaveLength(1);
        expect(grants.use("used", IDLE_LIMIT + 10 * DAY)).toBeUndefined();
    });

    it("舊資料表缺少 perm 欄位時會自動補上並預設 read", () => {
        const db = new DatabaseSync(":memory:");
        db.exec("CREATE TABLE grants (id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, client TEXT NOT NULL, host TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER, role TEXT NOT NULL)");
        db.prepare("INSERT INTO grants (id, hash, client, host, created, role) VALUES (?, ?, ?, ?, ?, ?)").run("old-1", "h1", "OldAI", "old.ai", 1, "edit");
        const migrated = new GrantTable({
            exec: (query, ...values) => {
                const rows = db.prepare(query).all(...values) as Record<string, unknown>[];
                return { toArray: () => rows };
            },
        });
        expect(migrated.list("edit", 2)[0]).toMatchObject({ id: "old-1", client: "OldAI", perm: "read" });
        expect(migrated.use("h1", 2)).toMatchObject({ id: "old-1", perm: "read" });
    });

    it("兩種 key 的名額分開計算，過期的授權不占名額", () => {
        for (let i = 0; i < MAX_GRANTS; i++) expect(grants.add("view", `v${i}`, "x", "a.com", 0)).toBeTruthy();
        expect(grants.add("view", "more", "x", "a.com", 1)).toBeUndefined();
        expect(grants.add("edit", "e", "x", "a.com", 1)).toBeTruthy();
        expect(grants.add("view", "later", "x", "a.com", IDLE_LIMIT)).toBeTruthy();
    });

    it("密鑰有 256 bits，每次都不同", () => {
        expect(newSecret()).toMatch(/^[0-9a-f]{64}$/);
        expect(newSecret()).not.toBe(newSecret());
    });

    it("檢查名稱、網域與 perm 的格式", () => {
        expect(readClient({ client: " Cla\u202eude\n ", host: "Claude.AI" })).toEqual({ client: "Claude", host: "claude.ai", perm: "read" });
        expect(readClient({ client: "Claude", host: "claude.ai", perm: "write" })).toEqual({ client: "Claude", host: "claude.ai", perm: "write" });
        expect(readClient({ client: "x", host: "localhost:8080" })?.host).toBe("localhost:8080");
        expect(readClient({ client: "x", host: "[::1]:8080" })?.host).toBe("[::1]:8080");
        const bad = [null, 1, {}, { client: "x" }, { client: " \n", host: "a.com" }, { client: "x".repeat(MAX_CLIENT + 1), host: "a.com" },
            { client: "x", host: "a".repeat(256) }, { client: "x", host: "https://a.com/" }, { client: "x", host: "<b>" }, { client: ["x"], host: "a.com" },
            { client: "x", host: "a.com", perm: "admin" }];
        for (const body of bad) expect(readClient(body)).toBeUndefined();
    });
});
