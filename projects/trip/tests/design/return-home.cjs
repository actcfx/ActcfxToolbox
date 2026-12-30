// 拖曳到不可放置區放開（wasNone）歸位時，原本的卡片與浮起卡片不能同時出現；
// 從行程表欄外（左邊留白或右側地圖）歸位時，動畫改在固定圖層上進行，不會被捲動區塊裁切。
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const openTrip = require("./lib/open.cjs");

async function orderOf(page, scopeSel) {
    return page.evaluate((sel) => [...document.querySelectorAll(sel + " [data-drag-id]")].map((e) => e.dataset.dragId), scopeSel);
}

async function runCase(page, opts) {
    const { name, scopeSel, cardId, dropX, dropY, waitMs, expectOverlayOutsideScroll } = opts;
    const beforeOrder = await orderOf(page, scopeSel);
    const card = page.locator(`${scopeSel} [data-drag-id="${cardId}"]`);
    const box = await card.boundingBox();
    if (!box) throw new Error(`missing card ${cardId} in ${scopeSel}`);

    // 按在左側文字區域，避開右側按鈕
    const sx = box.x + Math.min(120, box.width / 2);
    const sy = box.y + Math.min(24, box.height / 2);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(dropX, dropY, { steps: 10 });
    await page.waitForTimeout(waitMs);

    const scrollRight = await page.evaluate((sel) => {
        const host = document.querySelector(sel);
        for (let p = host?.parentElement; p && p !== document.body; p = p.parentElement) {
            if (/^(auto|scroll)$/.test(getComputedStyle(p).overflowY)) {
                return p.getBoundingClientRect().right;
            }
        }
        return 0;
    }, scopeSel);

    await page.evaluate((id) => {
        window.__rhDone = false;
        window.__rhFrames = [];
        const t0 = performance.now();
        const step = () => {
            const overlays = [...document.querySelectorAll("body > *")].filter((e) => {
                if (!e.style || e.style.zIndex !== "60") return false;
                const cs = getComputedStyle(e);
                const r = e.getBoundingClientRect();
                return cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.01 && r.width > 0 && r.height > 0;
            });
            const dest = [...document.querySelectorAll(`[data-drag-id="${CSS.escape(id)}"]`)].find(
                (e) => !e.closest(".off, .leaving, .block.hidden"),
            );
            const destBg = dest ? dest.closest(".rows") || dest : null;
            let destVisible = false;
            if (destBg) {
                const bcs = getComputedStyle(destBg);
                const dcs = getComputedStyle(dest);
                const r = destBg.getBoundingClientRect();
                destVisible =
                    destBg.offsetParent !== null &&
                    bcs.visibility !== "hidden" &&
                    dcs.visibility !== "hidden" &&
                    parseFloat(bcs.opacity) > 0.01 &&
                    r.width > 0 &&
                    r.height > 0;
            }
            window.__rhFrames.push({
                t: +(performance.now() - t0).toFixed(1),
                overlayCount: overlays.length,
                overlayLeft: overlays[0] ? +overlays[0].getBoundingClientRect().left.toFixed(1) : null,
                overlayRight: overlays[0] ? +overlays[0].getBoundingClientRect().right.toFixed(1) : null,
                destVisible,
            });
            if (performance.now() - t0 < 900) requestAnimationFrame(step);
            else window.__rhDone = true;
        };
        requestAnimationFrame(step);
    }, cardId);

    await page.mouse.up();
    await page.waitForFunction(() => window.__rhDone === true, null, { timeout: 5000 });
    const frames = await page.evaluate(() => window.__rhFrames);
    const overlapFrames = frames.filter((f) => f.overlayCount > 0 && f.destVisible);
    const settled = await page.evaluate(
        ({ sel, id }) => {
            const overlays = [...document.querySelectorAll("body > *")].filter((e) => e.style && e.style.zIndex === "60").length;
            const dest = [...document.querySelectorAll(`${sel} [data-drag-id="${CSS.escape(id)}"]`)].find(
                (e) => !e.closest(".off, .leaving, .block.hidden"),
            );
            const destBg = dest ? dest.closest(".rows") || dest : null;
            const cs = destBg ? getComputedStyle(destBg) : null;
            return {
                overlays,
                visible: !!(destBg && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.99),
                transform: cs ? cs.transform : null,
                clipPath: cs ? cs.clipPath : null,
            };
        },
        { sel: scopeSel, id: cardId },
    );
    const afterOrder = await orderOf(page, scopeSel);
    const firstOverlay = frames.find((f) => f.overlayCount > 0);
    const orderUnchanged = JSON.stringify(beforeOrder) === JSON.stringify(afterOrder);
    const cleanSettle =
        settled.overlays === 0 &&
        settled.visible &&
        (settled.transform === "none" || !settled.transform) &&
        (settled.clipPath === "none" || !settled.clipPath);
    const outsideOk = !expectOverlayOutsideScroll || (firstOverlay && firstOverlay.overlayRight !== null && firstOverlay.overlayRight > scrollRight + 20);

    return {
        name,
        frames: frames.length,
        overlapCount: overlapFrames.length,
        firstOverlay,
        scrollRight: Math.round(scrollRight),
        outsideOk,
        settled,
        orderUnchanged,
        ok: overlapFrames.length === 0 && cleanSettle && orderUnchanged && outsideOk,
    };
}

(async () => {
    const url = process.argv[2];
    const out = process.argv[3];
    if (!url) throw new Error("usage: return-home.cjs <url> [outDir]");
    if (out) fs.mkdirSync(out, { recursive: true });

    const browser = await chromium.launch();
    const errs = [];
    const report = (name, ok, detail = "") => {
        console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  " + detail : ""));
        if (!ok) process.exitCode = 1;
    };

    try {
        const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
        page.on("pageerror", (e) => errs.push(e.message));
        await openTrip(page, url + "?layout=desktop");
        await page.waitForTimeout(800);

        // 依實際欄位邊界計算左側留白與右側地圖座標，避免誤落在景點池內
        const layout = await page.evaluate(() => {
            const rect = (s) => {
                const e = document.querySelector(s);
                return e ? e.getBoundingClientRect() : null;
            };
            const pool = rect(".pool");
            const col = rect(".col");
            const map = rect(".pane");
            const sky = document.querySelector('.col [data-drag-id="skytree"]')?.getBoundingClientRect();
            return {
                gutterX: pool && col ? (pool.right + col.left) / 2 : (sky ? sky.left - 20 : 300),
                gutterY: sky ? sky.top + Math.min(24, sky.height / 2) : 360,
                mapX: map ? map.left + map.width / 2 : 1250,
                mapY: map ? map.top + 160 : 420,
            };
        });

        // 1. 行程卡拖到左邊留白，停留 700 ms 後放開
        const r1 = await runCase(page, {
            name: "desktop timeline gutter (700 ms)",
            scopeSel: ".col",
            cardId: "skytree",
            dropX: layout.gutterX,
            dropY: layout.gutterY,
            waitMs: 700,
            expectOverlayOutsideScroll: false,
        });
        report(r1.name, r1.ok, JSON.stringify({ overlaps: r1.overlapCount, frames: r1.frames, settled: r1.settled, orderUnchanged: r1.orderUnchanged }));

        // 2. 行程卡拖到左邊留白，縮放動畫途中（180 ms）提早放開
        const r2 = await runCase(page, {
            name: "desktop timeline gutter (180 ms early)",
            scopeSel: ".col",
            cardId: "skytree",
            dropX: layout.gutterX,
            dropY: layout.gutterY,
            waitMs: 180,
            expectOverlayOutsideScroll: false,
        });
        report(r2.name, r2.ok, JSON.stringify({ overlaps: r2.overlapCount, frames: r2.frames, settled: r2.settled, orderUnchanged: r2.orderUnchanged }));

        // 3. 行程卡拖到右側地圖上，固定圖層應超出捲動欄右緣（不被裁切）再歸位
        const r3 = await runCase(page, {
            name: "desktop timeline map (700 ms)",
            scopeSel: ".col",
            cardId: "skytree",
            dropX: layout.mapX,
            dropY: layout.mapY,
            waitMs: 700,
            expectOverlayOutsideScroll: true,
        });
        report(
            r3.name,
            r3.ok,
            JSON.stringify({
                overlaps: r3.overlapCount,
                frames: r3.frames,
                firstOverlay: r3.firstOverlay,
                scrollRight: r3.scrollRight,
                outsideOk: r3.outsideOk,
                settled: r3.settled,
                orderUnchanged: r3.orderUnchanged,
            }),
        );

        // 4. 景點池卡片拖到右側地圖上，放開後歸位
        const r4 = await runCase(page, {
            name: "desktop pool map (700 ms)",
            scopeSel: ".placelist",
            cardId: "墨田水族館",
            dropX: layout.mapX,
            dropY: layout.mapY,
            waitMs: 700,
            expectOverlayOutsideScroll: false,
        });
        report(r4.name, r4.ok, JSON.stringify({ overlaps: r4.overlapCount, frames: r4.frames, settled: r4.settled, orderUnchanged: r4.orderUnchanged }));

        if (out) {
            fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ cases: [r1, r2, r3, r4], errs }, null, 2));
        }
        report("no page errors", errs.length === 0, JSON.stringify(errs));
    } finally {
        await browser.close();
    }
})();
