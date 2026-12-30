// 共用的旅程的收款方式：加密、共用前清掉原本的文字、同時修改、讀不到時不蓋掉，以及伺服器和 AI 都拿不到內容
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { addMember, readDoc, removeMember, restoreDocSnapshot, updateMember } from "../src/lib/ops";
import { decryptPayment, encryptPayment, paymentKeyOf, withoutPayments } from "../src/lib/payment";
import { dropPlainPayments, hasPaymentHistory, purgeDeleted } from "../src/lib/paymentDoc";
import { PAYMENT_ENC_MAX, PAYMENT_MAX } from "../src/lib/schema";
import { applyCurrentTrip, TripStore } from "../src/lib/store.svelte";
import type { TripEntry } from "../src/lib/trips";
import { viewSecretOf } from "../src/lib/viewSecret";
import { diffDocs, toYaml } from "../src/lib/yaml";
import { createUndoManager } from "../src/lib/undo";
import { importPlain, logArray } from "../src/lib/ydoc";
import { encodeCurrentTrip } from "../worker/grant-state";
import { docRev } from "../worker/mutate";

const fakes = vi.hoisted(() => ({
    /** 連線時傳給伺服器的內容：第一次的狀態和之後的每一次修改 */
    sent: [] as Uint8Array[],
    cache: undefined as Uint8Array | undefined,
    steps: [] as string[],
    /** 告訴線上的人的名稱和顏色 */
    users: [] as unknown[],
}));
vi.mock("y-partyserver/provider", async () => {
    const { encodeStateAsUpdate } = await import("yjs");
    return {
        default: class {
            wsconnected = false;
            state: Record<string, unknown> | null = null;
            awareness = {
                on: () => {},
                getLocalState: () => this.state,
                setLocalStateField: (field: string, value: unknown) => {
                    this.state = { ...this.state, [field]: value };
                    fakes.users.push(value);
                },
                getStates: () => new Map(),
            };
            constructor(_host: string, _room: string, doc: Y.Doc) {
                fakes.steps.push("connect");
                fakes.sent.push(encodeStateAsUpdate(doc));
                doc.on("update", (u: Uint8Array) => void fakes.sent.push(u));
            }
            on() {}
            connect() {}
            disconnect() {}
            destroy() {}
        },
    };
});
vi.mock("y-indexeddb", async () => {
    const { applyUpdate, encodeStateAsUpdate } = await import("yjs");
    return {
        IndexeddbPersistence: class {
            whenSynced: Promise<unknown>;
            _db = Promise.resolve();
            constructor(_name: string, public doc: Y.Doc) {
                if (fakes.cache) applyUpdate(doc, fakes.cache, this);
                this.whenSynced = Promise.resolve(this);
            }
            async destroy() {}
        },
        storeState: async (idb: { doc: Y.Doc }) => {
            fakes.steps.push("compact");
            fakes.cache = encodeStateAsUpdate(idb.doc);
        },
        fetchUpdates: async () => {},
    };
});

const ID = "room12345678";
const EDIT = "editsecret1234567890";
const SECRET = "帳號 1234-5678-9012";
const OLD = "舊帳號 9999-8888-7777";
const GONE = "刪除的帳號 5555-4444";

/** 二進位內容裡有沒有這段文字（UTF-8 和 UTF-16） */
const has = (bytes: Uint8Array, text: string) => {
    const b = Buffer.from(bytes);
    return b.includes(Buffer.from(text, "utf8")) || b.includes(Buffer.from(text, "utf16le"));
};
const leaked = (bytes: Uint8Array) => [SECRET, OLD, GONE, "1234-5678", "9999-8888", "5555-4444"].filter((t) => has(bytes, t));

let saved: TripEntry[];
const entry = (extra: Partial<TripEntry> = {}): TripEntry => ({ localId: "local_1", title: "", updated: 0, ...extra });
const sharedEntry = (extra: Partial<TripEntry> = {}) => entry({ localId: ID, key: `${ID}.${EDIT}`, role: "edit", ...extra });
const until = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
    expect(ok()).toBe(true);
};
const plainTrip = () => withoutPayments(designSampleDoc());

beforeEach(() => {
    fakes.sent = [];
    fakes.cache = undefined;
    fakes.steps = [];
    fakes.users = [];
    saved = [];
    vi.stubGlobal("localStorage", {
        getItem: () => null,
        setItem: (_k: string, v: string) => {
            const [first] = JSON.parse(v) as TripEntry[];
            saved.push(first);
            if (first?.key) fakes.steps.push(first.unsealed ? "key" : "done");
        },
        removeItem: () => {},
    });
    vi.stubGlobal("location", { host: "example.com", protocol: "https:", origin: "https://example.com", pathname: "/trip/" });
    vi.stubGlobal("WebSocket", class {});
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("window", { setTimeout: () => 0, addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/trips") ? Response.json({ edit: `${ID}.${EDIT}`, view: `${ID}.${await viewSecretOf(ID, EDIT)}` }, { status: 201 }) : new Response("", { status: 500 }))));
});
afterEach(() => vi.unstubAllGlobals());

const local = async (seed = plainTrip()) => {
    vi.stubGlobal("indexedDB", undefined);
    const store = new TripStore(entry());
    await store.open();
    store.seed(seed);
    return store;
};
const shared = async () => {
    const store = await local();
    await store.share();
    return store;
};
const encOf = (store: TripStore, id: string) => store.data!.members.find((m) => m.id === id)?.paymentEnc;

describe("加密", () => {
    it("唯讀的密鑰的計算結果不變", async () => {
        expect(await viewSecretOf("abcdefghij12", "editsecret1234567890")).toBe("cfsuvzvcega343ahxd97");
    });

    it("可編輯和唯讀的連結都解得開；每次的密文不同；內容可以像密文、有好幾行或是最長的", async () => {
        const edit = await paymentKeyOf(`${ID}.${EDIT}`, "edit");
        const view = await paymentKeyOf(`${ID}.${await viewSecretOf(ID, EDIT)}`, "view");
        for (const text of [SECRET, "enc:v1:AAAA", "第一行\n第二行 🏦", "帳".repeat(PAYMENT_MAX)]) {
            const a = await encryptPayment(edit, "m1", text);
            const b = await encryptPayment(edit, "m1", text);
            expect(a).not.toBe(b);
            expect(a.slice(0, 23)).not.toBe(b.slice(0, 23));
            expect(a).toMatch(/^enc:v1:[A-Za-z0-9_-]+$/);
            expect(a.length).toBeLessThanOrEqual(PAYMENT_ENC_MAX);
            expect(await decryptPayment(view, "m1", a)).toBe(text);
            expect(await decryptPayment(edit, "m1", b)).toBe(text);
        }
        expect(edit.key.extractable).toBe(false);
    });

    it("別的金鑰、成員、旅程和損壞的內容都解不開", async () => {
        const key = await paymentKeyOf(`${ID}.${EDIT}`, "edit");
        const enc = await encryptPayment(key, "m1", SECRET);
        const fails = (k: typeof key, member: string, value: string) => expect(decryptPayment(k, member, value)).rejects.toThrow();
        await fails(await paymentKeyOf(`${ID}.${EDIT}`, "view"), "m1", enc);
        await fails(await paymentKeyOf(`${ID}.randomview1234567890`, "view"), "m1", enc);
        await fails(await paymentKeyOf(`room00000000.${EDIT}`, "edit"), "m1", enc);
        await fails({ ...key, tripId: "room00000000" }, "m1", enc);
        await fails(key, "m2", enc);
        const flip = enc.at(-5) === "A" ? "B" : "A";
        for (const bad of [`${enc.slice(0, -5)}${flip}${enc.slice(-4)}`, enc.slice(0, 20), "enc:v1:", "enc:v1:***", enc.replace("v1", "v2"), SECRET, ""]) await fails(key, "m1", bad);
    });
});

describe("開始共用", () => {
    it("修改、刪除和復原紀錄裡以前的內容都不會送出，其他的修改都還在", async () => {
        const store = await local();
        await store.setPayment("m1", OLD);
        await store.setPayment("m1", SECRET);
        await store.setPayment("m2", GONE);
        await store.setPayment("m2", "");
        const id = store.run(addMember, "離開的人")!;
        await store.setPayment(id, GONE);
        store.run(removeMember, id);
        store.run(updateMember, "m2", { name: "改過的名字" });
        store.undo();
        store.redo();
        expect(leaked(Y.encodeStateAsUpdate(store.doc)).length).toBeGreaterThan(3);
        const before = withoutPayments(store.data!);

        await store.share();
        expect(fakes.sent).toHaveLength(1);
        expect(leaked(fakes.sent[0])).toEqual([]);
        expect(leaked(Y.encodeStateAsUpdate(store.doc))).toEqual([]);
        expect(hasPaymentHistory(store.doc)).toBe(false);
        expect(withoutPayments(store.data!)).toEqual(before);
        expect(store.data!.members.some((m) => m.payment)).toBe(false);
        expect(store.payments).toEqual({ m1: { text: SECRET, sealed: true } });
        expect(store.canUndo || store.canRedo).toBe(false);

        // 之後可以繼續修改和復原，送出的只有密文
        store.run(updateMember, "m2", { name: "共用後" });
        await store.setPayment("m1", OLD);
        expect(store.payments.m1).toEqual({ text: OLD, sealed: true });
        store.undo();
        expect(store.payments.m1).toEqual({ text: SECRET, sealed: true });
        store.redo();
        expect(store.payments.m1).toEqual({ text: OLD, sealed: true });
        store.undo();
        store.undo();
        expect(store.data!.members.find((m) => m.id === "m2")!.name).toBe("改過的名字");
        for (const update of fakes.sent) expect(leaked(update)).toEqual([]);
        // 伺服器收到的內容和這台裝置相同
        const server = new Y.Doc();
        for (const update of fakes.sent) Y.applyUpdate(server, update);
        expect(readDoc(server)).toEqual(store.data);
        expect(JSON.stringify(logArray(server).toArray())).toContain("修改收款方式");
        store.destroy();
    });

    it("已經不在復原紀錄裡、但是還被保留的內容也清掉", () => {
        const doc = new Y.Doc();
        importPlain(doc, plainTrip());
        const undo = createUndoManager(doc);
        updateMember(doc, "我", "m1", { payment: OLD });
        updateMember(doc, "我", "m1", { payment: null });
        // Yjs 跳過不能復原的步驟時，不會取消保留
        undo.undoStack = [];
        undo.clear();
        expect(hasPaymentHistory(doc)).toBe(true);
        purgeDeleted(doc);
        expect(hasPaymentHistory(doc)).toBe(false);
        expect(leaked(Y.encodeStateAsUpdate(doc))).toEqual([]);
    });

    it("沒有填過收款方式時，復原紀錄留著", async () => {
        const store = await local();
        store.run(updateMember, "m2", { name: "改過的名字" });
        await store.share();
        expect(store.canUndo).toBe(true);
        store.destroy();
    });

    it("建立失敗時仍然是這台裝置的旅程，內容不變", async () => {
        const store = await local();
        await store.setPayment("m1", SECRET);
        vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
        await expect(store.share()).rejects.toThrow();
        expect(store.shared).toBe(false);
        expect(store.payments.m1).toEqual({ text: SECRET });
        expect(store.canUndo).toBe(true);
        expect(fakes.sent).toEqual([]);
        store.destroy();
    });

    it("加密時又修改，用最新的內容", async () => {
        const store = await local();
        await store.setPayment("m1", OLD);
        const real = crypto.subtle.encrypt.bind(crypto.subtle);
        const spy = vi.spyOn(crypto.subtle, "encrypt").mockImplementationOnce(async (...args) => {
            void store.setPayment("m1", SECRET);
            return real(...args);
        });
        await store.share();
        spy.mockRestore();
        expect(store.payments.m1).toEqual({ text: SECRET, sealed: true });
        expect(leaked(fakes.sent[0])).toEqual([]);
        store.destroy();
    });

    it("先記住 key，再換成密文並寫入本機快取，最後才連線", async () => {
        vi.stubGlobal("indexedDB", {});
        const store = new TripStore(entry());
        await store.open();
        store.seed(plainTrip());
        await store.setPayment("m1", SECRET);
        fakes.steps = [];
        await store.share();
        expect(fakes.steps.filter((s, i, all) => s !== all[i - 1])).toEqual(["key", "compact", "done", "connect"]);
        expect(leaked(fakes.cache!)).toEqual([]);
        expect(saved.at(-1)).not.toHaveProperty("unsealed");
        store.destroy();
    });

    it("共用到一半就關閉網頁：下次打開時先換成密文才連線", async () => {
        const doc = new Y.Doc();
        importPlain(doc, plainTrip());
        updateMember(doc, "我", "m1", { payment: SECRET });
        fakes.cache = Y.encodeStateAsUpdate(doc);
        vi.stubGlobal("indexedDB", {});
        const store = new TripStore(sharedEntry({ unsealed: true }));
        await store.open();
        expect(fakes.steps.at(-1)).toBe("connect");
        expect(leaked(fakes.sent[0])).toEqual([]);
        expect(leaked(fakes.cache!)).toEqual([]);
        expect(store.payments.m1).toEqual({ text: SECRET, sealed: true });
        expect(store.entry).not.toHaveProperty("unsealed");
        store.destroy();
    });

    it("不能加密的網頁：有收款方式時不開始共用，沒有時照常", async () => {
        const store = await local();
        await store.setPayment("m1", SECRET);
        vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
        await expect(store.share()).rejects.toThrow("https");
        expect(fetch).not.toHaveBeenCalled();
        expect(store.shared).toBe(false);
        await store.setPayment("m1", "");
        vi.stubGlobal("fetch", vi.fn(async () => Response.json({ edit: `${ID}.${EDIT}`, view: `${ID}.x` })));
        await store.share();
        expect(store.shared).toBe(true);
        expect(leaked(fakes.sent[0])).toEqual([]);
        store.destroy();
    });
});

describe("共用以後的修改", () => {
    it("連續儲存只寫最後的內容；相同的內容不寫入；清空就是刪除", async () => {
        const store = await shared();
        await Promise.all([store.setPayment("m1", OLD), store.setPayment("m1", SECRET), store.setPayment("m1", SECRET)]);
        expect(store.payments.m1).toEqual({ text: SECRET, sealed: true });
        const stored = encOf(store, "m1");
        const n = store.log.length;
        await store.setPayment("m1", SECRET);
        expect(encOf(store, "m1")).toBe(stored);
        expect(store.log).toHaveLength(n);
        expect(store.log.filter((l) => l.summary === "修改收款方式")).toHaveLength(2);
        await store.setPayment("m1", "");
        expect(encOf(store, "m1")).toBeUndefined();
        expect(store.payments).toEqual({});
        store.destroy();
    });

    it("加密時成員被刪除，或馬上關閉旅程", async () => {
        const store = await shared();
        const id = store.run(addMember, "新的人")!;
        const n = store.log.length;
        const saving = store.setPayment(id, SECRET);
        store.run(removeMember, id);
        expect(await saving).toBe(true);
        expect(store.log.length).toBe(n + 1);

        // 關閉旅程以前輸入的內容仍然會寫入和送出
        const last = store.setPayment("m1", SECRET);
        store.destroy();
        await last;
        const server = new Y.Doc();
        for (const update of fakes.sent) Y.applyUpdate(server, update);
        const key = await paymentKeyOf(`${ID}.${EDIT}`, "edit");
        expect(await decryptPayment(key, "m1", readDoc(server).members.find((m) => m.id === "m1")!.paymentEnc!)).toBe(SECRET);
        for (const update of fakes.sent) expect(leaked(update)).toEqual([]);
    });

    it("其他裝置的修改：解開以前維持原本的內容，不會先顯示錯誤", async () => {
        const store = await shared();
        await store.setPayment("m1", OLD);
        const key = await paymentKeyOf(`${ID}.${EDIT}`, "edit");
        const seen: string[] = [];
        updateMember(store.doc, "別人", "m1", { paymentEnc: await encryptPayment(key, "m1", SECRET) });
        updateMember(store.doc, "別人", "m2", { paymentEnc: await encryptPayment(key, "m2", GONE) });
        store.refresh();
        seen.push(JSON.stringify(store.payments));
        expect(store.payments).toEqual({ m1: { text: OLD, sealed: true }, m2: { text: "", state: "loading" } });
        await until(() => store.payments.m2.text === GONE);
        expect(store.payments).toEqual({ m1: { text: SECRET, sealed: true }, m2: { text: GONE, sealed: true } });
        expect(seen.join()).not.toMatch(/enc:|failed/);
        store.destroy();
    });

    it("讀不到的內容：空白不會蓋掉，填了新的內容才會換掉", async () => {
        const store = await shared();
        await store.setPayment("m2", SECRET);
        updateMember(store.doc, "別人", "m1", { paymentEnc: "enc:v1:damaged" });
        store.refresh();
        await until(() => store.payments.m1.state === "failed");
        await store.setPayment("m1", "");
        expect(encOf(store, "m1")).toBe("enc:v1:damaged");
        // 別的成員的密文搬過來也讀不到
        updateMember(store.doc, "別人", "m1", { paymentEnc: encOf(store, "m2") });
        store.refresh();
        await until(() => store.payments.m1.state === "failed");
        await store.setPayment("m1", OLD);
        expect(store.payments.m1).toEqual({ text: OLD, sealed: true });
        store.destroy();
    });

    it("不能加密的網頁：看不到內容，修改和清空都不寫入", async () => {
        const store = await shared();
        await store.setPayment("m1", SECRET);
        const state = Y.encodeStateAsUpdate(store.doc);
        store.destroy();
        vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
        const http = new TripStore(sharedEntry());
        Y.applyUpdate(http.doc, state);
        await http.open();
        expect(http.payments).toEqual({ m1: { text: "", state: "locked" } });
        const stored = encOf(http, "m1");
        expect(await http.setPayment("m1", "")).toBe(true);
        expect(await http.setPayment("m1", OLD)).toBe(false);
        expect(await http.setPayment("m2", OLD)).toBe(false);
        expect(encOf(http, "m1")).toBe(stored);
        expect(encOf(http, "m2")).toBeUndefined();
        expect(leaked(Y.encodeStateAsUpdate(http.doc))).toEqual([]);
        http.destroy();
    });
});

describe("唯讀連結、AI 和快照", () => {
    const sealedDoc = async () => {
        const store = await shared();
        await store.setPayment("m1", SECRET);
        const doc = new Y.Doc();
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(store.doc));
        store.destroy();
        return doc;
    };

    it("唯讀連結解得開；隨機產生的舊唯讀連結顯示讀不到", async () => {
        const update = encodeCurrentTrip(await sealedDoc(), { sealed: true });
        for (const [secret, view] of [[await viewSecretOf(ID, EDIT), { text: SECRET, sealed: true }], ["randomview1234567890", { text: "", state: "failed" }]] as const) {
            const store = new TripStore(sharedEntry({ key: `${ID}.${secret}`, role: "view" }));
            applyCurrentTrip(store.doc, update);
            store.refresh();
            expect(store.payments.m1).toEqual({ text: "", state: "loading" });
            await until(() => store.payments.m1.state !== "loading");
            expect(store.payments.m1).toEqual(view);
            await store.setPayment("m1", OLD);
            expect(encOf(store, "m1")).toMatch(/^enc:v1:/);
            store.destroy();
        }
    });

    it("AI 的授權、YAML、差異和版本號都沒有原本的內容和密文", async () => {
        const doc = await sealedDoc();
        const data = readDoc(doc);
        const enc = data.members.find((m) => m.id === "m1")!.paymentEnc!;
        const grant = encodeCurrentTrip(doc);
        expect(has(encodeCurrentTrip(doc, { sealed: true }), enc)).toBe(true);
        for (const text of [enc, "enc:v1", "paymentEnc", ...[SECRET, "1234-5678"]]) {
            expect(has(grant, text)).toBe(false);
            expect(toYaml(data)).not.toContain(text);
        }
        expect(diffDocs(data, withoutPayments(data)).map((d) => d.label)).toEqual([expect.stringMatching(/（收款方式）$/)]);
        const seen = new Y.Doc();
        Y.applyUpdate(seen, grant);
        expect(await docRev(readDoc(seen))).toBe(await docRev(data));
        expect(JSON.stringify(logArray(doc).toArray())).not.toMatch(/enc:|1234/);
    });

    it("沒有加密的內容：唯讀和 AI 都拿不到，伺服器會拿掉", async () => {
        const doc = await sealedDoc();
        updateMember(doc, "舊版", "m2", { payment: GONE });
        for (const sealed of [true, false]) expect(leaked(encodeCurrentTrip(doc, { sealed }))).toEqual([]);
        expect(dropPlainPayments(doc)).toBe(true);
        expect(leaked(Y.encodeStateAsUpdate(doc))).toEqual([]);
        expect(dropPlainPayments(doc)).toBe(false);
        expect(readDoc(doc).members.find((m) => m.id === "m1")!.paymentEnc).toMatch(/^enc:v1:/);
    });

    it("還原快照後讀得到，也可以復原", async () => {
        const store = await shared();
        await store.setPayment("m1", OLD);
        const snap = store.data!;
        await store.setPayment("m1", SECRET);
        restoreDocSnapshot(store.doc, "我", snap, 1);
        store.refresh();
        expect(store.payments.m1).toEqual({ text: OLD, sealed: true });
        store.undo();
        expect(store.payments.m1).toEqual({ text: SECRET, sealed: true });
        store.destroy();
    });
});
