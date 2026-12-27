// /trip/connect/ 授權頁的資料驗證、API 呼叫與錯誤訊息。
export const MAX_CONSENT_TRIPS = 20;

const ID_RE = /^[a-z0-9]{10,32}$/;

export type ConsentTripPerm = "read" | "write";

export interface ConsentDecisionTrip {
    key: string;
    perm: ConsentTripPerm;
}

export interface ConsentInfo {
    handle: string;
    client: { name: string; domain: string };
    redirect: { host: string; local: boolean };
    scope: string[];
}

export interface ConsentLookupTrip {
    id: string;
    key: string;
    title: string;
    start?: string;
    end?: string;
    role: "edit" | "view";
}

export type ConsentFetchResult =
    | { ok: true; info: ConsentInfo }
    | { ok: false; status: number; error: string; redirect?: string };

export type ConsentDecisionResult =
    | { ok: true; redirect: string }
    | ({ ok: false; retry: true; status: number; error: string; trips: string[] } & ConsentInfo)
    | { ok: false; retry: false; status: number; error: string; redirect?: string };

export type LookupTripResult =
    | { ok: true; trip: ConsentLookupTrip }
    | { ok: false; error: string };

/** 從完整共用連結（#/k/<key>）或純 <tripId>.<secret> 解析行程 id 與密鑰 */
export function parseTripKeyInput(raw: string): { id: string; secret: string; key: string } | undefined {
    let text = raw.trim();
    if (!text) return undefined;
    const match = /#\/k\/([^/?#]+)/.exec(text);
    if (match?.[1]) {
        try {
            text = decodeURIComponent(match[1]);
        } catch {
            text = match[1];
        }
    }
    const dot = text.indexOf(".");
    if (dot < 0) return undefined;
    const id = text.slice(0, dot);
    const secret = text.slice(dot + 1);
    if (!ID_RE.test(id) || secret.length < 16) return undefined;
    return { id, secret, key: `${id}.${secret}` };
}

/** 只允許導向 http 或 https 網址，避免執行 javascript: 或 data: 等不安全的協定 */
export function isSafeRedirect(url: string): boolean {
    try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function parseConsentInfo(value: unknown): ConsentInfo | undefined {
    const data = asRecord(value);
    if (!data || typeof data.handle !== "string" || !data.handle) return undefined;
    const client = asRecord(data.client);
    const redirect = asRecord(data.redirect);
    if (!client || typeof client.name !== "string" || typeof client.domain !== "string") return undefined;
    if (!redirect || typeof redirect.host !== "string" || typeof redirect.local !== "boolean") return undefined;
    if (!Array.isArray(data.scope) || !data.scope.every((s) => typeof s === "string")) return undefined;
    return {
        handle: data.handle,
        client: { name: client.name, domain: client.domain },
        redirect: { host: redirect.host, local: redirect.local },
        scope: [...data.scope],
    };
}

/** 取得 OAuth 授權請求的應用程式資訊與一次性 handle */
export async function fetchConsentInfo(search: string, fetchImpl: typeof fetch = fetch): Promise<ConsentFetchResult> {
    const query = search ? (search.startsWith("?") ? search : `?${search}`) : "";
    let response: Response;
    try {
        response = await fetchImpl(`/trip/api/oauth/authorize${query}`, {
            headers: { accept: "application/json" },
            credentials: "same-origin",
            cache: "no-store",
        });
    } catch {
        return { ok: false, status: 0, error: "network_error" };
    }
    const data = await response.json().catch(() => null);
    if (response.status === 200) {
        const info = parseConsentInfo(data);
        if (!info) return { ok: false, status: response.status, error: "server_error" };
        return { ok: true, info };
    }
    const record = asRecord(data);
    const error = typeof record?.error === "string" && record.error ? record.error : "server_error";
    const redirect = typeof record?.redirect === "string" ? record.redirect : undefined;
    return { ok: false, status: response.status, error, ...(redirect ? { redirect } : {}) };
}

/** 送出同意或拒絕決定；單一行程失敗（403 / 409 / 503）時若伺服器回傳新的 handle 則可供重試 */
export async function submitConsentDecision(
    body: { handle: string; approve: boolean; keys?: string[]; trips?: ConsentDecisionTrip[] },
    fetchImpl: typeof fetch = fetch,
): Promise<ConsentDecisionResult> {
    let response: Response;
    try {
        response = await fetchImpl("/trip/api/oauth/authorize", {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            cache: "no-store",
            body: JSON.stringify(body),
        });
    } catch {
        return { ok: false, retry: false, status: 0, error: "network_error" };
    }
    const data = await response.json().catch(() => null);
    const record = asRecord(data);
    if (response.status === 200) {
        if (typeof record?.redirect === "string" && record.redirect) {
            return { ok: true, redirect: record.redirect };
        }
        return { ok: false, retry: false, status: response.status, error: "server_error" };
    }
    if (response.status === 403 || response.status === 409 || response.status === 503) {
        const info = parseConsentInfo(data);
        const error = typeof record?.error === "string" && record.error ? record.error : "";
        const trips = Array.isArray(record?.trips) && record.trips.every((id) => typeof id === "string")
            ? [...record.trips]
            : null;
        if (info && error && trips) {
            return { ok: false, retry: true, status: response.status, error, trips, ...info };
        }
    }
    const error = typeof record?.error === "string" && record.error ? record.error : "server_error";
    const redirect = typeof record?.redirect === "string" ? record.redirect : undefined;
    return { ok: false, retry: false, status: response.status, error, ...(redirect ? { redirect } : {}) };
}

/** 驗證手動貼上的共用連結或行程金鑰；密鑰只透過 x-trip-key header 傳送，不放在網址中 */
export async function lookupTripByKey(raw: string, fetchImpl: typeof fetch = fetch): Promise<LookupTripResult> {
    const parsed = parseTripKeyInput(raw);
    if (!parsed) {
        return { ok: false, error: "格式不正確，請貼上包含 #/k/... 的共用連結或 <tripId>.<secret>" };
    }
    const init: RequestInit = {
        headers: { "x-trip-key": parsed.secret },
        cache: "no-store",
    };
    let authRes: Response;
    let infoRes: Response;
    try {
        [authRes, infoRes] = await Promise.all([
            fetchImpl(`/trip/api/room/${parsed.id}`, init),
            fetchImpl(`/trip/api/room/${parsed.id}/info`, init),
        ]);
    } catch {
        return { ok: false, error: "目前無法驗證這份行程，請稍後再試" };
    }
    if (authRes.status === 403 || authRes.status === 404 || infoRes.status === 403 || infoRes.status === 404) {
        return { ok: false, error: "連結無效或已失效" };
    }
    if (!authRes.ok || !infoRes.ok) {
        return { ok: false, error: "目前無法驗證這份行程，請稍後再試" };
    }
    const authData = asRecord(await authRes.json().catch(() => null));
    const infoData = asRecord(await infoRes.json().catch(() => null));
    const role = authData?.role;
    if (role !== "edit" && role !== "view") {
        return { ok: false, error: "目前無法驗證這份行程，請稍後再試" };
    }
    const title = typeof infoData?.title === "string" ? infoData.title : "";
    const start = typeof infoData?.start === "string" && infoData.start ? infoData.start : undefined;
    const end = typeof infoData?.end === "string" && infoData.end ? infoData.end : undefined;
    return {
        ok: true,
        trip: {
            id: parsed.id,
            key: parsed.key,
            title,
            ...(start ? { start } : {}),
            ...(end ? { end } : {}),
            role,
        },
    };
}

export function consentErrorMessage(code: string): string {
    switch (code) {
        case "invalid_request":
            return "授權請求無效或已過期（超過 10 分鐘，或已在其他分頁送出）。";
        case "unsupported_response_type":
            return "這個應用程式要求的授權方式目前不支援。";
        case "invalid_target":
            return "這個應用程式要求的服務端點不是旅攜歸的 MCP 端點。";
        case "client_unavailable":
            return "目前無法驗證這個應用程式的身分資訊，請稍後再試。";
        case "bad_origin":
            return "無法確認送出請求的來源，請從旅攜歸授權頁面重新操作。";
        case "bad_request":
            return "送出的授權資料不正確，請重新確認選擇的行程。";
        case "too_many_requests":
            return "嘗試次數過多，請稍等一分鐘後再試。";
        case "invalid_trip":
            return "有選擇的行程連結無效或已失效，請取消勾選或改貼新的共用連結。";
        case "write_requires_edit":
            return "有選擇的行程只有唯讀連結，無法開放修改權限，請改為「只能讀取」或改貼可編輯連結。";
        case "too_many_grants":
            return "有選擇的行程 AI 授權已達上限 20 個，請先在「更多」的「開發者選項」撤銷舊的授權。";
        case "temporarily_unavailable":
            return "有選擇的行程暫時無法連線，請稍後再試。";
        case "network_error":
            return "目前無法連線到旅攜歸伺服器，請檢查網路後再試。";
        case "server_error":
            return "伺服器暫時無法處理這個授權請求，請稍後再試。";
        default:
            return "無法完成這個授權請求，請回到 AI 應用程式重新發起連接。";
    }
}

export function tripGrantErrorMessage(code: string): string {
    switch (code) {
        case "invalid_trip":
            return "這份行程的共用連結無效或已失效，請取消勾選或改貼新的共用連結。";
        case "write_requires_edit":
            return "這份行程只有唯讀連結，無法開放修改權限。";
        case "too_many_grants":
            return "這份行程的 AI 授權已達上限 20 個，請先在「更多」的「開發者選項」撤銷舊的授權。";
        case "temporarily_unavailable":
            return "這份行程暫時無法連線，請稍後再試。";
        default:
            return "這份行程目前無法建立授權，請取消勾選或稍後再試。";
    }
}
