// Astro 整合外掛：於設定階段計算版本號並透過 Vite define 注入 __TOOLBOX_VERSION__。
import { resolveRepoVersion } from "./version.mjs";

export default function toolboxVersion(options = {}) {
    return {
        name: "toolbox-version",
        hooks: {
            "astro:config:setup": ({ updateConfig }) => {
                const info = resolveRepoVersion(options.rootDir);
                updateConfig({
                    vite: {
                        ssr: {
                            noExternal: ["@toolbox/shared"],
                        },
                        define: {
                            __TOOLBOX_VERSION__: JSON.stringify(info),
                        },
                    },
                });
            },
        },
    };
}
