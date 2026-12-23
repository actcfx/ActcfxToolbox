import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

// Svelte 外掛讓測試可以載入使用 $state、$derived 的 .svelte.ts 檔案。
// browser 條件讓 Svelte 使用瀏覽器版的程式（預設會用伺服器版，$state 不會更新）。
export default defineConfig({
    plugins: [svelte({ configFile: false })],
    resolve: { conditions: ["browser"] },
    test: { include: ["tests/**/*.test.ts"] },
});
