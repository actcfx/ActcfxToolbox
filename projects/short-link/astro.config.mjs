import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";
import toolboxVersion from "@toolbox/shared/version-plugin";

// This project is served at /short-link/ inside the hub site.
// Build output goes to ./dist; the hub's build script copies it to dist/short-link/.
export default defineConfig({
    // 連結預覽要完整網址；alpha 版在 Cloudflare 的建置變數設定 SITE_URL（例如 https://alpha.tool.actcfx.net）
    site: process.env.SITE_URL || "https://tool.actcfx.net",
    base: "/short-link/",
    build: { format: "directory" },
    trailingSlash: "ignore",
    integrations: [svelte(), ...toolboxDev({ slug: "short-link" }), toolboxVersion()],
});
