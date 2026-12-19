export interface AppVersionInfo {
    major: number;
    minor: number;
    patch: number;
    channel: "dev" | "alpha" | "beta" | "release";
    version: string;
    tag: string;
    branch: string;
}

declare const __TOOLBOX_VERSION__: AppVersionInfo | undefined;

const fallback: AppVersionInfo = {
    major: 0,
    minor: 0,
    patch: 0,
    channel: "dev",
    version: "0.0.0-dev",
    tag: "v0.0.0-dev",
    branch: "",
};

export const CHANNEL_BADGE: Record<AppVersionInfo["channel"], string> = {
    dev: "δ",
    alpha: "α",
    beta: "β",
    release: "",
};

export const appVersion: AppVersionInfo =
    typeof __TOOLBOX_VERSION__ !== "undefined" ? __TOOLBOX_VERSION__ : fallback;

export function channelBadge(channel: AppVersionInfo["channel"] = appVersion.channel): string {
    return CHANNEL_BADGE[channel] ?? "";
}
