// 讀取請求的內容，並限制大小。邊讀邊計算，不使用 content-length，因為它可能沒有或不正確。

/** 太大時停止讀取並回傳 undefined */
export async function readText(request: Request, max: number): Promise<string | undefined> {
    const reader = request.body?.getReader();
    if (!reader) return "";
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.byteLength;
        if (size > max) {
            await reader.cancel().catch(() => undefined);
            return undefined;
        }
        text += decoder.decode(value, { stream: true });
    }
}

/** 內容是 JSON。太大時回傳 undefined，不是正確的 JSON 時回傳 null */
export async function readJson(request: Request, max: number): Promise<unknown> {
    const text = await readText(request, max);
    if (text === undefined) return undefined;
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}
