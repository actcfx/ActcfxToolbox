// 整個網站共用的 Worker。
// wrangler.toml 的 run_worker_first 讓 /<slug>/api/* 先進到這裡，其他網址直接回傳靜態檔案。
// 每個專案的 API 放在自己的資料夾（例如 projects/trip/worker/），這裡只負責分派。
import { handleTrip } from "../projects/trip/worker/index.ts";

// Durable Object 的 class 必須從主模組匯出
export { TripRoom } from "../projects/trip/worker/room.ts";

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const [, slug, api] = url.pathname.split("/"); // /<slug>/api/...

        if (api === "api") {
            if (slug === "trip") return handleTrip(request, env, ctx);
            return Response.json({ error: "not found" }, { status: 404 });
        }

        // 沒有對應的 API → 交回靜態檔案
        return env.ASSETS.fetch(request);
    },
};
