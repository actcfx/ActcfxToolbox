// 短網址和分享題目的後端（由根目錄 worker/index.js 呼叫）。
//
//   GET    /s/<代碼>                       轉到原本的網址，或題目練習的分享畫面
//   GET    /short-link/api/links           短網址清單（也用來確認密碼）
//   POST   /short-link/api/links           建立短網址，內容是 { "url": "...", "code": "..." }。
//                                          code 是自訂的代碼，可以不寫；已經有其他內容時回傳 409
//   DELETE /short-link/api/links/<代碼>    刪除短網址
//   POST   /short-link/api/quizzes         分享題目，內容是題目的 Markdown
//   GET    /short-link/api/quizzes/<代碼>  讀取分享的題目
//
// links 需要密碼（Authorization: Bearer <密碼>，祕密值 SHORT_LINK_PASSWORD）：任何人都能建立轉址時，網域會被拿去隱藏詐騙網址。
// quizzes 不用密碼，所以限制大小、次數和保留時間。
import { cleanCode, codeError } from "../src/lib/code.ts";
import { cleanUrl } from "../src/lib/url.ts";

export { LinkStore } from "./store.ts";

const MAX_QUIZ_BYTES = 100_000;
const MAX_URL_LENGTH = 8_000;

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
const store = (env: Env) => env.LinkStore.get(env.LinkStore.idFromName("main"));
const ipOf = (request: Request) => request.headers.get("cf-connecting-ip") ?? "unknown";

async function samePassword(given: string, real: string): Promise<boolean> {
    // 先算成一樣長的 SHA-256，比對的時間才不會透露密碼的長度和內容
    const hash = (text: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    const [a, b] = await Promise.all([hash(given), hash(real)]);
    return crypto.subtle.timingSafeEqual(a, b);
}

/** 密碼不對時回傳錯誤 */
async function refuse(request: Request, env: Env): Promise<Response | undefined> {
    if (!env.SHORT_LINK_PASSWORD) return json({ error: "password not set" }, 503);
    const given = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    // header 只能放 ASCII，所以前端先用 encodeURIComponent 處理密碼
    let password = "";
    try {
        password = decodeURIComponent(given ?? "");
    } catch {
        // 格式錯誤當成密碼錯誤
    }
    const correct = await samePassword(password, env.SHORT_LINK_PASSWORD);
    if (!(await store(env).login(correct, ipOf(request)))) return json({ error: "too many attempts" }, 429);
    return correct ? undefined : json({ error: "wrong password" }, 401);
}

/** /short-link/api/* */
export async function handleShortLink(request: Request, env: Env): Promise<Response> {
    const { pathname, host } = new URL(request.url);
    const [kind, code, ...rest] = pathname.split("/").slice(3);
    const { method } = request;
    if (rest.length || (code !== undefined && codeError(code))) return json({ error: "not found" }, 404);

    if (kind === "links") {
        const refused = await refuse(request, env);
        if (refused) return refused;
        if (method === "GET" && !code) return json((await store(env).urls()).map((r) => ({ code: r.code, url: r.value })));
        if (method === "POST" && !code) {
            const body = (await request.json().catch(() => null)) as { url?: unknown; code?: unknown } | null;
            const url = typeof body?.url === "string" ? cleanUrl(body.url) : "";
            const target = url ? new URL(url) : null;
            // 短網址再縮短一次，可能會一直轉來轉去
            if (!target || url.length > MAX_URL_LENGTH || (target.host === host && target.pathname.startsWith("/s/"))) return json({ error: "bad url" }, 400);
            const { code: given = "" } = body ?? {};
            if (typeof given !== "string") return json({ error: "bad code" }, 400);
            const custom = cleanCode(given);
            if (custom && codeError(custom)) return json({ error: "bad code" }, 400);
            if (!custom) return json({ code: await store(env).addUrl(url), url }, 201);
            return (await store(env).addCustomUrl(custom, url)) ? json({ code: custom, url }, 201) : json({ error: "code taken" }, 409);
        }
        if (method === "DELETE" && code) return (await store(env).removeUrl(code)) ? new Response(null, { status: 204 }) : json({ error: "not found" }, 404);
    }

    if (kind === "quizzes") {
        if (method === "POST" && !code) {
            if (Number(request.headers.get("content-length")) > MAX_QUIZ_BYTES) return json({ error: "too large" }, 413);
            const bytes = await request.arrayBuffer();
            if (bytes.byteLength > MAX_QUIZ_BYTES) return json({ error: "too large" }, 413);
            const source = new TextDecoder().decode(bytes);
            // 每一題用 ## 開頭；沒有題目的內容不儲存
            if (!/^##\s/m.test(source)) return json({ error: "not a quiz" }, 400);
            const made = await store(env).addQuiz(source, ipOf(request));
            return made ? json({ code: made }, 201) : json({ error: "too many quizzes" }, 429);
        }
        if (method === "GET" && code) {
            const found = await store(env).read(code);
            if (found?.kind !== "quiz") return json({ error: "not found" }, 404);
            // 內容是其他人寫的：只當成純文字，不讓瀏覽器當成網頁執行
            return new Response(found.value, { headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" } });
        }
    }
    return json({ error: "not found" }, 404);
}

/** /s/<代碼>。找不到時回傳 undefined，由 worker/index.js 顯示 404 頁面 */
export async function openShortLink(request: Request, env: Env): Promise<Response | undefined> {
    const code = new URL(request.url).pathname.match(/^\/s\/([^/]+)\/?$/)?.[1].toLowerCase();
    if (!code || codeError(code) || !["GET", "HEAD"].includes(request.method)) return undefined;
    const found = await store(env).read(code);
    if (!found) return undefined;
    const location = found.kind === "quiz" ? `/quiz/#/s/${code}` : found.value;
    // 不快取：刪除後馬上失效
    return new Response(null, { status: 302, headers: { location, "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
