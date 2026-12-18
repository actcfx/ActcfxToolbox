export interface AppVersionInfo {
    major: number;
    minor: number;
    patch: number;
    channel: "alpha" | "beta" | "release";
    version: string;
    tag: string;
    branch: string;
}

declare const __TOOLBOX_VERSION__: AppVersionInfo | undefined;

const fallback: AppVersionInfo = {
    major: 0,
    minor: 0,
    patch: 0,
    channel: "alpha",
    version: "0.0.0-alpha",
    tag: "v0.0.0-alpha",
    branch: "",
};

export const appVersion: AppVersionInfo =
    typeof __TOOLBOX_VERSION__ !== "undefined" ? __TOOLBOX_VERSION__ : fallback;
