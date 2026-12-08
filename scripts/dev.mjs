// npm run dev —— 開入口網站和專案的開發伺服器
// 入口網站從 3000 開始找空的埠號，每個專案再各用一個（只在本機開發時使用，部署不需要埠號）。
// 在入口網站點專案卡片，會自動轉到那個專案的伺服器；專案頁的「回到首頁」會轉回入口網站。
// npm run dev -- jp-verbs：只開入口網站和指定的專案（專案多了以後比較省記憶體）
// npm run dev -- --host：讓同一個網路的其他裝置也能連（參數會傳給每個伺服器）
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { root, listProjects } from "./projects.mjs";

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("-"));
const extra = args.filter((a) => a.startsWith("-"));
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
let next = 3000;
const freePort = async () => {
    while (!(await isFree(next))) next++;
    return next++;
};

const hubPort = await freePort();
const projectPorts = {};
for (const p of projects) projectPorts[p.slug] = await freePort();

const env = {
    ...process.env,
    TOOLBOX_DEV: JSON.stringify({ hub: hubPort, projects: projectPorts }),
    TOOLBOX_FEEDBACK_DIR: join(root, ".feedback"),
};
const children = [];

const start = (name, cwd, port, script = "dev") => {
    const child = spawn("npm", ["run", script, "--", "--port", String(port), ...extra], {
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
console.log(`入口網站：http://localhost:${hubPort}/`);
for (const p of projects) console.log(`  ${p.slug}：http://localhost:${projectPorts[p.slug]}/${p.slug}/`);

const stop = () => {
    for (const c of children) c.kill("SIGTERM");
    process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
