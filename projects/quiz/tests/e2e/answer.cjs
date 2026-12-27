// 題目清單、匯入、作答、批改和匯出的瀏覽器測試。從根目錄執行：npm run build -- quiz && node projects/quiz/tests/e2e/answer.cjs [截圖資料夾]
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const dist = path.join(__dirname, "../../../../dist");
const shots = process.argv[2];
const demo = fs.readFileSync(path.join(__dirname, "../../src/data/catalog.md"), "utf8");
const URL_ = "http://localhost/quiz/";

(async () => {
    const browser = await chromium.launch();
    // 先放一份題目在儲存空間，直接打開作答畫面；seed 是 false 時從空的清單開始
    const open = async (options, seed = true) => {
        const context = await browser.newContext(options);
        if (seed) {
            await context.addInitScript((source) => {
                const list = [{ id: "demo", title: "Group theory 小考", source, added: "2026-12-20T10:00:00.000Z" }];
                if (!localStorage.getItem("quiz:list")) localStorage.setItem("quiz:list", JSON.stringify(list));
            }, demo);
        }
        const page = await context.newPage();
        page.errors = [];
        page.on("pageerror", (e) => page.errors.push(e.message));
        await page.route("**/*", (route) => {
            const { pathname } = new URL(route.request().url());
            const file = path.join(dist, pathname, pathname.endsWith("/") ? "index.html" : "");
            return fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
        });
        await page.goto(seed ? `${URL_}#/demo` : URL_);
        await page.locator(seed ? "#q-8" : "main").first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        return page;
    };
    // 按複製按鈕，回傳剪貼簿的內容。全部情境共用一個剪貼簿，所以一次只讓一個情境使用
    let clipboard = Promise.resolve();
    const copied = (page, name, read = true) =>
        (clipboard = clipboard.then(async () => {
            await page.getByRole("button", { name, exact: true }).click();
            await page.getByRole("button", { name: "已複製" }).waitFor();
            return read ? page.evaluate(() => navigator.clipboard.readText()) : "";
        }));
    const count = (page) => page.locator("header .count").innerText();

    const desktop = async () => {
        const page = await open({ viewport: { width: 1100, height: 900 }, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
        assert.equal(await count(page), "0 / 8");
        const one = page.locator("#q-1 label");
        await one.nth(1).click();
        assert.equal(await count(page), "1 / 8");
        await one.nth(1).click();
        assert.equal(await count(page), "0 / 8", "再按一次取消單選");
        await one.nth(0).click();
        await page.locator("#q-1 input").nth(0).focus();
        await page.keyboard.press("ArrowDown");
        assert.ok(await page.locator("#q-1 input").nth(1).isChecked(), "方向鍵換選項");
        assert.equal(await page.locator("#q-1 label.on").count(), 1);

        await page.locator("#q-2 input").nth(0).focus();
        await page.keyboard.press("Space");
        await page.locator("#q-2 label").nth(2).click();
        assert.equal(await page.locator("#q-2 input:checked").count(), 2);
        await page.locator("#q-2 label").nth(2).click();
        assert.equal(await page.locator("#q-2 input:checked").count(), 1);

        const gaps = page.locator("#q-3 input.gap");
        await gaps.nth(0).focus();
        await page.keyboard.type("4");
        assert.equal(await count(page), "2 / 8", "只填一格不算完成");
        await page.keyboard.press("Enter");
        await page.keyboard.type("12");
        assert.equal(await count(page), "3 / 8");
        assert.deepEqual([await gaps.nth(0).inputValue(), await gaps.nth(1).inputValue()], ["4", "12"], "打字時不失去焦點，Enter 跳到下一格");

        await page.locator("#a-4").fill("Let $G = \\langle g \\rangle$.\n\n<img src=x onerror=alert(1)>");
        await page.locator("#q-4").getByText("預覽").click();
        assert.equal(await page.locator("#q-4 .paper .katex").count(), 1);
        assert.equal(await page.locator("#q-4 .paper img").count(), 0, "答案裡的 HTML 不執行");
        await page.locator("#q-4").getByText("編輯").click();

        await page.getByRole("button", { name: "匯出" }).click();
        const text = await copied(page, "複製");
        assert.match(text, /^請檢查我的作答/);
        assert.match(text, /- \(x\) \$S_3\$/);
        assert.match(text, /> Let \$G/);
        assert.doesNotMatch(text, /參考解答/, "批改前不匯出答案");
        const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "下載 .md 檔" }).click()]);
        assert.equal(file.suggestedFilename(), "Group theory 小考 作答.md");
        assert.equal(fs.readFileSync(await file.path(), "utf8"), text);
        await page.keyboard.press("Escape");
        await page.locator("[role=dialog]").waitFor({ state: "detached" });

        await page.reload();
        await page.locator("#q-8").waitFor();
        assert.equal(await count(page), "4 / 8", "重新整理後答案還在");
        await page.evaluate(() => document.querySelector("#q-7").scrollIntoView());
        await page.waitForFunction(() => Math.abs(document.querySelector(".head").getBoundingClientRect().top) < 1);

        // 批改：第 1 題選錯，第 2 題漏選，第 3 題錯一格，第 4 題和參考解答不同，其他沒有寫
        assert.doesNotMatch(await page.locator("main").innerHTML(), /參考解答/, "批改前頁面上沒有答案");
        await page.locator("header").getByRole("button", { name: "批改" }).click();
        assert.equal((await page.locator(".nums").innerText()).replace(/\s+/g, " "), "得分 1 / 1 / 3 / 6");
        assert.deepEqual(await page.locator("#q-1 label").evaluateAll((l) => l.map((x) => ["right", "wrong", "missed"].find((c) => x.classList.contains(c)) ?? "")), ["missed", "wrong", "", ""]);
        assert.equal((await page.locator("#q-3 .gap.wrong s").innerText()) + (await page.locator("#q-3 .gap.wrong > span:last-child").innerText()), "121");
        assert.deepEqual(await page.locator("#q-6 .gap.missed > span:last-child").allInnerTexts(), ["6", "3", "2"], "沒有寫的補上答案");
        assert.equal(await page.locator("#q-4 .paper.differs").count(), 1);
        assert.equal(await page.locator("#q-8 .paper.missed").count(), 1);
        await page.locator("#q-1 label").nth(2).click({ force: true });
        assert.ok(await page.locator("#q-1 input").nth(1).isChecked(), "批改後不能修改");
        await page.getByRole("button", { name: "匯出給 AI 檢查" }).click();
        await page.getByText("需要檢查的 4 題").waitFor();
        assert.equal((await copied(page, "複製")).match(/^## 第/gm).length, 4);
        await page.keyboard.press("Escape");
        await page.locator("[role=dialog]").waitFor({ state: "detached" });
        await page.getByRole("button", { name: "繼續作答" }).click();
        assert.equal(await gaps.nth(1).inputValue(), "12", "回來後作答還在");
        assert.deepEqual(page.errors, []);
        console.log("PASS answers, keyboard, preview, export, reload, grading");
    };

    const library = async () => {
        const page = await open({ viewport: { width: 1100, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] }, false);
        const rows = page.locator("main .lr");
        const start = page.getByRole("button", { name: "加入並作答" });
        const back = page.getByRole("button", { name: "回到題目清單" });
        const total = async (text) => page.waitForFunction((t) => document.querySelector("header .count")?.innerText === t, text);

        await page.getByRole("button", { name: "使用範例題目" }).click();
        await total("0 / 21");
        await back.click();
        await rows.first().waitFor();
        assert.equal(await page.evaluate(() => location.hash), "", "回到清單");

        await page.getByRole("button", { name: "匯入題目" }).click();
        assert.ok(await start.isDisabled(), "沒有內容時不能加入");
        await page.locator("textarea").fill("只有文字");
        await page.getByText("找不到題目").waitFor();
        assert.ok(await start.isDisabled(), "沒有題目時不能加入");
        assert.match(await copied(page, "複製出題說明"), /^請幫我出一份練習題/);
        await page.locator("input[type=file]").setInputFiles({ name: "q.md", mimeType: "text/markdown", buffer: Buffer.from(demo) });
        await page.getByText("共 8 題：單選 2、多選 2、填空 2、問答 2").waitFor();
        await start.click();
        await total("0 / 8");
        await page.locator("#q-1 label").first().click();
        await page.goBack();
        await rows.nth(1).waitFor();
        assert.match(await rows.first().innerText(), /Group theory 小考[\s\S]*1 \/ 8/, "新的在前，顯示進度");
        await page.goForward();
        await total("1 / 8");
        await page.goBack();

        await page.getByRole("button", { name: "匯入題目" }).click();
        await page.locator("textarea").fill(demo);
        await page.getByText("清單裡已經有一份相同的題目").waitFor();
        await page.evaluate(() => (Storage.prototype.setItem = () => { throw new Error("quota"); }));
        await start.click();
        await page.getByText("儲存空間不夠").waitFor();
        await page.reload();

        await page.getByRole("button", { name: "刪除「Group theory 小考」" }).click();
        await page.getByRole("button", { name: "取消" }).click();
        assert.equal(await rows.count(), 2, "取消後還在");
        await page.getByRole("button", { name: "刪除「Group theory 小考」" }).click();
        await page.getByRole("button", { name: "刪除題目", exact: true }).click();
        await page.waitForFunction(() => document.querySelectorAll("main .lr").length === 1);
        assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("quiz:"))), ["quiz:list"], "作答也刪除");
        assert.deepEqual(page.errors, []);
        console.log("PASS sample, import, history, duplicate, full storage, delete");
    };

    const screens = async (name, options) => {
        const page = await open(options, false);
        // 手機用 HTTP 連線時沒有 navigator.clipboard
        await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
        const check = async (part) => {
            await page.waitForTimeout(600);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${part} overflow`);
            if (shots) await page.screenshot({ path: path.join(shots, `quiz-${part}-${name}.png`) });
        };
        // 手機頂欄最右邊的按鈕：只有切換主題時離螢幕 8px，有「匯入題目」時離 16px
        const lastButton = () =>
            page.locator("header .right button").last().evaluate((el) => [el.getAttribute("aria-label"), innerWidth - el.getBoundingClientRect().right]);
        await check("empty");
        if (options.isMobile) assert.deepEqual(await lastButton(), ["切換主題", 8], `${name} empty bar`);
        await page.getByRole("button", { name: "使用範例題目" }).click();
        await page.locator("#q-21").waitFor();
        await check("sample");
        await page.getByRole("button", { name: "回到題目清單" }).click();
        await page.locator("main .lr").waitFor();
        await check("list");
        if (options.isMobile) assert.deepEqual(await lastButton(), ["匯入題目", 16], `${name} list bar`);
        await page.getByRole("button", { name: "匯入題目" }).click();
        await page.locator("textarea").fill(`${demo}\n## 沒有答案的題目 ____`);
        await copied(page, "複製出題說明", false);
        await check("import");
        assert.deepEqual(page.errors, []);
        console.log(`PASS list and import ${name}`);
    };

    const layout = async (name, options) => {
        const page = await open(options);
        await page.locator("#a-4").fill("Every subgroup of a cyclic group is cyclic, and its order divides n. ".repeat(12));
        // 重新載入，字體晚一點才到：欄位的高度要依新的字體重算
        await page.route(/\.woff2/, async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 400));
            await route.fallback();
        });
        await page.reload();
        await page.locator("#q-8").waitFor();
        await page.waitForTimeout(100);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(200);
        const issues = await page.evaluate(() => {
            const out = [];
            if (document.documentElement.scrollWidth > innerWidth) out.push("page overflow");
            for (const t of document.querySelectorAll("textarea")) {
                const shown = t.style.height;
                t.style.height = "0px";
                const need = t.scrollHeight;
                t.style.height = shown;
                if (Math.abs(parseFloat(shown) - Math.max(need, innerWidth <= 760 ? 44 : 36)) > 1) out.push(`${t.id} height ${shown}, needs ${need}px`);
            }
            for (const l of document.querySelectorAll("label")) if (l.offsetHeight < 44) out.push("option smaller than 44px");
            return out;
        });
        assert.deepEqual([...issues, ...page.errors], [], name);
        await page.locator("#q-1 label").first().click();
        await page.waitForTimeout(400);
        if (shots) await page.screenshot({ path: path.join(shots, `quiz-${name}.png`), fullPage: true });
        const gap = page.locator("#q-3 input.gap").first();
        for (const text of ["知っています", "知っていますか", "abcdefghijkl"]) {
            await gap.fill(text);
            assert.ok(await gap.evaluate((el) => el.scrollWidth <= el.clientWidth), `${name}「${text}」沒有完整顯示`);
        }
        await gap.fill("很長的答案".repeat(12));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} long blank overflow`);
        await page.locator("header").getByRole("button", { name: "批改" }).click();
        await page.waitForTimeout(300);
        const graded = await page.evaluate(() => {
            const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
            const light = (color) => {
                cv.clearRect(0, 0, 1, 1);
                cv.fillStyle = color;
                cv.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...cv.getImageData(0, 0, 1, 1).data].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const back = light(getComputedStyle(document.querySelector(".score")).backgroundColor);
            const low = [...document.querySelectorAll(".nums b")].filter((b) => {
                const text = light(getComputedStyle(b).color);
                return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05) < 4.5;
            });
            return { overflow: document.documentElement.scrollWidth > innerWidth, low: low.map((b) => b.className) };
        });
        assert.deepEqual(graded, { overflow: false, low: [] }, `${name} graded`);
        if (shots) await page.screenshot({ path: path.join(shots, `quiz-graded-${name}.png`), fullPage: true });
        console.log(`PASS layout ${name}`);
    };

    try {
        await Promise.all([
            desktop(),
            library(),
            screens("small", { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }),
            ...["light", "dark"].flatMap((colorScheme) => [
                screens(`desktop-${colorScheme}`, { viewport: { width: 1100, height: 800 }, colorScheme }),
                screens(`phone-${colorScheme}`, { viewport: { width: 390, height: 844 }, colorScheme, isMobile: true, hasTouch: true }),
                layout(`desktop-${colorScheme}`, { viewport: { width: 1100, height: 900 }, colorScheme }),
                layout(`phone-${colorScheme}`, { viewport: { width: 390, height: 844 }, colorScheme, isMobile: true, hasTouch: true }),
            ]),
            layout("small", { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }),
        ]);
    } finally {
        await browser.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
