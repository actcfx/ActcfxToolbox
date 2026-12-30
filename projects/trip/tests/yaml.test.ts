import { describe, expect, it } from "vitest";
import { diffDocs, parseYaml, toYaml } from "../src/lib/yaml";
import { withoutPayments } from "../src/lib/payment";
import { sampleTrip } from "../src/lib/sample";
import { jsonSchema } from "../src/lib/schema";

describe("yaml", () => {
    it("round-trips: export then import gives the same data", () => {
        const doc = withoutPayments(sampleTrip());
        doc.days[2].items[2].travel = {
            mode: "transit",
            minutes: 25,
            pinned: true,
            depart: "13:05",
            arrive: "13:30",
            steps: [
                { mode: "shinkansen", line: "東海道新幹線", trainType: "のぞみ", trainNo: "27 號", from: "東京", to: "新大阪", depart: "13:05", arrive: "13:20", minutes: 15 },
                { mode: "subway", line: "御堂筋線", minutes: 5, link: { kind: "transfer", station: "新大阪", minutes: 5 } },
            ],
        };
        const text = toYaml(doc);
        const r = parseYaml(text);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.doc).toEqual(doc);
    });

    it("quotes times and dates for YAML 1.1 tools", () => {
        const text = toYaml(sampleTrip());
        expect(text).toContain('start: "12:00"');
        expect(text).toContain('date: "2027-03-01"');
    });

    it("reports errors with path and line", () => {
        const text = toYaml(sampleTrip()).replace('start: "12:00"', 'start: "30:00"');
        const r = parseYaml(text);
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.errors[0].path).toBe("days.0.items.0.start");
            expect(r.errors[0].line).toBeGreaterThan(1);
        }
    });

    it("reports YAML syntax errors", () => {
        const r = parseYaml("trip: [unclosed");
        expect(r.ok).toBe(false);
    });

    it("accepts unquoted single-digit hours from hand edits", () => {
        const text = toYaml(sampleTrip()).replace('start: "12:00"', "start: 9:05");
        const r = parseYaml(text);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.doc.days[0].items[0].start).toBe("09:05");
    });

    it("lists the differences before import", () => {
        const a = sampleTrip();
        const b = sampleTrip();
        b.places[3].duration = 60;
        b.places.push({ id: "p_x", name: "新", category: "food" });
        b.pool.push({ id: "pool_new", place: "p_x" });
        b.pool[0].notes = "改";
        b.days[0].items.reverse();
        b.days[1].items.push({ id: "n", title: "新項目" });
        const kinds = diffDocs(a, b).map((d) => `${d.kind}:${d.path}`);
        expect(kinds).toContain("change:places.p_sensoji");
        expect(kinds).toContain("add:places.p_x");
        expect(kinds).toContain("add:pool.pool_new");
        expect(kinds).toContain("change:pool.pool_ueno");
        expect(kinds).toContain("change:days.2027-03-01");
        expect(kinds).toContain("add:days.2027-03-02.n");
    });

    it("round-trips expense time (including 30h clock) and shop and rejects invalid time", () => {
        const doc = withoutPayments(sampleTrip());
        doc.expenses[0] = { ...doc.expenses[0], time: "25:30", shop: "淺草今半" };
        const text = toYaml(doc);
        expect(text).toContain('time: "25:30"');
        expect(text).toContain("shop: 淺草今半");
        const ok = parseYaml(text);
        expect(ok.ok).toBe(true);
        if (ok.ok) expect(ok.doc.expenses[0]).toMatchObject({ time: "25:30", shop: "淺草今半" });

        const bad = parseYaml(text.replace('time: "25:30"', 'time: "30:00"'));
        expect(bad.ok).toBe(false);
        if (!bad.ok) expect(bad.errors[0].path).toBe("expenses.0.time");
    });

    it("produces a JSON schema", () => {
        const s = jsonSchema() as { properties: Record<string, unknown> };
        expect(Object.keys(s.properties)).toContain("days");
        expect(Object.keys(s.properties)).toContain("pool");
    });
});
