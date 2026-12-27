import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("partyserver", () => ({
    getServerByName: vi.fn(async () => ({
        fetch: vi.fn(async () => Response.json({ role: "edit" })),
    })),
}));
vi.mock("../worker/room", () => ({
    TripRoom: class {},
    sha256: vi.fn(async () => "hash"),
}));

import { handleTrip, normalizeRateUpdated } from "../worker/index";

describe("worker/index normalizeRateUpdated", () => {
    it("prefers time_last_update_unix and converts it to UTC ISO-8601", () => {
        expect(
            normalizeRateUpdated({
                time_last_update_unix: 1798329601,
                time_last_update_utc: "Sun, 27 Dec 2026 00:00:00 +0000",
            }),
        ).toBe("2026-12-27T00:00:01.000Z");
    });

    it("falls back to parsing RFC 2822 time_last_update_utc", () => {
        expect(
            normalizeRateUpdated({
                time_last_update_utc: "Sun, 27 Dec 2026 00:00:01 +0000",
            }),
        ).toBe("2026-12-27T00:00:01.000Z");
    });

    it("returns undefined when timestamps are missing or invalid", () => {
        expect(normalizeRateUpdated({})).toBeUndefined();
        expect(normalizeRateUpdated({ time_last_update_unix: Number.NaN, time_last_update_utc: "invalid" })).toBeUndefined();
    });
});

describe("worker/index /trip/api/rates", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("returns normalized ISO-8601 updated timestamp and inverted rates", async () => {
        const cachePut = vi.fn(async () => {});
        vi.stubGlobal("caches", {
            default: {
                match: vi.fn(async () => undefined),
                put: cachePut,
            },
        });
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json({
                    result: "success",
                    time_last_update_unix: 1798329601,
                    time_last_update_utc: "Sun, 27 Dec 2026 00:00:01 +0000",
                    rates: { TWD: 1, JPY: 4, USD: 0.03125 },
                }),
            ),
        );

        const waitUntil = vi.fn();
        const res = await handleTrip(
            new Request("https://example.com/trip/api/rates?base=TWD"),
            {} as Env,
            { waitUntil } as unknown as ExecutionContext,
        );
        expect(res).toBeDefined();
        expect(res!.status).toBe(200);
        const body = (await res!.json()) as { base: string; updated?: string; rates: Record<string, number> };
        expect(body.base).toBe("TWD");
        expect(body.updated).toBe("2026-12-27T00:00:01.000Z");
        expect(body.rates.JPY).toBeCloseTo(0.25);
        expect(body.rates.USD).toBeCloseTo(32);
        expect(body.rates.TWD).toBeUndefined();
        expect(waitUntil).toHaveBeenCalledTimes(1);
    });
});
