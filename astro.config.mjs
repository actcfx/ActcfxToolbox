import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";
import toolboxVersion from "@toolbox/shared/version-plugin";

// The hub: home page, 404, icons, link preview images.
// Projects in projects/<slug>/ build on their own; scripts/build.mjs copies them to dist/<slug>/.
// In dev, scripts/dev.mjs shows the hub and every project on one port.
export default defineConfig({
    // Full URLs for link previews (og:image, og:url)
    // 連結預覽要完整網址；alpha 版在 Cloudflare 的建置變數設定 SITE_URL（例如 https://alpha.tool.actcfx.net）
    site: process.env.SITE_URL || "https://tool.actcfx.net",
    // Every page is built as <slug>/index.html, so URLs end with "/"
    build: { format: "directory" },
    trailingSlash: "ignore",
    server: { port: 3000 },
    vite: { server: { watch: { ignored: ["**/.claude/**"] } } },
    integrations: [svelte(), ...toolboxDev(), toolboxVersion()],
});
