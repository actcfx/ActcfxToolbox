import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";

// This project is served at /jp-verbs/ inside the hub site.
// Build output goes to ./dist; the hub's build script copies it to dist/jp-verbs/.
export default defineConfig({
    site: "https://tool.actcfx.net",
    base: "/jp-verbs/",
    build: { format: "directory" },
    trailingSlash: "ignore",
    integrations: [svelte(), ...toolboxDev({ slug: "jp-verbs" })],
});
