// Astro integration: links between the hub and the projects (dev server only).
// In dev, the hub and each project run as separate servers on separate ports,
// because two Vite servers cannot share one port (their /@vite/, /src/ paths would clash).
// This moves the browser to the right server:
// - on the hub: a page request for /<slug>/... goes to that project's port
// - on a project: a page request outside /<slug>/ (for example the "/" home link),
//   and the site icons, go to the hub's port
// Ports come from $TOOLBOX_DEV (JSON { hub, projects: { slug: port } }), set by the hub's npm run dev.
// When a project runs alone, the hub is expected at port 3000.

const ports = () => {
    try {
        return JSON.parse(process.env.TOOLBOX_DEV || "{}");
    } catch {
        return {};
    }
};

const hubFiles = /^\/(favicon\.|apple-touch-icon|icon-\d+|site\.webmanifest|og\/)/;

const redirect = (req, res, port, path) => {
    const host = (req.headers.host || "localhost").replace(/:\d+$/, "");
    res.writeHead(302, { Location: `http://${host}:${port}${path}`, "Cache-Control": "no-store" });
    res.end();
};

export default function links({ slug } = {}) {
    return {
        name: "toolbox-dev-links",
        hooks: {
            "astro:config:setup": ({ command, updateConfig }) => {
                if (command !== "dev") return;
                const conf = ports();
                const handle = (req, res, next) => {
                    if (req.method !== "GET") return next();
                    // originalUrl: Astro removes the base (/<slug>) from req.url before this runs
                    const url = new URL(req.originalUrl || req.url, "http://x");
                    const page = String(req.headers.accept || "").includes("text/html");
                    if (slug) {
                        // A project: everything outside /<slug>/ that is a page or a hub file belongs to the hub
                        const inside = url.pathname === `/${slug}` || url.pathname.startsWith(`/${slug}/`);
                        if (!inside && (page || hubFiles.test(url.pathname))) {
                            return redirect(req, res, conf.hub || 3000, url.pathname + url.search);
                        }
                    } else if (page) {
                        // The hub: /<slug>/... belongs to a project
                        const first = url.pathname.split("/")[1];
                        const port = conf.projects?.[first];
                        if (port) return redirect(req, res, port, url.pathname + url.search);
                    }
                    next();
                };
                // Astro puts its base handling at the front of the stack (it answers "/" with a 404),
                // so this goes in front of it, from a post hook that runs after Astro's
                updateConfig({
                    vite: {
                        plugins: [{
                            name: "toolbox-dev-links",
                            enforce: "post",
                            configureServer: (server) => () => server.middlewares.stack.unshift({ route: "", handle }),
                        }],
                    },
                });
            },
        },
    };
}
