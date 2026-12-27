// npm run dev —— 開入口網站、專案和後端 API，全部在同一個埠號（根目錄 package.json 的 devPort）
// 這個程式依網址的第一段，把請求（包括 WebSocket）轉給負責的伺服器，和部署後的網址相同：
// - /<slug>/api/*、短網址 /s/<代碼> 和 /.well-known/*：wrangler dev（有 worker/index.js 時才開，埠號是 devApiPort）
// - /<slug>/*：那個專案的開發伺服器
// - 其他網址：入口網站的開發伺服器
// 這些伺服器只在這台電腦內部使用，每次從 devApiPort 的下一個開始找空的埠號。
// 瀏覽器的資料（localStorage、IndexedDB）跟著 devPort 走，改變就看不到原本的資料。
// npm run dev -- jp-verbs：只開入口網站和指定的專案（專案多了以後比較省記憶體）
// npm run dev -- --host：讓其他裝置也能連
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer as createHttpServer, request } from "node:http";
import { connect, createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { root, listProjects } from "./projects.mjs";

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("-"));
const lan = args.includes("--host");
const extra = args.filter((a) => a.startsWith("-") && a !== "--host");
const all = listProjects();
const unknown = only.filter((s) => !all.some((p) => p.slug === s));
if (unknown.length) {
    console.error(`找不到專案：${unknown.join("、")}（可用：${all.map((p) => p.slug).join("、")}）`);
    process.exit(1);
}
const projects = all.filter((p) => !only.length || only.includes(p.slug));

const isFree = (port) => new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, () => s.close(() => resolve(true)));
});
const freeFrom = async (port) => {
    while (!(await isFree(port))) port++;
    return port;
};
const { devPort, devApiPort } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const port = await freeFrom(devPort);
const hasWorker = existsSync(join(root, "worker", "index.js"));
const apiPort = await freeFrom(devApiPort);
const hubPort = await freeFrom(apiPort + 1);
const projectPorts = {};
let last = hubPort;
for (const p of projects) projectPorts[p.slug] = last = await freeFrom(last + 1);

const env = {
    ...process.env,
    // Svelte Inspector：按 Cmd+X（Linux／Windows 是 Super／Windows 鍵 + X）後滑過元素，顯示元件的檔案和行數（只在開發伺服器）
    SVELTE_INSPECTOR_TOGGLE: process.env.SVELTE_INSPECTOR_TOGGLE ?? "meta-x",
};
const children = [];

const start = (name, cwd, port, script = "dev", command) => {
    const child = spawn("npm", command ?? ["run", script, "--", "--port", String(port), "--host", "127.0.0.1", ...extra], {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32",
    });
    const prefix = `[${name}] `;
    for (const stream of [child.stdout, child.stderr]) {
        let buf = "";
        stream.on("data", (d) => {
            buf += d;
            const lines = buf.split("\n");
            buf = lines.pop();
            for (const line of lines) process.stdout.write(prefix + line + "\n");
        });
    }
    child.on("exit", (code) => {
        if (code) console.error(`${prefix}結束（代碼 ${code}）`);
    });
    children.push(child);
};

start("hub", root, hubPort, "dev:hub"); // the hub's own "dev" is this script
for (const p of projects) start(p.slug, p.dir, projectPorts[p.slug]);
if (hasWorker) {
    // wrangler dev 需要 [assets] 的資料夾存在；開發時靜態檔案由各專案的 Astro 伺服器提供
    mkdirSync(join(root, "dist"), { recursive: true });
    start("api", root, apiPort, null, [
        "exec", "--", "wrangler", "dev", "--port", String(apiPort), "--ip", "127.0.0.1",
        "--show-interactive-dev-session=false",
    ]);
}

const targetPort = (url) => {
    const [, first, second] = url.split(/[/?#]/);
    if (hasWorker && (first === "s" || first === ".well-known" || (second === "api" && all.some((p) => p.slug === first)))) return apiPort;
    return projectPorts[first] ?? hubPort;
};
const front = createHttpServer((req, res) => {
    const out = request({
        host: "127.0.0.1",
        port: targetPort(req.url),
        method: req.method,
        path: req.url,
        headers: { ...req.headers, connection: "close" },
        agent: false, // 重複使用的連線可能剛好被對方關掉，請求就會失敗
    }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
    });
    out.on("error", () => {
        if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("開發伺服器還沒有準備好，請稍後重新整理。");
    });
    res.on("close", () => out.destroy());
    req.pipe(out);
});
front.on("upgrade", (req, socket, head) => {
    const out = connect(targetPort(req.url), "127.0.0.1", () => {
        const headers = [];
        for (let i = 0; i < req.rawHeaders.length; i += 2) headers.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`);
        out.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers.join("")}\r\n`);
        out.write(head);
        out.pipe(socket).pipe(out);
    });
    out.on("error", () => socket.destroy());
    socket.on("error", () => out.destroy());
    socket.on("close", () => out.destroy());
});
front.listen(port, lan ? undefined : "127.0.0.1");

console.log(`入口網站：http://localhost:${port}/`);
for (const p of projects) console.log(`  ${p.slug}：http://localhost:${port}/${p.slug}/`);
if (lan) {
    const ips = Object.values(networkInterfaces()).flat().filter((n) => n.family === "IPv4" && !n.internal);
    for (const { address } of ips) console.log(`其他裝置：http://${address}:${port}/`);
}
if (hasWorker) console.log(`API（wrangler dev）：http://localhost:${apiPort}/`);
if (port !== devPort) console.warn(`⚠ 埠號 ${devPort} 被占用，這次改用 ${port}，瀏覽器裡看不到原本的資料`);
if (hasWorker && apiPort !== devApiPort) console.warn(`⚠ API 的埠號 ${devApiPort} 被占用，這次改用 ${apiPort}，旅攜歸的 plugin 連不到`);

const stop = () => {
    for (const c of children) c.kill("SIGTERM");
    process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
