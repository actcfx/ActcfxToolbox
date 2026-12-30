import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import ItemDetail from "../src/components/composite/ItemDetail.svelte";
import { designSampleDoc, docToDesignView } from "../src/design/docAdapter";
import { ItemForm } from "../src/design/itemForm.svelte";
import { itemToDraft } from "../src/design/itemPatch";
import { buildDay, detailOf } from "../src/design/timeline";

describe("detailOf hold display and toggling", () => {
    it("exposes hold for booked items and omits it for non-booked items and flights", () => {
        const view = docToDesignView(designSampleDoc());
        const d1 = buildDay(view.days[0], () => () => {}, { late: {}, toggleLate: () => {} });
        const d2 = buildDay(view.days[1], () => () => {}, { late: {}, toggleLate: () => {} });

        const d4 = buildDay(view.days[3], () => () => {}, { late: {}, toggleLate: () => {} });

        expect(detailOf(view.days[0], d1.extra, "nrt")?.hold).toBeUndefined();
        expect(detailOf(view.days[0], d1.extra, "sensoji")?.hold).toBeUndefined();
        expect(detailOf(view.days[3], d4.extra, "shibuya_sky")?.hold).toBe(15);
        expect(detailOf(view.days[1], d2.extra, "lunch")?.hold).toBe(10);
    });

    it("renders 停留 durText and 保留 N 分 in ItemDetail view mode", () => {
        const view = docToDesignView(designSampleDoc());
        const d1 = buildDay(view.days[0], () => () => {}, { late: {}, toggleLate: () => {} });
        const d2 = buildDay(view.days[1], () => () => {}, { late: {}, toggleLate: () => {} });
        const d4 = buildDay(view.days[3], () => () => {}, { late: {}, toggleLate: () => {} });
        const sensojiSel = detailOf(view.days[0], d1.extra, "sensoji")!;
        const lunchSel = detailOf(view.days[1], d2.extra, "lunch")!;
        const uenoSel = detailOf(view.days[1], d2.extra, "ueno")!;
        const freeNoteSel = detailOf(view.days[3], d4.extra, "free_note")!;

        const sensojiHtml = render(ItemDetail, { props: { sel: sensojiSel } }).body;
        expect(sensojiHtml).toContain("1 小時 30 分");
        expect(sensojiHtml).toContain('data-keep="dash"');
        expect(sensojiHtml).toContain("data-after");
        expect(sensojiHtml).not.toContain('90<span class="unit">分</span>');

        const freeNoteHtml = render(ItemDetail, { props: { sel: freeNoteSel } }).body;
        expect(freeNoteHtml).toContain("45 分");

        const lunchHtml = render(ItemDetail, { props: { sel: lunchSel } }).body;
        expect(lunchHtml).toContain("1 小時");
        expect(lunchHtml).toContain("保留");
        expect(lunchHtml).toContain("10");

        const uenoHtml = render(ItemDetail, { props: { sel: uenoSel } }).body;
        expect(uenoHtml).not.toContain('data-keep="hold-text"');
    });

    it("ItemForm toggles hold cleanly and restores valid hold when unbooking", () => {
        const view = docToDesignView(designSampleDoc());
        const lunch = view.days[1].items.find((x) => x.id === "lunch")!;
        const form = new ItemForm(itemToDraft(lunch, 1, "12:00"));
        expect(form.booked).toBe(true);
        expect(form.hold).toBe("10");
        expect(form.result().hold).toBe(10);

        form.hold = "25";
        expect(form.result().hold).toBe(25);
        expect(form.dirty).toBe(true);

        form.hold = "1.5";
        expect(form.valid).toBe(false);
        form.setBooked(false);
        expect(form.booked).toBe(false);
        expect(form.hold).toBe("10");
        expect(form.result().hold).toBeUndefined();
        expect(form.valid).toBe(true);

        form.setBooked(true);
        expect(form.result().hold).toBe(10);
    });
});
