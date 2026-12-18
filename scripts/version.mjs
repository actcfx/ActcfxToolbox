// npm run version:show [-- --json] —— 顯示目前分支推算的版本號與組成明細（不依賴 node_modules）。
import { resolveRepoVersion } from "../packages/shared/version.mjs";
import { root } from "./projects.mjs";

const info = resolveRepoVersion(root);
const asJson = process.argv.includes("--json");

if (asJson) {
    console.log(JSON.stringify(info, null, 4));
} else {
    console.log(`版本：${info.tag}`);
    console.log(`分支：${info.branch || "未知"}`);
    if (info.baseRef) console.log(`基準分支：${info.baseRef}`);
    console.log(`組成：major=${info.major}, minor=${info.minor}, patch=${info.patch}, channel=${info.channel}`);
}
