// Worker 的環境變數和綁定（wrangler.toml）
/// <reference types="@cloudflare/workers-types" />
import type { LinkStore } from "./store";

declare global {
    interface Env {
        LinkStore: DurableObjectNamespace<LinkStore>;
        SHORT_LINK_PASSWORD?: string;
    }
    namespace Cloudflare {
        interface Env {
            LinkStore: DurableObjectNamespace<LinkStore>;
            SHORT_LINK_PASSWORD?: string;
        }
    }
}
