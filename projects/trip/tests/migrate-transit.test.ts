import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));
vi.mock("partyserver", () => ({ getServerByName: vi.fn() }));
vi.mock("y-partyserver", () => ({ YServer: class {} }));

import { inferAirportFromName, migrateLegacyFlightItem, migrateLegacyFlights, writeMigrateLegacyFlights } from "../src/lib/migrateTransit";
import { AUTO_ORIGIN, readDoc } from "../src/lib/ops";
import { createUndoManager } from "../src/lib/undo";
import { parseYaml, toYaml } from "../src/lib/yaml";
import { importPlain, toPlain } from "../src/lib/ydoc";
import { docToDesignView } from "../src/design/docAdapter";
import { applyTripMutation, MutateRequest } from "../worker/mutate";
import { TripRoom } from "../worker/room";

function makeLegacyRawDoc(items: Record<string, unknown>[], places: Record<string, unknown>[] = []) {
    return {
        schemaVersion: 2,
        trip: {
            title: "舊版班機自動升級測試",
            start: "2027-03-01",
            end: "2027-03-02",
            timezone: "Asia/Tokyo",
            currency: "JPY",
            rates: {},
            dayStart: "09:00",
        },
        members: [],
        places,
        pool: [],
        stays: [],
        bookings: [],
        days: [
            { date: "2027-03-01", startTime: "09:00", items },
            { date: "2027-03-02", startTime: "09:00", items: [] },
        ],
        expenses: [],
        settlement: { currency: "JPY", byCurrency: false, paid: [] },
    };
}

describe("automatic legacy flight -> transit migration", () => {
    it("infers airport codes and terminals accurately without confusing Taipei Songshan with Matsuyama", () => {
        expect(inferAirportFromName("成田機場第 2 航廈")).toEqual({ code: "NRT", terminal: "T2" });
        expect(inferAirportFromName("羽田機場第 3 航廈")).toEqual({ code: "HND", terminal: "T3" });
        expect(inferAirportFromName("桃園國際機場第一航廈")).toEqual({ code: "TPE", terminal: "T1" });
        expect(inferAirportFromName("關西機場")).toEqual({ code: "KIX" });
        expect(inferAirportFromName("松山機場")).toEqual({ code: "TSA" });
        expect(inferAirportFromName("松山機場（愛媛）")).toEqual({ code: "MYJ" });
        expect(inferAirportFromName("NRT T2")).toEqual({ code: "NRT", terminal: "T2" });
        expect(inferAirportFromName("地方小機場")).toBeUndefined();
    });

    it("converts legacy arrive, depart, and unknown-airport items idempotently", () => {
        const places = new Map([["p_custom", { name: "地方小機場" }]]);
        const arrive = migrateLegacyFlightItem(
            { id: "f1", title: "成田機場第 2 航廈", flight: "arrive", start: "12:00", clear: { name: "入關", minutes: 60 } },
            "2027-03-01",
            places,
        );
        expect(arrive).toMatchObject({
            id: "f1",
            start: "12:00",
            transit: {
                mode: "flight",
                show: "arrive",
                to: "NRT",
                toTerminal: "T2",
                arriveDate: "2027-03-01",
                arriveTime: "12:00",
            },
        });
        expect(arrive).not.toHaveProperty("flight");
        expect(arrive).not.toHaveProperty("flightInfo");

        const depart = migrateLegacyFlightItem(
            {
                id: "f2",
                title: "桃園國際機場第一航廈",
                flight: "depart",
                start: "11:00",
                end: "14:30",
                flightInfo: { number: "JX800", to: "NRT", terminal: "T1" },
            },
            "2027-03-01",
            places,
        );
        expect(depart).toMatchObject({
            id: "f2",
            start: "11:00",
            end: "14:30",
            transit: {
                mode: "flight",
                show: "depart",
                number: "JX800",
                from: "TPE",
                fromTerminal: "T1",
                to: "NRT",
                departDate: "2027-03-01",
                departTime: "11:00",
                arriveTime: "14:30",
            },
        });

        const unknown = migrateLegacyFlightItem(
            { id: "f3", place: "p_custom", title: "地方小機場", flight: "arrive", start: "15:00" },
            "2027-03-01",
            places,
        );
        expect(unknown).toMatchObject({
            id: "f3",
            place: "p_custom",
            title: "地方小機場",
            transit: {
                mode: "flight",
                show: "arrive",
                arriveDate: "2027-03-01",
                arriveTime: "15:00",
            },
        });
        expect((unknown!.transit as Record<string, unknown>).to).toBeUndefined();

        // Already migrated item returns null
        expect(migrateLegacyFlightItem(arrive!, "2027-03-01", places)).toBeNull();
    });

    it("auto-converts on readDoc, parseYaml, applyTripMutation, and renders custom unknown airport name", () => {
        const legacy = makeLegacyRawDoc(
            [
                { id: "arr", title: "成田機場第 2 航廈", flight: "arrive", start: "12:00", clear: { name: "入關", minutes: 60 } },
                { id: "dep", title: "桃園國際機場第一航廈", flight: "depart", start: "11:00", end: "14:30" },
                { id: "unk", place: "p_local", title: "地方小機場", flight: "arrive", start: "16:00" },
            ],
            [{ id: "p_local", name: "地方小機場", category: "transport" }],
        );

        const once = migrateLegacyFlights(legacy);
        const twice = migrateLegacyFlights(once);
        expect(twice).toEqual(once);

        // readDoc
        const ydoc = new Y.Doc();
        importPlain(ydoc, legacy, AUTO_ORIGIN);
        const read = readDoc(ydoc);
        expect(read.days[0].items[0].transit).toEqual({
            mode: "flight",
            show: "arrive",
            to: "NRT",
            toTerminal: "T2",
            arriveDate: "2027-03-01",
            arriveTime: "12:00",
        });
        expect(read.days[0].items[1].transit).toMatchObject({
            mode: "flight",
            show: "depart",
            from: "TPE",
            fromTerminal: "T1",
            departDate: "2027-03-01",
            departTime: "11:00",
            arriveTime: "14:30",
        });
        expect(read.days[0].items[2].transit).toEqual({
            mode: "flight",
            show: "arrive",
            arriveDate: "2027-03-01",
            arriveTime: "16:00",
        });
        const view = docToDesignView(read);
        expect(view.days[0].items[2].name).toBe("地方小機場");

        // parseYaml accepts legacy YAML and outputs pure transit YAML on re-export
        const rawWithLegacy = structuredClone(read) as Record<string, unknown>;
        ((rawWithLegacy.days as Record<string, unknown>[])[0].items as Record<string, unknown>[])[2] = legacy.days[0].items[2];
        const legacyYaml = toYaml(rawWithLegacy as unknown as typeof read);
        expect(legacyYaml).toContain("flight: arrive");
        const parsed = parseYaml(legacyYaml);
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
            expect(parsed.doc.days[0].items[2].transit).toEqual({
                mode: "flight",
                show: "arrive",
                arriveDate: "2027-03-01",
                arriveTime: "16:00",
            });
            expect(toYaml(parsed.doc)).not.toMatch(/^\s+flight:/m);
        }

        // applyTripMutation upgrades legacy doc before patching
        const ym = new Y.Doc();
        importPlain(ym, legacy, AUTO_ORIGIN);
        applyTripMutation(
            ym,
            "AI",
            MutateRequest.parse({ command: { kind: "update_items", items: [{ id: "arr", patch: { notes: "upgraded" } }] } }),
        );
        const rawArr = (toPlain(ym).days[0].items as Record<string, unknown>[])[0];
        expect(rawArr.flight).toBeUndefined();
        expect(rawArr.flightInfo).toBeUndefined();
        expect(rawArr.transit).toMatchObject({ mode: "flight", show: "arrive", to: "NRT", toTerminal: "T2" });
    });

    it("writeMigrateLegacyFlights uses AUTO_ORIGIN (no undo/log entry), is idempotent, and persists in TripRoom.onLoad()", async () => {
        const legacy = makeLegacyRawDoc([
            { id: "arr", title: "成田機場第 2 航廈", flight: "arrive", start: "12:00" },
        ]);
        const ydoc = new Y.Doc();
        const um = createUndoManager(ydoc);
        importPlain(ydoc, legacy, AUTO_ORIGIN);
        expect(um.undoStack.length).toBe(0);

        expect(writeMigrateLegacyFlights(ydoc, AUTO_ORIGIN)).toBe(true);
        expect(um.undoStack.length).toBe(0);
        expect(toPlain(ydoc).log ?? []).toEqual([]);
        expect((toPlain(ydoc).days[0].items[0] as Record<string, unknown>).flight).toBeUndefined();
        expect(writeMigrateLegacyFlights(ydoc, AUTO_ORIGIN)).toBe(false);
        um.destroy();

        // TripRoom.onLoad persists upgraded doc back to SQLite
        const seed = new Y.Doc();
        importPlain(seed, legacy, AUTO_ORIGIN);
        const rows = new Map<number, { data: Uint8Array; updated: number }>([
            [1, { data: Y.encodeStateAsUpdate(seed), updated: 1 }],
        ]);
        let writes = 0;
        const sql = {
            exec(query: string, ...args: unknown[]) {
                const q = query.trim().toUpperCase();
                if (q.startsWith("SELECT 1 FROM SQLITE_MASTER")) return { toArray: () => [{ 1: 1 }] };
                if (q.startsWith("SELECT 1 FROM META")) return { toArray: () => [{ 1: 1 }] };
                if (q.startsWith("SELECT DATA FROM DOC")) {
                    const row = rows.get(1);
                    return { toArray: () => (row ? [{ data: row.data }] : []) };
                }
                if (q.startsWith("INSERT OR REPLACE INTO DOC")) {
                    writes++;
                    rows.set(1, { data: args[0] as Uint8Array, updated: args[1] as number });
                    return { toArray: () => [] };
                }
                return { toArray: () => [] };
            },
        };
        const room = new (TripRoom as unknown as new () => TripRoom & {
            document: Y.Doc;
            ctx: { storage: { sql: typeof sql } };
            onLoad(): Promise<void>;
        })();
        room.document = new Y.Doc();
        room.ctx = { storage: { sql } };
        await room.onLoad();

        expect(writes).toBe(1);
        const persisted = new Y.Doc();
        Y.applyUpdate(persisted, rows.get(1)!.data);
        const persistedItem = toPlain(persisted).days[0].items[0] as Record<string, unknown>;
        expect(persistedItem.flight).toBeUndefined();
        expect(persistedItem.transit).toMatchObject({ mode: "flight", show: "arrive", to: "NRT", toTerminal: "T2" });
    });
});
