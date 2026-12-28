// npm run release -- <alpha|beta|main> [--auto-tag] [--push] [--dry-run] [--allow-branch] [--allow-dirty]
// 手動模式：更新 version.json、建立版本 commit 與帶註解 Git tag。
// --auto-tag 模式（供 GitHub Actions 使用）：僅依目前 HEAD 與既有的 Git tag 建立版本 tag（不寫入分支檔案，不影響保護規則）。
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { nextReleaseVersion, parseBumpCommitTag, parseVersionTag, resolveRepoVersion } from "../packages/shared/version.mjs";
import { root } from "./projects.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));
const target = positional[0];

const dryRun = flags.has("--dry-run");
const allowBranch = flags.has("--allow-branch");
const allowDirty = flags.has("--allow-dirty");
const autoTag = flags.has("--auto-tag");
const pushTag = flags.has("--push");

if (!["alpha", "beta", "main"].includes(target)) {
    console.error("用法：npm run release -- <alpha|beta|main> [--auto-tag] [--push] [--dry-run] [--allow-branch] [--allow-dirty]");
    process.exit(1);
}

const gitOut = (gitArgs) =>
    execFileSync("git", gitArgs, {
        cwd: root,
        encoding: "utf8",
    }).trim();

const gitOk = (gitArgs) => {
    try {
        execFileSync("git", gitArgs, { cwd: root, stdio: "ignore" });
        return true;
    } catch {
        return false;
    }
};

const gitRun = (gitArgs) =>
    execFileSync("git", gitArgs, {
        cwd: root,
        stdio: "inherit",
    });

const current = resolveRepoVersion(root, {
    ...process.env,
    WORKERS_CI: "",
    WORKERS_CI_BRANCH: "",
    CF_PAGES: "",
    VERSION_CHANNEL: "",
});

if (!allowBranch && !dryRun) {
    const curBranch = gitOut(["rev-parse", "--abbrev-ref", "HEAD"]);
    if (curBranch !== target) {
        console.error(`目前在 ${curBranch} 分支，發布 ${target} 請先切換到 ${target} 分支（或加上 --allow-branch）`);
        process.exit(1);
    }
}

if (!allowDirty && !dryRun) {
    const dirty = gitOut(["status", "--porcelain"]);
    if (dirty) {
        console.error("工作目錄還有未提交的變更，請先整理完成（或加上 --allow-dirty）");
        process.exit(1);
    }
}

const isTargetTag = (tag) => parseVersionTag(tag)?.channel === (target === "main" ? "release" : target);

if (autoTag) {
    const existingExactTag = current.exactTags.find(isTargetTag);
    if (existingExactTag) {
        console.log(`目前 HEAD 已有版本 tag（${existingExactTag}），略過建立`);
        process.exit(0);
    }

    const bumpTag = parseBumpCommitTag(current.headSubject);
    const useBumpTag = isTargetTag(bumpTag) && !gitOk(["rev-parse", "--verify", "--quiet", `refs/tags/${bumpTag}`]);
    const nextTag = useBumpTag ? bumpTag : nextReleaseVersion(current, target).tag;

    if (gitOk(["rev-parse", "--verify", "--quiet", `refs/tags/${nextTag}`])) {
        console.error(`Git tag ${nextTag} 已經存在`);
        process.exit(1);
    }

    if (dryRun) {
        console.log(`目前版本：${current.tag}（分支：${current.branch || "未知"}）`);
        console.log(`預定版本：${nextTag}（目標：${target}，自動建立 tag 模式，不修改 version.json）`);
        console.log("預計執行的指令：");
        console.log(`  git tag -a ${nextTag} -m "Release ${nextTag}"`);
        if (pushTag) console.log(`  git push origin ${nextTag}`);
        process.exit(0);
    }

    gitRun(["tag", "-a", nextTag, "-m", `Release ${nextTag}`]);
    if (pushTag) {
        gitRun(["push", "origin", nextTag]);
        console.log(`已建立並推送版本 tag：${nextTag}`);
    } else {
        console.log(`已建立版本 tag：${nextTag}`);
        console.log("請執行以下指令推送到遠端：");
        console.log(`  git push origin ${nextTag}`);
    }
    process.exit(0);
}

const next = nextReleaseVersion(current, target);

if (gitOk(["rev-parse", "--verify", "--quiet", `refs/tags/${next.tag}`])) {
    console.error(`Git tag ${next.tag} 已經存在`);
    process.exit(1);
}

const nextJson = JSON.stringify({ major: next.major, minor: next.minor }, null, 4) + "\n";
const commitMsg = `Chore: Bump version to ${next.tag}`;

if (dryRun) {
    console.log(`目前版本：${current.tag}（分支：${current.branch || "未知"}）`);
    console.log(`預定版本：${next.tag}（目標：${target}）`);
    console.log("預定寫入 version.json：");
    console.log(nextJson.trimEnd());
    console.log("預計執行的指令：");
    console.log("  git add version.json");
    console.log(`  git commit -m "${commitMsg}"`);
    console.log(`  git tag -a ${next.tag} -m "Release ${next.tag}"`);
    console.log(`  git push && git push origin ${next.tag}`);
    process.exit(0);
}

writeFileSync(join(root, "version.json"), nextJson, "utf8");
gitRun(["add", "version.json"]);
gitRun(["commit", "-m", commitMsg]);
gitRun(["tag", "-a", next.tag, "-m", `Release ${next.tag}`]);

console.log(`已完成發布準備：${next.tag}`);
console.log("請執行以下指令推送到遠端：");
console.log(`  git push && git push origin ${next.tag}`);
