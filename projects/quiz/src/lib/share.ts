// 分享題目：把題目存在伺服器，取得短網址（後端在 projects/short-link/worker/）。只傳題目，不傳作答。
const API = "/short-link/api/quizzes";
const MAX_BYTES = 100_000;

export const tooLarge = (source: string) => new TextEncoder().encode(source).length > MAX_BYTES;

/** 建立短網址；相同的題目會得到同一個。失敗時丟出錯誤 */
export async function shareQuiz(source: string): Promise<string> {
    const r = await fetch(API, { method: "POST", body: source });
    if (!r.ok) throw new Error(`share failed: ${r.status}`);
    const { code } = (await r.json()) as { code: string };
    return `${location.origin}/s/${code}`;
}

/** 讀取分享的題目。連結失效時回傳 null，連不上伺服器時丟出錯誤 */
export async function loadShared(code: string): Promise<string | null> {
    const r = await fetch(`${API}/${encodeURIComponent(code)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`load failed: ${r.status}`);
    return r.text();
}
