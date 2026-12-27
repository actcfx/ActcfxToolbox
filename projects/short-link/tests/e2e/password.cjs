// 密碼欄位的「顯示密碼」按鈕：短網址的登入畫面和首頁的卡片。需要的後端和 page.cjs 相同，每次執行都要用新的資料。用法（在 repo 根目錄）：
//   npm run build
//   npx wrangler dev --port 3990 --persist-to /tmp/short-link-test --var SHORT_LINK_PASSWORD:"測試 password"
//   node projects/short-link/tests/e2e/password.cjs [http://127.0.0.1:3990] [chromium | webkit]
const assert = require("node:assert/strict");
const playwright = require("playwright");

const base = process.argv[2] ?? "http://127.0.0.1:3990";
const engine = process.argv[3] ?? "chromium";
const PASSWORD = "測試 password";
const PC = { viewport: { width: 1000, height: 640 } };
const PHONE = { viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true };

(async () => {
    const browser = await playwright[engine].launch();

    // start 打開密碼欄位，並回傳包住欄位的範圍
    const reveal = async (name, url, options, start) => {
        const page = await (await browser.newContext(options)).newPage();
        page.setDefaultTimeout(10_000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        let calls = 0;
        page.on("request", (r) => r.url().endsWith("/short-link/api/links") && calls++);
        await page.goto(base + url);
        const area = await start(page);
        const field = area.getByLabel("密碼", { exact: true });
        const show = area.getByRole("button", { name: "顯示密碼", exact: true });
        const hide = area.getByRole("button", { name: "隱藏密碼", exact: true });
        const press = (button) => (options.hasTouch ? button.tap() : button.click());
        const state = () => field.evaluate((el) => [el.type, el.value, el === document.activeElement, el.selectionStart, el.selectionEnd]);
        const height = () => field.evaluate((el) => el.closest(".field").offsetHeight);
        await field.waitFor();
        const before = await height();

        // 沒有在輸入時，按了也不會進到欄位
        await field.fill(PASSWORD);
        await field.evaluate((el) => el.blur());
        assert.deepEqual((await state()).slice(0, 3), ["password", PASSWORD, false], "預設不顯示");
        await press(show);
        assert.deepEqual((await state()).slice(0, 3), ["text", PASSWORD, false], "顯示");
        await press(hide);
        assert.deepEqual((await state()).slice(0, 3), ["password", PASSWORD, false], "再按一次隱藏");

        // 正在輸入時，焦點、選取的字和同一個 input 都留著
        await field.focus();
        await field.evaluate((el) => {
            window.sameInput = el;
            window.blurs = 0;
            el.addEventListener("blur", () => window.blurs++);
            el.setSelectionRange(2, 5);
        });
        await press(show);
        assert.deepEqual(await state(), ["text", PASSWORD, true, 2, 5]);
        await field.evaluate((el) => el.setSelectionRange(3, 3));
        await press(hide);
        assert.deepEqual(await state(), ["password", PASSWORD, true, 3, 3]);
        await press(show);
        await page.keyboard.type("x");
        assert.equal(await field.inputValue(), `${PASSWORD.slice(0, 3)}x${PASSWORD.slice(3)}`, "從原本的位置繼續輸入");
        assert.ok(await field.evaluate((el) => el === window.sameInput && window.blurs === 0), "沒有離開過欄位");
        assert.equal(await field.getAttribute("autocomplete"), "current-password");
        await press(hide);

        // 鍵盤：Tab 到按鈕，Enter 和空白鍵只切換，不送出表單。WebKit 的 Tab 不會停在按鈕上，所以直接聚焦
        const sent = calls;
        if (engine === "webkit") await show.focus();
        else await page.keyboard.press("Tab");
        assert.ok(await show.evaluate((el) => el === document.activeElement), "鍵盤可以到按鈕");
        await page.keyboard.press("Enter");
        await hide.waitFor();
        await page.keyboard.press("Space");
        await show.waitFor();
        assert.ok(await show.evaluate((el) => el === document.activeElement), "焦點留在按鈕上");
        await page.waitForTimeout(300);
        assert.equal(calls, sent, "沒有送出表單");
        assert.equal(await height(), before, "欄位高度不變");

        // 顯示密碼時，按 Enter 一樣可以登入
        await press(show);
        await field.fill(PASSWORD);
        await field.press("Enter");
        await page.getByLabel("網址", { exact: true }).waitFor();
        assert.equal(calls > sent, true);
        assert.deepEqual(errors, []);
        console.log(`PASS ${name}`);
    };

    const login = async (page) => page.locator("form");
    const card = async (page) => {
        await page.locator("astro-island[ssr]").first().waitFor({ state: "detached" });
        await page.getByRole("button", { name: "尚未開放", exact: true }).click();
        return page.locator(".card").last();
    };
    try {
        await reveal("login desktop", "/short-link/", PC, login);
        await reveal("login phone", "/short-link/", PHONE, login);
        await reveal("home card desktop", "/", PC, card);
        await reveal("home card phone", "/", PHONE, card);
    } finally {
        await browser.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
