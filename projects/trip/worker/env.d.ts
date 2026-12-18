// Worker 的環境變數和綁定（wrangler.toml）
/// <reference types="@cloudflare/workers-types" />
import type { TripRoom } from "./room";

declare global {
    interface Env {
        TripRoom: DurableObjectNamespace<TripRoom>;
        ASSETS: Fetcher;
        GOOGLE_MAPS_SERVER_KEY?: string;
        NAVITIME_RAPIDAPI_KEY?: string;
    }
    namespace Cloudflare {
        interface Env {
            TripRoom: DurableObjectNamespace<TripRoom>;
            ASSETS: Fetcher;
            GOOGLE_MAPS_SERVER_KEY?: string;
            NAVITIME_RAPIDAPI_KEY?: string;
        }
    }
}
