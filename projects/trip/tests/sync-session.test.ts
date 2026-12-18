import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { LOCAL_ORIGIN, readDoc, restoreDocSnapshot } from "../src/lib/ops";
import { diffDocs } from "../src/lib/yaml";
import { importPlain, list, rootMap } from "../src/lib/ydoc";
import {
    entryFromKey,
    findEntryByTripId,
    loadEntries,
    parseHashRoute,
    resolveWho,
    saveEntry,
    tripIdOf,
    type TripEntry,
} from "../src/lib/trips";
import { designSampleDoc } from "../src/design/docAdapter";

function installMemoryStorage(): void {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
    });
}

describe("trips & hash routing", () => {
    beforeEach(() => {
        installMemoryStorage();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("parses #/k/<key> and #/t/<localId> routes safely", () => {
        expect(parseHashRoute("#/k/room123abc.editsecret4567890")).toEqual({
            kind: "key",
            key: "room123abc.editsecret4567890",
        });
        expect(parseHashRoute("#/t/local_01ab23cd")).toEqual({
            kind: "local",
            localId: "local_01ab23cd",
        });
        expect(parseHashRoute("#/t/id%20space?foo=1")).toEqual({
            kind: "local",
            localId: "id space",
        });
        expect(parseHashRoute("")).toEqual({ kind: "none" });
        expect(parseHashRoute("#/unknown")).toEqual({ kind: "none" });
    });

    it("finds entries by localId or tripId and deduplicates same-device view links", async () => {
        const localEntry: TripEntry = {
            localId: "local_abcdef123456",
            title: "東京四日遊",
            key: "trip999aaa.editsecret123456",
            viewKey: "trip999aaa.viewsecret123456",
            role: "edit",
            updated: 1000,
        };
        saveEntry(localEntry);

        expect(tripIdOf(localEntry)).toBe("trip999aaa");
        expect(findEntryByTripId("trip999aaa")?.localId).toBe("local_abcdef123456");

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ role: "view" }), { status: 200 })),
        );

        const resolved = await entryFromKey("trip999aaa.viewsecret123456");
        expect(resolved?.localId).toBe("local_abcdef123456");
        expect(resolved?.role).toBe("edit");
        expect(resolved?.key).toBe("trip999aaa.editsecret123456");
        expect(loadEntries()).toHaveLength(1);
    });

    it("falls back to cached entry offline and rejects 403 invalid keys", async () => {
        saveEntry({
            localId: "trip888bbb",
            title: "大阪快閃",
            key: "trip888bbb.validsecret1234567",
            role: "edit",
            updated: 1000,
        });

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new Error("network down");
            }),
        );
        const offlineHit = await entryFromKey("trip888bbb.validsecret1234567");
        expect(offlineHit?.title).toBe("大阪快閃");

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("forbidden", { status: 403 })),
        );
        const denied = await entryFromKey("trip888bbb.wrongsecret1234567");
        expect(denied).toBeUndefined();
    });

    it("resolves user identity from member list or custom nickname", () => {
        const members = [
            { id: "m1", name: "華" },
            { id: "m2", name: "美" },
        ];
        expect(resolveWho(members, undefined)).toBe("訪客");
        expect(resolveWho(members, "m1")).toBe("華");
        expect(resolveWho(members, "name:旅人小新")).toBe("旅人小新");
        expect(resolveWho(members, "name:   ")).toBe("訪客");
        expect(resolveWho(members, "missing")).toBe("訪客");
    });

    it("restores a snapshot in one LOCAL_ORIGIN commit that can be undone in 1 step", () => {
        const doc = new Y.Doc();
        const initial = designSampleDoc();
        importPlain(doc, initial, { auto: true });

        const undo = new Y.UndoManager(rootMap(doc), {
            trackedOrigins: new Set([LOCAL_ORIGIN]),
            captureTimeout: 0,
        });

        // 先模擬一次修改：把第一天「淺草寺」加上自訂停留時間 45 分
        doc.transact(() => {
            const d0 = list(rootMap(doc), "days").get(0);
            const items = list(d0, "items");
            items.get(2).set("duration", 45);
        }, LOCAL_ORIGIN);
        expect(readDoc(doc).days[0].items[2].duration).toBe(45);

        // 差異預覽應顯示地點名稱而非內部 p_sensoji ID
        const lines = diffDocs(readDoc(doc), initial);
        expect(lines.some((l) => l.path === "days.2027-03-01.sensoji" && l.label.includes("淺草寺"))).toBe(true);

        // 還原回初始快照（sensoji 恢復成不覆寫地點預設 duration）
        restoreDocSnapshot(doc, "華", initial, 12);
        expect(readDoc(doc).days[0].items[2].duration).toBeUndefined();

        // 復原一次即回到 45
        undo.undo();
        expect(readDoc(doc).days[0].items[2].duration).toBe(45);

        // 重做一次即再度還原為 undefined
        undo.redo();
        expect(readDoc(doc).days[0].items[2].duration).toBeUndefined();

        undo.destroy();
        doc.destroy();
    });
});
