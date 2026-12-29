// 從根目錄執行 npm run build 後，用 node tests/catalog.cjs 驗證元件總覽。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

async function run() {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ reducedMotion: "no-preference" });
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.route("**/*", route => {
            const url = new URL(route.request().url());
            const file = path.join(__dirname, "../dist", url.pathname, url.pathname.endsWith("/") ? "index.html" : "");
            if (url.host !== "localhost" || !fs.existsSync(file)) return route.abort();
            return route.fulfill({ path: file });
        });

        const response = await page.goto("http://localhost/components/shared/");
        const html = await response.text();
        assert.match(html, /data-comp="Button"/);
        assert.doesNotMatch(html, /data-comp="TripCard"/);
        console.log("PASS shared examples rendered in HTML");

        const tabs = page.locator(".site-head nav");
        const chapters = page.locator(".sections nav");
        await tabs.locator(':scope > span[aria-hidden="true"]').waitFor();
        await chapters.locator(':scope > span[aria-hidden="true"]').waitFor();
        await page.evaluate(() => {
            window.slides = [];
            document.addEventListener("transitionrun", event => {
                const nav = event.target.closest("nav");
                if (nav && event.propertyName === "transform") window.slides.push(nav.getAttribute("aria-label"));
            });
        });

        await chapters.locator('[href="#motion"]').click();
        await chapters.locator('[href="#motion"][aria-current="location"]').waitFor();
        await page.waitForFunction(() => window.slides.includes("頁內章節"));
        await page.locator(".site-head .only-desktop button").click();
        await page.waitForSelector('html[data-theme="dark"]');
        await tabs.locator('[href="/components/trip/"]').press("Enter");
        await tabs.locator('[href="/components/trip/"][aria-current="page"]').waitFor();
        await page.waitForFunction(() => window.slides.includes("元件分類"));
        assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
        console.log("PASS chapter and page glide, keyboard navigation, theme");

        const preview = page.locator('[data-comp="TopBar"] header').first();
        await preview.waitFor();
        await page.locator("#navigation").evaluate(node => node.scrollIntoView());
        await chapters.locator('[href="#navigation"][aria-current="location"]').waitFor();
        for (const width of [1280, 912, 860, 768, 640, 550, 390, 360, 320]) {
            await page.setViewportSize({ width, height: 820 });
            const issues = await page.evaluate(() => {
                const problems = [];
                if (document.documentElement.scrollWidth > innerWidth) problems.push("page overflow");
                for (const bar of document.querySelectorAll("header.top, header.bar")) {
                    const rects = [];
                    for (const child of bar.children) {
                        const rect = child.getBoundingClientRect();
                        if (child.scrollWidth > child.clientWidth + 1) problems.push(child.className + " overflow");
                        for (const other of rects) {
                            if (rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top) {
                                problems.push(child.className + " overlap");
                            }
                        }
                        rects.push(rect);
                    }
                }
                return problems;
            });
            assert.deepEqual(issues, [], width + "px " + issues.join(", "));
        }
        assert.deepEqual(errors, []);
        console.log("PASS top bar layout at 9 widths, no page errors");

        // 篩選標籤的 x：只有選取的選項有，看得到的部分約是字級的三分之二；標籤變寬，標籤之間的距離不變；點 x 的位置會取消選取，寬度恢復
        await page.setViewportSize({ width: 1280, height: 820 });
        await page.goto("http://localhost/components/shared/");
        await page.evaluate(() => document.fonts.ready);
        for (const label of ["標籤篩選", "分類"]) {
            const group = page.getByRole("group", { name: label, exact: true });
            const buttons = group.locator("button");
            const read = () => buttons.evaluateAll(list => list.map(button => {
                const { x, y, width, height } = button.getBoundingClientRect();
                const mark = button.querySelector("svg");
                return {
                    rect: [x, y + scrollY, width, height],
                    on: button.getAttribute("aria-pressed") === "true",
                    mark: !!mark,
                    hidden: mark?.getAttribute("aria-hidden") === "true",
                };
            }));
            const same = (before, after, message) => after.forEach((button, i) => button.rect.forEach((value, k) => {
                assert.ok(Math.abs(value - before[i].rect[k]) < 0.1, `${label} ${i}: ${message} ${before[i].rect} -> ${button.rect}`);
            }));
            const gaps = list => list.slice(1).map((button, i) => button.rect[0] - list[i].rect[0] - list[i].rect[2]);
            const all = buttons.first();
            await group.scrollIntoViewIfNeeded();
            // 伺服器先產生的畫面還沒有綁定事件，所以點到選取狀態改變為止
            await assertEventually(async () => {
                await buttons.nth(1).click();
                return (await all.getAttribute("aria-pressed")) === "false";
            }, `${label}: options respond`);
            await all.click();
            const before = await read();
            assert.deepEqual(before.map(button => button.on), before.map((_, i) => i === 0), `${label}: only 全部 is on`);
            assert.ok(before.every(button => !button.mark), `${label}: no x when only 全部 is on`);

            for (let i = 1; i < before.length; i++) {
                const button = buttons.nth(i);
                const name = (await button.innerText()).trim();
                await button.click();
                const after = await read();
                after.forEach((item, k) => {
                    assert.equal(item.on, k === i, `${label} ${name}: selected state of ${k}`);
                    assert.equal(item.mark, k === i, `${label} ${name}: x of ${k}`);
                });
                assert.ok(after[i].hidden, `${label} ${name}: x is hidden from screen readers`);
                assert.equal(await group.getByRole("button", { name, exact: true, pressed: true }).count(), 1, `${label} ${name}: name`);

                // 量看得到的 x（包括描邊）：圖示的框四周有留白
                const size = await button.evaluate(element => {
                    const text = element.querySelector(".t");
                    const path = element.querySelector("svg path");
                    const line = parseFloat(getComputedStyle(path).strokeWidth) * path.getScreenCTM().a;
                    const mark = path.getBoundingClientRect();
                    const box = element.getBoundingClientRect();
                    return {
                        font: parseFloat(getComputedStyle(text).fontSize),
                        mark: mark.width + line,
                        left: text.getBoundingClientRect().left - box.left,
                        gap: mark.left - line / 2 - text.getBoundingClientRect().right,
                        right: box.right - mark.right - line / 2,
                    };
                });
                assert.ok(Math.abs(size.mark / size.font - 2 / 3) < 0.04, `${label} ${name}: x is about two thirds of the font size ${JSON.stringify(size)}`);
                for (const [side, value] of [["left", 8], ["gap", 4], ["right", 8]]) {
                    assert.ok(Math.abs(size[side] - value) < 0.3, `${label} ${name}: ${side} is ${value}px ${JSON.stringify(size)}`);
                }

                // 左右留白從 12 + 12 變成 8 + 8，再加上間距 4 和 x；前面的標籤不動，後面的往右移同樣的距離
                const wider = size.left + size.gap + size.mark + size.right - 24;
                same(before.map(({ rect: [x, y, width, height] }, k) => ({
                    rect: [k > i ? x + wider : x, y, k === i ? width + wider : width, height],
                })), after, "box after selection");
                gaps(after).forEach((gap, k) => assert.ok(Math.abs(gap - gaps(before)[k]) < 0.1, `${label} ${name}: gap after ${k}`));
                const mark = await button.locator("svg").boundingBox();
                await page.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
                const off = await read();
                assert.ok(off[0].on && !off[i].on && !off[i].mark, `${label} ${name}: a click on the x turns it off`);
                same(before, off, "box changed after clearing");
            }
        }
        assert.deepEqual(errors, []);
        console.log("PASS filter x: selected options only, two thirds of the font size, wider tag, click on x clears");
    } finally {
        await browser.close();
    }
}

async function assertEventually(check, message) {
    for (let i = 0; i < 30; i++) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail(message);
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
