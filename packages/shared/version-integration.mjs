// Astro 整合外掛：正式建置時透過 Vite define 靜態注入 __TOOLBOX_VERSION__；
// 開發伺服器（npm run dev）則監聽 Git 狀態與 version.json，動態更新版本號而無須重啟。
import { execFileSync } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRepoVersion } from "./version.mjs";

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VERSION_EXPR = 'typeof __TOOLBOX_VERSION__ !== "undefined" ? __TOOLBOX_VERSION__ : fallback';

export function transformAppVersionCode(code, info) {
    if (!code.includes(VERSION_EXPR)) return null;
    return code.replace(VERSION_EXPR, JSON.stringify(info));
}

export function createDevVersionPlugin(rootDir = DEFAULT_ROOT, opts = {}) {
    const absRoot = resolve(rootDir);
    const resolveVersion = opts.resolveVersion ?? (() => resolveRepoVersion(absRoot));
    const defaultAppVersionFile = join(absRoot, "packages", "shared", "appVersion.ts");
    const versionJsonFile = resolve(absRoot, "version.json");

    let cachedInfo = resolveVersion();
    let cachedKey = JSON.stringify(cachedInfo);
    const trackedIds = new Set();
    const trackedFiles = new Set();
    let lastCheck = 0;

    const isAppVersionId = (id) => {
        const clean = String(id || "").split("?")[0].replaceAll("\\", "/");
        return clean.endsWith("/packages/shared/appVersion.ts") || clean.endsWith("/@toolbox/shared/appVersion.ts");
    };

    const collectModules = (mg) => {
        if (!mg) return [];
        const mods = new Set();
        for (const id of trackedIds) {
            const mod = mg.getModuleById?.(id);
            if (mod) mods.add(mod);
        }
        for (const file of [...trackedFiles, defaultAppVersionFile]) {
            const byFile = mg.getModulesByFile?.(file);
            if (byFile) {
                for (const mod of byFile) mods.add(mod);
            }
        }
        return [...mods];
    };

    const refreshVersion = async (server, triggerReload) => {
        const next = resolveVersion();
        const nextKey = JSON.stringify(next);
        if (nextKey === cachedKey) return false;
        cachedInfo = next;
        cachedKey = nextKey;

        const ts = Date.now();
        if (server.environments) {
            for (const env of Object.values(server.environments)) {
                const mods = collectModules(env.moduleGraph);
                for (const mod of mods) {
                    env.moduleGraph.invalidateModule(mod, new Set(), ts, true);
                    if (env.name !== "client" && typeof env.reloadModule === "function") {
                        await env.reloadModule(mod);
                    }
                }
            }
        } else if (server.moduleGraph) {
            for (const mod of collectModules(server.moduleGraph)) {
                server.moduleGraph.invalidateModule(mod, new Set(), ts, true);
            }
        }

        if (triggerReload) {
            const clientHot = server.environments?.client?.hot;
            if (clientHot?.send) {
                clientHot.send({ type: "full-reload", path: "*" });
            } else {
                server.ws?.send?.({ type: "full-reload", path: "*" });
            }
        }
        return true;
    };

    return {
        name: "toolbox-version-dev",
        enforce: "pre",
        transform(code, id) {
            if (!isAppVersionId(id)) return null;
            trackedIds.add(id);
            trackedFiles.add(String(id).split("?")[0]);
            cachedInfo = resolveVersion();
            cachedKey = JSON.stringify(cachedInfo);
            const replaced = transformAppVersionCode(code, cachedInfo);
            if (replaced === null) return null;
            return { code: replaced, map: null };
        },
        configureServer(server) {
            const watchers = [];
            let timer = null;

            const scheduleRefresh = () => {
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => {
                    timer = null;
                    void refreshVersion(server, true);
                }, 120);
            };

            let gitDir = "";
            try {
                const raw = execFileSync("git", ["rev-parse", "--git-dir"], {
                    cwd: absRoot,
                    encoding: "utf8",
                    stdio: ["ignore", "pipe", "ignore"],
                }).trim();
                if (raw) gitDir = resolve(absRoot, raw);
            } catch {
                gitDir = "";
            }

            if (gitDir && existsSync(gitDir)) {
                try {
                    watchers.push(
                        watch(gitDir, { persistent: false }, (_event, filename) => {
                            const name = filename ? String(filename) : "";
                            if (!name || name === "HEAD" || name === "packed-refs") {
                                scheduleRefresh();
                            }
                        }),
                    );
                } catch {
                    // 無法監聽 .git 目錄時仍可透過 HTTP 請求中介層檢查
                }

                const refsDir = join(gitDir, "refs");
                if (existsSync(refsDir)) {
                    try {
                        watchers.push(
                            watch(refsDir, { recursive: true, persistent: false }, () => {
                                scheduleRefresh();
                            }),
                        );
                    } catch {
                        // 環境不支援遞迴監聽時仍可透過 HTTP 請求中介層檢查
                    }
                }
            }

            server.watcher?.on?.("change", (file) => {
                if (resolve(String(file)) === versionJsonFile) {
                    scheduleRefresh();
                }
            });

            server.middlewares?.use?.((req, _res, next) => {
                const url = String(req.url || "");
                const skip =
                    req.method !== "GET" ||
                    url.includes("/_astro/") ||
                    url.includes("/@") ||
                    url.includes("/node_modules/") ||
                    url.includes(".well-known");
                if (skip) {
                    next();
                    return;
                }
                const now = Date.now();
                if (now - lastCheck <= 500) {
                    next();
                    return;
                }
                lastCheck = now;
                refreshVersion(server, false).then(
                    () => next(),
                    () => next(),
                );
            });

            server.httpServer?.once?.("close", () => {
                if (timer) {
                    clearTimeout(timer);
                    timer = null;
                }
                for (const w of watchers) {
                    try {
                        w.close();
                    } catch {
                        // 忽略關閉監聽器時的錯誤
                    }
                }
            });
        },
    };
}

export default function toolboxVersion(options = {}) {
    return {
        name: "toolbox-version",
        hooks: {
            "astro:config:setup": ({ command, updateConfig }) => {
                const rootDir = options.rootDir ? resolve(options.rootDir) : DEFAULT_ROOT;
                if (command === "dev") {
                    updateConfig({
                        vite: {
                            ssr: {
                                noExternal: ["@toolbox/shared"],
                            },
                            optimizeDeps: {
                                exclude: ["@toolbox/shared", "@toolbox/shared/appVersion"],
                            },
                            plugins: [createDevVersionPlugin(rootDir)],
                        },
                    });
                    return;
                }
                const info = resolveRepoVersion(rootDir);
                updateConfig({
                    vite: {
                        ssr: {
                            noExternal: ["@toolbox/shared"],
                        },
                        define: {
                            __TOOLBOX_VERSION__: JSON.stringify(info),
                        },
                    },
                });
            },
        },
    };
}
