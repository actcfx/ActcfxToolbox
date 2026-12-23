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
    } finally {
        await browser.close();
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
