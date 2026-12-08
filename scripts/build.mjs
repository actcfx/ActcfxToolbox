// npm run build —— 建置整個網站到 dist/
// 1. 建置入口網站（首頁、404、圖示、預覽圖）到 dist/
// 2. 每個 projects/<slug>/ 各自跑 npm run build，再把它的 dist/ 複製到 dist/<slug>/
import { cp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { root, listProjects } from "./projects.mjs";

const run = (cmd, args, cwd) => {
    const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) process.exit(r.status ?? 1);
};

const dist = join(root, "dist");
const only = process.argv.slice(2); // npm run build -- jp-verbs：只重建這些專案（入口網站照常建置）

console.log("▶ 入口網站");
run("npx", ["astro", "build"], root);

for (const p of listProjects()) {
    const out = join(dist, p.slug);
    if (existsSync(out)) {
        console.error(`✗ dist/${p.slug}/ 已經被入口網站使用，請改專案名稱或移除 src/pages/${p.slug}`);
        process.exit(1);
    }
    if (!only.length || only.includes(p.slug)) {
        console.log(`▶ projects/${p.slug}`);
        run("npm", ["run", "build"], p.dir);
    }
    const src = join(p.dir, "dist");
    if (!existsSync(src)) {
        console.error(`✗ projects/${p.slug}/dist 不存在，建置沒有產生輸出`);
        process.exit(1);
    }
    await rm(out, { recursive: true, force: true });
    await cp(src, out, { recursive: true });
    console.log(`✓ dist/${p.slug}/`);
}
