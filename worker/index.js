// 整個網站共用的 Worker。
// wrangler.toml 的 run_worker_first 讓 /<slug>/api/* 和短網址 /s/<代碼>、/.well-known/* 先進到這裡，其他網址直接回傳靜態檔案。
// 每個專案的 API 放在自己的資料夾（例如 projects/trip/worker/），這裡只負責分派。
import { handleTrip, handleTripWellKnown } from "../projects/trip/worker/index.ts";
import { handleShortLink, openShortLink } from "../projects/short-link/worker/index.ts";

// Durable Object 的 class 必須從主模組匯出
export { TripRoom } from "../projects/trip/worker/room.ts";
export { LinkStore } from "../projects/short-link/worker/store.ts";

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const [, slug, api] = url.pathname.split("/"); // /<slug>/api/...

        if (slug === "s") {
            const opened = await openShortLink(request, env);
            if (opened) return opened;
        } else if (slug === ".well-known") {
            const found = await handleTripWellKnown(request, env, ctx);
            if (found) return found;
        } else if (api === "api") {
            if (slug === "trip") return handleTrip(request, env, ctx);
            if (slug === "short-link") return handleShortLink(request, env);
            return Response.json({ error: "not found" }, { status: 404 });
        }

        // 沒有對應的 API 或短網址 → 交回靜態檔案（找不到檔案時顯示 404 頁面）
        return env.ASSETS.fetch(request);
    },
};
