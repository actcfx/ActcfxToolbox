// npm run og —— 產生連結預覽圖（Open Graph，1200×630）
// 直接截取網頁最上方的畫面：
// public/og/site.png：首頁（404 也用這張）
// public/og/<slug>.png：每個 projects/<slug>/
// 流程：npm run build（入口網站和全部專案）→ 在本機開預覽伺服器 → 用 Chromium 截圖。
// 需要 Playwright 的 Chromium：第一次先跑 npx playwright install chromium
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { preview } from "astro";
import { chromium } from "playwright";
import { root, listProjects } from "./projects.mjs";

const outDir = join(root, "public", "og");
const port = 4329;

const shots = [{ name: "site", path: "/" }, ...listProjects().map((p) => ({ name: p.slug, path: `/${p.slug}/` }))];

const built = spawnSync("node", [join(root, "scripts", "build.mjs")], { cwd: root, stdio: "inherit" });
if (built.status !== 0) process.exit(built.status ?? 1);
// The preview server serves dist/, which holds the hub and every project
const server = await preview({ root, server: { port }, logLevel: "warn" });
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "dark", deviceScaleFactor: 1 });
try {
    for (const s of shots) {
        await page.goto(`http://localhost:${port}${s.path}`, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500); // let entrance animations finish
        await page.screenshot({ path: join(outDir, `${s.name}.png`) });
        console.log(`✓ public/og/${s.name}.png  ←  ${s.path}`);
    }
} finally {
    await browser.close();
    await server.stop();
}
