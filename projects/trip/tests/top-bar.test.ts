import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import TopBar from "../src/components/composite/TopBar.svelte";
import type { SyncStatus } from "../src/lib/store.svelte";

const STATUSES: SyncStatus[] = ["local", "connecting", "connected", "offline", "denied"];
/** 報讀軟體念出的同步點名稱：role="img" 裡面的內容不會另外念出 */
const dotLabel = (syncStatus?: SyncStatus) => /role="img" aria-label="([^"]*)"/.exec(render(TopBar, { props: { title: "東京", phone: true, syncStatus } }).body)?.[1];

describe("頂欄", () => {
    it("手機的同步點只念出同步狀態，不提成員；每一種狀態的文字都不同", () => {
        const labels = STATUSES.map(dotLabel);
        for (const label of labels) expect(label).toMatch(/^同步狀態：./);
        expect(labels.join()).not.toContain("成員");
        expect(new Set(labels).size).toBe(STATUSES.length);
        expect(dotLabel("offline")).toContain("離線");
        expect(dotLabel("denied")).toContain("權限無效");
        expect(dotLabel()).toBe(dotLabel("connected"));
    });
});
