// 建置完成後產生 Service Worker（dist/sw.js），並把版本寫進 index.html。
// 版本由檔案內容計算，內容沒有改變時版本也不變。
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const sha = (data) => createHash("sha256").update(data).digest("hex");

/** 從 index.html 開始，找出頁面會用到的檔案（只有授權頁使用的檔案不包括在內） */
export function reachable(html, assets) {
    const found = new Set();
    const queue = [html];
    for (let text = queue.pop(); text !== undefined; text = queue.pop()) {
        for (const [name, content] of assets) {
            if (found.has(name) || !text.includes(name)) continue;
            found.add(name);
            if (/\.(js|css)$/.test(name)) queue.push(content.toString("utf8"));
        }
    }
    return [...found].sort();
}

export function buildApp(html, assets, base) {
    const names = reachable(html, assets);
    const build = sha([sha(html), ...names.map((name) => `${name} ${sha(assets.get(name))}`)].join("\n")).slice(0, 16);
    return { build, base, files: [base, ...names.map((name) => `${base}_astro/${name}`)] };
}

export const withBuild = (html, build) => html.replace("</head>", `<meta name="trip-build" content="${build}"></head>`);

/** enabled 是 false 時輸出 stop.js，讓已經安裝的裝置解除註冊並刪除快取 */
export default function offlineApp({ enabled = true } = {}) {
    let base = "/";
    return {
        name: "trip-offline",
        hooks: {
            "astro:config:done": ({ config }) => {
                base = config.base.endsWith("/") ? config.base : `${config.base}/`;
            },
            "astro:build:done": async ({ dir, logger }) => {
                const at = (path) => fileURLToPath(new URL(path, dir));
                const source = (name) => readFile(new URL(name, import.meta.url), "utf8");
                const html = await readFile(at("index.html"), "utf8");
                if (!html.includes("</head>")) throw new Error("index.html 沒有 </head>，無法寫入版本");
                if (!enabled) {
                    await writeFile(at("index.html"), withBuild(html, "off"));
                    await writeFile(at("sw.js"), await source("stop.js"));
                    logger.warn("離線使用已停用（TRIP_OFFLINE=off）");
                    return;
                }
                const assets = new Map();
                for (const name of await readdir(at("_astro"))) assets.set(name, await readFile(at(`_astro/${name}`)));
                const app = buildApp(html, assets, base);
                await writeFile(at("index.html"), withBuild(html, app.build));
                await writeFile(at("sw.js"), (await source("sw.js")).replace("__APP__;", () => `${JSON.stringify(app)};`));
                logger.info(`離線使用：版本 ${app.build}，${app.files.length} 個檔案`);
            },
        },
    };
}
