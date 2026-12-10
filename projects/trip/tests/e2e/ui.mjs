// 畫面測試：建立範例行程，檢查各種尺寸的版面、深色模式、模擬時間的提醒，並截圖。
// 用法：node projects/trip/tests/e2e/ui.mjs <網址，例如 http://localhost:3001/trip/old/> <截圖資料夾> [chromium|webkit]
import { chromium, webkit } from "playwright";
import { mkdirSync } from "node:fs";

const [base = "http://localhost:3001/trip/old/", out = "./shots", engine = "chromium"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browserType = engine === "webkit" ? webkit : chromium;
const browser = await browserType.launch();
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};

async function run(name, opts, fn) {
    const ctx = await browser.newContext(opts);
    // 開發時的「留言」按鈕會蓋住手機版的第一個分頁，測試時不載入
    await ctx.route("**/__feedback.js", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/favicon|og\/|manifest|404|Permissions policy violation: unload/.test(m.text()) && errors.push(m.text()));
    try {
        await fn(page);
    } catch (e) {
        check(false, `${name}：${e.message.split("\n")[0]}`);
    }
    check(!errors.length, `${name}：沒有 JavaScript 錯誤${errors.length ? `（${errors.slice(0, 3).join(" | ")}）` : ""}`);
    await ctx.close();
}

async function createSample(page, url = base) {
    await page.goto(url);
    await page.getByRole("button", { name: "建立範例行程" }).click();
    await page.getByRole("heading", { name: "東京四日遊（範例）" }).waitFor();
    await page.waitForTimeout(800);
}

async function layoutChecks(page, name, noPageScroll) {
    const m = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
        sh: document.documentElement.scrollHeight,
        ih: window.innerHeight,
    }));
    check(m.sw <= m.iw, `${name}：沒有橫向捲動（${m.sw} ≤ ${m.iw}）`);
    if (noPageScroll) check(m.sh <= m.ih + 1, `${name}：整頁不捲動（${m.sh} ≤ ${m.ih}）`);
}

for (const scheme of ["light", "dark"]) {
    await run(`1920×1080 ${scheme}`, { viewport: { width: 1920, height: 1080 }, colorScheme: scheme, deviceScaleFactor: 1 }, async (page) => {
        await createSample(page);
        await layoutChecks(page, `1920×1080 ${scheme}`, true);
        const cols = await page.locator("section.col").count();
        check(cols >= 3, `1920×1080：一次顯示 ${cols} 天`);
        check(await page.getByText("淺草寺").first().isVisible(), "看得到淺草寺");
        await page.screenshot({ path: `${out}/${engine}-desk-1920-${scheme}.png` });
    });
}

await run("1366×768", { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 }, async (page) => {
    await createSample(page);
    await layoutChecks(page, "1366×768", true);
    await page.screenshot({ path: `${out}/${engine}-desk-1366.png` });
});

const phone = { viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: engine !== "firefox", hasTouch: true };
for (const scheme of ["light", "dark"]) {
    await run(`402×874 ${scheme}`, { ...phone, colorScheme: scheme }, async (page) => {
        await createSample(page);
        await layoutChecks(page, `402×874 ${scheme}`, true);
        check((await page.locator("section.col").count()) === 1, "手機：一次顯示 1 天");
        check(await page.locator(".tabbar").isVisible(), "手機：有下方分頁");
        await page.screenshot({ path: `${out}/${engine}-phone-days-${scheme}.png` });
        await page.locator(".tabbar").getByText("景點").click();
        await page.waitForTimeout(300);
        await layoutChecks(page, "手機景點池", true);
        await page.screenshot({ path: `${out}/${engine}-phone-pool-${scheme}.png` });
        await page.locator(".tabbar").getByText("分帳").click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/${engine}-phone-money-${scheme}.png` });
        check(await page.getByText("怎麼還錢").isVisible(), "分帳：有結算結果");
        await page.locator(".tabbar").getByText("地圖").click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/${engine}-phone-map-${scheme}.png` });
        await page.locator(".tabbar").getByText("行程").click();
        await page.getByRole("button", { name: /淺草寺/ }).first().click();
        await page.getByRole("dialog").waitFor();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/${engine}-phone-editor-${scheme}.png` });
    });
}

// 旅途中模式：模擬 2027-03-01 15:45（東京時間），淺草寺 15:53 結束，應該跳出提醒
await run("旅途中模式", { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, async (page) => {
    await page.goto(base);
    await createSample(page, `${base}?now=2027-03-01T15:45`);
    await page.waitForTimeout(500);
    const alert = page.getByRole("alertdialog");
    await alert.waitFor({ timeout: 5000 });
    const text = await alert.innerText();
    check(/淺草寺/.test(text), `跳出提醒：${text.split("\n")[0]}`);
    check(await page.locator(".now-line").first().isVisible(), "有「現在」線");
    check(await page.locator(".item.current").count() === 1, "目前的項目有標示");
    await page.screenshot({ path: `${out}/${engine}-travel-mode.png` });
    await alert.getByRole("button", { name: /提早結束/ }).click();
    await page.getByRole("dialog").waitFor();
    const sheet = await page.getByRole("dialog").innerText();
    check(/淺草咖啡廳/.test(sheet), "提早結束：列出加碼選項");
    await page.screenshot({ path: `${out}/${engine}-early.png` });
});

// 多人同步：A 開始共用 → B 用可編輯連結加入並新增項目 → A 看到；C 用唯讀連結不能修改
{
    const make = async () => {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        await ctx.route("**/__feedback.js", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
        return ctx.newPage();
    };
    try {
        const a = await make();
        await createSample(a);
        await a.getByRole("button", { name: "更多" }).click();
        await a.getByRole("button", { name: "共用", exact: true }).click();
        await a.getByRole("button", { name: "開始共用" }).click();
        await a.getByText("可編輯連結").waitFor();
        const codes = await a.locator(".link code").allInnerTexts();
        const [edit, view] = codes;
        check(edit.includes("#/k/") && view.includes("#/k/"), "共用後有可編輯和唯讀連結");
        await a.getByText("已同步").waitFor({ timeout: 10000 });

        const b = await make();
        await b.goto(edit);
        await b.getByRole("heading", { name: "東京四日遊（範例）" }).waitFor({ timeout: 10000 });
        const who = b.getByRole("dialog", { name: "你是哪一位？" });
        await who.waitFor();
        await who.getByRole("button", { name: "小華" }).click();
        await b.getByRole("button", { name: "＋ 加入行程" }).first().click();
        await b.getByPlaceholder("例如：午餐、搭新幹線").fill("B 加的午餐");
        await b.getByRole("dialog").getByRole("button", { name: "加入", exact: true }).click();
        await a.getByText("B 加的午餐").waitFor({ timeout: 5000 });
        check(true, "B 新增的項目同步到 A");
        check(await a.locator(".peer").count() >= 1, "A 看得到 B 在線上");

        const c = await make();
        await c.goto(view);
        await c.getByText("這是唯讀連結").waitFor({ timeout: 10000 });
        check(await c.getByRole("button", { name: "＋ 加入行程" }).count() === 0, "唯讀連結沒有新增按鈕");
        check(await c.getByText("B 加的午餐").isVisible(), "唯讀連結看得到最新內容");
        await a.getByRole("button", { name: "紀錄" }).click();
        check(await a.getByText("在 2027-03-01 加入「B 加的午餐」").isVisible(), "變更紀錄記下 B 的操作");
        await a.screenshot({ path: `${out}/${engine}-sync.png` });
        for (const p of [a, b, c]) await p.context().close();
    } catch (e) {
        check(false, `多人同步：${e.message.split("\n")[0]}`);
    }
}

await browser.close();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
