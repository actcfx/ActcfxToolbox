import { beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { AUTO_ORIGIN, commit, LOCAL_ORIGIN } from "../src/lib/ops";
import { createUndoManager } from "../src/lib/undo";
import { importPlain, list, rootMap } from "../src/lib/ydoc";
import { designSampleDoc } from "../src/design/docAdapter";

let doc: Y.Doc;
let undo: Y.UndoManager;

const day = (d = doc) => list(rootMap(d), "days").get(0);
const item = (i: number, d = doc) => list(day(d), "items").get(i);
const mode = (i: number, d = doc) => (item(i, d).get("travel") as { mode: string } | undefined)?.mode;
const local = (fn: () => void) => commit(doc, "我", "修改", fn, LOCAL_ORIGIN);
const auto = (fn: () => void) => commit(doc, "我", "", fn, AUTO_ORIGIN);
const set = (i: number, m: string, d = doc) => item(i, d).set("travel", { mode: m });

beforeEach(() => {
    doc = new Y.Doc();
    undo = createUndoManager(doc);
    importPlain(doc, designSampleDoc(), AUTO_ORIGIN);
});

describe("復原：系統寫回的結果算在使用者的那一步", () => {
    it("改成自動計算後，復原和重做只影響這一步", () => {
        local(() => item(1).set("title", "前一步"));
        local(() => set(3, "drive"));
        auto(() => set(3, "drive-result"));
        undo.undo();
        expect(mode(3)).toBe("transit");
        expect(item(1).get("title")).toBe("前一步");
        undo.redo();
        expect(mode(3)).toBe("drive-result");
        undo.undo();
        undo.undo();
        expect(mode(3)).toBe("transit");
        expect(item(1).get("title")).toBeUndefined();
    });

    it("使用者刪除欄位、系統再寫入結果，復原後回到刪除前的內容", () => {
        local(() => item(3).delete("travel"));
        auto(() => set(3, "auto"));
        auto(() => set(3, "auto-2"));
        undo.undo();
        expect(mode(3)).toBe("transit");
    });

    it("連續修改同一個欄位，每次復原退一步；復原之後系統再寫入，也能繼續復原和重做", () => {
        local(() => set(3, "walk"));
        auto(() => set(3, "walk-result"));
        local(() => set(3, "drive"));
        auto(() => set(3, "drive-result"));
        undo.undo();
        expect(mode(3)).toBe("walk-result");
        auto(() => set(3, "walk-again"));
        undo.undo();
        expect(mode(3)).toBe("transit");
        auto(() => set(3, "transit-again"));
        undo.redo();
        expect(mode(3)).toBe("walk-again");
        undo.redo();
        expect(mode(3)).toBe("drive-result");
    });

    it("系統寫入其他欄位時，復原不會刪除那個欄位", () => {
        local(() => item(1).set("title", "我的修改"));
        auto(() => day().set("back", { name: "飯店", travel: { mode: "walk" } }));
        undo.undo();
        expect(item(1).get("title")).toBeUndefined();
        expect(day().get("back")).toMatchObject({ name: "飯店" });
    });
});

describe("復原：不蓋掉其他人的修改", () => {
    const sync = (a: Y.Doc, b: Y.Doc) => Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), "remote");
    let other: Y.Doc;
    beforeEach(() => {
        other = new Y.Doc();
        sync(doc, other);
    });

    it("結果寫回後，其他人又改了同一個欄位", () => {
        local(() => set(3, "drive"));
        auto(() => set(3, "drive-result"));
        sync(doc, other);
        set(3, "other", other);
        sync(other, doc);
        undo.undo();
        expect(mode(3)).toBe("other");
    });

    it("其他人改了同一個欄位後，系統才寫入結果", () => {
        local(() => set(3, "drive"));
        sync(doc, other);
        set(3, "other", other);
        sync(other, doc);
        auto(() => set(3, "other-result"));
        undo.undo();
        expect(mode(3)).toBe("other-result");
    });

    it("復原的結果會同步給其他人", () => {
        local(() => set(3, "drive"));
        auto(() => set(3, "drive-result"));
        sync(doc, other);
        undo.undo();
        sync(doc, other);
        expect(mode(3, other)).toBe("transit");
    });
});
