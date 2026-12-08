// Dev-only tools for the hub and every project. Nothing here is part of the build.
// Usage in astro.config.mjs: integrations: [...toolboxDev()] on the hub,
// integrations: [...toolboxDev({ slug: "<slug>" })] in a project.
import feedback from "./feedback-integration.mjs";
import links from "./links-integration.mjs";

export default function toolboxDev({ slug } = {}) {
    return [feedback(), links({ slug })];
}
