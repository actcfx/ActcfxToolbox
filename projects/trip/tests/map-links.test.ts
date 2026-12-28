import { ic } from "@toolbox/shared/icons";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import MapView from "../src/components/composite/MapView.svelte";
import TravelDetail from "../src/components/composite/TravelDetail.svelte";
import { buildDayMapData, buildOverviewMapData, type MapDataset } from "../src/design/mapData";
import type { Travel } from "../src/lib/schema";
import { indexIn, list, patchYMap, rootMap } from "../src/lib/ydoc";

let order: typeof import("../src/design/order.svelte");

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(async () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
    });
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    order = await import("../src/design/order.svelte");
    await order.initSession();
    await order.createLocalTrip({ title: "", start: "", end: "", template: "sample" });
    await settle();
});

afterEach(() => {
    order.getStore()?.destroy();
    vi.unstubAllGlobals();
});

/** 打開那一天的地圖；travel 是打開交通詳細資訊的行程 id */
function mapOf(di: number, open: { item?: string; travel?: string } = {}): MapDataset {
    return buildDayMapData(order.rawTripDoc()!, di, {
        selectedId: open.item ?? open.travel,
        designDay: order.shownDays()[di],
        travel: open.travel ? order.detailForTravel(di, open.travel) : null,
    });
}

/** 連結的參數 */
function params(url: string | undefined): Record<string, string> {
    const u = new URL(url!);
    expect(u.origin + u.pathname).toBe("https://www.google.com/maps/dir/");
    return Object.fromEntries(u.searchParams);
}

/** 畫面上按鈕的文字和連結，並檢查圖示和文字一致；沒有按鈕時是 null */
function navOf(dataset: MapDataset): [string, string] | null {
    const { body } = render(MapView, { props: { dataset } });
    const nav = /<div class="nav[^"]*">.*?<\/div>/s.exec(body)?.[0];
    if (!nav) return null;
    const text = nav.replace(/<!--.*?-->|<[^>]+>/gs, "").trim();
    expect(/<path d="([^"]*)"/.exec(nav)?.[1] ?? "沒有圖示").toBe(text === "路線" ? ic.route : ic.nav);
    return [text, /href="([^"]*)"/.exec(nav)![1].replaceAll("&amp;", "&")];
}

const selected = (d: MapDataset) => d.stops.filter((s) => s.selected).map((s) => s.name);

function patchItem(di: number, id: string, patch: Record<string, unknown>): void {
    const store = order.getStore()!;
    store.transact("測試", () => {
        const items = list(list(rootMap(store.doc), "days").get(di), "items");
        patchYMap(items.get(indexIn(items, id)), patch);
    });
}

describe("地圖的「路線」和「導航」", () => {
    it("交通方式還沒寫進行程時，地圖分頁也用畫面上的交通方式", () => {
        patchItem(0, "skytree", { travel: undefined });
        const day = order.shownDays()[0];
        const designDay = { ...day, items: day.items.map((x) => (x.id === "skytree" ? { ...x, travel: { mode: "步行" as const, minutes: 20 } } : x)) };
        const d = buildOverviewMapData(order.rawTripDoc()!, 0, { selectedDay: 0, selectedId: "skytree", designDay });
        expect(params(d.navUrl)).toEqual({ api: "1", destination: "35.7101,139.8107", travelmode: "walking" });
    });

    it("打開行程時從目前位置出發，用行程的交通方式", () => {
        const d = mapOf(0, { item: "sensoji" });
        expect(params(d.navUrl)).toEqual({ api: "1", destination: "35.7148,139.7967", travelmode: "walking" });
        expect(navOf(d)).toEqual(["導航", d.navUrl]);
        expect(selected(d)).toEqual(["淺草寺"]);
    });

    it("打開飯店時也從目前位置出發：入住用自己的交通方式，抵達用回飯店的交通方式", () => {
        const hotel = "35.6922,139.7034";
        expect(params(mapOf(2, { item: "in2" }).navUrl)).toEqual({ api: "1", destination: hotel, travelmode: "transit" });
        expect(params(mapOf(2, { item: "hotel-pm" }).navUrl)).toEqual({ api: "1", destination: hotel, travelmode: "walking" });
        expect(params(mapOf(2, { item: "hotel-am" }).navUrl)).toEqual({ api: "1", destination: "35.7113,139.7963", travelmode: "transit" });
    });

    it.each([
        ["行程", 0, "sensoji", "淺草寺", "walking"],
        ["入住", 0, "in1", "淺草站前飯店", "transit"],
        ["回飯店", 2, "hotel-pm", "新宿東口飯店", "walking"],
    ] as const)("打開前往%s的交通時顯示這一段路，並標出目的地", (_, di, id, name, travelmode) => {
        const d = mapOf(di, { travel: id });
        expect(d.navUrl).toBe(order.detailForTravel(di, id)!.mapsUrl);
        expect(params(d.navUrl)).toMatchObject({ origin: expect.any(String), destination: expect.any(String), travelmode });
        expect(navOf(d)).toEqual(["路線", d.navUrl]);
        expect(selected(d)).toEqual([name]);
    });

    it("只有名稱的地點也能顯示這一段路", () => {
        patchItem(0, "sensoji", { place: undefined, title: "巷口咖啡" });
        patchItem(0, "skytree", { place: undefined, title: "河邊散步" });
        expect(params(mapOf(0, { travel: "skytree" }).navUrl)).toMatchObject({ origin: "巷口咖啡", destination: "河邊散步" });
    });

    it("飛機沒有路線可以顯示：沒有按鈕，也不改用整天的路線", () => {
        patchItem(0, "sensoji", { travel: { mode: "flight", minutes: 60, pinned: true } satisfies Travel });
        const d = mapOf(0, { travel: "sensoji" });
        expect([d.navUrl, d.navLabel, d.navIcon]).toEqual([undefined, undefined, undefined]);
        expect(navOf(d)).toBeNull();
        expect(selected(d)).toEqual(["淺草寺"]);
    });

    it("沒有打開任何項目時是整天的路線", () => {
        const d = mapOf(0);
        expect(navOf(d)).toEqual(["路線", d.navUrl]);
        const p = params(d.navUrl);
        expect(p).toMatchObject({ origin: "35.772,140.3929", destination: "35.7113,139.7963" });
        expect(p.waypoints.split("|")).toEqual(["35.7113,139.7963", "35.7148,139.7967", "35.7101,139.8107"]);
    });

    it("拖曳時標出拖著的行程，連結仍然是打開的那一段路", () => {
        const d = buildDayMapData(order.rawTripDoc()!, 0, {
            selectedId: "skytree",
            hot: true,
            designDay: order.shownDays()[0],
            travel: order.detailForTravel(0, "sensoji"),
        });
        expect(d.stops.filter((s) => s.hot).map((s) => s.id)).toEqual(["skytree"]);
        expect(navOf(d)).toEqual(["路線", order.detailForTravel(0, "sensoji")!.mapsUrl]);
    });

    it("整天只有一個地點時沒有路線，用「導航」打開那個地點", () => {
        const doc = order.rawTripDoc()!;
        const { back: _, ...day } = doc.days[0];
        const d = buildDayMapData({ ...doc, days: [{ ...day, items: day.items.filter((x) => x.id === "sensoji") }] }, 0);
        expect(navOf(d)).toEqual(["導航", expect.stringContaining("/maps/search/")]);
    });

    it("手機的地圖分頁和行程頁相同：選了地點時從目前位置出發，沒有選時是整天的路線，看全部時沒有按鈕", () => {
        const doc = order.rawTripDoc()!;
        const designDay = order.shownDays()[2];
        for (const id of ["in2", "ichiran", "hotel-pm"]) {
            const d = buildOverviewMapData(doc, 2, { selectedDay: 2, selectedId: id, designDay });
            expect(params(d.navUrl)).not.toHaveProperty("origin");
            expect(navOf(d)).toEqual(["導航", mapOf(2, { item: id }).navUrl]);
        }
        expect(navOf(buildOverviewMapData(doc, 0))).toEqual(["路線", mapOf(0).navUrl]);
        expect(navOf(buildOverviewMapData(doc, -1, { selectedDay: 0, selectedId: "skytree" }))).toBeNull();
    });

    it("退房標出那間飯店，導航到飯店", () => {
        patchItem(1, "ueno", { kind: "checkout", place: "p_hotel_asakusa", title: undefined });
        const d = mapOf(1, { item: "ueno" });
        expect(selected(d)).toEqual(["淺草站前飯店"]);
        expect(params(d.navUrl)).toMatchObject({ destination: "35.7113,139.7963" });
        expect(d.navUrl).not.toContain("origin");
    });
});

it("交通的詳細資訊裡沒有另一個地圖連結", () => {
    const { body } = render(TravelDetail, { props: { detail: order.detailForTravel(0, "sensoji")! } });
    expect(body).not.toContain("<a ");
    expect(body).not.toContain("Google 地圖查看");
});
