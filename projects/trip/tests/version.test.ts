import { describe, expect, it, vi } from "vitest";
import { computeVersion, nextReleaseVersion, parseBumpCommitTag } from "@toolbox/shared/version";
import { channelBadge } from "@toolbox/shared/appVersion";
import { createDevVersionPlugin, transformAppVersionCode } from "@toolbox/shared/version-plugin";

describe("versioning", () => {
    it("computes initial main, alpha, and feature branch versions", () => {
        expect(
            computeVersion({
                branch: "main",
                tags: [],
                aheadCount: 0,
                fallback: { major: 0, minor: 0 },
            }),
        ).toMatchObject({
            major: 0,
            minor: 0,
            patch: 0,
            channel: "release",
            version: "0.0.0",
            tag: "v0.0.0",
        });

        expect(
            computeVersion({
                branch: "alpha",
                tags: [],
                aheadCount: 2,
                fallback: { major: 0, minor: 0 },
            }),
        ).toMatchObject({
            major: 0,
            minor: 0,
            patch: 0,
            channel: "alpha",
            version: "0.0.0-alpha",
            tag: "v0.0.0-alpha",
        });

        expect(
            computeVersion({
                branch: "feat/trip-planner",
                tags: [],
                aheadCount: 1,
                fallback: { major: 0, minor: 0 },
            }),
        ).toMatchObject({
            major: 0,
            minor: 0,
            patch: 1,
            channel: "dev",
            version: "0.0.1-dev",
            tag: "v0.0.1-dev",
        });
    });

    it("counts alpha and beta prerelease tags monotonically across shared minor numbers", () => {
        expect(
            computeVersion({
                branch: "alpha",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                aheadCount: 0,
                fallback: { major: 0, minor: 2 },
            }).tag,
        ).toBe("v0.2.0-alpha");

        expect(
            computeVersion({
                branch: "feat/trip-planner",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                aheadCount: 3,
                fallback: { major: 0, minor: 2 },
                exactTags: [],
            }).tag,
        ).toBe("v0.2.3-dev");

        expect(
            computeVersion({
                branch: "beta",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha", "v0.3.0-beta"],
                aheadCount: 0,
                fallback: { major: 0, minor: 3 },
            }).tag,
        ).toBe("v0.3.0-beta");

        expect(
            computeVersion({
                branch: "feat/polish",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha", "v0.3.0-beta"],
                aheadCount: 2,
                fallback: { major: 0, minor: 3 },
                exactTags: [],
            }).tag,
        ).toBe("v0.3.2-dev");
    });

    it("keeps the major from version.json and shares one minor count between main and prereleases", () => {
        expect(
            computeVersion({
                branch: "main",
                tags: ["v0.1.0-alpha", "v0.7.0-alpha", "v0.7.0"],
                aheadCount: 3,
                fallback: { major: 0, minor: 0 },
            }),
        ).toMatchObject({
            major: 0,
            minor: 7,
            patch: 0,
            channel: "release",
            version: "0.7.0",
            tag: "v0.7.0",
        });

        // 修改 version.json 的 major 後，minor 重新計算
        expect(
            computeVersion({
                branch: "feat/next",
                tags: ["v0.7.0-alpha", "v0.7.0"],
                aheadCount: 2,
                fallback: { major: 1, minor: 0 },
            }).tag,
        ).toBe("v1.0.2-dev");

        expect(
            computeVersion({
                branch: "alpha",
                tags: ["v0.3.0-beta", "v1.0.0", "v1.1.0-alpha"],
                aheadCount: 0,
                fallback: { major: 1, minor: 1 },
            }).tag,
        ).toBe("v1.1.0-alpha");
    });

    it("supports shallow clones using version.json and never takes the major from git tags", () => {
        expect(
            computeVersion({
                branch: "alpha",
                tags: [],
                aheadCount: 0,
                fallback: { major: 1, minor: 4 },
            }).tag,
        ).toBe("v1.4.0-alpha");

        expect(
            computeVersion({
                branch: "alpha",
                tags: ["v1.11.0-alpha", "v2.0.0", "v2.2.0-alpha"],
                aheadCount: 0,
                fallback: { major: 1, minor: 9 },
            }).tag,
        ).toBe("v1.11.0-alpha");

        expect(
            computeVersion({
                branch: "HEAD",
                tags: ["v1.0.0", "v1.2.0-beta"],
                exactTags: ["v1.2.0-beta"],
                aheadCount: 5,
                fallback: { major: 1, minor: 2 },
            }),
        ).toMatchObject({
            major: 1,
            minor: 2,
            patch: 0,
            channel: "beta",
            tag: "v1.2.0-beta",
        });
    });

    it("computes next release transitions for alpha, beta, and main", () => {
        const cur = { major: 0, minor: 2, patch: 3, channel: "alpha" };
        expect(nextReleaseVersion(cur, "alpha")).toEqual({
            major: 0,
            minor: 3,
            patch: 0,
            channel: "alpha",
            version: "0.3.0-alpha",
            tag: "v0.3.0-alpha",
        });
        expect(nextReleaseVersion(cur, "beta")).toEqual({
            major: 0,
            minor: 3,
            patch: 0,
            channel: "beta",
            version: "0.3.0-beta",
            tag: "v0.3.0-beta",
        });
        expect(nextReleaseVersion(cur, "main")).toEqual({
            major: 0,
            minor: 2,
            patch: 0,
            channel: "release",
            version: "0.2.0",
            tag: "v0.2.0",
        });
        expect(() => nextReleaseVersion(cur, "invalid")).toThrow();
    });

    it("follows the release sequence with suffixes and a manual major", () => {
        const allTags = ["v0.6.0-alpha"];
        const publish = (major: number, minor: number, target: string) => {
            const { tag } = nextReleaseVersion({ major, minor, allTags }, target);
            allTags.push(tag);
            return tag;
        };
        expect(publish(0, 6, "alpha")).toBe("v0.7.0-alpha");
        expect(publish(0, 7, "main")).toBe("v0.7.0");
        expect(publish(0, 7, "alpha")).toBe("v0.8.0-alpha");
        expect(publish(0, 8, "beta")).toBe("v0.9.0-beta");
        // 直接在 main 修正：v0.7.0 已經存在，也不使用 alpha 和 beta 用過的 minor
        expect(publish(0, 7, "main")).toBe("v0.10.0");
        expect(publish(1, 0, "alpha")).toBe("v1.1.0-alpha");
        expect(publish(1, 1, "main")).toBe("v1.1.0");
        expect(nextReleaseVersion({ major: 0, minor: 7, allTags: ["v0.7.0-alpha", "v0.7.0"] }, "main").tag).toBe("v0.8.0");
    });

    it("handles concurrent CI auto-tag builds and shared allTags without double-bumping", () => {
        expect(
            computeVersion({
                branch: "alpha",
                tags: [],
                allTags: [],
                exactTags: [],
                fallback: { major: 0, minor: 0 },
                pendingCi: true,
            }).tag,
        ).toBe("v0.1.0-alpha");

        expect(
            computeVersion({
                branch: "beta",
                tags: [],
                allTags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                exactTags: [],
                fallback: { major: 0, minor: 0 },
                pendingCi: true,
            }).tag,
        ).toBe("v0.3.0-beta");

        expect(
            computeVersion({
                branch: "main",
                tags: ["v0.1.0-alpha"],
                allTags: ["v0.1.0-alpha", "v0.2.0-beta"],
                exactTags: [],
                fallback: { major: 0, minor: 0 },
                pendingCi: true,
            }).tag,
        ).toBe("v0.1.0");

        expect(
            computeVersion({
                branch: "main",
                tags: ["v0.1.0-alpha", "v0.1.0"],
                allTags: ["v0.1.0-alpha", "v0.1.0", "v0.2.0-beta"],
                exactTags: ["v0.1.0-alpha", "v0.1.0"],
                fallback: { major: 0, minor: 0 },
                pendingCi: true,
            }).tag,
        ).toBe("v0.1.0");

        expect(
            computeVersion({
                branch: "alpha",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                allTags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                exactTags: ["v0.2.0-alpha"],
                fallback: { major: 0, minor: 0 },
                pendingCi: true,
            }).tag,
        ).toBe("v0.2.0-alpha");

        expect(
            computeVersion({
                branch: "alpha",
                tags: [],
                allTags: [],
                exactTags: [],
                fallback: { major: 0, minor: 1 },
                pendingCi: true,
                isBumpCommit: true,
            }).tag,
        ).toBe("v0.1.0-alpha");
    });

    it("keeps exact release, alpha, or beta tags on non-env branches and uses dev otherwise", () => {
        expect(
            computeVersion({
                branch: "feat/trip-planner",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                allTags: ["v0.1.0-alpha", "v0.2.0-alpha", "v0.3.0-beta"],
                exactTags: ["v0.2.0-alpha"],
                aheadCount: 4,
                fallback: { major: 0, minor: 2 },
            }),
        ).toMatchObject({
            major: 0,
            minor: 2,
            patch: 0,
            channel: "alpha",
            version: "0.2.0-alpha",
            tag: "v0.2.0-alpha",
        });

        expect(
            computeVersion({
                branch: "feat/hotfix",
                tags: ["v0.1.0-alpha", "v1.0.0"],
                exactTags: ["v1.0.0"],
                aheadCount: 2,
                fallback: { major: 1, minor: 0 },
            }),
        ).toMatchObject({
            major: 1,
            minor: 0,
            patch: 0,
            channel: "release",
            version: "1.0.0",
            tag: "v1.0.0",
        });

        expect(
            computeVersion({
                branch: "feat/next",
                tags: ["v0.1.0-alpha", "v1.0.0"],
                allTags: ["v0.1.0-alpha", "v1.0.0", "v1.1.0-alpha"],
                exactTags: [],
                aheadCount: 2,
                fallback: { major: 1, minor: 0 },
            }).tag,
        ).toBe("v1.0.2-dev");

        expect(
            computeVersion({
                branch: "HEAD",
                tags: ["v0.1.0-alpha", "v0.2.0-alpha"],
                exactTags: [],
                aheadCount: 1,
                fallback: { major: 0, minor: 2 },
            }),
        ).toMatchObject({
            channel: "dev",
            tag: "v0.2.1-dev",
        });

        expect(
            computeVersion({
                branch: "alpha/experiment",
                tags: ["v0.1.0-alpha"],
                exactTags: [],
                aheadCount: 1,
                fallback: { major: 0, minor: 1 },
            }),
        ).toMatchObject({
            channel: "dev",
            tag: "v0.1.1-dev",
        });

        expect(
            computeVersion({
                branch: "alpha",
                tags: ["v0.1.0-alpha"],
                exactTags: ["v0.1.0-alpha"],
                aheadCount: 1,
                channelOverride: "dev",
                fallback: { major: 0, minor: 1 },
            }),
        ).toMatchObject({
            channel: "dev",
            tag: "v0.1.0-dev",
        });
    });

    it("maps version channels to compact greek badges and hides release", () => {
        expect(channelBadge("dev")).toBe("δ");
        expect(channelBadge("alpha")).toBe("α");
        expect(channelBadge("beta")).toBe("β");
        expect(channelBadge("release")).toBe("");
    });

    it("parses release bump commit subjects accurately", () => {
        expect(parseBumpCommitTag("Chore: Bump version to v0.1.0-alpha")).toBe("v0.1.0-alpha");
        expect(parseBumpCommitTag("Chore: Bump version to v1.2.0-beta")).toBe("v1.2.0-beta");
        expect(parseBumpCommitTag("Chore: Bump version to v2.0.0")).toBe("v2.0.0");
        expect(parseBumpCommitTag("Feat: Something else")).toBe("");
    });

    it("dynamically refreshes appVersion during dev without restarting", async () => {
        const sampleCode = `export const appVersion = typeof __TOOLBOX_VERSION__ !== "undefined" ? __TOOLBOX_VERSION__ : fallback;`;
        const v1 = { major: 0, minor: 2, patch: 1, channel: "dev", version: "0.2.1-dev", tag: "v0.2.1-dev", branch: "feat/trip-planner" };
        const v2 = { major: 0, minor: 2, patch: 2, channel: "dev", version: "0.2.2-dev", tag: "v0.2.2-dev", branch: "feat/trip-planner" };

        expect(transformAppVersionCode(sampleCode, v1)).toContain('"tag":"v0.2.1-dev"');
        expect(transformAppVersionCode("export const x = 1;", v1)).toBeNull();

        let current = v1;
        const appVersionId = "/repo/packages/shared/appVersion.ts";
        const ssrMod = { id: appVersionId, file: appVersionId };
        const clientMod = { id: appVersionId, file: appVersionId };
        const ssrInvalidate = vi.fn();
        const ssrReload = vi.fn(async () => {});
        const clientInvalidate = vi.fn();
        const hotSend = vi.fn();
        const changeHandlers: ((file: string) => void)[] = [];
        const middlewares: ((req: { method: string; url: string }, res: unknown, next: () => void) => void)[] = [];
        const closeHandlers: (() => void)[] = [];

        const mockServer = {
            environments: {
                ssr: {
                    name: "ssr",
                    moduleGraph: {
                        getModuleById: (id: string) => (id === appVersionId ? ssrMod : undefined),
                        getModulesByFile: (file: string) => (file === appVersionId ? new Set([ssrMod]) : new Set()),
                        invalidateModule: ssrInvalidate,
                    },
                    reloadModule: ssrReload,
                },
                client: {
                    name: "client",
                    moduleGraph: {
                        getModuleById: (id: string) => (id === appVersionId ? clientMod : undefined),
                        getModulesByFile: (file: string) => (file === appVersionId ? new Set([clientMod]) : new Set()),
                        invalidateModule: clientInvalidate,
                    },
                    hot: { send: hotSend },
                },
            },
            watcher: { on: (_ev: string, fn: (file: string) => void) => changeHandlers.push(fn) },
            middlewares: { use: (fn: (req: { method: string; url: string }, res: unknown, next: () => void) => void) => middlewares.push(fn) },
            httpServer: { once: (_ev: string, fn: () => void) => closeHandlers.push(fn) },
        };

        const plugin = createDevVersionPlugin("/repo", { resolveVersion: () => current });
        expect(plugin.transform(sampleCode, "/repo/src/other.ts")).toBeNull();
        expect(plugin.transform(sampleCode, appVersionId)?.code).toContain('"tag":"v0.2.1-dev"');

        plugin.configureServer(mockServer as never);

        current = v2;
        await new Promise<void>((resolve) => {
            middlewares[0]({ method: "GET", url: "/" }, {}, resolve);
        });

        expect(ssrInvalidate).toHaveBeenCalledTimes(1);
        expect(ssrReload).toHaveBeenCalledWith(ssrMod);
        expect(clientInvalidate).toHaveBeenCalledTimes(1);
        expect(hotSend).not.toHaveBeenCalled();
        expect(plugin.transform(sampleCode, appVersionId)?.code).toContain('"tag":"v0.2.2-dev"');

        current = { ...v2, patch: 3, version: "0.2.3-dev", tag: "v0.2.3-dev" };
        changeHandlers[0]("/repo/version.json");
        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(hotSend).toHaveBeenCalledWith({ type: "full-reload", path: "*" });
        for (const fn of closeHandlers) fn();
    });
});
