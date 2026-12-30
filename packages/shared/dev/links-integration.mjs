// Astro integration: lets scripts/dev.mjs show the hub and every project on one port (dev server only).
// scripts/dev.mjs sends each request to the right server by the first part of its path. Astro sets Vite's base to "/",
// so every server would use the same /src/ and /@vite/ URLs. In a project, this makes them start with /<slug>/.
import { hostname } from "node:os";

const name = hostname().toLowerCase();

export default function links({ slug } = {}) {
    return {
        name: "toolbox-dev-links",
        hooks: {
            "astro:config:setup": ({ command, updateConfig, addMiddleware }) => {
                if (command !== "dev") return;
                // IP addresses always work; other devices can also use this computer's name or its Tailscale name
                updateConfig({
                    server: { allowedHosts: [name, `${name}.local`, ".ts.net"] },
                    vite: {
                        server: {
                            watch: {
                                ignored: ["**/.claude/**"],
                            },
                        },
                    },
                });
                if (!slug) return;
                addMiddleware({ order: "pre", entrypoint: new URL("./base-middleware.mjs", import.meta.url) });
                updateConfig({
                    vite: {
                        plugins: [{
                            name: "toolbox-dev-links",
                            enforce: "post",
                            config: () => ({ base: `/${slug}/` }),
                            // Astro already removes /<slug> from the request, so Vite must not look for it again
                            configureServer: (server) => () => {
                                const { stack } = server.middlewares;
                                const i = stack.findIndex((m) => m.handle.name === "viteBaseMiddleware");
                                if (i >= 0) stack.splice(i, 1);
                            },
                        }],
                    },
                });
            },
        },
    };
}
