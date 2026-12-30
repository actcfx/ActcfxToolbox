/** 整理成可以縮短的網址：只接受 http 和 https，沒有寫開頭時當成 https。不能縮短時回傳空字串 */
export function cleanUrl(text: string): string {
    const raw = text.trim();
    // example.com:8080 的冒號後面是埠號，不是 mailto: 這種開頭
    const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(raw);
    try {
        const url = new URL(hasScheme ? raw : `https://${raw}`);
        return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.href : "";
    } catch {
        return "";
    }
}

/** 是不是這個網站的短網址。只比較網域，所以 http 和 https 都算。href 要先用 cleanUrl 整理 */
export function isShortUrl(href: string, host: string): boolean {
    const url = new URL(href);
    return url.host === host && url.pathname.startsWith("/s/");
}
