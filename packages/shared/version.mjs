// 版本號計算模組：依循 v<major>.<minor>.<patch>[-alpha|-beta] 規則整合 version.json 與 Git 分支、tag 狀態。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VALID_CHANNELS = new Set(["release", "alpha", "beta"]);
const BUMP_COMMIT_RE = /^Chore: Bump version to (v\d+\.\d+\.0(?:-(?:alpha|beta))?)$/;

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
    targetChannel = "alpha",
    channelOverride = "",
    exactTags = [],
    pendingCi = false,
    isBumpCommit = false,
} = {}) {
    let gitMajor = 0;
    for (const t of tags) {
        const match = /^v(\d+)\.0\.0$/.exec(t);
        if (match) {
            const n = Number(match[1]);
            if (Number.isInteger(n) && n > gitMajor) gitMajor = n;
        }
    }

    const fileMajor = Number.isInteger(fallback?.major) && fallback.major >= 0 ? fallback.major : 0;
    const fileMinor = Number.isInteger(fallback?.minor) && fallback.minor >= 0 ? fallback.minor : 0;
    let major = Math.max(fileMajor, gitMajor);

    let channel;
    if (VALID_CHANNELS.has(channelOverride)) {
        channel = channelOverride;
    } else if (branch === "main") {
        channel = "release";
    } else if (branch === "beta" || branch.startsWith("beta/")) {
        channel = "beta";
    } else if (branch === "alpha" || branch.startsWith("alpha/")) {
        channel = "alpha";
    } else if (branch === "HEAD" && exactTags.some((t) => /^v\d+\.0\.0$/.test(t))) {
        channel = "release";
    } else if (branch === "HEAD" && exactTags.some((t) => /-beta$/.test(t))) {
        channel = "beta";
    } else if (branch === "HEAD" && exactTags.some((t) => /-alpha$/.test(t))) {
        channel = "alpha";
    } else {
        channel = targetChannel === "beta" ? "beta" : "alpha";
    }

    let minor = 0;
    if (channel !== "release") {
        const minorTagPool = allTags.length ? allTags : tags;
        const preRe = new RegExp(`^v${major}\\.(\\d+)\\.0-(alpha|beta)$`);
        let gitMinor = 0;
        for (const t of minorTagPool) {
            const match = preRe.exec(t);
            if (match) {
                const n = Number(match[1]);
                if (Number.isInteger(n) && n > gitMinor) gitMinor = n;
            }
        }
        if (gitMajor > fileMajor) {
            minor = gitMinor;
        } else if (gitMajor === fileMajor) {
            minor = Math.max(fileMinor, gitMinor);
        } else {
            minor = fileMinor;
        }
    }

    const hasChannelExactTag = exactTags.some((t) =>
        channel === "release"
            ? /^v\d+\.0\.0$/.test(t)
            : channel === "beta"
              ? /^v\d+\.\d+\.0-beta$/.test(t)
              : /^v\d+\.\d+\.0-alpha$/.test(t),
    );

    const isExactReleaseOrChannelTag =
        branch === "HEAD" && exactTags.some((t) => /^v\d+\.\d+\.0(?:-(?:alpha|beta))?$/.test(t));
    let patch =
        channel === "release" || branch === "alpha" || branch === "beta" || isExactReleaseOrChannelTag
            ? 0
            : Math.max(0, Math.floor(Number(aheadCount) || 0));

    if (pendingCi && !hasChannelExactTag && !isBumpCommit) {
        if (channel === "release") {
            major += 1;
            minor = 0;
            patch = 0;
        } else if (channel === "alpha" || channel === "beta") {
            minor += 1;
            patch = 0;
        }
    }

    const base = `${major}.${minor}.${patch}`;
    const version = channel === "release" ? base : `${base}-${channel}`;
    const tag = `v${version}`;

    return {
        major,
        minor,
        patch,
        channel,
        version,
        tag,
        branch,
    };
}

/**
 * 計算下一次發布到 alpha、beta 或 main 的版本號與 Git tag。
 */
export function nextReleaseVersion(current, target) {
    if (target === "main") {
        const major = current.major + 1;
        const version = `${major}.0.0`;
        return {
            major,
            minor: 0,
            patch: 0,
            channel: "release",
            version,
            tag: `v${version}`,
        };
    }
    if (target === "alpha" || target === "beta") {
        const major = current.major;
        const minor = current.minor + 1;
        const version = `${major}.${minor}.0-${target}`;
        return {
            major,
            minor,
            patch: 0,
            channel: target,
            version,
            tag: `v${version}`,
        };
    }
    throw new Error(`不支援的發布目標：${target}（請使用 alpha、beta 或 main）`);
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
    const isShallow = git(["rev-parse", "--is-shallow-repository"]) === "true";

    if (isCiDeploy && isShallow) {
        try {
            execFileSync("git", ["fetch", "--tags", "--quiet"], {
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

    let targetChannel = "alpha";
    let baseRef = "";
    let aheadCount = 0;

    if (branch && !["main", "alpha", "beta", "HEAD"].includes(branch)) {
        const firstExisting = (refs) => refs.find((r) => Boolean(git(["rev-parse", "--verify", "--quiet", r]))) || "";
        const betaRef = firstExisting(["beta", "origin/beta"]);
        const alphaRef = firstExisting(["alpha", "origin/alpha"]);
        const mainRef = firstExisting(["main", "origin/main"]);

        if (betaRef && alphaRef) {
            const mbBeta = git(["merge-base", "HEAD", betaRef]);
            const mbAlpha = git(["merge-base", "HEAD", alphaRef]);
            const betaLeads = mbBeta && mbAlpha && Number(git(["rev-list", "--count", `${mbAlpha}..${mbBeta}`])) > 0;
            if (betaLeads) {
                baseRef = betaRef;
                targetChannel = "beta";
            } else {
                baseRef = alphaRef;
                targetChannel = "alpha";
            }
        } else if (betaRef) {
            baseRef = betaRef;
            targetChannel = "beta";
        } else if (alphaRef) {
            baseRef = alphaRef;
            targetChannel = "alpha";
        } else if (mainRef) {
            baseRef = mainRef;
            targetChannel = "alpha";
        }

        if (baseRef) {
            aheadCount = Number(git(["rev-list", "--count", `${baseRef}..HEAD`])) || 0;
        }
    }

    const info = computeVersion({
        branch,
        tags: isShallow ? allTags : mergedTags,
        allTags,
        aheadCount,
        fallback,
        targetChannel,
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
