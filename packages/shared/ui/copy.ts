/** 複製文字。手機用 HTTP 連開發伺服器時沒有 navigator.clipboard，改用舊的方式 */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.cssText = "position:fixed;opacity:0";
        // 對話框打開時，焦點要留在對話框裡
        (document.activeElement?.closest("[role=dialog]") ?? document.body).append(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
    }
}

/**
 * 複製還在等待的文字（例如伺服器產生的連結）。要在按下按鈕時馬上呼叫：
 * Safari 只允許在按下的當下開始複製，等到文字回來才複製會被拒絕。
 * text 失敗時，這裡也會失敗。
 */
export async function copyLater(text: Promise<string>): Promise<boolean> {
    try {
        const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
        blob.catch(() => {}); // 失敗由下面的 await text 處理
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
        return true;
    } catch {
        return copyText(await text);
    }
}
