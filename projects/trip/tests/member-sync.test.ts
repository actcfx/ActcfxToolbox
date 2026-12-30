// 「我是誰」和成員同步：自訂名稱變成成員、線上的名稱和顏色跟著成員、內容相同時不重複送出
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { designSampleDoc } from "../src/design/docAdapter";
import { DEFAULT_MEMBER_COLORS, memberColor } from "../src/lib/members";
import { removeMember, updateMember } from "../src/lib/ops";
import { TripStore } from "../src/lib/store.svelte";
import type { TripEntry } from "../src/lib/trips";
import { logArray } from "../src/lib/ydoc";

interface User {
    name: string;
    color: string;
    item?: string;
}
const fakes = vi.hoisted(() => ({ users: [] as { name: string; color: string; item?: string }[] }));
vi.mock("y-partyserver/provider", () => ({
    default: class {
        wsconnected = false;
        state: Record<string, unknown> | null = null;
        awareness = {
            on: () => {},
            getLocalState: () => this.state,
            setLocalStateField: (field: string, value: User) => {
                this.state = { ...this.state, [field]: value };
                fakes.users.push(value);
            },
            getStates: () => new Map(),
        };
        on() {}
        connect() {}
        disconnect() {}
        destroy() {}
    },
}));

const fetched = vi.fn(async () => new Response("", { status: 500 }));
beforeEach(() => {
    fakes.users = [];
    fetched.mockClear();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal("location", { host: "example.com", protocol: "https:", origin: "https://example.com", pathname: "/trip/" });
    vi.stubGlobal("WebSocket", class {});
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("window", { setTimeout: () => 0, addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("fetch", fetched);
});
afterEach(() => vi.unstubAllGlobals());

const doc = () => {
    const d = designSampleDoc();
    return { ...d, members: d.members.map(({ payment: _p, ...m }) => m) };
};
/** 打開旅程，再寫入示範的資料 */
async function open(entry: Partial<TripEntry> = {}) {
    const store = new TripStore({ localId: "local_1", title: "", updated: 0, ...entry });
    await store.open();
    store.seed(doc());
    return store;
}
const cloud = (extra: Partial<TripEntry> = {}) => open({ localId: "room12345678", key: "room12345678.editsecret1234567890", role: "edit", ...extra });
const last = () => fakes.users.at(-1)!;

describe("自訂名稱", () => {
    it("沒有同名的成員時新增並選取，復原一次就拿掉", async () => {
        const store = await open();
        const before = store.data!.members.length;
        store.setNickname("  小新 ");
        const added = store.data!.members.at(-1)!;
        expect(store.data!.members).toHaveLength(before + 1);
        expect([added.name, store.me, store.who]).toEqual(["小新", added.id, "小新"]);
        expect(logArray(store.doc).toArray().at(-1)).toMatchObject({ who: "小新", summary: "新增成員 小新" });
        store.undo();
        expect(store.data!.members).toHaveLength(before);
        expect([store.canUndo, store.who]).toEqual([false, "訪客"]);
        store.redo();
        expect(store.who).toBe("小新");
        store.destroy();
    });

    it("已經有同名的成員時選取那個人，不新增；空白是取消選取", async () => {
        const store = await open();
        const { members } = store.data!;
        store.setNickname(` ${members[1].name} `);
        expect([store.me, store.canUndo]).toEqual([members[1].id, false]);
        expect(store.data!.members).toHaveLength(members.length);
        store.setNickname(" ");
        expect([store.me, store.who]).toEqual([undefined, "訪客"]);
        store.destroy();
    });

    it("唯讀連結只改顯示的名稱", async () => {
        const store = await open();
        store.entry = { ...store.entry, role: "view" };
        const { members } = store.data!;
        store.setNickname("小新");
        store.setNickname(members[0].name);
        expect([store.me, store.who]).toEqual([`name:${members[0].name}`, members[0].name]);
        expect(store.data!.members).toHaveLength(members.length);
        store.destroy();
    });

    it("還沒共用時不會開始共用；還沒完成加密的記號留著", async () => {
        const local = await open();
        local.setNickname("小新");
        expect([local.shared, fetched.mock.calls.length]).toEqual([false, 0]);
        local.destroy();

        const store = await cloud();
        store.entry = { ...store.entry, unsealed: true };
        const calls = fetched.mock.calls.length;
        store.setNickname("小新");
        expect([store.entry.unsealed, store.who, fetched.mock.calls.length]).toEqual([true, "小新", calls]);
        store.destroy();
    });
});

describe("線上的名稱和顏色", () => {
    it("跟著選的成員：載入資料、改名、改顏色和刪除後馬上更新", async () => {
        const store = await cloud();
        const guest = last();
        expect(guest.name).toBe("訪客");
        const { members } = store.data!;
        const id = members[1].id;
        store.setMe(id);
        expect(last()).toMatchObject({ name: members[1].name, color: memberColor(members, id) });
        store.run(updateMember, id, { name: "新名稱" });
        expect(last().name).toBe("新名稱");
        store.run(updateMember, id, { color: "#123456" });
        expect(last().color).toBe("#123456");
        store.run(removeMember, id);
        expect(last()).toEqual(guest);
        store.destroy();
    });

    it("沒有設定顏色的成員依順序，和畫面上的頭像相同", async () => {
        const store = await cloud();
        store.setNickname("小新");
        const n = store.data!.members.length - 1;
        expect(last().color).toBe(DEFAULT_MEMBER_COLORS[n % DEFAULT_MEMBER_COLORS.length]);
        store.destroy();
    });

    it("內容相同時不再送出，正在看的項目改變時才送出", async () => {
        const store = await cloud();
        store.setMe(store.data!.members[0].id);
        const sent = fakes.users.length;
        store.refresh();
        store.setPresence(undefined);
        store.run(updateMember, store.data!.members[1].id, { name: "別人" });
        expect(fakes.users).toHaveLength(sent);
        store.setPresence("item1");
        store.setPresence("item1");
        expect(fakes.users).toHaveLength(sent + 1);
        store.destroy();
    });
});
