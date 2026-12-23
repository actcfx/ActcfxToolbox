import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";
import toolboxVersion from "@toolbox/shared/version-plugin";

// This project is served at /trip/ inside the hub site.
// Build output goes to ./dist; the hub's build script copies it to dist/trip/.
// In dev, /trip/api (HTTP and WebSocket) goes to `wrangler dev`, started by the hub's npm run dev.
const apiPort = (() => {
    try {
        return JSON.parse(process.env.TOOLBOX_DEV || "{}").api || 3999;
    } catch {
        return 3999;
    }
})();

export default defineConfig({
    // 連結預覽要完整網址；alpha 版在 Cloudflare 的建置變數設定 SITE_URL（例如 https://alpha.tool.actcfx.net）
    site: process.env.SITE_URL || "https://tool.actcfx.net",
    base: "/trip/",
    build: { format: "directory" },
    trailingSlash: "ignore",
    // Astro 的開發工具列會蓋住手機版下方的分頁
    devToolbar: { enabled: false },
    integrations: [svelte(), ...toolboxDev({ slug: "trip" }), toolboxVersion()],
    vite: {
        server: {
            // Astro 會先把網址開頭的 /trip 拿掉，所以一般請求比對 /api，再把 /trip 加回去；
            // WebSocket 升級不經過 Astro，網址還是 /trip/api/...
            proxy: {
                "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true, rewrite: (p) => `/trip${p}` },
                "/trip/api": { target: `http://127.0.0.1:${apiPort}`, ws: true, changeOrigin: true },
            },
        },
    },
});
