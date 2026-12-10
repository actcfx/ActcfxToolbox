// 拖曳測試：同一天內調整順序、從景點池拖到某一天。
// 用法：node projects/trip/tests/e2e/dnd.mjs <網址>
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3001/trip/old/";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.route("**/__feedback.js", (r) => r.fulfill({ body: "" }));
const page = await ctx.newPage();
let failed = 0;
const check = (ok, msg) => {
    console.log(`${ok ? "✓" : "✗"} ${msg}`);
    if (!ok) failed++;
};

/** 從 from 的中心拖到 to 的中心（再往上或下偏移 dy） */
async function drag(from, to, dy = 0) {
    const a = await from.boundingBox();
    const b = await to.boundingBox();
    const [x0, y0] = [a.x + a.width / 2, a.y + a.height / 2];
    const [x1, y1] = [b.x + b.width / 2, b.y + b.height / 2 + dy];
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
        await page.mouse.move(x0 + ((x1 - x0) * i) / 20, y0 + ((y1 - y0) * i) / 20);
        await page.waitForTimeout(25);
    }
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(600);
}

await page.goto(base);
await page.getByRole("button", { name: "建立範例行程" }).click();
await page.getByRole("heading", { name: "東京四日遊（範例）" }).waitFor();
const day1 = page.locator("section.col").first();
const names = async () => (await day1.locator(".item .name").allInnerTexts()).map((s) => s.replace(/^\S+\s/, "").trim());
const before = await names();

// 晴空塔拖到淺草寺上面
const handles = day1.locator(".item .handle");
await drag(handles.nth(3), day1.locator(".item").nth(2), -30);
const after = await names();
check(after.indexOf("東京晴空塔") < after.indexOf("淺草寺"), `同一天調整順序：${before.join("→")} ⇒ ${after.join("→")}`);

// 從景點池把上野公園拖到第 2 天
const day2 = page.locator("section.col").nth(1);
const pool = page.locator(".pool .place").filter({ hasText: "上野公園" }).locator(".handle");
await drag(pool, day2.locator(".items"), 0);
const d2 = await day2.locator(".item .name").allInnerTexts();
check(d2.some((s) => s.includes("上野公園")), `從景點池拖到第 2 天：${d2.join("、") || "（空）"}`);

await page.getByRole("button", { name: "復原" }).click();
await page.waitForTimeout(300);
check(!(await day2.locator(".item .name").allInnerTexts()).some((s) => s.includes("上野公園")), "復原後上野公園從第 2 天移除");

await browser.close();
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
