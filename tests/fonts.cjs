// 檢查全站的字型檔（packages/shared/fonts/）。從根目錄執行：
//   node tests/fonts.cjs                          檢查字元範圍、介面的字和授權文字，不需要建置
//   node tests/fonts.cjs dist                     另外檢查 npm run build 的 dist/fonts/
//   node tests/fonts.cjs http://localhost:3006    另外檢查開發伺服器或 wrangler dev 回傳的 /fonts/
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
const target = process.argv[2];

// 從 woff2 讀出字型裡有哪些字（cmap 表，格式 4 和 12）
function readCmap(data) {
    let at = 48;
    const base128 = () => {
        let value = 0;
        for (let byte = 128; byte & 128;) value = value * 128 + ((byte = data[at++]) & 127);
        return value;
    };
    const tables = [];
    for (let i = 0; i < data.readUInt16BE(12); i++) {
        const flags = data[at++];
        const index = flags & 63;
        const tag = index === 63 ? data.toString("latin1", at, (at += 4)) : index;
        const length = base128();
        // glyf（10）和 loca（11）的 0 是轉換過的格式，其他表是相反的
        const transformed = tag === 10 || tag === 11 ? flags >> 6 === 0 : flags >> 6 !== 0;
        tables.push({ tag, length: transformed ? base128() : length });
    }
    const body = zlib.brotliDecompressSync(data.subarray(at, at + data.readUInt32BE(20)));
    let start = 0;
    for (const table of tables) {
        if (table.tag === 0) break;
        start += table.length;
    }
    const cmap = body.subarray(start);
    const chars = new Set();
    for (let i = 0; i < cmap.readUInt16BE(2); i++) {
        const t = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
        if (t.readUInt16BE(0) === 12) {
            for (let g = 0; g < t.readUInt32BE(12); g++) {
                for (let c = t.readUInt32BE(16 + g * 12); c <= t.readUInt32BE(20 + g * 12); c++) chars.add(c);
            }
        } else if (t.readUInt16BE(0) === 4) {
            const size = t.readUInt16BE(6);
            for (let s = 0; s < size; s += 2) {
                const last = t.readUInt16BE(14 + s);
                const first = t.readUInt16BE(16 + size + s);
                const delta = t.readUInt16BE(16 + size * 2 + s);
                const offsetAt = 16 + size * 3 + s;
                const offset = t.readUInt16BE(offsetAt);
                for (let c = first; c <= last && c < 0xffff; c++) {
                    const glyph = offset ? t.readUInt16BE(offsetAt + offset + (c - first) * 2) : (c + delta) & 0xffff;
                    if (glyph) chars.add(c);
                }
            }
        }
    }
    return chars;
}

// 畫面會用到的字：程式和資料裡的全部文字，不包含註解
function collectChars() {
    const chars = new Set();
    const add = (file) => {
        let text = fs.readFileSync(file, "utf8");
        if (!file.endsWith(".json")) {
            text = text.replace(/<!--.*?-->|\/\*.*?\*\//gs, "").replace(/(?<![:"'`\\/])\/\/[^\n]*/g, "");
        }
        for (const c of text) if (c.codePointAt(0) > 0x7e) chars.add(c);
    };
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!["node_modules", "dist", "tests", "dev", "fonts", ".astro"].includes(entry.name)) walk(file);
            } else if (/\.(svelte|astro|ts|js|mjs|json|css)$/.test(entry.name)) add(file);
        }
    };
    ["src", "packages/shared", "projects/trip/worker"].forEach((dir) => walk(path.join(root, dir)));
    for (const slug of fs.readdirSync(path.join(root, "projects"))) {
        if (!fs.existsSync(path.join(root, "projects", slug, "project.json"))) continue;
        add(path.join(root, "projects", slug, "project.json"));
        walk(path.join(root, "projects", slug, "src"));
    }
    return chars;
}

async function run() {
    const { fontFiles, latinFont, parseRange } = await import("../packages/shared/fonts/index.mjs");
    const files = fontFiles();
    const faces = (css) => [...files.get(css).data.matchAll(/@font-face{font-family:"([^"]+)";font-weight:([^;]+);.*?url\(([^)]+)\).*?unicode-range:([^}]*)}/g)]
        .map(([, family, weight, file, range]) => ({ family, weight, file, chars: parseRange(range) }));

    const cmaps = new Map();
    for (const css of ["mplus.css", "line.css"]) {
        const seen = new Set();
        for (const face of faces(css)) {
            assert.ok(files.has(face.file), `${css}：找不到 ${face.file}`);
            assert.ok(face.chars.length && !face.chars.some(Number.isNaN), `${css}：${face.file} 的字元範圍不正確`);
            // 套件的範圍有少數重複的字（例如越南文和拉丁擴充），只檢查自己切的字體
            for (const c of face.family === "Toolbox Sans TC" ? face.chars : []) {
                const key = `${face.family} ${face.weight} ${c}`;
                assert.ok(!seen.has(key), `${css}：${face.family} ${face.weight} 的 U+${c.toString(16)} 出現兩次`);
                seen.add(key);
            }
            if (!cmaps.has(face.file)) cmaps.set(face.file, readCmap(files.get(face.file).data));
        }
    }
    for (const { family, file, chars } of faces("line.css")) {
        if (family !== "Toolbox Sans TC") continue;
        const missing = chars.filter((c) => !cmaps.get(file).has(c));
        assert.equal(missing.length, 0, `${file} 少了 ${missing.length} 個字`);
    }
    assert.ok(files.has(latinFont().replace("/fonts/", "")));
    console.log(`PASS 切片的字元範圍沒有重複，每個檔案都存在（${files.size} 個檔案）`);

    const ui = collectChars();
    const missingIn = (css, weight) => {
        const has = new Set();
        for (const face of faces(css)) {
            if (face.weight !== weight && !face.weight.includes(" ")) continue;
            for (const c of face.chars) if (cmaps.get(face.file).has(c)) has.add(c);
        }
        return [...ui].filter((c) => !has.has(c.codePointAt(0)));
    };
    const letters = (list) => list.filter((c) => /\p{L}/u.test(c));
    for (const weight of ["400", "700"]) {
        const missing = missingIn("line.css", weight);
        assert.deepEqual(letters(missing), [], "line.css 缺字");
        console.log(`PASS line.css ${weight} 有介面的全部文字（${letters([...ui]).length} 個），使用系統字體的符號：${missing.filter((c) => /[^\s\p{C}\p{M}]/u.test(c)).join(" ") || "沒有"}`);
    }
    console.log(`     mplus.css 缺 ${letters(missingIn("mplus.css", "400")).length} 個字，和現在相同`);

    const licenses = { "OFL-M-PLUS-2.txt": /^Copyright 2021 The M\+ FONTS Project Authors/, "OFL-LINE-Seed-JP.txt": /^© LY Corporation/, "OFL-LINE-Seed-TW.txt": /^Copyright \(c\) 2025, LY Corporation, with Reserved Font Name "LINE Seed TW"/ };
    for (const [name, copyright] of Object.entries(licenses)) {
        assert.match(files.get(name).data, copyright);
        assert.match(files.get(name).data, /SIL OPEN FONT LICENSE Version 1\.1/);
        assert.match(files.get(name).data, /OTHER DEALINGS IN THE FONT SOFTWARE/);
    }
    console.log("PASS 三個字體的著作權和 OFL 全文");
    if (!target) return;

    const expected = (file) => Buffer.from(files.get(file).data);
    if (/^https?:/.test(target)) {
        for (const [file, { type }] of files) {
            const response = await fetch(new URL(`/fonts/${file}`, target));
            assert.equal(response.status, 200, file);
            assert.equal(response.headers.get("content-type").toLowerCase(), type.toLowerCase(), file);
            assert.ok(Buffer.from(await response.arrayBuffer()).equals(expected(file)), `${file} 的內容不相同`);
        }
        const cache = async (file) => (await fetch(new URL(`/fonts/${file}`, target))).headers.get("cache-control");
        assert.equal((await fetch(new URL("/fonts/files/none.woff2", target))).status, 404);
        console.log(`PASS ${target}/fonts/ 回傳全部檔案`);
        console.log(`     Cache-Control：字型檔「${await cache(latinFont().replace("/fonts/", ""))}」，CSS「${await cache("line.css")}」`);
        return;
    }
    const dist = path.join(root, target);
    const list = fs.readdirSync(path.join(dist, "fonts"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
        .map((e) => path.relative(path.join(dist, "fonts"), path.join(e.parentPath, e.name)).replaceAll("\\", "/"));
    assert.deepEqual(list.sort(), [...files.keys()].sort());
    for (const file of files.keys()) assert.ok(fs.readFileSync(path.join(dist, "fonts", file)).equals(expected(file)), `${file} 的內容不相同`);
    assert.match(fs.readFileSync(path.join(dist, "_headers"), "utf8"), /^\/fonts\/files\/\*\n {2}Cache-Control: public, max-age=31536000, immutable$/m);
    const size = [...files.values()].reduce((sum, f) => sum + Buffer.byteLength(f.data), 0);
    console.log(`PASS ${target}/fonts/ 有 ${list.length} 個檔案，${(size / 1e6).toFixed(2)} MB；_headers 正確`);
}

run().catch((error) => {
    console.error(error);
    process.exit(1);
});
