import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import toolboxDev from "@toolbox/shared/dev";

// The hub: home page, 404, icons, link preview images.
// Projects in projects/<slug>/ build on their own; scripts/build.mjs copies them to dist/<slug>/.
// In dev, scripts/dev.mjs starts every project on its own port, and links move between them.
export default defineConfig({
    // Full URLs for link previews (og:image, og:url)
    site: "https://tool.actcfx.net",
    // Every page is built as <slug>/index.html, so URLs end with "/"
    build: { format: "directory" },
    trailingSlash: "ignore",
    server: { port: 3000 },
    integrations: [svelte(), ...toolboxDev()],
});
