import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { importPlain, rootMap } from "../src/lib/ydoc";
import { addItem, addStay, createTrip, moveItem, readDoc, removePlace, reorderDay, swapAlternative, updateItem } from "../src/lib/ops";
import { sampleTrip } from "../src/lib/sample";
import { logArray } from "../src/lib/ydoc";

function sync(a: Y.Doc, b: Y.Doc) {
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
}

describe("ydoc", () => {
    it("round-trips the sample trip", () => {
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        expect(readDoc(doc)).toEqual(sampleTrip());
    });

    it("merges by id and keeps untouched Y.Maps", () => {
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        const places = rootMap(doc).get("places") as Y.Array<Y.Map<unknown>>;
        const sensoji = places.get(3);
        const next = sampleTrip();
        next.places[3].duration = 120;
        next.places.push({ id: "p_new", name: "新地點", category: "food" });
        next.places = next.places.filter((p) => p.id !== "p_ueno");
        importPlain(doc, next);
        expect(places.get(3)).toBe(sensoji);
        expect(readDoc(doc).places.map((p) => p.id)).toEqual(next.places.map((p) => p.id));
        expect(readDoc(doc).places[3].duration).toBe(120);
    });

    it("concurrent edits to different fields of the same place both survive", () => {
        const a = new Y.Doc();
        importPlain(a, sampleTrip());
        const b = new Y.Doc();
        sync(a, b);
        const pa = sampleTrip();
        pa.places[3].duration = 100;
        const pb = sampleTrip();
        pb.places[3].notes = "早上人少";
        importPlain(a, pa);
        importPlain(b, pb);
        sync(a, b);
        const p = readDoc(a).places[3];
        expect(p.duration).toBe(100);
        expect(p.notes).toBe("早上人少");
        expect(readDoc(a)).toEqual(readDoc(b));
    });
});

describe("ops", () => {
    it("creates a trip with one day per date", () => {
        const doc = new Y.Doc();
        createTrip(doc, "小明", { title: "測試", start: "2027-05-01", end: "2027-05-03", timezone: "Asia/Seoul", currency: "KRW", settlementCurrency: "TWD", members: ["小明", "小華"] });
        const d = readDoc(doc);
        expect(d.days.map((x) => x.date)).toEqual(["2027-05-01", "2027-05-02", "2027-05-03"]);
        expect(d.members.map((m) => m.name)).toEqual(["小明", "小華"]);
        expect(logArray(doc).toArray()[0].summary).toContain("建立行程");
    });

    it("adds, moves, reorders and updates items with a change log", () => {
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        const id = addItem(doc, "小華", "2027-03-02", { place: "p_ueno" });
        addItem(doc, "小華", "2027-03-02", { title: "午餐" });
        moveItem(doc, "小華", "2027-03-01", "i_skytree", "2027-03-02", 0);
        let d2 = readDoc(doc).days[1];
        expect(d2.items.map((i) => i.place ?? i.title)).toEqual(["p_skytree", "p_ueno", "午餐"]);
        reorderDay(doc, "小華", "2027-03-02", [d2.items[2].id, id]);
        d2 = readDoc(doc).days[1];
        expect(d2.items.map((i) => i.place ?? i.title)).toEqual(["午餐", "p_ueno", "p_skytree"]);
        updateItem(doc, "小華", "2027-03-02", id, { start: "13:00", notes: null });
        expect(readDoc(doc).days[1].items[1].start).toBe("13:00");
        const log = logArray(doc).toArray();
        expect(log.length).toBe(5);
        expect(log.every((l) => l.who === "小華")).toBe(true);
    });

    it("adding an item removes it from the day's unscheduled list", () => {
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        addItem(doc, "x", "2027-03-01", { place: "p_ueno" });
        expect(readDoc(doc).days[0].unscheduled).toBeUndefined();
    });

    it("swaps the main plan with an alternative", () => {
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        swapAlternative(doc, "x", "2027-03-01", "i_skytree", "p_aquarium");
        const it = readDoc(doc).days[0].items[3];
        expect(it.place).toBe("p_aquarium");
        expect(it.alternatives).toEqual(["p_skytree"]);
    });

    it("removing a place keeps its items as free items", () => {
        const doc = new Y.Doc();
        importPlain(doc, sampleTrip());
        removePlace(doc, "x", "p_kappabashi");
        removePlace(doc, "x", "p_sensoji");
        const it = readDoc(doc).days[0].items[2];
        expect(it.place).toBeUndefined();
        expect(it.title).toBe("淺草寺");
        expect(it.ifEarly).toEqual([{ place: "p_cafe", duration: 40 > 0 ? 30 : 0 }]);
    });

    it("stays generate check-in and check-out items in time order", () => {
        const doc = new Y.Doc();
        createTrip(doc, "x", { title: "t", start: "2027-03-01", end: "2027-03-03", timezone: "Asia/Tokyo", currency: "JPY", settlementCurrency: "TWD", members: ["a"] });
        addItem(doc, "x", "2027-03-02", { title: "早上", start: "09:00" });
        addItem(doc, "x", "2027-03-02", { title: "下午", start: "16:00" });
        const docPlain = readDoc(doc);
        expect(docPlain.days[1].items).toHaveLength(2);
        importPlain(doc, { ...readDoc(doc), places: [{ id: "h1", name: "A", category: "hotel" }, { id: "h2", name: "B", category: "hotel" }] });
        addStay(doc, "x", { place: "h1", checkIn: { date: "2027-03-01", time: "15:00" }, checkOut: { date: "2027-03-02", time: "11:00" } });
        addStay(doc, "x", { place: "h2", checkIn: { date: "2027-03-02", time: "15:00" }, checkOut: { date: "2027-03-03", time: "10:00" } });
        const d = readDoc(doc);
        expect(d.days[0].items.map((i) => i.kind)).toEqual(["checkin"]);
        expect(d.days[1].items.map((i) => i.kind ?? i.title)).toEqual(["早上", "checkout", "checkin", "下午"]);
        expect(d.days[2].items.map((i) => i.kind)).toEqual(["checkout"]);
    });
});
