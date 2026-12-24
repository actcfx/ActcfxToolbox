// 需要密碼的專案（project.json 有 private）：記住密碼，並帶著密碼呼叫 /<slug>/api/*。首頁的卡片和專案自己的頁面共用。
// 真正的檢查在專案的 worker；這裡只負責輸入和記住。

const key = (slug: string) => `${slug}:password`;

/** 這台裝置記住的密碼，沒有時是空字串 */
export function savedPassword(slug: string): string {
    try {
        return localStorage.getItem(key(slug)) ?? "";
    } catch {
        return "";
    }
}

/** 空字串：不再記住 */
export function savePassword(slug: string, password: string): void {
    try {
        if (password) localStorage.setItem(key(slug), password);
        else localStorage.removeItem(key(slug));
    } catch {
        // 不能使用儲存空間時，每次都要輸入密碼
    }
}

/** status 是 HTTP 狀態碼；0 是連不上伺服器 */
export class ApiError extends Error {
    status: number;
    constructor(status: number) {
        super(`API: ${status}`);
        this.status = status;
    }
}

const MESSAGE: Record<number, string> = {
    401: "密碼錯誤",
    429: "密碼錯誤太多次，請等 1 分鐘再試",
    503: "伺服器還沒有設定密碼",
};
/** more 是專案自己的錯誤訊息 */
export const messageOf = (error: unknown, more: Record<number, string> = {}) =>
    (error instanceof ApiError && (more[error.status] ?? MESSAGE[error.status])) || "無法連線，請再試一次";

export async function callApi(url: string, password: string, init: RequestInit = {}): Promise<Response> {
    // header 只能放 ASCII，密碼可能有中文
    const headers = { authorization: `Bearer ${encodeURIComponent(password)}` };
    const r = await fetch(url, { ...init, headers }).catch(() => null);
    if (!r?.ok) throw new ApiError(r?.status ?? 0);
    return r;
}
