// npm run new <slug> [標題] —— 建立新專案 projects/<slug>/
// 每個專案是獨立的 Astro 網站（自己的 package.json 和 astro.config.mjs），建置後放在網址 /<slug>/。
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { root, projectsDir } from "./projects.mjs";

const [slug, ...titleParts] = process.argv.slice(2);

if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    console.error("用法：npm run new <slug> [標題]\nslug 只能用小寫英數與 -，例如 jp-verbs");
    process.exit(1);
}
const dir = join(projectsDir, slug);
if (existsSync(dir) || existsSync(join(root, "src", "pages", slug))) {
    console.error(`projects/${slug}/ 或 src/pages/${slug} 已經存在`);
    process.exit(1);
}

const title = titleParts.join(" ") || slug;
const today = new Date().toISOString().slice(0, 10);
const json = (data) => JSON.stringify(data, null, 4) + "\n";
const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const dep = (name) => rootPkg.dependencies[name];

await mkdir(join(dir, "src", "pages"), { recursive: true });
await writeFile(join(dir, "project.json"), json({ title, description: "", date: today, tags: [], hidden: false }));
await writeFile(join(dir, "package.json"), json({
    name: `@toolbox/${slug}`,
    private: true,
    type: "module",
    scripts: { dev: "astro dev", build: "astro build", astro: "astro" },
    dependencies: {
        "@astrojs/svelte": dep("@astrojs/svelte"),
        "@fontsource-variable/m-plus-2": dep("@fontsource-variable/m-plus-2"),
        "@toolbox/shared": "*",
        astro: dep("astro"),
        svelte: dep("svelte"),
    },
}));
await writeFile(join(dir, "astro.config.mjs"), `import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";
import toolboxVersion from "@toolbox/shared/version-plugin";

// This project is served at /${slug}/ inside the hub site.
// Build output goes to ./dist; the hub's build script copies it to dist/${slug}/.
export default defineConfig({
    // 連結預覽要完整網址；alpha 版在 Cloudflare 的建置變數設定 SITE_URL（例如 https://alpha.tool.actcfx.net）
    site: process.env.SITE_URL || "https://tool.actcfx.net",
    base: "/${slug}/",
    build: { format: "directory" },
    trailingSlash: "ignore",
    integrations: [svelte(), ...toolboxDev({ slug: "${slug}" }), toolboxVersion()],
});
`);
await writeFile(join(dir, "src", "pages", "index.astro"), `---
import PageMeta from "@toolbox/shared/PageMeta.astro";
import meta from "../../project.json";
import "@fontsource-variable/m-plus-2";
---
<!doctype html>
<html lang="zh-Hant">
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{meta.title}</title>
        <PageMeta title={meta.title} description={meta.description} image="/og/${slug}.png" />
    </head>
    <body>
        <main>
            <p><a href="/">← 回到首頁</a></p>
            <h1>{meta.title}</h1>
            <p>內容放這裡。</p>
        </main>
        {import.meta.env.DEV && <script is:inline src="/__feedback.js"></script>}
    </body>
</html>

<style is:global>
    :root {
        color-scheme: light dark;
        font-family: "M PLUS 2 Variable", system-ui, sans-serif;
    }
    body {
        margin: 0;
        background: light-dark(#f7f8fa, #14161a);
        color: light-dark(#1d2430, #e6e9ef);
    }
    main {
        max-width: 760px;
        margin: 0 auto;
        padding: 32px 16px;
    }
</style>
`);

// Link the new workspace package into node_modules
const r = spawnSync("npm", ["install"], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(`✓ 已建立 projects/${slug}/（project.json、package.json、astro.config.mjs、src/pages/index.astro）
  執行 npm run dev 後在首頁點卡片預覽；或只開這個專案：npm run dev -- ${slug}`);
