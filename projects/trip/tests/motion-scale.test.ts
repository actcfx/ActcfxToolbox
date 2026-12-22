import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAST_MS, MOTION_SCALE, QUICK_MS } from "../../../packages/shared/ui/motion";

const tokens = readFileSync(new URL("../../../packages/shared/tokens.css", import.meta.url), "utf8");

describe("motion scale", () => {
    it("uses the same scale in tokens.css and motion.ts", () => {
        const m = tokens.match(/--motion-scale:\s*([\d.]+);/);
        expect(m).not.toBeNull();
        expect(Number(m![1])).toBe(MOTION_SCALE);
    });

    it("scales the base durations", () => {
        expect(QUICK_MS).toBe(Math.round(150 * MOTION_SCALE));
        expect(FAST_MS).toBe(Math.round(250 * MOTION_SCALE));
    });
});
