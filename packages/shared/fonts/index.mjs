// 全站的字型檔和 @font-face，由入口網站的 src/pages/fonts/[...file].ts 輸出到 /fonts/。
// 每個字體一個 CSS 檔案，瀏覽器只下載頁面載入的那一個，和裡面用到的字型檔：
// - mplus.css：M PLUS 2
// - line.css：數字和英文用 M PLUS 2，中文用 Toolbox Sans TC（LINE Seed TW 的切片），其他用 LINE Seed JP
// 只在 Node 執行（建置和開發伺服器），不要從瀏覽器的程式引入。
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// 這個檔案建置時會被打包到別的資料夾，所以不能用 import.meta.url，改從執行的資料夾往上找
function findRoot(dir = process.cwd()) {
    if (existsSync(join(dir, "packages/shared/fonts/toolbox-sans-tc/ranges.json"))) return dir;
    if (dirname(dir) === dir) throw new Error("找不到 packages/shared/fonts/");
    return findRoot(dirname(dir));
}

const SYSTEM = 'system-ui, -apple-system, "PingFang TC", "Noto Sans TC", sans-serif';
const SYSTEM_JA = 'system-ui, -apple-system, "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans CJK JP", sans-serif';
// LINE Seed TW 的括號放在字框的正中間，所以不使用，改用 LINE Seed JP 的括號
const BRACKETS = "「」『』（）〈〉《》【】〔〕［］｛｝";

export function parseRange(text) {
    return text.split(",").flatMap((part) => {
        const [first, last = first] = part.trim().slice(2).split("-").map((n) => parseInt(n, 16));
        return Array.from({ length: last - first + 1 }, (_, i) => first + i);
    });
}

function toRange(chars) {
    const parts = [];
    for (let i = 0; i < chars.length; i++) {
        const start = i;
        while (chars[i + 1] === chars[i] + 1) i++;
        parts.push(`U+${chars[start].toString(16)}${i > start ? `-${chars[i].toString(16)}` : ""}`);
    }
    return parts.join(",");
}

function build() {
    const root = findRoot();
    const modules = join(root, "node_modules");
    const files = new Map();

    // 檔名包含內容的 hash，所以可以長期快取（public/_headers）
    const add = (path) => {
        const data = readFileSync(path);
        const hash = createHash("sha256").update(data).digest("hex").slice(0, 8);
        const name = `files/${basename(path, ".woff2")}.${hash}.woff2`;
        files.set(name, { data, type: "font/woff2" });
        return name;
    };
    const face = (family, weight, range, name) =>
        `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(${name}) format("woff2");unicode-range:${range}}`;
    // Fontsource 套件的 CSS：每個 @font-face 有一個 woff2 和它的字元範圍
    const readPackage = (name, css) => {
        const dir = join(modules, name);
        return [...readFileSync(join(dir, css), "utf8").matchAll(/@font-face\s*{(.*?)}/gs)].map(([, body]) => ({
            weight: /font-weight:\s*([^;]+)/.exec(body)[1],
            range: /unicode-range:\s*([^;]+)/.exec(body)[1].replaceAll(" ", ""),
            path: join(dir, "files", /files\/([^)]+\.woff2)/.exec(body)[1]),
        }));
    };
    const css = (fonts, fontsJa, faces) =>
        `:root{--font:${fonts}, ${SYSTEM};--font-ja:${fontsJa}, ${SYSTEM_JA}}\n${faces.join("\n")}\n`;
    const text = (data) => ({ data, type: "text/plain; charset=utf-8" });

    const mplus = readPackage("@fontsource-variable/m-plus-2", "index.css").map((f) => ({ ...f, name: add(f.path) }));
    const latin = mplus.find((f) => f.path.includes("-latin-wght-"));
    const jp = ["400.css", "700.css"].map((file) => readPackage("@fontsource/line-seed-jp", file));

    const tcDir = join(root, "packages/shared/fonts/toolbox-sans-tc");
    const brackets = new Set([...BRACKETS].map((c) => c.codePointAt(0)));
    const tc = Object.entries(JSON.parse(readFileSync(join(tcDir, "ranges.json"), "utf8"))).flatMap(([slice, range]) => {
        const chars = parseRange(range).filter((c) => !brackets.has(c));
        return ["400", "700"].map((weight) =>
            face("Toolbox Sans TC", weight, toRange(chars), add(join(tcDir, `${slice}-${weight}.woff2`))));
    });

    files.set("mplus.css", {
        type: "text/css; charset=utf-8",
        data: css('"M PLUS 2 Variable"', '"M PLUS 2 Variable"', mplus.map((f) => face("M PLUS 2 Variable", f.weight, f.range, f.name))),
    });
    files.set("line.css", {
        type: "text/css; charset=utf-8",
        data: css('"Toolbox Latin", "Toolbox Sans TC", "LINE Seed JP"', '"Toolbox Latin", "LINE Seed JP", "Toolbox Sans TC"', [
            face("Toolbox Latin", latin.weight, "U+20-7e,U+a5", latin.name),
            ...tc,
            // 同一段字元的兩個字重放在一起，壓縮後比較小
            ...jp[0].flatMap((f, i) => [f, jp[1][i]]).map((f) => face("LINE Seed JP", f.weight, f.range, add(f.path))),
        ]),
    });

    const license = (name) => readFileSync(join(modules, name, "LICENSE"), "utf8");
    files.set("OFL-M-PLUS-2.txt", text(license("@fontsource-variable/m-plus-2")));
    // 套件的授權文字把著作權人寫成 Google Inc.，改成字型檔和 Google Fonts 寫的著作權人
    files.set("OFL-LINE-Seed-JP.txt", text(license("@fontsource/line-seed-jp").replace(/^Google Inc\./, "© LY Corporation")));
    files.set("OFL-LINE-Seed-TW.txt", text(readFileSync(join(tcDir, "OFL.txt"), "utf8")));
    return { files, latin: `/fonts/${latin.name}` };
}

let cache;
const load = () => (cache ??= build());

/** 相對於 /fonts/ 的路徑 → { data, type } */
export const fontFiles = () => load().files;
/** 兩個字體都使用的英數字檔案，用在 <link rel="preload"> */
export const latinFont = () => load().latin;
