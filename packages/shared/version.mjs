// 版本號計算模組：依循 v<major>.<minor>.<patch>[-dev|-alpha|-beta] 規則整合 version.json 與 Git 分支、tag 狀態。
// major 只看 version.json；是不是正式版只看後綴（沒有後綴是正式版）。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VALID_CHANNELS = new Set(["release", "alpha", "beta", "dev"]);
const VERSION_TAG_RE = /^v(\d+)\.(\d+)\.0(?:-(alpha|beta))?$/;
const BUMP_COMMIT_RE = /^Chore: Bump version to (v\d+\.\d+\.0(?:-(?:alpha|beta))?)$/;

/**
 * 解析版本 tag，沒有後綴是正式版（release）。不是版本 tag 時回傳 null。
 */
export function parseVersionTag(tag = "") {
    const match = VERSION_TAG_RE.exec(tag);
    return match ? { major: Number(match[1]), minor: Number(match[2]), channel: match[3] ?? "release" } : null;
}

const parseTags = (tags) => tags.map((t) => parseVersionTag(t)).filter(Boolean);

/** 同一個 commit 有多個版本 tag 時，依正式版、beta、alpha 的順序，取版本最高的一個 */
function matchHighestExactTag(exactTags, channels = ["release", "beta", "alpha"]) {
    const found = parseTags(exactTags);
    for (const channel of channels) {
        const [best] = found.filter((t) => t.channel === channel).sort((a, b) => b.major - a.major || b.minor - a.minor);
        if (best) return best;
    }
    return null;
}

/** 這個大版本用過的最高中版本，正式版和預發布共用同一個計數。沒有時回傳 0 */
const highestMinor = (tags, major) => Math.max(0, ...parseTags(tags).filter((t) => t.major === major).map((t) => t.minor));

function describeVersion({ major, minor, patch = 0, channel }) {
    const base = `${major}.${minor}.${patch}`;
    const version = channel === "release" ? base : `${base}-${channel}`;
    return { major, minor, patch, channel, version, tag: `v${version}` };
}

/**
 * 從版本遞增提交的標題中解析目標 Git tag，非版本提交則回傳空字串。
 */
export function parseBumpCommitTag(subject = "") {
    const match = BUMP_COMMIT_RE.exec(String(subject || "").trim());
    return match ? match[1] : "";
}

/**
 * 依據分支名稱、可達 tag、全站 tag、領先 commit 數與基準版本設定計算版本資訊。
 */
export function computeVersion({
    branch = "",
    tags = [],
    allTags = [],
    aheadCount = 0,
    fallback = {},
    channelOverride = "",
    exactTags = [],
    pendingCi = false,
    isBumpCommit = false,
} = {}) {
    const isEnvBranch = branch === "main" || branch === "alpha" || branch === "beta";
    const overridden = VALID_CHANNELS.has(channelOverride);
    const channel = overridden ? channelOverride : branch === "main" ? "release" : branch === "alpha" || branch === "beta" ? branch : "dev";

    // 已經有 tag 的 commit 直接用 tag 的版本。main、alpha、beta 只看自己的 tag，其他分支看全部的 tag
    const exact = isEnvBranch || overridden ? matchHighestExactTag(exactTags, [channel]) : matchHighestExactTag(exactTags);
    if (exact) return { ...describeVersion(exact), branch };

    const major = Number.isInteger(fallback?.major) && fallback.major >= 0 ? fallback.major : 0;
    const fileMinor = Number.isInteger(fallback?.minor) && fallback.minor >= 0 ? fallback.minor : 0;
    // alpha 和 beta 看全部的 tag；main 和開發分支只看已經合併進來的 tag
    const pool = (channel === "alpha" || channel === "beta") && allTags.length ? allTags : tags;
    const minor = Math.max(fileMinor, highestMinor(pool, major));

    if (pendingCi && !isBumpCommit && channel !== "dev") {
        const target = channel === "release" ? "main" : channel;
        return { ...nextReleaseVersion({ major, minor, allTags: allTags.length ? allTags : tags }, target), branch };
    }

    const patch = channel === "release" || branch === "alpha" || branch === "beta" ? 0 : Math.max(0, Math.floor(Number(aheadCount) || 0));
    return { ...describeVersion({ major, minor, patch, channel }), branch };
}

/**
 * 計算下一次發布到 alpha、beta 或 main 的版本號與 Git tag。major 不變，要改時修改 version.json。
 * alpha 和 beta 的 minor 加 1；main 沿用目前的 minor 並去掉後綴，這個正式版已經存在時才加 1。
 */
export function nextReleaseVersion({ major, minor, allTags = [] }, target) {
    if (!["alpha", "beta", "main"].includes(target)) {
        throw new Error(`不支援的發布目標：${target}（請使用 alpha、beta 或 main）`);
    }
    const next = Math.max(minor, highestMinor(allTags, major)) + 1;
    if (target !== "main") return describeVersion({ major, minor: next, channel: target });
    return describeVersion({ major, minor: allTags.includes(`v${major}.${minor}.0`) ? next : minor, channel: "release" });
}

function readFallback(rootDir) {
    const versionPath = join(rootDir, "version.json");
    if (!existsSync(versionPath)) return { major: 0, minor: 0 };
    try {
        return JSON.parse(readFileSync(versionPath, "utf8"));
    } catch {
        return { major: 0, minor: 0 };
    }
}

/**
 * 讀取目前倉庫的 version.json 與 Git 狀態，回傳完整的版本資訊。
 */
export function resolveRepoVersion(rootDir = DEFAULT_ROOT, env = process.env) {
    const fallback = readFallback(rootDir);
    const git = (args) => {
        try {
            return execFileSync("git", args, {
                cwd: rootDir,
                encoding: "utf8",
                stdio: ["ignore", "pipe", "ignore"],
            }).trim();
        } catch {
            return "";
        }
    };

    const branch = (
        env.WORKERS_CI_BRANCH ||
        env.CF_PAGES_BRANCH ||
        env.GITHUB_REF_NAME ||
        git(["rev-parse", "--abbrev-ref", "HEAD"]) ||
        ""
    ).trim();

    const isCiDeploy = Boolean(env.WORKERS_CI || env.WORKERS_CI_BRANCH || env.CF_PAGES);
    const shallow = () => git(["rev-parse", "--is-shallow-repository"]) === "true";

    if (isCiDeploy && shallow()) {
        try {
            // main 要知道哪些 tag 已經合併進來，所以需要完整的歷史
            execFileSync("git", ["fetch", "--tags", "--quiet", ...(branch === "main" ? ["--unshallow"] : [])], {
                cwd: rootDir,
                timeout: 10000,
                stdio: "ignore",
            });
        } catch {
            // 離線或無遠端權限時改依既有本機 tag 與 version.json 推算
        }
    }

    const allTagsRaw = git(["tag", "--list", "v*"]);
    const allTags = allTagsRaw ? allTagsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
    const mergedTagsRaw = git(["tag", "--merged", "HEAD", "--list", "v*"]);
    const mergedTags = mergedTagsRaw ? mergedTagsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
    const exactRaw = git(["tag", "--points-at", "HEAD", "--list", "v*"]);
    const exactTags = exactRaw ? exactRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
    const headSubject = git(["log", "-1", "--pretty=%s"]);
    const isBumpCommit = Boolean(parseBumpCommitTag(headSubject));

    let baseRef = "";
    let aheadCount = 0;

    if (branch && !["main", "alpha", "beta"].includes(branch)) {
        const firstExisting = (refs) => refs.find((r) => Boolean(git(["rev-parse", "--verify", "--quiet", r]))) || "";
        const candidates = [
            firstExisting(["beta", "origin/beta"]),
            firstExisting(["alpha", "origin/alpha"]),
            firstExisting(["main", "origin/main"]),
        ].filter(Boolean);

        let bestCount = Infinity;
        for (const ref of candidates) {
            const mb = git(["merge-base", "HEAD", ref]);
            if (!mb) continue;
            const countRaw = git(["rev-list", "--count", `${ref}..HEAD`]);
            if (countRaw === "") continue;
            const count = Number(countRaw);
            if (Number.isFinite(count) && count >= 0 && count < bestCount) {
                bestCount = count;
                baseRef = ref;
                aheadCount = count;
            }
        }
    }

    const info = computeVersion({
        branch,
        tags: shallow() ? allTags : mergedTags,
        allTags,
        aheadCount,
        fallback,
        channelOverride: env.VERSION_CHANNEL || "",
        exactTags,
        pendingCi: isCiDeploy && ["main", "alpha", "beta"].includes(branch),
        isBumpCommit,
    });

    return {
        ...info,
        baseRef,
        exactTags,
        allTags,
        headSubject,
    };
}
