// API 次數限制（Cloudflare Rate Limiting binding）；未設定綁定時略過（例如未模擬綁定的單元測試）。
import { sha256 } from "./room";

const RETRY_AFTER_SECONDS = "60";

/** 超過次數限制時回傳的 429 回應（不含內部細節） */
export function rateLimited(): Response {
    return Response.json(
        { error: "rate_limited", message: "請求過於頻繁，請稍後再試。" },
        {
            status: 429,
            headers: {
                "cache-control": "no-store",
                "retry-after": RETRY_AFTER_SECONDS,
            },
        },
    );
}

/** 取得用戶端 IP（Cloudflare 提供的 cf-connecting-ip；缺少時退回 unknown） */
export function clientIp(request: Request): string {
    return request.headers.get("cf-connecting-ip")?.trim() || "unknown";
}

/** 取得 MCP 請求的憑證（依序檢查 Bearer token、x-trip-grant、x-trip-key） */
function mcpCredential(request: Request): string | undefined {
    const auth = request.headers.get("authorization")?.trim();
    const bearer = auth ? /^Bearer\s+(\S+)$/i.exec(auth)?.[1] : undefined;
    if (bearer) return bearer;
    return request.headers.get("x-trip-grant")?.trim() || request.headers.get("x-trip-key")?.trim() || undefined;
}

/** 檢查單一 key 的次數限制；未綁定或未超過限制時回傳 undefined */
export async function checkRateLimit(limiter: RateLimit | undefined, key: string): Promise<Response | undefined> {
    if (!limiter) return undefined;
    const { success } = await limiter.limit({ key });
    return success ? undefined : rateLimited();
}

/** 依用戶端 IP 檢查次數限制 */
export function limitByIp(limiter: RateLimit | undefined, request: Request): Promise<Response | undefined> {
    return checkRateLimit(limiter, clientIp(request));
}

/** 依 MCP 憑證的 SHA-256 雜湊檢查次數限制；沒有憑證 header 時略過（不傳原始密鑰） */
export async function limitByMcpToken(limiter: RateLimit | undefined, request: Request): Promise<Response | undefined> {
    if (!limiter) return undefined;
    const credential = mcpCredential(request);
    if (!credential) return undefined;
    return checkRateLimit(limiter, await sha256(credential));
}
