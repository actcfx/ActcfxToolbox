/** 寫進 log 的錯誤說明，去掉行程的 key */
export function describeError(e: unknown): string {
    if (!(e instanceof Error)) return typeof e;
    return `${e.name}: ${e.message}`.replace(/\b([a-z0-9]{10,32})\.[a-z0-9]{16,}/gi, "$1.<key>").replace(/([?&]k=)[^&\s"]+/g, "$1<key>");
}
