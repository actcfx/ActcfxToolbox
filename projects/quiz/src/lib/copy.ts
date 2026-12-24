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
