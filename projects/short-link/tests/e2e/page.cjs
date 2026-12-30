// 短網址頁面和分享題目的瀏覽器測試，使用真正的後端。每次執行都要用新的資料。用法（在 repo 根目錄）：
//   npm run build
//   npx wrangler dev --port 3990 --persist-to /tmp/short-link-test --var SHORT_LINK_PASSWORD:"測試 password"
//   node projects/short-link/tests/e2e/page.cjs [http://127.0.0.1:3990] [截圖資料夾]
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const base = process.argv[2] ?? "http://127.0.0.1:3990";
const shots = process.argv[3];
const PASSWORD = "測試 password";
const PC = { viewport: { width: 1000, height: 640 }, deviceScaleFactor: 2 };
const PHONE = { viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

(async () => {
    const browser = await chromium.launch();
    const open = async (url, options = PC) => {
        const context = await browser.newContext({ ...options, permissions: ["clipboard-read", "clipboard-write"] });
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        page.errors = [];
        page.on("pageerror", (e) => page.errors.push(e.message));
        await page.goto(base + url);
        return page;
    };
    const button = (page, name) => page.getByRole("button", { name, exact: true });
    const clip = (page) => page.evaluate(() => navigator.clipboard.readText());
    const check = async (page, name) => {
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflow`);
        if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
    };
    const login = async (page) => {
        await page.getByLabel("密碼", { exact: true }).fill(PASSWORD);
        await page.keyboard.press("Enter");
        await page.getByLabel("網址", { exact: true }).waitFor();
    };
    const shorten = async (page, url) => {
        await page.getByLabel("網址", { exact: true }).fill(url);
        await page.keyboard.press("Enter");
        await button(page, "已複製").waitFor();
        return clip(page);
    };

    const shareQuiz = async () => {
        const page = await open("/quiz/");
        await button(page, "使用範例題目").click();
        await page.locator("input.gap").first().fill("我的作答");
        await button(page, "回到題目清單").click();
        let sent = "";
        page.on("request", (r) => r.method() === "POST" && (sent = r.postData()));
        await page.getByRole("button", { name: /^分享/ }).click();
        await button(page, "複製連結").waitFor();
        assert.equal(sent, "", "打開對話框時還沒有上傳");
        await button(page, "複製連結").click();
        await button(page, "已複製").waitFor();
        const link = await clip(page);
        assert.match(link, new RegExp(`^${base}/s/[a-z0-9]{6}$`));
        assert.equal(await page.getByLabel("分享連結").inputValue(), link.replace("https://", ""));
        assert.ok(sent.startsWith("# ") && !sent.includes("我的作答"), "只上傳題目");
        await check(page, "share-pc");

        // 對方的瀏覽器
        const code = link.slice(-6);
        const other = await open(`/s/${code}`, PHONE);
        await button(other, "加入並作答").waitFor();
        assert.equal(other.url(), `${base}/quiz/#/s/${code}`);
        assert.equal(await other.evaluate(() => localStorage.getItem("quiz:list")), null, "還沒有存進瀏覽器");
        assert.doesNotMatch(await other.locator("main").innerHTML(), /知っています/, "看不到答案");
        await check(other, "open-phone");
        await button(other, "加入並作答").click();
        await other.locator("#q-21").waitFor();
        assert.equal(await other.locator("input.gap").first().inputValue(), "", "沒有對方的作答");
        await other.goto("about:blank");
        await other.goto(link);
        await other.locator("#q-21").waitFor();
        assert.equal(await other.evaluate(() => JSON.parse(localStorage.getItem("quiz:list")).length), 1, "相同的題目不重複加入");

        const gone = await open("/quiz/#/s/zzzzzz");
        await gone.getByText("這個連結已經失效").waitFor();
        await check(gone, "expired-pc");
        await button(gone, "回到題目清單").last().click();
        await gone.getByLabel("題目內容").waitFor();

        const offline = await open("/quiz/");
        await offline.route("**/api/quizzes/*", (r) => r.abort());
        await offline.evaluate((c) => (location.hash = `/s/${c}`), code);
        await offline.getByText("無法讀取題目").waitFor();
        await offline.unroute("**/api/quizzes/*");
        await button(offline, "再試一次").click();
        await button(offline, "加入並作答").waitFor();

        await page.route("**/api/quizzes", (r) => r.fulfill({ status: 429, body: "{}" }));
        await page.keyboard.press("Escape");
        await page.locator("[role=dialog]").waitFor({ state: "detached" });
        await page.getByRole("button", { name: /^分享/ }).click();
        await button(page, "複製連結").click();
        await page.getByText("無法建立連結").waitFor();
        await button(page, "複製連結").waitFor();
        assert.deepEqual([page, other, gone, offline].flatMap((p) => p.errors), []);
        console.log("PASS share a quiz, open the link, expired, offline, too many");
    };

    const links = async () => {
        const page = await open("/short-link/");
        await page.getByLabel("密碼", { exact: true }).fill("wrong");
        await button(page, "登入").click();
        await page.getByText("密碼錯誤").waitFor();
        await check(page, "login-pc");
        await login(page);
        for (const bad of ["javascript:alert(1)", "ftp://a.com", "hello"]) {
            await page.getByLabel("網址", { exact: true }).fill(bad);
            await page.keyboard.press("Enter");
            await page.getByText("請輸入 http 或 https 開頭的網址").waitFor();
        }
        // 本站的短網址：開頭寫 http 或 https 都一樣
        const own = new URL(base).host;
        for (const [bad, message] of [[`http://${own}/s/abcdef`, "已是短網址"], [`https://${own}/s/abcdef`, "已是短網址"], [`https://a.com/${"x".repeat(8000)}`, "網址過長"]]) {
            await page.getByLabel("網址", { exact: true }).fill(bad);
            await page.keyboard.press("Enter");
            await page.getByText(message).waitFor();
        }
        const target = "https://zh.wikipedia.org/wiki/循環群?a=1&b=2";
        const link = await shorten(page, target);
        assert.match(link, new RegExp(`^${base}/s/[a-z0-9]{6}$`));
        const r = await page.request.get(link, { maxRedirects: 0 });
        assert.deepEqual([r.status(), r.headers().location], [302, new URL(target).href]);
        const rows = page.locator(".item");
        const before = await rows.count();
        await page.waitForTimeout(2100);
        assert.equal(await shorten(page, target), link, "相同的網址用同一個短網址");
        assert.equal(await rows.count(), before);
        await page.reload();
        await page.getByText("zh.wikipedia.org/wiki/循環群").waitFor(); // 記住密碼，不用再登入
        assert.equal(await page.getByLabel("密碼").count(), 0);
        await check(page, "links-pc");

        // 自訂代碼
        const urlField = page.getByLabel("網址", { exact: true });
        const codeField = page.getByLabel("自訂代碼", { exact: true });
        const hintOf = (id) => page.locator(`.tf:has(#${id}) .hint`);
        let posts = 0;
        page.on("request", (r) => r.method() === "POST" && posts++);
        await urlField.fill(target);
        for (const [bad, message] of [["a_b", "只能使用英文、數字和 -"], ["-a", "開頭和結尾不能是 -"], ["a".repeat(33), "最多 32 個字元"]]) {
            await codeField.fill(bad);
            await codeField.press("Enter");
            await hintOf("code").getByText(message, { exact: true }).waitFor();
            assert.deepEqual([await codeField.getAttribute("aria-invalid"), await urlField.getAttribute("aria-invalid")], ["true", null]);
        }
        await codeField.fill("");
        assert.equal(await hintOf("code").count(), 0, "修改後錯誤消失");
        await codeField.fill("a_b");
        await urlField.fill("hello");
        await urlField.press("Enter");
        await hintOf("url").waitFor();
        await hintOf("code").waitFor();
        await check(page, "code-both-errors-pc");
        assert.equal(posts, 0, "格式錯誤時不送出");
        const make = async (url, code, send) => {
            await page.evaluate(() => navigator.clipboard.writeText(""));
            await urlField.fill(url);
            await codeField.fill(code);
            await send();
        };
        const made = async (code) => {
            await page.waitForFunction(() => !document.querySelector("#url").value && !document.querySelector("#code").value);
            assert.equal(await clip(page), `${base}/s/${code}`);
            await rows.filter({ hasText: `/s/${code}` }).waitFor();
        };
        const custom = `Page-${Date.now().toString(36)}`;
        await make(target, custom, () => codeField.press("Enter"));
        await made(custom.toLowerCase());
        assert.equal(await rows.count(), before + 1, "隨機的代碼還在");
        await make(target, `${custom}-2`, () => urlField.press("Enter"));
        await made(`${custom}-2`.toLowerCase());
        await make(target, `${custom}-2`, () => button(page, "縮短並複製").click());
        await made(`${custom}-2`.toLowerCase());
        assert.equal(await rows.count(), before + 2, "相同的網址和代碼不會重複");
        await make("https://example.com/", custom, () => codeField.press("Enter"));
        await hintOf("code").getByText("代碼已使用", { exact: true }).waitFor();
        assert.deepEqual([await hintOf("url").count(), await urlField.inputValue(), await codeField.inputValue()], [0, "https://example.com/", custom], "錯誤時保留輸入的文字");
        await check(page, "code-taken-pc");
        assert.equal((await page.request.get(`${base}/s/${custom}`, { maxRedirects: 0 })).headers().location, new URL(target).href);
        for (const code of [custom, `${custom}-2`].map((c) => c.toLowerCase())) {
            const made = rows.filter({ has: page.getByRole("button", { name: `刪除 /s/${code}`, exact: true }) });
            await page.getByRole("button", { name: `刪除 /s/${code}`, exact: true }).click();
            await button(made, "確定刪除").click();
            await made.waitFor({ state: "detached" });
            assert.equal((await page.request.get(`${base}/s/${code}`, { maxRedirects: 0 })).status(), 404);
        }

        const row = rows.filter({ hasText: link.slice(-6) });
        await row.getByRole("button", { name: /^刪除 / }).click();
        await button(row, "確定刪除").click();
        await row.waitFor({ state: "detached" });
        assert.equal((await page.request.get(link, { maxRedirects: 0 })).status(), 404);

        // 伺服器換了密碼：回到輸入密碼的畫面，不再記住
        await page.route("**/api/links", (route) => route.fulfill({ status: 401, body: "{}" }));
        await page.reload();
        await page.getByText("密碼錯誤").waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem("short-link:password")), null);
        assert.deepEqual(page.errors, []);
        console.log("PASS sign in, shorten, reuse, remember, custom codes, delete, password changed");
    };

    const layout = async (name, options) => {
        const page = await open("/short-link/", options);
        await page.getByLabel("密碼", { exact: true }).waitFor();
        await check(page, `login-${name}`);
        if (options.isMobile) {
            const right = await button(page, "切換主題").evaluate((el) => innerWidth - el.getBoundingClientRect().right);
            assert.equal(right, 8, "手機頂欄的主題按鈕離螢幕 8px");
        }
        await login(page);
        await shorten(page, `https://www.google.com/maps/dir/?api=1&origin=京都駅&destination=清水寺&travelmode=transit&note=${name}${"很長的網址".repeat(30)}`);
        await page.getByRole("button", { name: /^刪除/ }).first().click();
        await check(page, `links-${name}`);
        // 電腦：網址、代碼和按鈕同一行；手機：網址自己一行。錯誤訊息不影響對齊
        await page.getByLabel("網址", { exact: true }).fill("https://example.com/");
        await page.getByLabel("自訂代碼", { exact: true }).fill("a_b");
        const tops = () => page.evaluate(() => [...document.querySelectorAll("form .field, form .btn")].map((el) => el.getBoundingClientRect().top));
        const [urlTop, codeTop, buttonTop] = await tops();
        assert.equal(codeTop, buttonTop);
        assert.equal(codeTop > urlTop, !!options.isMobile);
        await page.keyboard.press("Enter");
        await page.getByText("只能使用英文、數字和 -", { exact: true }).waitFor();
        assert.deepEqual(await tops(), [urlTop, codeTop, buttonTop]);
        await check(page, `code-error-${name}`);
        await page.goto(`${base}/quiz/`);
        await button(page, "使用範例題目").click();
        await button(page, "回到題目清單").click();
        await page.getByRole("button", { name: /^分享/ }).click();
        await button(page, "複製連結").waitFor();
        await check(page, `share-${name}`);
        assert.deepEqual(page.errors, []);
        console.log(`PASS layout ${name}`);
    };

    // 首頁的卡片：看起來尚未開放，點了才輸入密碼
    const homeCard = async (name, options) => {
        const page = await open("/", options);
        await page.locator("astro-island[ssr]").first().waitFor({ state: "detached" });
        const card = page.locator(".card").last();
        const height = () => card.evaluate((el) => el.offsetHeight);
        const field = card.getByLabel("密碼", { exact: true });
        assert.match(await card.innerText(), /短網址[^]*尚未開放/, "排在最後");
        assert.equal(await card.locator("a").count(), 0);
        await check(page, `home-closed-${name}`);
        const before = await height();
        await button(card, "尚未開放").click();
        assert.ok(await field.evaluate((el) => el === document.activeElement), "直接可以輸入");
        assert.equal(await height(), before, "卡片高度不變");
        await page.locator("h1").click();
        await button(card, "尚未開放").click();
        await field.fill("x");
        await page.keyboard.press("Escape");
        await button(card, "尚未開放").click();
        assert.equal(await field.inputValue(), "");
        await field.fill("wrong");
        await button(card, "登入").click();
        await card.getByText("密碼錯誤").waitFor();
        await check(page, `home-wrong-${name}`);
        assert.equal(await page.evaluate(() => localStorage.getItem("short-link:password")), null);
        await field.fill(PASSWORD);
        await page.keyboard.press("Enter");
        await page.waitForURL(`${base}/short-link/`);
        await page.getByLabel("網址", { exact: true }).waitFor(); // 不用再輸入一次
        await page.goBack();
        await page.locator('a.card[href="/short-link/"]').click();
        await page.waitForURL(`${base}/short-link/`);
        assert.deepEqual(page.errors, []);
        console.log(`PASS home card ${name}`);
    };

    try {
        // 剪貼簿共用，所以會讀取剪貼簿的情境一個一個執行
        await shareQuiz();
        await links();
        await Promise.all([
            layout("small", { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }),
            ...["light", "dark"].flatMap((colorScheme) => [layout(`pc-${colorScheme}`, { ...PC, colorScheme }), layout(`phone-${colorScheme}`, { ...PHONE, colorScheme })]),
        ]);
        await Promise.all([homeCard("pc-light", PC), homeCard("phone-dark", { ...PHONE, colorScheme: "dark" }), homeCard("small", { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })]);
    } finally {
        await browser.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
