import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";
import toolboxVersion from "@toolbox/shared/version-plugin";
import offlineApp from "./offline/integration.mjs";

// This project is served at /trip/ inside the hub site.
// Build output goes to ./dist; the hub's build script copies it to dist/trip/.
export default defineConfig({
    // 連結預覽要完整網址；alpha 版在 Cloudflare 的建置變數設定 SITE_URL（例如 https://alpha.tool.actcfx.net）
    site: process.env.SITE_URL || "https://tool.actcfx.net",
    base: "/trip/",
    build: { format: "directory" },
    trailingSlash: "ignore",
    // Astro 的開發工具列會蓋住手機版下方的分頁
    devToolbar: { enabled: false },
    // 緊急停用離線使用時，在建置環境設定 TRIP_OFFLINE=off（步驟在 docs/usage.md）
    integrations: [svelte(), ...toolboxDev({ slug: "trip" }), toolboxVersion(), offlineApp({ enabled: process.env.TRIP_OFFLINE !== "off" })],
});
