import { describe, expect, it } from "vitest";
import { diffDocs, parseYaml, toYaml } from "../src/lib/yaml";
import { sampleTrip } from "../src/lib/sample";
import { jsonSchema } from "../src/lib/schema";

describe("yaml", () => {
    it("round-trips: export then import gives the same data", () => {
        const text = toYaml(sampleTrip());
        const r = parseYaml(text);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.doc).toEqual(sampleTrip());
    });

    it("quotes times and dates for YAML 1.1 tools", () => {
        const text = toYaml(sampleTrip());
        expect(text).toContain('start: "12:00"');
        expect(text).toContain('date: "2027-03-01"');
    });

    it("reports errors with path and line", () => {
        const text = toYaml(sampleTrip()).replace('start: "12:00"', 'start: "25:00"');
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
        b.days[0].items.reverse();
        b.days[1].items.push({ id: "n", title: "新項目" });
        const kinds = diffDocs(a, b).map((d) => `${d.kind}:${d.path}`);
        expect(kinds).toContain("change:places.p_sensoji");
        expect(kinds).toContain("add:places.p_x");
        expect(kinds).toContain("change:days.2027-03-01");
        expect(kinds).toContain("add:days.2027-03-02.n");
    });

    it("produces a JSON schema", () => {
        const s = jsonSchema() as { properties: Record<string, unknown> };
        expect(Object.keys(s.properties)).toContain("days");
    });
});
