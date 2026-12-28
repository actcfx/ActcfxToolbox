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
        /** 授權頁的次數限制（每個 IP 每分鐘 10 次） */
        OAUTH_LIMIT?: RateLimit;
        /** OAuth token 端點的次數限制（每個 IP 每分鐘 30 次） */
        OAUTH_TOKEN_LIMIT?: RateLimit;
        /** MCP 端點的次數限制（每個 IP 每分鐘 120 次） */
        MCP_IP_LIMIT?: RateLimit;
        /** MCP 端點的次數限制（每個憑證 SHA-256 雜湊每分鐘 60 次） */
        MCP_TOKEN_LIMIT?: RateLimit;
        /** Google Maps 代理 API 的次數限制（每個 IP 每分鐘 60 次） */
        MAPS_API_LIMIT?: RateLimit;
        /** 建立行程 API 的次數限制（每個 IP 每分鐘 15 次） */
        TRIPS_CREATE_LIMIT?: RateLimit;
    }
    namespace Cloudflare {
        interface Env {
            TripRoom: DurableObjectNamespace<TripRoom>;
            ASSETS: Fetcher;
            GOOGLE_MAPS_SERVER_KEY?: string;
            NAVITIME_RAPIDAPI_KEY?: string;
            /** MCP 的 OAuth 授權和 token；沒有設定時不開放 OAuth */
            OAUTH_KV?: KVNamespace;
            /** 授權頁的次數限制（每個 IP 每分鐘 10 次） */
            OAUTH_LIMIT?: RateLimit;
            /** OAuth token 端點的次數限制（每個 IP 每分鐘 30 次） */
            OAUTH_TOKEN_LIMIT?: RateLimit;
            /** MCP 端點的次數限制（每個 IP 每分鐘 120 次） */
            MCP_IP_LIMIT?: RateLimit;
            /** MCP 端點的次數限制（每個憑證 SHA-256 雜湊每分鐘 60 次） */
            MCP_TOKEN_LIMIT?: RateLimit;
            /** Google Maps 代理 API 的次數限制（每個 IP 每分鐘 60 次） */
            MAPS_API_LIMIT?: RateLimit;
            /** 建立行程 API 的次數限制（每個 IP 每分鐘 15 次） */
            TRIPS_CREATE_LIMIT?: RateLimit;
        }
    }
}
