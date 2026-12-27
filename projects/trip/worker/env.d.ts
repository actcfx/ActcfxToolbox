// Worker 的環境變數和綁定（wrangler.toml）
/// <reference types="@cloudflare/workers-types" />
import type { TripRoom } from "./room";

declare global {
    interface Env {
        TripRoom: DurableObjectNamespace<TripRoom>;
        ASSETS: Fetcher;
        GOOGLE_MAPS_SERVER_KEY?: string;
        NAVITIME_RAPIDAPI_KEY?: string;
        /** MCP 的 OAuth 授權和 token；沒有設定時不開放 OAuth */
        OAUTH_KV?: KVNamespace;
        /** 授權頁的次數限制（每個 IP） */
        OAUTH_LIMIT?: RateLimit;
    }
    namespace Cloudflare {
        interface Env {
            TripRoom: DurableObjectNamespace<TripRoom>;
            ASSETS: Fetcher;
            GOOGLE_MAPS_SERVER_KEY?: string;
            NAVITIME_RAPIDAPI_KEY?: string;
            /** MCP 的 OAuth 授權和 token；沒有設定時不開放 OAuth */
            OAUTH_KV?: KVNamespace;
            /** 授權頁的次數限制（每個 IP） */
            OAUTH_LIMIT?: RateLimit;
        }
    }
}
